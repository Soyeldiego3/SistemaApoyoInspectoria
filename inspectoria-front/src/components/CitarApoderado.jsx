import { useNavigate } from 'react-router-dom';
import NuevoCasoSheet from './NuevoCasoSheet.jsx';
import VistaPreviaArchivo from './VistaPreviaArchivo.jsx';
import { useAvisos } from '../avisos.jsx';
import { useVistaCarta } from '../casos.js';

// "Citar apoderado" desde cualquier pantalla (Casos, ficha, alertas, Inicio): abre el panel
// Nuevo caso y, al guardar, avisa con "Ver carta" (vista previa de la carta de citación) o
// "Ver caso" si no se citó. Queda montado aunque el panel se cierre, para mostrar la carta.
// solicitud: { alumno?, inicial? } para abrir el panel, o null (cerrado).
// onCreado({ caso, idCitacion }) después de guardar (por ejemplo, para recargar la pantalla).
export default function CitarApoderado({ solicitud, onCerrar, onCreado }) {
  const avisar = useAvisos();
  const navigate = useNavigate();
  const carta = useVistaCarta();

  const creado = ({ caso, idCitacion }) => {
    onCerrar();
    onCreado?.({ caso, idCitacion });
    const nombre = `${caso.nombres} ${caso.apellidos}`;
    avisar({
      tipo: 'ok',
      texto: idCitacion ? `Caso abierto y apoderado de ${nombre} citado.` : `Caso abierto para ${nombre}.`,
      accion: idCitacion
        ? { label: 'Ver carta', onClick: () => carta.abrir(idCitacion) }
        : { label: 'Ver caso', onClick: () => navigate(`/casos/${caso.id_caso}`) },
    });
  };

  return (
    <>
      <NuevoCasoSheet abierto={Boolean(solicitud)} onCerrar={onCerrar} alumno={solicitud?.alumno || null}
        inicial={solicitud?.inicial || {}} onCreado={creado} />
      <VistaPreviaArchivo abierta={carta.abierta} titulo="Carta de citación" archivo={carta.archivo}
        cargando={carta.cargando} error={carta.error} onCerrar={carta.cerrar} />
    </>
  );
}
