// Feriados nacionales de Chile (calculados en services/feriados.js), para los calendarios y las
// citaciones: GET /api/feriados?desde=YYYY-MM-DD&hasta=YYYY-MM-DD → { feriados: [{ fecha, nombre }],
// vacaciones: [{ fecha, nombre }] } (días de semana en vacaciones de Ajustes → Año escolar, sin el verano).
// También si un día tiene clases (GET /dia, más abajo).
const express = require('express');
const {
  feriadosEntre, vacacionesEntre, motivoSinClases, diaDeClasesAnterior,
} = require('../services/feriados');
const { semestresDelAnio, anioValido } = require('../services/calendario_escolar');

const router = express.Router();
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

router.get('/', (req, res) => {
  const { desde, hasta } = req.query;
  if (!FECHA.test(String(desde)) || !FECHA.test(String(hasta)) || desde > hasta) {
    return res.status(400).json({ error: 'El período no es válido.' });
  }
  // Como máximo 5 años por consulta
  if (Number(hasta.slice(0, 4)) - Number(desde.slice(0, 4)) > 4) {
    return res.status(400).json({ error: 'El período es demasiado largo.' });
  }
  res.json({ feriados: feriadosEntre(desde, hasta), vacaciones: vacacionesEntre(desde, hasta) });
});

// Semestres del año escolar (Ajustes → Año escolar): GET /api/feriados/semestres?anio=YYYY →
// { anio, semestres: [{ numero, desde, hasta }] }. Los filtros por semestre, también en el teléfono.
router.get('/semestres', (req, res) => {
  const anio = Number(req.query.anio);
  if (!/^\d{4}$/.test(String(req.query.anio)) || !anioValido(anio)) {
    return res.status(400).json({ error: 'El año no es válido.' });
  }
  res.json({ anio, semestres: semestresDelAnio(anio) });
});

// ¿Hay clases ese día? GET /api/feriados/dia?fecha=YYYY-MM-DD → { fecha, sinClases, anteriorDeClases }
// sinClases: null o { tipo: 'fin_de_semana'|'feriado'|'vacaciones'|'futuro', nombre, periodo? }
// (periodo: tipo de Ajustes → Año escolar, solo en vacaciones); anteriorDeClases:
// el día de clases anterior (solo si ese día no hay clases). Lo usan Auditoría e Inicio, también en el teléfono.
router.get('/dia', (req, res) => {
  const { fecha } = req.query;
  if (!FECHA.test(String(fecha))) return res.status(400).json({ error: 'La fecha no es válida.' });
  const sinClases = motivoSinClases(fecha);
  res.json({ fecha, sinClases, anteriorDeClases: sinClases ? diaDeClasesAnterior(fecha) : null });
});

module.exports = router;
