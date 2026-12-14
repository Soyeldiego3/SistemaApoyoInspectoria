// Tarjeta "Datos de demostración" de Ajustes (pages/Settings.jsx, solo admin y solo PC).
// "Completar meses anteriores" deja como pendiente solo lo de los últimos N meses: justifica las
// inasistencias y atrasos anteriores y, si se pide, marca las alertas viejas como revisadas y cierra
// los casos sin movimiento (services/demo_meses.js en el back). Primero muestra qué cambiaría
// (simulación) y solo aplica al confirmar. "Deshacer" revierte todo lo que hizo, también con revisión.
// El back guarda una copia de seguridad antes de escribir.
import { useState } from 'react';
import { completarMesesDemo, deshacerMesesDemo } from '../../servicios/api.js';
import { useAvisos } from '../../contextos/avisos.jsx';
import { fechaCorta } from '../../utilidades/fechas.js';
import { plural } from '../../utilidades/texto.js';
import Desplegable from '../ui/Desplegable.jsx';

const nombreMes = (fecha) => fecha.toLocaleDateString('es-CL', { month: 'long' });
// Verbo según la cantidad: v(1, 'queda', 'quedan') → 'queda'
const v = (n, singular, pluralTexto) => (n === 1 ? singular : pluralTexto);

// Opciones de "Dejar pendientes": de 1 mes (solo el actual) hasta los meses desde marzo
// (con más no hay nada que completar). Ej. en diciembre: 1..9.
export function opcionesMeses(ahora = new Date()) {
  const desdeMarzo = ahora.getMonth() >= 2 ? ahora.getMonth() - 2 : ahora.getMonth() + 10;
  const maximo = Math.min(12, Math.max(1, desdeMarzo));
  return Array.from({ length: maximo }, (_, i) => {
    const meses = i + 1;
    const inicio = new Date(ahora.getFullYear(), ahora.getMonth() - i, 1);
    return {
      valor: meses,
      label: meses === 1 ? `Solo este mes (${nombreMes(inicio)})` : `${meses} meses (desde ${nombreMes(inicio)})`,
    };
  });
}

// Líneas del resumen de "Completar"
export function lineasCompletar(r) {
  const lineas = [
    r.inasistencias.dias
      ? `${plural(r.inasistencias.dias, 'inasistencia')} ${v(r.inasistencias.dias, 'se justifica', 'se justifican')} (${plural(r.inasistencias.justificativos, 'justificativo')})`
      : 'No hay inasistencias pendientes antes de esa fecha',
    r.atrasos.dias
      ? `${plural(r.atrasos.dias, 'atraso')} ${v(r.atrasos.dias, 'se justifica', 'se justifican')}`
      : 'No hay atrasos pendientes antes de esa fecha',
  ];
  if (r.alertas) {
    lineas.push(r.alertas.revisadas
      ? `${plural(r.alertas.revisadas, 'alerta')} ${v(r.alertas.revisadas, 'queda revisada', 'quedan revisadas')}${r.alertas.siguenPendientes ? ` (${plural(r.alertas.siguenPendientes, 'sigue pendiente', 'siguen pendientes')} por faltas recientes)` : ''}`
      : 'Ninguna alerta cambia');
  }
  if (r.casos !== null && r.casos !== undefined) {
    lineas.push(r.citaciones ? `${plural(r.citaciones, 'citación', 'citaciones')} ${v(r.citaciones, 'pasa a realizada', 'pasan a realizadas')}` : 'Ninguna citación cambia');
    lineas.push(r.casos ? `${plural(r.casos, 'caso')} ${v(r.casos, 'se cierra', 'se cierran')}` : 'Ningún caso se cierra');
  }
  return lineas;
}

// Líneas del resumen de "Deshacer" (solo lo que cambia)
export function lineasDeshacer(r) {
  return [
    r.justificativos && `${plural(r.justificativos, 'justificativo')} ${v(r.justificativos, 'se elimina', 'se eliminan')}`,
    r.alertas && `${plural(r.alertas, 'alerta')} ${v(r.alertas, 'vuelve a pendiente', 'vuelven a pendientes')}`,
    r.citaciones && `${plural(r.citaciones, 'citación', 'citaciones')} ${v(r.citaciones, 'vuelve a agendada', 'vuelven a agendadas')}`,
    r.casos && `${plural(r.casos, 'caso')} ${v(r.casos, 'se reabre', 'se reabren')}`,
  ].filter(Boolean);
}

const TEXTO_RESPALDO = {
  creado: 'Antes se guardó una copia de seguridad.',
  sin_cambios: 'La copia de seguridad ya estaba al día.',
};

