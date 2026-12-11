// Encabezado común de página: título, subtítulo opcional y acciones a la derecha
// (botones, MenuAcciones). children va debajo a todo el ancho (ej. <Subsecciones>).
export default function EncabezadoPagina({ titulo, subtitulo, acciones, children }) {
  return (
    <header className="pagina-cab">
      <div className="pagina-cab-textos">
        <h2>{titulo}</h2>
        {subtitulo && <p className="muted">{subtitulo}</p>}
      </div>
      {acciones && <div className="pagina-cab-acciones">{acciones}</div>}
      {children && <div className="pagina-cab-pie">{children}</div>}
    </header>
  );
}
