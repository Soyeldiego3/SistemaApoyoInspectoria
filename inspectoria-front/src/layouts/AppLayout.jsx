import { useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { LogOut, Settings } from 'lucide-react';
import BarraSincronizacion from './BarraSincronizacion.jsx';
import LogoApp from '../components/ui/LogoApp.jsx';
import BottomNav from './BottomNav.jsx';
import BusquedaRapida from './BusquedaRapida.jsx';
import PiePagina from './PiePagina.jsx';
import MenuAcciones from '../components/ui/MenuAcciones.jsx';
import { useAuth } from '../contextos/auth.jsx';

const ROLES = { admin: 'Administrador', inspector: 'Inspector' };

// Marco común: barra superior (marca, menú, Ajustes y cuenta) + sub-barra de sincronización + contenido
// + pie de página.
// El menú (BottomNav) va dentro de la barra: en el PC son pestañas superiores y en el teléfono
// queda fijo abajo (por CSS).
export default function AppLayout() {
  const nav = useNavigate();
  const { salir: salirAuth, usuario, rol } = useAuth();
  // Al sincronizar desde la sub-barra se vuelve a montar la página abierta para que recargue
  // sus datos; los filtros se mantienen (cada página los guarda en la URL o en memoria).
  const [version, setVersion] = useState(0);
  const salir = () => { salirAuth(); nav('/login', { replace: true }); };
  const iniciales = (usuario || 'IN').slice(0, 2).toUpperCase();
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="marca" title="Ir al inicio">
          <LogoApp className="marca-logo" />
          <h1>Inspectoría</h1>
        </Link>
        <BottomNav />
        <div className="topbar-acciones">
          {/* Búsqueda rápida de alumnos (Ctrl+K desde cualquier pantalla) */}
          <BusquedaRapida />
          <Link to="/ajustes" className="topbar-ajustes" aria-label="Ajustes" title="Ajustes"><Settings size={18} /></Link>
          <MenuAcciones etiqueta={`Cuenta de ${usuario || 'usuario'}`}
            boton={<span className="avatar" aria-hidden="true">{iniciales}</span>}
            cabecera={<><b>{usuario}</b><span className="muted">{ROLES[rol] || rol}</span></>}
            opciones={[
              { id: 'ajustes', label: 'Ajustes', Icono: Settings, onClick: () => nav('/ajustes') },
              { id: 'salir', label: 'Cerrar sesión', Icono: LogOut, onClick: salir, peligro: true },
            ]} />
        </div>
      </header>
      <BarraSincronizacion onSincronizado={() => setVersion((v) => v + 1)} />
      <main className="content"><Outlet key={version} /></main>
      <PiePagina />
    </div>
  );
}
