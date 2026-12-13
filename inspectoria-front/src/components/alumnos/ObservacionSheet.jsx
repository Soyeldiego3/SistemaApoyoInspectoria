import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Desplegable from '../ui/Desplegable.jsx';
import CampoSugerencias from '../ui/CampoSugerencias.jsx';
import SelectorFecha from '../calendario/SelectorFecha.jsx';
import { textoSinClases } from '../ui/SinClases.jsx';
import { useAuth } from '../../contextos/auth.jsx';
import { useBloqueoScroll } from '../../hooks/pantalla.js';
import { useDiaEscolar } from '../../hooks/feriados.js';
import { useDetalleSync } from '../../hooks/detalleSync.js';
import { editarObservacion, ingresarObservacion } from '../../servicios/api.js';
import { sincronizarPortal } from '../../servicios/portal.js';
import { diaSemana, fechaCorta, fechaLocal } from '../../utilidades/fechas.js';
import {
  ETAPAS_OBSERVACION, MAX_OBSERVACION, TIPOS_OBSERVACION, autorPorDefecto, cuerpoObservacion, gruposAsignatura,
  formularioInicial, problemaObservacion, recordarAutor,
} from '../../logica/observaciones.js';

const OPCIONES_TIPO = TIPOS_OBSERVACION.map((t) => ({ valor: t, label: t }));
const OPCIONES_ETAPA = ETAPAS_OBSERVACION.map((e) => ({ valor: e, label: e }));

