// Ajustes → Demostración: genera el certificado médico de prueba de un alumno (PDF marcado "sin
// validez", services/certificado_prueba.js) y lo descarga al tiro, para tenerlo listo para adjuntar.
import { useEffect, useState } from 'react';
import { FileDown, Search } from 'lucide-react';
import { getAlumnos, getCertificadoPrueba } from '../../servicios/api.js';
import { descargar } from '../../servicios/descargas.js';
import { useAvisos } from '../../contextos/avisos.jsx';
import { coincide, formatearRut } from '../../utilidades/texto.js';

const MAXIMO = 6;

export default function CertificadoPrueba() {
  const avisar = useAvisos();
  const [alumnos, setAlumnos] = useState([]);
  const [q, setQ] = useState('');
  const [generando, setGenerando] = useState(null); // rut
  const [error, setError] = useState('');

  useEffect(() => {
    let activo = true;
    getAlumnos()
      .then((r) => { if (activo) setAlumnos(r.alumnos || []); })
      .catch(() => { if (activo) setError('No se pudieron cargar los alumnos.'); });
    return () => { activo = false; };
  }, []);

  const encontrados = q.trim() ? alumnos.filter((a) => coincide(q, a.rut, a.nombres, a.apellidos)) : [];

  const generar = async (alumno) => {
    setGenerando(alumno.rut);
    setError('');
    try {
      const { blob, nombre } = await getCertificadoPrueba(alumno.rut);
      descargar(blob, nombre);
      avisar({ tipo: 'ok', texto: `Descargado: ${nombre}` });
    } catch (e) {
      setError(e.message || 'No se pudo generar el certificado.');
    } finally {
      setGenerando(null);
    }
  };

  return (
    <section className="card">
      <h2>Certificado médico de prueba</h2>
      <p className="muted">
        Busca un alumno y descarga un certificado con sus últimas inasistencias, listo para adjuntar. Sale marcado
        como documento de prueba sin validez.
      </p>
      <div className="searchbox" style={{ marginTop: 12 }}>
        <Search size={18} />
        <input className="input" type="search" placeholder="Nombre o RUT" value={q}
          onChange={(e) => setQ(e.target.value)} aria-label="Buscar alumno para el certificado" />
      </div>
      {error && <p className="msg error" role="alert">{error}</p>}
      {q.trim() && !encontrados.length && !error && <p className="muted" role="status">Ningún alumno coincide.</p>}
      {encontrados.length > 0 && (
        <div className="list" style={{ marginTop: 10 }}>
          {encontrados.slice(0, MAXIMO).map((a) => (
            <div key={a.rut} className="item">
              <div><b>{a.nombres} {a.apellidos}</b><span className="muted">{a.curso} · {formatearRut(a.rut)}</span></div>
              <button type="button" className="linkbtn" disabled={generando !== null} onClick={() => generar(a)}
                aria-label={`Descargar certificado de ${a.nombres} ${a.apellidos}`}>
                <FileDown size={15} aria-hidden="true" /> {generando === a.rut ? 'Generando…' : 'PDF'}
              </button>
            </div>
          ))}
          {encontrados.length > MAXIMO && (
            <p className="muted">Hay {encontrados.length} coincidencias: escribe más para acotar.</p>
          )}
        </div>
      )}
    </section>
  );
}
