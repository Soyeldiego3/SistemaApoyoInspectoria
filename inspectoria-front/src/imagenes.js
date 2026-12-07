// Prepara una foto antes de subirla como documento adjunto: la redibuja en un canvas (máximo
// 2000 px por lado, JPEG 0,85). Así pesa ~1 MB en vez de 5-10 MB y se pierden los metadatos EXIF,
// incluida la ubicación GPS de la foto del teléfono. Los PDF pasan tal cual.
export const LADO_MAXIMO = 2000;
const CALIDAD = 0.85;

// Tamaño final para un lado máximo, manteniendo la proporción
export function medidasReducidas(ancho, alto, maximo = LADO_MAXIMO) {
  const escala = Math.min(1, maximo / Math.max(ancho, alto));
  return { ancho: Math.round(ancho * escala), alto: Math.round(alto * escala) };
}

const nombreJpg = (nombre) => `${(nombre || 'foto').replace(/\.[^.]+$/, '') || 'foto'}.jpg`;

async function cargarImagen(archivo) {
  // createImageBitmap respeta la orientación EXIF (foto de teléfono girada)
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(archivo, { imageOrientation: 'from-image' });
    } catch { /* algunos navegadores no aceptan la opción: se usa <img> */ }
  }
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// archivo: File o Blob → { blob, nombre, esPdf }
export async function prepararArchivo(archivo, nombre = archivo?.name) {
  if (archivo.type === 'application/pdf') return { blob: archivo, nombre: nombre || 'documento.pdf', esPdf: true };
  if (!archivo.type.startsWith('image/')) {
    throw new Error('Solo se aceptan fotos (JPG, PNG o WebP) y documentos PDF.');
  }
  let imagen;
  try {
    imagen = await cargarImagen(archivo);
  } catch {
    throw new Error('No se pudo abrir la imagen. Prueba con una foto JPG o PNG.');
  }
  const { ancho, alto } = medidasReducidas(imagen.width, imagen.height);
  const canvas = document.createElement('canvas');
  canvas.width = ancho;
  canvas.height = alto;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // fondo blanco para PNG con transparencia (capturas)
  ctx.fillRect(0, 0, ancho, alto);
  ctx.drawImage(imagen, 0, 0, ancho, alto);
  imagen.close?.();
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo preparar la imagen.'))), 'image/jpeg', CALIDAD);
  });
  return { blob, nombre: nombreJpg(nombre), esPdf: false };
}
