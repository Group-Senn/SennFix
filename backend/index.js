import express from 'express';
import cors from 'cors';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import 'dotenv/config';
import db from './db.js';
import { watermarkAndSave, shrinkPublicImage } from './imageService.js';
import { containsBlacklistedWords, validatePassword, validateBirthDate, blacklistError } from './validationService.js';
import { startGoldSealCron } from './cronService.js';
import { fileURLToPath } from 'url';
import rateLimit from 'express-rate-limit';
import { sanitizeMiddleware } from './sanitizeService.js';
import { createPhoneVerification, ensurePhoneVerificationSchema, normalizeBolivianPhone, isPhoneVerificationRequired } from './phoneVerificationService.js';

// --- Auth Constants ---
// El secreto es obligatorio: sin él cualquiera podría firmar tokens de administrador.
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET no está definido o es demasiado corto (mínimo 32 caracteres). Configúralo en .env / Render.');
  process.exit(1);
}
// Secreto separado para los enlaces temporales a documentos privados (no sirve como token de sesión)
const FILE_TOKEN_SECRET = `${JWT_SECRET}:private-file`;

const app = express();
const port = process.env.PORT || 3000;

// Render / Vercel están detrás de un proxy: sin esto todos los usuarios comparten la misma IP en el rate limit
app.set('trust proxy', 1);

// Rate limiting configuration
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 1000, // Holgado: el chat (cada 3 s) y las notificaciones (cada 8 s) ya suman ~400 peticiones en 15 min
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Demasiadas solicitudes desde esta IP, por favor intente de nuevo más tarde.' }
});

// Límites estrictos para endpoints sensibles (fuerza bruta / abuso de envíos)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Demasiados intentos de inicio de sesión. Intenta de nuevo en 15 minutos.' }
});
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Demasiados registros desde esta IP. Intenta más tarde.' }
});
const otpSendLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Demasiados códigos solicitados desde esta IP. Intenta más tarde.' }
});
const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Demasiados intentos de verificación. Intenta más tarde.' }
});

// CORS: orígenes permitidos separados por comas en CORS_ORIGINS (ej: https://sennfix.com,https://senn-fix.vercel.app)
const DEFAULT_CORS_ORIGINS = [
  'http://localhost:5173', 'http://localhost:4173', 'http://127.0.0.1:5173',
  'capacitor://localhost', 'http://localhost', 'https://localhost' // App Android/iOS (Capacitor)
];
const corsOrigins = process.env.CORS_ORIGINS
  ? [...DEFAULT_CORS_ORIGINS, ...process.env.CORS_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)]
  : null;
if (!corsOrigins) {
  console.warn('ADVERTENCIA: CORS_ORIGINS no está definido; se aceptan peticiones de cualquier origen.');
}

// Middlewares
app.use(cors({ origin: corsOrigins || true }));
app.use(express.json());
app.use('/api/', apiLimiter);
app.use(sanitizeMiddleware);

// --- Health check (sin exponer detalles internos) ---
app.get('/api/db-test', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'success' });
  } catch (error) {
    console.error('Health check de base de datos falló:', error);
    res.status(500).json({ status: 'error' });
  }
});

// --- Verificación de celular por WhatsApp ---
const phoneVerification = createPhoneVerification(JWT_SECRET);
app.post('/api/phone/send-code', otpSendLimiter, phoneVerification.sendCode);
app.post('/api/phone/verify-code', otpVerifyLimiter, phoneVerification.verifyCode);

// --- Configuración para subida de archivos ---

// Definir el directorio actual
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Crear el directorio 'uploads' si no existe
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Crear el directorio 'private_uploads' si no existe (fuera del acceso público)
const privateUploadsDir = path.join(__dirname, 'private_uploads');
if (!fs.existsSync(privateUploadsDir)) {
  fs.mkdirSync(privateUploadsDir, { recursive: true });
}

// Configuración de Multer para guardar archivos en memoria para poder procesarlos
const storage = multer.memoryStorage();
const multerUpload = multer({
  storage: storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 6 } // Máx. 10 MB por archivo (evita agotar la memoria del servidor)
});
// Los formularios con archivos se leen recién aquí (después del saneado global): se sanean de nuevo
const upload = {
  single: (...args) => [multerUpload.single(...args), sanitizeMiddleware],
  fields: (...args) => [multerUpload.fields(...args), sanitizeMiddleware],
};
import { uploadToS3, deleteFromS3, getFromS3, BUCKET_NAME, PRIVATE_BUCKET_NAME } from './s3Service.js';

// Wrappers para manejo persistente de imágenes/documentos en S3
async function saveUploadedFile(file, prefix, isPrivate = false) {
  // Las imágenes públicas se guardan reducidas; los documentos privados (C.I., permisos) quedan intactos
  const shrunk = isPrivate ? null : await shrinkPublicImage(file.buffer, file.mimetype);
  if (shrunk) file = { ...file, buffer: shrunk.buffer, mimetype: shrunk.mimetype };
  const filename = `${prefix}-${Date.now()}${shrunk ? shrunk.ext : path.extname(file.originalname)}`;
  
  // 1. Subir a S3/R2 si está configurado
  if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    try {
      const bucket = isPrivate ? PRIVATE_BUCKET_NAME : BUCKET_NAME;
      await uploadToS3(file.buffer, filename, file.mimetype, bucket);
    } catch (err) {
      console.warn('Advertencia: Falló subida a S3, continuando localmente:', err.message);
    }
  } else {
    console.log('AWS S3/R2 no configurado, guardando únicamente de forma local.');
  }
  
  // 2. Escribir localmente para desarrollo
  const targetDir = isPrivate ? privateUploadsDir : uploadsDir;
  try {
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    await fs.promises.writeFile(path.join(targetDir, filename), file.buffer);
  } catch (err) {
    console.warn('Advertencia: No se pudo guardar archivo localmente:', err.message);
  }
  
  const targetFolder = isPrivate ? 'private_uploads' : 'uploads';
  return `${targetFolder}/${filename}`;
}

async function deleteUploadedFile(relativeUrl) {
  if (!relativeUrl) return;
  const filename = path.basename(relativeUrl);
  const isPrivate = relativeUrl.startsWith('private_uploads');

  // 1. Eliminar de S3/R2
  try {
    const bucket = isPrivate ? PRIVATE_BUCKET_NAME : BUCKET_NAME;
    await deleteFromS3(filename, bucket);
  } catch (err) {
    console.warn('Advertencia: No se pudo eliminar de S3:', err.message);
  }
  const targetDir = isPrivate ? privateUploadsDir : uploadsDir;
  const localPath = path.join(targetDir, filename);
  try {
    if (fs.existsSync(localPath)) {
      await fs.promises.unlink(localPath);
    }
  } catch (err) {
    console.warn('Advertencia: No se pudo eliminar archivo local:', err.message);
  }
}

// Servir archivos desde S3/R2 con fallback local
app.get('/uploads/:filename', async (req, res) => {
  const { filename } = req.params;
  const safeFilename = path.basename(filename);

  // Carnets, permisos y certificados solo se sirven por /private_uploads (requiere admin)
  if (/^(ci-front|ci-back|permit|felcc-rejap|academic)-/.test(safeFilename)) {
    return res.status(404).json({ message: 'Archivo no encontrado.' });
  }

  try {
    const stream = await getFromS3(safeFilename, BUCKET_NAME);
    res.setHeader('Content-Type', stream.ContentType || 'image/jpeg');
    if (stream.Body && typeof stream.Body.pipe === 'function') {
      stream.Body.pipe(res);
    } else {
      const chunks = [];
      for await (const chunk of stream.Body) {
        chunks.push(chunk);
      }
      res.send(Buffer.concat(chunks));
    }
  } catch (s3Error) {
    const filePath = path.join(uploadsDir, safeFilename);
    if (fs.existsSync(filePath)) {
      res.sendFile(filePath);
    } else if (process.env.ASSETS_FALLBACK_URL && process.env.NODE_ENV !== 'production') {
      // Solo desarrollo: las fotos públicas que existen en producción pero no en este equipo se piden allá
      res.redirect(`${process.env.ASSETS_FALLBACK_URL}/uploads/${encodeURIComponent(safeFilename)}`);
    } else {
      res.status(404).json({ message: 'Archivo no encontrado.' });
    }
  }
});

// --- Auth Middleware ---
// Verifica el token y que la cuenta siga activa: una suspensión corta el acceso al instante,
// sin esperar a que venza el token (7 días). Devuelve el usuario o null si ya respondió con error.
async function authenticate(req, res) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ message: 'Acceso denegado. No se proporcionó token.' });
    return null;
  }

  let decoded;
  try {
    decoded = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
  } catch (error) {
    res.status(401).json({ message: 'Token inválido o expirado.' });
    return null;
  }

  try {
    const { rows: [account] } = await db.query('SELECT account_status FROM users WHERE id = $1', [decoded.id]);
    if (!account || account.account_status !== 'active') {
      res.status(403).json({ code: 'ACCOUNT_INACTIVE', message: 'Tu cuenta no está activa. Contacta a soporte.' });
      return null;
    }
  } catch (error) {
    console.error('Error al verificar el estado de la cuenta:', error);
    res.status(500).json({ message: 'Error en el servidor.' });
    return null;
  }
  return decoded;
}

const authMiddleware = async (req, res, next) => {
  const user = await authenticate(req, res);
  if (!user) return;
  req.user = user; // Añade la info del usuario al request
  next();
};

// --- Admin Middleware ---
const adminMiddleware = async (req, res, next) => {
  const user = await authenticate(req, res);
  if (!user) return;
  req.user = user; // Añade la info del usuario al request

  // Verificación de rol de administrador
  if (req.user.user_type !== 'admin') {
    return res.status(403).json({ message: 'Acceso denegado. Se requieren permisos de administrador.' });
  }

  next();
};
// --- Admin Notification Function ---
/**
 * Simula el envío de una alerta a los administradores.
 * En una aplicación real, esto se integraría con un servicio de email (Nodemailer),
 * SMS (Twilio), o un webhook para Slack/Discord.
 * @param {string} type - Tipo de alerta (ej: 'dispute', 'incident').
 * @param {object} details - Objeto con detalles relevantes para la alerta.
 */
async function notifyAdmins(type, details) {
  console.log(`--- 🚨 ALERTA DE ADMINISTRADOR: ${type.toUpperCase()} 🚨 ---`);
  console.log(details);
  console.log('Se requiere intervención inmediata del equipo de SENN.');
  console.log('--- FIN DE ALERTA ---');
}

// --- File Upload Security Validations ---
const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
const ALLOWED_IMAGE_MIMETYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

function isValidImage(file) {
  if (!file) return false;
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype;
  return ALLOWED_IMAGE_EXTENSIONS.includes(ext) && ALLOWED_IMAGE_MIMETYPES.includes(mime);
}

const ALLOWED_PRIVATE_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp'];
const ALLOWED_PRIVATE_MIMETYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

function isValidPrivateFile(file) {
  if (!file) return false;
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype;
  return ALLOWED_PRIVATE_EXTENSIONS.includes(ext) && ALLOWED_PRIVATE_MIMETYPES.includes(mime);
}

// Token temporal (10 min) para abrir documentos privados en <img>/<a>, donde no se puede enviar el header Authorization.
// Así el token de sesión del admin nunca viaja en la URL (logs, historial, Referer).
app.get('/api/admin/file-token', adminMiddleware, (req, res) => {
  const fileToken = jwt.sign({ id: req.user.id, purpose: 'private_file' }, FILE_TOKEN_SECRET, { expiresIn: '10m' });
  res.json({ fileToken, expiresIn: 600 });
});

const privateFileMiddleware = (req, res, next) => {
  const token = req.query.token;
  if (!token) {
    return res.status(401).json({ message: 'Acceso denegado. No se proporcionó token.' });
  }
  try {
    const decoded = jwt.verify(token, FILE_TOKEN_SECRET);
    if (decoded.purpose !== 'private_file') throw new Error('Propósito inválido');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  } catch (error) {
    res.status(401).json({ message: 'Enlace expirado. Recarga el panel de administración.' });
  }
};

// Endpoint para servir archivos privados con verificación de token de administrador (CPE Art. 21)
app.get('/private_uploads/:filename', privateFileMiddleware, async (req, res) => {
  const { filename } = req.params;

  // Prevención de ataques de path traversal
  const safeFilename = path.basename(filename);

  try {
    const stream = await getFromS3(safeFilename, PRIVATE_BUCKET_NAME);
    res.setHeader('Content-Type', stream.ContentType || 'image/webp');
    if (stream.Body && typeof stream.Body.pipe === 'function') {
      stream.Body.pipe(res);
    } else {
      const chunks = [];
      for await (const chunk of stream.Body) {
        chunks.push(chunk);
      }
      res.send(Buffer.concat(chunks));
    }
  } catch (s3Error) {
    const filePath = path.join(privateUploadsDir, safeFilename);
    if (fs.existsSync(filePath)) {
      res.sendFile(filePath);
    } else {
      res.status(404).json({ message: 'Archivo no encontrado.' });
    }
  }
});


// Fuzzing function para desenfocar coordenadas
function fuzzCoordinates(latitude, longitude, maxOffsetDegrees = 0.005) { // ~500m de radio
  if (latitude === null || longitude === null) {
    return { latitude: null, longitude: null };
  }
  const offsetLat = (Math.random() * 2 - 1) * maxOffsetDegrees; // Random between -maxOffsetDegrees and +maxOffsetDegrees
  const offsetLon = (Math.random() * 2 - 1) * maxOffsetDegrees;
  return {
    latitude: latitude + offsetLat,
    longitude: longitude + offsetLon
  };
}

// --- API Endpoints ---

// Endpoint para obtener todos los profesionales
app.get('/api/professionals', async (req, res) => {
  const { specialty } = req.query;
  try {
    let queryText = `
        SELECT 
          p.id, u.name, p.specialty, p.rating, p.reviews, p.is_verified as verified, 
          p.has_gold_seal, p.bio, u."imageUrl", p.services_offered, p.has_store, 
          p.store_address, p.latitude, p.longitude, p.action_radius, p.is_online, 
          p.is_minor, u.phone_number, p.hashtags 
        FROM professionals p
        JOIN users u ON p.id = u.id
        WHERE u.account_status = 'active'
      `;
    const queryParams = [];
    if (specialty) {
      queryText += ' AND p.specialty = $1';
      queryParams.push(specialty);
    }
    queryText += ' ORDER BY p.has_gold_seal DESC, p.rating DESC';
    const { rows } = await db.query(queryText, queryParams);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener profesionales:', error);
    res.status(500).json({ message: 'Error en el servidor.' });
  }
});

