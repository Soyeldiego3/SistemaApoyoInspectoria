import { useState } from 'react';
import { CalendarPlus, FileText, RefreshCw, Trash2 } from 'lucide-react';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import Subsecciones from '../components/ui/Subsecciones.jsx';
import MenuAcciones from '../components/ui/MenuAcciones.jsx';
import TarjetaKpi from '../components/ui/TarjetaKpi.jsx';
import MiniBarras from '../components/graficos/MiniBarras.jsx';
import MiniLinea from '../components/graficos/MiniLinea.jsx';
import BarraSegmentada from '../components/graficos/BarraSegmentada.jsx';
import Desplegable from '../components/ui/Desplegable.jsx';
import CampoSugerencias from '../components/ui/CampoSugerencias.jsx';
import Interruptor from '../components/ui/Interruptor.jsx';
import LeyendaSeries from '../components/graficos/LeyendaSeries.jsx';
import TablaGestion from '../components/ui/TablaGestion.jsx';
import Segmented from '../components/ui/Segmented.jsx';
import ModoVista from '../components/ui/ModoVista.jsx';
import Paginacion from '../components/ui/Paginacion.jsx';
import BotonOrden from '../components/ui/BotonOrden.jsx';
import RangoSlider from '../components/ui/RangoSlider.jsx';
import SinClases from '../components/ui/SinClases.jsx';
import DialogoConfirmar from '../components/ui/DialogoConfirmar.jsx';
import { TarjetaError } from '../components/ui/PantallaError.jsx';
import { resumenError } from '../utilidades/errores.js';
import { ORDENES_ALERTAS } from '../logica/filtrosAuditar.js';
import { gruposAsignatura } from '../logica/observaciones.js';
import { MODOS, PALETAS, useTema } from '../contextos/tema.jsx';

// Guía de estilo (Fase 1 del rediseño): muestra los componentes del sistema de diseño con
// DATOS DE EJEMPLO INVENTADOS (no hay datos de alumnos). Solo existe en desarrollo (ver App.jsx).

const ASISTENCIA_20_DIAS = [94, 95, 93, 96, 92, 88, 95, 96, 97, 94, 91, 86, 95, 96, 94, 97, 95, 93, 96, 95];
const ATRASOS_20_DIAS = [12, 9, 14, 11, 8, 15, 10, 9, 7, 12, 13, 9, 8, 11, 10, 6, 9, 12, 8, 7];
const CURSOS = ['7°A', '7°B', '8°A', '8°B', '1°M A', '2°M A', '3°M B', '4°M A'];

// Filas de ejemplo para la tabla: nombres genéricos, sin RUT ni datos reales
const FILAS_EJEMPLO = Array.from({ length: 34 }, (_, i) => ({
  id: i + 1,
  nombre: `Estudiante de ejemplo ${String(i + 1).padStart(2, '0')}`,
  curso: CURSOS[i % CURSOS.length],
  inasistencias: (i * 7) % 9,
  atrasos: (i * 5) % 6,
  pendientes: (i * 3) % 4,
}));

const SUBSECCIONES = [
  { id: 'componentes', label: 'Componentes' },
  { id: 'tabla', label: 'Tabla de gestión', cantidad: FILAS_EJEMPLO.length },
  { id: 'base', label: 'Clases base' },
];

const SERIES = [
  { id: 'asistencia', etiqueta: 'Asistencia', color: 'var(--graf-1)' },
  { id: 'atrasos', etiqueta: 'Atrasos', color: 'var(--graf-2)' },
  { id: 'inasistencias', etiqueta: 'Inasistencias', color: 'var(--graf-3)' },
];

