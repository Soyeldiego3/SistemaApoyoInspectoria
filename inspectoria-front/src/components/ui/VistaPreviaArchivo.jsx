import { useEffect, useState } from 'react';
import { Download, FileText, X } from 'lucide-react';
import HojasExcel from './HojasExcel.jsx';
import { descargar } from '../../servicios/descargas.js';

// Vista previa (solo lectura) antes de descargar o imprimir (Fase 4). Muestra una de tres cosas:
//  - archivo: { blob, nombre } → un PDF dentro de la página (carta de citación, exportar en PDF),
//    o una imagen si el blob es image/* (documento adjunto de un justificativo).
//    "Descargar" guarda ese mismo archivo (no se vuelve a generar).
//  - tabla: { hojas, totalHojas, archivos?, archivo?, onElegirArchivo? } → un Excel o ZIP como
//    tabla (components/ui/HojasExcel.jsx).
//  - children: un contenido propio (la ficha del alumno sobre una hoja blanca).
// subtitulo: texto bajo el título (por defecto, el nombre del archivo). avisos: textos de advertencia.
// onDescargar: si viene, "Descargar" lo usa (p. ej. para volver a pedir el Excel); descargando: ocupado.
// acciones: botones propios del pie en lugar de "Descargar" (p. ej. "Imprimir").
// Si el dispositivo no muestra PDFs dentro de la página (algunos teléfonos), se avisa y queda
// solo "Descargar". En la app de escritorio se necesita plugins: true (desktop/main.js).
// Mientras está abierta se bloquea el scroll del fondo (solo <html>). Escape la cierra solo a ella,
// no al panel que pueda haber debajo.
export default function VistaPreviaArchivo({
  abierta, titulo = 'Vista previa', subtitulo, archivo, tabla, avisos = [], cargando = false, error = '',
  textoCargando = 'Generando el archivo…',
  onCerrar, onDescargar, descargando = false, acciones, children,
}) {
  const [url, setUrl] = useState('');
  // navigator.pdfViewerEnabled es false donde el navegador no muestra PDFs en la página
  const muestraPdf = typeof navigator === 'undefined' || navigator.pdfViewerEnabled !== false;
  // Una imagen (documento adjunto) se muestra como imagen, no en el visor de PDF
  const esImagen = Boolean(archivo?.blob?.type?.startsWith('image/'));

  useEffect(() => {
    if (!archivo?.blob) { setUrl(''); return undefined; }
    const enlace = URL.createObjectURL(archivo.blob);
    setUrl(enlace);
    return () => URL.revokeObjectURL(enlace);
  }, [archivo]);

  useEffect(() => {
    if (!abierta) return undefined;
    const html = document.documentElement;
    const posicion = window.scrollY;
    const prev = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prev;
      window.scrollTo(0, posicion);
    };
  }, [abierta]);

  useEffect(() => {
    if (!abierta) return undefined;
    const teclas = (e) => {
      // defaultPrevented: un menú de adentro (p. ej. "Correo") ya usó Escape para cerrarse
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.stopPropagation(); // el panel de abajo (Exportar / Importar) escucha en window
      onCerrar();
    };
    document.addEventListener('keydown', teclas);
    return () => document.removeEventListener('keydown', teclas);
  }, [abierta, onCerrar]);

  if (!abierta) return null;
  const textoSubtitulo = subtitulo ?? archivo?.nombre;
  const puedeDescargar = Boolean(onDescargar || archivo?.blob);
  const claseCuerpo = children ? 'desplazable' : tabla ? 'tabla' : '';

  return (
    <div className="overlay centrado" onClick={onCerrar}>
      <div className="sheet modal vista-previa" role="dialog" aria-modal="true" aria-labelledby="vista-previa-titulo"
        onClick={(e) => e.stopPropagation()}>
        <div className="vista-previa-cab">
          <div>
            <h2 id="vista-previa-titulo">{titulo}</h2>
            {textoSubtitulo && <p className="muted">{textoSubtitulo}</p>}
          </div>
          <button type="button" className="menu-boton" onClick={onCerrar} aria-label="Cerrar vista previa"><X size={18} /></button>
        </div>
        {avisos.map((aviso) => <p key={aviso} className="msg aviso" role="status">{aviso}</p>)}
        <div className={`vista-previa-cuerpo ${claseCuerpo}`.trim()}>
          {cargando && <p className="muted vista-previa-centro">{textoCargando}</p>}
          {error && <p className="msg error" role="alert">{error}</p>}
          {!cargando && children}
          {!cargando && tabla && <HojasExcel {...tabla} />}
          {url && esImagen && <img src={url} alt={textoSubtitulo || titulo} className="vista-previa-imagen" />}
          {url && !esImagen && muestraPdf && <iframe src={url} title={titulo} className="vista-previa-pdf" />}
          {url && !esImagen && !muestraPdf && (
            <div className="vista-previa-centro">
              <FileText size={40} aria-hidden="true" />
              <p className="muted">Este dispositivo no muestra la vista previa del PDF. Descárgalo para abrirlo.</p>
            </div>
          )}
        </div>
        <div className="vista-previa-pie">
          <button type="button" className="btn ghost" onClick={onCerrar}>Cerrar</button>
          {acciones || (puedeDescargar && (
            <button type="button" className="btn" disabled={cargando || descargando || Boolean(error)}
              onClick={() => (onDescargar ? onDescargar() : descargar(archivo.blob, archivo.nombre))}>
              <Download size={16} aria-hidden="true" /> {descargando ? 'Descargando…' : 'Descargar'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