// Helper function para calcular edad
function calculateAge(birthDateString) {
  const birthDate = new Date(birthDateString);
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const m = today.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

// Radio de acción en km: entero entre 1 y 50 (10 si no viene o no es un número)
function clampRadius(value) {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? 10 : Math.min(50, Math.max(1, n));
}

// Coordenadas válidas (o ausentes): evita guardar texto, valores fuera de rango o "Infinity"
function invalidCoordinates(lat, lng) {
  const missing = (v) => v === undefined || v === null || v === '' || v === 'null';
  if (missing(lat) && missing(lng)) return false;
  const la = Number(lat), lo = Number(lng);
  return !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180;
}

// Helper function para normalizar hashtags
function normalizeHashtags(str) {
  if (!str) return '';
  return str
    .split(/[\s,]+/)
    .map(tag => tag.trim())
    .filter(tag => tag.length > 0)
    .map(tag => tag.startsWith('#') ? tag : '#' + tag)
    .join(' ');
}

// Endpoint para obtener profesionales cercanos (cerca de mí) con Privacidad y Fuzzing
app.get('/api/professionals/nearby', async (req, res) => {
  const { lat, lon } = req.query;

  if (!lat || !lon) {
    return res.status(400).json({ message: 'Latitud (lat) y longitud (lon) son requeridas.' });
  }

  const clientLat = parseFloat(lat);
  const clientLon = parseFloat(lon);

  try {
    // Haversine formula in Postgres:
    // R = 6371 (Earth radius in km)
    // d = 2 * R * asin(sqrt(sin(dLat/2)^2 + cos(lat1)*cos(lat2)*sin(dLon/2)^2))
    // We use acos(LEAST(1.0, GREATEST(-1.0, ...))) to protect against floating point precision errors
    const { rows } = await db.query(`
      SELECT 
        p.id, u.name, p.specialty, p.rating, p.reviews, p.is_verified as verified, 
        p.has_gold_seal, p.bio, u."imageUrl", p.services_offered, p.has_store, 
        p.store_address, p.latitude, p.longitude, p.action_radius, p.is_online, 
        p.current_latitude, p.current_longitude, p.is_minor, u.phone_number,
        (6371 * acos(
          LEAST(1.0, GREATEST(-1.0, 
            cos(radians($1)) * cos(radians(COALESCE(p.current_latitude, p.latitude))) * 
            cos(radians(COALESCE(p.current_longitude, p.longitude)) - radians($2)) + 
            sin(radians($1)) * sin(radians(COALESCE(p.current_latitude, p.latitude)))
          ))
        )) AS distance
      FROM professionals p
      JOIN users u ON p.id = u.id
      WHERE u.account_status = 'active'
        AND COALESCE(p.current_latitude, p.latitude) IS NOT NULL 
        AND COALESCE(p.current_longitude, p.longitude) IS NOT NULL
        AND (6371 * acos(
          LEAST(1.0, GREATEST(-1.0, 
            cos(radians($1)) * cos(radians(COALESCE(p.current_latitude, p.latitude))) * 
            cos(radians(COALESCE(p.current_longitude, p.longitude)) - radians($2)) + 
            sin(radians($1)) * sin(radians(COALESCE(p.current_latitude, p.latitude)))
          ))
        )) <= COALESCE(p.action_radius, 10)
      ORDER BY distance ASC
    `, [clientLat, clientLon]);

    // Opcionalmente parsear token del solicitante y registrar su ubicación en la base de datos
    let requester = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        requester = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
        if (requester && requester.user_type === 'client') {
          await db.query(
            'UPDATE users SET last_latitude = $1, last_longitude = $2 WHERE id = $3',
            [clientLat, clientLon, requester.id]
          );
        }
      } catch (e) {
        // Ignorar token no válido
      }
    }

    // Aplicar fuzzing de coordenadas para profesionales que estén online y agregar coordenadas de visualización
    // Nunca se envía el GPS en vivo ni la distancia exacta: con varias consultas permitirían ubicar a la persona
    const fuzzedRows = rows.map(({ current_latitude, current_longitude, distance, ...prof }) => {
      const live = prof.is_online && current_latitude !== null && current_longitude !== null;
      const display = live ? fuzzCoordinates(current_latitude, current_longitude) : { latitude: prof.latitude, longitude: prof.longitude };
      return { ...prof, display_latitude: display.latitude, display_longitude: display.longitude };
    });

    res.json(fuzzedRows);
  } catch (error) {
    console.error('Error al obtener profesionales cercanos:', error);
    res.status(500).json({ message: 'Error en el servidor al buscar profesionales cercanos.' });
  }
});

// Endpoint para obtener un profesional por su ID
app.get('/api/professionals/:id', async (req, res, next) => {
  const { id } = req.params;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(id)) {
    return next();
  }
  try {
    const { rows: [professional] } = await db.query(`
      SELECT 
        p.id, u.name, p.specialty, p.rating, p.reviews, p.is_verified as verified, 
        p.has_gold_seal, p.bio, u."imageUrl", p.services_offered, p.has_store, 
        p.store_address, p.latitude, p.longitude, p.action_radius, p.is_online, 
        p.current_latitude, p.current_longitude, p.is_minor, u.phone_number, u.email, u.birth_date,
        u.account_status, p.hashtags
      FROM professionals p
      JOIN users u ON p.id = u.id
      WHERE p.id = $1
    `, [id]);

    if (professional) {
      // Intentar descodificar opcionalmente el token para saber si el solicitante es un cliente
      let requester = null;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
          requester = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
        } catch (e) {
          // Ignorar token no válido
        }
      }

      // Correo, fecha de nacimiento y GPS en vivo: solo para el propio profesional o un admin
      if (requester && (String(requester.id) === String(professional.id) || requester.user_type === 'admin')) {
        return res.json(professional);
      }
      const { email, birth_date, current_latitude, current_longitude, ...publicProfile } = professional;
      res.json({ ...publicProfile, is_minor: birth_date ? calculateAge(birth_date) < 18 : professional.is_minor });
    } else {
      res.status(404).json({ message: 'Profesional no encontrado' });
    }
  } catch (error) {
    console.error('Error al obtener profesional:', error);
    res.status(500).json({ message: 'Error en el servidor.' });
  }
});

// Endpoint para OBTENER las reseñas de un profesional
app.get('/api/professionals/:id/reviews', async (req, res) => {
  const { id } = req.params;
  try {
    const { rows: reviews } = await db.query(`
      SELECT r.*, u.name as clientName, u."imageUrl" as clientImageUrl 
      FROM reviews r 
      JOIN users u ON r.reviewer_id = u.id 
      WHERE r.reviewee_id = $1 
      ORDER BY r.created_at DESC
    `, [id]);
    res.json(reviews);
  } catch (error) {
    console.error('Error al obtener reseñas:', error);
    res.status(500).json({ message: 'Error en el servidor al obtener reseñas.' });
  }
});




