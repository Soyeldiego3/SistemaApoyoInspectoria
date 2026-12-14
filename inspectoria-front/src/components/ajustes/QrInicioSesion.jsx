import { useEffect, useState } from 'react';
import { QrCode } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { crearCodigoQr } from '../../servicios/api.js';

const REINTENTO_MS = 5000;
const visibleAhora = () => document.visibilityState === 'visible';

// QR de "Conectar desde el teléfono": la URL lleva un código de un solo uso que dura
// 60 s, así el teléfono entra con la sesión del PC. Se renueva solo mientras la ventana
// está a la vista; si no se puede generar, el QR muestra solo la URL (login normal).
// Es SVG para que escale con la ventana: entre 180 y 320 px, según el ancho y el alto disponibles.
//
// oculto: ya entró un teléfono. No se generan códigos y se ve un dibujo difuminado (no es el código:
// no sirve aunque se escanee) con el botón para pedir uno nuevo (onMostrar).
const TAMANO_QR = 'clamp(180px, min(60vw, 42vh), 320px)';
const ESTILO_QR = { width: TAMANO_QR, height: 'auto', borderRadius: 'var(--r-sm)', background: '#fff' };
export default function QrInicioSesion({ urlBase, oculto = false, onMostrar }) {
  const [qr, setQr] = useState(null); // { url, usuario, renuevaEn }
  const [restante, setRestante] = useState(0);
  const [visible, setVisible] = useState(visibleAhora);

  useEffect(() => {
    const cambiar = () => setVisible(visibleAhora());
    document.addEventListener('visibilitychange', cambiar);
    return () => document.removeEventListener('visibilitychange', cambiar);
  }, []);

  useEffect(() => {
    if (!visible || oculto) {
      setQr(null); // con la ventana o el código ocultos no se generan códigos
      return undefined;
    }
    let activo = true;
    let timer;
    const pedir = async () => {
      try {
        const r = await crearCodigoQr();
        if (!activo) return;
        setQr({ url: r.url, usuario: r.usuario, renuevaEn: Date.now() + r.renovarEnMs });
        timer = setTimeout(pedir, r.renovarEnMs);
      } catch {
        // p. ej. el túnel de Cloudflare todavía se está conectando o el HTTPS de la red se está abriendo
        if (!activo) return;
        setQr(null);
        timer = setTimeout(pedir, REINTENTO_MS);
      }
    };
    pedir();
    return () => { activo = false; clearTimeout(timer); };
  }, [visible, urlBase, oculto]);

  useEffect(() => {
    if (!qr) return undefined;
    const tick = () => setRestante(Math.max(0, Math.ceil((qr.renuevaEn - Date.now()) / 1000)));
    tick();
    const intervalo = setInterval(tick, 1000);
    return () => clearInterval(intervalo);
  }, [qr]);

  if (oculto) {
    return (
      <div style={{ display: 'grid', justifyItems: 'center', gap: 8 }}>
        <div className="qr-oculto">
          <QRCodeSVG value="codigo-oculto" size={320} marginSize={3} aria-hidden="true" style={ESTILO_QR} />
          <button type="button" className="btn" onClick={onMostrar}>
            <QrCode size={16} aria-hidden="true" /> Conectar otro dispositivo
          </button>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: '.85rem', textAlign: 'center' }} role="status">
          Código oculto porque ya entró un dispositivo.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', justifyItems: 'center', gap: 8 }}>
      {/* Fondo blanco siempre (también en modo oscuro): los lectores de QR lo necesitan */}
      <QRCodeSVG value={qr?.url || urlBase} size={320} marginSize={3} title="Código QR para entrar desde el teléfono"
        style={ESTILO_QR} />
      <p className="muted" style={{ margin: 0, fontSize: '.85rem', textAlign: 'center' }} aria-live="polite">
        {qr
          ? <>Entra como <strong>{qr.usuario}</strong>. Se renueva en {restante} s.</>
          : 'Generando código…'}
      </p>
    </div>
  );
}
