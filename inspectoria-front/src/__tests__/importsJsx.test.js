// Cada <Componente> usado en un .jsx tiene que estar importado o declarado en ese archivo.
// Por qué: al resolver un conflicto de merge se borró el import de SelectorFecha en
// Ajustes → Año escolar. El build y las demás pruebas pasaron igual (Vite no revisa nombres sin
// definir) y el error recién apareció al abrir la pantalla: "SelectorFecha is not defined".
import { describe, expect, it } from 'vitest';

const archivos = import.meta.glob(['../**/*.jsx', '!../__tests__/**'], { query: '?raw', import: 'default', eager: true });

const sinComentarios = (texto) => texto
  .replace(/\/\*[\s\S]*?\*\//g, '') // bloque, incluye {/* … */} de JSX
  .replace(/(^|[^:\\])\/\/.*$/gm, '$1'); // de línea (sin tocar las URL "https://")

// Nombres que el archivo trae o define: imports, declaraciones y renombres al desestructurar.
function nombresDeclarados(texto) {
  const nombres = new Set();
  const agregar = (trozo) => {
    for (const [n] of trozo.matchAll(/[A-Za-z_$][\w$]*/g)) if (n !== 'as') nombres.add(n);
  };
  for (const [, clausula] of texto.matchAll(/import\s+([\s\S]*?)\s+from\s+['"]/g)) agregar(clausula);
  for (const [, n] of texto.matchAll(/\b(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) nombres.add(n);
  for (const [, lista] of texto.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}\s*=/g)) agregar(lista);
  for (const [, lista] of texto.matchAll(/\(\s*\{([^}]*)\}\s*[,)=]/g)) agregar(lista); // ({ id, Icono }) => …
  for (const [, n] of texto.matchAll(/[\w$]+\s*:\s*([A-Z][\w$]*)\s*(?=[,}=])/g)) nombres.add(n); // { icono: Icono }
  return nombres;
}

// Etiquetas JSX de componentes (<Foo …>, <Foo.Bar …> → Foo); las de HTML van en minúscula.
const componentesUsados = (texto) => new Set([...texto.matchAll(/<([A-Z][\w$]*)(?=[\s/>.])/g)].map(([, n]) => n));

describe('componentes JSX', () => {
  it('se leyeron los .jsx de src/', () => {
    expect(Object.keys(archivos).length).toBeGreaterThan(50);
  });

  it('cada <Componente> está importado o declarado en su archivo', () => {
    const faltantes = [];
    for (const [ruta, crudo] of Object.entries(archivos)) {
      const texto = sinComentarios(crudo);
      const declarados = nombresDeclarados(texto);
      const sinImport = [...componentesUsados(texto)].filter((n) => !declarados.has(n));
      if (sinImport.length) faltantes.push(`${ruta.replace(/^\.\.\//, '')}: ${sinImport.join(', ')}`);
    }
    expect(faltantes).toEqual([]);
  });
});
