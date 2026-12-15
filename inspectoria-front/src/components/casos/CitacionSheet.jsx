import { useEffect, useRef, useState } from 'react';
import Desplegable from '../ui/Desplegable.jsx';
import DocumentoAdjunto from '../alumnos/DocumentoAdjunto.jsx';
import SelectorHora, { NotaHorarios } from '../ui/SelectorHora.jsx';
import SelectorFecha from '../calendario/SelectorFecha.jsx';
import { actualizarCitacion, crearCitacion, leerActa, subirActa } from '../../servicios/api.js';
import { autocompletarActa } from '../../logica/acta.js';
import { prepararArchivo } from '../../utilidades/imagenes.js';
import {
  LUGAR_POR_DEFECTO, enDias, fechaHora, horaPropuesta, horariosDisponibles, proximoDiaHabil, useHorasOcupadas,
} from '../../logica/casos.js';
import { useFeriados } from '../../hooks/feriados.js';
import { useBloqueoScroll } from '../../hooks/pantalla.js';
import { fechaLocal } from '../../utilidades/fechas.js';
import { esPc } from '../../servicios/portal.js';

// Resultados posibles de una citación (la "agendada" es la de partida)
const RESULTADOS = [
  { valor: 'realizada', label: 'Realizada: el apoderado asistió' },
  { valor: 'no_asistio', label: 'No asistió' },
  { valor: 'cancelada', label: 'Cancelada' },
];

