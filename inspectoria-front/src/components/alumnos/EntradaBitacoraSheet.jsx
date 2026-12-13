import { useEffect, useState } from 'react';
import Desplegable from '../ui/Desplegable.jsx';
import SelectorFecha from '../calendario/SelectorFecha.jsx';
import { crearEntradaBitacora, editarEntradaBitacora } from '../../servicios/api.js';
import { fechaLocal } from '../../utilidades/fechas.js';

// Tipos de entrada de la bitácora (los mismos de services/bitacora.js del back)
export const TIPOS_BITACORA = [
  { valor: 'observacion', label: 'Observación' },
  { valor: 'entrevista_alumno', label: 'Entrevista con el alumno' },
  { valor: 'entrevista_apoderado', label: 'Entrevista con el apoderado' },
  { valor: 'contacto_apoderado', label: 'Contacto con el apoderado' },
  { valor: 'otro', label: 'Otro' },
];
const MAX_TEXTO = 2000;

// Panel para escribir (o corregir) una entrada de la bitácora del alumno: fecha del hecho
// (por defecto hoy, no futura), tipo y lo que se observó o conversó.
// entrada: null para una nueva; para editar, el hito de la línea ({ idEntrada, fecha, tipo, texto }).
// alumno: texto con el nombre (para el resumen). onGuardado(entrada) al guardar.
export default function EntradaBitacoraSheet({ abierto, onCerrar, rut, alumno, entrada = null, onGuardado }) {
  const editando = Boolean(entrada);
  const [fecha, setFecha] = useState(() => fechaLocal(new Date()));
  const [tipo, setTipo] = useState('observacion');
  const [texto, setTexto] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  // Al abrir: los datos de la entrada que se edita, o los valores de una nueva
  useEffect(() => {
    if (!abierto) return;
    setFecha(entrada?.fecha || fechaLocal(new Date()));
    setTipo(entrada?.tipo || 'observacion');
    setTexto(entrada?.texto || '');
    setError('');
  }, [abierto]);

  // Bloquea el scroll del fondo (solo <html>) mientras está abierto
  useEffect(() => {
    if (!abierto) return undefined;
    const html = document.documentElement;
    const posicion = window.scrollY;
    const prev = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prev;
      window.scrollTo(0, posicion);
    };
  }, [abierto]);

  // Escape cierra (salvo mientras guarda)
  useEffect(() => {
    if (!abierto) return undefined;
    const teclas = (e) => { if (e.key === 'Escape' && !guardando) onCerrar(); };
    document.addEventListener('keydown', teclas);
    return () => document.removeEventListener('keydown', teclas);
  });

  if (!abierto) return null;

  const hoy = fechaLocal(new Date());
  const guardar = async (e) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return setError('Elige la fecha.');
    if (fecha > hoy) return setError('La fecha no puede ser futura.');
    if (!texto.trim()) return setError('Escribe qué se observó o conversó.');
    setGuardando(true);
    setError('');
    try {
      const datos = { fecha, tipo, texto };
      const respuesta = editando
        ? await editarEntradaBitacora(entrada.idEntrada, datos)
        : await crearEntradaBitacora(rut, datos);
      onGuardado?.(respuesta.entrada);
    } catch (err) {
      setError(err instanceof TypeError ? 'No hay conexión con el servidor local.' : err.message || 'No se pudo guardar la entrada.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="overlay" onClick={() => { if (!guardando) onCerrar(); }}>
      <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="bitacora-titulo"
        onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
        <div className="grab" />
        <h2 id="bitacora-titulo">{editando ? 'Editar entrada' : 'Nueva entrada'}</h2>
        {alumno && <p className="muted">Bitácora de {alumno}</p>}

        <div className="grid2">
          <div className="field">
            <label htmlFor="bitacora-fecha">Fecha</label>
            <SelectorFecha id="bitacora-fecha" valor={fecha} max={hoy} etiqueta="Fecha" onChange={setFecha} />
          </div>
          <div className="field">
            <label htmlFor="bitacora-tipo">Tipo</label>
            <Desplegable id="bitacora-tipo" valor={tipo} onChange={setTipo} etiqueta="Tipo" opciones={TIPOS_BITACORA} multilinea />
          </div>
        </div>
        <div className="field">
          <label htmlFor="bitacora-texto">Qué se observó o conversó</label>
          <textarea id="bitacora-texto" className="input" rows={6} maxLength={MAX_TEXTO} value={texto} autoFocus
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Ej.: la apoderada indica que el alumno estuvo con control médico; se acuerda enviar el certificado." />
          <span className="muted bitacora-contador">{texto.length} / {MAX_TEXTO}</span>
        </div>
        {editando && <p className="muted">La entrada quedará marcada como editada.</p>}

        {error && <p className="msg error" role="alert">{error}</p>}
        <button type="submit" className="btn" disabled={guardando || !texto.trim()}>
          {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Guardar entrada'}
        </button>
        <button type="button" className="btn ghost" onClick={onCerrar} disabled={guardando}>Cancelar</button>
      </form>
    </div>
  );
}
