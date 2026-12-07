// Feriados nacionales de Chile (calculados en services/feriados.js), para los calendarios y las
// citaciones: GET /api/feriados?desde=YYYY-MM-DD&hasta=YYYY-MM-DD → { feriados: [{ fecha, nombre }] }
const express = require('express');
const { feriadosEntre } = require('../services/feriados');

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
  res.json({ feriados: feriadosEntre(desde, hasta) });
});

module.exports = router;
