# API Extractor de Asistencia (Playwright)

Esta API automatiza el login, la navegación y la extracción de planillas de asistencia en Excel usando Playwright y Node.js. Recibe un curso y un mes, descarga el reporte correspondiente, lo procesa usando `xlsx` y lo prepara para la base de datos.

## Instalación

1. Clona el repositorio.

2. Instala las dependencias:
   ```bash
   npm install
   ```
   No hace falta instalar navegadores de Playwright: en Windows se usa Microsoft Edge del sistema y, si no está, Firefox.

3. Inicia el servidor (http://127.0.0.1:3005):
   ```bash
   npm run dev     # se reinicia solo al guardar cambios
   npm start
   ```

## Base de datos

No hay que crearla a mano: si `data/inspectoria.db` no existe, el servidor la crea al arrancar, con todas las tablas. Esa carpeta no se sube al repositorio y nunca se incluye en el instalador.

## Crear usuarios

La primera vez que se abre la app, en el PC, aparece el formulario para crear la cuenta administradora. También se puede hacer desde la terminal, dentro de `inspectoria-back/`:
```bash
npm run usuario -- crear <usuario>
npm run usuario -- listar
```

## Pruebas

```bash
npm test
```
Usan una carpeta de datos temporal y vacía, así que nunca tocan los datos reales. Las mismas pruebas corren en GitHub Actions en cada push y pull request.

## Ver el navegador mientras sincroniza

En la app: Ajustes → Sincronización → "Mostrar navegador". Esta opción solo la ve el administrador. Sirve para depurar el extractor.
