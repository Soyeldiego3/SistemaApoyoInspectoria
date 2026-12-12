import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import NumberFlow from '@number-flow/react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  CalendarPlus, ChevronDown, ChevronRight, Download, LayoutList, RefreshCw, Search,
} from 'lucide-react';
import BotonOrden from '../components/ui/BotonOrden.jsx';
import CitarApoderado from '../components/casos/CitarApoderado.jsx';
import Contador from '../components/ui/Contador.jsx';
import Desplegable from '../components/ui/Desplegable.jsx';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import MenuAcciones from '../components/ui/MenuAcciones.jsx';
import Paginacion from '../components/ui/Paginacion.jsx';
import ListaEstable from '../components/ui/ListaEstable.jsx';
import { volverAlInicioSiHaceFalta } from '../pantalla.js';
import PorClase from '../components/auditoria/PorClase.jsx';
import Subsecciones from '../components/ui/Subsecciones.jsx';
import { EmptyState } from '../components/ui/Skeleton.jsx';
import {
  descargarRespaldo,
  gestionarAlerta,
  getAlertas,
  getAuditoriaCursos,
  getAuditoriaEstado,
  getAuditoriaPrioridad,
  getCursos,
} from '../api.js';
import { useAvisos } from '../avisos.jsx';
import { descargar } from '../descargas.js';
import { diaSemana, fechaCorta, fechaLocal, tituloMes } from '../fechas.js';
import {
  ORDENES_ALERTAS, PERIODO_AVISO, fechasDelPeriodo, memoriaAuditar, opcionesOrdenPrioridad, ordenarAlertas, ordenarPrioridad, paginar,
} from '../filtrosAuditar.js';
import {
  PERIODOS, PREFIJO_MES, claveMes, esPeriodoMes, rangoPeriodo, rangoSemanaClase,
} from '../periodos.js';
import { sincronizarPortal } from '../portal.js';
import { coincide, formatearRut, plural } from '../texto.js';

const TABS = [
  { id: 'alertas', label: 'Alertas' },
  { id: 'prioridad', label: 'A quién citar' },
  { id: 'cursos', label: 'Comparar cursos' },
  // Asistencia por bloque horario de un día (components/auditoria/PorClase.jsx)
  { id: 'clase', label: 'Por clase' },
];

// Listas { id, label } → opciones del Desplegable { valor, label }
const aOpciones = (lista) => lista.map(({ id, label }) => ({ valor: id, label }));

const TIPOS = [
  { id: 'ambos', label: 'Faltas y atrasos' },
  { id: 'inasistencias', label: 'Inasistencias' },
  { id: 'atrasos', label: 'Atrasos' },
];

// Las alertas de patrón necesitan al menos 15 días de clase con datos (y "caída" 20): no se
// ofrecen períodos más cortos que un mes. Con "Este mes" a comienzos de mes aparece el aviso
// "se necesitan al menos 15 días" (con "Ver últimos 30 días"); las demás alertas sí se ven.
const PERIODOS_ALERTAS = ['30dias', 'mes', '2meses', 'anio', 'personalizado'];
// "Ayer" no se ofrece: "Hoy" sin datos ya propone ver el último día con datos
const PERIODOS_GENERALES = ['hoy', 'semana', 'mes', 'mesAnterior', 'personalizado'];
// Opción del selector que abre un segundo selector con los meses antiguos (no es un período)
const OTRO_MES = 'otroMes';
// Períodos que también tiene la pantalla Alumnos (pages/Students.jsx)
const PERIODOS_ALUMNOS = ['mes', 'mesAnterior', '30dias'];
// Período por defecto de cada pestaña
const periodoInicial = (tab) => (tab === 'alertas' ? '30dias' : 'mes');

// "Por clase" mira un día (las columnas de su tabla son los bloques de ese día) o una semana
// (columnas de lunes a viernes, con un cuadrito por bloque)
const DIAS_CLASE = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'ayer', label: 'Día de clases anterior' },
  { id: 'ultimo', label: 'Último día con datos' },
  { id: 'semana', label: 'Esta semana' },
  { id: 'semanaAnterior', label: 'Semana anterior' },
  { id: 'personalizado', label: 'Elegir día…' },
];
const SEMANAS_CLASE = ['semana', 'semanaAnterior'];

// Fecha (YYYY-MM-DD) de la opción elegida. "Día de clases anterior" salta el fin de semana
// (un lunes da el viernes); "Último día con datos" sale del estado ('' mientras no carga)
function fechaDelDia(dia, fechaElegida, estado) {
  const hoy = new Date();
  if (dia === 'ayer') {
    const anterior = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1);
    while (anterior.getDay() === 0 || anterior.getDay() === 6) anterior.setDate(anterior.getDate() - 1);
    return fechaLocal(anterior);
  }
  if (dia === 'ultimo') return estado?.ultimaFechaClase || '';
  if (dia === 'personalizado') return fechaElegida;
  return fechaLocal(hoy);
}

// Meses descargados ('YYYY-MM') salvo este mes y el anterior, que ya tienen su opción
function mesesAntiguos(mesesConDatos = []) {
  const hoy = new Date();
  const yaIncluidos = new Set([claveMes(hoy), claveMes(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1))]);
  return mesesConDatos.filter((mes) => !yaIncluidos.has(mes));
}

// Opciones del selector. En "A quién citar" y "Comparar cursos" los meses antiguos van
// todos bajo "Otro mes…" (se eligen en un segundo selector), para no alargar la lista.
function periodosDe(tab, mesesConDatos = []) {
  const ids = tab === 'alertas' ? PERIODOS_ALERTAS : PERIODOS_GENERALES;
  const fijos = PERIODOS.filter((p) => ids.includes(p.id));
  if (tab === 'alertas' || !mesesAntiguos(mesesConDatos).length) return fijos;
  return [...fijos.slice(0, -1), { id: OTRO_MES, label: 'Otro mes…' }, fijos.at(-1)];
}

const periodoValido = (tab, id) => (
  PERIODOS.some((p) => p.id === id && periodosDe(tab).includes(p)) || (tab !== 'alertas' && esPeriodoMes(id))
);

// Si el rango es un solo día y cae en sábado o domingo, devuelve esa fecha (si no, null)
function diaFinDeSemana(desde, hasta) {
  if (!desde || desde !== hasta) return null;
  const dia = new Date(`${desde}T00:00:00`).getDay();
  return dia === 0 || dia === 6 ? desde : null;
}

function FinDeSemana({ fecha, onVerViernes }) {
  const dia = new Date(`${fecha}T00:00:00`);
  const viernes = new Date(dia);
  viernes.setDate(dia.getDate() - (dia.getDay() === 0 ? 2 : 1));
  const fechaViernes = fechaLocal(viernes);
  const nombre = diaSemana(fecha).toLowerCase();
  const esHoy = fecha === fechaLocal(new Date());
  return (
    <section className="card" role="status">
      <h2>Fin de semana</h2>
      <p className="muted" style={{ margin: '8px 0 14px' }}>
        {esHoy
          ? `Hoy es ${nombre} (${fechaCorta(fecha)}): no hay actividades programadas.`
          : `El ${nombre} ${fechaCorta(fecha)} no hay actividades programadas.`}
      </p>
      <button className="btn" type="button" onClick={() => onVerViernes(fechaViernes)}>
        Ver el viernes {fechaCorta(fechaViernes)}
      </button>
    </section>
  );
}

// "del 01-12-2026 al 11-12-2026" (null si el período no tiene datos suficientes)
function textoRango(datos) {
  if (!datos?.rango?.desde || !datos?.rango?.hasta) return null;
  return `del ${fechaCorta(datos.rango.desde)} al ${fechaCorta(datos.rango.hasta)}`;
}

const NIVELES = {
  alta: { label: 'Prioridad alta', clase: 'bad' },
  media: { label: 'Prioridad media', clase: 'warn' },
  baja: { label: 'Prioridad baja', clase: '' },
};

