# inspectoria-api

Servidor Express que lee `data/inspectoria.sqlite` y entrega los datos a la página `public/index.html`. También incluye un panel de datos (`panel.html`) para generar y editar los datos, con el mismo login.

## Uso
```
npm install
npm start          # http://localhost:8080
```
Requiere Node 22.13 o superior (usa `node:sqlite`, sin dependencias nativas).

### Variables de entorno (todas opcionales)
| Variable | Por defecto | Uso |
|---|---|---|
| `PORT` | `8080` | Puerto |
| `HOST` | `0.0.0.0` | Interfaz donde escucha |
| `DB_FILE` | `data/inspectoria.sqlite` | Base de datos |
| `PORTAL_USUARIO` | `inspector` | Usuario del login (no distingue mayúsculas) |
| `PORTAL_CLAVE` | `inspectoria` | Contraseña del login (**defínela en el servidor público**) |

Usuario de prueba en local: `inspector` / `inspectoria`. Si el servidor arranca sin `PORTAL_CLAVE`, lo avisa en el log.

## Login y sesión
- La página envía usuario y clave a `POST /api/login`. Si son correctos, el servidor crea una sesión en memoria y devuelve la cookie `sesion` (HttpOnly, SameSite=Lax).
- La sesión dura **8 horas como máximo** o **30 minutos sin uso** (cada petición renueva el uso). Al recargar la página con una sesión válida se entra directo.
- Todas las rutas `/api/*` (salvo login y logout) exigen sesión; sin ella responden `401 {"error":"Sesión expirada"}` y la página vuelve al login con «Tu sesión expiró».
- Máximo 5 intentos fallidos por minuto por IP; después responde `429`.
- Las sesiones viven en memoria: al reiniciar el servidor todos deben ingresar de nuevo.

## Panel de datos

Abre `/panel.html` (por ejemplo `http://50.19.6.170:8080/panel.html`) o usa el enlace «Panel de datos» del menú lateral. Si no has iniciado sesión, te lleva al login y, al ingresar, vuelve al panel. Si la sesión vence mientras lo usas, pasa lo mismo. La API del panel (`/admin/api/*`) responde 401 sin sesión.

- **Pasar lista**: un curso en un día, con botones P / T / A / – que guardan al instante (con T se edita la hora de llegada y el justificado). Incluye «Todos presentes», «Generar este día» y «Limpiar día».
- **Grilla mensual**: curso × días del mes; un clic cambia P → T → A → vacío; Shift + clic abre el detalle (retiro, reingreso).
- **Registros por día**, **Resumen por mes** y **Coherencia**: revisión y edición completa de un día-alumno.
- **Generar datos** (`generador.js`):
  - *Completar o continuar*: genera todos los días lectivos de un rango sin huecos (modo rellenar no toca lo existente; modo reemplazar regenera el rango).
  - *Regenerar todo desde cero*: borra alumnos y actividad, crea cursos completos (~32 alumnos con RUT válido), agrega las vacaciones de invierno a `feriados` y genera el año. Antes guarda un respaldo en `data/backups/`.
  - Modelo: perfiles por alumno (excelente, regular, irregular, crónico, crítico, atrasador) derivados del RUT; ausencias en episodios de 1 a 5 días con enfriamiento; más ausencias en invierno, lunes, viernes y días puente; brotes por curso; días difíciles con más atrasos. Niveles: **baja ≈ 97 % (por defecto)**, normal ≈ 93 % (como un colegio real), alta ≈ 89 % y muy alta ≈ 87 % de asistencia. Hay ~15 % de alumnos excelentes; las rachas de 3 o más faltas se concentran en crónico y crítico. *Regenerar todo* agrega por defecto dos semanas de vacaciones de invierno (2026, RM: 22 de junio al 3 de julio).
  - *Máximo de faltas por alumno al año* (10 por defecto, vacío = sin tope, sirve con cualquier nivel): cada alumno queda con el tope, tope − 1 o tope − 2 faltas como máximo, contando las que ya tiene guardadas ese año. Se quitan primero los episodios más largos. Con «baja» y tope 10 (año completo): mediana de 4 a 5 faltas, ~50 % con 0 a 4, mínimo ≈ 94,6 %, atrasos ≈ 5 por alumno. Las faltas puestas a mano no tienen tope; sirven para armar los casos problemáticos.
  - *Dejar listos los meses anteriores* (marcado por defecto): los atrasos anteriores al corte quedan justificados, también los que ya existían. El corte deja sin tocar los últimos N meses contando el de «hasta» (por defecto 2: con hasta en diciembre, noviembre y diciembre quedan con atrasos sin justificar). Las inasistencias se justifican en el Sistema de Apoyo.
  - *Variaciones por bloque* (marcado por defecto): algunos alumnos presentes faltan a un periodo de clase (sobre todo en la tarde); se guardan en la tabla `bloques` (periodo 1 a 13). En «Asistencia por clase», además, los retiros, reingresos y atrasos largos se reflejan en los bloques que corresponden.
  - *Observaciones* (cantidad; por defecto «Normal»): anotaciones, citaciones y entrevistas en la tabla `observaciones`. En un año completo, por curso: «Pocas» ≈ 4 (≈ 91 % de los alumnos sin ninguna, máximo 3 por alumno), «Normal» ≈ 17 (≈ 77 % sin ninguna, máximo 5) y «Muchas» ≈ 48 (≈ 58 % sin ninguna, máximo 8). «No generar» no crea ninguna. Caen en días en que el alumno estuvo presente; con «Dejar listos», las anteriores al corte quedan cerradas y revisadas.

