import { useCallback, useEffect, useState } from 'react';
import { getRedInfo, setRedConfig } from '../../servicios/api.js';
import Segmented from '../ui/Segmented.jsx';
import Desplegable from '../ui/Desplegable.jsx';
import GridLoader from '../ui/GridLoader.jsx';
import QrInicioSesion from './QrInicioSesion.jsx';

// "Conectar desde el teléfono" (Ajustes → Red y equipo, solo PC). Lo controla el back en
// services/acceso_telefono.js: parte apagado al abrir la app y se apaga solo con el temporizador,
// la hora de cierre o al cerrar la app.
//   - Cloudflare (por defecto): túnel con URL https://xxxx.trycloudflare.com; sirve aunque el
//     teléfono esté en otra red (datos móviles, Wi-Fi del colegio).
//   - Red local (plan B): HTTPS autofirmado en la red del PC; misma red que el teléfono.
const MODOS_ACCESO = [
  { id: 'tunel', label: 'Cloudflare (internet)' },
  { id: 'lan', label: 'Red local (Wi-Fi)' },
];

const HORAS_CIERRE = Array.from({ length: 21 }, (_, i) => {
  const minutos = 12 * 60 + i * 30; // 12:00 a 22:00, cada 30 min
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
});

const MOTIVOS_APAGADO = {
  temporizador: 'Se apagó solo al cumplirse el tiempo.',
  hora_cierre: 'Se apagó solo a la hora de cierre.',
};

const horaCorta = (ms) => new Date(ms).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });

function tiempoRestante(ms) {
  const minutos = Math.max(0, Math.ceil((ms - Date.now()) / 60000));
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  return minutos % 60 ? `${horas} h ${minutos % 60} min` : `${horas} h`;
}

