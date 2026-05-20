'use strict';

/**
 * WhatsApp Business API service
 * Wraps Meta's Graph API calls for:
 *   1. Uploading a media file  → returns a media_id
 *   2. Sending a media message → returns a wam_id (WhatsApp message ID)
 */

const axios    = require('axios');
const FormData = require('form-data');
const fs       = require('fs');
const path     = require('path');

const BASE_URL  = 'https://graph.facebook.com';
const API_VER   = process.env.WHATSAPP_API_VERSION  || 'v19.0';
const PHONE_ID  = process.env.WHATSAPP_PHONE_NUMBER_ID;
const TOKEN     = process.env.WHATSAPP_ACCESS_TOKEN;

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Map a MIME type to the WhatsApp media message type.
 * https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media
 */
function resolveMessageType(mimeType = '') {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  // Everything else (PDF, DOCX, XLSX, ZIP …) is a "document"
  return 'document';
}

/**
 * Build the Axios config with the Bearer token.
 */
function authHeaders(extra = {}) {
  return {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...extra,
    },
  };
}

// ── Step 1: Upload media ──────────────────────────────────────────────────

/**
 * Upload a file to WhatsApp's media endpoint.
 * Returns the media_id string.
 *
 * @param {string} filePath   - Absolute path to the file on disk
 * @param {string} mimeType   - MIME type of the file
 * @param {string} fileName   - Original file name
 * @returns {Promise<string>} media_id
 */
async function uploadMedia(filePath, mimeType, fileName) {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType);
  form.append('file', fs.createReadStream(filePath), {
    filename:    fileName,
    contentType: mimeType,
  });

  const url = `${BASE_URL}/${API_VER}/${PHONE_ID}/media`;

  const response = await axios.post(url, form, {
    ...authHeaders(form.getHeaders()),
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
  });

  const mediaId = response.data?.id;
  if (!mediaId) throw new Error('Media upload succeeded but no media_id returned.');
  return mediaId;
}

// ── Step 2: Send message ──────────────────────────────────────────────────

/**
 * Send a media message to a recipient.
 * Returns the WhatsApp message ID (wam_id).
 *
 * @param {string} toPhone   - Recipient phone number in E.164 format (e.g. "14155552671")
 * @param {string} mediaId   - media_id from uploadMedia()
 * @param {string} mimeType  - MIME type (used to pick message type)
 * @param {string} fileName  - Shown as caption for documents
 * @returns {Promise<string>} wam_id
 */
async function sendMediaMessage(toPhone, mediaId, mimeType, fileName) {
  const msgType = resolveMessageType(mimeType);

  // Build the media object — documents need a "filename" field
  const mediaObj = { id: mediaId };
  if (msgType === 'document') mediaObj.filename = fileName;

  const body = {
    messaging_product: 'whatsapp',
    recipient_type:    'individual',
    to:                toPhone,
    type:              msgType,
    [msgType]:         mediaObj,
  };

  const url = `${BASE_URL}/${API_VER}/${PHONE_ID}/messages`;

  const response = await axios.post(url, body, authHeaders());

  const wamId = response.data?.messages?.[0]?.id;
  if (!wamId) throw new Error('Message sent but no message ID returned.');
  return wamId;
}

module.exports = { uploadMedia, sendMediaMessage, resolveMessageType };
