import sharp from 'sharp';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { uploadToS3, PRIVATE_BUCKET_NAME } from './s3Service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// La carpeta privada estará un nivel arriba de 'services'
const privateUploadsDir = path.join(__dirname, 'private_uploads');

const watermarkText = 'SOLO PARA USO EN SENN FIX';

async function watermarkAndSave(fileBuffer, filenamePrefix) {
  const filename = `${filenamePrefix}-${Date.now()}.webp`;
  const outputPath = path.join(privateUploadsDir, filename);

  const image = sharp(fileBuffer);
  const metadata = await image.metadata();

  let targetWidth = metadata.width || 800;
  let targetHeight = metadata.height || 600;

  if (targetWidth > 800) {
    targetHeight = Math.round(targetHeight * (800 / targetWidth));
    targetWidth = 800;
  }

  // SVG para la marca de agua: texto rotado y semitransparente adaptado a la imagen
  const svgWatermark = `
    <svg width="${targetWidth}" height="${targetHeight}">
      <style>
      .title { fill: rgba(255, 255, 255, 0.4); font-size: ${Math.max(16, Math.round(targetWidth / 25))}px; font-family: Arial, sans-serif; font-weight: bold; text-transform: uppercase; }
      </style>
      <text x="50%" y="50%" text-anchor="middle" transform="rotate(-30 ${targetWidth / 2},${targetHeight / 2})" class="title">${watermarkText}</text>
    </svg>
  `;
  const svgBuffer = Buffer.from(svgWatermark);

  const outputBuffer = await image
    .resize({ width: 800, withoutEnlargement: true }) // Redimensiona sin agrandar
    .webp({ quality: 80 }) // Convierte a WebP para optimizar
    .composite([{ input: svgBuffer, gravity: 'center' }]) // Aplica la marca de agua
    .toBuffer();

  // 1. Subir a S3 si está configurado
  if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    try {
      await uploadToS3(outputBuffer, filename, 'image/webp', PRIVATE_BUCKET_NAME);
    } catch (err) {
      console.warn('Advertencia: Falló subida a S3 de marca de agua, continuando localmente:', err.message);
    }
  } else {
    console.log('AWS S3/R2 no configurado, guardando imagen con marca de agua localmente.');
  }

  // 2. Escribir localmente para compatibilidad local
  try {
    if (!fs.existsSync(privateUploadsDir)) {
      fs.mkdirSync(privateUploadsDir, { recursive: true });
    }
    await fs.promises.writeFile(outputPath, outputBuffer);
  } catch (err) {
    console.warn('Advertencia: No se pudo guardar imagen localmente con marca de agua:', err.message);
  }

  return `private_uploads/${filename}`;
}

// Fotos públicas (trabajos, perfiles, reseñas): nadie las muestra a más de ~1280 px, así que se guardan
// reducidas y en WebP. Respeta la orientación de la cámara (EXIF) y descarta los metadatos, incluida la ubicación GPS.
// Si el archivo no es una imagen que sharp entienda, se devuelve tal cual.
const MAX_PUBLIC_SIDE = 1280;
async function shrinkPublicImage(buffer, mimetype) {
  if (!/^image\/(jpeg|png|webp|heic|heif|avif|tiff)$/i.test(mimetype || '')) return null;
  try {
    const out = await sharp(buffer)
      .rotate()
      .resize({ width: MAX_PUBLIC_SIDE, height: MAX_PUBLIC_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    return { buffer: out, ext: '.webp', mimetype: 'image/webp' };
  } catch (err) {
    console.warn('No se pudo reducir la imagen, se guarda la original:', err.message);
    return null;
  }
}

export { watermarkAndSave, shrinkPublicImage, MAX_PUBLIC_SIDE };