// Endpoint para PUBLICAR una reseña para un profesional
app.post('/api/professionals/:id/reviews', authMiddleware, async (req, res) => {
  const revieweeId = req.params.id;
  const reviewerId = req.user.id;
  const { rating, comment } = req.body;

  if (!Number.isInteger(Number(rating)) || Number(rating) < 1 || Number(rating) > 5) {
    return res.status(400).json({ message: 'La calificación debe ser un número entre 1 y 5.' });
  }
  if (blacklistError(comment)) {
    return res.status(400).json({ message: blacklistError(comment) });
  }

  if (Number(reviewerId) === Number(revieweeId)) {
    return res.status(400).json({ message: 'No puedes calificarte a ti mismo.' });
  }

  const client = await db.connect();
  try {
    // Una reseña por persona a cada profesional (evita bajar el promedio con reseñas repetidas)
    const { rows: [already] } = await client.query(
      'SELECT 1 FROM reviews WHERE reviewer_id = $1 AND reviewee_id = $2 AND job_id IS NULL',
      [reviewerId, revieweeId]
    );
    if (already) {
      return res.status(409).json({ message: 'Ya calificaste a este profesional.' });
    }

    await client.query('BEGIN');

    // 1. Insertar la nueva reseña
    await client.query(
      'INSERT INTO reviews (reviewee_id, reviewer_id, rating, comment) VALUES ($1, $2, $3, $4)',
      [revieweeId, reviewerId, rating, comment]
    );

    // 2. Comprobar si el calificado es un profesional (existe en la tabla de profesionales)
    const { rows: [isProf] } = await client.query('SELECT id FROM professionals WHERE id = $1', [revieweeId]);
    let isSuspended = false;
    if (isProf) {
      // Recalcular el rating promedio y el conteo de reseñas
      const { rows: [stats] } = await client.query('SELECT AVG(rating) as "avgRating", COUNT(*) as "reviewCount" FROM reviews WHERE reviewee_id = $1', [revieweeId]);
      const avg = parseFloat(stats.avgRating);
      
      // Actualizar la tabla de profesionales
      await client.query('UPDATE professionals SET rating = $1, reviews = $2 WHERE id = $3', [avg, stats.reviewCount, revieweeId]);

      // 3. Comprobar si baja de un promedio de 3 estrellas (con al menos 5 reseñas, como en client-confirm)
      if (avg < 3.0 && stats.reviewCount >= 5) {
        // Obtener detalles del profesional para la alerta
        const { rows: [userToSuspend] } = await client.query('SELECT name, email, account_status FROM users WHERE id = $1', [revieweeId]);
        
        if (userToSuspend && userToSuspend.account_status !== 'suspended') {
          // Suspender de forma automática
          await client.query("UPDATE users SET account_status = 'suspended' WHERE id = $1", [revieweeId]);
          await client.query("UPDATE professionals SET is_verified = false WHERE id = $1", [revieweeId]);
          isSuspended = true;

          const alertDetails = `El profesional ${userToSuspend.name} (${userToSuspend.email}, ID: ${revieweeId}) ha sido suspendido automáticamente por registrar una calificación promedio de ${avg.toFixed(2)} estrellas (mínimo requerido: 3.0 estrellas).`;
          await client.query(
            "INSERT INTO admin_alerts (alert_type, user_id, details) VALUES ('low_rating', $1, $2)",
            [revieweeId, alertDetails]
          );
          await notifyAdmins('security_filter', { user_id: revieweeId, details: alertDetails });
        }
      }
    }

    await client.query('COMMIT');
    res.status(201).json({ 
      message: isSuspended 
        ? 'Reseña publicada con éxito. El profesional ha sido suspendido automáticamente por tener un promedio menor a 3 estrellas.' 
        : 'Reseña publicada con éxito.' 
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al publicar reseña:', error);
    res.status(500).json({ message: 'Error en el servidor al publicar la reseña.' });
  } finally {
    client.release();
  }
});

// Endpoint para búsqueda general
app.get('/api/search', async (req, res) => {
  const { q } = req.query;

  if (!q) {
    return res.status(400).json({ message: 'El parámetro de búsqueda "q" es requerido' });
  }

  const searchTerm = `%${q}%`;

  try {
    const { rows: professionals } = await db.query(`
        -- Solo columnas públicas: nunca carnet, documentos, tutor ni GPS en vivo
        SELECT p.id, u.name, p.specialty, p.rating, p.reviews, p.is_verified as verified,
          p.has_gold_seal, u."imageUrl", p.services_offered, p.is_online, p.is_minor, p.hashtags
        FROM professionals p
        JOIN users u ON p.id = u.id
        WHERE u.account_status = 'active' AND (p.name ILIKE $1 
           OR p.specialty ILIKE $1 
           OR p.bio ILIKE $1 
           OR p.services_offered ILIKE $1 
           OR p.hashtags ILIKE $1)
        ORDER BY p.has_gold_seal DESC, p.rating DESC
      `,
      [searchTerm]
    );

    const { rows: services } = await db.query(
      'SELECT id, name, category, is_high_risk, is_main, icon_name as icon FROM services WHERE name ILIKE $1 OR category ILIKE $1',
      [searchTerm]
    );

    // Obtener recomendaciones según la categoría de las profesiones/servicios encontrados
    const categories = new Set();
    services.forEach(s => { if (s.category) categories.add(s.category); });
    professionals.forEach(p => { if (p.specialty) categories.add(p.specialty); });

    let recommendations = [];
    if (categories.size > 0) {
      const categoriesArray = Array.from(categories);
      const { rows: recServices } = await db.query(
        'SELECT id, name, category, is_high_risk, is_main, icon_name as icon FROM services WHERE category = ANY($1)',
        [categoriesArray]
      );
      // Filtrar servicios que ya están en los resultados principales
      const searchServiceIds = new Set(services.map(s => s.id));
      recommendations = recServices.filter(s => !searchServiceIds.has(s.id));
    }

    res.json({ professionals, services, recommendations });
  } catch (error) {
    console.error('Error en la búsqueda:', error);
    res.status(500).json({ message: 'Error al realizar la búsqueda en la base de datos' });
  }
});

// Endpoint para obtener los servicios
app.get('/api/services', async (req, res) => {
  const { main } = req.query;
  try {
    if (main === 'true') {
      // Obtenemos solo 4 servicios ordenados por cantidad de profesionales registrados,
      // con fallback a los más populares (Plomero, Jardinero, Electricista, Limpieza, Pintor) en caso de empate/0.
      const queryText = `
        SELECT s.id, s.name, s.category, s.is_high_risk, s.is_main, s.icon_name as icon, COUNT(p.id) as prof_count
        FROM services s
        LEFT JOIN professionals p ON s.name = p.specialty
        GROUP BY s.id, s.name, s.category, s.is_high_risk, s.is_main, s.icon_name
        ORDER BY 
          COUNT(p.id) DESC,
          CASE 
            WHEN s.name = 'Plomero / Fontanero' THEN 1
            WHEN s.name = 'Jardinero' THEN 2
            WHEN s.name = 'Electricista (Baja Tensión / Residencial)' THEN 3
            WHEN s.name = 'Limpieza de Casas / Hogar' THEN 4
            WHEN s.name = 'Pintor Domiciliario' THEN 5
            ELSE 6
          END ASC,
          s.name ASC
        LIMIT 4
      `;
      const { rows } = await db.query(queryText);
      res.json(rows);
    } else {
      // prof_count: solo profesionales activos (los que realmente aparecen al abrir el oficio)
      const queryText = `
        SELECT s.id, s.name, s.category, s.is_high_risk, s.is_main, s.icon_name as icon,
          COUNT(p.id) FILTER (WHERE u.account_status = 'active')::int AS prof_count
        FROM services s
        LEFT JOIN professionals p ON p.specialty = s.name
        LEFT JOIN users u ON u.id = p.id
        GROUP BY s.id, s.name, s.category, s.is_high_risk, s.is_main, s.icon_name
        ORDER BY s.category, s.name
      `;
      const { rows } = await db.query(queryText);
      res.json(rows);
    }
  } catch (error) {
    console.error('Error al obtener servicios:', error);
    res.status(500).json({ message: 'Error al obtener los servicios del servidor.' });
  }
});

// Endpoint para solicitar mediación explícitamente
app.post('/api/jobs/:id/request-mediation', authMiddleware, async (req, res) => {
  const { id: jobId } = req.params;
  const userId = req.user.id;
  const userName = req.user.name;

  try {
    // Busca el trabajo y verifica que el usuario sea parte de él (cliente o profesional)
    const { rows: [job] } = await db.query('SELECT * FROM jobs WHERE id = $1 AND (client_id = $2 OR professional_id = $2)', [jobId, userId]);
    if (!job) {
      return res.status(404).json({ message: 'Trabajo no encontrado o no tienes permiso para esta acción.' });
    }

    // Cambia el estado a 'dispute' y notifica a los administradores
    await db.query("UPDATE jobs SET status = 'dispute', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [jobId]);
    await notifyAdmins('dispute', {
      jobId: jobId, // Corregido: jobId en lugar de job_id
      reporterName: userName
    });

    res.json({ status: 'dispute', message: 'Solicitud de mediación enviada. Un administrador se pondrá en contacto a la brevedad.' });
  } catch (error) {
    console.error(`Error al solicitar mediación para el trabajo ${jobId}:`, error);
    res.status(500).json({ message: 'Error en el servidor al procesar la solicitud.' });
  }
});

// Endpoint para que el profesional marque el trabajo como finalizado (Check-out Fase 1)
// Permite subir fotos opcionales del "Antes" y "Después"
app.post('/api/jobs/:id/worker-complete', authMiddleware, upload.fields([
  { name: 'photoBefore', maxCount: 1 },
  { name: 'photoAfter', maxCount: 1 }
]), async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;

  try {
    // 1. Verificar que el trabajo existe y que el usuario es el profesional del trabajo
    const { rows: [job] } = await db.query(
      'SELECT * FROM jobs WHERE id = $1',
      [id]
    );

    if (!job) {
      return res.status(404).json({ message: 'Trabajo no encontrado.' });
    }

    if (job.professional_id !== userId) {
      return res.status(403).json({ message: 'No tienes permiso para marcar este trabajo como finalizado.' });
    }

    // 2. Procesar las fotos de antes y después si existen
    let photoBeforeUrl = job.photo_before;
    let photoAfterUrl = job.photo_after;

    if (req.files) {
      if (req.files.photoBefore) {
        const file = req.files.photoBefore[0];
        if (!isValidImage(file)) {
          return res.status(400).json({ message: 'El archivo de la foto del antes no es una imagen válida.' });
        }
        photoBeforeUrl = await saveUploadedFile(file, 'before');
      }
      if (req.files.photoAfter) {
        const file = req.files.photoAfter[0];
        if (!isValidImage(file)) {
          return res.status(400).json({ message: 'El archivo de la foto del después no es una imagen válida.' });
        }
        photoAfterUrl = await saveUploadedFile(file, 'after');
      }
    }

    // 3. Actualizar el estado del trabajo a 'waiting_confirmation'
    await db.query(
      "UPDATE jobs SET status = 'waiting_confirmation', photo_before = $1, photo_after = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3",
      [photoBeforeUrl, photoAfterUrl, id]
    );

    res.json({
      status: 'waiting_confirmation',
      message: 'Trabajo marcado como finalizado por el profesional. Esperando confirmación del cliente.',
      photo_before: photoBeforeUrl,
      photo_after: photoAfterUrl
    });
  } catch (error) {
    console.error('Error al marcar trabajo como finalizado por profesional:', error);
    res.status(500).json({ message: 'Error en el servidor al procesar la finalización del trabajo.' });
  }
});

// Endpoint para que el cliente confirme la finalización y deje su reseña (Check-out Fase 2 - Camino A)
app.post('/api/jobs/:id/client-confirm', authMiddleware, upload.single('reviewPhoto'), async (req, res) => {
  const { id } = req.params;
  const { rating, comment, tags } = req.body;
  const userId = req.user.id;

  if (!Number.isInteger(Number(rating)) || Number(rating) < 1 || Number(rating) > 5) {
    return res.status(400).json({ message: 'La calificación es obligatoria y debe estar entre 1 y 5.' });
  }
  if (blacklistError(comment)) {
    return res.status(400).json({ message: blacklistError(comment) });
  }

  const client = await db.connect();
  try {
    // 1. Verificar que el trabajo existe y que el usuario es el cliente del trabajo
    const { rows: [job] } = await client.query(
      'SELECT * FROM jobs WHERE id = $1',
      [id]
    );

    if (!job) {
      return res.status(404).json({ message: 'Trabajo no encontrado.' });
    }

    if (job.client_id !== userId) {
      return res.status(403).json({ message: 'No tienes permiso para confirmar este trabajo.' });
    }

    await client.query('BEGIN');

    // 2. Procesar la foto de la reseña si se sube
    let reviewPhotoUrl = null;
    if (req.file) {
      const file = req.file;
      if (!isValidImage(file)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'El archivo de la reseña no es una imagen válida.' });
      }
      reviewPhotoUrl = await saveUploadedFile(file, 'review');
    }

    // 3. Actualizar el estado del trabajo a 'completed'
    await client.query(
      "UPDATE jobs SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [id]
    );

    // 4. Crear la reseña del cliente al profesional
    let parsedTags = null;
    if (tags) {
      try {
        parsedTags = typeof tags === 'string' ? JSON.parse(tags) : tags;
      } catch (e) {
        // Si no es JSON válido, guardarlo como un arreglo simple dividiendo por comas si es cadena
        parsedTags = typeof tags === 'string' ? tags.split(',').map(t => t.trim()) : [tags];
      }
    }

    await client.query(
      `INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating, comment, review_photo, tags, brought_peace)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        job.client_id,
        job.professional_id,
        parseInt(rating),
        comment || '',
        reviewPhotoUrl,
        parsedTags ? JSON.stringify(parsedTags) : null,
        true // brought_peace = true para el flujo de confirmación exitosa
      ]
    );

    // 5. Recalcular valoración promedio del profesional
    const { rows: [stats] } = await client.query(
      'SELECT AVG(rating) as "avgRating", COUNT(*) as "reviewCount" FROM reviews WHERE reviewee_id = $1',
      [job.professional_id]
    );
    const avg = parseFloat(stats.avgRating);

    await client.query(
      'UPDATE professionals SET rating = $1, reviews = $2 WHERE id = $3',
      [avg, stats.reviewCount, job.professional_id]
    );

    // 6. Si la calificación promedio cae por debajo de 3 estrellas, suspender al profesional
    let professionalSuspended = false;
    if (avg < 3.0 && stats.reviewCount >= 5) {
      const { rows: [userToSuspend] } = await client.query('SELECT name, email FROM users WHERE id = $1', [job.professional_id]);
      await client.query("UPDATE users SET account_status = 'suspended' WHERE id = $1", [job.professional_id]);
      professionalSuspended = true;

      const alertDetails = `El profesional ${userToSuspend.name} (${userToSuspend.email}) ha sido suspendido automáticamente tras una nueva reseña que bajó su promedio general a ${avg.toFixed(2)} estrellas.`;
      await client.query(
        "INSERT INTO admin_alerts (alert_type, user_id, details) VALUES ('low_rating', $1, $2)",
        [job.professional_id, alertDetails]
      );
      await notifyAdmins('security_filter', { user_id: job.professional_id, details: alertDetails });
    }

    await client.query('COMMIT');

    res.json({
      status: 'completed',
      message: '¡Misión cumplida! Gracias por confiar en SENN FIX. Tu espacio está en orden y nosotros estamos en paz.',
      brand_message: 'Trabajo terminado, problema solucionado. Estás en paz con SENN FIX.',
      professional_suspended: professionalSuspended
    });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al confirmar y completar trabajo:', error);
    res.status(500).json({ message: 'Error en el servidor al completar el trabajo.' });
  } finally {
    client.release();
  }
});

// Endpoint para completar un trabajo (para clientes - Check-out Fase 2 - Compatibilidad)
app.post('/api/jobs/:id/complete', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { broughtPeace } = req.body;
  const userId = req.user.id;

  try {
    // 1. Verificar que el trabajo existe y que el usuario es el cliente del trabajo
    const { rows: [job] } = await db.query(
      'SELECT * FROM jobs WHERE id = $1',
      [id]
    );

    if (!job) {
      return res.status(404).json({ message: 'Trabajo no encontrado.' });
    }

    if (job.client_id !== userId) {
      return res.status(403).json({ message: 'No tienes permiso para completar este trabajo.' });
    }

    // 2. Determinar el nuevo estado
    // Si broughtPeace === 'yes', pasa a 'completed'. Si es 'no', pasa a 'dispute' (Mediación)
    const newStatus = broughtPeace === 'yes' ? 'completed' : 'dispute';

    // 3. Actualizar el trabajo en la base de datos
    await db.query(
      'UPDATE jobs SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [newStatus, id]
    );

    let message = '';
    if (newStatus === 'completed') {
      message = 'El trabajo ha sido marcado como completado con éxito. Gracias por usar SENN.';
    } else {
      message = 'Lamentamos que el servicio no haya traído satisfacción. Se ha abierto un proceso de mediación para que nuestro equipo te ayude.';
      // Notificar a los administradores de la mediación / disputa
      await notifyAdmins('dispute', {
        jobId: id,
        reporterName: req.user.name,
        reason: 'El cliente rechazó el cierre del trabajo y marcó: No satisfecho'
      });
    }

    res.json({ status: newStatus, message });
  } catch (error) {
    console.error('Error al completar el trabajo:', error);
    res.status(500).json({ message: 'Error en el servidor al completar el trabajo.' });
  }
});

// Endpoint para registro continuo de ubicación GPS del profesional durante el trabajo (Evidencia Operativa)
app.post('/api/jobs/:id/work-order-gps', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { latitude, longitude } = req.body;
  const professionalId = req.user.id;

  const jobId = parseInt(id, 10);
  if (isNaN(jobId)) {
    return res.status(400).json({ message: 'ID de trabajo inválido.' });
  }

  if (latitude === undefined || longitude === undefined || isNaN(parseFloat(latitude)) || isNaN(parseFloat(longitude))) {
    return res.status(400).json({ message: 'Coordenadas GPS válidas (latitude y longitude) son obligatorias.' });
  }

  try {
    // Consulta directa y ligera sin JOINs innecesarios para validar estado y propiedad
    const { rows: [job] } = await db.query(
      'SELECT professional_id, status FROM jobs WHERE id = $1',
      [jobId]
    );

    if (!job) {
      return res.status(404).json({ message: 'Orden de trabajo no encontrada.' });
    }

    // Seguridad: Validar que el emisor sea el profesional asignado
    if (job.professional_id !== professionalId) {
      return res.status(403).json({ message: 'Acceso denegado. No eres el profesional asignado a este trabajo.' });
    }

    // Regla de negocio: El tracking solo es válido para trabajos en estado 'in_progress'
    if (job.status !== 'in_progress') {
      return res.status(403).json({ message: 'Acceso denegado. El rastreo GPS solo está activo para trabajos en progreso.' });
    }

    // Inserción directa y ligera
    await db.query(
      'INSERT INTO work_order_gps (job_id, latitude, longitude) VALUES ($1, $2, $3)',
      [jobId, parseFloat(latitude), parseFloat(longitude)]
    );

    // Respuesta rápida de baja latencia
    res.json({ success: true });
  } catch (error) {
    console.error(`Error al registrar ubicación GPS para trabajo ${jobId}:`, error);
    res.status(500).json({ message: 'Error interno en el servidor al registrar ubicación GPS.' });
  }
});

// Endpoint para crear un nuevo trabajo (para clientes)
app.post('/api/jobs', authMiddleware, async (req, res) => {
  if (req.user.user_type !== 'client') {
    return res.status(403).json({ message: 'Solo los clientes pueden publicar trabajos.' });
  }
  const { service_id, description, address_exact, latitude, longitude, approximate_zone } = req.body;
  const clientId = req.user.id;

  if (!service_id || !description || !approximate_zone) {
    return res.status(400).json({ message: 'ID del servicio, descripción y zona aproximada son requeridos.' });
  }
  const jobTextError = blacklistError(description, approximate_zone)
    || (invalidCoordinates(latitude, longitude) && 'La ubicación no es válida.');
  if (jobTextError) {
    return res.status(400).json({ message: jobTextError });
  }

  try {
    const { rows: [newJob] } = await db.query(
      `INSERT INTO jobs (client_id, service_id, description, address_exact, latitude, longitude, approximate_zone, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'requested') RETURNING *`,
      [clientId, service_id, description, address_exact, latitude, longitude, approximate_zone]
    );
    res.status(201).json(newJob);
  } catch (error) {
    console.error('Error al crear el trabajo:', error);
    if (error.code === '23503') { // Foreign key violation
      return res.status(400).json({ message: 'El ID del servicio proporcionado no es válido.' });
    }
    res.status(500).json({ message: 'Error en el servidor al crear el trabajo.' });
  }
});

// Endpoint para obtener detalles de un trabajo con Privacidad Selectiva
app.get('/api/jobs/:id', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const user = req.user;

  try {
    const query = `
            SELECT 
                j.*, 
                u.phone_number as client_phone_number 
            FROM jobs j
            JOIN users u ON j.client_id = u.id
            WHERE j.id = $1
        `;
    const { rows: [job] } = await db.query(query, [id]);

    if (!job) {
      return res.status(404).json({ message: 'Trabajo no encontrado.' });
    }

    // Autorización: solo el cliente, el profesional asignado o un admin pueden ver detalles.
    // Si el trabajo está en 'requested', cualquier profesional puede verlo (con restricciones).
    if (user.user_type !== 'admin' && job.client_id !== user.id && job.professional_id !== user.id) {
      if (!(user.user_type === 'professional' && job.status === 'requested')) {
        return res.status(403).json({ message: 'No tienes permiso para ver este trabajo.' });
      }
    }

    // Lógica de Privacidad Selectiva (Art. 21 CPE)
    // Si el usuario es un profesional Y el trabajo está solo 'solicitado', ocultamos datos sensibles.
    if (user.user_type === 'professional' && job.status === 'requested') {
      const { address_exact, latitude, longitude, client_phone_number, ...filteredJob } = job;
      return res.json(filteredJob);
    }

    // Si el usuario es el cliente, o un profesional en un trabajo ya aceptado, se devuelve el trabajo completo.
    res.json(job);
  } catch (error) {
    console.error(`Error al obtener el trabajo ${id}:`, error);
    res.status(500).json({ message: 'Error en el servidor.' });
  }
});

// --- Admin Dashboard Endpoints (Solo para Administradores) ---

// Endpoint para obtener profesionales pendientes de aprobación (con todos sus campos privados)
app.get('/api/admin/pending-professionals', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT 
        p.id, u.name, u.email, u.user_type, p.specialty, p.identity_card_num, p.is_minor, 
        p.tutor_name, p.tutor_phone, p.defensoria_permit_url, p.felcc_rejap_url, 
        p.ci_front_url, p.ci_back_url, u."imageUrl", u.phone_number, u.birth_date, u.account_status,
        p.bio, p.services_offered, p.has_store, p.store_address, p.latitude, p.longitude, p.action_radius
      FROM professionals p
      JOIN users u ON p.id = u.id
      WHERE u.account_status = 'pending'
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener profesionales pendientes:', error);
    res.status(500).json({ message: 'Error en el servidor al obtener profesionales pendientes.' });
  }
});

// Endpoint para verificar y aprobar a un profesional
app.put('/api/admin/verify-professional/:id', adminMiddleware, async (req, res) => {
  const { id } = req.params;
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // 1. Activar la cuenta del usuario
    await client.query(
      "UPDATE users SET account_status = 'active' WHERE id = $1",
      [id]
    );

    // 2. Establecer is_verified = true en la tabla professionals
    await client.query(
      "UPDATE professionals SET is_verified = true WHERE id = $1",
      [id]
    );

    await client.query('COMMIT');
    // Notificar a clientes cercanos de que este profesional ya está disponible
    notifyClientsOfNearbyProfessional(id);
    res.json({ message: 'Profesional verificado y aprobado con éxito.' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(`Error al verificar profesional ${id}:`, error);
    res.status(500).json({ message: 'Error interno en el servidor al verificar profesional.' });
  } finally {
    client.release();
  }
});

// Endpoint para obtener clientes pendientes de aprobación (menores de edad)
app.get('/api/admin/pending-clients', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT id, name, email, phone_number, birth_date, identity_card, "imageUrl", account_status, user_type
      FROM users
      WHERE user_type = 'client' AND account_status = 'pending'
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener clientes pendientes:', error);
    res.status(500).json({ message: 'Error en el servidor al obtener clientes pendientes.' });
  }
});

// Endpoint para verificar y aprobar a un cliente
app.put('/api/admin/verify-client/:id', adminMiddleware, async (req, res) => {
  const { id } = req.params;
  try {
    await db.query("UPDATE users SET account_status = 'active' WHERE id = $1", [id]);
    res.json({ message: 'Cliente verificado y aprobado con éxito.' });
  } catch (error) {
    console.error(`Error al verificar cliente ${id}:`, error);
    res.status(500).json({ message: 'Error interno en el servidor al verificar cliente.' });
  }
});

// Endpoint para obtener todos los trabajos registrados en la plataforma
app.get('/api/admin/jobs', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT 
        j.id, 
        j.description, 
        j.status, 
        j.created_at,
        j.updated_at,
        uc.name as client_name,
        uc.email as client_email,
        up.name as professional_name,
        up.email as professional_email
      FROM jobs j
      LEFT JOIN users uc ON j.client_id = uc.id
      LEFT JOIN users up ON j.professional_id = up.id
      ORDER BY j.created_at DESC
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener trabajos para admin:', error);
    res.status(500).json({ message: 'Error en el servidor al obtener trabajos.' });
  }
});

// Endpoint para obtener profesionales ya verificados y aprobados
app.get('/api/admin/verified-professionals', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT p.id, u.name, u.email, u.user_type, p.specialty, u."imageUrl", u.phone_number, u.birth_date, u.account_status, p.identity_card_num
      FROM professionals p
      JOIN users u ON p.id = u.id
      WHERE u.account_status = 'active'
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener profesionales verificados:', error);
    res.status(500).json({ message: 'Error en el servidor al obtener profesionales.' });
  }
});

// Endpoint para obtener usuarios suspendidos (clientes o profesionales)
app.get('/api/admin/suspended-users', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT id, name, email, phone_number, birth_date, user_type, "imageUrl", account_status
      FROM users
      WHERE account_status = 'suspended'
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener usuarios suspendidos:', error);
    res.status(500).json({ message: 'Error en el servidor.' });
  }
});

// Endpoint para obtener todos los clientes activos (para administración/suspensión)
app.get('/api/admin/active-clients', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT id, name, email, phone_number, birth_date, user_type, "imageUrl", account_status
      FROM users
      WHERE user_type = 'client' AND account_status = 'active'
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener clientes activos:', error);
    res.status(500).json({ message: 'Error en el servidor al obtener clientes activos.' });
  }
});

// Endpoint para obtener todos los profesionales (para búsqueda y chat del admin)
app.get('/api/admin/professionals', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT p.id, u.name, u.email, p.specialty, u."imageUrl", u.phone_number
      FROM professionals p
      JOIN users u ON p.id = u.id
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener profesionales para admin:', error);
    res.status(500).json({ message: 'Error en el servidor.' });
  }
});

// Endpoint para suspender / rechazar la cuenta de cualquier usuario
app.put('/api/admin/suspend-user/:id', adminMiddleware, async (req, res) => {
  const { id } = req.params;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // 1. Marcar usuario como suspendido
    await client.query(
      "UPDATE users SET account_status = 'suspended' WHERE id = $1",
      [id]
    );
    // 2. Si es profesional, desmarcar is_verified
    await client.query(
      "UPDATE professionals SET is_verified = false WHERE id = $1",
      [id]
    );
    await client.query('COMMIT');
    res.json({ message: 'Cuenta suspendida / rechazada con éxito.' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(`Error al suspender usuario ${id}:`, error);
    res.status(500).json({ message: 'Error en el servidor al suspender la cuenta.' });
  } finally {
    client.release();
  }
});

// Endpoint para registrar/enviar un reclamo de soporte
app.post('/api/complaints', authMiddleware, async (req, res) => {
  const { reported_id, job_id, reason, details } = req.body;
  const reporter_id = req.user.id;

  if (!reported_id || !reason || !details) {
    return res.status(400).json({ message: 'El ID de la persona reportada, la razón y los detalles son obligatorios.' });
  }
  if (String(reported_id) === String(reporter_id)) {
    return res.status(400).json({ message: 'No puedes denunciarte a ti mismo.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // 1. Insertar la denuncia
    await client.query(
      'INSERT INTO complaints (reporter_id, reported_id, job_id, reason, details) VALUES ($1, $2, $3, $4, $5)',
      [reporter_id, reported_id, job_id || null, reason, details]
    );

    // 2. Contar denuncias acumuladas contra el usuario
    const { rows: [complaintCount] } = await client.query(
      // Personas distintas: una sola cuenta no puede suspender a alguien con varias denuncias
      'SELECT COUNT(DISTINCT reporter_id) AS count FROM complaints WHERE reported_id = $1',
      [reported_id]
    );
    const count = parseInt(complaintCount.count);

    let isSuspended = false;
    if (count >= 3) {
      // Obtener detalles del usuario para la alerta
      const { rows: [userToSuspend] } = await client.query('SELECT name, email, account_status, user_type FROM users WHERE id = $1', [reported_id]);
      
      // Un admin nunca se suspende automáticamente (lo revisa una persona)
      if (userToSuspend && userToSuspend.account_status !== 'suspended' && userToSuspend.user_type !== 'admin') {
        // Suspender de forma automática
        await client.query("UPDATE users SET account_status = 'suspended' WHERE id = $1", [reported_id]);
        await client.query("UPDATE professionals SET is_verified = false WHERE id = $1", [reported_id]);
        isSuspended = true;

        const alertDetails = `El usuario ${userToSuspend.name} (${userToSuspend.email}, ID: ${reported_id}) ha sido suspendido automáticamente al acumular ${count} denuncias.`;
        await client.query(
          "INSERT INTO admin_alerts (alert_type, user_id, details) VALUES ('three_complaints', $1, $2)",
          [reported_id, alertDetails]
        );
        await notifyAdmins('security_filter', { user_id: reported_id, details: alertDetails });
      }
    }

    await client.query('COMMIT');
    res.status(201).json({ 
      message: isSuspended 
        ? 'Reclamo enviado con éxito. El usuario reportado ha sido suspendido automáticamente por acumular 3 o más denuncias.' 
        : 'Reclamo enviado con éxito.' 
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al enviar reclamo:', error);
    res.status(500).json({ message: 'Error en el servidor al enviar el reclamo.' });
  } finally {
    client.release();
  }
});

// Endpoint para que el admin obtenga todos los reclamos
app.get('/api/admin/complaints', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT 
        c.id, 
        c.reason, 
        c.details, 
        c.status, 
        c.created_at,
        c.reporter_id,
        c.reported_id,
        j.description as job_title,
        ur.name as reporter_name,
        ur.email as reporter_email,
        ur.user_type as reporter_type,
        ud.name as reported_name,
        ud.email as reported_email,
        ud.user_type as reported_type
      FROM complaints c
      JOIN users ur ON c.reporter_id = ur.id
      JOIN users ud ON c.reported_id = ud.id
      LEFT JOIN jobs j ON c.job_id = j.id
      ORDER BY c.created_at DESC
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener reclamos:', error);
    res.status(500).json({ message: 'Error al obtener reclamos.' });
  }
});

// Endpoint para marcar un reclamo como resuelto
app.put('/api/admin/complaints/:id/resolve', adminMiddleware, async (req, res) => {
  const { id } = req.params;
  try {
    await db.query("UPDATE complaints SET status = 'resolved' WHERE id = $1", [id]);
    res.json({ message: 'Reclamo resuelto con éxito.' });
  } catch (error) {
    console.error('Error al resolver reclamo:', error);
    res.status(500).json({ message: 'Error al resolver el reclamo.' });
  }
});

// Endpoint para que el admin obtenga las alertas de seguridad
app.get('/api/admin/security-alerts', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT 
        a.id, 
        a.alert_type, 
        a.details, 
        a.status, 
        a.created_at,
        a.user_id,
        u.name as user_name,
        u.email as user_email,
        u.user_type
      FROM admin_alerts a
      JOIN users u ON a.user_id = u.id
      ORDER BY a.created_at DESC
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener alertas de seguridad:', error);
    res.status(500).json({ message: 'Error al obtener alertas de seguridad.' });
  }
});

// Endpoint para marcar una alerta de seguridad como resuelta
app.put('/api/admin/security-alerts/:id/resolve', adminMiddleware, async (req, res) => {
  const { id } = req.params;
  try {
    await db.query("UPDATE admin_alerts SET status = 'resolved' WHERE id = $1", [id]);
    res.json({ message: 'Alerta de seguridad marcada como resuelta.' });
  } catch (error) {
    console.error('Error al resolver alerta de seguridad:', error);
    res.status(500).json({ message: 'Error al resolver la alerta.' });
  }
});

// Endpoint para estadísticas generales y de geolocalización de admin
app.get('/api/admin/stats', adminMiddleware, async (req, res) => {
  try {
    // Profesionales por especialidad
    const { rows: specialtyStats } = await db.query(`
      SELECT specialty, COUNT(*) as count 
      FROM professionals 
      GROUP BY specialty
    `);

    // Total de usuarios
    const { rows: [userCounts] } = await db.query(`
      SELECT 
        COUNT(CASE WHEN user_type = 'client' THEN 1 END) as clients,
        COUNT(CASE WHEN user_type = 'professional' THEN 1 END) as professionals
      FROM users
    `);

    // Estadísticas de zonas de búsqueda reales de los trabajos
    const { rows: dbJobZones } = await db.query(`
      SELECT approximate_zone as zone, COUNT(*) as count 
      FROM jobs 
      WHERE approximate_zone IS NOT NULL AND approximate_zone != ''
      GROUP BY approximate_zone 
      ORDER BY count DESC 
      LIMIT 5
    `);

    // Calcular porcentaje total
    const totalJobsCount = dbJobZones.reduce((acc, curr) => acc + parseInt(curr.count), 0);

    const zoneSearchStats = dbJobZones.map(r => ({
      zone: r.zone,
      count: parseInt(r.count),
      percentage: totalJobsCount > 0 ? Math.round((parseInt(r.count) / totalJobsCount) * 100) : 0
    }));

    // Obtener las zonas reales de los profesionales basados en su store_address
    const { rows: proAddresses } = await db.query(`
      SELECT store_address FROM professionals 
      WHERE store_address IS NOT NULL AND store_address != ''
    `);
    
    const zoneCounts = {};
    proAddresses.forEach(row => {
      const zone = row.store_address.split(',')[0].trim();
      if (zone) {
        zoneCounts[zone] = (zoneCounts[zone] || 0) + 1;
      }
    });

    const clientZoneStats = Object.entries(zoneCounts)
      .map(([zone, count]) => ({ zone, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const { rows: professionalLocations } = await db.query(`
      SELECT p.id, u.name, p.specialty, p.latitude, p.longitude, p.current_latitude, p.current_longitude, p.is_online, p.has_store
      FROM professionals p
      JOIN users u ON p.id = u.id
      WHERE u.account_status = 'active'
    `);

    res.json({
      specialtyStats,
      userCounts: {
        clients: parseInt(userCounts.clients) || 0,
        professionals: parseInt(userCounts.professionals) || 0
      },
      zoneSearchStats,
      clientZoneStats,
      professionalLocations
    });
  } catch (error) {
    console.error('Error al obtener estadísticas:', error);
    res.status(500).json({ message: 'Error al obtener estadísticas.' });
  }
});

// Endpoint para actualizar el perfil del administrador (exclusivo)
app.put('/api/admin/profile', adminMiddleware, upload.single('adminAvatar'), async (req, res) => {
  const { name, email, phone_number, password } = req.body;
  const adminId = req.user.id;

  if (!name || !email) {
    return res.status(400).json({ message: 'Nombre y correo electrónico son requeridos.' });
  }

  try {
    let imageUrl = null;
    if (req.file) {
      if (!isValidImage(req.file)) {
        return res.status(400).json({ message: 'El archivo del avatar no es una imagen válida.' });
      }
      imageUrl = await saveUploadedFile(req.file, `admin-${adminId}`);
    }

    if (password) {
      const passwordError = validatePassword(password);
      if (passwordError) {
        return res.status(400).json({ message: passwordError });
      }
      const passwordHash = await bcrypt.hash(password, 10);
      if (imageUrl) {
        await db.query(
          `UPDATE users SET name = $1, email = $2, phone_number = $3, password_hash = $4, "imageUrl" = $5 WHERE id = $6`,
          [name, email, phone_number || '00000000', passwordHash, imageUrl, adminId]
        );
      } else {
        await db.query(
          `UPDATE users SET name = $1, email = $2, phone_number = $3, password_hash = $4 WHERE id = $5`,
          [name, email, phone_number || '00000000', passwordHash, adminId]
        );
      }
    } else {
      if (imageUrl) {
        await db.query(
          `UPDATE users SET name = $1, email = $2, phone_number = $3, "imageUrl" = $4 WHERE id = $5`,
          [name, email, phone_number || '00000000', imageUrl, adminId]
        );
      } else {
        await db.query(
          `UPDATE users SET name = $1, email = $2, phone_number = $3 WHERE id = $4`,
          [name, email, phone_number || '00000000', adminId]
        );
      }
    }

    // Obtener los datos actualizados
    const { rows: [updated] } = await db.query('SELECT id, name, email, phone_number, user_type, "imageUrl" FROM users WHERE id = $1', [adminId]);

    // Generar un nuevo JWT Token
    const newToken = jwt.sign(
      { id: updated.id, name: updated.name, email: updated.email, phone_number: updated.phone_number, user_type: updated.user_type, imageUrl: updated.imageUrl },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({ message: 'Perfil de administrador actualizado con éxito.', token: newToken, user: updated });
  } catch (error) {
    console.error('Error al actualizar perfil de administrador:', error);
    res.status(500).json({ message: 'Error interno en el servidor al actualizar perfil.' });
  }
});

/**
 * Cambiar el celular exige verificar el NUEVO número por WhatsApp; si no cambia, se conserva el actual.
 * Devuelve { phone } o { status, body } con el error a responder.
 */
async function resolvePhoneUpdate(userId, requestedPhone, verificationToken) {
  const { rows: [current] } = await db.query('SELECT phone_number FROM users WHERE id = $1', [userId]);
  const currentPhone = current?.phone_number || '';
  if (!requestedPhone || requestedPhone === currentPhone) {
    return { phone: currentPhone };
  }
  const newPhone = normalizeBolivianPhone(requestedPhone);
  if (!newPhone) {
    return { status: 400, body: { message: 'El número debe ser un celular válido de Bolivia (8 dígitos, empezando con 6 o 7).' } };
  }
  if (newPhone === normalizeBolivianPhone(currentPhone)) {
    return { phone: currentPhone };
  }
  const verified = phoneVerification.isPhoneVerified(verificationToken, newPhone);
  if (!verified && isPhoneVerificationRequired()) {
    return { status: 403, body: { code: 'PHONE_NOT_VERIFIED', message: 'Debes verificar el nuevo número por WhatsApp antes de guardarlo.' } };
  }
  const { rows: [taken] } = await db.query('SELECT 1 FROM users WHERE phone_number = $1 AND id <> $2', [newPhone, userId]);
  if (taken) {
    return { status: 409, body: { message: 'El número de teléfono ya está en uso.' } };
  }
  await db.query('UPDATE users SET phone_verified = $1 WHERE id = $2', [verified, userId]);
  return { phone: newPhone };
}

// Endpoint para actualizar el perfil de un usuario cliente regular (CPE)
app.put('/api/users/profile', authMiddleware, upload.single('avatar'), async (req, res) => {
  const userId = req.user.id;
  const { name, email, phone_verification_token } = req.body;

  if (!name || !email) {
    return res.status(400).json({ message: 'Nombre y correo electrónico son requeridos.' });
  }
  if (blacklistError(name)) {
    return res.status(400).json({ message: blacklistError(name) });
  }

  try {
    const phoneUpdate = await resolvePhoneUpdate(userId, req.body.phone_number, phone_verification_token);
    if (phoneUpdate.status) {
      return res.status(phoneUpdate.status).json(phoneUpdate.body);
    }
    const phone_number = phoneUpdate.phone;

    let imageUrl = null;
    if (req.file) {
      if (!isValidImage(req.file)) {
        return res.status(400).json({ message: 'El archivo del avatar no es una imagen válida.' });
      }
      const { rows: [currentUser] } = await db.query('SELECT "imageUrl" FROM users WHERE id = $1', [userId]);
      if (currentUser && currentUser.imageUrl) {
        await deleteUploadedFile(currentUser.imageUrl);
      }
      imageUrl = await saveUploadedFile(req.file, `avatar-${userId}`);
    }

    if (imageUrl) {
      await db.query(
        `UPDATE users SET name = $1, email = $2, phone_number = $3, "imageUrl" = $4 WHERE id = $5`,
        [name, email, phone_number || '', imageUrl, userId]
      );
      // Si el usuario es un profesional, también actualizamos su nombre e imagen en la tabla professionals por consistencia
      await db.query(
        `UPDATE professionals SET name = $1, "imageUrl" = $2 WHERE id = $3`,
        [name, imageUrl, userId]
      ).catch(() => {});
    } else {
      await db.query(
        `UPDATE users SET name = $1, email = $2, phone_number = $3 WHERE id = $4`,
        [name, email, phone_number || '', userId]
      );
      await db.query(
        `UPDATE professionals SET name = $1 WHERE id = $2`,
        [name, userId]
      ).catch(() => {});
    }

    // Obtener los datos actualizados del usuario
    const { rows: [updated] } = await db.query('SELECT id, name, email, phone_number, user_type, "imageUrl" FROM users WHERE id = $1', [userId]);

    // Generar un nuevo JWT Token
    const newToken = jwt.sign(
      { id: updated.id, name: updated.name, email: updated.email, phone_number: updated.phone_number, user_type: updated.user_type, imageUrl: updated.imageUrl },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({ message: 'Perfil actualizado con éxito.', token: newToken, user: updated });
  } catch (error) {
    console.error('Error al actualizar perfil de usuario:', error);
    res.status(500).json({ message: 'Error interno en el servidor al actualizar perfil.' });
  }
});

// Endpoint para que un usuario elimine su propia cuenta (Derecho ARCO de revocación de datos - Art. 21 CPE)
app.delete('/api/users/delete-account', authMiddleware, async (req, res) => {
  const userId = req.user.id;

  try {
    // Eliminamos el usuario. Al estar configuradas las claves foráneas con ON DELETE CASCADE,
    // esto eliminará automáticamente las entradas en professionals, wallets, etc.
    await db.query('DELETE FROM users WHERE id = $1', [userId]);

    res.json({ message: 'Tu cuenta y todos tus datos personales asociados han sido eliminados de forma definitiva de SENN FIX.' });
  } catch (error) {
    console.error(`Error al eliminar la cuenta del usuario ${userId}:`, error);
    res.status(500).json({ message: 'Error interno en el servidor al procesar la eliminación de la cuenta.' });
  }
});

// --- Endpoints de Portafolio Profesional (Trabajos Realizados) ---

// 1. Subir una foto al portafolio (Profesionales solamente)
app.post('/api/professionals/portfolio', authMiddleware, upload.single('portfolioPhoto'), async (req, res) => {
  const professionalId = req.user.id;

  if (req.user.user_type !== 'professional') {
    return res.status(403).json({ message: 'Solo los profesionales pueden subir imágenes a su portafolio.' });
  }

  if (!req.file) {
    return res.status(400).json({ message: 'Se requiere subir un archivo de imagen.' });
  }

  if (!isValidImage(req.file)) {
    return res.status(400).json({ message: 'El archivo subido no es una imagen válida.' });
  }

  try {
    // Validar límite máximo de 6 fotos
    const { rows: [{ count }] } = await db.query(
      'SELECT COUNT(*) FROM portfolio_photos WHERE professional_id = $1',
      [professionalId]
    );

    if (parseInt(count) >= 6) {
      return res.status(400).json({ message: 'Has alcanzado el límite máximo de 6 fotos para tu portafolio.' });
    }

    const imageUrl = await saveUploadedFile(req.file, 'portfolio');

    const { rows: [newPhoto] } = await db.query(
      "INSERT INTO portfolio_photos (professional_id, image_url, status) VALUES ($1, $2, 'pending') RETURNING *",
      [professionalId, imageUrl]
    );

    res.status(201).json({
      message: 'Foto de portafolio subida con éxito. Está en espera de aprobación por el administrador.',
      photo: newPhoto
    });
  } catch (error) {
    console.error('Error al guardar foto en portafolio:', error);
    res.status(500).json({ message: 'Error interno en el servidor al guardar la foto.' });
  }
});

// 2. Obtener fotos aprobadas de un profesional específico (Público)
app.get('/api/professionals/:id/portfolio', async (req, res) => {
  const { id } = req.params;
  try {
    const { rows } = await db.query(
      "SELECT id, image_url, status, created_at FROM portfolio_photos WHERE professional_id = $1 AND status = 'approved' ORDER BY created_at DESC",
      [id]
    );
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener portafolio del profesional:', error);
    res.status(500).json({ message: 'Error en el servidor al obtener portafolio.' });
  }
});

// 3. Obtener todas las fotos del portafolio del profesional logueado (Privado)
// Panel del profesional: clientes, trabajos, posición en su oficio y últimas reseñas (solo sus propios datos)
app.get('/api/professionals/me/dashboard', authMiddleware, async (req, res) => {
  if (req.user.user_type !== 'professional') {
    return res.status(403).json({ message: 'Solo los profesionales tienen panel.' });
  }
  const me = req.user.id;
  try {
    const [jobs, clients, ranking, reviews, likes] = await Promise.all([
      db.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
          COUNT(*) FILTER (WHERE status = 'waiting_confirmation')::int AS waiting_confirmation,
          COUNT(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
          COUNT(*) FILTER (WHERE status = 'dispute')::int AS dispute
        FROM jobs WHERE professional_id = $1`, [me]),
      // Clientes = quienes te contrataron o te escribieron por chat (sin contar soporte ni admins)
      db.query(`
        SELECT COUNT(DISTINCT client_id)::int AS total FROM (
          SELECT client_id FROM jobs WHERE professional_id = $1
          UNION
          SELECT CASE WHEN c.user1_id = $1 THEN c.user2_id ELSE c.user1_id END
          FROM conversations c WHERE c.user1_id = $1 OR c.user2_id = $1
        ) t
        JOIN users u ON u.id = t.client_id
        WHERE u.user_type = 'client'`, [me]),
      // Posición entre los profesionales activos del mismo oficio: calificación y luego cantidad de reseñas
      db.query(`
        WITH same AS (
          SELECT p.id, p.specialty,
            RANK() OVER (ORDER BY COALESCE(p.rating, 0) DESC, COALESCE(p.reviews, 0) DESC) AS position,
            COUNT(*) OVER () AS total
          FROM professionals p JOIN users u ON u.id = p.id
          WHERE u.account_status = 'active'
            AND p.specialty = (SELECT specialty FROM professionals WHERE id = $1)
        )
        SELECT specialty, position::int, total::int FROM same WHERE id = $1`, [me]),
      db.query(`
        SELECT r.id, r.rating, r.comment, r.created_at, u.name AS client_name
        FROM reviews r JOIN users u ON u.id = r.reviewer_id
        WHERE r.reviewee_id = $1
        ORDER BY r.created_at DESC LIMIT 5`, [me]),
      db.query(`SELECT COALESCE(SUM(likes_count), 0)::int AS total FROM professional_posts WHERE professional_id = $1 AND status = 'approved'`, [me]),
    ]);
    const { rows: [profile] } = await db.query('SELECT rating, reviews, is_verified FROM professionals WHERE id = $1', [me]);

    res.json({
      clients: clients.rows[0].total,
      jobs: jobs.rows[0],
      ranking: ranking.rows[0] || null,
      rating: Number(profile?.rating) || 0,
      reviewCount: Number(profile?.reviews) || 0,
      verified: Boolean(profile?.is_verified),
      likes: likes.rows[0].total,
      latestReviews: reviews.rows,
    });
  } catch (error) {
    console.error('Error al cargar el panel del profesional:', error);
    res.status(500).json({ message: 'No pudimos cargar tu panel.' });
  }
});

