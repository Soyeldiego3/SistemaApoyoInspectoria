import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import Desplegable from '../ui/Desplegable.jsx';
import SelectorHora, { NotaHorarios } from '../ui/SelectorHora.jsx';
import SelectorFecha from '../calendario/SelectorFecha.jsx';
import { crearCaso, crearCitacion, getAlumnos, getCasos } from '../../servicios/api.js';
import {
  ESTADOS_CASO, LUGAR_POR_DEFECTO, MOTIVOS, etiquetaMotivo, horaPropuesta, horariosDisponibles,
  enDias, proximoDiaHabil, useHorasOcupadas,
} from '../../logica/casos.js';
import { useFeriados } from '../../hooks/feriados.js';
import { fechaLocal } from '../../utilidades/fechas.js';
import { coincide, formatearRut } from '../../utilidades/texto.js';

// Panel "Nuevo caso": alumno (buscado aquí, o ya elegido si viene de su ficha o de una alerta),
// motivo, descripción y, opcionalmente, la primera citación al apoderado.
// Si el alumno ya tiene casos abiertos se avisa (con "Ver caso"), pero se puede abrir otro.
// La cita es de lunes a viernes (se propone el próximo día hábil) y la hora se elige de una lista
// con solo los horarios libres de ese día (08:00 a 17:30, bloques de 30 minutos); mientras no se
// elija otra, se usa la primera libre desde las 10:00.
// alumno: { rut, nombres, apellidos, curso } | null. inicial: { motivo, descripcion, clave_alerta }.
// onCreado({ caso, idCitacion }) al guardar. Si el caso se abrió pero la citación no se pudo
// agendar y se cierra el panel, también se informa con onCreado (idCitacion: null).

// Desde la tarjeta de un alumno en Auditoría → Alertas con 2 o más motivos (inicial.motivosAlerta:
// [{ clave, etiqueta, titulo, texto, motivo, pendiente }]) se elige por cuáles se cita: casillas con
// los pendientes marcados. La descripción y el Motivo siguen a los marcados (salvo que se cambien a
// mano), el caso se liga al primero marcado y onCreado devuelve clavesAlerta (los marcados).

