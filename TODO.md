# TODO — Sistema de Apoyo a Inspectoría

## Pendiente
- Limpiar comentarios innecesarios en el código (back y front): los que repiten lo que el código ya dice o hablan de compatibilidad con formatos antiguos que ya no se usan.

- Limpiar Pruebas (tests) dejar solo lo mas necesario y essencial.

- Cargar al portal datos de justificaciones actualizados desde el sistema.

## En progreso


## Completado

- Conectar desde el teléfono: cuando entra un teléfono, el código QR se oculta (difuminado) y solo vuelve a mostrarse con "Conectar otro dispositivo"; los códigos que se habían mostrado antes dejan de servir.

- Alumnos → "Todos": al ordenar con "Más primero" o "Menos primero" no salen los alumnos al día ("Por curso" muestra a todos), y cambiar el orden vuelve siempre a la primera página.

- En pantallas angostas (teléfono o ventana chica), el menú ⋮ de los encabezados va a la derecha: en el detalle del caso, "Cerrar caso" quedaba fuera de la pantalla.

- Alumnos → "Todos" muestra a todos los alumnos, también a los que están al día (antes solo a quienes tenían algo pendiente), así se ve el total de un curso. El "Ver en Alumnos" de Inicio sigue mostrando solo a quienes tienen pendientes.

- Exportar el Master de inasistencias justificadas por período (Alumnos → Exportar / Importar): ahora tiene el mismo selector "Período" que los demás documentos (este mes, mes anterior, 1.er o 2.º semestre, año escolar o fechas a elección). Solo trae las inasistencias de ese período, los "días trabajados" de la hoja MASTER cuentan solo esos días y el nombre del archivo lleva el período. Con "Todo lo sincronizado" sale el año completo, como antes. Importar un Master de un semestre no toca las justificaciones del otro.

- Carta de citación a mano: al citar a un apoderado desde Auditoría, la ficha, Inicio o "Nuevo caso", la app lleva al detalle del caso y, tras un instante, abre la carta, lista para imprimir, bajar en PDF o enviar por correo (desde el propio caso o la lista de Casos se abre sin cambiar de pantalla). En el detalle del caso, "Ver carta" de la citación agendada va arriba, junto a "Ver ficha" e "Imprimir" (en el historial sigue la de cada citación).

- Desconectar un teléfono pide confirmación con una ventana propia de la app (DialogoConfirmar) que muestra quién es, el dispositivo, la IP y desde cuándo está conectado, en vez de la ventana gris del sistema.

- Auditoría sin la pestaña "A quién citar": quedan Alertas (ahora la pestaña por defecto, con "Últimos 30 días"), Comparar cursos y Por clase. Inicio → "Requiere atención" sigue igual y su link ahora es "Ver en Alumnos" (chip Todos con el período del semestre).

- Teléfonos conectados: en Ajustes → Red y equipo → "Conectar desde el teléfono" se ve quién entró con el QR (usuario, dispositivo, Cloudflare o Red local, IP, hora de entrada y última actividad) y se puede desconectar a uno sin apagar el acceso para los demás; su próxima acción lo lleva al login. Cerrar sesión en el teléfono también lo saca de la lista, y apagar el acceso la vacía. Las sesiones viven solo en memoria y la desconexión queda en sistema.log (`red.telefono_desconectado`).

- Justificativo de tipo "Otro" en la ficha del alumno: se elige "OTRO" y se escribe cuál (por ejemplo, "trámite en el Registro Civil"); cuenta como justificado. En el Master de registro es el código 7 (nueva fila "OTRO" en el resumen de cada hoja, sumada a los justificados) y lo escrito va en la columna OBS; al importar, un 7 toma el tipo de OBS.
- Auditoría → Por clase: el alumno elegido desde la semana ya no queda marcado para siempre. La marca se quita al tocar fuera de las tablas de Por clase o con Escape, y al volver de la ficha ya no aparece (sigue al pasar del día a "Ver esta semana" y al desplegar otros cursos).

- Casos → Agenda como calendario: botón lista / calendario (se recuerda). El calendario es una semana de bloques de 30 min (08:00 a 17:30) × lunes a viernes, con ‹ › e "Ir a esta semana", feriados y recesos atenuados y cada citación con el color de su estado (agendada, por registrar resultado, realizada, no asistió); tocarla abre el caso y las migas vuelven a la misma semana. "Exportar" la imprime o la baja en PDF por días o como calendario semanal (la semana que se ve, o los próximos 14 días desde la lista). Sin datos del apoderado.

