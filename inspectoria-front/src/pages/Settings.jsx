import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  getAjustes, setInicioWindows, setNavegadorHeadless,
} from '../servicios/api.js';
import { useAuth } from '../contextos/auth.jsx';
import { useAvisos } from '../contextos/avisos.jsx';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import Subsecciones from '../components/ui/Subsecciones.jsx';
import { esPc } from '../servicios/portal.js';
import { MODOS, PALETAS, TAMANOS, useTema } from '../contextos/tema.jsx';
import Segmented from '../components/ui/Segmented.jsx';
import Chips from '../components/ui/Chips.jsx';
import CredencialesPortal from '../components/ajustes/CredencialesPortal.jsx';
import ExtraccionAutomatica from '../components/ajustes/ExtraccionAutomatica.jsx';
import CopiasSeguridad from '../components/ajustes/CopiasSeguridad.jsx';
import AccesoTelefono from '../components/ajustes/AccesoTelefono.jsx';
import DatosDemostracion from '../components/ajustes/DatosDemostracion.jsx';
import CertificadoPrueba from '../components/ajustes/CertificadoPrueba.jsx';
import CalendarioEscolar from '../components/ajustes/CalendarioEscolar.jsx';
import Users from './Users.jsx';

// Opciones del selector de paleta, con una muestra de color antes del nombre
const OPCIONES_PALETA = PALETAS.map((p) => ({
  id: p.id,
  label: <><span className="paleta-muestra" style={{ background: p.muestra }} />{p.label}</>,
}));

// Subsecciones de Ajustes, de la más usada a la menos. Al entrar sin ?seccion= se abre la primera
// visible: "Red y equipo" en el PC; en el teléfono (donde no existe) "Sincronización".
// "Red y equipo" solo existe en el PC (acceso desde el teléfono e inicio con Windows).
// Las credenciales del portal van en "Sincronización" junto a la extracción automática, porque es
// ExtraccionAutomatica la que abre el panel de credenciales cuando otra pantalla lo pide.
// "Usuarios" (antes una pestaña del menú) solo la ve el administrador. "Demostración" (completar meses
// anteriores para presentar la app) es del administrador en el PC: /api/ajustes exige loopback.
// "Año escolar" (fin de clases y vacaciones) también es del PC; lo cambia cualquier usuario (admin o inspector).
const SECCIONES = [
  { id: 'red', label: 'Red y equipo', soloPc: true },
  { id: 'sincronizacion', label: 'Sincronización' },
  { id: 'apariencia', label: 'Apariencia' },
  { id: 'anio', label: 'Año escolar', soloPc: true },
  { id: 'respaldo', label: 'Respaldo' },
  { id: 'usuarios', label: 'Usuarios', soloAdmin: true },
  { id: 'demo', label: 'Demostración', soloAdmin: true, soloPc: true },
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

  // Subsección en la URL (?seccion=); sin ella, la primera visible. Si otra pantalla pide abrir las
  // credenciales del portal (state abrirCredenciales / mensaje), se muestra Sincronización;
  // ExtraccionAutomatica consume ese state y deja ?seccion=sincronizacion en la URL.
  const opcionesSeccion = SECCIONES.filter((s) => (!s.soloPc || esPc) && (!s.soloAdmin || esAdmin));
  const pedida = searchParams.get('seccion');
  const seccion = location.state?.abrirCredenciales || location.state?.mensaje ? 'sincronizacion'
    : opcionesSeccion.some((s) => s.id === pedida) ? pedida : opcionesSeccion[0].id;
  const cambiarSeccion = (id) => setSearchParams({ seccion: id }, { replace: true });
  // Sube tras sincronizar o cambiar credenciales, para refrescar la tarjeta de credenciales
  const [versionPortal, setVersionPortal] = useState(0);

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
    getAjustes()
      .then((ajustes) => {
        if (!activo) return;
        setHeadless(ajustes.navegadorHeadless);
        setInicioWindowsEstado(ajustes.inicioWindows || null);
      })
      .catch((e) => { if (activo) mostrarError(e.message || 'No se pudieron cargar los ajustes.'); });
    return () => { activo = false; };
  }, [esAdmin]);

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
          {/* ── Extracción automática (components/ajustes/ExtraccionAutomatica.jsx) ── */}
          <ExtraccionAutomatica onSincronizado={() => setVersionPortal((v) => v + 1)} />

          {/* ── Credenciales del portal (components/ajustes/CredencialesPortal.jsx, solo PC) ── */}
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

      {/* ── Año escolar: último día de clases y vacaciones (components/ajustes/CalendarioEscolar.jsx, solo PC) ── */}
      {seccion === 'anio' && esPc && <CalendarioEscolar />}

      {/* ── Conectar desde el teléfono: Cloudflare o red local (components/ajustes/AccesoTelefono.jsx, solo PC) ── */}
      {seccion === 'red' && esPc && <AccesoTelefono />}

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

      {/* ── Copias de seguridad (components/ajustes/CopiasSeguridad.jsx) ── */}
      {seccion === 'respaldo' && <CopiasSeguridad />}

      {/* ── Usuarios (solo administrador; pages/Users.jsx sin su encabezado) ── */}
      {seccion === 'usuarios' && esAdmin && <Users embebido />}

      {/* ── Datos de demostración (admin, solo PC; components/ajustes/DatosDemostracion.jsx) ── */}
      {seccion === 'demo' && esAdmin && esPc && <><DatosDemostracion /><CertificadoPrueba /></>}
    </div>
  );
}
