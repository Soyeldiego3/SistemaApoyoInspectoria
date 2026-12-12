import { createPortal } from 'react-dom';
import { etiquetaMotivo } from '../../logica/casos.js';
import { fechaCorta } from '../../utilidades/fechas.js';

// Informe mensual (Gráficos → "Informe mensual"): el mismo contenido del PDF que arma el back
// (services/informe_mensual.js), en HTML sobre la hoja blanca de la vista previa (.ficha-papel)
// y para imprimir. Estilos de la ficha (.hoja-ficha, index.css). Si se cambia uno, cambiar el otro.
// informe: { curso, mes, anterior } de GET /api/graficos/informe-mensual/datos

const RESULTADOS = {
  realizada: 'Realizada', no_asistio: 'No asistió', cancelada: 'Cancelada', agendada: 'Pendiente',
};
const coma = (n) => String(n).replace('.', ',');
const pct = (n) => (n == null ? '—' : `${coma(n)} %`);
const numero = (n) => (n == null ? '—' : String(n));
// Diferencia con el mes anterior: '+1,2 pts', '-3', 'Sin cambio' o '—' si falta un dato
const diferencia = (actual, anterior, sufijo = '') => {
  if (actual == null || anterior == null) return '—';
  const d = Math.round((actual - anterior) * 10) / 10;
  if (d === 0) return 'Sin cambio';
  return `${d > 0 ? '+' : '-'}${coma(Math.abs(d))}${sufijo}`;
};
// Muestra en negrita lo que queda sin justificar (como el PDF)
const enNegrita = (n) => (n ? <b>{n}</b> : 0);

// Versión para imprimir: oculta en pantalla; al imprimir se oculta el resto de la app (.ficha-impresion)
export default function InformeImpresion({ informe }) {
  if (!informe) return null;
  return createPortal(
    <div className="ficha-impresion"><ContenidoInforme informe={informe} /></div>,
    document.body,
  );
}

