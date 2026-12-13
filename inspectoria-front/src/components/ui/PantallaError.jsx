import React, { useState } from 'react';
import { reiniciarApp, reportarErrorInterfaz } from '../../servicios/api.js';
import { esPc } from '../../servicios/portal.js';
import { resumenError } from '../../utilidades/errores.js';

// Pantalla "Ocurrió un error inesperado": un componente lanzó un error al dibujarse.
// El servidor interno sigue funcionando; solo falló la interfaz.
//
// - "Recargar" vuelve a cargar la ventana. No repite la sincronización al abrir: servicios/portal.js
//   recuerda en sessionStorage lo que ya se sincronizó en esta sesión.
// - "Reiniciar la app" (solo PC) cierra y vuelve a abrir Electron. Pasa por el cierre normal
//   (respaldo y, si "limpiar al cerrar" está activo, borra lo sincronizado y vuelve a descargarlo al
//   abrir); por eso es la opción secundaria. Fuera de Electron solo recarga.
// - El error queda en sistema.log del PC (POST /api/error-interfaz) y se puede copiar.

const recargar = () => window.location.reload();

// Tarjeta sin lógica de React Error Boundary: la usa ErrorBoundary y GuiaEstilo (incrustada)
export function TarjetaError({ resumen, incrustada = false }) {
  const [copiado, setCopiado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [reiniciando, setReiniciando] = useState(false);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(resumen.texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch { /* sin portapapeles: el texto sigue a la vista en "Ver detalles" */ }
  };

  const reiniciar = async () => {
    setReiniciando(true);
    if (!(await reiniciarApp())) recargar();
  };

  // Incrustada (GuiaEstilo) va dentro del <main> de la página
  const Contenedor = incrustada ? 'div' : 'main';
  return (
    <Contenedor className={`pantalla-error${incrustada ? ' incrustada' : ''}`}>
      <section className="card" role="alert">
        <h2>Ocurrió un error inesperado</h2>
        <p className="muted">La sesión sigue activa y tus datos están guardados. Recarga para seguir trabajando.</p>
        <div className="pantalla-error-mensaje">
          {resumen.mensaje}
          {resumen.componente && <small>En {resumen.componente} · {resumen.ruta}</small>}
        </div>
        <details>
          <summary>Ver detalles</summary>
          <pre>{resumen.texto}</pre>
        </details>
        {confirmando ? (
          <>
            <p className="muted">
              La app se cerrará y volverá a abrir. Al cerrar se hace el respaldo de siempre y, si está activo
              "limpiar al cerrar", los datos se vuelven a descargar del portal al abrir.
            </p>
            <div className="pantalla-error-acciones">
              <button type="button" className="btn ghost" onClick={() => setConfirmando(false)} disabled={reiniciando}>Cancelar</button>
              <button type="button" className="btn" onClick={reiniciar} disabled={reiniciando}>
                {reiniciando ? 'Reiniciando…' : 'Sí, reiniciar'}
              </button>
            </div>
          </>
        ) : (
          <div className="pantalla-error-acciones">
            <button type="button" className="btn ghost" onClick={copiar}>{copiado ? 'Copiado' : 'Copiar detalles'}</button>
            {esPc && (
              <button type="button" className="btn ghost" onClick={() => setConfirmando(true)}>Reiniciar la app</button>
            )}
            <button type="button" className="btn" onClick={recargar}>Recargar</button>
          </div>
        )}
      </section>
    </Contenedor>
  );
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { resumen: null };
  }

  static getDerivedStateFromError(error) {
    return { resumen: resumenError(error, '', window.location.hash.slice(1)) };
  }

  componentDidCatch(error, info) {
    const resumen = resumenError(error, info?.componentStack, window.location.hash.slice(1));
    this.setState({ resumen });
    console.error('Error de render en la aplicación:', resumen.texto);
    const { mensaje, componente, ruta, componentes, stack } = resumen;
    reportarErrorInterfaz({ mensaje, componente, ruta, componentes, stack });
  }

  render() {
    if (!this.state.resumen) return this.props.children;
    return <TarjetaError resumen={this.state.resumen} />;
  }
}
