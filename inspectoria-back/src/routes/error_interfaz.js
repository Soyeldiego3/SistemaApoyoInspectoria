// POST /api/error-interfaz: la pantalla "Ocurrió un error inesperado" del front
// (components/ui/PantallaError.jsx) deja aquí el error, para poder diagnosticarlo después en
// sistema.log (en la app instalada no hay DevTools). Sirve desde el PC y desde el teléfono.
// Solo texto corto: mensaje, componente, ruta y las primeras líneas de los stacks. Los RUT se
// enmascaran también aquí (el front ya lo hace), porque el log no debe tener datos de alumnos.
const express = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const auditoria = require('../services/auditoria_sistema');
const { ipCliente } = require('../services/red');

const router = express.Router();

const RUT = /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g;
const texto = (valor, max) => (typeof valor === 'string' ? valor.replace(RUT, ':rut').slice(0, max) : '');
const lineas = (valor) => (Array.isArray(valor) ? valor.slice(0, 8).map((l) => texto(l, 200)).filter(Boolean) : []);

// Un componente que falla en bucle no debe llenar el log
const limite = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(ipCliente(req)),
});

router.post('/', limite, (req, res) => {
  const cuerpo = req.body || {};
  const mensaje = texto(cuerpo.mensaje, 300);
  if (!mensaje) return res.status(400).json({ error: 'Falta el mensaje del error.' });
  try {
    auditoria.registrar('interfaz.error', req.usuario?.nombre, {
      mensaje,
      componente: texto(cuerpo.componente, 80),
      ruta: texto(cuerpo.ruta, 200),
      componentes: lineas(cuerpo.componentes),
      stack: lineas(cuerpo.stack),
    });
  } catch (error) {
    console.error('No se pudo registrar el error de la interfaz:', error.message);
  }
  res.status(204).end();
});

module.exports = router;