// Panel para ingresar (o editar) una observación del libro de clases. Se guarda EN EL PORTAL: la
// app abre el portal en segundo plano, llena su formulario y relee las observaciones del alumno
// (unos segundos). En el teléfono se le pide al PC (sincronizarPortal con tareaTelefono).
// observacion: null para una nueva; para editar, la de la ficha ({ id, fecha, asignatura, tipo, … }).
// observaciones: las del alumno (sugerencias de asignatura). onGuardado(respuesta) al terminar bien;
// onIntentado() después de cualquier intento (bien o mal): el back pudo haber releído al alumno.
export default function ObservacionSheet({
  abierto, onCerrar, rut, alumno, observacion = null, observaciones = [], onGuardado, onIntentado,
}) {
  const editando = Boolean(observacion);
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const [form, setForm] = useState(() => formularioInicial(null, { hoy: fechaLocal(new Date()) }));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const detalle = useDetalleSync(guardando);
  const dia = useDiaEscolar(abierto ? form.fecha : '');

  // Al abrir: los datos de la observación que se edita, o los valores de una nueva
  useEffect(() => {
    if (!abierto) return;
    setForm(formularioInicial(observacion, { hoy: fechaLocal(new Date()), autor: autorPorDefecto(usuario) }));
    setError('');
  }, [abierto]);

  // Bloquea el scroll del fondo mientras está abierto
  useBloqueoScroll(abierto);

  // Escape cierra (salvo mientras guarda en el portal)
  useEffect(() => {
    if (!abierto) return undefined;
    const teclas = (e) => { if (e.key === 'Escape' && !guardando) onCerrar(); };
    document.addEventListener('keydown', teclas);
    return () => document.removeEventListener('keydown', teclas);
  });

  if (!abierto) return null;

  const hoy = fechaLocal(new Date());
  const cambiar = (campo) => (valor) => setForm((actual) => ({ ...actual, [campo]: valor }));
  const sinClases = dia?.sinClases || null;
  const avisoDia = sinClases ? textoSinClases(form.fecha, sinClases, hoy) : '';
  // Ese día no hay clases (p. ej. hoy es sábado): se ofrece el día de clases anterior
  const anterior = sinClases ? dia?.anteriorDeClases : null;

  const guardar = async (e) => {
    e.preventDefault();
    const problema = problemaObservacion(form, { hoy, nueva: !editando }) || avisoDia;
    if (problema) return setError(problema);
    setGuardando(true);
    setError('');
    const cuerpo = cuerpoObservacion(form, { rut, original: observacion });
    const pedir = (opciones) => (editando
      ? editarObservacion(observacion.id, cuerpo, opciones)
      : ingresarObservacion(cuerpo, opciones));
    try {
      const respuesta = await sincronizarPortal({
        navigate,
        accion: () => pedir(),
        tareaTelefono: {
          tipo: 'observacion',
          parametros: { accion: editando ? 'editar' : 'ingresar' },
          iniciar: () => pedir({ segundoPlano: true }),
        },
      });
      if (!respuesta) return; // faltan credenciales: se fue a Ajustes
      if (!editando) recordarAutor(form.ingresadaPor);
      onGuardado?.(respuesta);
    } catch (err) {
      setError(err instanceof TypeError ? 'No hay conexión con el servidor local.' : err.message || 'No se pudo guardar en el portal.');
    } finally {
      setGuardando(false);
      onIntentado?.();
    }
    return undefined;
  };

  return (
    <div className="overlay" onClick={() => { if (!guardando) onCerrar(); }}>
      <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="observacion-titulo"
        onClick={(e) => e.stopPropagation()} onSubmit={guardar} noValidate>
        <div className="grab" />
        <h2 id="observacion-titulo">{editando ? 'Editar observación' : 'Nueva observación'}</h2>
        <p className="muted">
          {alumno ? `${alumno} · ` : ''}Se guarda en el libro de clases del portal.
        </p>

        {/* Fecha y Etapa (cortas) comparten fila; Tipo, Asignatura y autor van a todo el ancho para que
            los textos largos no se corten ni cambien el alto de los campos */}
        <fieldset className="observacion-campos" disabled={guardando}>
          <div className="grid2">
            <div className="field">
              <label htmlFor="observacion-fecha">Fecha observación</label>
              <SelectorFecha id="observacion-fecha" valor={form.fecha} max={hoy} etiqueta="Fecha observación"
                onChange={cambiar('fecha')} disabled={guardando} />
            </div>
            <div className="field">
              <label htmlFor="observacion-etapa">Etapa</label>
              <Desplegable id="observacion-etapa" valor={form.etapa} onChange={cambiar('etapa')} etiqueta="Etapa"
                opciones={OPCIONES_ETAPA} disabled={guardando} />
            </div>
          </div>
          {avisoDia && (
            <p className="msg aviso observacion-aviso-dia" role="status">
              {avisoDia}
              {anterior && (
                <button type="button" className="linkbtn" onClick={() => { cambiar('fecha')(anterior); setError(''); }}>
                  Usar el {diaSemana(anterior).toLowerCase()} {fechaCorta(anterior)}
                </button>
              )}
            </p>
          )}
          <div className="field">
            <label htmlFor="observacion-tipo">Tipo observación</label>
            <Desplegable id="observacion-tipo" valor={form.tipo} onChange={cambiar('tipo')} etiqueta="Tipo observación"
              opciones={OPCIONES_TIPO} disabled={guardando} />
          </div>
          <div className="field">
            <label htmlFor="observacion-asignatura">Asignatura</label>
            <CampoSugerencias id="observacion-asignatura" valor={form.asignatura} onChange={cambiar('asignatura')}
              grupos={gruposAsignatura(observaciones)} etiqueta="Asignaturas" disabled={guardando}
              maxLength={MAX_OBSERVACION.asignatura} placeholder="Escribe o elige una asignatura" />
          </div>
          {editando ? (
            <div className="field">
              <span className="observacion-etiqueta">Ingresada por</span>
              <span className="observacion-autor">{form.ingresadaPor || 'Sin autor'}</span>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="observacion-autor">Ingresada por</label>
              <input id="observacion-autor" className="input" maxLength={MAX_OBSERVACION.ingresadaPor}
                value={form.ingresadaPor} onChange={(e) => cambiar('ingresadaPor')(e.target.value)} autoComplete="off" />
            </div>
          )}
          <label className="row caso-check observacion-revisado">
            <input type="checkbox" checked={form.revisado} onChange={(e) => cambiar('revisado')(e.target.checked)} />
            Revisado
          </label>
          <div className="field">
            <label htmlFor="observacion-texto">Observación</label>
            <textarea id="observacion-texto" className="input" rows={6} maxLength={MAX_OBSERVACION.texto} value={form.texto}
              autoFocus={!editando} onChange={(e) => cambiar('texto')(e.target.value)}
              placeholder="Ej.: utiliza el celular durante la clase pese a que se le pidió guardarlo." />
            <span className="muted bitacora-contador">{form.texto.length} / {MAX_OBSERVACION.texto}</span>
          </div>
        </fieldset>

        {guardando && (
          <p className="muted" role="status">
            {detalle || 'Abriendo el portal…'} Tarda unos segundos.
          </p>
        )}
        {error && <p className="msg error" role="alert">{error}</p>}
        <button type="submit" className="btn" disabled={guardando || !form.texto.trim()}>
          {guardando ? 'Guardando en el portal…' : editando ? 'Guardar cambios en el portal' : 'Guardar en el portal'}
        </button>
        <button type="button" className="btn ghost" onClick={onCerrar} disabled={guardando}>Cancelar</button>
      </form>
    </div>
  );
}
