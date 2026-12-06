const express = require('express');
const acceso = require('../services/acceso_telefono');
const { requerirLoopback } = require('../middleware/loopback');
const usuarios = require('../db/usuarios');
const { generarCodigo } = require('../services/qr_login');

const router = express.Router();

// Estado del acceso desde el teléfono (modo, URL del túnel, hora de apagado). Solo el PC lo
// administra: un teléfono no necesita saber la URL ni cuándo se apaga.
router.get('/info', requerirLoopback, (req, res) => {
  try {
    res.json(acceso.obtenerEstado());
  } catch (error) {
    console.error('Error al consultar el acceso desde el teléfono:', error.message);
    res.status(500).json({ error: 'No se pudo consultar el acceso desde el teléfono.' });
  }
});

// Código de un solo uso para el QR: el teléfono inicia sesión como el usuario del PC.
// Solo desde el PC, así un teléfono con sesión no puede generar más códigos.
router.post('/qr-login', requerirLoopback, (req, res) => {
  try {
    if (!acceso.estaActivo()) {
      return res.status(409).json({ error: 'Activa el acceso desde el teléfono para mostrar el código QR.' });
    }
    const base = acceso.urlActiva();
    if (!base) {
      const mensaje = acceso.modoActivo() === 'tunel'
        ? 'Conectando con Cloudflare…'
        : 'No se encontró una red local en este PC.';
      return res.status(409).json({ error: mensaje });
    }
    const usuario = usuarios.buscarPorId(req.usuario.id);
    const { codigo, expiraEnMs, renovarEnMs } = generarCodigo(usuario);
    res.json({
      codigo,
      url: `${base}/#/login?qr=${codigo}`,
      expiraEnMs,
      renovarEnMs,
      usuario: req.usuario.nombre,
    });
  } catch (error) {
    console.error('Error al generar el código QR:', error.message);
    res.status(500).json({ error: 'No se pudo generar el código de inicio de sesión.' });
  }
});

// { activo?, modo?, duracionHoras?, horaCierre? }. Encender en modo Cloudflare espera a que
// el túnel entregue su URL (hasta ~30 s).
router.put('/config', requerirLoopback, async (req, res) => {
  const { activo, modo, duracionHoras, horaCierre } = req.body ?? {};
  if ((activo !== undefined && typeof activo !== 'boolean')
    || (modo !== undefined && !acceso.MODOS.includes(modo))
    || (duracionHoras !== undefined && !acceso.DURACIONES_HORAS.includes(duracionHoras))
    || (horaCierre !== undefined && (typeof horaCierre !== 'string' || !acceso.HORA.test(horaCierre)))) {
    return res.status(400).json({ error: 'La configuración del acceso desde el teléfono es inválida.' });
  }

  try {
    acceso.configurar({ modo, duracionHoras, horaCierre });
    let info;
    if (activo === false) {
      info = await acceso.desactivar('manual', req.usuario.nombre);
    } else if (activo === true || (modo !== undefined && acceso.estaActivo() && modo !== acceso.modoActivo())) {
      // Encender, o cambiar de modo con el acceso ya encendido
      info = await acceso.activar(modo, req.usuario.nombre);
    } else {
      info = acceso.obtenerEstado();
    }
    res.json(info);
  } catch (error) {
    console.error('Error al cambiar el acceso desde el teléfono:', error.message);
    res.status(500).json({ error: 'No se pudo cambiar el acceso desde el teléfono.' });
  }
});

module.exports = router;