// Cifras del período para la línea del contador (antes, la tarjeta "Resumen"): faltas y atrasos
// del período y qué parte sigue sin justificar. Animadas al cambiar los filtros.
function cifrasPeriodo(resumen) {
  const incidencias = resumen?.incidencias ?? null;
  if (incidencias == null) return [];
  const sinJustificar = incidencias ? Math.round((resumen.sinJustificar / incidencias) * 1000) / 10 : 0;
  return [
    <><NumberFlow value={incidencias} locales="es-CL" /> {incidencias === 1 ? 'falta o atraso' : 'faltas y atrasos'}</>,
    <><NumberFlow value={sinJustificar} suffix=" %" locales="es-CL" format={{ maximumFractionDigits: 1 }} /> sin justificar</>,
  ];
}

function describirMeses(meses = []) {
  const nombre = (clave) => tituloMes(clave).split(' ')[0].toLowerCase();
  if (!meses.length) return '';
  return meses.length === 1 ? nombre(meses[0]) : `${nombre(meses[0])} a ${nombre(meses.at(-1))}`;
}

// Avisos de cobertura. Si falta asistencia de algunos meses se ofrece descargarlos aparte;
// lo de atrasos es solo informativo (el portal no entrega atrasos antiguos).
function Avisos({ datos, onDescargar, descargando }) {
  if (!datos?.advertencias?.length) return null;
  const faltaAsistencia = datos.faltantes?.asistencia;
  return (
    <div className="msg aviso" role="status">
      {datos.advertencias.map((aviso) => <p key={aviso}>{aviso}</p>)}
      {faltaAsistencia && onDescargar && (
        <button className="btn" type="button" disabled={descargando}
          title="Descarga solo la asistencia de esos meses (sin atrasos ni asistencia por clase)"
          onClick={() => onDescargar(faltaAsistencia)}>
          <RefreshCw size={16} className={descargando ? 'audit-spin' : undefined} style={{ verticalAlign: -3, marginRight: 8 }} />
          {descargando
            ? 'Descargando… puede tardar unos minutos'
            : `Descargar asistencia de ${describirMeses(faltaAsistencia.meses)}`}
        </button>
      )}
    </div>
  );
}

// Señales cortas (chips) en vez de una frase larga
function senales(alumno, criterios) {
  const c = alumno.componentes;
  const lista = [];
  if (c.inasistenciasSinJustificar) lista.push(plural(c.inasistenciasSinJustificar, 'falta sin justificar', 'faltas sin justificar'));
  if (c.atrasosSinJustificar) lista.push(plural(c.atrasosSinJustificar, 'atraso sin justificar', 'atrasos sin justificar'));
  if (c.ausenciasConsecutivas > 1) lista.push(`${c.ausenciasConsecutivas} faltas seguidas`);
  if (c.tendenciaReciente) {
    const dias = criterios?.diasRecientes ?? 7;
    lista.push(`${c.tendenciaReciente} ${dias === 7 ? 'en la última semana' : `en los últimos ${dias} días`}`);
  }
  return lista;
}

// Atajo al respaldo de Ajustes: descarga las notas de alertas (y los justificativos aprobados).
// Se usa desde el menú ⋮ del encabezado. estado: '' | 'Respaldando…' | mensaje de error.
function useRespaldarNotas() {
  const avisar = useAvisos();
  const [estado, setEstado] = useState('');
  const respaldar = async () => {
    setEstado('Respaldando…');
    try {
      const { blob, nombre } = await descargarRespaldo();
      descargar(blob, nombre);
      setEstado('');
      avisar({ tipo: 'ok', texto: 'Respaldo de las notas de alertas descargado.' });
    } catch (error) {
      setEstado(error.message || 'No se pudo respaldar');
    }
  };
  return { estado, respaldando: estado === 'Respaldando…', respaldar };
}

const coincideAlumno = (q, a) => coincide(q, a.rut, a.nombres, a.apellidos, a.curso);

const POR_PAGINA_PRIORIDAD = 10;

function Prioridad({
  datos, tipo, rutaRetorno, q, nivel, setNivel, claveFiltros, hayFiltros, onLimpiar, ranura,
}) {
  const [orden, setOrdenEstado] = useState(memoriaAuditar.ordenPrioridad);
  const setOrden = (valor) => { memoriaAuditar.ordenPrioridad = valor; setOrdenEstado(valor); };
  // Página: se recuerda mientras la app siga abierta (al volver de la ficha queda igual) y
  // vuelve a 1 si cambian la búsqueda, el nivel, el orden, el tipo, el curso o el período
  const clavePagina = [claveFiltros, q, nivel, orden].join('|');
  const [guardada, setGuardada] = useState(memoriaAuditar.paginaPrioridad);
  const paginaPedida = guardada.clave === clavePagina ? guardada.pagina : 1;
  const lista = useRef(null);
  const cambiarPagina = (pagina) => {
    const nueva = { clave: clavePagina, pagina };
    memoriaAuditar.paginaPrioridad = nueva;
    setGuardada(nueva);
    volverAlInicioSiHaceFalta(lista.current);
  };
  if (!datos?.alumnos?.length) return <EmptyState texto="No hay datos para este período." filas={3} />;
  // Con un tipo elegido, la ficha se abre en esa pestaña (los ids coinciden con sus vistas)
  const vista = tipo !== 'ambos' ? `?vista=${tipo}` : '';
  const criterios = datos.criterios;
  // Textos de los tooltips: "Asistencia de noviembre 2026 hasta el 23-11-2026" (o "del … al …"
  // si el período abarca varios meses) y "Asistencia del año hasta el 23-11-2026"
  const { mesDesde, hasta: asistenciaHasta } = criterios || {};
  const hastaTexto = asistenciaHasta ? ` hasta el ${fechaCorta(asistenciaHasta)}` : '';
  const textoMes = !mesDesde || !asistenciaHasta ? 'Asistencia del mes'
    : mesDesde.slice(0, 7) === asistenciaHasta.slice(0, 7)
      ? `Asistencia de ${tituloMes(mesDesde).toLowerCase()}${hastaTexto}`
      : `Asistencia del ${fechaCorta(mesDesde)} al ${fechaCorta(asistenciaHasta)}`;
  const textoAnio = `Asistencia del año${hastaTexto}`;
  // Chip de asistencia. Con pocos días cargados se marca y va sin color.
  // `cuenta`: si define la prioridad (el del año), se pinta según 85% / 90%.
  const chipAsistencia = (etiqueta, pct, dias, texto, cuenta) => {
    if (pct == null) return null;
    const pocos = criterios && dias < criterios.minDiasRegistrados;
    const clase = !cuenta || !criterios || pocos ? ''
      : pct < criterios.asistenciaMinima ? 'bad'
        : pct < criterios.asistenciaAlerta ? 'warn' : '';
    const nota = pocos ? '. Pocos días para considerarla.' : cuenta ? '. Define la prioridad.' : '';
    return (
      <span className={`tag ${clase}`} title={`${texto}: ${plural(dias, 'día')} con clases${nota}`}>
        {etiqueta} {pct}%{pocos ? ' · pocos datos' : ''}
      </span>
    );
  };
  // Los contadores se calculan sobre lo que coincide con la búsqueda
  const coincidentes = datos.alumnos.filter((a) => coincideAlumno(q, a));
  const contar = (n) => coincidentes.filter((a) => a.nivel === n).length;
  // Nivel de prioridad: textos cortos (la tarjeta ya dice "Prioridad alta"); la baja solo aparece
  // si tiene alumnos (o si quedó elegida)
  const NOMBRES_NIVEL = { alta: 'Alta', media: 'Media', baja: 'Baja' };
  const opciones = [
    { valor: 'todos', label: `Todos (${coincidentes.length})` },
    ...['alta', 'media', 'baja'].filter((n) => n !== 'baja' || contar(n) || nivel === 'baja')
      .map((n) => ({ valor: n, label: `${NOMBRES_NIVEL[n]} (${contar(n)})` })),
  ];
  // "Media primero" con un solo nivel no cambia nada: se muestra (y ordena) como "Por prioridad"
  const ordenesNivel = opcionesOrdenPrioridad(nivel);
  const ordenActual = ordenesNivel.find((o) => o.id === orden) || ordenesNivel[0];
  const visibles = ordenarPrioridad(
    nivel === 'todos' ? coincidentes : coincidentes.filter((a) => a.nivel === nivel), ordenActual.id,
  );
  // La cola de la ficha es la lista completa en este orden (no solo la página)
  const cola = visibles.map((a) => a.rut);
  const { items, pagina, total } = paginar(visibles, paginaPedida, POR_PAGINA_PRIORIDAD);
  const desde = (pagina - 1) * POR_PAGINA_PRIORIDAD + 1;
  return (
    <>
      {/* Nivel (desplegable) + orden (un botón que cicla: por prioridad → media primero → menor
          asistencia → más pendientes), dentro de la tarjeta de filtros (ranura) */}
      {ranura && createPortal(
        <div className="prioridad-filtros">
          <Desplegable valor={nivel} onChange={setNivel} etiqueta="Nivel de prioridad" opciones={opciones} />
          <BotonOrden opciones={ordenesNivel} valor={ordenActual.id} onChange={setOrden} />
        </div>,
        ranura,
      )}
      <Contador cantidad={visibles.length} singular="alumno" hayFiltros={hayFiltros} onLimpiar={onLimpiar}
        detalle={[...cifrasPeriodo(datos.resumen), textoRango(datos)]}
        ayuda={'Primero los alumnos que más conviene citar: baja asistencia del año, faltas seguidas o atrasos sin '
          + 'justificar. Las cifras son del período elegido: todas las faltas y atrasos, y qué parte sigue sin justificar.'} />
      {!visibles.length && (
        <p className="muted">
          {q.trim() ? 'Ningún alumno coincide con la búsqueda.' : 'Ningún alumno en este nivel.'}
        </p>
      )}
      <div className="audit-paginada" ref={lista}>
        <ListaEstable clave={`${clavePagina}|${visibles.length}`} activa={total > 1}>
        <div className="list audit-entrada" key={`${pagina}|${orden}|${nivel}`}>
        {items.map((alumno) => {
          const info = NIVELES[alumno.nivel] || NIVELES.baja;
          const chips = senales(alumno, criterios);
          return (
            <Link key={alumno.rut} to={`/alumnos/${encodeURIComponent(alumno.rut)}${vista}`}
              state={{ returnTo: rutaRetorno, returnLabel: 'Auditoría', cola }} className="item alumno">
              <div>
                <b>{alumno.nombres} {alumno.apellidos}</b>
                <span className="muted audit-meta">{alumno.curso} · {formatearRut(alumno.rut)}</span>
                {chips.length > 0 && (
                  <div className="tags start audit-senales">
                    {chips.map((chip) => <span key={chip} className="tag">{chip}</span>)}
                  </div>
                )}
                {alumno.razonesNivel?.length > 0 && (
                  <span className="muted audit-razones">Motivo: {alumno.razonesNivel.join('; ')}.</span>
                )}
              </div>
              <div className="tags audit-nivel">
                <span className={`tag ${info.clase}`}>{info.label}</span>
                {tipo !== 'atrasos' && (
                  <>
                    {chipAsistencia('Mes', alumno.porcentajeMes, alumno.diasMes, textoMes, false)}
                    {chipAsistencia('Año', alumno.porcentajeAsistencia, alumno.diasRegistrados, textoAnio, true)}
                  </>
                )}
              </div>
            </Link>
          );
        })}
      </div>
        </ListaEstable>
      {total > 1 && (
        <div className="alertas-pie">
          <span className="muted">{desde}–{desde + items.length - 1} de {visibles.length}</span>
          <Paginacion pagina={pagina} total={total} onCambiar={cambiarPagina} etiqueta="Páginas de alumnos" />
        </div>
      )}
      </div>
    </>
  );
}