app.get('/api/professionals/my-portfolio', authMiddleware, async (req, res) => {
  const professionalId = req.user.id;
  try {
    const { rows } = await db.query(
      "SELECT id, image_url, status, created_at FROM portfolio_photos WHERE professional_id = $1 ORDER BY created_at DESC",
      [professionalId]
    );
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener portafolio propio:', error);
    res.status(500).json({ message: 'Error en el servidor al obtener tu portafolio.' });
  }
});

// 4. Eliminar una foto de portafolio propio
app.delete('/api/professionals/portfolio/:id', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const professionalId = req.user.id;
  try {
    const { rows: [photo] } = await db.query(
      "SELECT * FROM portfolio_photos WHERE id = $1",
      [id]
    );

    if (!photo) {
      return res.status(404).json({ message: 'Foto no encontrada.' });
    }

    if (photo.professional_id !== professionalId) {
      return res.status(403).json({ message: 'No tienes permiso para eliminar esta foto.' });
    }

    await deleteUploadedFile(photo.image_url);
    await db.query("DELETE FROM portfolio_photos WHERE id = $1", [id]);
    res.json({ message: 'Foto eliminada de tu portafolio con éxito.' });
  } catch (error) {
    console.error('Error al eliminar foto de portafolio:', error);
    res.status(500).json({ message: 'Error interno al eliminar la foto.' });
  }
});

