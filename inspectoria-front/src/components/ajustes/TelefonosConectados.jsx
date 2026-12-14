import { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { desconectarTelefono } from '../../servicios/api.js';
import { useAvisos } from '../../contextos/avisos.jsx';
import DialogoConfirmar from '../ui/DialogoConfirmar.jsx';

// Lista de "Conectar desde el teléfono" (Ajustes → Red y equipo, solo PC): quién entró con el QR
// en este encendido del acceso y el botón para sacarlo. Las sesiones viven en el back
// (services/sesiones_telefono.js) y llegan en getRedInfo().sesiones.

// Sin peticiones en este rato se muestra "Última actividad hace…" en vez de "Activo ahora"
export const ACTIVO_MS = 2 * 60 * 1000;

const horaCorta = (ms) => new Date(ms).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });

// "Activo ahora" | "Última actividad hace 5 min" | "Última actividad hace 1 h 10 min"
export function textoActividad(ultimaActividad, ahora = Date.now()) {
  const ms = ahora - ultimaActividad;
  if (ms < ACTIVO_MS) return 'Activo ahora';
  const minutos = Math.floor(ms / 60000);
  if (minutos < 60) return `Última actividad hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  return `Última actividad hace ${horas} h${minutos % 60 ? ` ${minutos % 60} min` : ''}`;
}

const VIAS = { tunel: 'Cloudflare', lan: 'Red local' };

// Ícono + quién es, desde dónde y cuándo: en la fila de la lista y en la confirmación
function DatosTelefono({ sesion: s }) {
  const actividad = textoActividad(s.ultimaActividad);
  return (
    <>
      <Smartphone size={20} aria-hidden="true" className="telefono-icono" />
      <div className="telefono-datos">
        <strong>{s.usuario}</strong>
        {s.rol === 'admin' && <span className="tag">Admin</span>}
        <span className="muted">{[s.dispositivo, VIAS[s.via], s.ip].filter(Boolean).join(' · ')}</span>
        <span className="muted">
          Entró a las {horaCorta(s.inicio)} · <span className={actividad === 'Activo ahora' ? 'telefono-activo' : undefined}>{actividad}</span>
        </span>
      </div>
    </>
  );
}

export default function TelefonosConectados({ sesiones = [], onCambio }) {
  const avisar = useAvisos();
  const [porDesconectar, setPorDesconectar] = useState(null); // sesión que se pide confirmar
  const [cerrando, setCerrando] = useState(false);

  const desconectar = async () => {
    const s = porDesconectar;
    setCerrando(true);
    try {
      onCambio(await desconectarTelefono(s.id));
      setPorDesconectar(null);
      avisar({ tipo: 'ok', texto: `Se desconectó el teléfono de ${s.usuario}.` });
    } catch (e) {
      avisar({ tipo: 'error', texto: e.message || 'No se pudo desconectar el teléfono.' });
    } finally {
      setCerrando(false);
    }
  };

  return (
    <div className="telefonos-conectados">
      <h3>Dispositivos conectados ({sesiones.length})</h3>
      {!sesiones.length ? (
        <p className="muted">Nadie ha entrado todavía con el código QR.</p>
      ) : (
        <ul className="telefonos-lista">
          {sesiones.map((s) => (
            <li key={s.id} className="telefono-fila">
              <DatosTelefono sesion={s} />
              <button className="btn ghost" type="button" onClick={() => setPorDesconectar(s)}>
                Desconectar
              </button>
            </li>
          ))}
        </ul>
      )}

      <DialogoConfirmar abierto={Boolean(porDesconectar)} titulo="¿Desconectar este teléfono?" Icono={Smartphone} peligro
        textoConfirmar="Desconectar" textoOcupado="Desconectando…" ocupado={cerrando}
        onConfirmar={desconectar} onCancelar={() => setPorDesconectar(null)}>
        {porDesconectar && (
          <>
            <div className="telefono-fila">
              <DatosTelefono sesion={porDesconectar} />
            </div>
            <p>
              Su sesión se cierra de inmediato. Para volver a entrar tendrá que escanear el código QR del PC.
              Los demás dispositivos siguen conectados.
            </p>
          </>
        )}
      </DialogoConfirmar>
    </div>
  );
}
