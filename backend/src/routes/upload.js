/**
 * src/routes/upload.js
 * --------------------
 * POST /api/upload — receive one image (multipart field `image`), store it on
 * disk under backend/uploads/, and return its public URL + metadata.
 *
 * The chat flow only ever passes the returned metadata to the model layer;
 * Base64 is generated on the fly in llmClient when building the payload.
 */

import express from 'express';
import multer  from 'multer';
import crypto  from 'crypto';
import path    from 'path';
import {
  ALLOWED_MIME,
  MAX_UPLOAD_BYTES,
  ensureUploadsDir,
  extForMime,
} from '../config/uploads.js';

export const uploadRouter = express.Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try { cb(null, ensureUploadsDir()); }
    catch (err) { cb(err); }
  },
  filename: (_req, file, cb) => {
    const ext = extForMime(file.mimetype) || path.extname(file.originalname || '').toLowerCase() || '.bin';
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      const err = new Error('UNSUPPORTED_IMAGE_TYPE');
      err.code = 'UNSUPPORTED_IMAGE_TYPE';
      return cb(err);
    }
    cb(null, true);
  },
});

uploadRouter.post('/upload', (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Ukuran gambar melebihi batas 5MB.' });
      }
      if (err.code === 'UNSUPPORTED_IMAGE_TYPE') {
        return res.status(400).json({ error: 'Format gambar tidak didukung. Gunakan PNG, JPEG, atau WEBP.' });
      }
      console.error('[Upload] Failed:', err.message);
      return res.status(400).json({ error: `Upload gagal: ${err.message}` });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'File gambar tidak ditemukan. Kirim sebagai multipart field "image".' });
    }

    const payload = {
      url     : `/uploads/${req.file.filename}`,
      filename: req.file.filename,
      mimeType: req.file.mimetype,
      size    : req.file.size,
    };

    console.log(`[Upload] ${payload.filename} (${payload.mimeType}, ${payload.size} bytes)`);
    res.status(201).json(payload);
  });
});