function Cursos({ datos, q, hayFiltros, onLimpiar, periodoAlumnos }) {
  if (!datos?.cursos?.length) return <EmptyState texto="No hay datos para este período." filas={3} />;
  const visibles = datos.cursos.filter((curso) => coincide(q, curso.curso));
  // Cuánto más (o menos) falta el curso que el promedio del colegio
  const vsPromedio = (d) => {
    if (d == null) return null;
    if (d === 0) return 'En el promedio';
    return d > 0 ? `+${d} puntos sobre el promedio` : `−${Math.abs(d)} puntos bajo el promedio`;
  };
  return (
    <>
    <Contador cantidad={visibles.length} singular="curso" hayFiltros={hayFiltros} onLimpiar={onLimpiar}
      detalle={[
        datos.promedioGeneralInasistencia != null
          && `inasistencia del colegio ${String(datos.promedioGeneralInasistencia).replace('.', ',')} %`,
        ...cifrasPeriodo(datos.resumen),
        textoRango(datos),
      ]}
      ayuda={'"Sobre el promedio" falta más que el resto del colegio; "bajo el promedio", menos. '
        + 'Toca un curso para ver sus alumnos.'} />
    {!visibles.length && <p className="muted">Ningún curso coincide con la búsqueda.</p>}
    <div className="list">
      {visibles.map((curso) => (
        <Link className="item enlace curso-item" key={curso.curso}
          to={`/alumnos?${new URLSearchParams({ curso: curso.curso, ...periodoAlumnos })}`}
          title={`Ver alumnos de ${curso.curso}`}>
          <div>
            <b>{curso.curso}</b>
            <span className="muted">{plural(curso.alumnosMatriculados, 'alumno')} · {plural(curso.diasRegistrados, 'día')} con clases</span>
            {curso.pocosDatos && <span className="tag warn">Pocos datos</span>}
          </div>
          <div className="tags">
            <span className="tag">Inasistencia {curso.porcentajeInasistencia == null ? '—' : `${curso.porcentajeInasistencia}%`}</span>
            <span className="tag">Atrasos {curso.porcentajeAtrasos == null ? '—' : `${curso.porcentajeAtrasos}%`}</span>
            <span className="tag warn">Sin justificar {curso.porcentajeSinJustificar == null ? '—' : `${curso.porcentajeSinJustificar}%`}</span>
            {vsPromedio(curso.desviacionPromedio) && <span className="tag">{vsPromedio(curso.desviacionPromedio)}</span>}
            <ChevronRight size={18} className="curso-flecha" aria-hidden="true" />
          </div>
        </Link>
      ))}
    </div>
    </>
  );
}

// ---- Alertas de patrones ----

const TIPOS_ALERTA = [
  // Alerta temprana: asistencia del año bajo el 90 % o bajo el 85 % (mínimo para la promoción).
  // El % es del año escolar; solo aparecen los alumnos que faltaron dentro del período elegido.
  { id: 'asistencia_riesgo', label: 'Asistencia bajo o cerca del 85 %', corto: 'Asistencia' },
  { id: 'mismo_dia', label: 'Falta siempre el mismo día', corto: 'Mismo día' },
  { id: 'fin_de_semana', label: 'Falta junto a fines de semana o feriados', corto: 'Fines de semana' },
  { id: 'licencias', label: 'Muchas licencias médicas', corto: 'Licencias' },
  { id: 'caida', label: 'Está faltando más que antes', corto: 'Faltando más' },
  { id: 'falta_bloque', label: 'Falta a clases estando en el colegio', corto: 'Falta a clases' },
  { id: 'anotaciones', label: 'Muchas anotaciones negativas', corto: 'Anotaciones' },
];
const CORTO_ALERTA = Object.fromEntries(TIPOS_ALERTA.map((t) => [t.id, t.corto]));

const ESTADOS_ALERTA = {
  revisada: { label: 'Revisada', clase: 'ok' },
  citado: { label: 'Apoderado citado', clase: 'ok' },
  descartada: { label: 'Descartada', clase: '' },
};

const MAX_FECHAS = 8;
// Filas por página de la lista de alertas (cada fila es compacta hasta que se despliega)
const POR_PAGINA_ALERTAS = 10;

