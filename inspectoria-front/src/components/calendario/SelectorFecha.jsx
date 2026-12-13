import {
  Fragment, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import Calendario from './Calendario.jsx';
import {
  cuadriculaMes, dentroDeLimites, elegirEnRango, moverDia, moverMes,
} from './fechasCalendario.js';
import { useFeriados } from '../../hooks/feriados.js';
import { useEscritorio } from '../../hooks/pantalla.js';
import {
  fechaCorta, fechaLocal, leerFecha, tituloMes,
} from '../../utilidades/fechas.js';

// Selector de fecha propio: reemplaza al <input type="date"> del navegador, cuyo calendario lo dibuja
// el sistema (no sigue los colores de la app, cambia de formato según el idioma del equipo y no marca
// feriados). Igual que Desplegable.jsx con los <select>.
//  - Campo de texto DD-MM-YYYY: se puede escribir ("3-11-26", "03/11/2026", "03112026").
//  - Botón de calendario (o Alt+↓ en el campo): en el PC, recuadro bajo el campo; en el teléfono,
//    panel desde abajo. Feriados marcados (con su nombre al pasar el mouse) y los días que no se pueden
//    elegir en gris (fuera de min/max o rechazados por `deshabilitar`).
//  - Teclado en el calendario: ←/→ un día, ↑/↓ una semana, Re Pág/Av Pág un mes, Enter elige, Escape
//    cierra solo el calendario (no el panel de fondo).
// El valor siempre es 'YYYY-MM-DD' ('' = vacío), como el del <input type="date">.
//
// <SelectorFecha id valor onChange min max deshabilitar soloHabiles required disabled etiqueta className />
// <SelectorRango desde hasta onChange({ desde, hasta }) min max deshabilitar required disabled
//   etiquetas ids visibles className />: dos campos y un solo calendario (primer clic desde, segundo hasta).
// deshabilitar(iso) → texto del motivo (p. ej. 'Fin de semana') o falso.

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ALTO_PANEL = 360;
const ANCHO_PANEL = 300;
const PASOS = {
  ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
};

// Mes que se muestra al abrir: el de la fecha elegida; si no hay, el de hoy (dentro de min/max)
function mesInicial(fecha, { min, max } = {}) {
  let base = FECHA.test(fecha || '') ? fecha : fechaLocal(new Date());
  if (min && base < min) base = min;
  if (max && base > max) base = max;
  return base.slice(0, 7);
}

// Cierra al tocar fuera de `raiz` (en el PC; en el teléfono lo hace el fondo del panel)
function useAlTocarFuera(activo, raiz, alTocar) {
  const callback = useRef(alTocar);
  callback.current = alTocar;
  useEffect(() => {
    if (!activo) return undefined;
    const tocar = (e) => { if (!raiz.current?.contains(e.target)) callback.current(); };
    document.addEventListener('pointerdown', tocar);
    return () => document.removeEventListener('pointerdown', tocar);
  }, [activo, raiz]);
}

// Campo de texto DD-MM-YYYY con el botón del calendario. Lo escrito se aplica apenas es una fecha
// válida y permitida; al salir del campo se normaliza (o vuelve al valor anterior si quedó mal).
function CampoFecha({
  id, valor, onChange, limites, required, disabled, etiqueta, inputRef, abierto, onAlternar, onCerrar,
}) {
  const [texto, setTexto] = useState(fechaCorta(valor));
  useEffect(() => {
    // Lo que se está escribiendo no se pisa si ya corresponde al valor
    setTexto((t) => (leerFecha(t) === valor ? t : fechaCorta(valor)));
  }, [valor]);

  const iso = leerFecha(texto);
  const invalido = texto.trim() !== '' && !(iso && dentroDeLimites(iso, limites));
  const motivo = !invalido ? '' : !iso
    ? 'Escribe la fecha como DD-MM-AAAA.'
    : (typeof limites.deshabilitar?.(iso) === 'string' && limites.deshabilitar(iso)) || 'Esa fecha no se puede elegir.';
  // Con un texto mal escrito, el formulario no se envía (mismo aviso que un campo obligatorio vacío)
  useEffect(() => { inputRef.current?.setCustomValidity(motivo); }, [motivo, inputRef]);

  const cambiar = (t) => {
    setTexto(t);
    if (!t.trim()) {
      if (valor) onChange('');
      return;
    }
    const nuevo = leerFecha(t);
    if (nuevo && dentroDeLimites(nuevo, limites) && nuevo !== valor) onChange(nuevo);
  };
  const teclas = (e) => {
    if (e.key === 'ArrowDown' && e.altKey) {
      e.preventDefault();
      if (!abierto) onAlternar();
    } else if (e.key === 'Escape' && abierto) {
      e.preventDefault();
      e.stopPropagation();
      onCerrar();
    }
  };

  return (
    <span className="selector-fecha-campo">
      <input ref={inputRef} id={id} className="input" type="text" inputMode="numeric" autoComplete="off" placeholder="DD-MM-AAAA"
        value={texto} required={required} disabled={disabled} aria-label={etiqueta} aria-invalid={invalido || undefined}
        title={motivo || undefined} onChange={(e) => cambiar(e.target.value)} onBlur={() => setTexto(fechaCorta(valor))}
        onKeyDown={teclas} />
      <button type="button" className="selector-fecha-boton" disabled={disabled} onClick={onAlternar}
        aria-label={`Elegir en el calendario${etiqueta ? ` (${etiqueta})` : ''}`} aria-haspopup="dialog" aria-expanded={abierto}>
        <CalendarDays size={17} aria-hidden="true" />
      </button>
    </span>
  );
}

// El calendario (un mes con ‹ ›). seleccion: { desde, hasta } (en una fecha sola, ambas iguales).
// rango: el segundo clic completa el rango y, al pasar el mouse, se ve el rango que se va a elegir.
function PanelCalendario({
  seleccion, rango = false, limites, onElegir, onCerrar, etiqueta, ancla,
}) {
  const escritorio = useEscritorio();
  const [mes, setMes] = useState(() => mesInicial(seleccion.hasta || seleccion.desde, limites));
  const [hover, setHover] = useState('');
  const [posicion, setPosicion] = useState({ arriba: false, derecha: false });
  const grilla = useRef(null);
  const enfocar = useRef(null); // día a enfocar después de cambiar de mes
  const celdas = cuadriculaMes(mes);
  const feriados = useFeriados(celdas[0].iso, celdas.at(-1).iso);
  const hoy = fechaLocal(new Date());

  // PC: bajo el campo, o arriba si abajo no hay espacio; alineado a la derecha si no cabe
  useLayoutEffect(() => {
    if (!escritorio) return;
    const caja = ancla.current?.getBoundingClientRect();
    if (!caja) return;
    const abajo = window.innerHeight - caja.bottom;
    setPosicion({
      arriba: abajo < ALTO_PANEL && caja.top > abajo,
      derecha: caja.left + ANCHO_PANEL > window.innerWidth - 8,
    });
  }, [escritorio, ancla]);

  const enfocarEn = (iso) => {
    const boton = grilla.current?.querySelector(`button[data-fecha="${iso}"]`)
      || grilla.current?.querySelector('button[data-fecha]');
    boton?.focus();
  };
  // Al abrir, el foco va al día elegido (o a hoy, o al primero que se pueda elegir)
  useEffect(() => { enfocarEn(seleccion.hasta || seleccion.desde || hoy); }, []);
  useEffect(() => {
    if (!enfocar.current) return;
    enfocarEn(enfocar.current);
    enfocar.current = null;
  }, [mes]);

  const irA = (iso) => {
    if (iso.slice(0, 7) === mes) enfocarEn(iso);
    else {
      enfocar.current = iso;
      setMes(iso.slice(0, 7));
    }
  };
  const teclas = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // solo el calendario: el panel de fondo sigue abierto
      onCerrar();
      return;
    }
    const actual = e.target.closest?.('[data-fecha]')?.dataset.fecha;
    if (!actual) return;
    if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      const destino = moverMes(mes, e.key === 'PageUp' ? -1 : 1);
      enfocar.current = `${destino}-01`;
      setMes(destino);
      return;
    }
    const paso = PASOS[e.key];
    if (!paso) return;
    e.preventDefault();
    // Si el día de destino no se puede elegir, sigue en la misma dirección hasta uno que sí
    let destino = moverDia(actual, paso);
    for (let i = 0; i < 62 && !dentroDeLimites(destino, limites); i += 1) destino = moverDia(destino, Math.sign(paso));
    if (dentroDeLimites(destino, limites)) irA(destino);
  };

  // Rango que se pinta: el elegido o, mientras falta el segundo clic, hasta el día bajo el mouse
  const { desde, hasta } = seleccion;
  const fin = rango && desde && !hasta && hover ? hover : (hasta || desde);
  const [a, b] = desde && fin && fin < desde ? [fin, desde] : [desde, fin];

  const renderDia = (iso, { etiqueta: etiquetaDia, finde }) => {
    const permitido = dentroDeLimites(iso, limites);
    const razon = permitido ? '' : (typeof limites.deshabilitar?.(iso) === 'string' && limites.deshabilitar(iso)) || 'No se puede elegir';
    const feriado = feriados.get(iso);
    const elegido = Boolean(iso) && (iso === a || iso === b);
    const enRango = rango && a && b && iso > a && iso < b;
    return {
      clase: ['selector-dia', finde && 'finde', feriado && 'feriado', !permitido && 'inhabil', enRango && 'en-rango', elegido && 'elegido']
        .filter(Boolean).join(' '),
      titulo: [etiquetaDia, feriado, razon].filter(Boolean).join(' · '),
      onClick: permitido ? () => onElegir(iso) : undefined,
      contenido: feriado ? <i className="selector-dia-feriado" aria-hidden="true" /> : null,
    };
  };

  const anterior = moverMes(mes, -1);
  const siguiente = moverMes(mes, 1);
  const contenido = (
    <div className="selector-fecha-contenido" onKeyDown={teclas}>
      <div className="selector-fecha-cab">
        <button type="button" className="iconbtn" onClick={() => setMes(anterior)} aria-label="Mes anterior"
          disabled={Boolean(limites.min) && anterior < limites.min.slice(0, 7)}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <b aria-live="polite">{tituloMes(mes)}</b>
        <button type="button" className="iconbtn" onClick={() => setMes(siguiente)} aria-label="Mes siguiente"
          disabled={Boolean(limites.max) && siguiente > limites.max.slice(0, 7)}>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
      <div ref={grilla} onPointerOver={(e) => setHover(e.target.closest?.('[data-fecha]')?.dataset.fecha || '')}
        onPointerLeave={() => setHover('')}>
        <Calendario celdas={celdas} feriados={feriados} renderDia={renderDia} className="calendario-selector" />
      </div>
      <div className="selector-fecha-pie">
        <span className="muted">{rango ? (desde && !hasta ? 'Elige el último día' : 'Elige el primer día') : ''}</span>
        {dentroDeLimites(hoy, limites) && (
          <button type="button" className="linkbtn" onClick={() => onElegir(hoy)}>Hoy</button>
        )}
      </div>
    </div>
  );

  if (escritorio) {
    const clases = ['selector-fecha-panel', posicion.arriba && 'arriba', posicion.derecha && 'derecha'].filter(Boolean).join(' ');
    return <div className={clases} role="dialog" aria-label={etiqueta ? `Calendario: ${etiqueta}` : 'Calendario'}>{contenido}</div>;
  }
  // Teléfono: panel desde abajo, en <body> para no quedar dentro de otro panel (p. ej. Justificar)
  return createPortal(
    <div className="overlay selector-fecha-fondo" onClick={onCerrar}>
      <div className="sheet selector-fecha-hoja" role="dialog" aria-modal="true" aria-label={etiqueta ? `Calendario: ${etiqueta}` : 'Calendario'}
        onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        {etiqueta && <h2>{etiqueta}</h2>}
        {contenido}
        <button type="button" className="btn ghost" onClick={onCerrar}>Cerrar</button>
      </div>
    </div>,
    document.body,
  );
}

