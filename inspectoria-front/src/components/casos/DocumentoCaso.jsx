import { useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, Printer } from 'lucide-react';
import VistaPreviaArchivo from '../ui/VistaPreviaArchivo.jsx';
import { getActaPdf, getFichaCasoPdf } from '../../servicios/api.js';
import { useAvisos } from '../../contextos/avisos.jsx';
import { descargar } from '../../servicios/descargas.js';

// Ficha del caso y acta de la reunión como hoja (vista previa e impresión). El contenido lo arma el
// back en bloques (services/documentos_caso.js, el mismo que dibuja el PDF), así lo que se ve es lo
// que sale en el PDF. Estilos de la ficha (.hoja-ficha) más .hoja-documento (index.css).
export function HojaDocumento({ contenido: c }) {
  return (
    <div className="hoja-ficha hoja-documento">
      <header>
        <p>{c.encabezado}</p>
        <h1>{c.titulo}</h1>
        {c.subtitulo && <h2>{c.subtitulo}</h2>}
        <p>{c.emitida}</p>
      </header>

      {c.bloques.map((b) => (
        <section key={b.titulo}>
          <h3>{b.titulo}</h3>
          {b.tipo === 'datos' && (
            <dl className="hoja-datos">
              {b.filas.map(([etiqueta, valor]) => (
                <div key={etiqueta}><dt>{etiqueta}:</dt> <dd>{valor}</dd></div>
              ))}
            </dl>
          )}
          {b.tipo === 'texto' && <p className="hoja-texto">{b.texto}</p>}
          {b.tipo === 'lista' && (
            b.items.length ? b.items.map((item, i) => (
              <div key={`${item.titulo}-${i}`} className="hoja-item">
                <b>{item.titulo}</b>
                {item.detalle && <p className="hoja-texto">{item.detalle}</p>}
              </div>
            )) : <p>{b.vacio}</p>
          )}
          {/* Líneas en blanco y casillas: se llenan a mano en la reunión */}
          {b.tipo === 'lineas' && (
            <div className="hoja-lineas" aria-hidden="true">
              {Array.from({ length: b.cantidad }, (_, i) => <span key={i} />)}
            </div>
          )}
          {b.tipo === 'casillas' && (
            <>
              <div className="hoja-casillas">
                {b.opciones.map((opcion) => <span key={opcion}><i aria-hidden="true" />{opcion}</span>)}
              </div>
              {b.linea && <p>{b.linea}</p>}
            </>
          )}
        </section>
      ))}

      {c.firmas.length > 0 && (
        <div className="hoja-firmas">
          {c.firmas.map((firma) => <span key={firma}>{firma}</span>)}
        </div>
      )}
      <footer>{c.pie}</footer>
    </div>
  );
}

// Vista previa con "PDF" e "Imprimir". documento: lo que entrega useVistaDocumento() (casos.js).
// Mientras está abierta monta en <body> el documento para imprimir (.carta-impresion, la misma regla
// de impresión de la carta): al imprimir sale solo el documento.
export default function VistaDocumentoCaso({ documento }) {
  const avisar = useAvisos();
  const [descargando, setDescargando] = useState(false);
  const c = documento.contenido;
  const esActa = documento.tipo === 'acta';

  const descargarPdf = async () => {
    setDescargando(true);
    try {
      const { blob } = await (esActa ? getActaPdf(documento.id) : getFichaCasoPdf(documento.id));
      descargar(blob, c.nombreArchivo);
    } catch (e) {
      avisar({ tipo: 'error', texto: e.message || 'No se pudo descargar el PDF.' });
    } finally {
      setDescargando(false);
    }
  };

  return (
    <>
      <VistaPreviaArchivo abierta={documento.abierta} titulo={esActa ? 'Acta de la reunión' : 'Ficha del caso'}
        subtitulo={c?.subtitulo} cargando={documento.cargando} textoCargando="Preparando el documento…"
        error={documento.error} onCerrar={documento.cerrar}
        acciones={c && (
          <>
            <button type="button" className="btn ghost" onClick={descargarPdf} disabled={descargando} title="Descargar en PDF">
              <FileDown size={16} aria-hidden="true" /> {descargando ? 'Descargando…' : 'PDF'}
            </button>
            <button type="button" className="btn" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
          </>
        )}>
        {c && <div className="ficha-papel"><HojaDocumento contenido={c} /></div>}
      </VistaPreviaArchivo>
      {documento.abierta && c && createPortal(
        <div className="carta-impresion"><HojaDocumento contenido={c} /></div>,
        document.body,
      )}
    </>
  );
}
