// Autocomprobación de shrinkPublicImage: node imageService.test.mjs
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { shrinkPublicImage, MAX_PUBLIC_SIDE } from './imageService.js';

// Foto grande y vertical (como la de un celular), con orientación EXIF "girada 90°"
const big = await sharp({ create: { width: 3000, height: 4000, channels: 3, background: '#8a6a3a' } })
  .jpeg({ quality: 95 }).withMetadata({ orientation: 6 }).toBuffer();
const r = await shrinkPublicImage(big, 'image/jpeg');
const meta = await sharp(r.buffer).metadata();
assert.equal(r.mimetype, 'image/webp');
assert.equal(meta.format, 'webp');
assert.ok(Math.max(meta.width, meta.height) <= MAX_PUBLIC_SIDE, 'lado mayor reducido');
assert.ok(meta.width > meta.height, 'orientación EXIF aplicada (4000x3000 girada)');
assert.equal(meta.orientation, undefined, 'sin metadatos EXIF');
assert.ok(r.buffer.length < big.length / 3, `más liviana: ${big.length} -> ${r.buffer.length} bytes`);

// Imagen chica: no se agranda
const small = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#fff' } }).png().toBuffer();
const s = await sharp((await shrinkPublicImage(small, 'image/png')).buffer).metadata();
assert.deepEqual([s.width, s.height], [300, 200]);

// No imagen o imagen corrupta: se devuelve null y se guarda la original
assert.equal(await shrinkPublicImage(Buffer.from('%PDF-1.4'), 'application/pdf'), null);
assert.equal(await shrinkPublicImage(Buffer.from('no es una foto'), 'image/jpeg'), null);

console.log(`OK: ${(big.length/1024).toFixed(0)} KB -> ${(r.buffer.length/1024).toFixed(0)} KB, ${meta.width}x${meta.height}`);