// Una alerta como fila compacta: alumno, título y prioridad; al tocarla se despliega el detalle
// (fechas, gestión, nota y acciones). mostrarTipo: con el chip "Todas", el título lleva el tipo.
function FilaAlerta({ alerta, mostrarTipo, rutaRetorno, onCambio, onVerPorClase, onAbrirCaso, cola, rango }) {
  const avisar = useAvisos();
  const [abierta, setAbierta] = useState(false);
  const [nota, setNota] = useState(alerta.gestion?.nota || '');
  const [editandoNota, setEditandoNota] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const gestion = alerta.gestion;
  const estado = ESTADOS_ALERTA[alerta.estado];
  // Chips: solo las fechas del período elegido (la de asistencia trae las faltas de todo el año)
  const { enPeriodo: fechas, antes } = fechasDelPeriodo(alerta.evidencia, rango);
  const idCuerpo = `alerta-${alerta.clave}`;
  // Ficha en Inasistencias con todas las faltas (la evidencia puede incluir justificadas, como las
  // licencias); la de anotaciones abre las observaciones
  const ficha = {
    to: `/alumnos/${encodeURIComponent(alerta.rut)}?${alerta.tipo === 'anotaciones' ? 'vista=observaciones' : 'vista=inasistencias&ver=todas'}`,
    state: { returnTo: rutaRetorno, returnLabel: 'Auditoría', cola },
  };

  // guardando: false o la acción en curso ('revisada', 'descartada', 'reabrir'…)
  const gestionar = async (nuevoEstado) => {
    setGuardando(nuevoEstado || 'reabrir');
    setError('');
    try {
      const respuesta = await gestionarAlerta(alerta.clave, { estado: nuevoEstado, nota: nuevoEstado ? nota : '' });
      setEditandoNota(false);
      if (!nuevoEstado) setNota('');
      onCambio(alerta.clave, respuesta.gestion);
      const nombre = `${alerta.nombres} ${alerta.apellidos}`;
      avisar({
        tipo: 'ok',
        texto: nuevoEstado ? `${nombre}: alerta marcada como "${ESTADOS_ALERTA[nuevoEstado]?.label || nuevoEstado}".`
          : `${nombre}: la alerta volvió a pendientes.`,
      });
    } catch (e) {
      setError(e.message || 'No se pudo guardar.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <li className={`alerta-fila${abierta ? ' abierta' : ''}`}>
      <button type="button" className="alerta-fila-cab" aria-expanded={abierta} aria-controls={idCuerpo}
        onClick={() => setAbierta((v) => !v)}>
        <span className="alerta-fila-texto">
          <span className="alerta-fila-alumno">
            <b>{alerta.nombres} {alerta.apellidos}</b>
            <span className="muted">{alerta.curso} · {formatearRut(alerta.rut)}</span>
          </span>
          <span className="alerta-fila-titulo">
            {mostrarTipo && <span className="muted">{CORTO_ALERTA[alerta.tipo]} · </span>}
            {alerta.titulo}
          </span>
        </span>
        <span className="alerta-fila-tags">
          <span className={`tag ${alerta.prioridad === 'alta' ? 'bad' : 'warn'}`}>
            {alerta.prioridad === 'alta' ? 'Alta' : 'Media'}
          </span>
          {estado && <span className={`tag ${estado.clase}`}>{estado.label}</span>}
          <ChevronDown size={18} className="alerta-fila-flecha" aria-hidden="true" />
        </span>
      </button>
      {abierta && (
        <div className="alerta-fila-cuerpo" id={idCuerpo}>
          {alerta.detalle && <p className="muted">{alerta.detalle}</p>}
          {(fechas.length > 0 || antes > 0) && (
            <div className="tags start">
              {fechas.slice(-MAX_FECHAS).map((fecha) => <span key={fecha} className="tag">{fechaCorta(fecha)}</span>)}
              {fechas.length > MAX_FECHAS && <span className="muted">y {fechas.length - MAX_FECHAS} más</span>}
              {antes > 0 && (
                <span className="muted">{fechas.length ? 'y ' : ''}{antes} antes del período</span>
              )}
            </div>
          )}
          {gestion && (
            <p className="muted">
              {alerta.casosNuevos > 0 && (
                <span className="tag warn" style={{ marginRight: 6 }}>
                  {alerta.tipo === 'asistencia_riesgo'
                    ? plural(alerta.casosNuevos, 'falta sin justificar', 'faltas sin justificar')
                    : plural(alerta.casosNuevos, 'falta nueva', 'faltas nuevas')} desde que se atendió
                </span>
              )}
              {alerta.cayoBajoMinimo && (
                <span className="tag bad" style={{ marginRight: 6 }}>Bajó del 85 % después de atenderla</span>
              )}
              {ESTADOS_ALERTA[gestion.estado]?.label} el {fechaCorta(fechaLocal(new Date(gestion.actualizado_en)))}
              {gestion.usuario ? ` por ${gestion.usuario}` : ''}.
              {gestion.nota ? ` Nota: ${gestion.nota}` : ''}
            </p>
          )}
          {editandoNota && (
            <textarea value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)}
              placeholder="Nota opcional (por ejemplo: se llamó al apoderado, cita el martes)" aria-label="Nota de la alerta" />
          )}
          {error && <p className="muted" role="alert" style={{ color: 'var(--bad)' }}>{error}</p>}
          <div className="alerta-acciones">
            {/* Acciones a la vista (sin menús): citar pasa por un caso; al agendar la citación,
                el back deja la alerta como "Apoderado citado" */}
            <button type="button" className="btn" disabled={guardando} onClick={() => onAbrirCaso(alerta)}>
              <CalendarPlus size={16} aria-hidden="true" /> Abrir caso y citar
            </button>
            {alerta.estado === 'nueva' ? (
              <>
                <button className="linkbtn" type="button" disabled={guardando} onClick={() => gestionar('revisada')}>
                  {guardando === 'revisada' ? 'Guardando…' : 'Marcar revisada'}
                </button>
                <button className="linkbtn" type="button" disabled={guardando} onClick={() => gestionar('descartada')}>
                  {guardando === 'descartada' ? 'Guardando…' : 'Descartar'}
                </button>
              </>
            ) : (
              <button className="linkbtn" type="button" disabled={guardando} onClick={() => gestionar(null)}>
                {guardando === 'reabrir' ? 'Guardando…' : 'Volver a pendiente'}
              </button>
            )}
            {editandoNota && alerta.estado !== 'nueva' && (
              <button className="linkbtn" type="button" disabled={guardando} onClick={() => gestionar(alerta.estado)}>
                {guardando === alerta.estado ? 'Guardando…' : 'Guardar nota'}
              </button>
            )}
            {!editandoNota && (
              <button className="linkbtn" type="button" disabled={guardando} onClick={() => setEditandoNota(true)}>
                {gestion?.nota ? 'Editar nota' : 'Agregar nota'}
              </button>
            )}
            {alerta.tipo === 'falta_bloque' && (
              <button className="linkbtn" type="button" onClick={() => onVerPorClase(alerta.curso, alerta.ultimaEvidencia)}>
                <LayoutList size={14} aria-hidden="true" /> Ver por clase
              </button>
            )}
            <Link className="linkbtn alerta-ficha" {...ficha}>Ver ficha</Link>
          </div>
        </div>
      )}
    </li>
  );
}

