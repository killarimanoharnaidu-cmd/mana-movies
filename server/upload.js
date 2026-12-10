import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { POSTER_DIR, POSTER_MAX_BYTES } from './config.js';

const memory = multer.memoryStorage();

export const uploadPoster = multer({
  storage: memory,
  limits: { fileSize: POSTER_MAX_BYTES, files: 1, fields: 20 }
}).single('poster');

/** Wrap multer so limit / type errors become clean JSON responses. */
export function posterUpload(req, res, next) {
  uploadPoster(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'poster_too_large', message: 'Poster must be 5 MB or smaller.' });
    }
    return res.status(400).json({ error: 'upload_failed', message: err.message || 'Poster upload failed.' });
  });
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Magic-byte sniffing: the declared mime type is never trusted. */
export function detectImage(buffer) {
  if (!buffer || buffer.length < 16) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (buffer.subarray(0, 8).equals(PNG_SIG)) return { mime: 'image/png', ext: 'png' };
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

export function savePoster(buffer) {
  const kind = detectImage(buffer);
  if (!kind) {
    const error = new Error('Poster must be a JPG, JPEG, PNG or WebP image.');
    error.code = 'invalid_poster';
    throw error;
  }
  const file = `${crypto.randomUUID()}.${kind.ext}`;
  fs.writeFileSync(path.join(POSTER_DIR, file), buffer, { mode: 0o640 });
  return { file, mime: kind.mime };
}

export function deletePoster(file) {
  if (!file) return false;
  const safe = path.basename(file);
  const target = path.join(POSTER_DIR, safe);
  if (!target.startsWith(POSTER_DIR)) return false;
  try {
    fs.unlinkSync(target);
    return true;
  } catch {
    return false;
  }
}
