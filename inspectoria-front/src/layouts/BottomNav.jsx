import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { LayoutGrid, ClipboardCheck, FolderOpen, Users, BarChart3, Settings } from 'lucide-react';
import { getConteoAlertas } from '../servicios/api.js';
import {
  PERIODO_AVISO, RUTA_AVISO, memoriaAuditar, prepararAvisoAlertas,
} from '../logica/filtrosAuditar.js';
import { rangoPeriodo } from '../utilidades/periodos.js';

const tabs = [
  { to: '/', label: 'Inicio', Icon: LayoutGrid, end: true },
  { to: '/auditar', label: 'Auditoría', Icon: ClipboardCheck },
  { to: '/casos', label: 'Casos', Icon: FolderOpen },
  { to: '/alumnos', label: 'Alumnos', Icon: Users },
  { to: '/graficos', label: 'Gráficos', Icon: BarChart3 },
  // Al fondo del menú lateral. Incluye la sincronización con el portal (antes en "Datos")
  // y, para el administrador, Usuarios
  { to: '/ajustes', label: 'Ajustes', Icon: Settings, abajo: true },
];

export default function BottomNav() {
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  // La ficha de un alumno abierta desde Auditoría sigue resaltando "Auditar"
  const desdeAuditoria = pathname.startsWith('/alumnos/') && Boolean(state?.returnTo?.startsWith('/auditar'));
  // Igual con Gráficos: la ficha abierta desde el Top 5 sigue resaltando "Gráficos"
  const desdeGraficos = pathname.startsWith('/alumnos/') && Boolean(state?.returnTo?.startsWith('/graficos'));
  // Y con Casos: la ficha abierta desde un caso sigue resaltando "Casos"
  const desdeCasos = pathname.startsWith('/alumnos/') && Boolean(state?.returnTo?.startsWith('/casos'));
  const activa = (to, isActive) => {
    if (to === '/auditar') return isActive || desdeAuditoria;
    if (to === '/graficos') return isActive || desdeGraficos;
    if (to === '/casos') return isActive || desdeCasos;
    if (to === '/alumnos') return isActive && !desdeAuditoria && !desdeGraficos && !desdeCasos;
    return isActive;
  };
  // Alertas de patrones pendientes (número sobre "Auditoría"): las mismas que muestra
  // Auditoría → Alertas → Pendientes con "Últimos 30 días" y sin filtros.
  // Se refresca al navegar, al volver a la ventana y tras cualquier cambio de datos
  // (gestionar una alerta, sincronizar, justificar, importar).
  const [alertasNuevas, setAlertasNuevas] = useState(0);
  useEffect(() => {
    let activo = true;
    const cargar = () => getConteoAlertas(rangoPeriodo(PERIODO_AVISO))
      .then((datos) => { if (activo) setAlertasNuevas(datos?.nuevas || 0); })
      .catch(() => {});
    cargar();
    window.addEventListener('alertas-actualizadas', cargar);
    window.addEventListener('focus', cargar);
    return () => {
      activo = false;
      window.removeEventListener('alertas-actualizadas', cargar);
      window.removeEventListener('focus', cargar);
    };
  }, [pathname]);
  // "Auditoría" vuelve a donde se estaba (pestaña y filtros recordados). Solo la primera vez
  // en la sesión, si hay alertas pendientes, abre directo las alertas.
  const destino = (to) => (to === '/auditar' && alertasNuevas > 0 && !memoriaAuditar.filtros ? RUTA_AVISO : to);
  // El número rojo siempre lleva a las alertas pendientes que cuenta
  const abrirAlertas = (e) => {
    e.preventDefault();
    e.stopPropagation();
    prepararAvisoAlertas();
    navigate(RUTA_AVISO);
  };
  return (
    <nav className="nav" aria-label="Navegación principal">
      {tabs.map(({ to, label, Icon, end, abajo }) => (
        <NavLink key={to} to={destino(to)} end={end}
          onClick={destino(to) === RUTA_AVISO ? prepararAvisoAlertas : undefined}
          className={({ isActive }) => [activa(to, isActive) ? 'active' : '', abajo ? 'nav-bottom' : ''].join(' ').trim()}>
          {/* En el teléfono: ícono + texto (menú inferior). En el PC: solo texto (pestañas superiores) */}
          <span className="nav-icono"><Icon size={22} /></span>
          <span>{label}</span>
          {/* El número va al final: sobre el ícono en el teléfono, junto al texto en el PC */}
          {to === '/auditar' && alertasNuevas > 0 && (
            <span className="nav-badge" onClick={abrirAlertas}
              aria-label={`${alertasNuevas} alertas pendientes`}
              title={`${alertasNuevas} alertas pendientes (últimos 30 días). Clic para verlas`}>
              {alertasNuevas > 99 ? '99+' : alertasNuevas}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
