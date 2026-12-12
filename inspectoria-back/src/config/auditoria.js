module.exports = {
  MIN_DIAS_REGISTRADOS: 5,
  DIAS_TENDENCIA_RECIENTE: 7,
  // Pesos del puntaje: solo ordenan a los alumnos dentro de cada nivel.
  PESO_INASISTENCIA: 3,
  PESO_ATRASO: 1,
  PESO_RACHA_AUSENCIAS: 2,
  PESO_TENDENCIA: 1,
  // Niveles de prioridad (reglas explicables para inspectoría).
  // 85% es la asistencia mínima para la promoción.
  ASISTENCIA_MINIMA: 85,
  ASISTENCIA_ALERTA: 90,
  // Último día de clases del año escolar (MM-DD). Revisar cada año con el calendario escolar del
  // MINEDUC. Con él se calcula si un alumno bajo el 85 % todavía puede recuperarlo este año.
  FIN_ANIO_ESCOLAR: '12-18',
  RACHA_ALTA: 3, // ausencias seguidas sin justificar
  RECIENTES_MEDIA: 3, // incidencias sin justificar en los últimos DIAS_TENDENCIA_RECIENTE días
  ATRASOS_MEDIA: 3, // atrasos sin justificar en el rango
  ATRASOS_ALTA: 5,
  // Alertas de patrones (pestaña "Alertas" de Auditar)
  ALERTAS: {
    // Días de clase con datos necesarios para buscar patrones de calendario
    minDiasRango: 15,
    // Falta siempre el mismo día de la semana
    mismoDia: { minFaltas: 4, minEseDia: 3, proporcion: 0.5, factor: 2, alta: 5 },
    // Faltas pegadas a fines de semana o días sin clases
    finDeSemana: { minFaltas: 3, proporcion: 0.6 },
    // Licencias médicas aprobadas en el rango
    licencias: { minLicencias: 3, minCortas: 2, diasCorta: 1, alta: 5 },
    // Caída reciente de asistencia (puntos porcentuales)
    caida: { diasRecientes: 14, minDiasRecientes: 5, minDiasRango: 20, puntos: 15 },
    // Faltó a un bloque y volvió a clases el mismo día (asistencia por clase).
    // minDias: días con ese patrón para alertar; alta: días para prioridad alta
    faltaBloque: { minDias: 2, alta: 4 },
    // Alerta temprana de asistencia del año (bajo ASISTENCIA_MINIMA o bajo ASISTENCIA_ALERTA).
    // minDias: días con clases registrados en el año para considerarla (con menos no es confiable)
    asistencia: { minDias: 15 },
  },
};
