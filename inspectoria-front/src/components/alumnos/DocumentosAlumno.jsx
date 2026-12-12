import {
  ExternalLink, Eye, FileText, Image as IconoImagen, Paperclip, Trash2,
} from 'lucide-react';
import { motivoCorto } from './JustifySheet.jsx';
import { fechaCorta } from '../../utilidades/fechas.js';
import { buscarMedico, tamanoLegible } from '../../logica/evidencia.js';
import { formatearRut } from '../../utilidades/texto.js';

const APLICA = { inasistencia: 'Inasistencias', atraso: 'Atrasos' };
const textoRango = ({ desde, hasta }) => (desde === hasta ? fechaCorta(desde) : `${fechaCorta(desde)} al ${fechaCorta(hasta)}`);

// Documentos adjuntos del alumno (evidencia de sus justificativos), en la ficha.
// Se guardan cifrados en el PC y no se borran al cerrar la app: se eliminan a mano desde aquí.
// evidencias: [{ id, desde, hasta, aplicaA, tipo, nombre, mime, tamano, medicoNombre, medicoRut }]
export default function DocumentosAlumno({
  evidencias = [], onVer, onEliminar, onAdjuntar, abriendo = null,
}) {
  return (
    <section className="card documentos-alumno">
      <div className="card-cab">
        <h2>Documentos adjuntos</h2>
        <button type="button" className="linkbtn" onClick={onAdjuntar}
          title="Adjuntar un certificado, licencia o correo a días ya justificados">
          <Paperclip size={14} aria-hidden="true" /> Adjuntar documento
        </button>
      </div>
      {!evidencias.length ? (
        <p className="muted">Sin documentos. Puedes adjuntarlos al justificar o desde aquí.</p>
      ) : (
        <div className="list">
          {evidencias.map((e) => {
            const Icono = e.mime === 'application/pdf' ? FileText : IconoImagen;
            const detalle = [
              textoRango(e),
              APLICA[e.aplicaA],
              e.medicoNombre || (e.medicoRut ? `RUT ${formatearRut(e.medicoRut)}` : ''),
              tamanoLegible(e.tamano),
            ].filter(Boolean).join(' · ');
            return (
              <div key={e.id} className="item documento-fila">
                <div className="fila-fecha">
                  <span className="documento-icono" aria-hidden="true"><Icono size={18} /></span>
                  <div>
                    <b>{motivoCorto(e.tipo)}</b>
                    <span className="muted">{detalle}</span>
                  </div>
                </div>
                <div className="tags">
                  {e.medicoRut && (
                    <button type="button" className="linkbtn buscar-medico" onClick={() => buscarMedico(formatearRut(e.medicoRut))}
                      title="Copia el RUT del médico y abre el buscador de la Superintendencia de Salud">
                      Buscar médico <ExternalLink size={13} aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" className="iconbtn" onClick={() => onVer(e)} disabled={abriendo === e.id}
                    aria-label={`Ver ${e.nombre}`} title="Ver documento"><Eye size={17} /></button>
                  <button type="button" className="iconbtn peligro" onClick={() => onEliminar(e)}
                    aria-label={`Eliminar ${e.nombre}`} title="Eliminar documento"><Trash2 size={17} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
