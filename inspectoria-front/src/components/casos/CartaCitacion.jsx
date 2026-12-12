import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown, Copy, FileDown, Mail, Printer,
} from 'lucide-react';
import MenuAcciones from '../ui/MenuAcciones.jsx';
import VistaPreviaArchivo from '../ui/VistaPreviaArchivo.jsx';
import { getCartaCitacion } from '../../servicios/api.js';
import { useAvisos } from '../../contextos/avisos.jsx';
import {
  enlaceGmail, enlaceGmailAndroid, enlaceGmailIos, enlaceMailto, telefono, textoCarta,
} from '../../logica/casos.js';
import { descargar } from '../../servicios/descargas.js';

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

// Abre una app desde la página (iPhone). Si a los `ms` la página sigue visible, la app no se abrió
// (no está instalada) y se usa `respaldo`. Si se abrió, la página pasa a segundo plano y no se usa.
function abrirAppConRespaldo(url, respaldo, ms = 1500) {
  let salio = false;
  const alOcultar = () => { if (document.visibilityState === 'hidden') salio = true; };
  const alSalir = () => { salio = true; };
  document.addEventListener('visibilitychange', alOcultar);
  window.addEventListener('pagehide', alSalir);
  window.location.href = url;
  setTimeout(() => {
    document.removeEventListener('visibilitychange', alOcultar);
    window.removeEventListener('pagehide', alSalir);
    if (!salio && document.visibilityState === 'visible') window.location.href = respaldo;
  }, ms);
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

  // El destinatario lo escribe el inspector: no se guardan datos del apoderado (Ley 19.628).
  // Gmail: en el PC, Gmail web; en el teléfono, la app de Gmail (en el navegador muchas veces no
  // hay sesión). La cuenta de envío se elige en "De" dentro de Gmail (mailto no puede indicarla).
  const enviarCorreo = (destino) => {
    const { texto } = textoCarta(c);
    if (destino !== 'gmail') {
      window.location.href = enlaceMailto(c.asunto, texto);
      return;
    }
    const sistema = telefono();
    if (!sistema) {
      window.open(enlaceGmail(c.asunto, texto), '_blank', 'noopener');
      return;
    }
    avisar({ tipo: 'info', duracion: 8000, texto: 'Se abrirá Gmail. Antes de enviar, revisa la cuenta en «De».' });
    // Sin window.open: abrir una app desde una pestaña nueva deja esa pestaña vacía
    if (sistema === 'android') window.location.href = enlaceGmailAndroid(c.asunto, texto);
    else abrirAppConRespaldo(enlaceGmailIos(c.asunto, texto), enlaceMailto(c.asunto, texto));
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
