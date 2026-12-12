import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { getAlumnos } from '../servicios/api.js';
import { coincide, formatearRut, plural } from '../utilidades/texto.js';

// Búsqueda rápida de alumnos (Ctrl+K o ⌘K desde cualquier pantalla, o el botón de la barra superior).
// Escribe un nombre (sin importar tildes), RUT o curso; ↑/↓ eligen, Enter abre la ficha, Escape cierra.
// La lista de alumnos se pide una vez y se guarda mientras la app esté abierta; se vuelve a pedir
// después de sincronizar (evento 'alertas-actualizadas').
let alumnosGuardados = null;
const MAX_RESULTADOS = 8;
const SECCIONES = [
  ['/auditar', 'Auditoría'], ['/casos', 'Casos'], ['/alumnos', 'Alumnos'], ['/graficos', 'Gráficos'],
  ['/ajustes', 'Ajustes'],
];
const seccionDe = (ruta) => (ruta === '/' ? 'Inicio' : SECCIONES.find(([p]) => ruta.startsWith(p))?.[1] || 'Volver');

export default function BusquedaRapida() {
  const navigate = useNavigate();
  const location = useLocation();
  const [abierta, setAbierta] = useState(false);
  const [q, setQ] = useState('');
  const [alumnos, setAlumnos] = useState(alumnosGuardados);
  const [error, setError] = useState('');
  const [activo, setActivo] = useState(0);
  const campo = useRef(null);
  const boton = useRef(null);

  // Atajo global y lista desactualizada tras sincronizar
  useEffect(() => {
    const atajo = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAbierta(true);
      }
    };
    const olvidar = () => { alumnosGuardados = null; setAlumnos(null); };
    window.addEventListener('keydown', atajo);
    window.addEventListener('alertas-actualizadas', olvidar);
    return () => {
      window.removeEventListener('keydown', atajo);
      window.removeEventListener('alertas-actualizadas', olvidar);
    };
  }, []);

  // Al abrir: pide la lista si falta, enfoca el campo y bloquea el scroll del fondo (solo <html>,
  // igual que los demás paneles, para que la página no salte al inicio)
  useEffect(() => {
    if (!abierta) return undefined;
    setQ('');
    setActivo(0);
    setError('');
    if (!alumnosGuardados) {
      getAlumnos()
        .then((datos) => { alumnosGuardados = datos.alumnos || []; setAlumnos(alumnosGuardados); })
        .catch((e) => setError(e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message));
    }
    const html = document.documentElement;
    const posicion = window.scrollY;
    const prev = html.style.overflow;
    html.style.overflow = 'hidden';
    requestAnimationFrame(() => campo.current?.focus());
    return () => {
      html.style.overflow = prev;
      window.scrollTo(0, posicion);
    };
  }, [abierta]);

  const cerrar = () => { setAbierta(false); boton.current?.focus(); };

  const resultados = q.trim() && alumnos
    ? alumnos.filter((a) => coincide(q, a.rut, a.nombres, a.apellidos, a.curso)).slice(0, MAX_RESULTADOS)
    : [];

  const abrir = (alumno) => {
    setAbierta(false);
    // Desde otra ficha se conserva el "volver a" original; desde cualquier otra página, vuelve a ella
    const desdeFicha = location.pathname.startsWith('/alumnos/');
    navigate(`/alumnos/${encodeURIComponent(alumno.rut)}`, {
      state: desdeFicha
        ? { returnTo: location.state?.returnTo, returnLabel: location.state?.returnLabel }
        : { returnTo: `${location.pathname}${location.search}`, returnLabel: seccionDe(location.pathname) },
    });
  };

  const teclas = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActivo((i) => Math.min(resultados.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && resultados[activo]) { e.preventDefault(); abrir(resultados[activo]); }
    else if (e.key === 'Escape') { e.preventDefault(); cerrar(); }
  };

  return (
    <>
      <button ref={boton} type="button" className="busqueda-boton" onClick={() => setAbierta(true)}
        aria-label="Buscar alumno (Ctrl+K)" title="Buscar alumno (Ctrl+K)">
        <Search size={16} aria-hidden="true" />
        <span className="busqueda-boton-texto">Buscar alumno…</span>
        <kbd aria-hidden="true">Ctrl K</kbd>
      </button>
      {abierta && createPortal(
        <div className="overlay centrado busqueda-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
          <div className="sheet modal busqueda" role="dialog" aria-modal="true" aria-label="Buscar alumno">
            <div className="searchbox">
              <Search size={18} aria-hidden="true" />
              <input ref={campo} className="input" type="search" value={q} placeholder="Nombre, RUT o curso"
                onChange={(e) => { setQ(e.target.value); setActivo(0); }} onKeyDown={teclas}
                role="combobox" aria-expanded={resultados.length > 0} aria-controls="busqueda-resultados"
                aria-activedescendant={resultados.length ? `busqueda-op-${activo}` : undefined}
                aria-label="Buscar alumno por nombre, RUT o curso" />
            </div>
            {error && <p className="msg error" role="alert">{error}</p>}
            {!error && !alumnos && <p className="muted">Cargando alumnos…</p>}
            {!error && alumnos && !q.trim() && (
              <p className="muted">Escribe un nombre, RUT o curso. ↑↓ para elegir, Enter para abrir, Esc para cerrar.</p>
            )}
            {alumnos && q.trim() && !resultados.length && <p className="muted">Ningún alumno coincide con "{q.trim()}".</p>}
            {resultados.length > 0 && (
              <ul id="busqueda-resultados" className="busqueda-resultados" role="listbox" aria-label="Alumnos encontrados">
                {resultados.map((a, i) => (
                  <li key={a.rut} id={`busqueda-op-${i}`} role="option" aria-selected={i === activo}
                    className={i === activo ? 'act' : undefined}
                    onMouseMove={() => { if (i !== activo) setActivo(i); }} onClick={() => abrir(a)}>
                    <div>
                      <b>{a.nombres} {a.apellidos}</b>
                      <span className="muted">{a.curso} · {formatearRut(a.rut)}</span>
                    </div>
                    <div className="tags">
                      {a.pendientesTotal > 0 && <span className="tag bad">{plural(a.pendientesTotal, 'falta')} s/j</span>}
                      {a.atrasosTotal > 0 && <span className="tag warn">{plural(a.atrasosTotal, 'atraso')} s/j</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