// '2026-12-12' → 6 (sábado), sin pasar por UTC
const diaDeLaSemana = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d).getDay();
};

// soloHabiles: no se pueden elegir fines de semana ni feriados (citaciones). Los feriados se cargan
// del año actual y el siguiente.
export default function SelectorFecha({
  id, valor = '', onChange, min, max, deshabilitar, soloHabiles = false, required = false, disabled = false, etiqueta, className = '',
}) {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef(null);
  const input = useRef(null);
  const escritorio = useEscritorio();
  const hoy = fechaLocal(new Date());
  const feriados = useFeriados(soloHabiles ? hoy : '', soloHabiles ? `${Number(hoy.slice(0, 4)) + 1}-12-31` : '');
  const limites = {
    min,
    max,
    deshabilitar: soloHabiles
      ? (iso) => {
        const dia = diaDeLaSemana(iso);
        if (dia === 0 || dia === 6) return 'Fin de semana';
        if (feriados.has(iso)) return `Feriado: ${feriados.get(iso)}`;
        return deshabilitar?.(iso) || false;
      }
      : deshabilitar,
  };
  // En el PC el foco vuelve al campo; en el teléfono no (abriría el teclado)
  const cerrar = (devolverFoco = true) => {
    setAbierto(false);
    if (devolverFoco && escritorio) input.current?.focus();
  };
  useAlTocarFuera(abierto && escritorio, raiz, () => cerrar(false));

  return (
    <div ref={raiz} className={['selector-fecha', className].filter(Boolean).join(' ')}>
      <CampoFecha id={id} valor={valor} onChange={onChange} limites={limites} required={required} disabled={disabled}
        etiqueta={etiqueta} inputRef={input} abierto={abierto} onAlternar={() => setAbierto((v) => !v)} onCerrar={cerrar} />
      {abierto && (
        <PanelCalendario ancla={raiz} seleccion={{ desde: valor, hasta: valor }} limites={limites} etiqueta={etiqueta}
          onElegir={(iso) => { onChange(iso); cerrar(); }} onCerrar={cerrar} />
      )}
    </div>
  );
}

