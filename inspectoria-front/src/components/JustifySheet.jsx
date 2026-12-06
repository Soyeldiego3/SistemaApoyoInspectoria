import { useEffect, useRef, useState } from 'react';
import Desplegable from './Desplegable.jsx';
import { fechaCorta } from '../fechas.js';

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

// Opciones del desplegable "Tipo" (components/Desplegable.jsx) según lo que se justifica:
// "Ingresa tarde" solo en atrasos y "Suspendido" solo en inasistencias. Los textos largos hacen salto de línea.
const opcionesTipo = (aplicaA) => TIPOS_JUSTIFICATIVO
  .filter((tipo) => !SOLO_PARA[tipo] || !aplicaA || SOLO_PARA[tipo] === aplicaA)
  .map((tipo) => ({ valor: tipo, label: tipo }));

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
export default function JustifySheet({ abierto, onCerrar, resumen, tramos = [], aplicaA, quitar = false, onGuardar }) {
  const tipoInicial = quitar ? SIN_JUSTIFICAR : aplicaA === 'atraso' ? TIPO_ATRASO : TIPO_INASISTENCIA;
  const [tipo, setTipo] = useState(tipoInicial);
  const varios = tramos.length > 1;
  const [fechas, setFechas] = useState(tramos[0] || { desde: '', hasta: '' });
  const inicioRegistro = useRef(null);
  const claveTramos = tramos.map(textoTramo).join('|');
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
  // Mientras el panel está abierto se bloquea el scroll de la página de fondo.
  // Solo se bloquea <html>: si también se bloquea <body> (que mide 100% de alto), la página salta al inicio.
  useEffect(() => {
    if (!abierto) return;
    const html = document.documentElement;
    const posicion = window.scrollY;
    const prev = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prev;
      window.scrollTo(0, posicion);
    };
  }, [abierto]);
  if (!abierto) return null;
  const mal = !varios && fechas.desde && fechas.hasta && fechas.hasta < fechas.desde;
  const ok = varios || (fechas.desde && fechas.hasta && !mal);

  return (
    <div className="overlay" onClick={onCerrar}>
      <form className="sheet" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) {
            const duracionMs = inicioRegistro.current == null
              ? null
              : Math.round(performance.now() - inicioRegistro.current);
            // Varios tramos: solo los días elegidos; uno: el rango (ajustable) del formulario
            onGuardar?.({ tipo, rangos: varios ? tramos : [fechas], duracionMs, aplicaA });
          }
        }}>
        <div className="grab" />
        <h2>{quitar ? 'Cambiar justificación' : TITULOS[aplicaA] || 'Agregar justificativo'}</h2>
        {resumen && <p className="muted">{resumen}</p>}
        <div className="field"><label htmlFor="tipo">Tipo</label>
          <Desplegable id="tipo" valor={tipo} opciones={opcionesTipo(aplicaA)} onChange={setTipo} multilinea /></div>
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
          <div className="grid2">
            <div className="field"><label htmlFor="d">Desde</label>
              <input id="d" type="date" className="input" value={fechas.desde} onChange={(e) => setFechas({ ...fechas, desde: e.target.value })} /></div>
            <div className="field"><label htmlFor="h">Hasta</label>
              <input id="h" type="date" className="input" value={fechas.hasta} onChange={(e) => setFechas({ ...fechas, hasta: e.target.value })} /></div>
          </div>
        )}
        {mal && <p className="muted" style={{ color: 'var(--bad)' }}>La fecha final debe ser igual o posterior a la inicial.</p>}
        {tipo === SIN_JUSTIFICAR && <p className="muted">{varios ? 'Esos días' : 'Las fechas de este rango'} quedarán sin justificar.</p>}
        <button className="btn" disabled={!ok}>
          {tipo === SIN_JUSTIFICAR ? 'Marcar como no justificado' : 'Guardar justificativo'}
        </button>
        <button type="button" className="btn ghost" onClick={onCerrar}>Cancelar</button>
      </form>
    </div>
  );
}
