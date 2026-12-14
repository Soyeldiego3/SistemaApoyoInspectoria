import { useLocation, useNavigate } from 'react-router-dom';
import NuevoCasoSheet from './NuevoCasoSheet.jsx';
import { useAvisos } from '../../contextos/avisos.jsx';

// Nombre del tramo "volver" del detalle del caso, según la pantalla desde donde se citó
const etiquetaDe = (ruta) => {
  if (ruta.startsWith('/auditar')) return 'Auditoría';
  if (ruta.startsWith('/alumnos')) return 'Ficha';
  if (ruta.startsWith('/casos')) return 'Casos';
  return 'Inicio';
};

// "Citar apoderado" desde cualquier pantalla (Casos, ficha, alertas, Inicio): abre el panel
// Nuevo caso y, al guardar con citación, lleva al detalle del caso, que abre la carta de citación
// (imprimir, PDF o correo). Si solo se abrió el caso, se queda en la pantalla y ofrece "Ver caso".
// solicitud: { alumno?, inicial? } para abrir el panel, o null (cerrado).
// onCreado({ caso, idCitacion, clavesAlerta? }) después de guardar (por ejemplo, para recargar la
// pantalla). clavesAlerta: los motivos de alerta elegidos en el panel (desde Auditoría → Alertas).
// volver: { returnTo, returnLabel } de las migas del caso (por defecto, la pantalla actual).
export default function CitarApoderado({ solicitud, onCerrar, onCreado, volver }) {
  const avisar = useAvisos();
  const navigate = useNavigate();
  const location = useLocation();

  const creado = (datos) => {
    const { caso, idCitacion } = datos;
    onCerrar();
    onCreado?.(datos);
    const nombre = `${caso.nombres} ${caso.apellidos}`;
    const rutaCaso = `/casos/${caso.id_caso}`;
    const actual = `${location.pathname}${location.search}`;
    const migas = volver || { returnTo: actual, returnLabel: etiquetaDe(actual) };
    if (idCitacion) {
      avisar({ tipo: 'ok', texto: `Caso abierto y apoderado de ${nombre} citado.` });
      navigate(rutaCaso, { state: { ...migas, abrirCarta: idCitacion } });
      return;
    }
    avisar({
      tipo: 'ok',
      texto: `Caso abierto para ${nombre}.`,
      accion: { label: 'Ver caso', onClick: () => navigate(rutaCaso, { state: migas }) },
    });
  };

  return (
    <NuevoCasoSheet abierto={Boolean(solicitud)} onCerrar={onCerrar} alumno={solicitud?.alumno || null}
      inicial={solicitud?.inicial || {}} onCreado={creado} />
  );
}
