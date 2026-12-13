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

export default function NuevoCasoSheet({ abierto, onCerrar, alumno = null, inicial = {}, onCreado }) {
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
    setMotivo(inicial.motivo || 'inasistencias');
    setDescripcion(inicial.descripcion || '');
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

  const guardar = async (e) => {
    e.preventDefault();
    if (!elegido) return setError('Elige un alumno.');
    if (citar && (!fecha || !horaFinal)) return setError('Elige una fecha con horarios disponibles.');
    setGuardando(true);
    setError('');
    try {
      // Si un intento anterior ya abrió el caso, solo falta la citación
      const caso = casoPendiente || (await crearCaso({
        rut: elegido.rut, motivo, descripcion, clave_alerta: inicial.clave_alerta || undefined,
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
      onCreado?.({ caso, idCitacion });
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

        <div className="field">
          <label htmlFor="caso-motivo">Motivo</label>
          <Desplegable id="caso-motivo" valor={motivo} onChange={setMotivo} etiqueta="Motivo" opciones={MOTIVOS} />
        </div>
        <div className="field">
          <label htmlFor="caso-descripcion">Descripción (opcional)</label>
          <textarea id="caso-descripcion" className="input" rows={3} maxLength={1000} value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)} placeholder="Ej.: faltas seguidas sin justificar en noviembre" />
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
        <button type="submit" className="btn" disabled={guardando || !elegido || (citar && !horaFinal)}>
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
