'use strict';

/**
 * POST /api/whatsapp/send
 *
 * Accepts a multipart/form-data request with:
 *   - file       : the file to send
 *   - toPhone    : recipient phone in E.164 format (e.g. "14155552671")
 *   - recipient  : display name shown in the tracker UI
 *
 * Flow:
 *   1. Receive & validate the file
 *   2. Upload it to WhatsApp media endpoint → get media_id
 *   3. Send the media message → get wam_id
 *   4. Store the message record
 *   5. Return the record to the frontend
 *   6. Clean up the temp file
 */

const express  = require('express');
const multer   = require('multer');
const path     = require('path');
const fs       = require('fs');
const { randomUUID: uuidv4 } = require('crypto');

const { uploadMedia, sendMediaMessage, resolveMessageType } = require('../services/whatsappApi');
const messageStore = require('../services/messageStore');
const { broadcast } = require('../services/wsService');

const router = express.Router();

// ── Multer config ─────────────────────────────────────────────────────────
const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'uploads');
const MAX_SIZE  = parseInt(process.env.MAX_FILE_SIZE_BYTES, 10) || 16 * 1024 * 1024;

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename:    (_req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    cb(null, unique + path.extname(file.originalname));
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_SIZE },
});

// ── Route ─────────────────────────────────────────────────────────────────
router.post('/send', upload.single('file'), async (req, res) => {
  const file = req.file;

  if (!file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }

  const toPhone   = (req.body.toPhone   || '').replace(/\D/g, ''); // strip non-digits
  const recipient = (req.body.recipient || 'Unknown').trim();

  if (!toPhone) {
    fs.unlink(file.path, () => {});
    return res.status(400).json({ error: 'toPhone is required (E.164 format, digits only).' });
  }

  // Build the initial message record
  const now = new Date();
  const record = {
    id:         uuidv4(),
    wamId:      null,           // filled after API call
    fileName:   file.originalname,
    fileSize:   file.size,
    mimeType:   file.mimetype,
    category:   resolveMessageType(file.mimetype),
    recipient,
    toPhone,
    status:     'sending',
    timestamps: {
      sending:   now,
      sent:      null,
      delivered: null,
      read:      null,
    },
  };

  // Immediately tell the frontend the message is "sending"
  broadcast({ type: 'STATUS_UPDATE', message: record });

  try {
    // 1. Upload media to WhatsApp
    const mediaId = await uploadMedia(file.path, file.mimetype, file.originalname);

    // 2. Send the message
    const wamId = await sendMediaMessage(toPhone, mediaId, file.mimetype, file.originalname);

    record.wamId  = wamId;
    record.status = 'sent';
    record.timestamps.sent = new Date();

    // 3. Persist
    messageStore.save(record);

    // 4. Notify frontend: sent
    broadcast({ type: 'STATUS_UPDATE', message: record });

    // 5. Respond to the HTTP request
    res.json({ success: true, message: record });

  } catch (err) {
    console.error('[Send] Error:', err.response?.data || err.message);

    record.status = 'failed';
    broadcast({ type: 'STATUS_UPDATE', message: record });

    res.status(502).json({
      error:   'Failed to send via WhatsApp API.',
      details: err.response?.data?.error?.message || err.message,
    });
  } finally {
    // Always clean up the temp file
    fs.unlink(file.path, () => {});
  }
});

// ── GET /api/whatsapp/messages — load history on page refresh ─────────────
router.get('/messages', (_req, res) => {
  res.json(messageStore.getAll());
});

module.exports = router;
