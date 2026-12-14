import { useEffect, useRef, useState } from 'react';
import Desplegable from '../ui/Desplegable.jsx';
import { SelectorRango } from '../calendario/SelectorFecha.jsx';
import DocumentoAdjunto from './DocumentoAdjunto.jsx';
import { fechaCorta } from '../../utilidades/fechas.js';
import { leerEvidencia } from '../../servicios/api.js';
import { useBloqueoScroll } from '../../hooks/pantalla.js';
import { autocompletar, rutValido, TIPO_LICENCIA } from '../../logica/evidencia.js';
import { prepararArchivo } from '../../utilidades/imagenes.js';
import { formatearRut } from '../../utilidades/texto.js';

// Se guarda como registro (mismo formato que el portal), pero deja las fechas SIN justificar:
// para cada día manda el justificativo más reciente.
export const SIN_JUSTIFICAR = 'NO SE HA JUSTIFICADO';

// Tipos de justificativo disponibles. Para agregar o quitar opciones basta con editar esta lista.
const TIPOS_JUSTIFICATIVO = [
  SIN_JUSTIFICAR,
  'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA',
  'EL APODERADO JUSTIFICA PERSONALMENTE',
  'EL APODERADO JUSTIFICA CON CORREO ELECTRÓNICO',
  'EL ALUMNO(A) INGRESA TARDE AL ESTABLECIMIENTO',
  'SUSPENDIDO COMO ACCIÓN DISCIPLINARIA',
];
// "Otro": el tipo se escribe a mano y se guarda ese texto (en MAYÚSCULAS, como los demás). En el
// Master de registro es el código 7: el texto va en la columna OBS (services/registroMaster.js).
export const TIPO_OTRO = 'OTRO';
export const MAX_TIPO_OTRO = 80;
export const tipoOtroParaGuardar = (texto) => texto.trim().replace(/\s+/g, ' ').toUpperCase();