export function ContenidoInforme({ informe }) {
  if (!informe) return null;
  const { curso, mes, anterior } = informe;
  const ahora = new Date();
  const emitido = `${ahora.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' })} a las ${ahora.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}`;
  const nombreMes = (resumen) => resumen.nombre.split(' ')[0];
  const filas = [
    ['Asistencia (días presentes)', 'asistencia', pct, ' pts'],
    ['Inasistencias', 'inasistencias', numero],
    ['Inasistencias justificadas', 'pctInasistenciasJustificadas', pct, ' pts'],
    ['Atrasos', 'atrasos', numero],
    ['Atrasos justificados', 'pctAtrasosJustificados', pct, ' pts'],
    ['Alumnos bajo el 85 % (año)', 'bajo85', numero],
    ['Alumnos en riesgo, 85 a 90 % (año)', 'enRiesgo', numero],
    ['Casos abiertos en el mes', 'casosAbiertos', numero],
    ['Citaciones del mes', 'citaciones', numero],
  ];
  const { casos } = mes;
  const motivos = Object.entries(casos.porMotivo).map(([m, n]) => `${etiquetaMotivo(m)} ${n}`).join(', ');
  // '2 realizadas', '1 pendiente'… (solo los estados que tienen alguna)
  const cuenta = (estado, uno, varios) => {
    const n = casos.citaciones.filter((c) => c.estado === estado).length;
    return n ? `${n} ${n === 1 ? uno : varios}` : '';
  };
  const detalleCitaciones = [
    cuenta('realizada', 'realizada', 'realizadas'), cuenta('no_asistio', 'no asistió', 'no asistieron'),
    cuenta('cancelada', 'cancelada', 'canceladas'), cuenta('agendada', 'pendiente', 'pendientes'),
  ].filter(Boolean).join(', ');

  return (
    <div className="hoja-ficha">
      <header>
        <p>Colegio De La Salle · Inspectoría</p>
        <h1>Informe mensual</h1>
        <h2>{mes.nombre} · {curso || 'Todos los cursos'}</h2>
        <p>Emitido el {emitido}</p>
        <p>
          Datos: {mes.dias} {mes.dias === 1 ? 'día' : 'días'} con registro, del {fechaCorta(mes.primera)} al {fechaCorta(mes.ultima)}
          {mes.enCurso ? ' (mes en curso)' : ''}.
        </p>
      </header>

      <section>
        <h3>Resumen</h3>
        <table>
          <thead>
            <tr><th>Indicador</th><th>{nombreMes(mes)}</th><th>{anterior ? nombreMes(anterior) : 'Mes anterior'}</th><th>Diferencia</th></tr>
          </thead>
          <tbody>
            {filas.map(([indicador, campo, formato, sufijo]) => (
              <tr key={campo}>
                <td>{indicador}</td>
                <td>{formato(mes[campo])}</td>
                <td>{anterior ? formato(anterior[campo]) : '—'}</td>
                <td>{diferencia(mes[campo], anterior?.[campo], sufijo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!anterior && <p>No hay datos descargados del mes anterior para comparar.</p>}
      </section>

      {!curso && mes.porCurso.length > 0 && (
        <section>
          <h3>Asistencia por curso</h3>
          <table>
            <thead>
              <tr><th>Curso</th><th>Asistencia</th><th>Inasistencias</th><th>Sin justificar</th><th>Atrasos</th><th>Sin justificar</th></tr>
            </thead>
            <tbody>
              {mes.porCurso.map((c) => (
                <tr key={c.curso}>
                  <td>{c.curso}</td>
                  <td>{pct(c.asistencia)}</td>
                  <td>{c.inasistencias}</td>
                  <td>{enNegrita(c.inasistenciasSinJustificar)}</td>
                  <td>{c.atrasos}</td>
                  <td>{enNegrita(c.atrasosSinJustificar)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <h3>Alumnos bajo el 85 % o en riesgo</h3>
        <p>
          Asistencia del año hasta el {fechaCorta(mes.hasta)}. El 85 % es el mínimo de asistencia para la promoción.
          {mes.faltanMeses ? ' El % considera solo los meses descargados.' : ''}
        </p>
        {mes.riesgo.length ? (
          <table>
            <thead>
              <tr><th>Alumno</th><th>Curso</th><th>Asistencia del año</th><th>Faltas (sin justificar)</th><th>Situación</th></tr>
            </thead>
            <tbody>
              {mes.riesgo.map((a) => (
                <tr key={`${a.apellidos}-${a.nombres}-${a.curso}`}>
                  <td>{a.apellidos}, {a.nombres}</td>
                  <td>{a.curso}</td>
                  <td>{pct(a.porcentaje)}</td>
                  <td>{a.faltas} ({a.sinJustificar})</td>
                  <td>{a.nivel === 'bajo' ? <b>Bajo 85 %</b> : 'En riesgo'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p>Ningún alumno bajo el 85 % ni en riesgo.</p>}
      </section>

      <section>
        <h3>Casos y citaciones</h3>
        <p>
          Casos abiertos en el mes: {casos.abiertos}{motivos ? ` (${motivos})` : ''} · Cerrados en el mes: {casos.cerrados}
          {' · '}Abiertos al cierre del mes: {casos.abiertosAlCierre}
        </p>
        <p>Citaciones del mes: {casos.citaciones.length}{detalleCitaciones ? ` (${detalleCitaciones})` : ''}</p>
        {casos.citaciones.length > 0 && (
          <table>
            <thead>
              <tr><th>Fecha</th><th>Hora</th><th>Alumno</th><th>Curso</th><th>Resultado</th><th>Compromiso</th></tr>
            </thead>
            <tbody>
              {casos.citaciones.map((c) => (
                <tr key={`${c.fecha}-${c.hora}-${c.apellidos}`}>
                  <td>{fechaCorta(c.fecha)}</td>
                  <td>{c.hora}</td>
                  <td>{c.apellidos}, {c.nombres}</td>
                  <td>{c.curso || ''}</td>
                  <td>{RESULTADOS[c.estado] || c.estado}</td>
                  <td>{c.estado === 'realizada' && c.compromiso !== null ? (c.compromiso ? 'Firmado' : 'Sin firmar') : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <footer>Documento generado por el Sistema de Apoyo para Inspectoría</footer>
    </div>
  );
}