// Panel de citación con dos modos:
//  - 'nueva': fecha, hora y lugar de una nueva citación del caso idCaso. La hora se elige de una
//    lista con solo los horarios libres (08:00 a 17:30, bloques de 30 minutos), de lunes a viernes.
//  - 'resultado': cómo terminó la citación `citacion` (realizada, no asistió o cancelada). Si fue
//    realizada: acuerdos, compromiso firmado y fecha para revisar si el alumno cumple.
//    Con "realizada" se puede subir o fotografiar el acta firmada: se lee en el PC (OCR local) para completar
//    acuerdos, compromiso y fecha de revisión (lo leído se revisa antes de guardar) y la foto queda guardada,
//    cifrada, como respaldo de la reunión (components/casos/CaseDetail → "Ver acta firmada").
// alumno: texto con el nombre (para el resumen). onGuardado({ caso, idCitacion?, actaFallo? }) al guardar.
//   actaFallo: el mensaje si el resultado quedó guardado pero la foto del acta no se pudo guardar.
export default function CitacionSheet({ abierto, onCerrar, modo = 'nueva', idCaso, citacion, alumno, onGuardado }) {
  const esNueva = modo === 'nueva';
  const [fecha, setFecha] = useState(proximoDiaHabil);
  // Hora elegida en la lista ('' = la propuesta); si deja de estar libre, se usa la propuesta
  const [hora, setHora] = useState('');
  const ocupadas = useHorasOcupadas(fecha, abierto && esNueva);
  // Feriados desde hoy hasta la fecha elegida (al menos un mes): no se cita en feriados
  const [fechaTocada, setFechaTocada] = useState(false);
  const feriados = useFeriados(enDias(0), /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha > enDias(31) ? fecha : enDias(31));
  const [lugar, setLugar] = useState(LUGAR_POR_DEFECTO);
  const [estado, setEstado] = useState('realizada');
  const [acuerdos, setAcuerdos] = useState('');
  const [compromiso, setCompromiso] = useState(true);
  const [revisarEl, setRevisarEl] = useState(() => enDias(15));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  // Foto del acta: archivo ya reducido, lectura en curso, avisos y qué se completó (como JustifySheet)
  const [acta, setActa] = useState(null);
  const [leyendoActa, setLeyendoActa] = useState(false);
  const [avisosActa, setAvisosActa] = useState([]);
  const [completadosActa, setCompletadosActa] = useState([]);
  const [errorActa, setErrorActa] = useState('');
  const lectura = useRef(0);       // identifica la lectura vigente: una foto quitada o cambiada no completa nada
  const editados = useRef({});     // lo que el usuario escribió (o ya estaba guardado): la foto no lo pisa
  const actual = useRef({});

  // Al abrir: valores iniciales (si la citación ya tenía resultado, se parte de ese)
  useEffect(() => {
    if (!abierto) return;
    lectura.current += 1;
    const yaRegistrada = citacion?.estado === 'realizada';
    editados.current = yaRegistrada
      ? { acuerdos: Boolean(citacion.acuerdos), compromiso: citacion.compromiso != null, revisarEl: Boolean(citacion.revisar_el) }
      : {};
    setActa(null);
    setLeyendoActa(false);
    setAvisosActa([]);
    setCompletadosActa([]);
    setErrorActa('');
    setFecha(proximoDiaHabil(feriados));
    setFechaTocada(false);
    setHora('');
    setLugar(LUGAR_POR_DEFECTO);
    setEstado(citacion?.estado && citacion.estado !== 'agendada' ? citacion.estado : 'realizada');
    setAcuerdos(citacion?.acuerdos || '');
    setCompromiso(citacion?.compromiso ?? true);
    setRevisarEl(citacion?.revisar_el || enDias(15));
    setError('');
  }, [abierto]);

  // Si los feriados llegan después de abrir y la fecha propuesta es feriado, se pasa al próximo día hábil
  useEffect(() => {
    if (!fechaTocada && feriados.has(fecha)) setFecha(proximoDiaHabil(feriados));
  }, [feriados]);

  // Bloquea el scroll del fondo mientras está abierto
  useBloqueoScroll(abierto);

  // Escape cierra (salvo mientras guarda)
  useEffect(() => {
    if (!abierto) return undefined;
    const teclas = (e) => { if (e.key === 'Escape' && !guardando) onCerrar(); };
    document.addEventListener('keydown', teclas);
    return () => document.removeEventListener('keydown', teclas);
  }, [abierto, guardando, onCerrar]);

  if (!abierto) return null;
  actual.current = { acuerdos, compromiso, revisarEl };
  // Horarios libres de la fecha y la hora que se usará (la elegida si sigue libre, o la propuesta)
  const disponibles = horariosDisponibles(fecha, ocupadas, feriados);
  const horaFinal = disponibles.includes(hora) ? hora : horaPropuesta(disponibles);

  const quitarActa = () => {
    lectura.current += 1;
    setActa(null);
    setLeyendoActa(false);
    setAvisosActa([]);
    setCompletadosActa([]);
    setErrorActa('');
  };

  // Foto del acta: se reduce (sin EXIF/GPS), se lee en el PC y se completa lo que el usuario no escribió
  const elegirActa = async (archivo) => {
    quitarActa();
    const id = lectura.current;
    let preparada;
    try {
      preparada = await prepararArchivo(archivo);
    } catch (err) {
      setErrorActa(err.message);
      return;
    }
    if (id !== lectura.current) return;
    setActa(preparada);
    setLeyendoActa(true);
    try {
      const { datos, avisos } = await leerActa(citacion.id_citacion, preparada.blob);
      if (id !== lectura.current) return; // se quitó o cambió la foto mientras se leía
      const { cambios, avisos: omitidos, completados } = autocompletarActa(actual.current, datos, { editados: editados.current });
      if (cambios.acuerdos !== undefined) setAcuerdos(cambios.acuerdos);
      if (cambios.compromiso !== undefined) setCompromiso(cambios.compromiso);
      if (cambios.revisarEl) setRevisarEl(cambios.revisarEl);
      setAvisosActa([...(avisos || []), ...omitidos]);
      setCompletadosActa(completados);
    } catch (err) {
      if (id !== lectura.current) return;
      setAvisosActa([err.message || 'No se pudo leer el acta; completa el resultado a mano.']);
    } finally {
      if (id === lectura.current) setLeyendoActa(false);
    }
  };

  // PC: pegar una captura con Ctrl+V en cualquier parte del panel
  const pegar = (e) => {
    if (esNueva || estado !== 'realizada') return;
    const archivo = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/') || f.type === 'application/pdf');
    if (!archivo) return;
    e.preventDefault();
    elegirActa(archivo);
  };

  const guardar = async (e) => {
    e.preventDefault();
    if (esNueva && (!fecha || !horaFinal)) return setError('Elige una fecha con horarios disponibles.');
    setGuardando(true);
    setError('');
    try {
      let actaFallo = '';
      // La foto va primero: así la respuesta del caso ya trae el acta. Si no se puede guardar, el resultado
      // se guarda igual y se avisa.
      if (!esNueva && estado === 'realizada' && acta) {
        try {
          await subirActa(citacion.id_citacion, acta.blob, acta.nombre);
        } catch (err) {
          actaFallo = err.message || 'No se pudo guardar la foto del acta.';
        }
      }
      const respuesta = esNueva
        ? await crearCitacion(idCaso, { fecha, hora: horaFinal, lugar })
        : await actualizarCitacion(citacion.id_citacion, estado === 'realizada'
          ? { estado, acuerdos, compromiso, revisar_el: revisarEl || null }
          : { estado });
      onGuardado?.(actaFallo ? { ...respuesta, actaFallo } : respuesta);
    } catch (err) {
      setError(err.message || 'No se pudo guardar.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="overlay" onClick={() => { if (!guardando) onCerrar(); }}>
      <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="citacion-titulo"
        onClick={(e) => e.stopPropagation()} onSubmit={guardar} onPaste={pegar}>
        <div className="grab" />
        <h2 id="citacion-titulo">{esNueva ? 'Nueva citación' : 'Resultado de la citación'}</h2>
        {(alumno || citacion) && (
          <p className="muted">
            {alumno}{alumno && !esNueva ? ' · ' : ''}{!esNueva && `Citación del ${fechaHora(citacion)}`}
          </p>
        )}

        {esNueva ? (
          <>
            <div className="grid2">
              <div className="field"><label htmlFor="citacion-fecha">Fecha</label>
                {/* Solo días hábiles desde hoy: sin fines de semana ni feriados */}
                <SelectorFecha id="citacion-fecha" valor={fecha} min={fechaLocal(new Date())} soloHabiles etiqueta="Fecha"
                  onChange={(v) => { setFecha(v); setFechaTocada(true); }} /></div>
              <SelectorHora id="citacion-hora" hora={horaFinal} disponibles={disponibles} onChange={setHora} />
            </div>
            <NotaHorarios fecha={fecha} disponibles={disponibles} ocupadas={ocupadas} feriados={feriados} />
            <div className="field">
              <label htmlFor="citacion-lugar">Lugar</label>
              <input id="citacion-lugar" className="input" maxLength={120} value={lugar} onChange={(e) => setLugar(e.target.value)} />
            </div>
            <p className="muted">Después podrás ver e imprimir la carta para el apoderado.</p>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor="citacion-estado">¿Cómo terminó?</label>
              <Desplegable id="citacion-estado" valor={estado} onChange={setEstado} etiqueta="Resultado de la citación" opciones={RESULTADOS} />
            </div>
            {estado === 'realizada' && (
              <>
                <DocumentoAdjunto documento={acta} leyendo={leyendoActa} avisos={avisosActa} completados={completadosActa}
                  error={errorActa} onElegir={elegirActa} onQuitar={quitarActa}
                  etiqueta="Acta firmada" textoArchivo={esPc ? 'Subir foto del acta' : undefined}
                  ayuda={`Fotografía el acta que llenaste a mano${esPc ? ' o sube la foto (también puedes pegar una captura con Ctrl+V)' : ''}. `
                    + 'Se leen los acuerdos, la casilla del compromiso y la fecha de revisión para completar el resultado; '
                    + 'revísalos antes de guardar. La foto queda guardada como respaldo.'} />
                <div className="field">
                  <label htmlFor="citacion-acuerdos">Acuerdos (opcional)</label>
                  <textarea id="citacion-acuerdos" className="input" rows={4} maxLength={2000} value={acuerdos}
                    onChange={(e) => { editados.current.acuerdos = true; setAcuerdos(e.target.value); }}
                    placeholder="Ej.: el apoderado se compromete a justificar cada falta al día siguiente" />
                </div>
                <label className="row caso-check">
                  <input type="checkbox" checked={compromiso}
                    onChange={(e) => { editados.current.compromiso = true; setCompromiso(e.target.checked); }} />
                  El apoderado firmó un compromiso
                </label>
                <div className="field">
                  <label htmlFor="citacion-revisar">Revisar el</label>
                  <SelectorFecha id="citacion-revisar" valor={revisarEl} etiqueta="Revisar el"
                    onChange={(v) => { editados.current.revisarEl = true; setRevisarEl(v); }} />
                </div>
                <p className="muted">El caso pasa a "En seguimiento": si el alumno vuelve a faltar sin justificar, se marcará como "Reincide".</p>
              </>
            )}
            {estado === 'no_asistio' && <p className="muted">Puedes agendar una nueva citación desde el caso.</p>}
          </>
        )}

        {error && <p className="msg error" role="alert">{error}</p>}
        <button type="submit" className="btn" disabled={guardando || leyendoActa || (esNueva && !horaFinal)}>
          {guardando ? 'Guardando…' : esNueva ? 'Agendar citación' : 'Guardar resultado'}
        </button>
        <button type="button" className="btn ghost" onClick={onCerrar} disabled={guardando}>Cancelar</button>
      </form>
    </div>
  );
}
