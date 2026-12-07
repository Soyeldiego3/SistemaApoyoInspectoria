import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { getAuditoriaEstado } from '../api.js';
import { useAvisos } from '../avisos.jsx';
import { useDetalleSync } from '../detalleSync.js';
import { haceCuanto } from '../fechas.js';
import {
  esPc, intentarSync, registrarSync, sincronizarPortal, tareaEnCurso, ultimaSync,
} from '../portal.js';

// Sub-barra de toda la app: última sincronización con el portal y botón "Sincronizar".
// - Al abrir la app (una vez por sesión) sincroniza sola en el PC; en el teléfono muestra la que
//   esté haciendo el PC. Es la misma lógica que antes estaba en Inicio (portal.js).
// - "Sincronizar" usa sincronizarPortal: en el teléfono se la pide al PC y en el PC, si faltan
//   credenciales, lleva a Ajustes.
// Al terminar bien avisa con onSincronizado (el layout vuelve a montar la página abierta para que
// recargue sus datos), muestra un aviso flotante y el menú recalcula las alertas pendientes.
export default function BarraSincronizacion({ onSincronizado }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const avisar = useAvisos();
  const [ultima, setUltima] = useState(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [error, setError] = useState('');
  const [requiere, setRequiere] = useState(false); // faltan credenciales del portal (PC)
  const [, setReloj] = useState(0); // solo para refrescar el "hace X min"
  const detalle = useDetalleSync(sincronizando);

  const cargarEstado = () => getAuditoriaEstado()
    .then((estado) => setUltima(estado?.ultimaSincronizacionExitosa || null))
    .catch(() => {});

  const terminoBien = async () => {
    setError('');
    setRequiere(false);
    await cargarEstado();
    window.dispatchEvent(new Event('alertas-actualizadas'));
    avisar({ tipo: 'ok', texto: 'Datos sincronizados con el portal.' });
    onSincronizado?.();
  };

  // Al navegar (otra página pudo sincronizar), al volver a la ventana y tras cambios de datos
  useEffect(() => { cargarEstado(); }, [pathname]);
  useEffect(() => {
    window.addEventListener('focus', cargarEstado);
    window.addEventListener('alertas-actualizadas', cargarEstado);
    const reloj = setInterval(() => setReloj((n) => n + 1), 60000);
    return () => {
      window.removeEventListener('focus', cargarEstado);
      window.removeEventListener('alertas-actualizadas', cargarEstado);
      clearInterval(reloj);
    };
  }, []);

  // Sincronización automática al abrir (antes en Inicio). Corre una vez por sesión: si ya hubo
  // una (ultimaSync), no se repite.
  useEffect(() => {
    let vigente = true;
    const aplicar = async (promesa) => {
      setSincronizando(true);
      const resultado = await promesa; // intentarSync nunca lanza
      if (!vigente) return;
      setSincronizando(false);
      if (resultado.estado === 'ok') terminoBien();
      else if (resultado.estado === 'requiere') { setRequiere(true); setError(resultado.mensaje || ''); }
      else setError(resultado.mensaje || 'No se pudo sincronizar.');
    };
    if (esPc) {
      if (!ultimaSync()) aplicar(registrarSync(intentarSync()));
    } else if (!ultimaSync()) {
      // El teléfono no sincroniza solo: muestra la que esté haciendo el PC (p. ej. al abrir la app)
      tareaEnCurso().then((tarea) => {
        if (tarea?.tipo !== 'completa' || !vigente || ultimaSync()) return;
        aplicar(registrarSync(intentarSync(tarea)));
      });
    }
    return () => { vigente = false; };
  }, []);

  const sincronizar = async () => {
    setSincronizando(true);
    setError('');
    try {
      const respuesta = await sincronizarPortal({ navigate });
      setSincronizando(false);
      // null = faltaban credenciales y se fue a Ajustes
      if (respuesta) await terminoBien();
    } catch (e) {
      setSincronizando(false);
      if (e.name !== 'AbortError') setError(e.message || 'No se pudo sincronizar.');
    }
  };

  const hace = haceCuanto(ultima);
  const texto = sincronizando
    ? (detalle || (esPc ? 'Sincronizando con el portal…' : 'El PC está sincronizando…'))
    : requiere ? (error || 'Sin credenciales del portal')
      : error || (hace ? `Última sincronización: ${hace}` : 'Sin sincronizar todavía');
  const punto = error || requiere ? 'error' : sincronizando ? 'activo' : hace ? 'ok' : '';

  return (
    <div className={`barra-sync${error || requiere ? ' error' : ''}`}>
      <p className="barra-sync-estado" role={error ? 'alert' : 'status'}>
        <span className={`barra-sync-punto ${punto}`.trim()} aria-hidden="true" />
        <span>{texto}</span>
      </p>
      {requiere && !sincronizando ? (
        <Link to="/ajustes" state={{ abrirCredenciales: true, accionModal: 'sync' }} className="btn ghost">
          Configurar credenciales
        </Link>
      ) : (
        <button type="button" className="btn ghost" onClick={sincronizar} disabled={sincronizando}
          title={esPc ? 'Descargar los datos del portal' : 'La descarga del portal la hace el PC'}>
          <RefreshCw size={14} className={sincronizando ? 'audit-spin' : undefined} aria-hidden="true" />
          {sincronizando ? 'Sincronizando…' : 'Sincronizar'}
        </button>
      )}
    </div>
  );
}
