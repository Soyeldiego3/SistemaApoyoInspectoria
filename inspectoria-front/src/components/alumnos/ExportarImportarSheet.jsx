import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange, FileUp } from 'lucide-react';
import Desplegable from '../ui/Desplegable.jsx';
import VistaPreviaArchivo from '../ui/VistaPreviaArchivo.jsx';
import { SelectorRango } from '../calendario/SelectorFecha.jsx';
import {
  exportarDocumento, getCursos, getRangoDatos, getVistaExportar, importarRegistro,
} from '../../servicios/api.js';
import { descargar } from '../../servicios/descargas.js';
import { useBloqueoScroll } from '../../hooks/pantalla.js';
import { fechaCorta, fechaLocal } from '../../utilidades/fechas.js';
import { numeroSemestre, rangoPeriodo as rangoDelPeriodo, semestreIniciado } from '../../utilidades/periodos.js';

const MODOS = [
  { id: 'exportar', label: 'Exportar' },
  { id: 'importar', label: 'Importar' },
];

const DOCUMENTOS = [
  { id: 'asistencia', label: 'Asistencia' },
  { id: 'asistenciaMensual', label: 'Asistencia mensual (formato portal)' },
  { id: 'atrasos', label: 'Atrasos' },
  { id: 'master', label: 'Inasistencias justificadas (Master)' },
];

// Los semestres salen de Ajustes → Año escolar (Alumnos ya los pidió: hooks/feriados.js → useSemestres);
// el 2.º no se ofrece hasta que empieza
const PERIODOS = [
  { id: 'todo', label: 'Todo lo sincronizado' },
  { id: 'mes', label: 'Este mes' },
  { id: 'mesAnterior', label: 'Mes anterior' },
  { id: 'semestre1', label: '1.er semestre' },
  { id: 'semestre2', label: '2.º semestre' },
  { id: 'anio', label: 'Año escolar' },
  { id: 'personalizado', label: 'Personalizado…' },
];

// Vista previa cerrada (ver VistaPreviaArchivo.jsx)
// hojaPdf: las tablas del PDF para mostrarlas sobre una hoja (HojaPdf, al final del archivo)
const SIN_VISTA = {
  abierta: false, titulo: '', subtitulo: '', cargando: false, error: '', archivo: null, tabla: null, hojaPdf: null, avisos: [], params: null,
};

function rangoPeriodo(periodo, desde, hasta) {
  const hoy = new Date();
  if (periodo === 'mes') return { desde: fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), hasta: fechaLocal(hoy) };
  if (periodo === 'mesAnterior') {
    return {
      desde: fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)),
      hasta: fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 0)),
    };
  }
  if (periodo === 'personalizado') return { desde, hasta };
  if (numeroSemestre(periodo) || periodo === 'anio') return rangoDelPeriodo(periodo);
  return { desde: '', hasta: '' };
}

const textoError = (e) => (e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message);

// Resultado de un archivo. simulado: es la revisión previa (aún no se guardó nada), con "Ver contenido".
function ResultadoImportacion({ item, simulado = false, onVerContenido }) {
  if (item.error) {
    return (
      <div className="msg error" role="alert">
        <b>{item.nombre}</b>: {item.error}{simulado ? ' No se importará.' : ''}
      </div>
    );
  }
  const r = item.resumen;
  const esAsistencia = r.tipo === 'asistencia';
  return (
    <div className={`msg exportar-resultado${simulado ? ' revision' : ''}`} role="status">
      <p>
        {simulado && <><b>Al importar:</b>{' '}</>}
        <b>{r.curso}</b>{esAsistencia && r.periodo ? `, asistencia de ${r.periodo}` : ''} ({item.nombre}):{' '}
        {r.registros} {esAsistencia ? 'días' : 'registros'} de {r.alumnos} alumnos.{' '}
        {r.nuevos} nuevos, {r.cambiados} cambiados, {r.sinCambios} sin cambios
        {r.eliminados > 0 ? `, ${r.eliminados} ${simulado ? 'se quitarán' : 'quitados'} (ya no figuran en el archivo)` : ''}.
      </p>
      {r.fueraDeDatos > 0 && (
        <p className="muted">
          {r.fueraDeDatos} fechas no figuran como inasistencia en los datos sincronizados ({simulado ? 'se guardarán' : 'se guardaron'} igual).
        </p>
      )}
      {r.noEncontrados?.length > 0 && (
        <details>
          <summary>
            {r.noEncontrados.length} alumnos del archivo no se encontraron en el curso
            {esAsistencia ? ` (se buscan por nombre; no ${simulado ? 'se importarán' : 'se importaron'})` : ''}
          </summary>
          <ul>{r.noEncontrados.map((n) => <li key={n}>{n}</li>)}</ul>
        </details>
      )}
      {r.filasInvalidas?.length > 0 && (
        <details>
          <summary>{r.filasInvalidas.length} filas no se pudieron leer</summary>
          <ul>{r.filasInvalidas.map((f) => <li key={f}>{f}</li>)}</ul>
        </details>
      )}
      {simulado && r.hojas && (
        <button type="button" className="linkbtn" onClick={onVerContenido}>Ver contenido del archivo</button>
      )}
    </div>
  );
}

