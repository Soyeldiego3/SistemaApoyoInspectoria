import { useEffect, useRef, useState } from 'react';
import {
  Camera, ExternalLink, FileText, Paperclip, X,
} from 'lucide-react';
import { esPc } from '../../servicios/portal.js';
import { ACEPTA_ARCHIVOS, buscarMedico } from '../../logica/evidencia.js';

// Sección "Documento" del panel de justificar (JustifySheet): elegir el archivo, ver la miniatura,
// el estado de la lectura (OCR en el PC) y los avisos, y, si es licencia médica, el médico.
//  - PC: "Adjuntar archivo" (foto, PDF o captura) o pegar una captura con Ctrl+V (lo maneja el panel).
//  - Teléfono: "Tomar foto" abre la cámara trasera; "Elegir archivo" abre la galería o los archivos.
// documento: { blob, nombre, esPdf } | null. onElegir(File) / onQuitar().
// medico: { nombre, rut } y onMedico(campo, valor); mostrarMedico: el tipo es licencia médica.
// etiqueta / textoArchivo / ayuda: los textos de otros usos (la foto del acta en CitacionSheet).
export default function DocumentoAdjunto({
  documento, leyendo = false, avisos = [], completados = [], error = '', obligatorio = false,
  onElegir, onQuitar, medico, onMedico, mostrarMedico = false, rutMedicoInvalido = false,
  etiqueta = 'Documento', textoArchivo, ayuda,
}) {
  const camara = useRef(null);
  const archivos = useRef(null);
  const [miniatura, setMiniatura] = useState('');

  useEffect(() => {
    if (!documento?.blob || documento.esPdf) { setMiniatura(''); return undefined; }
    const url = URL.createObjectURL(documento.blob);
    setMiniatura(url);
    return () => URL.revokeObjectURL(url);
  }, [documento]);

  const elegido = (e) => {
    const archivo = e.target.files?.[0];
    e.target.value = ''; // permite volver a elegir el mismo archivo
    if (archivo) onElegir(archivo);
  };

  return (
    <div className="field documento-adjunto">
      <span className="muted">{etiqueta}{obligatorio ? '' : ' (opcional)'}</span>
      {!documento ? (
        <>
          <div className="documento-botones">
            {!esPc && (
              <button type="button" className="btn ghost" onClick={() => camara.current?.click()}>
                <Camera size={16} aria-hidden="true" /> Tomar foto
              </button>
            )}
            <button type="button" className="btn ghost" onClick={() => archivos.current?.click()}>
              <Paperclip size={16} aria-hidden="true" /> {textoArchivo || (esPc ? 'Adjuntar archivo' : 'Elegir archivo')}
            </button>
          </div>
          <p className="muted documento-ayuda">
            {ayuda || (
              <>
                Foto o PDF del certificado, licencia o correo{esPc ? '; también puedes pegar una captura (Ctrl+V)' : ''}.
                Se leen los datos para completar el formulario y el documento queda guardado como respaldo.
              </>
            )}
          </p>
          <input ref={camara} type="file" accept="image/*" capture="environment" hidden onChange={elegido} />
          <input ref={archivos} type="file" accept={ACEPTA_ARCHIVOS} hidden onChange={elegido} />
        </>
      ) : (
        <div className="documento-elegido">
          {miniatura
            ? <img src={miniatura} alt="Vista previa del documento" className="documento-miniatura" />
            : <span className="documento-miniatura pdf"><FileText size={28} aria-hidden="true" /></span>}
          <div className="documento-info">
            <b title={documento.nombre}>{documento.nombre}</b>
            <span className="muted" role="status">
              {leyendo ? 'Leyendo documento…'
                : completados.length ? `Se completó: ${completados.join(', ')}. Revisa los datos leídos.` : 'Documento listo para guardar.'}
            </span>
          </div>
          <button type="button" className="menu-boton" onClick={onQuitar} aria-label="Quitar documento" title="Quitar documento">
            <X size={16} />
          </button>
        </div>
      )}
      {error && <p className="msg error" role="alert">{error}</p>}
      {avisos.map((aviso) => <p key={aviso} className="msg aviso" role="status">{aviso}</p>)}

      {documento && mostrarMedico && (
        <div className="grid2 documento-medico">
          <div className="field"><label htmlFor="medico-nombre">Médico</label>
            <input id="medico-nombre" className="input" maxLength={80} value={medico.nombre}
              onChange={(e) => onMedico('nombre', e.target.value)} placeholder="Nombre (opcional)" /></div>
          <div className="field"><label htmlFor="medico-rut">RUT médico</label>
            <input id="medico-rut" className="input" maxLength={12} value={medico.rut}
              onChange={(e) => onMedico('rut', e.target.value)} placeholder="12.345.678-5" aria-invalid={rutMedicoInvalido} />
            {rutMedicoInvalido && <span className="campo-error">RUT no válido</span>}
          </div>
          <button type="button" className="linkbtn buscar-medico" onClick={() => buscarMedico(medico.rut.trim())}
            title="Copia el RUT y abre el buscador de prestadores de la Superintendencia de Salud">
            Buscar médico <ExternalLink size={13} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
