import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { getAuditoriaEstado, getCredencialesPortal } from '../servicios/api.js';
import { useAvisos } from '../contextos/avisos.jsx';
import { useDetalleSync } from '../hooks/detalleSync.js';
import { haceCuanto } from '../utilidades/fechas.js';
import {
  esPc, intentarSync, registrarSync, rellenoEnCurso, semestreEnCurso, sincronizarPortal, tareaEnCurso, ultimaSync,
} from '../servicios/portal.js';

// Sub-barra de toda la app: última sincronización con el portal y botón "Sincronizar".
// - Al abrir la app (una vez por sesión) sincroniza sola en el PC; en el teléfono muestra la que
//   esté haciendo el PC. Es la misma lógica que antes estaba en Inicio (portal.js).
// - "Sincronizar" usa sincronizarPortal: en el teléfono se la pide al PC y en el PC, si faltan
//   credenciales, lleva a Ajustes.
// Al terminar bien avisa con onSincronizado (el layout vuelve a montar la página abierta para que
// recargue sus datos), muestra un aviso flotante y el menú recalcula las alertas pendientes.
// - Después de la primera sincronización completa buena (en el PC, desde cualquier botón), portal.js
//   completa en segundo plano el resto del año escolar, primero el semestre actual (completarAnio →
//   evento 'relleno-anio').
//   La barra muestra el avance y, al terminar, vuelve a montar la página sola; si hay un formulario
//   abierto o se está escribiendo, espera a que se cierre para no perder lo escrito.
// ¿Hay algo a medio hacer en la pantalla? (hoja/diálogo abierto, o un campo con texto enfocado)
function hayEdicionEnCurso() {
  if (document.querySelector('.overlay')) return true;
  const activo = document.activeElement;
  return Boolean(activo?.matches?.('textarea, select, input:not([type=checkbox]):not([type=radio]):not([type=button])')
    && activo.value);
}

