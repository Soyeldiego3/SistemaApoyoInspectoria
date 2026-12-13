# SistemaApoyoInspectoria

[![CI](https://github.com/Soyeldiego3/SistemaApoyoInspectoria/actions/workflows/ci.yml/badge.svg)](https://github.com/Soyeldiego3/SistemaApoyoInspectoria/actions/workflows/ci.yml)
[![Release](https://github.com/Soyeldiego3/SistemaApoyoInspectoria/actions/workflows/release.yml/badge.svg)](https://github.com/Soyeldiego3/SistemaApoyoInspectoria/actions/workflows/release.yml)
[![Última versión](https://img.shields.io/github/v/release/Soyeldiego3/SistemaApoyoInspectoria)](https://github.com/Soyeldiego3/SistemaApoyoInspectoria/releases/latest)

Sistema de Apoyo para la auditoría y registro de justificaciones para la asistencia de los alumnos.

![Vista Demo del Proyecto](./demos/demo_white.png)

![Vista Demo Graficos](./demos//graphics_black.png)

| Carpeta | Contenido |
|---|---|
| `inspectoria-back/` | API (Node, Express, SQLite, [Playwright](https://github.com/microsoft/playwright)) |
| `inspectoria-front/` | Interfaz (React + Vite) |
| `desktop/` | App de escritorio (Electron) donde empaqueta las dos anteriores |

## Descargar

El instalador de Windows de cada versión está en [Releases](https://github.com/Soyeldiego3/SistemaApoyoInspectoria/releases/latest).

### Pruebas
```bash
cd inspectoria-back && npm test
cd inspectoria-front && npm test
cd desktop && npm test 
```

## Crear el instalador

```bash
cd desktop
npm install
npm run dist
```

Primero corren las pruebas; si alguna falla, no se compila. El instalador queda en `desktop/release/Apoyo Inspectoria Setup X.Y.Z.exe`.