- Ingresar, editar y eliminar observaciones del libro de clases desde la ficha del alumno (pedido del cliente). Es la única escritura en el portal: Playwright llena el mismo formulario "Ingresar nueva observación" (y los botones Editar/Eliminar de cada fila), relee las observaciones del alumno y deja la ficha igual que el portal. Valida antes de abrir el portal (día de clases, tipo, etapa, largos), sin reintentos para no duplicar, y editar/eliminar buscan la observación tal como la vio el usuario (los ids locales no son estables). Desde el teléfono se le pide al PC. Pendiente aparte: reescribir el párrafo 3.8 del informe ("solo lectura") y, si llega a producción, cambiar los selectores del formulario por los del portal real.

- Quitar código sin uso: clases CSS antiguas. Se borraron .card.blue, .kpi, .btn.dark, .center, .filters, .audit-header, .audit-herramientas, .dos-columnas, .clase-grupo-cab, .inicio-acciones e .inicio-fila (.kpis.ficha ya no existía). .alumnos-exportar sí se usaba en Por clase: se renombró a .clase-actualizar. (KpiCard.jsx ya se borró)

- Ver asistencia diaria en ficha del alumno. por bloques de hora.

- Auditoria solo muestra arriba el numero de pendietes en 30 dias. cambiar dinamicamente segun el filtro aplicado.

- al abrir un caso de auditoria, si hay 2 o mas casos, que permita elegir si quiere citar apoderado por un caso especifico o mas

- Auditoria solo muestra arriba el numero de pendietes en 30 dias. cambiar dinamicamente segun el filtro aplicado.

- Auditoría/Alertas: agrupar las alertas por alumno (una tarjeta con todos sus motivos) para no repetir al mismo alumno y que el número se acerque a los alumnos reales.

- Auditoría/Alertas: título más claro para "Faltando más": "faltó N de los últimos M días" en vez de solo el cambio de % (detectarCaida).
- Ficha del alumno → pestaña "Por clase": asistencia por bloque de una semana (bloques × lunes a viernes), con ‹ semana ›, resumen (bloques ausente, atrasos, "faltó y volvió") y "Traer la semana" para los días que faltan.

- La barra de scroll ya no mueve el contenido: el espacio de la barra queda reservado siempre (`scrollbar-gutter: stable`), así cambiar de filtro, de pestaña o abrir una hoja no corre la página.

- El scroll ya no queda bloqueado después de abrir un panel sobre otro (Exportar / Importar con vista previa): todos los paneles comparten un solo bloqueo del scroll.

- Pie de página en todas las pantallas con sesión: "Sistema de Apoyo a Inspectoría · v1.0.x" y "Proyecto de título · Inacap", con aire al final de cada página. En el teléfono va centrado sobre el menú fijo.

- Centrar calendario en Alumnos. esta muy a la isquierda

- Selector de fecha propio sobre `components/calendario/Calendario.jsx` (colores del tema) para reemplazar los 8 `<input type="date">`: JustifySheet, CitacionSheet, NuevoCasoSheet, EntradaBitacoraSheet, ExportarImportarSheet, Audit (×2) y Students.

- Imprimir calendario (2 vistas(calendario rapido, informe completo))

- Mejorar vista de JustifySheet. de los alumnos. exportar vista de calendario. (La vista del calendario y la selección arrastrando ya están; el formato anterior quedó en el tag local `calendarios-antes`.)

- abrir Gmail desde telefono al seleccionar opcion "Gmail" en carta de citacion

- al generar informe mensual, ser capaz de cambiar entre  cursos

- imprimir ficha de citacion

- arreglar asistencia por alumno (no se registra bien la asistencia)

- Relleno de datos automatico falla al completar datos antiguos. revisar generacion de datos en portal y demostracion como admin en el sistema. los datos estan mas normalizados. generar en portal clon.

- Saltos de tamaño al cambiar de pagina en Alumnos (al dia, todos, inasistencias, atrasos). al tener una cantidad mayor se paginan los datos y al pasar pagina de datos da un salto al cambiar de tamaño y pagina. posible arreglo: dejar tamaño fijo con cantidad limitada de alumnos por pagina.

- Front ordenado: los módulos sueltos de `inspectoria-front/src/` pasaron a carpetas (`servicios/`, `contextos/`, `hooks/`, `logica/`, `utilidades/`); en `src/` solo quedan `main.jsx`, `App.jsx` e `index.css`.