// 5. Listar fotos de portafolio pendientes (Exclusivo Admin)
app.get('/api/admin/pending-portfolio', adminMiddleware, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT p.id, p.image_url, p.status, p.created_at, u.name as professional_name, u.email as professional_email
      FROM portfolio_photos p
      JOIN users u ON p.professional_id = u.id
      WHERE p.status = 'pending'
      ORDER BY p.created_at ASC
    `);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener portafolios pendientes:', error);
    res.status(500).json({ message: 'Error al obtener portafolios pendientes.' });
  }
});

// 6. Aprobar o rechazar fotos de portafolio (Exclusivo Admin)
app.put('/api/admin/portfolio/:id/verify', adminMiddleware, async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (status !== 'approved' && status !== 'rejected') {
    return res.status(400).json({ message: 'El estado debe ser approved o rejected.' });
  }

  try {
    const { rows: [photo] } = await db.query(
      "SELECT professional_id FROM portfolio_photos WHERE id = $1",
      [id]
    );
    if (!photo) {
      return res.status(404).json({ message: 'Foto de portafolio no encontrada.' });
    }

    await db.query(
      "UPDATE portfolio_photos SET status = $1 WHERE id = $2",
      [status, id]
    );

    const statusText = status === 'approved' ? 'aprobada' : 'rechazada';
    await db.query(
      "INSERT INTO notifications (user_id, title, content, type, related_id) VALUES ($1, $2, $3, $4, $5)",
      [
        photo.professional_id,
        'Galería de fotos actualizada',
        `Tu foto de portafolio ha sido ${statusText} por el administrador.`,
        'photo_verified',
        id
      ]
    );

    res.json({ message: `Foto de portafolio marcada como ${status === 'approved' ? 'aprobada' : 'rechazada'}.` });
  } catch (error) {
    console.error('Error al verificar foto de portafolio:', error);
    res.status(500).json({ message: 'Error al cambiar estado de verificación de foto.' });
  }
});

// 7. Listar publicaciones de explorar pendientes (Exclusivo Admin)
app.get('/api/admin/pending-posts', adminMiddleware, async (req, res) => {
  try {
    const query = `
      SELECT 
        pt.id,
        pt.professional_id,
        pt.image_url,
        pt.description,
        pt.likes_count,
        pt.created_at,
        pt.status,
        p.specialty,
        u.name AS professional_name,
        u.email AS professional_email
      FROM professional_posts pt
      JOIN professionals p ON pt.professional_id = p.id
      JOIN users u ON p.id = u.id
      WHERE pt.status = 'pending'
      ORDER BY pt.created_at DESC
    `;
    const { rows } = await db.query(query);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener publicaciones pendientes:', error);
    res.status(500).json({ message: 'Error al obtener publicaciones pendientes.' });
  }
});

// 8. Aprobar o rechazar publicaciones de explorar (Exclusivo Admin)
app.put('/api/admin/posts/:id/verify', adminMiddleware, async (req, res) => {
  const { id } = req.params;
  const { status } = req.body; // 'approved' o 'rejected'

  if (status !== 'approved' && status !== 'rejected') {
    return res.status(400).json({ message: 'El estado debe ser approved o rejected.' });
  }

  try {
    const { rows: [post] } = await db.query(
      "SELECT professional_id, image_url FROM professional_posts WHERE id = $1",
      [id]
    );
    if (!post) {
      return res.status(404).json({ message: 'Publicación no encontrada.' });
    }

    if (status === 'rejected') {
      const filePath = path.join(uploadsDir, path.basename(post.image_url));
      try {
        await fs.promises.unlink(filePath);
      } catch (fileErr) {
        console.warn('No se pudo borrar el archivo de imagen de publicación rechazada:', fileErr.message);
      }
      await db.query('DELETE FROM professional_posts WHERE id = $1', [id]);
    } else {
      await db.query(
        "UPDATE professional_posts SET status = 'approved' WHERE id = $1",
        [id]
      );
    }

    const statusText = status === 'approved' ? 'aprobada' : 'rechazada';
    await db.query(
      "INSERT INTO notifications (user_id, title, content, type, related_id) VALUES ($1, $2, $3, $4, $5)",
      [
        post.professional_id,
        'Publicación en Explorar moderada',
        `Tu publicación de promoción ha sido ${statusText} por el administrador.`,
        'post_verified',
        id
      ]
    );

    res.json({ message: `Publicación marcada como ${statusText}.` });
  } catch (error) {
    console.error('Error al verificar publicación de explorar:', error);
    res.status(500).json({ message: 'Error al cambiar estado de verificación de publicación.' });
  }
});

// --- Auth Endpoints ---

// Endpoint para registrar un nuevo usuario (Cliente)
app.post('/api/register', registerLimiter, async (req, res) => {
  // Trampa para robots: el campo "website" está oculto para las personas. Si llega completado se
  // responde como si el registro hubiera salido bien, sin crear nada, para no darle pistas al robot.
  if (req.body?.website) {
    console.warn('Registro bloqueado por la trampa antirrobots');
    return res.status(201).json({ message: 'Usuario registrado con éxito.' });
  }
  const { name, email, password, birth_date, identity_card, phone_verification_token } = req.body;
  // Seguridad: el tipo de usuario NUNCA se toma del cliente (evita registrarse como 'admin').
  // Los profesionales se registran por /api/register-professional.
  const user_type = 'client';
  const phone_number = normalizeBolivianPhone(req.body.phone_number);

  if (!name || !email || !password || !phone_number || !birth_date) {
    return res.status(400).json({ message: 'Nombre, email, contraseña, teléfono y fecha de nacimiento son requeridos.' });
  }

  const passwordError = validatePassword(password);
  if (passwordError) {
    return res.status(400).json({ message: passwordError });
  }

  const inputError = validateBirthDate(birth_date)
    || (identity_card && !/^[0-9A-Za-z-]{4,20}$/.test(identity_card) && 'El número de C.I. solo puede tener números, letras y guiones.')
    || (String(name).trim().length > 100 && 'El nombre es demasiado largo.')
    || blacklistError(name);
  if (inputError) {
    return res.status(400).json({ message: inputError });
  }

  // Con WhatsApp configurado el celular debe estar verificado (no hay forma de omitirlo)
  const phoneVerified = phoneVerification.isPhoneVerified(phone_verification_token, phone_number);
  if (!phoneVerified && isPhoneVerificationRequired()) {
    return res.status(403).json({ code: 'PHONE_NOT_VERIFIED', message: 'Debes verificar tu número de celular por WhatsApp antes de registrarte.' });
  }

  try {
    // Verificar si el usuario ya existe
    const { rows: [existingUser] } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    if (existingUser) {
      return res.status(409).json({ message: 'El correo electrónico ya está en uso.' });
    }
    // Verificar si el teléfono ya existe
    const { rows: [existingPhone] } = await db.query('SELECT * FROM users WHERE phone_number = $1', [phone_number]);
    if (existingPhone) {
      return res.status(409).json({ message: 'El número de teléfono ya está en uso.' });
    }

    // Encriptar la contraseña
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // Generar una URL de avatar por defecto para el nuevo usuario
    const imageUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random&color=fff`;

    // Regla: Aprobación automática de clientes mayores de edad. Menores quedan pendientes.
    const age = calculateAge(birth_date);
    const account_status = age < 18 ? 'pending' : 'active';

    // Insertar el nuevo usuario
    const { rows: [newUser] } = await db.query(
      'INSERT INTO users (name, email, password_hash, user_type, "imageUrl", phone_number, birth_date, identity_card, account_status, phone_verified) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id',
      [name, email, passwordHash, user_type, imageUrl, phone_number, birth_date, identity_card || null, account_status, phoneVerified]
    );

    // Insertar notificación legal de bienvenida
    await db.query(
      'INSERT INTO notifications (user_id, title, content, type) VALUES ($1, $2, $3, $4)',
      [
        newUser.id,
        'Políticas de Privacidad y Términos Aceptados',
        'Has aceptado la Política de Privacidad, los Términos y Condiciones y los Términos de Deslinde Laboral de SENN FIX al registrarte.',
        'legal'
      ]
    );

    res.status(201).json({ message: 'Usuario registrado con éxito.', userId: newUser.id });
  } catch (error) {
    console.error('Error en el registro:', error);
    res.status(500).json({ message: 'Error al registrar el usuario.' });
  }
});

