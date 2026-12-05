import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  getAjustes, getRedInfo, setInicioWindows, setNavegadorHeadless, setRedEnabled,
} from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAvisos } from '../avisos.jsx';
import EncabezadoPagina from '../components/EncabezadoPagina.jsx';
import Subsecciones from '../components/Subsecciones.jsx';
import { esPc } from '../portal.js';
import { MODOS, PALETAS, TAMANOS, useTema } from '../tema.jsx';
import Segmented from '../components/Segmented.jsx';
import Chips from '../components/Chips.jsx';
import CredencialesPortal from '../components/CredencialesPortal.jsx';
import ExtraccionAutomatica from '../components/ExtraccionAutomatica.jsx';
import CopiasSeguridad from '../components/CopiasSeguridad.jsx';
import QrInicioSesion from '../components/QrInicioSesion.jsx';
import Users from './Users.jsx';

// Opciones del selector de paleta, con una muestra de color antes del nombre
const OPCIONES_PALETA = PALETAS.map((p) => ({
  id: p.id,
  label: <><span className="paleta-muestra" style={{ background: p.muestra }} />{p.label}</>,
}));

// Subsecciones de Ajustes. "Red y equipo" solo existe en el PC (acceso en red e inicio con Windows).
// Las credenciales del portal van en "Sincronización" junto a la extracción automática, porque es
// ExtraccionAutomatica la que abre el panel de credenciales cuando otra pantalla lo pide.
// "Usuarios" (antes una pestaña del menú) solo la ve el administrador.
const SECCIONES = [
  { id: 'sincronizacion', label: 'Sincronización' },
  { id: 'red', label: 'Red y equipo', soloPc: true },
  { id: 'apariencia', label: 'Apariencia' },
  { id: 'respaldo', label: 'Respaldo' },
  { id: 'usuarios', label: 'Usuarios', soloAdmin: true },
];

