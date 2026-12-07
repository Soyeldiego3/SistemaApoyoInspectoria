import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown, Copy, FileDown, Mail, Printer,
} from 'lucide-react';
import MenuAcciones from './MenuAcciones.jsx';
import VistaPreviaArchivo from './VistaPreviaArchivo.jsx';
import { getCartaCitacion } from '../api.js';
import { useAvisos } from '../avisos.jsx';
import { enlaceGmail, enlaceMailto, textoCarta } from '../casos.js';
import { descargar } from '../descargas.js';

// Párrafo hecho de tramos { texto, negrita }
function Tramos({ tramos }) {
  return tramos.map((t, i) => (t.negrita ? <b key={i}>{t.texto}</b> : <span key={i}>{t.texto}</span>));
}

// La carta de citación como hoja (vista previa e impresión). contenido: lo arma el back
// (services/carta_citacion.js, el mismo que dibuja el PDF). Estilos en .hoja-carta (index.css).
export function CartaCitacion({ contenido: c }) {
  return (
    <div className="hoja-carta">
      <header>
        <b>{c.encabezado}</b>
        <p>{c.emitida}</p>
      </header>
      <h1>{c.titulo}</h1>
      <p><Tramos tramos={c.destinatario} /></p>
      <p>{c.saludo}</p>
      {c.parrafos.map((tramos, i) => <p key={i}><Tramos tramos={tramos} /></p>)}
      <p>{c.despedida}</p>
      <div className="hoja-carta-firma">
        {c.firma.map((linea, i) => (i === 0 ? <b key={linea}>{linea}</b> : <span key={linea}>{linea}</span>))}
      </div>
      {/* Colilla desprendible: el apoderado la firma y el alumno la devuelve a Inspectoría */}
      <div className="hoja-carta-colilla">
        <p className="hoja-carta-cortar">{c.colilla.aviso}</p>
        <b>{c.colilla.titulo}</b>
        {c.colilla.datos.map((dato) => <p key={dato}>{dato}</p>)}
        {c.colilla.firmas.map((linea) => <p key={linea} className="hoja-carta-linea">{linea}</p>)}
      </div>
      <footer>{c.pie}</footer>
    </div>
  );
}

// Copia la carta al portapapeles: con formato (negritas) si se puede; si no, solo el texto.
// Sin permiso del navegador se usa el método antiguo (textarea + execCommand).
async function copiar({ texto, html }) {
  try {
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([texto], { type: 'text/plain' }),
      })]);
      return true;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch { /* se intenta el método antiguo */ }
  const area = document.createElement('textarea');
  area.value = texto;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  return ok;
}

// Vista previa de la carta (hoja blanca: se ve también en el teléfono) con Copiar, Correo (Gmail u
// otra app), PDF e Imprimir. carta: lo que entrega useVistaCarta() (casos.js).
// Mientras está abierta monta en <body> la carta para imprimir (.carta-impresion): al imprimir sale
// solo la carta, también en la ficha del alumno (index.css oculta ahí la ficha).
export default function VistaCarta({ carta }) {
  const avisar = useAvisos();
  const [descargando, setDescargando] = useState(false);
  const c = carta.contenido;

  const copiarCarta = async () => {
    const ok = await copiar(textoCarta(c));
    avisar(ok
      ? { tipo: 'ok', texto: 'Carta copiada. Puedes pegarla en un correo o mensaje.' }
      : { tipo: 'error', texto: 'No se pudo copiar. Selecciona el texto de la carta y cópialo a mano.' });
  };

  // El destinatario lo escribe el inspector: no se guardan datos del apoderado (Ley 19.628)
  const enviarCorreo = (destino) => {
    const { texto } = textoCarta(c);
    if (destino === 'gmail') window.open(enlaceGmail(c.asunto, texto), '_blank', 'noopener');
    else window.location.href = enlaceMailto(c.asunto, texto);
  };

  const descargarPdf = async () => {
    setDescargando(true);
    try {
      const { blob } = await getCartaCitacion(carta.idCitacion);
      descargar(blob, c.nombreArchivo);
    } catch (e) {
      avisar({ tipo: 'error', texto: e.message || 'No se pudo descargar el PDF.' });
    } finally {
      setDescargando(false);
    }
  };

  return (
    <>
      <VistaPreviaArchivo abierta={carta.abierta} titulo="Carta de citación" subtitulo={c?.asunto}
        cargando={carta.cargando} error={carta.error} onCerrar={carta.cerrar}
        acciones={c && (
          <>
            <button type="button" className="btn ghost" onClick={copiarCarta} title="Copiar el texto de la carta">
              <Copy size={16} aria-hidden="true" /> Copiar
            </button>
            <MenuAcciones etiqueta="Enviar por correo" arriba
              boton={<span className="vista-previa-menu"><Mail size={16} aria-hidden="true" /> Correo <ChevronDown size={14} aria-hidden="true" /></span>}
              opciones={[
                { id: 'gmail', label: 'Gmail', Icono: Mail, onClick: () => enviarCorreo('gmail') },
                { id: 'app', label: 'Otra app de correo', Icono: Mail, onClick: () => enviarCorreo('app') },
              ]} />
            <button type="button" className="btn ghost" onClick={descargarPdf} disabled={descargando} title="Descargar la carta en PDF">
              <FileDown size={16} aria-hidden="true" /> {descargando ? 'Descargando…' : 'PDF'}
            </button>
            <button type="button" className="btn" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
          </>
        )}>
        {c && <div className="ficha-papel"><CartaCitacion contenido={c} /></div>}
      </VistaPreviaArchivo>
      {carta.abierta && c && createPortal(
        <div className="carta-impresion"><CartaCitacion contenido={c} /></div>,
        document.body,
      )}
    </>
  );
}
