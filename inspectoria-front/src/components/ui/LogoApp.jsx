import iconoOscuro from '../../assets/icon.png';
import iconoClaro from '../../assets/icon_light.png';

// Logo de la app (los mismos íconos de desktop/assets/icons). Se dibujan los dos y el CSS
// muestra uno según el modo: icon_light.png en modo claro e icon.png en modo oscuro
// (data-modo ya viene resuelto también en "Automático"). Es decorativo: va junto al nombre.
export default function LogoApp({ className = '' }) {
  return (
    <span className={`logo-app ${className}`.trim()} aria-hidden="true">
      <img src={iconoOscuro} className="logo-app-oscuro" alt="" />
      <img src={iconoClaro} className="logo-app-claro" alt="" />
    </span>
  );
}
