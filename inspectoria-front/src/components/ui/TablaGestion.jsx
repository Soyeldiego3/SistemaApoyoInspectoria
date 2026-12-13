import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import Desplegable from './Desplegable.jsx';
import ListaEstable from './ListaEstable.jsx';
import MenuAcciones from './MenuAcciones.jsx';
import Paginacion from './Paginacion.jsx';
import { coincide } from '../../utilidades/texto.js';

// Filas por página (también las usa la Agenda de Casos)
export const POR_PAGINA = [10, 25, 50];

// Tabla de gestión (como "Invoices" en la referencia): pestañas de filtro con contador, búsqueda
// (la tecla "/" la enfoca; Ctrl+K es la búsqueda rápida de toda la app), casillas para acciones
// masivas, orden por columna, menú ⋮ por fila y paginación.
// En el teléfono cada fila se muestra apilada como tarjeta (sin scroll horizontal).
//
// columnas: [{ id, titulo, valor: (fila) => texto/número (para ordenar y buscar),
//             render?: (fila, { ordenadas }) => nodo, ordenable?, alinear?: 'derecha' }]
//   ordenadas = todas las filas que coinciden con la pestaña y la búsqueda, en el orden actual
//   (sirve, por ejemplo, para armar la cola "anterior / siguiente" de la ficha del alumno).
// filas: arreglo de objetos. clave: (fila) => clave única.
// pestanas?: [{ id, label, filtro: (fila) => boolean }] (la primera es la inicial).
// buscar?: true para mostrar la búsqueda (usa el valor de todas las columnas). placeholder?: texto.
// accionesSeleccion?: (filasElegidas, limpiar) => nodo con botones (aparece al elegir filas).
// accionesFila?: (fila, { ordenadas }) => opciones de MenuAcciones. vacio?: texto sin resultados.
// filasAuto?: con esta prop, "Mostrar" agrega "Auto" (la inicial): filas por página = filasAuto
//   (null mientras no se sabe → 10). Inicio la usa para llenar el alto de la columna derecha.
export default function TablaGestion({
  columnas = [], filas = [], clave, pestanas, buscar = false, placeholder = 'Buscar',
  accionesSeleccion, accionesFila, vacio = 'No hay registros.', etiqueta = 'Tabla', filasAuto,
}) {
  const conAuto = filasAuto !== undefined;
  const [pestana, setPestana] = useState(pestanas?.[0]?.id ?? null);
  const [q, setQ] = useState('');
  const [orden, setOrden] = useState(null); // { id, asc }
  const [pagina, setPagina] = useState(1);
  const [eleccionPorPagina, setPorPagina] = useState(conAuto ? 'auto' : POR_PAGINA[0]);
  const porPagina = eleccionPorPagina === 'auto' ? (filasAuto || POR_PAGINA[0]) : eleccionPorPagina;
  const [seleccion, setSeleccion] = useState(() => new Set());
  const busqueda = useRef(null);

  // La tecla "/" enfoca la búsqueda (salvo que ya se esté escribiendo en un campo)
  useEffect(() => {
    if (!buscar) return undefined;
    const atajo = (e) => {
      const escribiendo = e.target.closest?.('input, textarea, select, [contenteditable="true"]');
      if (e.key === '/' && !escribiendo && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        busqueda.current?.focus();
      }
    };
    window.addEventListener('keydown', atajo);
    return () => window.removeEventListener('keydown', atajo);
  }, [buscar]);

  // Búsqueda sobre el valor de todas las columnas (sin tildes ni mayúsculas, como en el resto de la app)
  const textoFila = (f) => columnas.map((c) => c.valor?.(f) ?? '').join(' ');
  const coincidentes = buscar && q.trim() ? filas.filter((f) => coincide(q, textoFila(f))) : filas;
  const filtroPestana = pestanas?.find((p) => p.id === pestana)?.filtro;
  const filtradas = filtroPestana ? coincidentes.filter(filtroPestana) : coincidentes;

  // Orden: números de menor a mayor; textos en orden alfabético español ("8°A" antes que "10°A")
  const columnaOrden = orden && columnas.find((c) => c.id === orden.id);
  const ordenadas = !columnaOrden ? filtradas : [...filtradas].sort((a, b) => {
    const va = columnaOrden.valor(a);
    const vb = columnaOrden.valor(b);
    const r = typeof va === 'number' && typeof vb === 'number'
      ? va - vb : String(va ?? '').localeCompare(String(vb ?? ''), 'es', { numeric: true });
    return orden.asc ? r : -r;
  });

  const contexto = { ordenadas };
  const totalPaginas = Math.max(1, Math.ceil(ordenadas.length / porPagina));
  const paginaActual = Math.min(pagina, totalPaginas);
  const visibles = ordenadas.slice((paginaActual - 1) * porPagina, paginaActual * porPagina);

  const elegidas = filas.filter((f) => seleccion.has(clave(f)));
  const todasVisiblesElegidas = visibles.length > 0 && visibles.every((f) => seleccion.has(clave(f)));
  const algunaVisibleElegida = visibles.some((f) => seleccion.has(clave(f)));
  const limpiarSeleccion = () => setSeleccion(new Set());
  const alternarFila = (k) => setSeleccion((s) => {
    const nueva = new Set(s);
    if (nueva.has(k)) nueva.delete(k); else nueva.add(k);
    return nueva;
  });
  const alternarVisibles = () => setSeleccion((s) => {
    const nueva = new Set(s);
    visibles.forEach((f) => (todasVisiblesElegidas ? nueva.delete(clave(f)) : nueva.add(clave(f))));
    return nueva;
  });
  const ordenarPor = (id) => {
    setOrden((o) => (o?.id === id ? { id, asc: !o.asc } : { id, asc: true }));
    setPagina(1);
  };
  const seleccionable = Boolean(accionesSeleccion);

  return (
    <div className="tabla-gestion">
      {(pestanas || buscar) && (
        <div className="tabla-barra">
          {pestanas && (
            <div className="tabla-pestanas" role="group" aria-label="Filtrar">
              {pestanas.map((p) => (
                <button key={p.id} type="button" className={pestana === p.id ? 'on' : undefined} aria-pressed={pestana === p.id}
                  onClick={() => { setPestana(p.id); setPagina(1); }}>
                  {p.label} <span className="muted">{coincidentes.filter(p.filtro || (() => true)).length}</span>
                </button>
              ))}
            </div>
          )}
          {buscar && (
            <div className="searchbox tabla-busqueda">
              <Search size={16} aria-hidden="true" />
              <input ref={busqueda} className="input" type="search" value={q} placeholder={placeholder}
                aria-label={placeholder} onChange={(e) => { setQ(e.target.value); setPagina(1); }} />
              <kbd aria-hidden="true">/</kbd>
            </div>
          )}
        </div>
      )}

      {seleccionable && elegidas.length > 0 && (
        <div className="tabla-seleccion" role="status">
          <b>{elegidas.length === 1 ? '1 seleccionado' : `${elegidas.length} seleccionados`}</b>
          {accionesSeleccion(elegidas, limpiarSeleccion)}
          <button type="button" className="linkbtn" onClick={limpiarSeleccion}>Quitar selección</button>
        </div>
      )}

      {/* No se achica al pasar de página: el pie queda en su lugar */}
      <ListaEstable clave={`${pestana}|${q}|${orden?.id}|${orden?.asc}|${porPagina}|${ordenadas.length}`}
        activa={totalPaginas > 1}>
      <table aria-label={etiqueta}>
        <thead>
          <tr>
            {seleccionable && (
              <th className="tabla-check">
                <input type="checkbox" aria-label="Seleccionar las filas de esta página" checked={todasVisiblesElegidas}
                  ref={(el) => { if (el) el.indeterminate = algunaVisibleElegida && !todasVisiblesElegidas; }}
                  onChange={alternarVisibles} disabled={!visibles.length} />
              </th>
            )}
            {columnas.map((c) => {
              const activa = orden?.id === c.id;
              return (
                <th key={c.id} className={c.alinear === 'derecha' ? 'derecha' : undefined}
                  aria-sort={activa ? (orden.asc ? 'ascending' : 'descending') : undefined}>
                  {c.ordenable ? (
                    <button type="button" className="tabla-orden" onClick={() => ordenarPor(c.id)}>
                      {c.titulo}
                      {activa && (orden.asc ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
                    </button>
                  ) : c.titulo}
                </th>
              );
            })}
            {accionesFila && <th className="tabla-acciones"><span className="sr-solo">Acciones</span></th>}
          </tr>
        </thead>
        <tbody>
          {visibles.map((f) => {
            const k = clave(f);
            const elegida = seleccion.has(k);
            return (
              <tr key={k} className={elegida ? 'sel' : undefined}>
                {seleccionable && (
                  <td className="tabla-check">
                    <input type="checkbox" checked={elegida} onChange={() => alternarFila(k)}
                      aria-label={`Seleccionar ${columnas[0]?.valor?.(f) ?? 'fila'}`} />
                  </td>
                )}
                {columnas.map((c) => (
                  <td key={c.id} data-etiqueta={c.titulo} className={c.alinear === 'derecha' ? 'derecha' : undefined}>
                    {c.render ? c.render(f, contexto) : c.valor?.(f)}
                  </td>
                ))}
                {accionesFila && (
                  <td className="tabla-acciones"><MenuAcciones opciones={accionesFila(f, contexto)} etiqueta="Acciones de la fila" /></td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!visibles.length && <p className="muted tabla-vacia">{vacio}</p>}
      </ListaEstable>

      <div className="tabla-pie">
        <div className="muted tabla-por-pagina">
          Mostrar
          <Desplegable valor={eleccionPorPagina} etiqueta="Filas por página"
            onChange={(n) => { setPorPagina(n === 'auto' ? n : Number(n)); setPagina(1); }}
            opciones={[
              ...(conAuto ? [{ valor: 'auto', label: 'Auto' }] : []),
              ...POR_PAGINA.map((n) => ({ valor: n, label: String(n) })),
            ]} />
        </div>
        <Paginacion pagina={paginaActual} total={totalPaginas} onCambiar={setPagina} />
      </div>
    </div>
  );
}
