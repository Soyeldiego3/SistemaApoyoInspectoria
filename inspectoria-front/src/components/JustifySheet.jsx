import { useEffect, useRef, useState } from 'react';
import Desplegable from './Desplegable.jsx';

// Se guarda como registro (mismo formato que el portal), pero deja las fechas SIN justificar:
// para cada día manda el justificativo más reciente.
export const SIN_JUSTIFICAR = 'NO SE HA JUSTIFICADO';

// Tipos de justificativo disponibles. Para agregar o quitar opciones basta con editar esta lista.
const TIPOS_JUSTIFICATIVO = [
  SIN_JUSTIFICAR,
  'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA',
  'EL APODERADO JUSTIFICA PERSONALMENTE',
  'EL APODERADO JUSTIFICA CON CORREO ELECTRÓNICO',
  'EL ALUMNO(A) INGRESA TARDE AL ESTABLECIMIENTO',
  'SUSPENDIDO COMO ACCIÓN DISCIPLINARIA',
];

// Texto corto para mostrar el motivo en las filas de la ficha
const MOTIVOS_CORTOS = {
  'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA': 'Licencia médica',
  'EL APODERADO JUSTIFICA PERSONALMENTE': 'Apoderado en persona',
  'EL APODERADO JUSTIFICA CON CORREO ELECTRÓNICO': 'Correo electrónico',
  'EL ALUMNO(A) INGRESA TARDE AL ESTABLECIMIENTO': 'Ingresa tarde',
  'SUSPENDIDO COMO ACCIÓN DISCIPLINARIA': 'Suspensión',
};
export const motivoCorto = (tipo) => {
  if (!tipo) return '';
  if (MOTIVOS_CORTOS[tipo]) return MOTIVOS_CORTOS[tipo];
  const t = tipo.toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

// Opciones del desplegable "Tipo" (components/Desplegable.jsx); los textos largos hacen salto de línea
const OPCIONES_TIPO = TIPOS_JUSTIFICATIVO.map((tipo) => ({ valor: tipo, label: tipo }));

const TIPO_ATRASO = 'EL ALUMNO(A) INGRESA TARDE AL ESTABLECIMIENTO';
const TIPO_INASISTENCIA = 'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA';
const TITULOS = { inasistencia: 'Justificar inasistencias', atraso: 'Justificar atrasos' };

// Panel inferior: se abre sobre la misma pantalla, así no hay que cambiar de ventana.
// aplicaA: 'inasistencia' | 'atraso' → el justificativo solo cubre ese tipo de registro.
// quitar: la selección ya estaba justificada → se propone "NO SE HA JUSTIFICADO".
export default function JustifySheet({ abierto, onCerrar, resumen, desde = '', hasta = '', aplicaA, quitar = false, onGuardar }) {
  const tipoInicial = quitar ? SIN_JUSTIFICAR : aplicaA === 'atraso' ? TIPO_ATRASO : TIPO_INASISTENCIA;
  const [tipo, setTipo] = useState(tipoInicial);
  const [fechas, setFechas] = useState({ desde, hasta });
  const inicioRegistro = useRef(null);
  useEffect(() => {
    if (abierto) {
      setFechas({ desde, hasta });
      inicioRegistro.current = performance.now();
    } else {
      inicioRegistro.current = null;
    }
  }, [abierto, desde, hasta]);
  useEffect(() => {
    if (abierto) setTipo(tipoInicial);
  }, [abierto, tipoInicial]);
  // Mientras el panel está abierto se bloquea el scroll de la página de fondo.
  // Solo se bloquea <html>: si también se bloquea <body> (que mide 100% de alto), la página salta al inicio.
  useEffect(() => {
    if (!abierto) return;
    const html = document.documentElement;
    const posicion = window.scrollY;
    const prev = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prev;
      window.scrollTo(0, posicion);
    };
  }, [abierto]);
  if (!abierto) return null;
  const mal = fechas.desde && fechas.hasta && fechas.hasta < fechas.desde;
  const ok = fechas.desde && fechas.hasta && !mal;

  return (
    <div className="overlay" onClick={onCerrar}>
      <form className="sheet" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) {
            const duracionMs = inicioRegistro.current == null
              ? null
              : Math.round(performance.now() - inicioRegistro.current);
            onGuardar?.({ tipo, ...fechas, duracionMs, aplicaA });
          }
        }}>
        <div className="grab" />
        <h2>{quitar ? 'Cambiar justificación' : TITULOS[aplicaA] || 'Agregar justificativo'}</h2>
        {resumen && <p className="muted">{resumen}</p>}
        <div className="field"><label htmlFor="tipo">Tipo</label>
          <Desplegable id="tipo" valor={tipo} opciones={OPCIONES_TIPO} onChange={setTipo} multilinea /></div>
        <div className="grid2">
          <div className="field"><label htmlFor="d">Desde</label>
            <input id="d" type="date" className="input" value={fechas.desde} onChange={(e) => setFechas({ ...fechas, desde: e.target.value })} /></div>
          <div className="field"><label htmlFor="h">Hasta</label>
            <input id="h" type="date" className="input" value={fechas.hasta} onChange={(e) => setFechas({ ...fechas, hasta: e.target.value })} /></div>
        </div>
        {mal && <p className="muted" style={{ color: 'var(--bad)' }}>La fecha final debe ser igual o posterior a la inicial.</p>}
        {tipo === SIN_JUSTIFICAR && <p className="muted">Las fechas de este rango quedarán sin justificar.</p>}
        <button className="btn" disabled={!ok}>
          {tipo === SIN_JUSTIFICAR ? 'Marcar como no justificado' : 'Guardar justificativo'}
        </button>
        <button type="button" className="btn ghost" onClick={onCerrar}>Cancelar</button>
      </form>
    </div>
  );
}
