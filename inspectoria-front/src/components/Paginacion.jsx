import { ChevronLeft, ChevronRight } from 'lucide-react';

// Botones de página "‹ 2 / 7 ›" (TablaGestion, grupos de Auditoría → Alertas).
// pagina: 1..total. onCambiar(nuevaPagina). etiqueta: para lectores de pantalla (ej. "Páginas de licencias").
export default function Paginacion({ pagina, total, onCambiar, etiqueta = 'Páginas' }) {
  return (
    <div className="tabla-paginas" role="group" aria-label={etiqueta}>
      <button type="button" className="iconbtn" aria-label="Página anterior" disabled={pagina <= 1}
        onClick={() => onCambiar(pagina - 1)}><ChevronLeft size={18} /></button>
      <span aria-live="polite">{pagina} / {total}</span>
      <button type="button" className="iconbtn" aria-label="Página siguiente" disabled={pagina >= total}
        onClick={() => onCambiar(pagina + 1)}><ChevronRight size={18} /></button>
    </div>
  );
}
