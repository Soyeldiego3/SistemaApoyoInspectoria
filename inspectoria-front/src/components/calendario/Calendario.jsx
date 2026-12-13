import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { fechaLocal } from '../../utilidades/fechas.js';
import { etiquetaPeriodo, tipoPeriodo } from '../../logica/calendarioEscolar.js';
import { DIAS, aplicarArrastre, rangoArrastre } from './fechasCalendario.js';

// Mantener presionado (táctil) antes de empezar a arrastrar; si el dedo se mueve antes, es scroll
const ESPERA_TACTIL = 350;
const TOLERANCIA_TACTIL = 10; // px

// Calendario base: grilla de lunes a domingo con cabecera, día actual y los días sin datos
// (fin de semana, feriado, vacaciones, sin registro, de otro mes). Cada calendario decide solo cómo se ven
// sus días con datos (renderDia). Si recibe seleccionables + onAlternar, los días se pueden
// elegir con un clic; con onSeleccionar además se puede arrastrar (en táctil: mantener
// presionado y deslizar) y usar Shift+clic para elegir un rango.
//
// celdas: [{ iso, fuera } | null]  (cuadriculaMes o celdasRango de fechasCalendario.js)
// feriados: Map(iso → nombre) · vacaciones: Map(iso → { tipo, nombre }) (períodos sin clases de
//   Ajustes → Año escolar: vacaciones, receso, interferiado, suspensión; no tienen registros)
// renderDia(iso, { etiqueta, finde }) → { clase?, titulo, contenido?, onClick? } | null (null = día sin datos)
// seleccionables: Map(iso → { claves, estado }) · seleccion: [clave]
// onAlternar(claves): alterna un día · onSeleccionar(nueva): reemplaza la selección (arrastre, Shift+clic)
// Marca de un día sin registros que es feriado (tiene prioridad) o está en un período sin clases
function marcaSinClases(iso, feriados, vacaciones) {
  if (feriados?.has(iso)) return { marca: 'Feriado', clase: 'feriado', titulo: `feriado (${feriados.get(iso)})` };
  const periodo = vacaciones?.get(iso);
  if (!periodo) return null;
  const tipo = tipoPeriodo(periodo.tipo);
  const nombre = etiquetaPeriodo(tipo);
  const descripcion = periodo.nombre && periodo.nombre !== nombre ? ` (${periodo.nombre})` : '';
  return {
    marca: etiquetaPeriodo(tipo, { corto: true }), clase: `vacaciones periodo-${tipo}`, titulo: `${nombre}${descripcion}`,
  };
}