function Alertas({
  datos, rutaRetorno, periodo, onUltimos30, onRangoCompleto, onCambio, onVerPorClase, onAbrirCaso,
  q, tipoAlerta, setTipoAlerta, ordenAlertas, setOrdenAlertas, hayFiltros, onLimpiar, ranura,
}) {
  const [filtro, setFiltroEstado] = useState(memoriaAuditar.filtroAlertas);
  const setFiltro = (valor) => { memoriaAuditar.filtroAlertas = valor; setFiltroEstado(valor); };
  // Página de cada chip: se recuerda mientras la app siga abierta (al volver de la ficha o tras
  // sincronizar queda igual) y vuelve a 1 si cambian la búsqueda, el estado o el orden
  const clavePaginas = [q, filtro, ordenAlertas].join('|');
  const [paginasGuardadas, setPaginasGuardadas] = useState(memoriaAuditar.paginasAlertas);
  const paginas = paginasGuardadas.clave === clavePaginas ? paginasGuardadas.paginas : {};
  const lista = useRef(null);
  const cambiarPagina = (pagina) => {
    const nuevas = { clave: clavePaginas, paginas: { ...paginas, [tipoAlerta]: pagina } };
    memoriaAuditar.paginasAlertas = nuevas;
    setPaginasGuardadas(nuevas);
    // Bajo 900 px y solo si el inicio de la lista quedó fuera de la vista (no salta si ya se ve)
    volverAlInicioSiHaceFalta(lista.current);
  };
  if (!datos?.alertas) return <EmptyState texto="No hay datos para este período." filas={3} />;
  // Búsqueda; sobre esto se cuentan los chips (por tipo) y el estado
  const base = datos.alertas.filter((a) => coincideAlumno(q, a));
  const porEstado = (a) => (filtro === 'todas' ? true : filtro === 'nuevas' ? a.estado === 'nueva' : a.estado !== 'nueva');
  const delChip = (a) => tipoAlerta === 'todos' || a.tipo === tipoAlerta;
  const filtradas = base.filter(delChip);
  const nuevas = filtradas.filter((a) => a.estado === 'nueva').length;
  const opciones = [
    { id: 'nuevas', label: `Pendientes (${nuevas})` },
    { id: 'gestionadas', label: `Revisadas (${filtradas.length - nuevas})` },
    { id: 'todas', label: `Todas (${filtradas.length})` },
  ];
  const visibles = ordenarAlertas(filtradas.filter(porEstado), ordenAlertas);
  // Tipos: "Todos" y cada tipo con su cantidad en el estado elegido (los vacíos no, salvo el elegido)
  const enEstado = base.filter(porEstado);
  const tipos = [
    { id: 'todos', label: `Todos los Patrones (${enEstado.length})` },
    ...TIPOS_ALERTA.map((t) => ({ ...t, cantidad: enEstado.filter((a) => a.tipo === t.id).length }))
      .filter((t) => t.cantidad || t.id === tipoAlerta)
      .map((t) => ({ id: t.id, label: `${t.label} (${t.cantidad})` })),
  ];
  const conFiltros = Boolean(q.trim()) || tipoAlerta !== 'todos';
  // Cola de la ficha: los alumnos de las alertas visibles, sin repetir (un alumno puede tener varias)
  const cola = [...new Set(visibles.map((a) => a.rut))];
  const { items, pagina, total } = paginar(visibles, paginas[tipoAlerta], POR_PAGINA_ALERTAS);
  const desde = (pagina - 1) * POR_PAGINA_ALERTAS + 1;
  return (
    <>
      {!datos.datosSuficientes && (
        <div className="msg aviso" role="status">
          <p>
            Para buscar estas alertas se necesitan al menos {datos.minDiasRango} días de clases con datos
            (este período tiene {datos.diasConDatos}). Elige un período más largo.
          </p>
          {periodo !== '30dias' && periodo !== '2meses' ? (
            <button className="btn" type="button" onClick={onUltimos30}>Ver últimos 30 días</button>
          ) : onRangoCompleto && (
            <button className="btn" type="button" onClick={onRangoCompleto}>Usar todas las fechas descargadas</button>
          )}
        </div>
      )}
      {/* Estado y tipo (desplegables) + orden (botón que cicla), dentro de la tarjeta de filtros
          (ranura). En el teléfono, estado y tipo en una fila y el botón debajo, a la derecha */}
      {ranura && createPortal(
        <div className="filtros-con-orden">
          <Desplegable valor={filtro} onChange={setFiltro} etiqueta="Estado de las alertas" opciones={aOpciones(opciones)} />
          <Desplegable valor={tipoAlerta} onChange={setTipoAlerta} etiqueta="Tipo de alerta" opciones={aOpciones(tipos)} />
          <BotonOrden opciones={ORDENES_ALERTAS} valor={ordenAlertas} onChange={setOrdenAlertas} />
        </div>,
        ranura,
      )}
      <Contador cantidad={visibles.length} singular="alerta" hayFiltros={hayFiltros} onLimpiar={onLimpiar}
        detalle={[textoRango(datos)]}
        ayuda={'Las fechas de cada alerta son las del período elegido. "Asistencia del año" usa el % de todo el año '
          + 'escolar y aparece si el alumno faltó en el período. Una alerta ya atendida vuelve a pendientes si hay '
          + 'faltas nuevas sin justificar o si el alumno baja del 85 %.'} />
      {!visibles.length ? (
        <p className="muted">
          {conFiltros ? 'Ninguna alerta coincide con los filtros.'
            : filtro === 'nuevas' ? 'No hay alertas pendientes en este período.' : 'No hay alertas en esta vista.'}
        </p>
      ) : (
        <div className="alertas-lista" ref={lista}>
          <ListaEstable clave={`${clavePaginas}|${tipoAlerta}|${visibles.length}`} activa={total > 1}>
          <ul className="audit-entrada" key={`${tipoAlerta}|${pagina}|${ordenAlertas}`}>
            {items.map((alerta) => (
              <FilaAlerta key={`${alerta.clave}:${alerta.estado}`} alerta={alerta} cola={cola}
                mostrarTipo={tipoAlerta === 'todos'} rutaRetorno={rutaRetorno} onCambio={onCambio}
                onVerPorClase={onVerPorClase} onAbrirCaso={onAbrirCaso} rango={datos.rango} />
            ))}
          </ul>
          </ListaEstable>
          {total > 1 && (
            <div className="alertas-pie">
              <span className="muted">{desde}–{desde + items.length - 1} de {visibles.length}</span>
              <Paginacion pagina={pagina} total={total} onCambiar={cambiarPagina} etiqueta="Páginas de alertas" />
            </div>
          )}
        </div>
      )}
    </>
  );
}

// Filtros que vienen en la URL al volver desde la ficha de un alumno (null si no hay)
function filtrosDesdeUrl(search) {
  const p = new URLSearchParams(search);
  if (![...p.keys()].length) return null;
  const valido = (lista, valor, porDefecto) => (lista.some((o) => o.id === valor) ? valor : porDefecto);
  const tab = valido(TABS, p.get('tab'), 'prioridad');
  // Desde el aviso del menú (?tab=alertas sin período) se abre "Últimos 30 días"
  const pedido = p.get('periodo');
  const periodo = periodoValido(tab, pedido) ? pedido : periodoInicial(tab);
  const fecha = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
  // "Por clase": la opción de día (?dia=) y la fecha si se eligió una (?fecha=)
  const fechaUrl = fecha(p.get('fecha'));
  const diaClase = valido(DIAS_CLASE, p.get('dia'), fechaUrl ? 'personalizado' : 'hoy');
  const fechaClase = fechaUrl || fechaLocal(new Date());
  // Desde "Ver patrones" de la ficha: todas las fechas descargadas (se completan al cargar el estado)
  if (p.get('rango') === 'completo') {
    return {
      tab,
      tipo: 'ambos',
      curso: '',
      q: p.get('q') || '',
      periodo: 'personalizado',
      desde: '',
      hasta: '',
      diaClase,
      fechaClase,
      rangoCompleto: true,
    };
  }
  const rango = periodo === 'personalizado'
    ? { desde: fecha(p.get('desde')), hasta: fecha(p.get('hasta')) }
    : rangoPeriodo(periodo);
  return {
    tab,
    tipo: valido(TIPOS, p.get('tipo'), 'ambos'),
    curso: p.get('curso') || '',
    q: p.get('q') || '',
    periodo,
    diaClase,
    fechaClase,
    ...rango,
  };
}

