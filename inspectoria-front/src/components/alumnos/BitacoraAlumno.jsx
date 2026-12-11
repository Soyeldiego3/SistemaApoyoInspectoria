import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BellRing, ChevronRight, FileCheck, FolderOpen, NotebookPen, Paperclip, Pencil, Plus, Trash2,
} from 'lucide-react';
import Chips from '../ui/Chips.jsx';
import MenuAcciones from '../ui/MenuAcciones.jsx';
import { EmptyState } from '../ui/Skeleton.jsx';
import { fechaDeIso } from '../../casos.js';
import { fechaCorta } from '../../fechas.js';

// Filtros de la línea de tiempo (el id es el origen del hito; 'todo' los muestra todos)
const FILTROS = [
  { id: 'todo', label: 'Todo' },
  { id: 'escrita', label: 'Escritas' },
  { id: 'justificativo', label: 'Justificativos' },
  { id: 'documento', label: 'Documentos' },
  { id: 'caso', label: 'Casos' },
  { id: 'alerta', label: 'Alertas' },
];
const ICONOS = {
  escrita: NotebookPen, justificativo: FileCheck, documento: Paperclip, caso: FolderOpen, alerta: BellRing,
};
// Color del punto de cada hito (clases de .linea-tiempo, las mismas del detalle del caso)
const claseDe = (h) => {
  if (h.origen === 'caso') return h.id.startsWith('caso-cerrado-') ? 'cerrado' : 'warn';
  return { justificativo: 'ok', documento: 'ok', alerta: 'warn' }[h.origen];
};

// Bitácora del alumno (ficha → pestaña "Bitácora"): lo que escribe Inspectoría (observaciones,
// entrevistas, contactos) junto con lo que registra la app (justificativos, documentos, casos y
// alertas atendidas), de lo más reciente a lo más antiguo. Las fechas se muestran DD-MM-YYYY.
// linea: hitos de GET /api/bitacora/:rut (null mientras carga). Los permisos de cada entrada
// escrita (puedeEditar: su autor; puedeBorrar: el administrador) vienen del back.
// retorno: ruta de la ficha, para que "Ficha" en las migas del caso vuelva aquí.
export default function BitacoraAlumno({
  linea, error = '', onNueva, onEditar, onBorrar, retorno,
}) {
  const [filtro, setFiltro] = useState('todo');

  const cantidad = (id) => (id === 'todo' ? linea?.length : linea?.filter((h) => h.origen === id).length) ?? 0;
  const opciones = FILTROS.map((f) => ({ ...f, label: `${f.label} (${cantidad(f.id)})` }));
  const visibles = (linea || []).filter((h) => filtro === 'todo' || h.origen === filtro);

  let contenido;
  if (error) contenido = <p className="msg error" role="alert">{error}</p>;
  else if (!linea) contenido = <EmptyState texto="Cargando la bitácora…" filas={3} />;
  else if (!linea.length) {
    contenido = (
      <EmptyState filas={0}
        texto='Todavía no hay registros. Usa "Nueva entrada" para anotar una observación, una entrevista o un contacto con el apoderado.' />
    );
  } else if (!visibles.length) {
    contenido = <section className="card" role="status"><p className="muted">No hay registros de este tipo.</p></section>;
  } else {
    contenido = (
      <section className="card bitacora-linea">
        <ol className="linea-tiempo">
          {visibles.map((h) => {
            const Icono = ICONOS[h.origen] || NotebookPen;
            const escrita = h.origen === 'escrita';
            return (
              <li key={h.id} className={claseDe(h)}>
                <div className="linea-tiempo-cab">
                  <Icono size={15} className="bitacora-icono" aria-hidden="true" />
                  <b>{h.titulo}</b>
                  <span className="muted">
                    {fechaCorta(h.fecha)}{h.hora ? ` ${h.hora}` : ''}{h.autor ? ` · por ${h.autor}` : ''}
                  </span>
                  {escrita && (
                    <MenuAcciones etiqueta="Acciones de la entrada" opciones={[
                      h.puedeEditar && { id: 'editar', label: 'Editar', Icono: Pencil, onClick: () => onEditar(h) },
                      h.puedeBorrar && { id: 'borrar', label: 'Borrar', Icono: Trash2, peligro: true, onClick: () => onBorrar(h) },
                    ]} />
                  )}
                </div>
                {/* Lo escrito se lee completo (con sus saltos de línea); lo automático va en gris */}
                {h.detalle && <p className={escrita ? undefined : 'muted'}>{h.detalle}</p>}
                {h.editado && (
                  <p className="muted bitacora-editada">
                    Editada el {fechaDeIso(h.editado.en)}{h.editado.por ? ` por ${h.editado.por}` : ''}
                  </p>
                )}
                {h.idCaso && (
                  <div className="linea-tiempo-acciones">
                    <Link to={`/casos/${h.idCaso}`} state={{ returnTo: retorno, returnLabel: 'Ficha' }} className="linkbtn">
                      Ver caso <ChevronRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    );
  }

  return (
    <>
      <div className="vista-controles">
        {linea?.length ? <Chips opciones={opciones} valor={filtro} onChange={setFiltro} /> : <span />}
        <button type="button" className="btn bitacora-nueva" onClick={onNueva}>
          <Plus size={16} aria-hidden="true" /> Nueva entrada
        </button>
      </div>
      {contenido}
    </>
  );
}