export default function GuiaEstilo() {
  const { modo, paleta, cambiarModo, cambiarPaleta } = useTema();
  const [seccion, setSeccion] = useState('componentes');
  const [comparar, setComparar] = useState(false);
  const [series, setSeries] = useState(['asistencia', 'atrasos']);
  const [seg, setSeg] = useState('mes');
  const [modoVista, setModoVista] = useState('lista');
  const [pagina, setPagina] = useState(1);
  const [orden, setOrden] = useState('alta');
  const [aviso, setAviso] = useState('');
  const [rango, setRango] = useState({ desde: 2, hasta: 9 });
  const [asignatura, setAsignatura] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const accion = (texto) => () => setAviso(`Acción de ejemplo: ${texto}`);

  return (
    <>
      <EncabezadoPagina titulo="Guía de estilo" subtitulo="Solo en desarrollo · datos de ejemplo inventados"
        acciones={(
          <>
            <button type="button" className="btn" onClick={accion('Sincronizar')}><RefreshCw size={16} /> Sincronizar</button>
            <MenuAcciones opciones={[
              { id: 'informe', label: 'Generar informe', Icono: FileText, onClick: accion('Generar informe') },
              { id: 'citar', label: 'Nueva citación', Icono: CalendarPlus, onClick: accion('Nueva citación') },
              { id: 'borrar', label: 'Acción peligrosa', peligro: true, onClick: accion('Acción peligrosa') },
            ]} />
          </>
        )}>
        <Subsecciones opciones={SUBSECCIONES} valor={seccion} onChange={setSeccion} etiqueta="Secciones de la guía" />
      </EncabezadoPagina>

      <section className="card row" style={{ flexWrap: 'wrap', justifyContent: 'flex-start' }} aria-label="Tema de prueba">
        <div className="field" style={{ minWidth: 180 }}><label className="etiqueta" htmlFor="guia-modo">Modo</label>
          <Desplegable id="guia-modo" valor={modo} onChange={cambiarModo} etiqueta="Modo"
            opciones={MODOS.map((m) => ({ valor: m.id, label: m.label }))} />
        </div>
        <div className="field" style={{ minWidth: 180 }}><label className="etiqueta" htmlFor="guia-paleta">Paleta</label>
          <Desplegable id="guia-paleta" valor={paleta} onChange={cambiarPaleta} etiqueta="Paleta"
            opciones={PALETAS.map((p) => ({ valor: p.id, label: p.label }))} />
        </div>
      </section>

      {aviso && <p className="msg" role="status">{aviso}</p>}

      {seccion === 'componentes' && (
        <>
          <section className="card">
            <div className="card-cab">
              <h2>Asistencia de hoy</h2>
              <MenuAcciones opciones={[{ id: 'ver', label: 'Ver detalle', onClick: accion('Ver detalle') }]} />
            </div>
            <div className="grupo-kpi">
              <TarjetaKpi etiqueta="Asistencia" valor={95.1} sufijo="%" formato={{ maximumFractionDigits: 1 }}
                variacion={1.2} sufijoVariacion="%">
                <MiniBarras valores={ASISTENCIA_20_DIAS} umbrales={{ ok: 90, warn: 85 }} marcar={ASISTENCIA_20_DIAS.length - 1}
                  etiqueta="Asistencia de los últimos 20 días, de 86% a 97%" />
              </TarjetaKpi>
              <TarjetaKpi etiqueta="Atrasos hoy" valor={7} variacion={-4} invertir>
                <MiniLinea valores={ATRASOS_20_DIAS} etiqueta="Atrasos de los últimos 20 días, de 6 a 15" />
              </TarjetaKpi>
              <TarjetaKpi etiqueta="Pendientes por justificar" valor={41} variacion={3} invertir>
                <BarraSegmentada segmentos={[
                  { id: 'just', etiqueta: 'Justificadas', valor: 120, color: 'var(--ok)' },
                  { id: 'rev', etiqueta: 'En revisión', valor: 18, color: 'var(--warn)' },
                  { id: 'pend', etiqueta: 'Pendientes', valor: 41, color: 'var(--bad)' },
                ]} />
              </TarjetaKpi>
              {/* Con cifras: varias cifras animadas lado a lado, cada una con su rótulo */}
              <TarjetaKpi etiqueta="Reincidencia (ejemplo)" detalle="Texto que explica qué mide cada cifra"
                cifras={[
                  { valor: 100, sufijo: '%', rotulo: 'detectados' },
                  { valor: 2, sufijo: '/3', rotulo: 'con caso' },
                ]}
                ayuda="3 alumnos · Meta 100%" />
            </div>
          </section>

          <div className="cols2">
            <section className="card">
              <div className="card-cab"><h2>Justificaciones por motivo</h2></div>
              <BarraSegmentada conDetalle segmentos={[
                { id: 'lic', etiqueta: 'Licencia médica', valor: 64, color: 'var(--graf-1)' },
                { id: 'per', etiqueta: 'Apoderado en persona', valor: 31, color: 'var(--graf-2)' },
                { id: 'cor', etiqueta: 'Correo electrónico', valor: 18, color: 'var(--graf-3)' },
                { id: 'otr', etiqueta: 'Otros', valor: 7, color: 'var(--muted)' },
              ]} />
            </section>
            <section className="card" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
              <div className="card-cab" style={{ marginBottom: 0 }}><h2>Controles de gráficos</h2></div>
              <LeyendaSeries series={SERIES} visibles={series} onCambiar={setSeries} />
              <p className="muted">Series visibles: {series.join(', ')}</p>
              <Interruptor activo={comparar} onCambiar={setComparar} etiqueta="Vs. período anterior" />
              <Segmented opciones={[{ id: 'semana', label: 'Semana' }, { id: 'mes', label: 'Mes' }, { id: 'anio', label: 'Año' }]}
                valor={seg} onChange={setSeg} />
              {/* ModoVista: lista / calendario con íconos (ficha del alumno y Casos → Agenda) */}
              <div><ModoVista valor={modoVista} onChange={setModoVista} /></div>
              {/* Paginacion: la usan TablaGestion y los grupos de Auditoría → Alertas. Cada lista paginada va
                  dentro de ListaEstable (no se achica al pasar de página; la usa la tabla de abajo) */}
              <Paginacion pagina={pagina} total={7} onCambiar={setPagina} etiqueta="Páginas de ejemplo" />
              {/* BotonOrden: cicla el orden (Auditoría → Alertas y Alumnos); ancho fijo = texto más largo */}
              <div><BotonOrden opciones={ORDENES_ALERTAS} valor={orden} onChange={setOrden} /></div>
              <div><BotonOrden opciones={ORDENES_ALERTAS} valor="" onChange={() => {}} deshabilitado titulo="Deshabilitado" /></div>
              {/* RangoSlider: normal, compacto (barra de Alumnos) y deshabilitado ("Al día") */}
              <RangoSlider min={1} max={12} desde={rango.desde} hasta={rango.hasta} onChange={setRango}
                etiqueta="Cantidad de inasistencias" unidad="inasistencias" />
              <RangoSlider compacto min={1} max={12} desde={rango.desde} hasta={rango.hasta} onChange={setRango}
                etiqueta="Cantidad" unidad="pendientes" />
              <RangoSlider compacto deshabilitado min={0} max={0} desde={0} hasta={0} onChange={() => {}}
                etiqueta="Cantidad" unidad="pendientes" titulo="Deshabilitado" />
              {/* DialogoConfirmar: confirmación con el aspecto de la app, en vez de window.confirm
                  (Ajustes → Teléfonos conectados → Desconectar) */}
              <div>
                <button type="button" className="btn ghost" style={{ width: 'auto' }} onClick={() => setConfirmando(true)}>
                  <Trash2 size={16} aria-hidden="true" /> Abrir confirmación
                </button>
              </div>
              <DialogoConfirmar abierto={confirmando} titulo="¿Eliminar el elemento de ejemplo?" Icono={Trash2} peligro
                textoConfirmar="Eliminar" onCancelar={() => setConfirmando(false)}
                onConfirmar={() => { setConfirmando(false); setAviso('Acción de ejemplo: Eliminar'); }}>
                <p>No se puede deshacer. Esto es solo un ejemplo: no borra nada.</p>
              </DialogoConfirmar>
            </section>
          </div>
        </>
      )}

      {seccion === 'tabla' && (
        <section className="card">
          <div className="card-cab"><h2>Requiere atención</h2></div>
          <TablaGestion
            etiqueta="Alumnos de ejemplo"
            filas={FILAS_EJEMPLO}
            clave={(f) => f.id}
            buscar
            placeholder="Buscar alumno o curso"
            pestanas={[
              { id: 'todos', label: 'Todos' },
              { id: 'pendientes', label: 'Sin justificar', filtro: (f) => f.pendientes > 0 },
              { id: 'reincidentes', label: 'Reincidentes', filtro: (f) => f.atrasos >= 3 },
            ]}
            columnas={[
              { id: 'nombre', titulo: 'Alumno', valor: (f) => f.nombre, ordenable: true, render: (f) => <b>{f.nombre}</b> },
              { id: 'curso', titulo: 'Curso', valor: (f) => f.curso, ordenable: true },
              { id: 'inas', titulo: 'Inasistencias', valor: (f) => f.inasistencias, ordenable: true, alinear: 'derecha' },
              { id: 'atr', titulo: 'Atrasos', valor: (f) => f.atrasos, ordenable: true, alinear: 'derecha' },
              {
                id: 'pend', titulo: 'Estado', valor: (f) => f.pendientes,
                render: (f) => (f.pendientes
                  ? <span className="tag bad">{f.pendientes} sin justificar</span>
                  : <span className="tag ok">Al día</span>),
              },
            ]}
            accionesSeleccion={(elegidas, limpiar) => (
              <button type="button" className="btn" onClick={() => { accion(`Justificar ${elegidas.length}`)(); limpiar(); }}>
                Justificar
              </button>
            )}
            accionesFila={(f) => [
              { id: 'ficha', label: 'Ver ficha', onClick: accion(`Ver ficha de ${f.nombre}`) },
              { id: 'citar', label: 'Citar apoderado', Icono: CalendarPlus, onClick: accion(`Citar apoderado de ${f.nombre}`) },
            ]}
          />
        </section>
      )}

      {seccion === 'base' && (
        <>
        {/* SinClases: día sin clases en Auditoría y Por clase (fin de semana, feriado, vacaciones) */}
        <SinClases fecha="2026-09-18" sinClases={{ tipo: 'feriado', nombre: 'Independencia Nacional' }}
          anterior="2026-09-17" onVer={() => {}} />
        {/* PantallaError: lo que muestra ErrorBoundary (main.jsx) cuando un componente falla al dibujarse */}
        <TarjetaError incrustada resumen={resumenError(
          new TypeError("Cannot read properties of undefined (reading 'map')"),
          '\n    at ListaAlertas (/assets/index.js:1:2)\n    at Audit (/assets/index.js:3:4)',
          '/auditar?tab=alertas',
        )} />
        <section className="card" style={{ display: 'grid', gap: 14 }}>
          <div className="card-cab" style={{ marginBottom: 0 }}><h2>Clases base retocadas</h2></div>
          <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'flex-start' }}>
            <button type="button" className="btn" style={{ width: 'auto' }}>Principal</button>
            <button type="button" className="btn ghost" style={{ width: 'auto' }}>Secundario</button>
            <button type="button" className="btn outline" style={{ width: 'auto' }}>Contorno</button>
            <button type="button" className="btn peligro" style={{ width: 'auto' }}>Peligro</button>
            <button type="button" className="btn" style={{ width: 'auto' }} disabled>Deshabilitado</button>
          </div>
          <input className="input" placeholder="Campo de texto (al enfocarlo se ve el halo)" aria-label="Campo de ejemplo" />
          {/* CampoSugerencias: texto libre + lista propia agrupada (Asignatura de una observación) */}
          <CampoSugerencias id="guia-asignatura" valor={asignatura} onChange={setAsignatura} grupos={gruposAsignatura()}
            etiqueta="Asignaturas" placeholder="Campo con sugerencias: escribe o elige una asignatura" />
          <div className="chips">
            <button type="button" className="chip on">Activo</button>
            <button type="button" className="chip">Inactivo</button>
            <button type="button" className="chip">Otro</button>
          </div>
          <div className="tags start">
            <span className="tag">Neutro</span><span className="tag ok">Al día</span>
            <span className="tag warn">Prioridad media</span><span className="tag bad">Sin justificar</span>
          </div>
          <div className="item"><div><b>Fila de lista (.item)</b><span className="muted">Con borde sutil y radio de 12px</span></div><span className="tag">Etiqueta</span></div>
          <div className="grupo-kpi">
            <div className="tarjeta-kpi"><span className="etiqueta">Etiqueta</span><span className="cifra">1.352</span></div>
            <div className="tarjeta-kpi"><span className="etiqueta">Otra etiqueta</span><span className="cifra">97,9%</span></div>
          </div>
          <p className="msg">Mensaje de éxito</p>
          <p className="msg error">Mensaje de error</p>
          <div className="msg aviso">Mensaje de aviso</div>
        </section>
        </>
      )}
    </>
  );
}