export default function BarraSincronizacion({ onSincronizado }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const avisar = useAvisos();
  const [ultima, setUltima] = useState(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [error, setError] = useState('');
  const [requiere, setRequiere] = useState(false); // faltan credenciales del portal (PC)
  const [completando, setCompletando] = useState(false); // fase 2: resto del año escolar
  const [, setReloj] = useState(0); // solo para refrescar el "hace X min"
  const montado = useRef(true);
  const siguiendo = useRef(null); // promesa de completarAnio que ya se está mostrando
  const esperaRefresco = useRef(null);
  const onSincronizadoRef = useRef(onSincronizado);
  onSincronizadoRef.current = onSincronizado;
  const detalle = useDetalleSync(sincronizando || completando);

  useEffect(() => () => {
    montado.current = false;
    clearInterval(esperaRefresco.current);
  }, []);

  // Vuelve a montar la página abierta para que muestre los datos nuevos. Si hay un formulario
  // abierto (hoja o diálogo) o un campo con texto en edición, espera a que se cierre.
  const refrescarVista = () => {
    clearInterval(esperaRefresco.current);
    const intentar = () => {
      if (!montado.current) return true;
      if (hayEdicionEnCurso()) return false;
      onSincronizadoRef.current?.();
      return true;
    };
    if (intentar()) return true;
    esperaRefresco.current = setInterval(() => {
      if (intentar()) clearInterval(esperaRefresco.current);
    }, 1000);
    return false;
  };

  // Fase 2: espera la promesa de completarAnio (nunca lanza) y avisa cómo terminó. Si se completa en
  // dos tramos, al terminar el del semestre actual ya refresca la vista (el resto sigue en segundo plano)
  const seguirRelleno = async (promesa) => {
    if (!promesa || siguiendo.current === promesa) return;
    siguiendo.current = promesa;
    setCompletando(true);
    semestreEnCurso()?.then((listo) => {
      if (!listo || !montado.current || siguiendo.current !== promesa) return;
      window.dispatchEvent(new Event('alertas-actualizadas'));
      const alTiro = refrescarVista();
      avisar({
        tipo: 'ok',
        texto: alTiro
          ? 'Semestre actual completo; el resto del año sigue descargándose en segundo plano.'
          : 'Semestre actual completo. La vista se actualizará al cerrar el formulario abierto.',
        duracion: 6000,
      });
    });
    const resultado = await promesa;
    if (!montado.current) return;
    setCompletando(false);
    if (resultado.estado === 'ok') {
      await cargarEstado();
      window.dispatchEvent(new Event('alertas-actualizadas'));
      const alTiro = refrescarVista();
      avisar({
        tipo: 'ok',
        texto: alTiro
          ? 'Año escolar completo: ya están todos los meses desde marzo.'
          : 'Año escolar completo. La vista se actualizará al cerrar el formulario abierto.',
        duracion: 6000,
      });
    } else {
      avisar({
        tipo: 'error',
        texto: `No se pudo completar el año escolar (${resultado.mensaje}). Puedes descargarlo desde Ajustes.`,
        duracion: 10000,
      });
    }
  };

  // Estado actual en refs: cargarEstado corre desde listeners registrados una sola vez
  const requiereRef = useRef(requiere);
  requiereRef.current = requiere;
  const ultimaRef = useRef(ultima);
  ultimaRef.current = ultima;

  // Si faltaban credenciales y alguien las configuró (Ajustes, la hoja de credenciales) o
  // sincronizó con éxito por otro lado (p. ej. "Sincronizar todos"), el aviso se quita.
  const revisarCredenciales = () => getCredencialesPortal()
    .then((c) => {
      if (!montado.current || !requiereRef.current) return;
      if ((c.guardadas || c.enMemoria) && !c.invalidas) { setRequiere(false); setError(''); }
    })
    .catch(() => {});

  const cargarEstado = () => {
    if (esPc && requiereRef.current) revisarCredenciales();
    return getAuditoriaEstado()
      .then((estado) => {
        const nueva = estado?.ultimaSincronizacionExitosa || null;
        // Una sincronización más reciente (hecha desde otra pantalla) deja atrás el error anterior
        if (nueva && ultimaRef.current && nueva > ultimaRef.current) { setRequiere(false); setError(''); }
        setUltima(nueva);
      })
      .catch(() => {});
  };

  const terminoBien = async () => {
    setError('');
    setRequiere(false);
    await cargarEstado();
    window.dispatchEvent(new Event('alertas-actualizadas'));
    avisar({ tipo: 'ok', texto: 'Datos sincronizados con el portal.' });
    onSincronizado?.();
  };

  // portal.js avisa cuando empieza a completar el año (tras cualquier sincronización completa)
  const seguirRellenoRef = useRef(seguirRelleno);
  seguirRellenoRef.current = seguirRelleno;
  useEffect(() => {
    const alIniciar = () => seguirRellenoRef.current(rellenoEnCurso());
    window.addEventListener('relleno-anio', alIniciar);
    return () => window.removeEventListener('relleno-anio', alIniciar);
  }, []);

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
      // Si la barra se volvió a montar mientras se completaba el año, se reengancha
      else seguirRelleno(rellenoEnCurso());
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
    : completando ? `Completando el año escolar${detalle ? ` · ${detalle}` : '…'}`
    : requiere ? (error || 'Sin credenciales del portal')
      : error || (hace ? `Última sincronización: ${hace}` : 'Sin sincronizar todavía');
  const punto = error || requiere ? 'error' : sincronizando || completando ? 'activo' : hace ? 'ok' : '';
  const ocupado = sincronizando || completando;

  return (
    <div className={`barra-sync${error || requiere ? ' error' : ''}`}>
      <p className="barra-sync-estado" role={error ? 'alert' : 'status'}>
        <span className={`barra-sync-punto ${punto}`.trim()} aria-hidden="true" />
        <span>{texto}</span>
      </p>
      {requiere && !sincronizando ? (
        <Link to="/ajustes?seccion=sincronizacion" state={{ abrirCredenciales: true, accionModal: 'sync' }} className="btn ghost">
          Configurar credenciales
        </Link>
      ) : (
        <button type="button" className="btn ghost" onClick={sincronizar} disabled={ocupado}
          title={completando ? 'Se están descargando los meses anteriores del año escolar'
            : esPc ? 'Sincronización completa: asistencia del mes anterior y el actual, atrasos y asistencia por clase de hoy, de todos los cursos' : 'La descarga del portal la hace el PC'}>
          <RefreshCw size={14} className={ocupado ? 'audit-spin' : undefined} aria-hidden="true" />
          {sincronizando ? 'Sincronizando…' : completando ? 'Completando año…' : 'Sincronizar'}
        </button>
      )}
    </div>
  );
}