- Días sin clases (fin de semana, feriado, vacaciones de invierno o verano): Por clase ya no va al portal ni se queda "Actualizando…"; Auditoría (un solo día) y Por clase muestran por qué no hay clases con un botón al día de clases anterior; la sincronización completa no pide la asistencia por clase de hoy en feriados ni vacaciones; Inicio dice "Hoy es sábado · Último día con datos: …".

- Implementar extractor de datos para las observaciones desde el portal insitucional y guardarlo en la base de datos local. extractor paginado, parser, tabla `observacion` y sincronización. Selectores tomados del código del portal de prueba.

- Tablas de Inicio, Casos y Usuarios en pantallas chicas y medianas: bajo 900 px cada fila es una tarjeta (dos por fila en tablet, una en el teléfono) en vez de una tabla con las columnas apretadas; en Inicio, "Auto" muestra 5 bajo 900 px.

- Listas paginadas sin saltos (Alumnos, Auditoría → Alertas y A quién citar, Casos, Usuarios, Inicio y Bitácora): la lista no se achica al pasar de página, así el pie ‹ › queda en su lugar y se pueden avanzar varias páginas seguidas. En escritorio ya no sube la página al cambiar de página; bajo 900 px sí, si el inicio de la lista quedó arriba.

- Bitácora del alumno en pantallas chicas y medianas: bajo 900 px el filtro es un selector al lado de "Nueva entrada" (chips desde 900 px), paginación de 5 hitos (10 en escritorio) con pie "1–5 de N" y, al cambiar de página, sube a los filtros solo si quedaron fuera de la pantalla. Se arregló además que la ficha se saliera por la derecha en pantallas angostas (`.content` con `minmax(0, 1fr)`).

- Observaciones en Alumnos y Auditoría: chip "Observaciones (N)" en Alumnos (los chips quedaron con textos cortos: Todos / Inasistencias / Atrasos / Observaciones / Al día) (cuenta las del período, con slider y orden; la tarjeta marca en rojo 3 o más anotaciones negativas y abre la ficha en Observaciones) y alerta "Muchas anotaciones negativas" (3 o más en el período = media, 5 o más = alta; una nueva reabre la alerta atendida; el caso se abre con motivo "Otro").

- Ficha del alumno → pestaña "Observaciones" (antes de Bitácora): observaciones del libro de clases traídas del portal, por mes, con filtro por tipo, asignatura, quién la ingresó y etapa. Se borran al cerrar como el resto de lo sincronizado y no van en los respaldos.

- Ajustes → Año escolar: último día de clases y vacaciones/recesos editables (solo admin, por año; por defecto el calendario MINEDUC RM: 2026 invierno 22-06 → 03-07 y fin 18-12; 2027 invierno 05-07 → 16-07). Se usan en los días de clases que quedan (riesgo por asistencia) y en Por clase. Revisar cada año CALENDARIOS_CONOCIDOS en services/calendario_escolar.js.

- Mejorar distribucion de incio, dejarla mas constante y con menos cambios de tamaño. (proximas citaciones tiene limite??)

- Riesgo por asistencia: si a un alumno bajo el 85 % ya no le alcanzan los días de clases que quedan para recuperarlo, dice "ya no alcanza el 85 % este año (quedan N días de clases)" en vez de "necesita 232 días seguidos" (Auditoría, Inicio, ficha y documentos del caso). Fin del año escolar en config/auditoria.js FIN_ANIO_ESCOLAR: revisar cada año.

- Dejar mas claro el KPI de +3 atrasos. 

- Alumnos: el slider de cantidad va en una barra sobre la lista (conteo · cantidad · orden) y funciona en todos los chips ("Con pendientes" = inasistencias + atrasos; en "Al día" se ve en gris). Chips con cantidades, "Todos" pasa a "Con pendientes", orden con texto (BotonOrden) y tarjetas de alumno del mismo alto.

- Auditoría: las fechas de cada alerta corresponden al período elegido ("y N antes del período"); una alerta de asistencia ya atendida solo vuelve a pendientes con faltas nuevas sin justificar o si el alumno baja del 85 %.

- Auditoría: filtros de cada pestaña dentro de la tarjeta de filtros y resumen en una sola línea con el contador (sin tarjeta "Resumen").

- Auditoría: animación de carga más corta; el esqueleto solo aparece si la carga tarda.

- Linea de tiempo con las justificaciones realizadas en el año. casos, etc.

- revisar que los alumnos citados existan en la base de datos

