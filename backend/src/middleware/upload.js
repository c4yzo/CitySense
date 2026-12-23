const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const UPLOADS_ROOT = path.resolve(
  process.env.UPLOADS_DIR || path.join(__dirname, '..', '..', 'uploads')
);
const COMPLAINT_UPLOADS_DIR = path.join(UPLOADS_ROOT, 'complaints');
const MAX_IMAGE_BYTES = Number(process.env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024);

const ALLOWED_MIME_TO_EXT = Object.freeze({
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/heic': '.heic',
});

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic']);

function ensureComplaintUploadDir() {
  fs.mkdirSync(COMPLAINT_UPLOADS_DIR, { recursive: true });
}

function resolveSafeExtension(file) {
  const mimeExt = ALLOWED_MIME_TO_EXT[String(file.mimetype || '').toLowerCase()];
  if (mimeExt) return mimeExt;

  const originalExt = path.extname(String(file.originalname || '')).toLowerCase();
  if (
    file.mimetype === 'application/octet-stream' &&
    ALLOWED_EXTENSIONS.has(originalExt)
  ) {
    return originalExt;
  }
  return null;
}

const diskStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    ensureComplaintUploadDir();
    cb(null, COMPLAINT_UPLOADS_DIR);
  },
  filename(_req, file, cb) {
    const ext = resolveSafeExtension(file) || '.jpg';
    const filename = `${Date.now()}-${crypto.randomUUID()}${ext}`;
    cb(null, filename);
  },
});

const memoryStorage = multer.memoryStorage();

function createSinglePhotoMiddleware(storage, onFileReady) {
  const uploader = multer({
    storage,
    limits: {
      fileSize: MAX_IMAGE_BYTES,
      files: 1,
    },
    fileFilter(_req, file, cb) {
      const ext = resolveSafeExtension(file);
      if (!ext) {
        const err = new Error('Only JPEG, PNG, WEBP, or HEIC images are allowed.');
        err.status = 400;
        return cb(err);
      }
      return cb(null, true);
    },
  });

  return (req, res, next) => {
    uploader.single('photo')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              message: `Image exceeds the maximum size of ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.`,
            });
          }
          return res.status(400).json({ message: err.message });
        }
        return next(err);
      }

      if (req.file && onFileReady) {
        onFileReady(req);
      }
      return next();
    });
  };
}

/**
 * Persistent disk upload middleware for final complaint submission under field "photo".
 */
const uploadComplaintPhoto = createSinglePhotoMiddleware(diskStorage, (req) => {
  req.uploadedMediaUrl = `/uploads/complaints/${req.file.filename}`;
});

/**
 * Stateless in-memory upload middleware for instant category detection under field "photo".
 * Never writes temporary or orphaned files to disk.
 */
const uploadDetectionPhoto = createSinglePhotoMiddleware(memoryStorage);

/**
 * Remove a previously uploaded local complaint image if request processing fails.
 */
async function removeUploadedMedia(mediaUrl) {
  if (!mediaUrl || typeof mediaUrl !== 'string') return;
  const filename = path.basename(mediaUrl);
  const fullPath = path.join(COMPLAINT_UPLOADS_DIR, filename);
  try {
    await fs.promises.unlink(fullPath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn(`[Upload] Failed to clean up ${fullPath}: ${err.message}`);
    }
  }
}

module.exports = {
  UPLOADS_ROOT,
  COMPLAINT_UPLOADS_DIR,
  MAX_IMAGE_BYTES,
  uploadComplaintPhoto,
  uploadDetectionPhoto,
  removeUploadedMedia,
};
