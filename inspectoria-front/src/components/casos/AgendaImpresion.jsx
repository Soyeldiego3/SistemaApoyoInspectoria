import { createPortal } from 'react-dom';

// Agenda de citaciones para imprimir (Casos → Agenda → Exportar), sobre la hoja blanca de la vista
// previa (.ficha-papel) y en papel. Los datos los arma el back (services/agenda_impresion.js, el
// mismo que dibuja el PDF): así ambos coinciden. vista 'dias' trae dias; 'calendario', semanas.

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Versión para imprimir: oculta en pantalla; al imprimir se oculta el resto de la app (.ficha-impresion)
export default function AgendaImpresion({ datos }) {
  if (!datos) return null;
  return createPortal(
    <div className="ficha-impresion"><HojaAgenda datos={datos} /></div>,
    document.body,
  );
}

function Totales({ t }) {
  return (
    <p>
      {plural(t.citaciones, 'citación', 'citaciones')}
      {t.citaciones > 0 && ` · ${t.agendadas} agendadas · ${t.realizadas} realizadas · ${t.noAsistio} no asistió`}
    </p>
  );
}

export function HojaAgenda({ datos: d }) {
  if (!d) return null;
  return (
    <div className="hoja-ficha hoja-agenda">
      <header>
        <p>Colegio De La Salle · Inspectoría</p>
        <h1>{d.titulo}</h1>
        <h2>{d.subtitulo}</h2>
        <p>{d.emitida}</p>
      </header>
      <Totales t={d.totales} />

      {d.vista === 'calendario' ? d.semanas.map((semana) => (
        <section key={semana.etiqueta} className="hoja-agenda-semana">
          <h3>{semana.etiqueta}</h3>
          <table className="hoja-agenda-grilla">
            <colgroup><col className="hoja-agenda-col-hora" />{semana.dias.map((dia) => <col key={dia.fecha} />)}</colgroup>
            <thead>
              <tr>
                <th>Hora</th>
                {semana.dias.map((dia) => (
                  <th key={dia.fecha} className={dia.fuera ? 'fuera' : undefined}>
                    {dia.cabecera}
                    {dia.sinClases && <small>{dia.sinClases}</small>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {semana.filas.map((fila) => (
                <tr key={fila.hora}>
                  <th scope="row">{fila.hora} – {fila.horaFin}</th>
                  {fila.celdas.map((lista, i) => {
                    const dia = semana.dias[i];
                    const [c] = lista;
                    const clase = [(dia.fuera || dia.sinClases) && 'sin-clases', c && `estado-${c.estado}`].filter(Boolean).join(' ');
                    return (
                      <td key={dia.fecha} className={clase || undefined}>
                        {c && (
                          <>
                            <b>{c.alumno}{lista.length > 1 && ` (+${lista.length - 1})`}</b>
                            <small>{c.curso} · {c.estado === 'agendada' ? c.motivo : c.textoEstado}</small>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hoja-calendario-leyenda">
            <i /> Agendada <i className="estado-realizada" /> Realizada <i className="estado-no_asistio" /> No asistió
            <i className="sin-clases" /> Sin clases
          </p>
        </section>
      )) : d.dias.map((dia) => (
        <div key={dia.fecha} className="hoja-calendario-dia">
          <b>{dia.etiqueta}{dia.citaciones.length > 0 && ` · ${plural(dia.citaciones.length, 'citación', 'citaciones')}`}</b>
          {dia.sinClases && <p className="hoja-agenda-sin-clases">{dia.sinClases}</p>}
          {dia.citaciones.length ? (
            <table>
              <thead><tr><th>Hora</th><th>Alumno</th><th>Curso</th><th>Motivo</th><th>Lugar</th><th>Estado</th></tr></thead>
              <tbody>
                {dia.citaciones.map((c) => (
                  <tr key={`${c.hora}-${c.alumno}`}>
                    <td>{c.hora} – {c.horaFin}</td><td>{c.alumno}</td><td>{c.curso}</td><td>{c.motivo}</td>
                    <td>{c.lugar}</td><td>{c.textoEstado}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="hoja-agenda-vacio">Sin citaciones.</p>}
        </div>
      ))}

      <footer>Documento generado por el Sistema de Apoyo para Inspectoría</footer>
    </div>
  );
}