- Informe mensual: resumen del mes en PDF para la dirección (asistencia, atrasos, casos y citaciones).

- Vista previa de PDF en "Exportar" no se ve (la de la carta de citación sí).

- Bitácora del alumno: registrar en la ficha observaciones y entrevistas (fecha, quién, qué se conversó), además de los casos y citaciones.

- Alerta temprana de asistencia: avisar cuando un alumno baja (o está por bajar) del 85 % de asistencia, mínimo para la promoción, antes de que sea tarde.

- Alumnos: "Al día" respeta el período elegido. Con "Este mes" aparece quien no tiene nada sin justificar este mes, aunque le queden pendientes de meses anteriores; con "Año escolar", solo quien no tiene nada pendiente en todo el año.

- El aviso "Justificativo guardado · Siguiente alumno" ya no tapa el botón "Justificar": mientras ese botón está a la vista, los avisos suben justo encima de él.

- Alumnos: botón de flechas para ordenar por cantidad (mayor primero → menor primero → por curso). En "Todos" ordena por el total de pendientes; con un chip, solo por esa cantidad; se combina con el filtro de curso. Se mantiene al volver desde la ficha, y anterior/siguiente en la ficha sigue ese orden.

- Ficha del alumno: al entrar, solo quedan desplegados el mes actual y el anterior; los meses más antiguos aparecen cerrados (aunque tengan pendientes) para no llenar la pantalla con información vieja.

- Alumnos → "Este mes" no mostraba una falta sin justificar: el filtro estaba bien, pero el portal de prueba publica días que todavía no ocurren (hasta el 15-12) y la falta era del 11-12. Ahora no se guardan registros de días futuros (como con los feriados) y los que ya estaban se quitan al abrir la app; se descargan cuando llega el día.

- Evidencia del justificativo (OCR): al justificar se puede adjuntar una foto, PDF o captura (en el PC, un archivo o Ctrl+V; en el teléfono, tomar la foto o elegirla). El OCR corre en el PC, sin internet, y completa el tipo, las fechas (reposo de N días, rangos, fechas en palabras) y el médico, sin pisar lo que se cambió a mano, y avisa si el RUT del documento no es el del alumno. El documento se guarda cifrado; nunca se guarda el texto leído ni el diagnóstico. Las fotos se reducen y pierden la ubicación GPS. Botón "Buscar médico" que abre el buscador de la Superintendencia de Salud. En la ficha: clip en los días con documento y sección "Documentos adjuntos" (ver, eliminar, adjuntar a días ya justificados). Los documentos no van en los respaldos y no se borran al cerrar la app.

- Año escolar completo al iniciar: primero la sincronización de siempre (mes anterior y actual, atrasos y asistencia por clase de hoy) y luego, en segundo plano, los meses que faltan desde marzo, con el avance en la barra y la vista actualizada sola al terminar. Con el portal de prueba: fase 1 ≈ 5 s y fase 2 ≈ 8 s. (Se probó descargar con varias pestañas en paralelo y se descartó: con el portal actual era más lento, 11 s con 1 pestaña contra 15 s con 3.)

- Pruebas automáticas (back con node:test, front con Vitest) y CI/CD con GitHub Actions: pruebas en cada push y PR a main; en cada merge a main se publica el instalador de Windows como release vX.Y.Z. `npm run pack/dist` corre las pruebas antes de compilar. La base de datos se crea sola y el instalador ya no lleva ninguna.

- Acceso desde el teléfono por Cloudflare Tunnel (por defecto) con Red local como plan B, elegibles en Ajustes → Red y equipo. Login solo por QR de un solo uso; se apaga solo al cumplir el temporizador (4 h por defecto), a la hora de cierre (18:00 por defecto) o al cerrar la app, y siempre parte apagado.

- Poder mandar a imprimir los detalles del alumno directamente, ademas poder exportar como pdf.

- Mejorar la UI de Jusitificar. 

- Pantalla de carga antes de abrir la app. como demora un poco en cargar agregar una pantalla de carga similar a discord antes de inciar el sitema real ?

- Al iniciar con windows, luego de reiniciar al inciar por primera vez da error: No se pudo iniciar el servidor interno. 

- En alumnos al filtrar por "este mes" no deberian salir alumnos con justificaiones pendientes de otros meses. agregar filtro para ver todos aparte. 

- Vista tipo calendario en estudent detail. poder alternar entre vista lista, calendario 

- Extraer desde el portal institucional los bloques de clases. y usarlos para algo. 

