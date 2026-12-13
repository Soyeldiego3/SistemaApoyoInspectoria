import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

// Avisos flotantes (confirmaciones animadas abajo a la derecha; en el teléfono, sobre el menú).
// Uso: const avisar = useAvisos();
//      avisar({ tipo: 'ok' | 'info' | 'error', texto, accion?: { label, onClick }, duracion? })
// Se van solos (4 s, u 8 s si traen una acción) o con ✕. Se muestran como máximo 3 a la vez.
const AvisosContext = createContext(null);
const ICONOS = { ok: CheckCircle2, info: Info, error: AlertTriangle };
const SALIDA_MS = 200; // dura lo mismo que la animación de salida (index.css)

export function AvisosProvider({ children }) {
  const [avisos, setAvisos] = useState([]);
  const siguienteId = useRef(0);
  const temporizadores = useRef(new Map());

  const quitar = useCallback((id) => {
    clearTimeout(temporizadores.current.get(id));
    temporizadores.current.delete(id);
    setAvisos((lista) => lista.map((a) => (a.id === id ? { ...a, saliendo: true } : a)));
    setTimeout(() => setAvisos((lista) => lista.filter((a) => a.id !== id)), SALIDA_MS);
  }, []);

  const avisar = useCallback(({ tipo = 'ok', texto, accion = null, duracion }) => {
    siguienteId.current += 1;
    const id = siguienteId.current;
    setAvisos((lista) => [...lista.slice(-2), { id, tipo, texto, accion }]);
    temporizadores.current.set(id, setTimeout(() => quitar(id), duracion ?? (accion ? 8000 : 4000)));
    return id;
  }, [quitar]);

  return (
    <AvisosContext.Provider value={avisar}>
      {children}
      <div className="avisos">
        {avisos.map((a) => {
          const Icono = ICONOS[a.tipo] || Info;
          return (
            <div key={a.id} className={`aviso-flotante ${a.tipo}${a.saliendo ? ' saliendo' : ''}`}
              role={a.tipo === 'error' ? 'alert' : 'status'}>
              <Icono size={18} className="aviso-icono" aria-hidden="true" />
              <p>{a.texto}</p>
              {a.accion && (
                <button type="button" className="linkbtn aviso-accion"
                  onClick={() => { a.accion.onClick(); quitar(a.id); }}>
                  {a.accion.label}
                </button>
              )}
              <button type="button" className="aviso-cerrar" aria-label="Cerrar aviso" onClick={() => quitar(a.id)}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </AvisosContext.Provider>
  );
}

export function useAvisos() {
  const avisar = useContext(AvisosContext);
  if (!avisar) throw new Error('useAvisos debe usarse dentro de AvisosProvider.');
  return avisar;
}