export default function DatosDemostracion() {
  const avisar = useAvisos();
  const [meses, setMeses] = useState(() => Math.min(2, opcionesMeses().length));
  const [alertas, setAlertas] = useState(true);
  const [casos, setCasos] = useState(false);
  // Revisión pendiente de confirmar: { accion: 'completar' | 'deshacer', resultado }
  const [revision, setRevision] = useState(null);
  const [ocupado, setOcupado] = useState(null); // null | 'revisar' | 'aplicar' | 'deshacer'
  const [error, setError] = useState('');

  const hacer = async (accion, fn) => {
    setOcupado(accion);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message || 'Algo falló. Inténtalo de nuevo.');
    } finally {
      setOcupado(null);
    }
  };

  // Cambiar una opción invalida la revisión mostrada
  const cambiar = (fijar) => (valor) => { fijar(valor); setRevision(null); };

  const revisarCompletar = () => hacer('revisar', async () => {
    const resultado = await completarMesesDemo({ meses, alertas, casos, simular: true });
    setRevision({ accion: 'completar', resultado });
  });

  const revisarDeshacer = () => hacer('deshacer', async () => {
    const resultado = await deshacerMesesDemo({ simular: true });
    if (!lineasDeshacer(resultado).length) {
      setRevision(null);
      avisar({ tipo: 'info', texto: 'No hay nada que deshacer.' });
      return;
    }
    setRevision({ accion: 'deshacer', resultado });
  });

  const aplicar = () => hacer('aplicar', async () => {
    const completar = revision.accion === 'completar';
    const resultado = completar
      ? await completarMesesDemo({ meses, alertas, casos })
      : await deshacerMesesDemo();
    setRevision(null);
    const respaldo = TEXTO_RESPALDO[resultado.respaldo] || 'No se pudo guardar la copia de seguridad previa.';
    avisar({
      tipo: 'ok',
      texto: `${completar ? 'Meses anteriores completados.' : 'Se deshizo lo completado.'} ${respaldo}`,
      duracion: 6000,
    });
  });

  const bloqueado = ocupado !== null;
  const lineas = revision
    ? (revision.accion === 'completar' ? lineasCompletar(revision.resultado) : lineasDeshacer(revision.resultado))
    : [];
  const sinCambios = revision?.accion === 'completar'
    && !revision.resultado.inasistencias.dias && !revision.resultado.atrasos.dias
    && !revision.resultado.alertas?.revisadas && !revision.resultado.citaciones && !revision.resultado.casos;

  return (
    <section className="card demo-datos">
      <h2>Datos de demostración</h2>
      <p className="muted">
        Deja como pendiente solo lo reciente, como si la inspectoría hubiera estado al día en los meses anteriores.
        Útil para presentar la app con datos del portal de prueba. Se puede deshacer.
      </p>

      <div className="demo-datos-opciones">
        <div className="row">
          <label htmlFor="demo-meses">Dejar pendientes</label>
          <Desplegable id="demo-meses" etiqueta="Dejar pendientes" disabled={bloqueado} valor={meses}
            opciones={opcionesMeses()} onChange={cambiar((v) => setMeses(Number(v)))} />
        </div>
        <label className="row demo-datos-check">
          <input type="checkbox" checked={alertas} disabled={bloqueado}
            onChange={(e) => cambiar(setAlertas)(e.target.checked)} />
          <span>Marcar como revisadas las alertas anteriores (en todos los períodos de Auditoría)</span>
        </label>
        <label className="row demo-datos-check">
          <input type="checkbox" checked={casos} disabled={bloqueado}
            onChange={(e) => cambiar(setCasos)(e.target.checked)} />
          <span>Dar por realizadas las citaciones anteriores y cerrar los casos sin movimiento</span>
        </label>
      </div>

      {error && <p className="msg error" role="alert">{error}</p>}

      {revision && (
        <div className="demo-datos-revision" role="status">
          <p>
            <strong>
              {revision.accion === 'completar'
                ? `Antes del ${fechaCorta(revision.resultado.corte)}:`
                : 'Al deshacer:'}
            </strong>
          </p>
          <ul>{lineas.map((l) => <li key={l}>{l}</li>)}</ul>
          <div className="demo-datos-acciones">
            <button type="button" className="btn ghost" disabled={bloqueado} onClick={() => setRevision(null)}>
              Cancelar
            </button>
            {!sinCambios && (
              <button type="button" className="btn" disabled={bloqueado} onClick={aplicar}>
                {ocupado === 'aplicar'
                  ? (revision.accion === 'completar' ? 'Aplicando…' : 'Deshaciendo…')
                  : (revision.accion === 'completar' ? 'Aplicar cambios' : 'Deshacer')}
              </button>
            )}
          </div>
        </div>
      )}

      {!revision && (
        <div className="demo-datos-acciones">
          <button type="button" className="btn ghost" disabled={bloqueado} onClick={revisarDeshacer}>
            {ocupado === 'deshacer' ? 'Revisando…' : 'Deshacer'}
          </button>
          <button type="button" className="btn" disabled={bloqueado} onClick={revisarCompletar}>
            {ocupado === 'revisar' ? 'Revisando…' : 'Completar meses anteriores'}
          </button>
        </div>
      )}
    </section>
  );
}
