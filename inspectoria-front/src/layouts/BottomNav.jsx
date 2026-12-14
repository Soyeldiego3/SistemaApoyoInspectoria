import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { LayoutGrid, ClipboardCheck, FolderOpen, Users, BarChart3, Settings } from 'lucide-react';
import { getConteoAlertas } from '../servicios/api.js';
import {
  filtrosAviso, memoriaAuditar, prepararAvisoAlertas, rutaAviso, textoAviso,
} from '../logica/filtrosAuditar.js';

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
  // Alumnos con alertas de patrones pendientes (número sobre "Auditoría"): los mismos que muestra
  // Auditoría → Alertas → Pendientes con el período y el curso elegidos en Auditoría (sin búsqueda ni
  // tipo); antes de entrar a Auditoría, "Últimos 30 días" (logica/filtrosAuditar.js → filtrosAviso).
  // Se refresca al navegar, al volver a la ventana, al cambiar el período o el curso en Auditoría y
  // tras cualquier cambio de datos (gestionar una alerta, sincronizar, justificar, importar).
  const [alertasNuevas, setAlertasNuevas] = useState(0);
  const [aviso, setAviso] = useState(() => filtrosAviso());
  const pedido = useRef(0);
  useEffect(() => {
    let activo = true;
    const cargar = () => {
      const filtros = filtrosAviso();
      pedido.current += 1;
      const actual = pedido.current; // si llegan dos respuestas, vale la del último pedido
      getConteoAlertas({
        desde: filtros.desde,
        hasta: filtros.hasta,
        ...(filtros.curso ? { curso: filtros.curso } : {}),
        ...(filtros.semestre ? { semestre: filtros.semestre } : {}),
      })
        .then((datos) => {
          if (!activo || actual !== pedido.current) return;
          setAlertasNuevas(datos?.nuevas || 0);
          setAviso(filtros);
        })
        .catch(() => {});
    };
    cargar();
    window.addEventListener('alertas-actualizadas', cargar);
    window.addEventListener('filtros-auditoria', cargar);
    window.addEventListener('focus', cargar);
    return () => {
      activo = false;
      window.removeEventListener('alertas-actualizadas', cargar);
      window.removeEventListener('filtros-auditoria', cargar);
      window.removeEventListener('focus', cargar);
    };
  }, [pathname]);
  // "Auditoría" vuelve a donde se estaba (pestaña y filtros recordados). Solo la primera vez
  // en la sesión, si hay alertas pendientes, abre directo las alertas.
  const primeraVez = (to) => to === '/auditar' && alertasNuevas > 0 && !memoriaAuditar.filtros;
  const destino = (to) => (primeraVez(to) ? rutaAviso(aviso) : to);
  // El número rojo siempre lleva a las alertas pendientes que cuenta (mismo período y curso)
  const abrirAlertas = (e) => {
    e.preventDefault();
    e.stopPropagation();
    prepararAvisoAlertas();
    navigate(rutaAviso(aviso));
  };
  const alumnosTexto = `${alertasNuevas} ${alertasNuevas === 1 ? 'alumno' : 'alumnos'} con alertas pendientes`;
  return (
    <nav className="nav" aria-label="Navegación principal">
      {tabs.map(({ to, label, Icon, end, abajo }) => (
        <NavLink key={to} to={destino(to)} end={end}
          onClick={primeraVez(to) ? prepararAvisoAlertas : undefined}
          className={({ isActive }) => [activa(to, isActive) ? 'active' : '', abajo ? 'nav-bottom' : ''].join(' ').trim()}>
          {/* En el teléfono: ícono + texto (menú inferior). En el PC: solo texto (pestañas superiores) */}
          <span className="nav-icono"><Icon size={22} /></span>
          <span>{label}</span>
          {/* El número va al final: sobre el ícono en el teléfono, junto al texto en el PC */}
          {to === '/auditar' && alertasNuevas > 0 && (
            <span className="nav-badge" onClick={abrirAlertas}
              aria-label={`${alumnosTexto} (${textoAviso(aviso)})`}
              title={`${alumnosTexto} (${textoAviso(aviso)}). Clic para verlas`}>
              {alertasNuevas > 99 ? '99+' : alertasNuevas}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