export default function Calendario({
  celdas, feriados, vacaciones, renderDia, seleccionables, seleccion = [], onAlternar, onSeleccionar, className = '',
}) {
  const grilla = useRef(null);
  const gesto = useRef(null); // { id, tipo, inicio, x, y, timer, activo, actual, modo, base }
  const suprimirClic = useRef(false);
  const ultimo = useRef(null);
  const [arrastre, setArrastre] = useState(null); // { inicio, actual, modo, base }

  const elegible = !!(seleccionables && onAlternar);
  const arrastrable = elegible && !!onSeleccionar;
  const hoy = fechaLocal(new Date());

  const estaElegido = (sel, iso) => {
    const info = seleccionables?.get(iso);
    return !!info && info.claves.length > 0 && info.claves.every((c) => sel.includes(c));
  };

  // Mientras se arrastra en táctil, el dedo no debe mover la página
  useEffect(() => {
    const nodo = grilla.current;
    if (!nodo || !arrastrable) return undefined;
    const alMover = (e) => { if (gesto.current?.activo) e.preventDefault(); };
    nodo.addEventListener('touchmove', alMover, { passive: false });
    return () => nodo.removeEventListener('touchmove', alMover);
  }, [arrastrable]);
  useEffect(() => () => clearTimeout(gesto.current?.timer), []);

  const fechaEn = (x, y) => {
    const celda = document.elementFromPoint(x, y)?.closest?.('[data-fecha]');
    return celda && grilla.current?.contains(celda) ? celda.dataset.fecha : null;
  };

  // El gesto vive en la ref (lo leen los eventos); el estado solo sirve para dibujar la vista previa
  const mostrar = (g) => setArrastre({ inicio: g.inicio, actual: g.actual, modo: g.modo, base: g.base });
  const activar = (g, actual) => {
    Object.assign(g, {
      activo: true, actual, base: seleccion, modo: estaElegido(seleccion, g.inicio) ? 'quitar' : 'agregar',
    });
    mostrar(g);
  };

  const alBajar = (e) => {
    if (!arrastrable || e.button !== 0) return;
    const iso = e.target.closest?.('[data-fecha]')?.dataset.fecha;
    if (!iso || !seleccionables.has(iso)) return;
    const g = { id: e.pointerId, tipo: e.pointerType, inicio: iso, x: e.clientX, y: e.clientY, activo: false, timer: null };
    if (e.pointerType === 'touch') {
      g.timer = setTimeout(() => {
        if (gesto.current !== g) return;
        navigator.vibrate?.(10);
        activar(g, iso);
      }, ESPERA_TACTIL);
    }
    gesto.current = g;
  };

  const alMover = (e) => {
    const g = gesto.current;
    if (!g || g.id !== e.pointerId) return;
    if (!g.activo && g.tipo === 'touch') {
      // Se movió antes de tiempo: es scroll, no selección
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > TOLERANCIA_TACTIL) {
        clearTimeout(g.timer);
        gesto.current = null;
      }
      return;
    }
    const iso = fechaEn(e.clientX, e.clientY);
    if (!iso) return;
    if (!g.activo) {
      if (iso === g.inicio) return; // con el mouse, el arrastre empieza al pasar a otro día
      activar(g, iso);
      grilla.current?.setPointerCapture?.(e.pointerId);
      return;
    }
    if (g.actual !== iso) {
      g.actual = iso;
      mostrar(g);
    }
  };

  const terminar = (confirmar) => {
    const g = gesto.current;
    gesto.current = null;
    if (!g) return;
    clearTimeout(g.timer);
    if (!g.activo) return;
    setArrastre(null);
    if (confirmar) {
      onSeleccionar(aplicarArrastre(g.base, rangoArrastre(g.inicio, g.actual, seleccionables), g.modo));
      ultimo.current = g.actual;
    }
    // El clic que llega justo después de soltar no debe alternar el último día
    suprimirClic.current = true;
    setTimeout(() => { suprimirClic.current = false; }, 0);
  };

  const alClic = (e, iso) => {
    if (suprimirClic.current) return;
    if (e.shiftKey && arrastrable && ultimo.current && ultimo.current !== iso) {
      const modo = estaElegido(seleccion, iso) ? 'quitar' : 'agregar';
      onSeleccionar(aplicarArrastre(seleccion, rangoArrastre(iso, ultimo.current, seleccionables), modo));
    } else {
      onAlternar(seleccionables.get(iso).claves);
    }
    ultimo.current = iso;
  };

  // Selección que se ve: durante el arrastre, la vista previa
  const enRango = arrastre ? new Set(rangoArrastre(arrastre.inicio, arrastre.actual, seleccionables)) : null;
  const vista = arrastre ? aplicarArrastre(arrastre.base, [...enRango], arrastre.modo) : seleccion;

  const celda = (c, i) => {
    if (!c) return <div key={`vacio-${i}`} className="calendario-dia vacio" aria-hidden="true" />;
    const { iso, fuera } = c;
    const numeroDia = Number(iso.slice(8, 10));
    const numero = <span className="calendario-num">{numeroDia}</span>;
    if (fuera) {
      return <div key={iso} className="calendario-dia fuera" aria-hidden="true">{numero}</div>;
    }
    const finde = i % 7 >= 5;
    const esHoy = iso === hoy;
    const claseHoy = esHoy ? ' hoy' : '';
    const etiqueta = `${DIAS[i % 7]} ${iso.slice(8, 10)}-${iso.slice(5, 7)}${esHoy ? ' (hoy)' : ''}`;
    const dia = renderDia(iso, { etiqueta, finde });

    if (!dia) {
      // Feriado o período sin clases: igual que un fin de semana, con la marca (el nombre o la
      // descripción va en el title). Cada tipo de período con su color: .vacaciones.periodo-<tipo>
      const sinClases = marcaSinClases(iso, feriados, vacaciones);
      if (sinClases) {
        return (
          <div key={iso} data-fecha={iso} className={`calendario-dia finde ${sinClases.clase}${claseHoy}`}
            title={`${etiqueta}: ${sinClases.titulo}`}>
            {numero}
            <small className="calendario-feriado">{sinClases.marca}</small>
          </div>
        );
      }
      if (finde) {
        return <div key={iso} data-fecha={iso} className={`calendario-dia finde${claseHoy}`} title={`${etiqueta}: fin de semana`}>{numero}</div>;
      }
      return (
        <div key={iso} data-fecha={iso} className={`calendario-dia sin-registro${iso > hoy ? ' futuro' : ''}${claseHoy}`}
          title={`${etiqueta}: ${iso > hoy ? 'todavía no ocurre' : 'sin registro'}`}>
          {numero}<b>—</b>
        </div>
      );
    }

    const seleccionable = elegible && seleccionables.has(iso);
    const elegido = seleccionable && estaElegido(vista, iso);
    const quitando = arrastre?.modo === 'quitar' && enRango.size > 0
      && seleccionables.get(iso)?.claves.some((k) => enRango.has(k));
    const clase = `calendario-dia${dia.clase ? ` ${dia.clase}` : ''}${elegido ? ' sel' : ''}${quitando ? ' quitando' : ''}${claseHoy}`;
    const contenido = (
      <>
        {numero}
        {dia.contenido}
        {elegido && <i className="calendario-check" aria-hidden="true"><Check size={12} strokeWidth={3} /></i>}
      </>
    );
    if (seleccionable) {
      return (
        <button key={iso} type="button" data-fecha={iso} className={clase} aria-pressed={elegido}
          title={`${dia.titulo} · clic para ${elegido ? 'quitar de' : 'agregar a'} la selección`}
          onClick={(e) => alClic(e, iso)}>
          {contenido}
        </button>
      );
    }
    if (dia.onClick) {
      return <button key={iso} type="button" data-fecha={iso} className={clase} title={dia.titulo} onClick={dia.onClick}>{contenido}</button>;
    }
    return <div key={iso} data-fecha={iso} className={clase} title={dia.titulo}>{contenido}</div>;
  };

  return (
    <div ref={grilla}
      className={`calendario${arrastrable ? ' arrastrable' : ''}${arrastre ? ' arrastrando' : ''}${className ? ` ${className}` : ''}`}
      onPointerDown={arrastrable ? alBajar : undefined}
      onPointerMove={arrastrable ? alMover : undefined}
      onPointerUp={arrastrable ? () => terminar(true) : undefined}
      onPointerCancel={arrastrable ? () => terminar(false) : undefined}
      onContextMenu={arrastrable ? (e) => { if (gesto.current) e.preventDefault(); } : undefined}>
      {DIAS.map((d) => <span key={d} className="calendario-cab">{d}</span>)}
      {celdas.map(celda)}
    </div>
  );
}