- Acceso "Ver patrones" en la ficha del alumno: abre Auditoría → Alertas filtrado por su RUT, con todas las fechas descargadas y todas las alertas (pendientes y atendidas).

- Respaldo de información: "Respaldar información" / "Restaurar respaldo" en Ajustes (notas y estados de alertas + justificativos aprobados, en JSON). Atajo "Respaldar notas" en Auditoría. Respaldos automáticos al abrir y cerrar la app (últimos 7, en la carpeta de datos/respaldos).

- Dejar más explícita la asistencia y los atrasos de los estudiantes de la seccion de alumnos: ficha con resumen y pestañas Inasistencias/Atrasos; cada justificativo aplica solo a su tipo

- grafico de top curso, etc. 

- Añadir un usuario admin y su panel correspondiente

- Comprobar el fallback para iniciar sesión en el portal institucional

- Compatibilidad con Linux

- Creación de roles y lógica de permisos

- Arreglo de gráficos en el dashboard de inicio

- Página "Alumnos" funcionando (incluye filtros)

- Vista/menú para ingresar credenciales de la página institucional (ya no se usa el .env)

- Generar más datos de prueba en la página institucional de prueba

- Eliminar datos de alumnos al terminar el día (se eliminan al cerrar la app)

- Sincronizar al iniciar el programa o la sesión (proceso semiautomático)

- Dejar de mostrar el skeleton cuando no hay datos (parece que está cargando algo)

- Añadir seccion de ajustes: alternar modo headless playwright (solo admin), alternar servidor web para smartphone (no mostrar en vista pequeña para evitar cortar la conexion por accidente)

- Animación de carga al importar datos de alumnos

- El token de sesión guarda el nombre del usuario, no su id. Ver auth.js:25 y sesion.js:9.

- Arreglar seccion de sincronizacion de inicio.

- Probar más paletas de colores

- Añadir sección de ajustes: paleta de colores, tamaño de texto, modo claro/oscuro, personalización

- Añadir efecto hover en los botones para seleccionar secciones. (inicio, auditar, alumnos, etc.)

- Importar y exportar asistencia como Excel

- Aumentado el rango de sincronizacion por defecto. ultimos 2 meses. al consultar datos fuera de rango intenta una sincronizacion nueva. 

- En auditoria enfocarse en la idea de poder detectar patrones de inasistencia y jusitificaciones. ej: alumno falta siempre el mismo dia, alumno falta mucho, razon multiples certificados medicos. asi poder iniciar alertas en casos especificos y hacer llamados de atención. 

- Seccion de Graficos (barras, torta, etc.)

- eliminar hoy, ayer, semana de pestaña auditoria

- Búsqueda por nombre, RUT o curso en Auditar (A quién citar, Alertas y Comparar cursos), con contador y "Limpiar filtros"; en Alertas, filtros por patrón y severidad

- Importar y exportar atrasos como Excel

- en ves de sincronizar solo 2 meses, ver la forma de sincronizar el año escolar completo. para asi poder generar el porcentaje de asistencia anual en los archivos excel y  graficos.

- aparte de mostrat top 5 atrasos. mostrar top 5 de inasistencias. 

- revisar que las consultas sql sean statements para evitar la inyeccion sql.

- mostrar porcentaje de asistencia anual y mensual por alumno.

## Descartado / pendiente

- Poder buscar la asistencia en un rango de fecha personalizado. por ejemplo ver si un alumno estubo presente en un mes especifico o semana especifica.? algo innesesario se puede llegar a lo mismo desde student detail. 

- modificar los campos de fecha personalizada para que muestren solo los meses disponibles? 

- Al no tener usuario creado en la bd. mostar crear usuario primero al abrir el programa.

- Sincronizacion asincrona. luego de probar el tiempo es practicamente el mismo.

- Eliminación automática anual de los documentos adjuntos (opcional): por ahora se borran a mano desde la ficha. Evaluar si conviene borrarlos al cerrar el año escolar o dejarlos hasta que el colegio decida.

- Mapa visual interactivo con burbujas que agrupe estudiantes y cursos. y cresca segun la cantidad de faltas e inasistencias acumuladas.

- Ayuda de IA para redactar. (PII Masking) "Redacta una citación formal y empática para el apoderado de [ALUMNO_1] del curso [CURSO_1] debido a 4 atrasos injustificados esta semana." y devuele algo similar. "Estimado/a [APODERADO_1], junto con saludar, le informamos que su pupilo/a [ALUMNO_1]..."