// Desde/Hasta con un solo calendario. visibles: con etiquetas visibles sobre cada campo (si no, solo
// para lectores de pantalla). className: el diseño de los dos campos (p. ej. 'grid2').
// Lo elegido en el calendario se aplica recién con el segundo clic (antes no cambia nada).
export function SelectorRango({
  desde = '', hasta = '', onChange, min, max, deshabilitar, required = false, disabled = false,
  etiquetas = ['Desde', 'Hasta'], ids = [], visibles = false, className = '',
}) {
  const [abierto, setAbierto] = useState(false);
  const [parcial, setParcial] = useState({ desde, hasta });
  const raiz = useRef(null);
  const inputs = [useRef(null), useRef(null)];
  const escritorio = useEscritorio();
  const limites = { min, max, deshabilitar };
  // "Hasta" no puede quedar antes de "Desde"
  const limitesHasta = { ...limites, min: desde && (!min || desde > min) ? desde : min };

  const abrir = () => {
    setParcial({ desde, hasta });
    setAbierto((v) => !v);
  };
  const cerrar = (devolverFoco = true) => {
    setAbierto(false);
    if (devolverFoco && escritorio) inputs[0].current?.focus();
  };
  useAlTocarFuera(abierto && escritorio, raiz, () => cerrar(false));
  const elegir = (iso) => {
    const nuevo = elegirEnRango(parcial, iso);
    setParcial(nuevo);
    if (nuevo.hasta) {
      onChange(nuevo);
      cerrar();
    }
  };

  const campo = (i) => {
    const campoFecha = (
      <CampoFecha id={ids[i]} valor={i ? hasta : desde} limites={i ? limitesHasta : limites}
        onChange={(iso) => onChange(i ? { desde, hasta: iso } : { desde: iso, hasta })}
        required={required} disabled={disabled} etiqueta={etiquetas[i]} inputRef={inputs[i]}
        abierto={abierto} onAlternar={abrir} onCerrar={cerrar} />
    );
    if (!visibles) return <Fragment key={i}>{campoFecha}</Fragment>;
    return (
      <div key={i} className="field">
        <label htmlFor={ids[i]}>{etiquetas[i]}</label>
        {campoFecha}
      </div>
    );
  };

  return (
    <div ref={raiz} className={['selector-rango', className].filter(Boolean).join(' ')}>
      {campo(0)}
      {campo(1)}
      {abierto && (
        <PanelCalendario ancla={raiz} rango seleccion={parcial} limites={limites} etiqueta={etiquetas.join(' y ')}
          onElegir={elegir} onCerrar={cerrar} />
      )}
    </div>
  );
}