// Endpoint para registrar un nuevo profesional (usuario + perfil)
app.post('/api/register-professional', registerLimiter, upload.fields([
  { name: 'profileImage', maxCount: 1 },
  { name: 'defensoriaPermit', maxCount: 1 },
  { name: 'ci_front', maxCount: 1 },
  { name: 'ci_back', maxCount: 1 },
  { name: 'felcc_rejap', maxCount: 1 },
  { name: 'academic_certificate', maxCount: 1 }
]), async (req, res) => {
  // Trampa para robots: el campo "website" está oculto para las personas. Si llega completado se
  // responde como si el registro hubiera salido bien, sin crear nada, para no darle pistas al robot.
  if (req.body?.website) {
    console.warn('Registro bloqueado por la trampa antirrobots');
    return res.status(201).json({ message: 'Usuario registrado con éxito.' });
  }
  const {
    name, email, password, specialty, bio, identity_card, birth_date,
    services_offered, has_store, store_address, latitude, longitude,
    legal_accepted, tutor_name, tutor_phone, action_radius, hashtags, is_company,
    phone_verification_token
  } = req.body;
  const phone_number = normalizeBolivianPhone(req.body.phone_number);

  if (!phone_number) {
    return res.status(400).json({ message: 'El número debe ser un celular válido de Bolivia (8 dígitos, empezando con 6 o 7).' });
  }
  // Con WhatsApp configurado el celular debe estar verificado (no hay forma de omitirlo)
  const phoneVerified = phoneVerification.isPhoneVerified(phone_verification_token, phone_number);
  if (!phoneVerified && isPhoneVerificationRequired()) {
    return res.status(403).json({ code: 'PHONE_NOT_VERIFIED', message: 'Debes verificar tu número de celular por WhatsApp antes de registrarte.' });
  }
  // El carnet/NIT se usa en nombres de archivo: solo letras, números y guiones
  if (req.body.identity_card && !/^[0-9A-Za-z-]{4,20}$/.test(req.body.identity_card)) {
    return res.status(400).json({ message: 'El número de C.I. o NIT solo puede tener letras, números y guiones.' });
  }

  const passwordError = validatePassword(password);
  if (passwordError) {
    return res.status(400).json({ message: passwordError });
  }

  const isCompany = is_company === 'true' || is_company === true;

  const birthError = validateBirthDate(birth_date, { isCompany });
  if (birthError) {
    return res.status(400).json({ message: birthError });
  }
  if (tutor_phone && !normalizeBolivianPhone(tutor_phone)) {
    return res.status(400).json({ message: 'El celular del tutor debe ser un celular válido de Bolivia (8 dígitos, empezando con 6 o 7).' });
  }
  if (blacklistError(name)) {
    return res.status(400).json({ message: blacklistError(name) });
  }

  // --- Validación de Contenido ---
  const contentToValidate = `${bio || ''} ${services_offered || ''} ${specialty || ''}`;
  const hasBlacklistedContent = containsBlacklistedWords(contentToValidate);

  // Regla: Asegurarse de que el usuario marque como aceptadas las políticas.
  if (legal_accepted !== 'true') {
    return res.status(400).json({ message: 'Debes aceptar las políticas de "No Relación Laboral" para registrarte.' });
  }

  if (!name || !email || !password || !specialty || !bio || !identity_card || !phone_number || !birth_date) {
    return res.status(400).json({ message: 'Por favor, completa todos los campos obligatorios.' });
  }

  // Validación para imágenes de CI / NIT
  if (!req.files || !req.files.ci_front || !req.files.ci_back) {
    return res.status(400).json({ message: 'Se requieren las imágenes del anverso y reverso del documento (C.I. o NIT).' });
  }

  // Regla: Si es menor de 18 (y no es empresa), exigir campos de tutor y permiso.
  const age = calculateAge(birth_date);

  const client = await db.connect();
  try {
    // Lógica de Menores (Ley 548): Solo aplica a profesionales individuales, no a empresas/negocios
    if (!isCompany) {
      if (age < 14) {
        return res.status(403).json({ message: 'Debes tener al menos 14 años para registrarte como profesional.' });
      }
      if (age >= 14 && age < 18) {
        if (!tutor_name || !tutor_phone || !req.files || !req.files.defensoriaPermit) {
          return res.status(400).json({ message: 'Para menores de edad, se requiere el nombre y teléfono del tutor, y adjuntar el permiso de la defensoría.' });
        }
        if (specialty) {
          const { rows: [service] } = await client.query('SELECT is_high_risk FROM services WHERE name = $1', [specialty]);
          if (service && service.is_high_risk) {
            return res.status(403).json({ message: `Registro bloqueado. Según la Ley 548, los menores de edad no pueden realizar trabajos de alto riesgo como "${specialty}".` });
          }
        }
      }
    }

    // --- VALIDACIÓN DE ARCHIVOS SUBIDOS (Seguridad y Mimetypes) ---
    if (req.files) {
      if (req.files.profileImage) {
        if (!isValidImage(req.files.profileImage[0])) {
          return res.status(400).json({ message: 'El archivo de la foto de perfil no es una imagen válida.' });
        }
      }
      if (req.files.defensoriaPermit) {
        if (!isValidPrivateFile(req.files.defensoriaPermit[0])) {
          return res.status(400).json({ message: 'El archivo del permiso de la defensoría debe ser un documento PDF o una imagen válida.' });
        }
      }
      if (req.files.ci_front) {
        if (!isValidImage(req.files.ci_front[0])) {
          return res.status(400).json({ message: 'El archivo del anverso del carnet no es una imagen válida.' });
        }
      }
      if (req.files.ci_back) {
        if (!isValidImage(req.files.ci_back[0])) {
          return res.status(400).json({ message: 'El archivo del reverso del carnet no es una imagen válida.' });
        }
      }
      if (req.files.felcc_rejap) {
        if (!isValidPrivateFile(req.files.felcc_rejap[0])) {
          return res.status(400).json({ message: 'El archivo del certificado FELCC/REJAP debe ser un documento PDF o una imagen válida.' });
        }
      }
      if (req.files.academic_certificate) {
        if (!isValidPrivateFile(req.files.academic_certificate[0])) {
          return res.status(400).json({ message: 'El archivo del certificado académico debe ser un documento PDF o una imagen válida.' });
        }
      }
    }

    // Iniciar transacción
    await client.query('BEGIN');

    // Verificar duplicados
    const { rows: [existingUser] } = await client.query('SELECT * FROM users WHERE email = $1', [email]);
    if (existingUser) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'El correo electrónico ya está en uso.' });
    }
    const { rows: [existingPhone] } = await client.query('SELECT * FROM users WHERE phone_number = $1', [phone_number]);
    if (existingPhone) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'El número de teléfono ya está en uso.' });
    }

    // --- PROCESAMIENTO DE ARCHIVOS ---

    // 1. Procesar imagen de perfil (pública)
    let imageUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random&color=fff&size=128`;
    if (req.files.profileImage) {
      const file = req.files.profileImage[0];
      imageUrl = await saveUploadedFile(file, 'profile');
    }

    // 2. Procesar permiso de la defensoría (público)
    let defensoriaPermitUrl = null;
    if (age < 18 && req.files.defensoriaPermit) {
      const file = req.files.defensoriaPermit[0];
      defensoriaPermitUrl = await saveUploadedFile(file, 'permit', true);
    }

    // 3. Procesar imágenes de CI con marca de agua (privado)
    const ciFrontUrl = await watermarkAndSave(req.files.ci_front[0].buffer, `ci-front-${identity_card}`);
    const ciBackUrl = await watermarkAndSave(req.files.ci_back[0].buffer, `ci-back-${identity_card}`);

    // 4. Procesar certificado FELCC/REJAP (privado, opcional)
    let felccRejapUrl = null;
    if (req.files.felcc_rejap) {
      const file = req.files.felcc_rejap[0];
      felccRejapUrl = await saveUploadedFile(file, 'felcc-rejap', true);
    }

    // 5. Procesar Título Académico / Certificado (privado, opcional)
    let academicCertificateUrl = null;
    if (req.files && req.files.academic_certificate) {
      const file = req.files.academic_certificate[0];
      academicCertificateUrl = await saveUploadedFile(file, 'academic', true);
    }

    // Crear registro en la tabla 'users'
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);
    const user_type = 'professional';
    const account_status = hasBlacklistedContent ? 'suspended' : 'pending'; // Regla: El estado de cuenta se determina por el contenido.
    const is_online = false; // Por defecto, un nuevo profesional no está online.

    const userInsertQuery = `
      INSERT INTO users (
          name, email, password_hash, user_type, phone_number, birth_date, legal_accepted, "imageUrl", account_status, identity_card, phone_verified
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id, "imageUrl"
    `;
    const userInsertParams = [
      name, email, passwordHash, 'professional', phone_number, birth_date,
      true, // legal_accepted
      imageUrl,
      account_status,
      identity_card,
      phoneVerified
    ];

    const { rows: [userResult] } = await client.query(
      userInsertQuery,
      userInsertParams
    );
    const newUserId = userResult.id;

    // Crear registro en la tabla 'professionals'
    // Se inicializan is_online, current_latitude, current_longitude, action_radius
    const normalizedHashtags = normalizeHashtags(hashtags);
    await client.query(
      `INSERT INTO professionals (id, name, specialty, bio, "imageUrl", services_offered, has_store, store_address, latitude, longitude, identity_card_num, ci_front_url, ci_back_url, is_minor, defensoria_permit_url, tutor_name, tutor_phone, felcc_rejap_url, academic_certificate_url, is_online, current_latitude, current_longitude, action_radius, hashtags) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)`,
      [
        newUserId,
        name,
        specialty,
        bio,
        userResult.imageUrl,
        services_offered || '',
        has_store === 'true' || has_store === true,
        store_address || '',
        latitude ? parseFloat(latitude) : null,
        longitude ? parseFloat(longitude) : null,
        identity_card,
        ciFrontUrl, ciBackUrl,
        age < 18,
        defensoriaPermitUrl,
        tutor_name || null,
        tutor_phone || null,
        felccRejapUrl,
        academicCertificateUrl,
        is_online,
        null,
        null,
        clampRadius(action_radius),
        normalizedHashtags
      ]
    );

    // Insertar notificación legal de bienvenida para profesionales
    await client.query(
      'INSERT INTO notifications (user_id, title, content, type) VALUES ($1, $2, $3, $4)',
      [
        newUserId,
        'Políticas de Privacidad y Términos Aceptados',
        'Has aceptado la Política de Privacidad, los Términos y Condiciones y los Términos de Deslinde Laboral (Política de No Relación Laboral) de SENN FIX al registrarte como profesional.',
        'legal'
      ]
    );

    // Confirmar transacción
    await client.query('COMMIT');

    let responseMessage = 'Perfil profesional creado con éxito. Su cuenta está pendiente de aprobación.';
    if (hasBlacklistedContent) {
      responseMessage = 'Perfil creado, pero ha sido suspendido para revisión por contenido no permitido.';
    }

    res.status(201).json({ message: responseMessage, userId: newUserId });

  } catch (error) {
    await client.query('ROLLBACK'); // Revertir en caso de error
    console.error('Error en el registro profesional:', error);
    if (error.code === '42703') { // 'undefined_column' en postgres, indica un posible desajuste del esquema
      return res.status(500).json({ message: `Error en el servidor. La columna '${error.column}' no existe. Verifica que la estructura de la base de datos (Neon) coincida con el código.` });
    }
    res.status(500).json({ message: 'Error interno al registrar el perfil profesional.' });
  } finally {
    client.release();
  }
});

// Endpoint para ACTUALIZAR un perfil profesional
app.put('/api/professionals/:id', authMiddleware, upload.fields([
  { name: 'profileImage', maxCount: 1 },
  { name: 'felcc_rejap', maxCount: 1 }
]), async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;

  // Verificación de autorización: solo el propio usuario puede editar su perfil
  if (id !== userId) {
    return res.status(403).json({ message: 'No tienes permiso para editar este perfil.' });
  }

  const { name, specialty, bio, services_offered, has_store, store_address, latitude, longitude, felcc_rejap_url: existingFelccRejapUrl, action_radius, hashtags, phone_verification_token } = req.body;

  const client = await db.connect();
  // --- Validación de Contenido ---
  const contentToValidate = `${bio || ''} ${services_offered || ''} ${specialty || ''}`;
  const hasBlacklistedContent = containsBlacklistedWords(contentToValidate);

  if (blacklistError(name) || invalidCoordinates(latitude, longitude)) {
    client.release();
    return res.status(400).json({ message: blacklistError(name) || 'La ubicación no es válida.' });
  }

  try {
    const phoneUpdate = await resolvePhoneUpdate(userId, req.body.phone_number, phone_verification_token);
    if (phoneUpdate.status) {
      return res.status(phoneUpdate.status).json(phoneUpdate.body);
    }
    const phone_number = phoneUpdate.phone;

    // --- VALIDACIÓN DE ARCHIVOS SUBIDOS (Seguridad y Mimetypes) ---
    if (req.files) {
      if (req.files.profileImage) {
        if (!isValidImage(req.files.profileImage[0])) {
          return res.status(400).json({ message: 'El archivo de la foto de perfil no es una imagen válida.' });
        }
      }
      if (req.files.felcc_rejap) {
        if (!isValidPrivateFile(req.files.felcc_rejap[0])) {
          return res.status(400).json({ message: 'El archivo del certificado FELCC/REJAP debe ser un documento PDF o una imagen válida.' });
        }
      }
    }

    await client.query('BEGIN');

    // --- Validación Ley 548: Menores y especialidades de alto riesgo ---
    if (specialty) {
      const { rows: [service] } = await client.query('SELECT is_high_risk FROM services WHERE name = $1', [specialty]);
      if (service && service.is_high_risk) {
        // Obtener la fecha de nacimiento de la tabla users
        const { rows: [usr] } = await client.query('SELECT birth_date FROM users WHERE id = $1', [id]);
        if (usr) {
          const age = calculateAge(usr.birth_date);
          if (age < 18) {
            await client.query('ROLLBACK');
            return res.status(403).json({ message: `Actualización bloqueada. Según la Ley 548, los menores de edad no pueden realizar trabajos de alto riesgo como "${specialty}".` });
          }
        }
      }
    }

    const { rows: [professional] } = await client.query('SELECT "imageUrl", felcc_rejap_url, is_online, current_latitude, current_longitude FROM professionals WHERE id = $1', [id]);
    if (!professional) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Perfil profesional no encontrado.' });
    }

    // --- Procesamiento de profileImage ---
    let newImageUrl = professional.imageUrl;
    if (req.files && req.files.profileImage) {
      const file = req.files.profileImage[0];
      if (professional.imageUrl) {
        await deleteUploadedFile(professional.imageUrl);
      }
      newImageUrl = await saveUploadedFile(file, 'profile');
    }

    // --- Procesamiento de felcc_rejap ---
    let newFelccRejapUrl = existingFelccRejapUrl === 'null' ? null : professional.felcc_rejap_url; // Si el frontend envía 'null' o se elimina
    if (req.files && req.files.felcc_rejap) {
      const file = req.files.felcc_rejap[0];
      if (professional.felcc_rejap_url) {
        await deleteUploadedFile(professional.felcc_rejap_url);
      }
      newFelccRejapUrl = await saveUploadedFile(file, 'felcc-rejap', true);
    }

    // 1. Actualizar la tabla 'professionals'
    const normalizedHashtags = normalizeHashtags(hashtags);
    await client.query(
      `UPDATE professionals SET 
        name = $1, specialty = $2, bio = $3, services_offered = $4, 
        has_store = $5, store_address = $6, latitude = $7, longitude = $8, "imageUrl" = $9,
        felcc_rejap_url = $10, action_radius = $11, hashtags = $12 WHERE id = $13`,
      [name, specialty, bio, services_offered, has_store === 'true', store_address, latitude, longitude, newImageUrl, newFelccRejapUrl, clampRadius(action_radius), normalizedHashtags, id]
    );

    // 2. Actualizar la tabla 'users' para mantener la consistencia
    // Si se detecta contenido prohibido, se suspende la cuenta.
    if (hasBlacklistedContent) {
      await client.query(
        `UPDATE users SET name = $1, "imageUrl" = $2, phone_number = $3, account_status = 'suspended' WHERE id = $4`,
        [name, newImageUrl, phone_number, id]
      );
    } else {
      await client.query(
        `UPDATE users SET name = $1, "imageUrl" = $2, phone_number = $3 WHERE id = $4`,
        [name, newImageUrl, phone_number, id]
      );
    }

    await client.query('COMMIT');

    // Si la cuenta fue suspendida, no se debe generar un nuevo token válido para la sesión.
    if (hasBlacklistedContent) {
      return res.json({
        message: 'Tu perfil ha sido suspendido para revisión por contener términos no permitidos.',
        suspended: true
      });
    }

    // Después de una actualización exitosa, genera un nuevo token con la información actualizada
    const { rows: [updatedUser] } = await client.query('SELECT id, name, email, phone_number, user_type, "imageUrl" FROM users WHERE id = $1', [id]);
    const newToken = jwt.sign(
      { id: updatedUser.id, name: updatedUser.name, email: updatedUser.email, phone_number: updatedUser.phone_number, user_type: updatedUser.user_type, imageUrl: updatedUser.imageUrl },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({ message: 'Perfil actualizado con éxito', imageUrl: newImageUrl, token: newToken });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al actualizar el perfil profesional:', error);
    res.status(500).json({ message: 'Error en el servidor al actualizar el perfil.' });
  } finally {
    client.release();
  }
});

// Endpoint para actualizar el estado online/offline del profesional
app.put('/api/professionals/:id/online-status', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { is_online } = req.body;

  if (id !== req.user.id) {
    return res.status(403).json({ message: 'No tienes permiso para actualizar este perfil.' });
  }

  try {
    await db.query(
      'UPDATE professionals SET is_online = $1 WHERE id = $2',
      [is_online, id]
    );
    if (is_online === true || is_online === 'true') {
      notifyClientsOfNearbyProfessional(id);
    }
    res.json({ message: 'Estado online actualizado.' });
  } catch (error) {
    console.error('Error al actualizar estado online:', error);
    res.status(500).json({ message: 'Error en el servidor al actualizar estado online.' });
  }
});

// Endpoint para registrar la ubicación en tiempo real de un profesional
app.put('/api/professionals/:id/location', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { latitude, longitude } = req.body;

  if (id !== req.user.id) {
    return res.status(403).json({ message: 'No tienes permiso para actualizar esta ubicación.' });
  }
  if (latitude == null || longitude == null || invalidCoordinates(latitude, longitude)) {
    return res.status(400).json({ message: 'La ubicación no es válida.' });
  }

  try {
    await db.query(
      'UPDATE professionals SET current_latitude = $1, current_longitude = $2, last_location_update = CURRENT_TIMESTAMP WHERE id = $3',
      [latitude, longitude, id]
    );
    res.json({ message: 'Ubicación en tiempo real actualizada.' });
  } catch (error) {
    console.error('Error al actualizar ubicación:', error);
    res.status(500).json({ message: 'Error en el servidor al actualizar ubicación.' });
  }
});


// Endpoint para iniciar sesión
app.post('/api/login', loginLimiter, async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Email y contraseña son requeridos.' });
  }

  try {
    const { rows: [user] } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ message: 'El correo o la contraseña son incorrectos.' });
    }

    // Verificar estado de la cuenta
    if (user.account_status === 'pending') {
      return res.status(403).json({ code: 'ACCOUNT_PENDING', message: 'Su cuenta está pendiente a aprobación.' });
    }
    if (user.account_status !== 'active') {
      return res.status(403).json({ message: `Tu cuenta está ${user.account_status}. Contacta a soporte.` });
    }

    // Generar el token JWT
    const token = jwt.sign(
      { id: user.id, name: user.name, email: user.email, phone_number: user.phone_number, user_type: user.user_type, imageUrl: user.imageUrl },
      JWT_SECRET,
      { expiresIn: '7d' } // El token expira en 7 días
    );

    res.json({ message: 'Inicio de sesión exitoso.', token });
  } catch (error) {
    console.error('Error en el inicio de sesión:', error);
    res.status(500).json({ message: 'Error en el servidor.' });
  }
});

// --- Chat Endpoints (Protegidos) ---

// Endpoint para obtener la lista de conversaciones del usuario logueado
app.get('/api/chats', authMiddleware, async (req, res) => {
  const userId = req.user.id;
  try {
    // Esta consulta es compleja: une conversaciones con usuarios para obtener los datos del "otro" participante.
    // También obtiene el último mensaje de cada conversación para la vista previa.
    const { rows: conversations } = await db.query(`
      SELECT
        c.id,
        c.updated_at,
        u.id as other_user_id,
        u.name as other_user_name,
        u."imageUrl" as other_user_avatar,
        (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message,
        (SELECT created_at FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_time
      FROM conversations c
      JOIN users u ON (u.id = c.user1_id OR u.id = c.user2_id) AND u.id != $1
      WHERE c.user1_id = $2 OR c.user2_id = $3
      ORDER BY c.updated_at DESC
    `, [userId, userId, userId]);
    res.json(conversations);
  } catch (error) {
    console.error('Error al obtener conversaciones:', error);
    res.status(500).json({ message: 'Error en el servidor' });
  }
});

// Endpoint para iniciar una conversación (o encontrar una existente)
app.post('/api/chats/start', authMiddleware, async (req, res) => {
  const { recipientId } = req.body;
  const senderId = req.user.id;

  if (!recipientId || senderId === recipientId) {
    return res.status(400).json({ message: 'ID de destinatario inválido.' });
  }

  try {
    const user1 = senderId < recipientId ? senderId : recipientId;
    const user2 = senderId > recipientId ? senderId : recipientId;

    let { rows: [conversation] } = await db.query('SELECT * FROM conversations WHERE user1_id = $1 AND user2_id = $2', [user1, user2]);

    if (!conversation) {
      const { rows: [newConversation] } = await db.query('INSERT INTO conversations (user1_id, user2_id) VALUES ($1, $2) RETURNING id', [user1, user2]);
      conversation = { id: newConversation.id };
    }
    res.status(201).json({ conversationId: conversation.id });
  } catch (error) {
    console.error('Error al iniciar conversación:', error);
    res.status(500).json({ message: 'Error en el servidor' });
  }
});

// Endpoint para iniciar o recuperar un chat de soporte con el administrador
app.post('/api/chats/support', authMiddleware, async (req, res) => {
  const senderId = req.user.id;
  try {
    // Buscar al usuario administrador con correo admin@gmail.com para soporte
    const { rows: [adminUser] } = await db.query("SELECT id FROM users WHERE email = 'admin@gmail.com' LIMIT 1");
    if (!adminUser) {
      return res.status(404).json({ message: 'No se encontró el administrador con correo admin@gmail.com para soporte.' });
    }

    const recipientId = adminUser.id;
    if (senderId === recipientId) {
      return res.status(400).json({ message: 'No puedes abrir un chat de soporte contigo mismo.' });
    }

    const user1 = senderId < recipientId ? senderId : recipientId;
    const user2 = senderId > recipientId ? senderId : recipientId;

    let { rows: [conversation] } = await db.query('SELECT * FROM conversations WHERE user1_id = $1 AND user2_id = $2', [user1, user2]);

    if (!conversation) {
      const { rows: [newConversation] } = await db.query('INSERT INTO conversations (user1_id, user2_id) VALUES ($1, $2) RETURNING id', [user1, user2]);
      conversation = { id: newConversation.id };
    }
    res.status(201).json({ conversationId: conversation.id });
  } catch (error) {
    console.error('Error al iniciar conversación de soporte:', error);
    res.status(500).json({ message: 'Error en el servidor' });
  }
});

// Endpoint para obtener los mensajes de una conversación
app.get('/api/chats/:conversationId', authMiddleware, async (req, res) => {
  const { conversationId } = req.params;
  const userId = req.user.id;

  try {
    // Verificar que el usuario es parte de la conversación
    const { rows: [conversation] } = await db.query(
      'SELECT * FROM conversations WHERE id = $1 AND (user1_id = $2 OR user2_id = $3)',
      [conversationId, userId, userId]
    );

    if (!conversation) {
      return res.status(403).json({ message: 'No tienes permiso para ver esta conversación.' });
    }

    const { rows: messages } = await db.query(
      'SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC',
      [conversationId]
    );

    // Obtener datos del otro usuario para la cabecera del chat
    const otherUserId = userId == conversation.user1_id ? conversation.user2_id : conversation.user1_id;
    const { rows: [otherUser] } = await db.query('SELECT id, name, "imageUrl", user_type FROM users WHERE id = $1', [otherUserId]);

    res.json({ messages, otherUser });
  } catch (error) {
    console.error('Error al obtener mensajes:', error);
    res.status(500).json({ message: 'Error en el servidor' });
  }
});

// Endpoint para enviar un mensaje
app.post('/api/chats/:conversationId', authMiddleware, async (req, res) => {
  const { conversationId } = req.params;
  const { content } = req.body;
  const senderId = req.user.id;

  if (!content) {
    return res.status(400).json({ message: 'El contenido del mensaje no puede estar vacío.' });
  }

  const client = await db.connect();
  try {
    const { rows: [conversation] } = await client.query(
      'SELECT * FROM conversations WHERE id = $1 AND (user1_id = $2 OR user2_id = $3)',
      [conversationId, senderId, senderId]
    );

    if (!conversation) {
      return res.status(403).json({ message: 'No tienes permiso para enviar mensajes a esta conversación.' });
    }

    // Usamos una transacción para asegurar que ambas operaciones (insertar y actualizar) se completen
    await client.query('BEGIN');
    const { rows: [newMessage] } = await client.query(
      'INSERT INTO messages (conversation_id, sender_id, content) VALUES ($1, $2, $3) RETURNING *',
      [conversationId, senderId, content]
    );
    await client.query(
      'UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = $1',
      [conversationId]
    );

    // Crear notificación para el destinatario
    const otherUserId = senderId == conversation.user1_id ? conversation.user2_id : conversation.user1_id;
    await client.query(
      "INSERT INTO notifications (user_id, title, content, type, related_id) VALUES ($1, $2, $3, $4, $5)",
      [otherUserId, 'Nuevo mensaje', `Has recibido un nuevo mensaje de ${req.user.name}`, 'new_message', conversationId]
    );

    await client.query('COMMIT');

    res.status(201).json(newMessage);

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al enviar mensaje:', error);
    res.status(500).json({ message: 'Error en el servidor' });
  } finally {
    client.release();
  }
});

// --- Database and Notifications Setup ---

// --- Database and Notifications Setup ---

async function initDatabase() {
  try {
    // 1. Verificar si existen last_latitude y last_longitude en la tabla 'users'
    const { rows: columns } = await db.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'users' AND column_name IN ('last_latitude', 'last_longitude')
    `);

    if (columns.length < 2) {
      console.log('Migración: Agregando coordenadas last_latitude y last_longitude a la tabla users...');
      await db.query(`
        ALTER TABLE users 
        ADD COLUMN IF NOT EXISTS last_latitude DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS last_longitude DOUBLE PRECISION
      `);
    }

    // 2. Crear la tabla de notificaciones si no existe
    await db.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        type VARCHAR(50) NOT NULL,
        is_read BOOLEAN DEFAULT FALSE,
        related_id INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 3. Verificar si existe la columna sponsorship_level en professionals
    const { rows: proCols } = await db.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'professionals' AND column_name = 'sponsorship_level'
    `);

    if (proCols.length === 0) {
      console.log('Migración: Agregando columna sponsorship_level a professionals...');
      await db.query(`
        ALTER TABLE professionals 
        ADD COLUMN IF NOT EXISTS sponsorship_level INTEGER DEFAULT 0
      `);
    }

    // 3b. Verificar si existe la columna hashtags en professionals
    const { rows: hashCols } = await db.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'professionals' AND column_name = 'hashtags'
    `);

    if (hashCols.length === 0) {
      console.log('Migración: Agregando columna hashtags a professionals...');
      await db.query(`
        ALTER TABLE professionals 
        ADD COLUMN IF NOT EXISTS hashtags TEXT
      `);
      
      try {
        await db.query(`CREATE INDEX IF NOT EXISTS idx_professionals_hashtags ON professionals(hashtags)`);
      } catch (indexErr) {
        console.warn('Advertencia al crear índice idx_professionals_hashtags:', indexErr.message);
      }
    }

    // 4. Crear la tabla de publicaciones de profesionales
    await db.query(`
      CREATE TABLE IF NOT EXISTS professional_posts (
        id SERIAL PRIMARY KEY,
        professional_id INTEGER NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
        image_url VARCHAR(255) NOT NULL,
        description TEXT,
        likes_count INTEGER DEFAULT 0,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Migración: Asegurarse de que exista la columna status en professional_posts
    const { rows: postCols } = await db.query(`
      SELECT column_name FROM information_schema.columns 
      WHERE table_name = 'professional_posts' AND column_name = 'status'
    `);

    if (postCols.length === 0) {
      console.log('Migración: Agregando columna status a professional_posts...');
      await db.query(`
        ALTER TABLE professional_posts 
        ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'pending'
      `);
      // Marcar los de prueba sembrados como aprobados
      await db.query(`UPDATE professional_posts SET status = 'approved'`);
    }

    // 4b. Crear la tabla de alertas de seguridad administrativa
    await db.query(`
      CREATE TABLE IF NOT EXISTS admin_alerts (
        id SERIAL PRIMARY KEY,
        alert_type VARCHAR(50) NOT NULL,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        details TEXT NOT NULL,
        status VARCHAR(20) DEFAULT 'open',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 4c. Crear la tabla de denuncias/reclamos si no existe
    await db.query(`
      CREATE TABLE IF NOT EXISTS complaints (
        id SERIAL PRIMARY KEY,
        reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reported_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
        reason VARCHAR(255) NOT NULL,
        details TEXT NOT NULL,
        status VARCHAR(50) DEFAULT 'open',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 4d. Crear la tabla de fotos de portafolio si no existe
    await db.query(`
      CREATE TABLE IF NOT EXISTS portfolio_photos (
        id SERIAL PRIMARY KEY,
        professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
        image_url VARCHAR(255) NOT NULL,
        status VARCHAR(50) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 5. Eliminar cualquier publicación de prueba de Explorar existente en la base de datos
    console.log('Migración: Eliminando publicaciones de prueba existentes...');
    await db.query(`
      DELETE FROM professional_posts 
      WHERE image_url IN (
        'uploads/portfolio-1783130284683.png',
        'uploads/portfolio-1783130381860.png',
        'uploads/profile-1783129205869.png',
        'uploads/profile-1783107324365.jpeg',
        'uploads/profile-1774276652846.jpeg'
      )
    `);

    console.log('Base de datos inicializada y migrada correctamente (Notificaciones y Explorar habilitados).');
  } catch (error) {
    console.error('Error al inicializar la base de datos de notificaciones:', error);
  }
}

// Helper para notificar a clientes cuando un profesional está cerca y activo/online
async function notifyClientsOfNearbyProfessional(professionalId) {
  try {
    const { rows: [pro] } = await db.query(
      'SELECT name, specialty, latitude, longitude, action_radius FROM professionals WHERE id = $1',
      [professionalId]
    );

    if (!pro || pro.latitude === null || pro.longitude === null) return;

    const actionRadius = pro.action_radius || 10;

    // Buscar clientes activos con coordenadas válidas registradas en el radio de acción
    const { rows: clients } = await db.query(`
      SELECT id FROM users 
      WHERE user_type = 'client' 
        AND last_latitude IS NOT NULL 
        AND last_longitude IS NOT NULL
        AND (6371 * acos(
          LEAST(1.0, GREATEST(-1.0, 
            cos(radians($1)) * cos(radians(last_latitude)) * 
            cos(radians(last_longitude) - radians($2)) + 
            sin(radians($1)) * sin(radians(last_latitude))
          ))
        )) <= $3
    `, [pro.latitude, pro.longitude, actionRadius]);

    for (const client of clients) {
      // Evitar spam: no enviar más de una notificación del mismo pro en las últimas 2 horas
      const { rows: [recent] } = await db.query(`
        SELECT id FROM notifications 
        WHERE user_id = $1 AND type = 'nearby_pro' AND related_id = $2 
          AND created_at > NOW() - INTERVAL '2 hours'
      `, [client.id, professionalId]);

      if (!recent) {
        await db.query(`
          INSERT INTO notifications (user_id, title, content, type, related_id)
          VALUES ($1, $2, $3, $4, $5)
        `, [
          client.id,
          '¡Profesional disponible cerca!',
          `${pro.name} (${pro.specialty}) ahora está disponible cerca de ti.`,
          'nearby_pro',
          professionalId
        ]);
      }
    }
  } catch (error) {
    console.error('Error en notifyClientsOfNearbyProfessional:', error);
  }
}

// --- Endpoints de Notificaciones ---

// Obtener todas las notificaciones del usuario autenticado
app.get('/api/notifications', authMiddleware, async (req, res) => {
  const userId = req.user.id;
  try {
    const { rows } = await db.query(
      'SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
      [userId]
    );
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener notificaciones:', error);
    res.status(500).json({ message: 'Error interno en el servidor al obtener notificaciones.' });
  }
});

// Marcar todas las notificaciones como leídas
app.put('/api/notifications/read-all', authMiddleware, async (req, res) => {
  const userId = req.user.id;
  try {
    await db.query(
      'UPDATE notifications SET is_read = true WHERE user_id = $1',
      [userId]
    );
    res.json({ message: 'Todas las notificaciones marcadas como leídas.' });
  } catch (error) {
    console.error('Error al marcar notificaciones como leídas:', error);
    res.status(500).json({ message: 'Error en el servidor al marcar notificaciones.' });
  }
});

// Marcar una notificación individual como leída
app.put('/api/notifications/:id/read', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  try {
    const { rows: [notif] } = await db.query(
      'SELECT * FROM notifications WHERE id = $1 AND user_id = $2',
      [id, userId]
    );
    if (!notif) {
      return res.status(404).json({ message: 'Notificación no encontrada o acceso denegado.' });
    }
    await db.query(
      'UPDATE notifications SET is_read = true WHERE id = $1',
      [id]
    );
    res.json({ message: 'Notificación marcada como leída.' });
  } catch (error) {
    console.error('Error al marcar notificación:', error);
    res.status(500).json({ message: 'Error en el servidor.' });
  }
});

// Obtener publicaciones de profesionales para la pestaña Explorar (ordenados por patrocinio)
app.get('/api/explore/posts', async (req, res) => {
  try {
    // Sesión opcional: si viene, cada publicación indica si esa persona ya le dio me gusta
    let viewerId = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        viewerId = String(jwt.verify(authHeader.split(' ')[1], JWT_SECRET).id);
      } catch (e) {
        // Token inválido: se trata como visitante
      }
    }
    const query = `
      SELECT 
        pt.id,
        pt.professional_id,
        pt.image_url,
        pt.description,
        pt.zone,
        pt.likes_count,
        pt.created_at,
        p.specialty,
        p.has_gold_seal,
        p.sponsorship_level,
        u.name AS professional_name,
        u."imageUrl" AS professional_image,
        EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = pt.id::text AND l.user_id = $1::text) AS liked_by_me
      FROM professional_posts pt
      JOIN professionals p ON pt.professional_id = p.id
      JOIN users u ON p.id = u.id
      WHERE pt.status = 'approved' AND u.account_status = 'active'
      ORDER BY p.sponsorship_level DESC, p.has_gold_seal DESC, pt.created_at DESC
      LIMIT 100
    `;
    const { rows } = await db.query(query, [viewerId]);
    res.json(rows);
  } catch (error) {
    console.error('Error al obtener publicaciones de explorar:', error);
    res.status(500).json({ message: 'Error interno en el servidor al obtener las publicaciones.' });
  }
});

