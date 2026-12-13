import { createPortal } from 'react-dom';

// Calendario o informe de inasistencias para imprimir (Gráficos → "Inasistencias día a día" →
// Imprimir), sobre la hoja blanca de la vista previa (.ficha-papel) y en papel. Los datos los arma el
// back (services/calendario_impresion.js, el mismo que dibuja el PDF): así ambos coinciden.
// datos: de GET /api/graficos/calendario (vista 'calendario' trae semanas; 'informe', masFaltas y dias)

const CABECERA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Versión para imprimir: oculta en pantalla; al imprimir se oculta el resto de la app (.ficha-impresion)
export default function CalendarioImpresion({ datos }) {
  if (!datos) return null;
  return createPortal(
    <div className="ficha-impresion"><HojaCalendario datos={datos} /></div>,
    document.body,
  );
}

// Un día de la grilla: número, cantidad de inasistencias (con su gris), feriado o "—"
function Celda({ c }) {
  if (c.estado === 'fuera') return <td className="fuera"><span className="hoja-calendario-num">{c.numero}</span></td>;
  const clase = c.estado === 'dato' && c.nivel >= 0 ? `nivel-${c.nivel}` : c.estado;
  return (
    <td className={clase}>
      <span className="hoja-calendario-num">{c.numero}</span>
      {c.estado === 'dato' && (
        <>
          <b>{c.inasistencias}</b>
          <small>{c.inasistencias === 1 ? 'inasistencia' : 'inasistencias'}</small>
        </>
      )}
      {c.estado === 'feriado' && <><b className="hoja-calendario-feriado">Feriado</b><small>{c.feriado}</small></>}
      {c.estado === 'sin-registro' && <b className="hoja-calendario-vacio">—</b>}
    </td>
  );
}

export function HojaCalendario({ datos: d }) {
  if (!d) return null;
  return (
    <div className="hoja-ficha">
      <header>
        <p>Colegio De La Salle · Inspectoría</p>
        <h1>{d.titulo}</h1>
        <h2>{d.subtitulo}</h2>
        <p>{d.emitida}</p>
      </header>
      <p>
        {plural(d.totales.dias, 'día', 'días')} con registro · {plural(d.totales.inasistencias, 'inasistencia', 'inasistencias')}
        {' '}({d.totales.sinJustificar} sin justificar)
      </p>

      {d.vista === 'calendario' ? (
        <section>
          <table className="hoja-calendario">
            <thead><tr>{CABECERA.map((dia) => <th key={dia}>{dia}</th>)}</tr></thead>
            <tbody>
              {d.semanas.map((semana) => (
                <tr key={semana[0].fecha}>{semana.map((c) => <Celda key={c.fecha} c={c} />)}</tr>
              ))}
            </tbody>
          </table>
          <p className="hoja-calendario-leyenda">
            Menos {[0, 1, 2, 3].map((n) => <i key={n} className={`nivel-${n}`} />)} Más inasistencias
            <i className="feriado" /> Feriado · — Sin registro
          </p>
        </section>
      ) : (
        <>
          <section>
            <h3>Alumnos con más inasistencias</h3>
            {d.masFaltas.length ? (
              <table>
                <thead><tr><th>N°</th><th>Alumno</th><th>Curso</th><th>Inasistencias</th><th>Sin justificar</th></tr></thead>
                <tbody>
                  {d.masFaltas.map((a, i) => (
                    <tr key={`${a.nombre}-${a.curso}`}>
                      <td>{i + 1}</td><td>{a.nombre}</td><td>{a.curso}</td><td>{a.total}</td>
                      <td>{a.sinJustificar ? <b>{a.sinJustificar}</b> : 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p>Sin inasistencias en el período.</p>}
          </section>
          <section>
            <h3>Alumnos de cada día</h3>
            {!d.dias.length && <p>Sin inasistencias en el período.</p>}
            {d.dias.map((dia) => (
              <div key={dia.fecha} className="hoja-calendario-dia">
                <b>{dia.etiqueta} · {plural(dia.alumnos.length, 'inasistencia', 'inasistencias')}</b>
                <table>
                  <thead><tr><th>Alumno</th><th>Curso</th><th>Estado</th></tr></thead>
                  <tbody>
                    {dia.alumnos.map((a) => (
                      <tr key={`${a.nombre}-${a.curso}`}>
                        <td>{a.nombre}</td><td>{a.curso}</td><td>{a.justificado ? 'Justificada' : <b>Sin justificar</b>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </section>
        </>
      )}

      <footer>Documento generado por el Sistema de Apoyo para Inspectoría</footer>
    </div>
  );
}