export default function NuevoCasoSheet({ abierto, onCerrar, alumno = null, inicial = {}, onCreado }) {
  const motivosAlerta = inicial.motivosAlerta?.length >= 2 ? inicial.motivosAlerta : null;
  // Marcados al abrir: los pendientes (o el primero, si ninguno lo está)
  const marcadosIniciales = () => {
    if (!motivosAlerta) return [];
    const pendientes = motivosAlerta.filter((m) => m.pendiente).map((m) => m.clave);
    return pendientes.length ? pendientes : [motivosAlerta[0].clave];
  };
  // Los marcados en el orden de la tarjeta (pendientes primero, luego prioridad)
  const elegidos = (claves) => (motivosAlerta || []).filter((m) => claves.includes(m.clave));
  const descripcionDe = (claves) => elegidos(claves).map((m) => m.texto).join('\n').slice(0, 1000);
  const [marcados, setMarcados] = useState(marcadosIniciales);
  const [descripcionTocada, setDescripcionTocada] = useState(false);
  const [motivoTocado, setMotivoTocado] = useState(false);
  const [elegido, setElegido] = useState(alumno);
  const [q, setQ] = useState('');
  const [alumnos, setAlumnos] = useState(null);
  const [motivo, setMotivo] = useState(inicial.motivo || 'inasistencias');
  const [descripcion, setDescripcion] = useState(inicial.descripcion || '');
  const [citar, setCitar] = useState(true);
  const [fecha, setFecha] = useState(proximoDiaHabil);
  // Hora elegida en la lista ('' = la propuesta); si deja de estar libre, se usa la propuesta
  const [hora, setHora] = useState('');
  const [lugar, setLugar] = useState(LUGAR_POR_DEFECTO);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  // Casos abiertos del alumno elegido (para avisar antes de abrir otro)
  const [abiertos, setAbiertos] = useState([]);
  // Caso ya abierto en un intento anterior cuya citación no se pudo agendar: al reintentar
  // solo se agenda la citación (no se abre otro caso)
  const [casoPendiente, setCasoPendiente] = useState(null);
  const ocupadas = useHorasOcupadas(fecha, abierto && citar);
  // Feriados desde hoy hasta la fecha elegida (al menos un mes): no se cita en feriados
  const [fechaTocada, setFechaTocada] = useState(false);
  const feriados = useFeriados(enDias(0), /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha > enDias(31) ? fecha : enDias(31));

  // Al abrir: vuelve a los valores iniciales y, si no viene un alumno, carga la lista para buscar
  useEffect(() => {
    if (!abierto) return;
    setElegido(alumno);
    setQ('');
    const iniciales = marcadosIniciales();
    setMarcados(iniciales);
    setDescripcionTocada(false);
    setMotivoTocado(false);
    setMotivo((motivosAlerta && elegidos(iniciales)[0]?.motivo) || inicial.motivo || 'inasistencias');
    setDescripcion(motivosAlerta ? descripcionDe(iniciales) : inicial.descripcion || '');
    setCitar(true);
    setFecha(proximoDiaHabil(feriados));
    setFechaTocada(false);
    setHora('');
    setLugar(LUGAR_POR_DEFECTO);
    setError('');
    setCasoPendiente(null);
    if (!alumno && !alumnos) {
      getAlumnos().then((d) => setAlumnos(d.alumnos || [])).catch((e) => setError(e.message || 'No se pudieron cargar los alumnos.'));
    }
  }, [abierto]);

  // Al elegir un alumno se buscan sus casos abiertos; si falla la consulta, simplemente no se avisa
  const rutElegido = abierto ? elegido?.rut : null;
  useEffect(() => {
    setAbiertos([]);
    if (!rutElegido) return undefined;
    let activo = true;
    getCasos({ rut: rutElegido, estado: 'abiertos' })
      .then((r) => { if (activo) setAbiertos(r.casos || []); })
      .catch(() => {});
    return () => { activo = false; };
  }, [rutElegido]);

  // Si los feriados llegan después de abrir y la fecha propuesta es feriado, se pasa al próximo día hábil
  useEffect(() => {
    if (!fechaTocada && feriados.has(fecha)) setFecha(proximoDiaHabil(feriados));
  }, [feriados]);

  // Cerrar: si el caso ya quedó abierto (sin citación), se informa para que la pantalla se actualice
  const cerrar = () => {
    if (casoPendiente && onCreado) onCreado({ caso: casoPendiente, idCitacion: null });
    else onCerrar();
  };

  // Bloquea el scroll del fondo (solo <html>) mientras está abierto
  useEffect(() => {
    if (!abierto) return undefined;
    const html = document.documentElement;
    const posicion = window.scrollY;
    const prev = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prev;
      window.scrollTo(0, posicion);
    };
  }, [abierto]);

  // Escape cierra (salvo mientras guarda)
  useEffect(() => {
    if (!abierto) return undefined;
    const teclas = (e) => { if (e.key === 'Escape' && !guardando) cerrar(); };
    document.addEventListener('keydown', teclas);
    return () => document.removeEventListener('keydown', teclas);
  });

  if (!abierto) return null;

  const resultados = !elegido && q.trim() && alumnos
    ? alumnos.filter((a) => coincide(q, a.rut, a.nombres, a.apellidos, a.curso)).slice(0, 6)
    : [];
  // Horarios libres de la fecha y la hora que se usará (la elegida si sigue libre, o la propuesta)
  const disponibles = horariosDisponibles(fecha, ocupadas, feriados);
  const horaFinal = disponibles.includes(hora) ? hora : horaPropuesta(disponibles);

  // Marcar o desmarcar un motivo de la alerta: la descripción y el Motivo lo siguen (si no se cambiaron a mano)
  const alternarMotivo = (clave) => {
    const nuevos = marcados.includes(clave) ? marcados.filter((c) => c !== clave) : [...marcados, clave];
    setMarcados(nuevos);
    if (!descripcionTocada) setDescripcion(descripcionDe(nuevos));
    const primero = elegidos(nuevos)[0];
    if (!motivoTocado && primero) setMotivo(primero.motivo);
  };
  const sinMotivos = Boolean(motivosAlerta) && !marcados.length;
  // Con motivos de alerta, el caso se liga al primero marcado
  const claveAlerta = motivosAlerta ? elegidos(marcados)[0]?.clave : inicial.clave_alerta;

  const guardar = async (e) => {
    e.preventDefault();
    if (!elegido) return setError('Elige un alumno.');
    if (sinMotivos) return setError('Elige al menos un motivo.');
    if (citar && (!fecha || !horaFinal)) return setError('Elige una fecha con horarios disponibles.');
    setGuardando(true);
    setError('');
    try {
      // Si un intento anterior ya abrió el caso, solo falta la citación
      const caso = casoPendiente || (await crearCaso({
        rut: elegido.rut, motivo, descripcion, clave_alerta: claveAlerta || undefined,
      })).caso;
      let idCitacion = null;
      if (citar) {
        try {
          ({ idCitacion } = await crearCitacion(caso.id_caso, { fecha, hora: horaFinal, lugar }));
        } catch (err) {
          setCasoPendiente(caso);
          throw err;
        }
      }
      onCreado?.({ caso, idCitacion, clavesAlerta: motivosAlerta ? elegidos(marcados).map((m) => m.clave) : undefined });
    } catch (err) {
      setError(err.message || 'No se pudo abrir el caso.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="overlay" onClick={() => { if (!guardando) cerrar(); }}>
      <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="nuevo-caso-titulo"
        onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
        <div className="grab" />
        <h2 id="nuevo-caso-titulo">Nuevo caso</h2>

        {/* Alumno: elegido, o búsqueda */}
        {elegido ? (
          <div className="item caso-alumno">
            <div><b>{elegido.nombres} {elegido.apellidos}</b><span className="muted">{elegido.curso} · {formatearRut(elegido.rut)}</span></div>
            {!alumno && !casoPendiente && <button type="button" className="linkbtn" onClick={() => setElegido(null)}>Cambiar</button>}
          </div>
        ) : (
          <div className="field">
            <label htmlFor="caso-buscar">Alumno</label>
            <div className="searchbox">
              <Search size={18} aria-hidden="true" />
              <input id="caso-buscar" className="input" type="search" value={q} autoFocus
                placeholder={alumnos ? 'Nombre, RUT o curso' : 'Cargando alumnos…'} onChange={(e) => setQ(e.target.value)} />
            </div>
            {resultados.length > 0 && (
              <ul className="caso-resultados">
                {resultados.map((a) => (
                  <li key={a.rut}>
                    <button type="button" onClick={() => setElegido(a)}>
                      <b>{a.nombres} {a.apellidos}</b><span className="muted">{a.curso} · {formatearRut(a.rut)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {alumnos && q.trim() && !resultados.length && <p className="muted">Ningún alumno coincide.</p>}
          </div>
        )}

        {abiertos.length > 0 && (
          <div className="msg aviso" role="status">
            <p>
              {abiertos.length === 1 ? 'Este alumno ya tiene un caso abierto.' : `Este alumno ya tiene ${abiertos.length} casos abiertos.`}
              {' '}Puedes revisarlo o abrir otro igual.
            </p>
            <ul className="caso-existentes">
              {abiertos.map((c) => (
                <li key={c.id_caso}>
                  <span>{etiquetaMotivo(c.motivo)} · {ESTADOS_CASO[c.estado]?.label || c.estado}</span>
                  <Link to={`/casos/${c.id_caso}`} className="linkbtn" onClick={cerrar}>Ver caso</Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Desde una tarjeta de Auditoría con 2 o más motivos: por cuáles se cita (al agendar, solo
            esos quedan "Apoderado citado"). Con el caso ya abierto no se cambian */}
        {motivosAlerta && (
          <fieldset className="caso-motivos" disabled={Boolean(casoPendiente)}>
            <legend>Motivos de la citación</legend>
            {motivosAlerta.map((m) => (
              <label key={m.clave} className="row caso-check">
                <input type="checkbox" checked={marcados.includes(m.clave)} onChange={() => alternarMotivo(m.clave)} />
                <span><b>{m.etiqueta}:</b> {m.titulo}</span>
              </label>
            ))}
            {sinMotivos && <p className="muted" role="alert" style={{ color: 'var(--bad)' }}>Elige al menos un motivo.</p>}
          </fieldset>
        )}

        <div className="field">
          <label htmlFor="caso-motivo">Motivo</label>
          <Desplegable id="caso-motivo" valor={motivo} etiqueta="Motivo" opciones={MOTIVOS}
            onChange={(v) => { setMotivoTocado(true); setMotivo(v); }} />
        </div>
        <div className="field">
          <label htmlFor="caso-descripcion">Descripción (opcional)</label>
          <textarea id="caso-descripcion" className="input" rows={motivosAlerta ? 4 : 3} maxLength={1000} value={descripcion}
            onChange={(e) => { setDescripcionTocada(true); setDescripcion(e.target.value); }}
            placeholder="Ej.: faltas seguidas sin justificar en noviembre" />
        </div>

        <label className="row caso-check">
          <input type="checkbox" checked={citar} onChange={(e) => setCitar(e.target.checked)} />
          Citar al apoderado ahora
        </label>
        {citar && (
          <>
            <div className="grid2">
              <div className="field"><label htmlFor="caso-fecha">Fecha</label>
                {/* Solo días hábiles desde hoy: sin fines de semana ni feriados */}
                <SelectorFecha id="caso-fecha" valor={fecha} min={fechaLocal(new Date())} soloHabiles etiqueta="Fecha"
                  onChange={(v) => { setFecha(v); setFechaTocada(true); }} /></div>
              <SelectorHora id="caso-hora" hora={horaFinal} disponibles={disponibles} onChange={setHora} />
            </div>
            <NotaHorarios fecha={fecha} disponibles={disponibles} ocupadas={ocupadas} feriados={feriados} />
            <div className="field">
              <label htmlFor="caso-lugar">Lugar</label>
              <input id="caso-lugar" className="input" maxLength={120} value={lugar} onChange={(e) => setLugar(e.target.value)} />
            </div>
          </>
        )}

        {casoPendiente && (
          <p className="msg aviso" role="status">
            El caso N° {casoPendiente.id_caso} ya quedó abierto, pero falta la citación. Cambia la fecha u hora y vuelve
            a intentar, o desmarca "Citar al apoderado ahora" para terminar sin citar.
          </p>
        )}
        {error && <p className="msg error" role="alert">{error}</p>}
        <button type="submit" className="btn" disabled={guardando || !elegido || sinMotivos || (citar && !horaFinal)}>
          {guardando ? 'Guardando…'
            : casoPendiente ? (citar ? 'Agendar citación' : 'Terminar sin citar')
              : citar ? 'Abrir caso y citar' : 'Abrir caso'}
        </button>
        <button type="button" className="btn ghost" onClick={cerrar} disabled={guardando}>
          {casoPendiente ? 'Cerrar' : 'Cancelar'}
        </button>
      </form>
    </div>
  );
}