// Texto corto para mostrar el motivo en las filas de la ficha
const MOTIVOS_CORTOS = {
  'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA': 'Licencia médica',
  'EL APODERADO JUSTIFICA PERSONALMENTE': 'Apoderado en persona',
  'EL APODERADO JUSTIFICA CON CORREO ELECTRÓNICO': 'Correo electrónico',
  'EL ALUMNO(A) INGRESA TARDE AL ESTABLECIMIENTO': 'Ingresa tarde',
  'SUSPENDIDO COMO ACCIÓN DISCIPLINARIA': 'Suspensión',
};
export const motivoCorto = (tipo) => {
  if (!tipo) return '';
  if (MOTIVOS_CORTOS[tipo]) return MOTIVOS_CORTOS[tipo];
  const t = tipo.toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

const TIPO_ATRASO = 'EL ALUMNO(A) INGRESA TARDE AL ESTABLECIMIENTO';
const TIPO_INASISTENCIA = 'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA';
const TIPO_SUSPENSION = 'SUSPENDIDO COMO ACCIÓN DISCIPLINARIA';
const TITULOS = { inasistencia: 'Justificar inasistencias', atraso: 'Justificar atrasos' };
// Tipos que corresponden a un solo tipo de registro (el back también lo valida)
const SOLO_PARA = { [TIPO_ATRASO]: 'atraso', [TIPO_SUSPENSION]: 'inasistencia' };

// Opciones del desplegable "Tipo" (components/ui/Desplegable.jsx) según lo que se justifica:
// "Ingresa tarde" solo en atrasos y "Suspendido" solo en inasistencias. Los textos largos hacen salto de línea.
const opcionesTipo = (aplicaA, soloDocumento = false) => TIPOS_JUSTIFICATIVO
  .filter((tipo) => !SOLO_PARA[tipo] || !aplicaA || SOLO_PARA[tipo] === aplicaA)
  .filter((tipo) => !soloDocumento || tipo !== SIN_JUSTIFICAR)
  .map((tipo) => ({ valor: tipo, label: tipo }))
  .concat({ valor: TIPO_OTRO, label: 'OTRO' });

// { desde, hasta } → "03-11" o "03-11 al 05-11"
const textoTramo = ({ desde, hasta }) => (desde === hasta
  ? fechaCorta(desde).slice(0, 5)
  : `${fechaCorta(desde).slice(0, 5)} al ${fechaCorta(hasta).slice(0, 5)}`);

// Panel inferior: se abre sobre la misma pantalla, así no hay que cambiar de ventana.
// aplicaA: 'inasistencia' | 'atraso' → el justificativo solo cubre ese tipo de registro.
// tramos: [{ desde, hasta }] con los días elegidos (StudentDetail los arma para no cubrir las faltas
// que quedan entre medio sin elegir). Con un solo tramo, las fechas se pueden ajustar (p. ej. para
// una licencia de varios días); con varios, se muestran y se justifican solo esos días.
// quitar: la selección ya estaba justificada → se propone "NO SE HA JUSTIFICADO".
// rut: del alumno (el OCR avisa si el documento es de otra persona).
// soloDocumento: solo adjunta un documento a días ya justificados (no crea justificativo).
// onGuardar({ tipo, rangos, duracionMs, aplicaA, documento: { blob, nombre } | null, medicoNombre, medicoRut })
export default function JustifySheet({
  abierto, onCerrar, resumen, tramos = [], aplicaA, quitar = false, rut, soloDocumento = false, onGuardar,
}) {
  const tipoInicial = quitar && !soloDocumento ? SIN_JUSTIFICAR : aplicaA === 'atraso' ? TIPO_ATRASO : TIPO_INASISTENCIA;
  const [tipo, setTipo] = useState(tipoInicial);
  const [otro, setOtro] = useState('');
  const varios = tramos.length > 1;
  const [fechas, setFechas] = useState(tramos[0] || { desde: '', hasta: '' });
  const inicioRegistro = useRef(null);
  const claveTramos = tramos.map(textoTramo).join('|');

  // Documento adjunto (evidencia) y lo que se leyó de él
  const [documento, setDocumento] = useState(null);
  const [leyendo, setLeyendo] = useState(false);
  const [avisosDoc, setAvisosDoc] = useState([]);
  const [completados, setCompletados] = useState([]);
  const [errorDoc, setErrorDoc] = useState('');
  const [medico, setMedico] = useState({ nombre: '', rut: '' });
  const [guardando, setGuardando] = useState(false);
  // Lo que el usuario cambió a mano: el OCR no lo pisa
  const editados = useRef({});
  const lectura = useRef(0);
  // Valores actuales para el autocompletado (la lectura termina después de varios renders)
  const actual = useRef({});
  actual.current = { tipo, fechas, medicoNombre: medico.nombre, medicoRut: medico.rut };

  useEffect(() => {
    if (abierto) {
      setFechas(tramos[0] || { desde: '', hasta: '' });
      inicioRegistro.current = performance.now();
    } else {
      inicioRegistro.current = null;
    }
  }, [abierto, claveTramos]);
  useEffect(() => {
    if (abierto) setTipo(tipoInicial);
  }, [abierto, tipoInicial]);
  useEffect(() => {
    // Cada vez que se abre, parte sin documento
    lectura.current += 1;
    editados.current = {};
    setDocumento(null);
    setLeyendo(false);
    setAvisosDoc([]);
    setCompletados([]);
    setErrorDoc('');
    setMedico({ nombre: '', rut: '' });
    setGuardando(false);
    setOtro('');
  }, [abierto]);

  const quitarDocumento = () => {
    lectura.current += 1;
    setDocumento(null);
    setLeyendo(false);
    setAvisosDoc([]);
    setCompletados([]);
    setErrorDoc('');
  };

  const elegirArchivo = async (archivo) => {
    quitarDocumento();
    const id = lectura.current;
    let preparado;
    try {
      preparado = await prepararArchivo(archivo);
    } catch (e) {
      setErrorDoc(e.message);
      return;
    }
    if (id !== lectura.current) return;
    setDocumento(preparado);
    setLeyendo(true);
    try {
      const { datos } = await leerEvidencia(preparado.blob, rut);
      if (id !== lectura.current) return; // se quitó o cambió el documento mientras se leía
      const { cambios, avisos, completados: hechos } = autocompletar(actual.current, datos, {
        editados: editados.current,
        tiposPermitidos: opcionesTipo(aplicaA, true).map((o) => o.valor),
        varios,
      });
      if (cambios.tipo) setTipo(cambios.tipo);
      if (cambios.fechas) setFechas(cambios.fechas);
      if (cambios.medicoNombre || cambios.medicoRut) {
        setMedico((m) => ({
          nombre: cambios.medicoNombre ?? m.nombre,
          rut: cambios.medicoRut ? formatearRut(cambios.medicoRut) : m.rut,
        }));
      }
      setAvisosDoc(avisos);
      setCompletados(hechos);
    } catch (e) {
      if (id !== lectura.current) return;
      setAvisosDoc([e.message || 'No se pudo leer el documento; completa los datos a mano.']);
    } finally {
      if (id === lectura.current) setLeyendo(false);
    }
  };

  // PC: pegar una captura (p. ej. de un correo) con Ctrl+V en cualquier parte del panel
  const pegar = (e) => {
    if (tipo === SIN_JUSTIFICAR) return;
    const archivo = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/') || f.type === 'application/pdf');
    if (!archivo) return;
    e.preventDefault();
    elegirArchivo(archivo);
  };
  // Mientras el panel está abierto se bloquea el scroll de la página de fondo
  useBloqueoScroll(abierto);
  if (!abierto) return null;
  const mal = !varios && fechas.desde && fechas.hasta && fechas.hasta < fechas.desde;
  // "No justificado" no lleva documento
  const soloSinDocumento = tipo === SIN_JUSTIFICAR;
  const conDocumento = Boolean(documento) && !soloSinDocumento;
  const rutMedicoInvalido = conDocumento && tipo === TIPO_LICENCIA && Boolean(medico.rut.trim()) && !rutValido(medico.rut);
  const esOtro = tipo === TIPO_OTRO;
  const ok = (varios || (fechas.desde && fechas.hasta && !mal))
    && !leyendo && !guardando && !rutMedicoInvalido && (!soloDocumento || conDocumento)
    && (!esOtro || Boolean(otro.trim()));

  return (
    <div className="overlay" onClick={onCerrar}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onPaste={pegar}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return;
          const duracionMs = inicioRegistro.current == null
            ? null
            : Math.round(performance.now() - inicioRegistro.current);
          const esLicencia = tipo === TIPO_LICENCIA;
          // Varios tramos: solo los días elegidos; uno: el rango (ajustable) del formulario
          setGuardando(true);
          try {
            await onGuardar?.({
              tipo: esOtro ? tipoOtroParaGuardar(otro) : tipo,
              rangos: varios ? tramos : [fechas],
              duracionMs,
              aplicaA,
              documento: conDocumento ? { blob: documento.blob, nombre: documento.nombre } : null,
              medicoNombre: conDocumento && esLicencia ? medico.nombre.trim() : '',
              medicoRut: conDocumento && esLicencia ? medico.rut.trim() : '',
            });
          } finally {
            setGuardando(false);
          }
        }}>
        <div className="grab" />
        <h2>{soloDocumento ? 'Adjuntar documento' : quitar ? 'Cambiar justificación' : TITULOS[aplicaA] || 'Agregar justificativo'}</h2>
        {resumen && <p className="muted">{resumen}</p>}
        <div className="field"><label htmlFor="tipo">Tipo</label>
          <Desplegable id="tipo" valor={tipo} opciones={opcionesTipo(aplicaA, soloDocumento)} multilinea
            onChange={(valor) => { editados.current.tipo = true; setTipo(valor); }} /></div>
        {esOtro && (
          <div className="field">
            <input id="tipo-otro" className="input" maxLength={MAX_TIPO_OTRO} value={otro} autoFocus required
              placeholder="Ej.: trámite en el Registro Civil" onChange={(e) => setOtro(e.target.value)} />
          </div>
        )}
        {varios ? (
          // Días no seguidos: se justifican solo estos (las faltas entre medio no elegidas quedan igual)
          <div className="field">
            <span className="muted">Días elegidos</span>
            <div className="tags start">
              {tramos.map((t) => <span key={textoTramo(t)} className="tag">{textoTramo(t)}</span>)}
            </div>
            <p className="muted">Se {tipo === SIN_JUSTIFICAR ? 'marcarán' : 'justificarán'} solo estos días; las faltas entre medio que no elegiste quedan como están.</p>
          </div>
        ) : (
          // Desde y Hasta con un solo calendario (primer clic desde, segundo hasta) o escribiéndolas
          <SelectorRango className="grid2" visibles ids={['d', 'h']} desde={fechas.desde} hasta={fechas.hasta}
            onChange={(nuevas) => { editados.current.fechas = true; setFechas(nuevas); }} />
        )}
        {mal && <p className="muted" style={{ color: 'var(--bad)' }}>La fecha final debe ser igual o posterior a la inicial.</p>}
        {tipo === SIN_JUSTIFICAR && <p className="muted">{varios ? 'Esos días' : 'Las fechas de este rango'} quedarán sin justificar.</p>}
        {!soloSinDocumento && (
          <DocumentoAdjunto documento={documento} leyendo={leyendo} avisos={avisosDoc} completados={completados}
            error={errorDoc} obligatorio={soloDocumento} onElegir={elegirArchivo} onQuitar={quitarDocumento}
            medico={medico} mostrarMedico={tipo === TIPO_LICENCIA} rutMedicoInvalido={rutMedicoInvalido}
            onMedico={(campo, valor) => {
              editados.current[campo === 'nombre' ? 'medicoNombre' : 'medicoRut'] = true;
              setMedico((m) => ({ ...m, [campo]: valor }));
            }} />
        )}
        <button className="btn" disabled={!ok}>
          {guardando ? 'Guardando…'
            : leyendo ? 'Leyendo documento…'
              : soloDocumento ? 'Guardar documento'
                : tipo === SIN_JUSTIFICAR ? 'Marcar como no justificado' : 'Guardar justificativo'}
        </button>
        <button type="button" className="btn ghost" onClick={onCerrar}>Cancelar</button>
      </form>
    </div>
  );
}