export default function Settings() {
  const { esAdmin } = useAuth();
  const avisar = useAvisos();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    modo, paleta, texto, cambiarModo, cambiarPaleta, cambiarTexto,
  } = useTema();
  // Apariencia funciona en cualquier dispositivo; red y sincronización solo desde el PC
  const [error, setError] = useState('');

  // Subsección en la URL (?seccion=). Si otra pantalla pide abrir las credenciales del portal
  // (state abrirCredenciales / mensaje), se muestra Sincronización.
  const opcionesSeccion = SECCIONES.filter((s) => (!s.soloPc || esPc) && (!s.soloAdmin || esAdmin));
  const pedida = searchParams.get('seccion');
  const seccion = location.state?.abrirCredenciales || location.state?.mensaje ? 'sincronizacion'
    : opcionesSeccion.some((s) => s.id === pedida) ? pedida : 'sincronizacion';
  const cambiarSeccion = (id) => setSearchParams({ seccion: id }, { replace: true });
  // Sube tras sincronizar o cambiar credenciales, para refrescar la tarjeta de credenciales
  const [versionPortal, setVersionPortal] = useState(0);

  // Acceso en red (conexión desde el teléfono)
  const [red, setRed] = useState(null);
  const [redCargando, setRedCargando] = useState(false);

  // Modo headless de Playwright (solo admin)
  const [headless, setHeadless] = useState(null);
  const [headlessCargando, setHeadlessCargando] = useState(false);

  // Abrir la app al iniciar Windows (cualquier usuario, en la app de escritorio para Windows)
  const [inicioWindows, setInicioWindowsEstado] = useState(null); // { disponible, activo } | null
  const [inicioCargando, setInicioCargando] = useState(false);

  const mostrarError = (texto) => setError(texto);
  // Las confirmaciones van como aviso flotante; los errores quedan en la página
  const mostrarMensaje = (texto) => { setError(''); avisar({ tipo: 'ok', texto }); };

  useEffect(() => {
    if (!esPc) return undefined;
    let activo = true;
    getRedInfo()
      .then((info) => { if (activo) setRed(info); })
      .catch((e) => { if (activo) mostrarError(e.message || 'No se pudo consultar el acceso en red.'); });
    return () => { activo = false; };
  }, []);

  useEffect(() => {
    if (!esPc) return undefined;
    let activo = true;
    getAjustes()
      .then((ajustes) => {
        if (!activo) return;
        setHeadless(ajustes.navegadorHeadless);
        setInicioWindowsEstado(ajustes.inicioWindows || null);
      })
      .catch((e) => { if (activo) mostrarError(e.message || 'No se pudieron cargar los ajustes.'); });
    return () => { activo = false; };
  }, [esAdmin]);

  const cambiarRed = async (habilitada) => {
    setRedCargando(true);
    try {
      setRed(await setRedEnabled(habilitada));
      setError('');
    } catch (e) {
      mostrarError(e.message || 'No se pudo cambiar el acceso en red.');
    } finally {
      setRedCargando(false);
    }
  };

  const cambiarNavegadorVisible = async (visible) => {
    setHeadlessCargando(true);
    try {
      const ajustes = await setNavegadorHeadless(!visible);
      setHeadless(ajustes.navegadorHeadless);
      mostrarMensaje(visible
        ? 'El navegador se mostrará en la próxima sincronización.'
        : 'El navegador quedará oculto en la próxima sincronización.');
    } catch (e) {
      mostrarError(e.message || 'No se pudo guardar el ajuste.');
    } finally {
      setHeadlessCargando(false);
    }
  };

  const cambiarInicioWindows = async (activar) => {
    setInicioCargando(true);
    try {
      const { inicioWindows: estado } = await setInicioWindows(activar);
      setInicioWindowsEstado(estado);
      mostrarMensaje(estado.activo
        ? 'La app se abrirá sola al iniciar Windows.'
        : 'La app ya no se abrirá sola al iniciar Windows.');
    } catch (e) {
      mostrarError(e.message || 'No se pudo cambiar el inicio con Windows.');
    } finally {
      setInicioCargando(false);
    }
  };

  return (
    <div className="dash">
      <EncabezadoPagina titulo="Ajustes" subtitulo="Configuración del sistema y de este dispositivo">
        <Subsecciones opciones={opcionesSeccion} valor={seccion} onChange={cambiarSeccion} etiqueta="Secciones de Ajustes" />
      </EncabezadoPagina>
      {error && <p className="msg error" role="alert">{error}</p>}

      {seccion === 'sincronizacion' && (
        <>
          {/* ── Extracción automática (components/ExtraccionAutomatica.jsx) ── */}
          <ExtraccionAutomatica onSincronizado={() => setVersionPortal((v) => v + 1)} />

          {/* ── Credenciales del portal (components/CredencialesPortal.jsx, solo PC) ── */}
          {esPc && <CredencialesPortal version={versionPortal} />}

          {/* ── Sincronización: mostrar navegador (admin, solo PC) ── */}
          {esAdmin && esPc && (
            <section className="card">
              <div className="row">
                <div>
                  <h2>Mostrar el navegador</h2>
                  <p className="muted">Muestra la ventana del navegador mientras se leen los datos del portal. Útil para depurar.</p>
                </div>
                <label className="row" style={{ gap: 8 }}>
                  <input type="checkbox" checked={headless === false} disabled={headlessCargando || headless === null}
                    onChange={(e) => cambiarNavegadorVisible(e.target.checked)} />
                  Mostrar navegador
                </label>
              </div>
            </section>
          )}
        </>
      )}

      {/* ── Conectar desde el teléfono (solo PC) ── */}
      {seccion === 'red' && esPc && (
        <section className="card">
          <div className="row">
            <div>
              <h2>Conectar desde el teléfono</h2>
              <p className="muted">El PC y el teléfono deben estar en la misma red. La primera vez el teléfono avisará que la conexión no es privada: toca Avanzado → Continuar.</p>
            </div>
            <label className="row" style={{ gap: 8 }}>
              <input type="checkbox" checked={Boolean(red?.habilitada)} disabled={redCargando || !red}
                onChange={(e) => cambiarRed(e.target.checked)} />
              Acceso en red
            </label>
          </div>
          {red?.habilitada && red.principal ? (
            <div style={{ display: 'grid', justifyItems: 'center', gap: 4, marginTop: 16 }}>
              <QrInicioSesion urlBase={red.principal} />
              <p className="muted" style={{ margin: 0, fontSize: '.8rem' }}>
                Servidor en {red.principal.replace('https://', '')}
              </p>
            </div>
          ) : red ? (
            <p className="muted" style={{ marginTop: 16 }}>Activa el acceso en red para mostrar el código QR.</p>
          ) : (
            <p className="muted" style={{ marginTop: 16 }}>Cargando configuración de red…</p>
          )}
        </section>
      )}

      {/* ── Apariencia ── */}
      {seccion === 'apariencia' && (
        <section className="card">
          <h2>Apariencia</h2>
          <p className="muted">Se guarda solo en este dispositivo.</p>
          <p className="muted" style={{ margin: '14px 0 8px' }}>Modo</p>
          <Segmented opciones={MODOS} valor={modo} onChange={cambiarModo} />
          <p className="muted" style={{ margin: '14px 0 8px' }}>Paleta de colores</p>
          <Chips opciones={OPCIONES_PALETA} valor={paleta} onChange={cambiarPaleta} />
          <p className="muted" style={{ margin: '14px 0 8px' }}>Tamaño del texto</p>
          <Segmented opciones={TAMANOS} valor={texto} onChange={cambiarTexto} />
        </section>
      )}

      {/* ── Inicio con Windows (solo en la app instalada) ── */}
      {seccion === 'red' && esPc && inicioWindows?.disponible && (
        <section className="card">
          <div className="row">
            <div>
              <h2>Inicio con Windows</h2>
              <p className="muted">
                La app se abre sola al encender el computador.
              </p>
            </div>
            <label className="row" style={{ gap: 8 }}>
              <input type="checkbox" checked={inicioWindows.activo} disabled={inicioCargando}
                onChange={(e) => cambiarInicioWindows(e.target.checked)} />
              Abrir al iniciar Windows
            </label>
          </div>
        </section>
      )}

      {/* ── Copias de seguridad (components/CopiasSeguridad.jsx) ── */}
      {seccion === 'respaldo' && <CopiasSeguridad />}

      {/* ── Usuarios (solo administrador; pages/Users.jsx sin su encabezado) ── */}
      {seccion === 'usuarios' && esAdmin && <Users embebido />}
    </div>
  );
}
