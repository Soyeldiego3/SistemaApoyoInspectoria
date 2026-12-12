import { createPortal } from 'react-dom';
import { motivoCorto } from './JustifySheet.jsx';
import { fechaDeIso } from '../../logica/casos.js';
import { diaSemana, fechaCorta } from '../../utilidades/fechas.js';
import { formatearRut } from '../../utilidades/texto.js';

// Hoja para imprimir la ficha completa del alumno (botón "Imprimir" de la ficha).
// En pantalla está oculta; al imprimir se oculta el resto de la app (ver .ficha-impresion en index.css).
// Va directo en <body> para quedar fuera del layout de la app. El contenido (ContenidoFicha) es el
// mismo que muestra la vista previa de impresión, así lo que se ve es lo que se imprime.
export default function FichaImpresion(props) {
  if (!props.alumno) return null;
  return createPortal(
    <div className="ficha-impresion"><ContenidoFicha {...props} /></div>,
    document.body,
  );
}

// Contenido de la ficha (estilos en .hoja-ficha, index.css): encabezado, alumno, resumen y tablas.
// bitacora: línea de tiempo del alumno (GET /api/bitacora/:rut) solo si se marcó "Incluir bitácora";
// si no, null y la sección no sale (igual que ?bitacora=1 en ficha_pdf.js del back).
export function ContenidoFicha({
  alumno, resumen, inasistencias = [], atrasos = [], bitacora = null,
}) {
  if (!alumno) return null;
  const ahora = new Date();
  const emitida = `${ahora.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' })} a las ${ahora.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}`;
  const pct = resumen?.porcentajeAsistencia;
  const reincidente = (resumen?.atrasosSinJustificar ?? 0) >= 3;
  const estado = (r, justificadoTexto) => (r.justificado ? justificadoTexto : <b>Sin justificar</b>);
  // Columna "Documento" (documento adjunto como evidencia): solo si alguna fila lo tiene.
  // Igual que en ficha_pdf.js (back). Nunca se incluye el documento mismo.
  const docInasistencias = inasistencias.some((r) => r.adjunto);
  const docAtrasos = atrasos.some((r) => r.adjunto);

  return (
    <div className="hoja-ficha">
      <header>
        <p>Colegio De La Salle · Inspectoría</p>
        <h1>Ficha del alumno</h1>
        <p>Emitida el {emitida}</p>
      </header>

      <section>
        <h2>{alumno.nombres} {alumno.apellidos}</h2>
        <p>RUT: {formatearRut(alumno.rut)} · Curso: {alumno.curso}</p>
      </section>

      {resumen && (
        <section>
          <h3>Resumen</h3>
          <ul>
            <li>Inasistencias: {resumen.inasistencias} ({resumen.inasistenciasSinJustificar} sin justificar)</li>
            <li>
              Atrasos: {resumen.atrasos} ({resumen.atrasosSinJustificar} sin justificar){reincidente && ' · Reincidente'}
            </li>
            <li>
              Asistencia: {pct == null ? '—' : `${Math.round(pct * 100)}%`}
              {resumen.diasRegistrados > 0 && ` (${resumen.diasRegistrados - resumen.inasistencias} de ${resumen.diasRegistrados} días cargados)`}
            </li>
          </ul>
        </section>
      )}

      <section>
        <h3>Inasistencias</h3>
        {inasistencias.length ? (
          <table>
            <thead><tr><th>Fecha</th><th>Día</th><th>Estado</th><th>Motivo</th>{docInasistencias && <th>Documento</th>}</tr></thead>
            <tbody>
              {inasistencias.map((r) => (
                <tr key={r.fecha}>
                  <td>{fechaCorta(r.fecha)}</td>
                  <td>{diaSemana(r.fecha)}</td>
                  <td>{estado(r, 'Justificada')}</td>
                  <td>{r.justificado ? motivoCorto(r.motivo) : ''}</td>
                  {docInasistencias && <td>{r.adjunto ? 'Adjunto' : ''}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p>Sin inasistencias registradas.</p>}
      </section>

      <section>
        <h3>Atrasos</h3>
        {atrasos.length ? (
          <table>
            <thead><tr><th>Fecha</th><th>Día</th><th>Hora</th><th>Estado</th><th>Motivo</th>{docAtrasos && <th>Documento</th>}</tr></thead>
            <tbody>
              {atrasos.map((r) => (
                <tr key={r.id_atraso}>
                  <td>{fechaCorta(r.fecha)}</td>
                  <td>{diaSemana(r.fecha)}</td>
                  <td>{r.hora_llegada}</td>
                  <td>{estado(r, r.justificado_portal ? 'Justificado (portal)' : 'Justificado')}</td>
                  <td>{r.justificado ? motivoCorto(r.motivo) : ''}</td>
                  {docAtrasos && <td>{r.adjunto ? 'Adjunto' : ''}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p>Sin atrasos registrados.</p>}
      </section>

      {bitacora && (
        <section>
          <h3>Bitácora</h3>
          {bitacora.length ? (
            <table className="tabla-bitacora">
              <thead><tr><th>Fecha</th><th>Tipo</th><th>Detalle</th><th>Registró</th></tr></thead>
              <tbody>
                {bitacora.map((h) => (
                  <tr key={h.id}>
                    <td>{fechaCorta(h.fecha)}{h.hora ? ` ${h.hora}` : ''}</td>
                    <td>{h.titulo}</td>
                    <td>
                      {h.detalle}
                      {h.editado && <i>{h.detalle ? ' ' : ''}(editada el {fechaDeIso(h.editado.en)}{h.editado.por ? ` por ${h.editado.por}` : ''})</i>}
                    </td>
                    <td>{h.autor || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p>Sin registros en la bitácora.</p>}
        </section>
      )}

      <footer>Documento generado por el Sistema de Apoyo para Inspectoría</footer>
    </div>
  );
}