// Últimos filtros usados en Auditar mientras la app siga abierta (ver filtrosAuditar.js).
// Al abrir la app no hay nada guardado, así que la primera vez Auditar parte en "Este mes".
function filtrosRecordados() {
  const filtros = memoriaAuditar.filtros;
  if (!filtros) return null;
  if (!periodoValido(filtros.tab, filtros.periodo)) return null;
  // Los períodos relativos (hoy, semana, mes…) se recalculan por si cambió el día
  return filtros.periodo === 'personalizado'
    ? filtros
    : { ...filtros, ...rangoPeriodo(filtros.periodo) };
}

export default function Audit() {
  const navigate = useNavigate();
  const location = useLocation();
  const [restaurados] = useState(() => filtrosDesdeUrl(location.search) || filtrosRecordados());
  const [tab, setTab] = useState(restaurados?.tab ?? 'prioridad');
  const [tipo, setTipo] = useState(restaurados?.tipo ?? 'ambos');
  const [curso, setCurso] = useState(restaurados?.curso ?? '');
  const [periodo, setPeriodo] = useState(restaurados?.periodo ?? 'mes');
  const [desde, setDesde] = useState(restaurados?.desde ?? '');
  const [hasta, setHasta] = useState(restaurados?.hasta ?? '');
  // "Por clase" mira un solo día (no usa el período): opción de DIAS_CLASE y fecha de "Elegir día…"
  const [diaClase, setDiaClase] = useState(restaurados?.diaClase ?? 'hoy');
  const [fechaClase, setFechaClase] = useState(restaurados?.fechaClase || fechaLocal(new Date()));
  // Búsqueda y filtros internos: se aplican en el navegador sobre lo que entrega el back
  const [q, setQ] = useState(restaurados?.q ?? '');
  const [nivel, setNivelEstado] = useState(memoriaAuditar.nivel);
  const setNivel = (valor) => { memoriaAuditar.nivel = valor; setNivelEstado(valor); };
  const [tipoAlerta, setTipoAlertaEstado] = useState(memoriaAuditar.tipoAlerta);
  const setTipoAlerta = (valor) => { memoriaAuditar.tipoAlerta = valor; setTipoAlertaEstado(valor); };
  const [ordenAlertas, setOrdenAlertasEstado] = useState(memoriaAuditar.ordenAlertas);
  const setOrdenAlertas = (valor) => { memoriaAuditar.ordenAlertas = valor; setOrdenAlertasEstado(valor); };
  const [cursos, setCursos] = useState([]);
  const [datos, setDatos] = useState(null);
  const [estadoDatos, setEstadoDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [sincronizando, setSincronizando] = useState(false);
  const [error, setError] = useState('');
  const [avisoRango, setAvisoRango] = useState('');
  const [recarga, setRecarga] = useState(0);
  // Segunda fila de la tarjeta de filtros: Alertas y A quién citar ponen ahí sus filtros (portal)
  const [ranura, setRanura] = useState(null);
  // "Respaldar notas de alertas" (menú ⋮ del encabezado)
  const respaldo = useRespaldarNotas();
  // Último día con datos cuando hoy no tiene registros (se ofrece verlo con un botón)
  const [ultimoDia, setUltimoDia] = useState(null);
  // "Abrir caso y citar" desde una alerta (components/casos/CitarApoderado.jsx)
  const [solicitudCita, setSolicitudCita] = useState(null);
  const abrirCasoDesdeAlerta = (alerta) => setSolicitudCita({
    alumno: { rut: alerta.rut, nombres: alerta.nombres, apellidos: alerta.apellidos, curso: alerta.curso },
    inicial: {
      // La alerta de asistencia del año se cita por inasistencias, la de anotaciones como "otro
      // motivo"; las demás son patrones de inasistencia
      motivo: { asistencia_riesgo: 'inasistencias', anotaciones: 'otro' }[alerta.tipo] || 'patron',
      descripcion: [alerta.titulo, alerta.detalle].filter(Boolean).join('. ').slice(0, 1000),
      clave_alerta: alerta.clave,
    },
  });

  useEffect(() => {
    memoriaAuditar.filtros = { tab, tipo, curso, periodo, desde, hasta, q, diaClase, fechaClase };
  }, [tab, tipo, curso, periodo, desde, hasta, q, diaClase, fechaClase]);
  const consultaAbortRef = useRef(null);
  const syncAbortRef = useRef(null);

  const cargarResultados = async (parametros, signal) => {
    let respuesta;
    if (tab === 'alertas') {
      // Los patrones son de inasistencia: el filtro Tipo no aplica
      const { tipo: _tipo, ...sinTipo } = parametros;
      respuesta = await getAlertas(sinTipo, { signal });
    } else {
      respuesta = await (tab === 'prioridad'
        ? getAuditoriaPrioridad(parametros, { signal })
        : getAuditoriaCursos(parametros, { signal }));
    }
    if (!signal?.aborted) setDatos({ ...respuesta, tab });
  };

  // Todo el rango con asistencia descargada (para buscar patrones)
  const usarRangoCompleto = () => {
    const inicio = estadoDatos?.primeraFechaAsistencia;
    const fin = estadoDatos?.ultimaFechaAsistencia;
    if (!inicio || !fin) return;
    setPeriodo('personalizado');
    setDesde(inicio);
    setHasta(fin);
    setAvisoRango('');
  };

  // Tras gestionar una alerta se actualiza en el lugar, sin recargar la lista
  // (los contadores de Alertas se calculan en el componente a partir de `alertas`)
  const actualizarAlerta = (clave, gestion) => {
    setDatos((previo) => {
      if (!previo?.alertas) return previo;
      const alertas = previo.alertas.map((a) => (a.clave === clave
        ? { ...a, gestion, estado: gestion ? gestion.estado : 'nueva', casosNuevos: 0, cayoBajoMinimo: false }
        : a));
      return { ...previo, alertas };
    });
  };

  // Desde el aviso del menú (?origen=aviso): la misma vista que cuenta el número rojo
  // (Alertas → Pendientes, "Últimos 30 días", todos los cursos, sin búsqueda ni filtros).
  // Se aplica también si ya se estaba en Auditoría; luego se limpia la URL.
  const [reinicioAlertas, setReinicioAlertas] = useState(0);
  useEffect(() => {
    if (new URLSearchParams(location.search).get('origen') !== 'aviso') return;
    setTab('alertas');
    if (periodo !== PERIODO_AVISO) cambiarPeriodo(PERIODO_AVISO);
    setCurso('');
    setQ('');
    setTipoAlerta('todos');
    setReinicioAlertas((n) => n + 1); // vuelve a montar Alertas para que tome "Pendientes"
    navigate('/auditar', { replace: true });
  }, [location.key]);

  useEffect(() => {
    let activo = true;
    Promise.all([getCursos(), getAuditoriaEstado()])
      .then(([cursosRespuesta, estado]) => {
        if (!activo) return;
        setCursos(cursosRespuesta.cursos || []);
        setEstadoDatos(estado);
        // Al volver desde la ficha de un alumno se respetan los filtros que traía
        if (restaurados) {
          if (restaurados.rangoCompleto && estado.primeraFechaAsistencia && estado.ultimaFechaAsistencia) {
            setDesde(estado.primeraFechaAsistencia);
            setHasta(estado.ultimaFechaAsistencia);
            return;
          }
          if (!restaurados.desde && !restaurados.hasta) setCargando(false);
          return;
        }
        // Primera entrada desde que se abrió la app: siempre "Este mes"
        // (o "Últimos 30 días" si se entra directo a Alertas)
        const inicial = periodoInicial(tab);
        const rango = rangoPeriodo(inicial);
        setPeriodo(inicial);
        setDesde(rango.desde);
        setHasta(rango.hasta);
        if (!estado.ultimaFechaAsistencia && !estado.ultimaFechaAtrasos) setCargando(false);
      })
      .catch((e) => {
        if (activo) {
          setError(e.message || 'No se pudo cargar el estado de los datos.');
          setCargando(false);
        }
      });
    return () => { activo = false; };
  }, []);

  const parametros = useMemo(() => {
    const rango = rangoPeriodo(periodo, desde, hasta);
    const resultado = { tipo };
    // "Comparar cursos" siempre compara todos los cursos (no tiene filtro de curso)
    if (curso && tab !== 'cursos') resultado.curso = curso;
    if (rango.desde) resultado.desde = rango.desde;
    if (rango.hasta) resultado.hasta = rango.hasta;
    return resultado;
  }, [curso, desde, hasta, periodo, tipo, tab]);

  useEffect(() => {
    // Sin fechas todavía (esperando el estado de los datos en la primera entrada).
    // "Por clase" carga lo suyo en components/auditoria/PorClase.jsx
    if ((!desde && !hasta) || tab === 'clase') return undefined;
    const temporizador = setTimeout(() => {
      consultaAbortRef.current?.abort();
      const controller = new AbortController();
      consultaAbortRef.current = controller;
      setCargando(true);
      setError('');
      cargarResultados(parametros, controller.signal)
        .catch((e) => {
          if (e.name !== 'AbortError') setError(e.message || 'No se pudo calcular la auditoría.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setCargando(false);
        });
    }, 180);
    return () => {
      clearTimeout(temporizador);
      consultaAbortRef.current?.abort();
    };
  }, [parametros, tab, recarga]);

  useEffect(() => () => {
    consultaAbortRef.current?.abort();
    syncAbortRef.current?.abort();
  }, []);

  // Ruta para volver a esta misma vista desde la ficha de un alumno
  const rutaRetorno = useMemo(() => {
    const p = new URLSearchParams();
    if (tab !== 'prioridad') p.set('tab', tab);
    if (tipo !== 'ambos') p.set('tipo', tipo);
    if (curso && tab !== 'cursos') p.set('curso', curso);
    if (q.trim() && tab !== 'cursos') p.set('q', q.trim());
    // Siempre lleva al menos el período, para que Auditoría sepa que debe restaurar
    p.set('periodo', periodo);
    if (periodo === 'personalizado') {
      if (desde) p.set('desde', desde);
      if (hasta) p.set('hasta', hasta);
    }
    if (tab === 'clase') {
      p.set('dia', diaClase);
      if (diaClase === 'personalizado') p.set('fecha', fechaClase);
    }
    return `/auditar?${p}`;
  }, [tab, tipo, curso, periodo, desde, hasta, q, diaClase, fechaClase]);

  // Solo cuentan los filtros que aplican a la pestaña actual (el período no es un filtro aquí)
  // ("Comparar cursos" no usa búsqueda ni curso: se conservan para las otras pestañas)
  const hayFiltros = Boolean((tab !== 'cursos' && (q.trim() || curso))
    || (tab !== 'alertas' && tipo !== 'ambos')
    || (tab === 'prioridad' && nivel !== 'todos')
    || (tab === 'alertas' && tipoAlerta !== 'todos'));
  const limpiarFiltros = () => {
    setQ('');
    setCurso('');
    setTipo('ambos');
    setNivel('todos');
    setTipoAlerta('todos');
  };

  const cambiarPeriodo = (nuevoPeriodo, estado = estadoDatos) => {
    setPeriodo(nuevoPeriodo);
    setAvisoRango('');
    setUltimoDia(null);
    if (nuevoPeriodo !== 'personalizado') {
      const rango = rangoPeriodo(nuevoPeriodo);
      setDesde(rango.desde);
      setHasta(rango.hasta);
    }
    // En "Hoy", si aún no hay datos de hoy se ofrece ver el último día con datos
    if (nuevoPeriodo === 'hoy') {
      const ultima = [estado?.ultimaFechaAsistencia, estado?.ultimaFechaAtrasos]
        .filter(Boolean).sort().at(-1);
      if (ultima && ultima !== fechaLocal(new Date())) setUltimoDia(ultima);
    }
  };

  // Cada pestaña tiene sus períodos: al cambiar se ajusta el período si no está disponible
  // (Alertas → "Últimos 30 días"; A quién citar / Comparar cursos → "Este mes")
  const cambiarTab = (nuevoTab) => {
    if (nuevoTab === tab) return;
    if (!periodoValido(nuevoTab, periodo)) cambiarPeriodo(periodoInicial(nuevoTab));
    setTab(nuevoTab);
  };

  // Desde una alerta "Falta a clases estando en el colegio": su curso y su último día
  const verPorClase = (cursoAlerta, fecha) => {
    setCurso(cursoAlerta || '');
    if (fecha) {
      setDiaClase('personalizado');
      setFechaClase(fecha);
    }
    setTab('clase');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Tras actualizar "Por clase" desde el portal: "Último día con datos" y "Última sincronización"
  const recargarEstado = () => {
    getAuditoriaEstado().then(setEstadoDatos).catch(() => {});
  };

  const verDia = (fecha) => {
    setPeriodo('personalizado');
    setDesde(fecha);
    setHasta(fecha);
    setUltimoDia(null);
  };

  // Sin argumentos: sincronización normal (mes anterior + actual) y se vuelve a "Hoy".
  // Con `cuerpo` ({ desde, hasta, soloFaltantes }): descarga a pedido de meses antiguos;
  // se mantienen los filtros y solo se recalculan los resultados.
  const sincronizar = async (cuerpo) => {
    const aPedido = Boolean(cuerpo);
    setSincronizando(true);
    setError('');
    syncAbortRef.current?.abort();
    const controller = new AbortController();
    syncAbortRef.current = controller;
    const terminar = async (respuesta) => {
      const estado = await getAuditoriaEstado({ signal: controller.signal });
      setEstadoDatos(estado);
      if (aPedido) {
        const meses = respuesta?.meses?.length || 0;
        const avisos = respuesta?.advertencias?.length ? ` ${respuesta.advertencias.length} aviso(s): ${respuesta.advertencias.join(' ')}` : '';
        setAvisoRango(meses
          ? `Se descargó la asistencia de ${plural(meses, 'mes', 'meses')}.${avisos}`
          : (respuesta?.mensaje || 'No había meses pendientes.'));
        setRecarga((n) => n + 1);
        return;
      }
      cambiarPeriodo(periodoInicial(tab), estado);
    };
    try {
      const respuesta = await sincronizarPortal({ navigate, cuerpo, signal: controller.signal });
      // null = faltaban credenciales y se fue a Ajustes
      if (respuesta) await terminar(respuesta);
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally {
      setSincronizando(false);
    }
  };

  // Período para abrir Alumnos desde "Comparar cursos" (mismo id si Alumnos lo tiene)
  const periodoAlumnos = PERIODOS_ALUMNOS.includes(periodo) ? { periodo }
    : { periodo: 'personalizado', ...rangoPeriodo(periodo, desde, hasta) };
  const tieneDatos = Boolean(estadoDatos?.ultimaFechaAsistencia || estadoDatos?.ultimaFechaAtrasos);
  const rangoActual = rangoPeriodo(periodo, desde, hasta);
  // Meses del selector; si el elegido (p. ej. al volver de una ficha) no está, se agrega
  const mesesSelector = [...new Set([
    ...(estadoDatos?.mesesConDatos || []),
    ...(esPeriodoMes(periodo) ? [periodo.slice(PREFIJO_MES.length)] : []),
  ])].sort().reverse();
  const finDeSemana = tab !== 'alertas' ? diaFinDeSemana(rangoActual.desde, rangoActual.hasta) : null;

  return (
    <>
      {/* Encabezado con el menú ⋮ y las subsecciones. "Sincronizar" y la última sincronización
          están en la sub-barra de toda la app (layouts/BarraSincronizacion.jsx). */}
      <EncabezadoPagina titulo="Auditoría"
        acciones={(
          <MenuAcciones etiqueta="Más acciones de Auditoría" opciones={[
            {
              id: 'respaldar', label: respaldo.respaldando ? 'Respaldando…' : 'Respaldar notas de alertas',
              Icono: Download, onClick: respaldo.respaldar, disabled: respaldo.respaldando,
            },
          ]} />
        )}>
        <Subsecciones opciones={TABS} valor={tab} onChange={cambiarTab} etiqueta="Secciones de Auditoría" />
      </EncabezadoPagina>
      {respaldo.estado && !respaldo.respaldando && <p className="msg error" role="alert">{respaldo.estado}</p>}

      {/* Siempre los mismos campos en el mismo lugar: los que no aplican a la pestaña se deshabilitan
          ("Comparar cursos" incluye a todos los cursos; las alertas cubren faltas y atrasos) */}
      <section className="card audit-filters" aria-label="Filtros de auditoría">
        <div className="searchbox">
          <Search size={18} />
          <input className="input" type="search" value={tab === 'cursos' ? '' : q} onChange={(e) => setQ(e.target.value)}
            placeholder={tab === 'cursos' ? 'Comparar cursos incluye a todos' : tab === 'clase' ? 'RUT o nombre' : 'RUT, nombre o curso'}
            disabled={tab === 'cursos'} aria-label="Buscar alumno" />
        </div>
        {/* Orden fijo: Curso, Tipo, Período/Día */}
        <div className="audit-filter-grid">
          <Desplegable valor={tab === 'cursos' ? '' : curso} onChange={setCurso} disabled={tab === 'cursos'} etiqueta="Curso"
            opciones={[{ valor: '', label: 'Todos los cursos' }, ...cursos.map((opcion) => ({ valor: opcion.curso, label: opcion.curso }))]} />
          <Desplegable valor={tab === 'alertas' ? 'ambos' : tipo} onChange={setTipo} disabled={tab === 'alertas'} etiqueta="Tipo"
            opciones={aOpciones(TIPOS)} />
          {tab === 'clase' ? (
            <Desplegable valor={diaClase} onChange={setDiaClase} etiqueta="Día"
              opciones={aOpciones(DIAS_CLASE
                .filter((opcion) => opcion.id !== 'ultimo' || estadoDatos?.ultimaFechaClase || diaClase === 'ultimo'))} />
          ) : (
            <Desplegable valor={esPeriodoMes(periodo) ? OTRO_MES : periodo} etiqueta="Período"
              onChange={(v) => cambiarPeriodo(v === OTRO_MES
                ? `${PREFIJO_MES}${mesesAntiguos(mesesSelector)[0]}` // el mes antiguo más reciente
                : v)}
              opciones={aOpciones(periodosDe(tab, mesesSelector))} />
          )}
        </div>
        {tab === 'clase' && diaClase === 'personalizado' && (
          <div className="audit-custom-dates">
            <input className="input" type="date" value={fechaClase} max={fechaLocal(new Date())}
              onChange={(e) => setFechaClase(e.target.value)} aria-label="Día" />
          </div>
        )}
        {esPeriodoMes(periodo) && tab !== 'clase' && tab !== 'alertas' && (
          <div className="audit-custom-dates un-campo">
            <Desplegable valor={periodo.slice(PREFIJO_MES.length)} etiqueta="Mes"
              onChange={(mes) => cambiarPeriodo(`${PREFIJO_MES}${mes}`)}
              opciones={mesesAntiguos(mesesSelector).map((mes) => ({ valor: mes, label: tituloMes(mes) }))} />
          </div>
        )}
        {periodo === 'personalizado' && tab !== 'clase' && (
          <div className="audit-custom-dates">
            <input className="input" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} aria-label="Fecha desde" />
            <input className="input" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} aria-label="Fecha hasta" />
          </div>
        )}
        {/* Filtros propios de la pestaña (Alertas: estado, tipo y orden; A quién citar: nivel y orden).
            Los pone cada pestaña con createPortal; vacía se oculta */}
        <div className="audit-filtros-tab" ref={setRanura} />
      </section>

      {avisoRango && <p className="msg" role="status">{avisoRango}</p>}
      {tab !== 'clase' && ultimoDia && periodo === 'hoy' && !finDeSemana && (
        <div className="msg aviso" role="status">
          <p>Todavía no hay datos de hoy ({fechaCorta(fechaLocal(new Date()))}).</p>
          <button className="btn" type="button" onClick={() => verDia(ultimoDia)}>
            Ver el {fechaCorta(ultimoDia)}, último día con datos
          </button>
        </div>
      )}
      {datos && datos.tab === tab && tab !== 'clase' && !textoRango(datos) && (
        <p className="muted">No hay suficientes datos para este período.</p>
      )}
      {error && <p className="msg error" role="alert">{error}</p>}

      {tab === 'clase' ? (
        <PorClase curso={curso} q={q} tipo={tipo}
          fecha={SEMANAS_CLASE.includes(diaClase) ? '' : fechaDelDia(diaClase, fechaClase, estadoDatos)}
          semana={SEMANAS_CLASE.includes(diaClase) ? rangoSemanaClase(diaClase) : null}
          rutaRetorno={rutaRetorno} hayFiltros={hayFiltros} onLimpiar={limpiarFiltros}
          onElegirDia={(dia) => { setFechaClase(dia); setDiaClase('personalizado'); }}
          onActualizado={recargarEstado} />
      ) : !cargando && !tieneDatos ? (
        <section className="card" role="status">
          <h2>Aún no hay datos</h2>
          <p className="muted" style={{ margin: '8px 0 14px' }}>Descarga los datos del portal para empezar.</p>
          <button className="btn" type="button" onClick={() => sincronizar()} disabled={sincronizando}
            title="Sincronización completa: asistencia del mes anterior y el actual, atrasos y asistencia por clase de hoy, de todos los cursos">
            <RefreshCw size={16} style={{ verticalAlign: -3, marginRight: 8 }} />
            {sincronizando ? 'Sincronizando…' : 'Sincronizar ahora'}
          </button>
        </section>
      ) : finDeSemana ? (
        <FinDeSemana fecha={finDeSemana} onVerViernes={verDia} />
      ) : cargando || (datos && datos.tab !== tab) ? (
        // También mientras llegan los datos de la pestaña recién elegida
        // Aparece con un retraso corto: si los datos llegan al tiro, no parpadea
        <div className="audit-cargando"><EmptyState texto="Revisando los datos…" filas={4} /></div>
      ) : (
        <>
          <Avisos datos={datos} descargando={sincronizando}
            onDescargar={({ desde: inicio, hasta: fin }) => sincronizar({ desde: inicio, hasta: fin, soloFaltantes: true })} />
          {tab === 'alertas' ? (
            <Alertas key={reinicioAlertas} datos={datos} rutaRetorno={rutaRetorno} onCambio={actualizarAlerta}
              periodo={periodo} onUltimos30={() => cambiarPeriodo('30dias')} onVerPorClase={verPorClase}
              onAbrirCaso={abrirCasoDesdeAlerta} ranura={ranura}
              onRangoCompleto={estadoDatos?.primeraFechaAsistencia ? usarRangoCompleto : null}
              q={q} tipoAlerta={tipoAlerta} setTipoAlerta={setTipoAlerta}
              ordenAlertas={ordenAlertas} setOrdenAlertas={setOrdenAlertas}
              hayFiltros={hayFiltros} onLimpiar={limpiarFiltros} />
          ) : (
            <>
              {tab === 'prioridad'
                ? <Prioridad datos={datos} tipo={tipo} rutaRetorno={rutaRetorno} q={q} ranura={ranura}
                    nivel={nivel} setNivel={setNivel} claveFiltros={[tipo, curso, periodo, desde, hasta].join('|')}
                    hayFiltros={hayFiltros} onLimpiar={limpiarFiltros} />
                : <Cursos datos={datos} q="" hayFiltros={hayFiltros} onLimpiar={limpiarFiltros}
                    periodoAlumnos={periodoAlumnos} />}
            </>
          )}
        </>
      )}
      <p className="muted">Estas alertas son orientativas: no indican el motivo de las faltas.</p>

      {/* Al abrir el caso se recargan las alertas: si se citó, la alerta queda como "Apoderado citado" */}
      <CitarApoderado solicitud={solicitudCita} onCerrar={() => setSolicitudCita(null)}
        onCreado={() => setRecarga((n) => n + 1)} />
    </>
  );
}