// Ventana "Exportar / Importar datos" (se abre desde Alumnos).
// Exportar: "Vista previa" (PDF sobre una hoja, como la ficha; Excel y ZIP como tabla) o "Descargar" directo.
// Importar: primero "Revisar" (muestra lo que cambiaría, sin guardar nada) y luego "Importar".
export default function ExportarImportarSheet({ abierto, onCerrar, onImportado }) {
  const [modo, setModo] = useState('exportar');
  const [documento, setDocumento] = useState('asistencia');
  const [curso, setCurso] = useState('');
  const [periodo, setPeriodo] = useState('todo');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [formato, setFormato] = useState('excel');
  const [cursos, setCursos] = useState([]);
  const [rango, setRango] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [revisando, setRevisando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [archivos, setArchivos] = useState([]);
  // Revisión previa de cada archivo: { nombre, archivo, resumen } | { nombre, error }
  const [revisiones, setRevisiones] = useState([]);
  const [resultados, setResultados] = useState([]);
  const [vista, setVista] = useState(SIN_VISTA);
  const pedidoVista = useRef(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!abierto) return;
    setError(''); setAviso(''); setResultados([]); setArchivos([]); setRevisiones([]);
    setVista(SIN_VISTA);
    getCursos()
      .then((r) => setCursos((r.cursos || []).map((c) => (typeof c === 'string' ? c : c.curso)).filter(Boolean)))
      .catch(() => setCursos([]));
    getRangoDatos().then(setRango).catch(() => setRango(null));
  }, [abierto]);

  // Bloquea el scroll del fondo (bloqueo compartido con la vista previa de adentro)
  useBloqueoScroll(abierto);

  // Escape cierra el panel; con la vista previa abierta, Escape la cierra solo a ella
  useEffect(() => {
    if (!abierto) return undefined;
    const alTeclear = (e) => { if (e.key === 'Escape' && !ocupado && !vista.abierta) onCerrar(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [abierto, ocupado, onCerrar, vista.abierta]);

  if (!abierto) return null;

  const esMaster = documento === 'master';
  const esMensual = documento === 'asistenciaMensual';
  const soloExcel = esMaster || esMensual;
  const fechas = rangoPeriodo(periodo, desde, hasta);
  const fechasMal = periodo === 'personalizado' && (!desde || !hasta || hasta < desde);
  const faltanMeses = rango?.desde && Number(rango.desde.slice(5, 7)) > 3 && new Date().getMonth() > 2;
  const revisadosOk = revisiones.filter((r) => r.resumen);

  const cambiarModo = (nuevo) => { setModo(nuevo); setError(''); setAviso(''); };
  const cambiarDocumento = (nuevo) => {
    setDocumento(nuevo);
    if (nuevo === 'master' || nuevo === 'asistenciaMensual') setFormato('excel');
  };
  const parametros = () => {
    const params = { documento, curso, formato };
    if (!esMaster) Object.assign(params, fechas);
    return params;
  };

  const exportar = async (params = parametros()) => {
    setOcupado(true);
    setError(''); setAviso('');
    try {
      const { blob, nombre, advertencias } = await exportarDocumento(params);
      descargar(blob, nombre);
      setAviso([`Se descargó "${nombre}".`, ...advertencias].join(' '));
    } catch (e) {
      setError(textoError(e));
    } finally {
      setOcupado(false);
    }
  };

  // ---- Vista previa de la exportación ----
  // Si se cierra (o se pide otra) antes de que llegue la respuesta, esa respuesta se descarta
  const cargarVista = async (cambios, pedir) => {
    pedidoVista.current += 1;
    const actual = pedidoVista.current;
    setVista((v) => ({ ...v, ...cambios, abierta: true, cargando: true, error: '' }));
    try {
      const datos = await pedir();
      if (actual === pedidoVista.current) setVista((v) => ({ ...v, ...datos, cargando: false }));
    } catch (e) {
      if (actual === pedidoVista.current) setVista((v) => ({ ...v, cargando: false, error: textoError(e) }));
    }
  };
  const cerrarVista = () => { pedidoVista.current += 1; setVista(SIN_VISTA); };

  const previsualizar = () => {
    const params = parametros();
    const titulo = `Vista previa · ${DOCUMENTOS.find((d) => d.id === documento)?.label || 'Exportación'}`;
    if (formato === 'pdf') {
      // Las tablas del PDF en HTML (hoja horizontal); "Descargar" genera el PDF de siempre
      cargarVista({ ...SIN_VISTA, titulo, params }, async () => {
        const datos = await getVistaExportar(params);
        const recortado = datos.totalTablas > datos.tablas.length;
        return {
          subtitulo: datos.nombreArchivo,
          avisos: [
            ...(datos.advertencias || []),
            ...(recortado ? [`La vista previa muestra ${datos.tablas.length} de ${datos.totalTablas} tablas; el PDF las tiene todas.`] : []),
          ],
          hojaPdf: datos,
        };
      });
      return;
    }
    cargarVista({ ...SIN_VISTA, titulo, params }, async () => {
      const datos = await getVistaExportar({ ...params, archivo: 0 });
      return { subtitulo: datos.nombreArchivo, avisos: datos.advertencias || [], tabla: datos };
    });
  };

  // ZIP: ver otro de sus Excel
  const elegirArchivoZip = (indice) => cargarVista({ tabla: null }, async () => {
    const datos = await getVistaExportar({ ...vista.params, archivo: indice });
    return { tabla: datos };
  });

  // ---- Importar: revisar y luego importar ----
  const elegirArchivos = (e) => {
    const lista = [...(e.target.files || [])];
    e.target.value = '';
    setError(''); setResultados([]); setRevisiones([]);
    const invalidos = lista.filter((a) => !/\.xlsx$/i.test(a.name));
    if (invalidos.length) setError(`Solo se aceptan Excel (.xlsx): ${invalidos.map((a) => a.name).join(', ')}.`);
    setArchivos(lista.filter((a) => /\.xlsx$/i.test(a.name)));
  };

  // Revisión: la misma importación, pero el back deshace todo al final (no se guarda nada)
  const revisar = async () => {
    setOcupado(true);
    setRevisando(true);
    setError(''); setResultados([]); setRevisiones([]);
    const lista = [];
    for (const archivo of archivos) {
      try {
        lista.push({ nombre: archivo.name, archivo, resumen: await importarRegistro(archivo, null, { simular: true }) });
      } catch (e) {
        lista.push({ nombre: archivo.name, error: textoError(e) });
      }
      setRevisiones([...lista]);
    }
    setRevisando(false);
    setOcupado(false);
  };

  // Importa solo los archivos que se revisaron sin error
  const importar = async () => {
    setOcupado(true);
    setError(''); setResultados([]);
    const lista = [];
    for (const { nombre, archivo } of revisadosOk) {
      try {
        lista.push({ nombre, resumen: await importarRegistro(archivo) });
      } catch (e) {
        lista.push({ nombre, error: textoError(e) });
      }
      setResultados([...lista]);
    }
    setArchivos([]);
    setRevisiones([]);
    setOcupado(false);
    if (lista.some((r) => r.resumen)) onImportado?.();
  };

  const verContenido = (item) => setVista({
    ...SIN_VISTA,
    abierta: true,
    titulo: 'Contenido del archivo',
    subtitulo: item.nombre,
    tabla: { hojas: item.resumen.hojas, totalHojas: item.resumen.totalHojas },
  });

  const puedeExportar = !ocupado && cursos.length > 0 && !(!esMaster && fechasMal);

  return (
    <>
      <div className="overlay" onClick={() => { if (!ocupado) onCerrar(); }}>
        <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="exportar-titulo"
          onClick={(e) => e.stopPropagation()}>
          <div className="grab" />
          <div className="row">
            <h2 id="exportar-titulo">Exportar / Importar datos</h2>
            <button type="button" className="iconbtn" onClick={onCerrar} disabled={ocupado} aria-label="Cerrar">×</button>
          </div>

          {/* Botones de opción: Exportar (verde) a la izquierda, Importar (rojo) a la derecha */}
          <div className="exportar-modo" role="radiogroup" aria-label="Acción">
            {MODOS.map((m) => (
              <label key={m.id} className={m.id}>
                <input type="radio" name="exportar-modo" value={m.id} checked={modo === m.id}
                  disabled={ocupado} onChange={() => cambiarModo(m.id)} />
                {m.label}
              </label>
            ))}
          </div>

          {modo === 'exportar' ? (
            <>
              <div className="field">
                <label htmlFor="exp-documento">Documento a exportar</label>
                <Desplegable id="exp-documento" valor={documento} disabled={ocupado} onChange={cambiarDocumento}
                  etiqueta="Documento a exportar" multilinea
                  opciones={DOCUMENTOS.map((d) => ({ valor: d.id, label: d.label }))} />
              </div>
              <div className="field">
                <label htmlFor="exp-curso">Curso</label>
                <Desplegable id="exp-curso" valor={curso} disabled={ocupado || !cursos.length} onChange={setCurso}
                  etiqueta="Curso"
                  opciones={[
                    { valor: '', label: cursos.length ? 'Todos los cursos' : 'Sin cursos cargados' },
                    ...cursos.map((c) => ({ valor: c, label: c })),
                  ]} />
              </div>
              {!esMaster && (
                <div className="field">
                  <label htmlFor="exp-periodo">Período</label>
                  <Desplegable id="exp-periodo" valor={periodo} disabled={ocupado} onChange={setPeriodo}
                    etiqueta="Período" opciones={PERIODOS.filter((p) => semestreIniciado(p.id))
                      .map((p) => ({ valor: p.id, label: p.label }))} />
                  {periodo === 'personalizado' && (
                    <SelectorRango className="grid2" desde={desde} hasta={hasta} etiquetas={['Fecha desde', 'Fecha hasta']}
                      onChange={(r) => { setDesde(r.desde); setHasta(r.hasta); }} />
                  )}
                  {periodo === 'personalizado' && desde && hasta && hasta < desde && (
                    <p className="muted" style={{ color: 'var(--bad)' }}>La fecha final debe ser igual o posterior a la inicial.</p>
                  )}
                </div>
              )}
              <div className="field">
                <label htmlFor="exp-formato">Formato</label>
                <Desplegable id="exp-formato" valor={formato} disabled={ocupado} onChange={setFormato}
                  etiqueta="Formato"
                  opciones={[
                    { valor: 'excel', label: 'Excel (.xlsx)' },
                    { valor: 'pdf', label: 'PDF', disabled: soloExcel },
                  ]} />
                {esMaster && (
                  <p className="muted exportar-nota">
                    El Master solo se exporta en Excel, con el formato del establecimiento.
                    {!curso && ' Con todos los cursos se descarga un ZIP con un Excel por curso.'}
                  </p>
                )}
                {esMensual && (
                  <p className="muted exportar-nota">
                    Igual al reporte mensual del portal: un Excel por curso y mes (● presente, x ausente).
                    Si el período abarca varios meses o cursos, se descarga un ZIP.
                  </p>
                )}
              </div>
              <p className="muted exportar-nota">
                <CalendarRange size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
                {rango?.desde
                  ? `Datos cargados: ${fechaCorta(rango.desde)} a ${fechaCorta(rango.hasta)} (${rango.dias} días).`
                  : 'Aún no hay asistencia cargada.'}
                {esMaster && faltanMeses && (
                  <> Faltan meses del año escolar: <Link to="/ajustes?seccion=sincronizacion" onClick={onCerrar}>sincronízalo en Ajustes</Link>.</>
                )}
              </p>
            </>
          ) : (
            <>
              <p className="muted">
                Se importan Excel del Master de inasistencias justificadas o de Asistencia mensual (formato
                del portal). El tipo y el curso se detectan desde el archivo: las justificaciones del Master
                y la asistencia del mes reemplazan a las de la app en esos mismos días. En la Asistencia
                mensual los alumnos se buscan por nombre. Antes de importar se revisa qué cambiaría.
              </p>
              <button type="button" className="btn ghost" disabled={ocupado} onClick={() => inputRef.current?.click()}>
                <FileUp size={16} style={{ verticalAlign: -3, marginRight: 8 }} />
                Elegir archivos (.xlsx)
              </button>
              <input ref={inputRef} type="file" accept=".xlsx" multiple onChange={elegirArchivos} hidden />
              {archivos.length > 0 && !revisiones.length && (
                <ul className="exportar-archivos">
                  {archivos.map((a) => <li key={a.name}>{a.name}</li>)}
                </ul>
              )}
              {revisiones.map((item) => (
                <ResultadoImportacion key={item.nombre} item={item} simulado onVerContenido={() => verContenido(item)} />
              ))}
              {resultados.map((item) => <ResultadoImportacion key={item.nombre} item={item} />)}
            </>
          )}

          {error && <p className="msg error" role="alert">{error}</p>}
          {aviso && <p className="msg" role="status">{aviso}</p>}

          {modo === 'exportar' ? (
            <div className="grid2">
              <button type="button" className="btn" disabled={!puedeExportar} onClick={previsualizar}>Vista previa</button>
              <button type="button" className="btn ghost" disabled={!puedeExportar} onClick={() => exportar()}>
                {ocupado ? 'Descargando…' : 'Descargar'}
              </button>
            </div>
          ) : (
            <div className="grid2">
              <button type="button" className="btn ghost" disabled={ocupado || !archivos.length} onClick={revisar}>
                {revisando ? 'Revisando…' : 'Revisar'}
              </button>
              <button type="button" className="btn" disabled={ocupado || !revisadosOk.length} onClick={importar}
                title={revisadosOk.length ? undefined : 'Primero revisa los archivos'}>
                {ocupado && !revisando ? 'Importando…'
                  : revisadosOk.length > 1 ? `Importar ${revisadosOk.length} archivos` : 'Importar'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* PDF: sus tablas sobre una hoja horizontal (como la ficha); Excel y ZIP: como tabla */}
      <VistaPreviaArchivo abierta={vista.abierta} titulo={vista.titulo} subtitulo={vista.subtitulo || undefined}
        archivo={vista.archivo} avisos={vista.avisos} cargando={vista.cargando} error={vista.error} onCerrar={cerrarVista}
        tabla={vista.tabla && { ...vista.tabla, onElegirArchivo: elegirArchivoZip }}
        onDescargar={(vista.tabla || vista.hojaPdf) && vista.params ? () => exportar(vista.params) : undefined} descargando={ocupado}>
        {vista.hojaPdf && (
          <div className="ficha-papel horizontal">
            <HojaPdf tablas={vista.hojaPdf.tablas} />
          </div>
        )}
      </VistaPreviaArchivo>
    </>
  );
}

// Las tablas del PDF de Asistencia o Atrasos (GET /api/exportar/vista con formato=pdf), sobre la
// hoja blanca. Mismos títulos, columnas y colores que el PDF (services/exportar.js del back).
function HojaPdf({ tablas }) {
  return (
    <div className="hoja-ficha hoja-pdf">
      {tablas.map((t, k) => {
        const colores = new Map(t.colores.map(([i, j, color]) => [`${i}:${j}`, color]));
        return (
          <section key={`${t.titulo}-${k}`}>
            <h3>{t.titulo}</h3>
            <p className="hoja-pdf-sub">{t.subtitulo}</p>
            {t.filas.length ? (
              <div className="hoja-pdf-tabla">
                <table>
                  <thead>
                    <tr>{t.columnas.map((c, j) => <th key={j} style={{ textAlign: c.alinear }}>{c.titulo}</th>)}</tr>
                  </thead>
                  <tbody>
                    {t.filas.map((fila, i) => (
                      <tr key={i}>
                        {fila.map((valor, j) => (
                          <td key={j} style={{ textAlign: t.columnas[j]?.alinear, background: colores.get(`${i}:${j}`) }}>{valor}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p>Sin registros.</p>}
            {t.totalFilas > t.filas.length && (
              <p className="hoja-pdf-sub">Se muestran las primeras {t.filas.length} de {t.totalFilas} filas; el PDF las tiene todas.</p>
            )}
          </section>
        );
      })}
      <footer>Documento generado por el Sistema de Apoyo para Inspectoría</footer>
    </div>
  );
}