Las ediciones del panel no cambian la estructura de `index.html` ni de `/api/*`: solo los datos.

El panel puede borrar y regenerar todos los datos, y cualquiera que conozca la clave puede usarlo: en el servidor público no dejes la clave de prueba (ver «Despliegue en AWS»).

## Rutas
### Sesión
| Ruta | Contenido |
|---|---|
| `POST /api/login` | `{usuario, clave}` → 204 + cookie `sesion`; 401 si no coinciden; 429 tras 5 fallos en un minuto |
| `POST /api/logout` | Cierra la sesión y borra la cookie (204) |
| `GET /api/sesion` | 204 si la sesión es válida, 401 si no |

### Datos (solo lectura, requieren sesión)
| Ruta | Contenido |
|---|---|
| `GET /api/base` | `hoy`, `cursos`, `feriados`, `alumnos` |
| `GET /api/asistencia` | `[rut, fecha, estado]` por alumno y día (P, A o T) |
| `GET /api/atrasos` | `rut, fecha, hora, just` |
| `GET /api/retiros` | `rut, fecha, hora, quien, motivo` |
| `GET /api/reingresos` | `rut, fecha, hora, motivo` |
| `GET /api/bloques` | `[rut, fecha, bloque, estado]` (excepciones por periodo de clase, 1 a 13; la tabla se crea al iniciar el servidor y, si tenía el esquema antiguo de 5 bloques, se migra con respaldo) |

### Observaciones (requieren sesión; vista «Libro de clases › Observaciones»)
La tabla `observaciones` se crea al iniciar el servidor (`observaciones-routes.js`). Es independiente de la asistencia: no está en `ACT` ni la tocan «Registros por día», pasar lista ni la grilla.

| Ruta | Contenido |
|---|---|
| `GET /api/observaciones` | `id, rut, alumno, curso, fecha, fecha_ingreso, ingresada_por, asignatura, tipo, observacion, etapa, revisado` (más recientes primero) |
| `POST /api/observaciones` | Crear: `{rut, fecha, ingresada_por, asignatura, tipo, observacion, etapa, revisado}`. La fecha debe ser un día de clases y no futura; `fecha_ingreso` la pone el servidor (hora de Chile) |
| `PUT /api/observaciones/:id` | Editar los mismos campos (la fecha de ingreso no cambia) |
| `PATCH /api/observaciones/revisado` | `{ids, revisado}`: marcar una o varias |
| `DELETE /api/observaciones/:id` | Eliminar |

Tipos: ANOTACIÓN NEGATIVA, ANOTACIÓN POSITIVA, OBSERVACIÓN GENERAL, CITACIÓN APODERADO, ENTREVISTA ESTUDIANTE, ENTREVISTA APODERADO. Etapas: Ingreso, En seguimiento, Cerrada. La asignatura es texto libre.

### Panel (requieren sesión)
| Ruta | Contenido |
|---|---|
| `GET /admin/api/tablas` | Tablas administrables y conteo de filas |
| `GET /admin/api/tablas/:tabla/esquema` | Columnas y claves foráneas de una tabla |
| `GET /admin/api/tablas/:tabla?page=&limit=&q=&orden=&dir=` | Listado paginado, búsqueda y orden |
| `POST /admin/api/tablas/:tabla` | Crear un registro |
| `PUT /admin/api/tablas/:tabla` | Editar un registro usando su PK |
| `DELETE /admin/api/tablas/:tabla` | Eliminar un registro usando su PK |
| `POST /admin/api/tablas/:tabla/eliminar-multiple` | Eliminar varias filas seleccionadas |
| `GET /admin/api/lista?curso=&fecha=` | Alumnos de un curso con su día completo |
| `GET /admin/api/grilla?curso=&mes=AAAA-MM` | Estados de un curso en un mes |
| `PATCH /admin/api/registros/estado` | Cambiar el estado de un día manteniendo la coherencia |
| `POST /admin/api/registros/lote` | Curso y día: `presentes`, `generar` o `limpiar` |
| `POST /admin/api/generar-escenario` | Generar un rango (`modo`: `rellenar` o `reemplazar`) |
| `POST /admin/api/regenerar-todo` | Borrar y regenerar alumnos y el año (requiere `confirmar: "REGENERAR"`) |
| `GET /admin/api/estadisticas?desde=&hasta=` | Promedio, tramos, racha máxima y huecos |
| `POST /admin/api/tablas/:tabla/importar-csv` | Importar CSV con encabezados de columnas |

Abrir `public/index.html` con doble clic no funciona: la página necesita el servidor para obtener los datos.

Para cargar datos externos (Mockaroo u otro), exporta un CSV con encabezados iguales a las columnas de la tabla y usa «Importar CSV» en la vista de la tabla.

## Despliegue en AWS (EC2)
El servidor corre con pm2 (`pm2 start server.js --name "inspectoria-api"`).

**La primera vez** (o para cambiar la clave), define tu clave y guárdala en pm2:
```
cd inspectoria-api
git pull
PORTAL_CLAVE='tu-clave' pm2 restart inspectoria-api --update-env
pm2 save
```
**Las siguientes actualizaciones**: pm2 recuerda la clave.
```
cd inspectoria-api
git pull
pm2 restart inspectoria-api
```
Al reiniciar se cierran todas las sesiones. El sistema de inspectoría que descarga los datos debe usar la misma clave al sincronizar.
