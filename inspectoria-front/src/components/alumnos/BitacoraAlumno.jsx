import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BellRing, ChevronRight, ExternalLink, Eye, FileCheck, FolderOpen, NotebookPen, Paperclip, Pencil, Plus, Trash2,
} from 'lucide-react';
import Chips from '../ui/Chips.jsx';
import ListaEstable from '../ui/ListaEstable.jsx';
import MenuAcciones from '../ui/MenuAcciones.jsx';
import Paginacion from '../ui/Paginacion.jsx';
import { EmptyState } from '../ui/Skeleton.jsx';
import { fechaDeIso } from '../../logica/casos.js';
import { fechaCorta } from '../../utilidades/fechas.js';
import { formatearRut } from '../../utilidades/texto.js';
import { buscarMedico } from '../../logica/evidencia.js';
import { paginar } from '../../logica/filtrosAuditar.js';
import { useEscritorio, volverAlInicioSiHaceFalta } from '../../hooks/pantalla.js';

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
// evidencias: los documentos adjuntos (GET /evidencias/alumno/:rut). Se ven, se eliminan y se adjuntan
// desde aquí: el hito 'documento-<id>' es el de la evidencia con ese id. Están cifrados en el PC y no
// se borran al cerrar la app.
export default function BitacoraAlumno({
  linea, error = '', onNueva, onEditar, onBorrar, retorno,
  evidencias = [], abriendo = null, onVerDocumento, onEliminarDocumento, onAdjuntar,
}) {
  const [filtro, setFiltroElegido] = useState('todo');
  const [paginaPedida, setPaginaPedida] = useState(1);
  const controles = useRef(null);
  // 10 hitos por página en escritorio y 5 en el teléfono (menos scroll para llegar al pie)
  const porPagina = useEscritorio() ? 10 : 5;

  const cantidad = (id) => (id === 'todo' ? linea?.length : linea?.filter((h) => h.origen === id).length) ?? 0;
  const opciones = FILTROS.map((f) => ({ ...f, label: `${f.label} (${cantidad(f.id)})` }));
  const filtrados = (linea || []).filter((h) => filtro === 'todo' || h.origen === filtro);
  const { items: visibles, pagina, total: totalPaginas } = paginar(filtrados, paginaPedida, porPagina);
  const primero = (pagina - 1) * porPagina + 1;

  const setFiltro = (id) => { setFiltroElegido(id); setPaginaPedida(1); };
  const cambiarPagina = (nueva) => {
    setPaginaPedida(nueva);
    // Bajo 900 px, si la barra de filtros quedó arriba de la pantalla, vuelve a ella
    // (scroll-margin-top deja el espacio de la barra superior fija)
    volverAlInicioSiHaceFalta(controles.current, 60);
  };

  let contenido;
  if (error) contenido = <p className="msg error" role="alert">{error}</p>;
  else if (!linea) contenido = <EmptyState texto="Cargando la bitácora…" filas={3} />;
  else if (!linea.length) {
    contenido = (
      <EmptyState filas={0}
        texto='Todavía no hay registros. Usa "Nueva entrada" para anotar una observación, una entrevista o un contacto con el apoderado.' />
    );
  } else if (!visibles.length) {
    contenido = (
      <section className="card" role="status">
        <p className="muted">
          {filtro === 'documento'
            ? 'No hay documentos adjuntos. Usa "Adjuntar documento" o agrégalo al justificar.'
            : 'No hay registros de este tipo.'}
        </p>
      </section>
    );
  } else {
    contenido = (
      <section className="card bitacora-linea">
        <ListaEstable clave={`${filtro}|${porPagina}|${filtrados.length}`} activa={totalPaginas > 1}>
        <ol className="linea-tiempo">
          {visibles.map((h) => {
            const Icono = ICONOS[h.origen] || NotebookPen;
            const escrita = h.origen === 'escrita';
            const documento = h.origen === 'documento' ? evidencias.find((e) => h.id === `documento-${e.id}`) : null;
            const medico = documento?.medicoNombre
              || (documento?.medicoRut ? `RUT médico ${formatearRut(documento.medicoRut)}` : '');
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
                {h.detalle && (
                  <p className={escrita ? undefined : 'muted'}>{h.detalle}{medico ? ` · ${medico}` : ''}</p>
                )}
                {documento && (
                  <div className="linea-tiempo-acciones">
                    <button type="button" className="linkbtn" onClick={() => onVerDocumento(documento)}
                      disabled={abriendo === documento.id}>
                      <Eye size={14} aria-hidden="true" /> Ver documento
                    </button>
                    {documento.medicoRut && (
                      <button type="button" className="linkbtn" onClick={() => buscarMedico(formatearRut(documento.medicoRut))}
                        title="Copia el RUT del médico y abre el buscador de la Superintendencia de Salud">
                        Buscar médico <ExternalLink size={13} aria-hidden="true" />
                      </button>
                    )}
                    <button type="button" className="linkbtn peligro" onClick={() => onEliminarDocumento(documento)}>
                      <Trash2 size={14} aria-hidden="true" /> Eliminar
                    </button>
                  </div>
                )}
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
        </ListaEstable>
        {totalPaginas > 1 && (
          <div className="alertas-pie">
            <span className="muted">{primero}–{primero + visibles.length - 1} de {filtrados.length}</span>
            <Paginacion pagina={pagina} total={totalPaginas} onCambiar={cambiarPagina} etiqueta="Páginas de la bitácora" />
          </div>
        )}
      </section>
    );
  }

  return (
    <>
      <div className="vista-controles bitacora-controles" ref={controles}>
        {linea?.length ? (
          <Chips opciones={opciones} valor={filtro} onChange={setFiltro} etiqueta="Filtrar la bitácora"
            desplegableSiNoCaben />
        ) : <span />}
        <div className="bitacora-acciones">
          {/* Bajo 600 px queda solo el clip */}
          <button type="button" className="btn ghost bitacora-nueva" onClick={onAdjuntar} aria-label="Adjuntar documento"
            title="Adjuntar un certificado, licencia o correo a días ya justificados">
            <Paperclip size={16} aria-hidden="true" /> <span>Adjuntar documento</span>
          </button>
          <button type="button" className="btn bitacora-nueva" onClick={onNueva}>
            <Plus size={16} aria-hidden="true" /> Nueva entrada
          </button>
        </div>
      </div>
      {contenido}
    </>
  );
}