export default function AccesoTelefono() {
  const [info, setInfo] = useState(null);
  const [cambiando, setCambiando] = useState(null); // null | 'activo' | 'modo' | 'config'
  const [abriendoTunel, setAbriendoTunel] = useState(false); // la petición espera la URL (~5-30 s)
  const [modoPedido, setModoPedido] = useState(null); // el selector se mueve al tiro, sin esperar al back
  const [error, setError] = useState('');
  const [, setReloj] = useState(0); // refresca el "en X min"

  const cargar = useCallback(() => getRedInfo()
    .then((datos) => { setInfo(datos); return datos; })
    .catch((e) => { setError(e.message || 'No se pudo consultar el acceso desde el teléfono.'); }), []);

  useEffect(() => { cargar(); }, [cargar]);

  // Mientras está encendido se consulta seguido: el túnel tarda unos segundos en conectar y el
  // back puede apagarlo solo (temporizador u hora de cierre)
  const iniciando = info?.activo && info.modo === 'tunel' && info.tunel.estado === 'iniciando';
  useEffect(() => {
    if (!info?.activo) return undefined;
    const intervalo = setInterval(() => {
      if (document.visibilityState === 'visible') cargar();
      setReloj((n) => n + 1);
    }, iniciando ? 3000 : 30000);
    return () => clearInterval(intervalo);
  }, [info?.activo, iniciando, cargar]);

  const cambiar = async (tipo, cambios) => {
    setCambiando(tipo);
    // Encender (o pasar a) Cloudflare tarda unos segundos: el back responde cuando hay URL
    const modoFinal = cambios.modo || info?.modo;
    setAbriendoTunel(modoFinal === 'tunel' && (cambios.activo === true || (info?.activo && cambios.modo === 'tunel')));
    if (cambios.modo) setModoPedido(cambios.modo);
    setError('');
    try {
      setInfo(await setRedConfig(cambios));
    } catch (e) {
      setError(e.message || 'No se pudo cambiar el acceso desde el teléfono.');
    } finally {
      setCambiando(null);
      setAbriendoTunel(false);
      setModoPedido(null);
    }
  };

  if (!info) {
    return (
      <section className="card">
        <h2>Conectar desde el teléfono</h2>
        {error ? <p className="msg error" role="alert">{error}</p> : <p className="muted">Cargando…</p>}
      </section>
    );
  }

  const enTunel = info.modo === 'tunel';
  const urlBase = !info.activo ? null : enTunel
    ? (info.tunel.estado === 'activo' ? info.tunel.url : null)
    : info.lan.principal;
  const conectando = abriendoTunel || iniciando;
  const opcionesHora = HORAS_CIERRE.includes(info.horaCierre) ? HORAS_CIERRE : [...HORAS_CIERRE, info.horaCierre].sort();

  return (
    <section className="card">
      <div className="row">
        <div>
          <h2>Conectar desde el teléfono</h2>
          <p className="muted">
            {enTunel
              ? 'Funciona aunque el teléfono esté en otra red (datos móviles o el Wi-Fi del colegio). La conexión va cifrada y pasa por los servidores de Cloudflare. La dirección cambia cada vez que se activa.'
              : 'El PC y el teléfono deben estar en la misma red. La primera vez el teléfono avisará que la conexión no es privada: toca Avanzado → Continuar.'}
          </p>
        </div>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={info.activo} disabled={Boolean(cambiando)}
            onChange={(e) => cambiar('activo', { activo: e.target.checked })} />
          Acceso desde el teléfono
        </label>
      </div>

      {error && <p className="msg error" role="alert" style={{ marginTop: 14 }}>{error}</p>}

      {/* QR arriba: es lo que se usa; las opciones van debajo */}
      {conectando ? (
        <div style={{ display: 'grid', justifyItems: 'center', gap: 8, marginTop: 20 }}>
          <GridLoader pequeno />
          <p className="muted" style={{ margin: 0 }}>Conectando con Cloudflare…</p>
        </div>
      ) : urlBase ? (
        <div style={{ display: 'grid', justifyItems: 'center', gap: 6, marginTop: 20 }}>
          <QrInicioSesion urlBase={urlBase} />
          <p className="muted" style={{ margin: 0, fontSize: '.8rem', overflowWrap: 'anywhere', textAlign: 'center' }}>
            Servidor en {urlBase.replace('https://', '')}
          </p>
        </div>
      ) : !info.activo ? (
        <p className="muted" style={{ marginTop: 16 }}>
          {MOTIVOS_APAGADO[info.motivoApagado] ? `${MOTIVOS_APAGADO[info.motivoApagado]} ` : ''}
          Activa el acceso para mostrar el código QR.
        </p>
      ) : !enTunel && !info.lan.principal ? (
        <p className="muted" style={{ marginTop: 16 }}>No se encontró una red local en este PC. Prueba con Cloudflare.</p>
      ) : null}

      {info.activo && (
        <p className="muted" style={{ marginTop: 12, textAlign: 'center' }} aria-live="polite">
          Se apagará a las <strong>{horaCorta(info.apagaA)}</strong> (en {tiempoRestante(info.apagaA)}).
        </p>
      )}

      {info.activo && enTunel && info.tunel.estado === 'error' && (
        <div style={{ marginTop: 10 }}>
          <p className="msg error" role="alert">{info.tunel.error || 'No se pudo conectar con Cloudflare.'}</p>
          <div className="row" style={{ justifyContent: 'flex-start', gap: 12 }}>
            <button className="btn ghost" type="button" disabled={Boolean(cambiando)}
              onClick={() => cambiar('activo', { activo: true })}>Reintentar</button>
            <button className="btn ghost" type="button" disabled={Boolean(cambiando)}
              onClick={() => cambiar('modo', { modo: 'lan' })}>Usar Red local</button>
          </div>
        </div>
      )}

      {info.activo && !enTunel && info.errorLan && (
        <p className="msg error" role="alert" style={{ marginTop: 10 }}>{info.errorLan}</p>
      )}

      <div style={{ display: 'grid', gap: 10, marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
        <Segmented opciones={MODOS_ACCESO} valor={modoPedido || info.modo}
          onChange={(modo) => { if (!cambiando && modo !== info.modo) cambiar('modo', { modo }); }} />
        <div className="row">
          <label htmlFor="acceso-duracion">Apagar después de</label>
          <Desplegable id="acceso-duracion" etiqueta="Apagar después de" disabled={Boolean(cambiando)}
            valor={info.duracionHoras}
            onChange={(horas) => cambiar('config', { duracionHoras: Number(horas) })}
            opciones={info.duraciones.map((h) => ({ valor: h, label: h === 1 ? '1 hora' : `${h} horas` }))} />
        </div>
        <div className="row">
          <label htmlFor="acceso-cierre">Hora de cierre</label>
          <Desplegable id="acceso-cierre" etiqueta="Hora de cierre" disabled={Boolean(cambiando)}
            valor={info.horaCierre}
            onChange={(hora) => cambiar('config', { horaCierre: hora })}
            opciones={opcionesHora.map((h) => ({ valor: h, label: h }))} />
        </div>
      </div>
    </section>
  );
}
