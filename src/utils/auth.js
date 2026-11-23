// POST /api/auth/upload-avatar/:id   (multipart/form-data, field "avatar")
// Response: { avatar: "<public url>" }
//
// Env: SPACES_BUCKET, SPACES_CDN_URL (no trailing slash)
// `s3` is your S3Client for DigitalOcean Spaces.
// `requireAuth` sets req.uid.
// `saveUserAvatar(uid, url)` updates users.avatar and returns the PREVIOUS url (or null).

const multer = require('multer');
const { PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    /^image\/(jpe?g|pjpeg|png|webp)$/.test(file.mimetype)
      ? cb(null, true)
      : cb(new Error('Only JPEG, PNG or WebP images are allowed.')),
});

/* Decide the real type from the file's first bytes, not from what the client claims. */
const sniffImageType = (buf) => {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { mime: 'image/png', ext: 'png' };
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP')
    return { mime: 'image/webp', ext: 'webp' };
  return null;
};

router.post('/upload-avatar/:id', requireAuth, (req, res) => {
  upload.single('avatar')(req, res, async (err) => {
    if (err) {
      const message =
        err.code === 'LIMIT_FILE_SIZE' ? 'Choose a photo smaller than 8 MB.' : err.message;
      return res.status(400).json({ error: message });
    }

    // Users may only change their own photo.
    if (String(req.params.id) !== String(req.uid)) {
      return res.status(403).json({ error: 'You can only change your own photo.' });
    }
    if (!req.file) return res.status(400).json({ error: 'No image was uploaded.' });

    const detected = sniffImageType(req.file.buffer);
    if (!detected) {
      return res.status(400).json({ error: 'That file is not a valid JPEG, PNG or WebP image.' });
    }

    try {
      const key = `avatars/${req.uid}/${Date.now()}.${detected.ext}`; // unique key, so no stale cache

      await s3.send(
        new PutObjectCommand({
          Bucket: process.env.SPACES_BUCKET,
          Key: key,
          Body: req.file.buffer,
          ContentType: detected.mime,
          CacheControl: 'public, max-age=31536000, immutable',
          ACL: 'public-read',
        })
      );

      const base = `${String(process.env.SPACES_CDN_URL || '').replace(/\/+$/, '')}/`;
      const avatar = `${base}${key}`;
      const previous = await saveUserAvatar(req.uid, avatar);

      // Best-effort cleanup of the old file.
      if (previous && previous.startsWith(base)) {
        s3.send(
          new DeleteObjectCommand({
            Bucket: process.env.SPACES_BUCKET,
            Key: previous.slice(base.length).split('?')[0],
          })
        ).catch(() => {});
      }

      res.json({ avatar });
    } catch (e) {
      console.error('upload-avatar failed', e);
      res.status(500).json({ error: 'Could not save your photo.' });
    }
  });
});