// Endpoint para dar like a una publicación en Explorar
// Requiere sesión y un like por usuario (un segundo clic lo quita)
app.post('/api/explore/posts/:id/like', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const userId = String(req.user.id);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows: [exists] } = await client.query('SELECT 1 FROM professional_posts WHERE id = $1', [id]);
    if (!exists) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Publicación no encontrada.' });
    }

    const { rowCount: inserted } = await client.query(
      'INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [String(id), userId]
    );
    let liked = true;
    if (!inserted) {
      await client.query('DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2', [String(id), userId]);
      liked = false;
    }

    const { rows: [post] } = await client.query(
      `UPDATE professional_posts
       SET likes_count = GREATEST(likes_count + $2, 0)
       WHERE id = $1 RETURNING likes_count`,
      [id, liked ? 1 : -1]
    );
    await client.query('COMMIT');
    res.json({ likes_count: post.likes_count, liked });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error al dar like:', error);
    res.status(500).json({ message: 'Error interno en el servidor.' });
  } finally {
    client.release();
  }
});

// Endpoint para crear una nueva publicación en Explorar (sólo profesionales)
app.post('/api/explore/posts', authMiddleware, upload.single('image'), async (req, res) => {
  const professionalId = req.user.id;
  const { description, zone } = req.body;

  if (req.user.user_type !== 'professional') {
    return res.status(403).json({ message: 'Solo los profesionales pueden crear publicaciones.' });
  }

  if (!req.file) {
    return res.status(400).json({ message: 'La imagen de la publicación es requerida.' });
  }

  if (blacklistError(description, zone)) {
    return res.status(400).json({ message: blacklistError(description, zone) });
  }

  if (!isValidImage(req.file)) {
    return res.status(400).json({ message: 'El archivo de la publicación no es una imagen válida.' });
  }

  try {
    const imageUrl = await saveUploadedFile(req.file, `explore-${professionalId}`);

    const { rows: [newPost] } = await db.query(
      "INSERT INTO professional_posts (professional_id, image_url, description, zone, likes_count, status) VALUES ($1, $2, $3, $4, $5, 'pending') RETURNING *",
      [professionalId, imageUrl, description || '', (zone || '').trim().slice(0, 80) || null, 0]
    );

    // Obtener información adicional para devolver un objeto completo de publicación
    const { rows: [fullPost] } = await db.query(`
      SELECT 
        pt.id,
        pt.professional_id,
        pt.image_url,
        pt.description,
        pt.zone,
        pt.likes_count,
        pt.created_at,
        p.specialty,
        p.has_gold_seal,
        p.sponsorship_level,
        u.name AS professional_name,
        u."imageUrl" AS professional_image
      FROM professional_posts pt
      JOIN professionals p ON pt.professional_id = p.id
      JOIN users u ON p.id = u.id
      WHERE pt.id = $1
    `, [newPost.id]);

    res.status(201).json(fullPost);
  } catch (error) {
    console.error('Error al crear publicación:', error);
    res.status(500).json({ message: 'Error al subir la publicación.' });
  }
});

