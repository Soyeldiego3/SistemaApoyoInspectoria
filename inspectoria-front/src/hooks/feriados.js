// Feriados nacionales de Chile y vacaciones del año escolar (Ajustes → Año escolar) para los
// calendarios y las citaciones. Los calcula el back (inspectoria-back/src/services/feriados.js);
// aquí se piden por año completo y se guardan mientras la app esté abierta, así cada año se
// consulta una sola vez (las vacaciones se olvidan al cambiar el año escolar).
import { useEffect, useState } from 'react';
import { getDiaEscolar, getFeriados, getSemestres } from '../servicios/api.js';
import { fijarSemestres } from '../utilidades/periodos.js';

// año → { feriados: Map('YYYY-MM-DD' → nombre), vacaciones: Map('YYYY-MM-DD' → { tipo, nombre }) }
const porAnio = new Map();
const pendientes = new Map(); // año → Promise (evita pedir el mismo año dos veces a la vez)
const VACIO = new Map();
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const aMapa = (lista, valor) => new Map((lista || []).map((f) => [f.fecha, valor(f)]));

function cargarAnio(anio) {
  if (porAnio.has(anio)) return Promise.resolve(porAnio.get(anio));
  if (!pendientes.has(anio)) {
    pendientes.set(anio, getFeriados({ desde: `${anio}-01-01`, hasta: `${anio}-12-31` })
      .then(({ feriados, vacaciones }) => {
        const dias = {
          feriados: aMapa(feriados, (f) => f.nombre),
          // tipo del período (vacaciones, receso, interferiado, suspension) y su descripción (o null)
          vacaciones: aMapa(vacaciones, (v) => ({ tipo: v.tipo || 'vacaciones', nombre: v.nombre || null })),
        };
        porAnio.set(anio, dias);
        return dias;
      })
      .finally(() => pendientes.delete(anio)));
  }
  return pendientes.get(anio);
}

// Años que cubre el período (como máximo 5); vacío si las fechas no son válidas
function aniosDe(desde, hasta) {
  if (!FECHA.test(desde || '') || !FECHA.test(hasta || '') || desde > hasta) return [];
  const anios = [];
  for (let a = Number(desde.slice(0, 4)); a <= Number(hasta.slice(0, 4)) && anios.length < 5; a += 1) anios.push(a);
  return anios;
}

const juntar = (mapas) => new Map(mapas.flatMap((m) => [...m]));

// Días de `tipo` ('feriados' | 'vacaciones') de los años del período → Map('YYYY-MM-DD' → valor).
// Vacío mientras carga o si falla (en ese caso los calendarios se ven como antes).
function useDiasDelAnio(tipo, desde, hasta) {
  const anios = aniosDe(desde, hasta);
  const clave = anios.join(',');
  const [dias, setDias] = useState(() => (
    anios.length && anios.every((a) => porAnio.has(a)) ? juntar(anios.map((a) => porAnio.get(a)[tipo])) : VACIO
  ));
  useEffect(() => {
    if (!anios.length) { setDias(VACIO); return undefined; }
    let activo = true;
    Promise.all(anios.map(cargarAnio))
      .then((delAnio) => { if (activo) setDias(juntar(delAnio.map((d) => d[tipo]))); })
      .catch(() => {});
    return () => { activo = false; };
  }, [clave]);
  return dias;
}

// Feriados nacionales del período (las citaciones no se agendan en ellos)
export const useFeriados = (desde, hasta) => useDiasDelAnio('feriados', desde, hasta);

// Días de semana en un período sin clases de Ajustes → Año escolar (sin el verano) →
// Map('YYYY-MM-DD' → { tipo, nombre }). No tienen registros: el back no guarda lo que el portal
// traiga esos días. Los calendarios los marcan con su tipo ("Vacaciones", "Receso"…).
export const useVacaciones = (desde, hasta) => useDiasDelAnio('vacaciones', desde, hasta);

// Semestres del año (filtros "1.er semestre" / "2.º semestre"): se piden al back cada vez que se monta
// la pantalla (siguen los cambios de Ajustes → Año escolar) y se guardan en utilidades/periodos.js,
// que los usa rangoPeriodo. Devuelve un número que cambia al llegar, para recalcular los rangos
// (mientras tanto o si falla, periodos.js usa la regla general).
export function useSemestres(anio = new Date().getFullYear()) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let activo = true;
    getSemestres(anio)
      .then(({ semestres }) => {
        fijarSemestres(anio, semestres);
        if (activo) setVersion((v) => v + 1);
      })
      .catch(() => {});
    return () => { activo = false; };
  }, [anio]);
  return version;
}

// Días con o sin clases ('YYYY-MM-DD' → { sinClases, anteriorDeClases }), mientras la app esté abierta.
// Se olvidan al cambiar el año escolar (Ajustes → Año escolar: vacaciones y último día de clases),
// junto con las vacaciones de los calendarios.
const dias = new Map();
export const olvidarDiasEscolares = () => {
  dias.clear();
  porAnio.clear();
};

// ¿Hay clases ese día? undefined mientras carga; null si no hay fecha o falla (se sigue como antes);
// si no, { sinClases: null | { tipo: 'fin_de_semana'|'feriado'|'vacaciones'|'futuro', nombre, periodo? }, anteriorDeClases }
// (periodo: tipo del período de Ajustes → Año escolar, solo con tipo 'vacaciones')
export function useDiaEscolar(fecha) {
  const valida = FECHA.test(fecha || '');
  const [estado, setEstado] = useState(() => ({ fecha, valor: valida ? dias.get(fecha) : null }));
  useEffect(() => {
    if (!valida) { setEstado({ fecha, valor: null }); return undefined; }
    if (dias.has(fecha)) { setEstado({ fecha, valor: dias.get(fecha) }); return undefined; }
    let activo = true;
    setEstado({ fecha, valor: undefined });
    getDiaEscolar(fecha)
      .then(({ sinClases, anteriorDeClases }) => {
        const valor = { sinClases: sinClases || null, anteriorDeClases: anteriorDeClases || null };
        dias.set(fecha, valor);
        if (activo) setEstado({ fecha, valor });
      })
      .catch(() => { if (activo) setEstado({ fecha, valor: null }); });
    return () => { activo = false; };
  }, [fecha]);
  // Recién cambiada la fecha (antes de que corra el efecto) no se devuelve lo del día anterior
  if (estado.fecha !== fecha) return valida ? dias.get(fecha) : null;
  return estado.valor;
}

