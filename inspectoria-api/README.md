# inspectoria-api

Servidor Express que lee `data/inspectoria.sqlite` y entrega los datos a la página `public/index.html`. También incluye un panel local de administración en desarrollo.

## Uso
```
npm install
npm start          # http://127.0.0.1:3000
```
Requiere Node 22.13 o superior (usa `node:sqlite`, sin dependencias nativas). Variables opcionales: `PORT`, `HOST`, `DB_FILE`.

Usuario de prueba: `inspector` / `inspectoria`.

## Panel de datos

Con el servidor iniciado, abrir [http://127.0.0.1:3000/panel.html](http://127.0.0.1:3000/panel.html).

- **Pasar lista**: un curso en un día, con botones P / T / A / – que guardan al instante (con T se edita la hora de llegada y el justificado). Incluye «Todos presentes», «Generar este día» y «Limpiar día».
- **Grilla mensual**: curso × días del mes; un clic cambia P → T → A → vacío; Shift + clic abre el detalle (retiro, reingreso).
- **Registros por día**, **Resumen por mes** y **Coherencia**: revisión y edición completa de un día-alumno.
- **Generar datos** (`generador.js`):
  - *Completar o continuar*: genera todos los días lectivos de un rango sin huecos (modo rellenar no toca lo existente; modo reemplazar regenera el rango).
  - *Regenerar todo desde cero*: borra alumnos y actividad, crea cursos completos (~32 alumnos con RUT válido), agrega las vacaciones de invierno a `feriados` y genera el año. Antes guarda un respaldo en `data/backups/`.
  - Modelo: perfiles por alumno (regular, irregular, crónico, crítico, atrasador) derivados del RUT; ausencias en episodios de 1 a 5 días con enfriamiento; más ausencias en invierno, lunes, viernes y días puente; brotes por curso; días difíciles con más atrasos. Niveles: normal ≈ 93 %, alta ≈ 89 %, muy alta ≈ 86 % de asistencia.

Las ediciones del panel no cambian la estructura de `index.html` ni de `/api/*`: solo los datos.

El panel no tiene autenticación y está destinado únicamente a pruebas.

## Rutas (solo lectura)
| Ruta | Contenido |
|---|---|
| `GET /api/base` | `hoy`, `cursos`, `feriados`, `alumnos` |
| `GET /api/asistencia` | `[rut, fecha, estado]` por alumno y día (P, A o T) |
| `GET /api/atrasos` | `rut, fecha, hora, just` |
| `GET /api/retiros` | `rut, fecha, hora, quien, motivo` |
| `GET /api/reingresos` | `rut, fecha, hora, motivo` |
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