// Ruta raíz para evitar el Cannot GET /
// Sitemap para Google: páginas públicas, cada oficio y cada perfil de profesional activo.
// La web (Vercel) reenvía https://sennfix.com/sitemap.xml a esta ruta.
const SITE_URL = 'https://sennfix.com';
const xmlEscape = (str) => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
app.get('/sitemap.xml', async (req, res) => {
  try {
    const [{ rows: services }, { rows: pros }] = await Promise.all([
      db.query('SELECT name FROM services ORDER BY name'),
      db.query("SELECT p.id FROM professionals p JOIN users u ON u.id = p.id WHERE u.account_status = 'active'"),
    ]);
    const paths = ['/', '/home', '/explore', '/services', '/map',
      '/legal/terms-and-conditions', '/legal/privacy-policy', '/legal/no-labor-relationship',
      ...services.map(s => `/services/${encodeURIComponent(s.name)}`),
      ...pros.map(p => `/profile/${p.id}`)];
    const urls = paths.map(path => `  <url><loc>${xmlEscape(SITE_URL + path)}</loc></url>`).join('\n');
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`);
  } catch (error) {
    console.error('Error al generar el sitemap:', error);
    res.status(500).send('Error al generar el sitemap');
  }
});

app.get('/', (req, res) => {
  res.status(200).json({
    app: "SENN FIX API",
    status: "Online",
    message: "Trabajo terminado, problema solucionado. Estás en paz con SENN FIX.",
    version: "1.0.0"
  });
});

// Tablas de seguridad: verificación de celular y likes únicos por usuario
async function ensureSecuritySchema() {
  try {
    await ensurePhoneVerificationSchema();
    await db.query(`
      CREATE TABLE IF NOT EXISTS post_likes (
        post_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (post_id, user_id)
      )
    `);
    // Barrio o zona del trabajo (opcional): es lo único de ubicación que se muestra de una publicación
    await db.query('ALTER TABLE professional_posts ADD COLUMN IF NOT EXISTS zone VARCHAR(80)');
  } catch (error) {
    console.error('Error al preparar tablas de seguridad (phone_verifications / post_likes):', error);
  }
}

app.listen(port, async () => {
  console.log(`Backend server corriendo en http://localhost:${port}`);
  await initDatabase();
  await ensureSecuritySchema();
  startGoldSealCron();
});