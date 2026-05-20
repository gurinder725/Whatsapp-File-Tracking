'use strict';

/**
 * WhatsApp Webhook
 *
 * GET  /webhook  — Meta's verification handshake (called once when you register the webhook)
 * POST /webhook  — Incoming status updates: sent, delivered, read
 *
 * Meta docs: https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/
 */

const express      = require('express');
const messageStore = require('../services/messageStore');
const { broadcast } = require('../services/wsService');

const router = express.Router();

const VERIFY_TOKEN = process.env.WEBHOOK_VERIFY_TOKEN;

// ── GET: Webhook verification ─────────────────────────────────────────────
router.get('/', (req, res) => {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('[Webhook] Verification successful.');
    return res.status(200).send(challenge);
  }

  console.warn('[Webhook] Verification failed — token mismatch.');
  res.sendStatus(403);
});

// ── POST: Incoming events ─────────────────────────────────────────────────
router.post('/', (req, res) => {
  // Always respond 200 immediately so Meta doesn't retry
  res.sendStatus(200);

  const body = req.body;

  // Validate it's a WhatsApp event
  if (body.object !== 'whatsapp_business_account') return;

  const entries = body.entry || [];

  for (const entry of entries) {
    const changes = entry.changes || [];

    for (const change of changes) {
      if (change.field !== 'messages') continue;

      const value    = change.value || {};
      const statuses = value.statuses || [];

      for (const statusObj of statuses) {
        handleStatusUpdate(statusObj);
      }
    }
  }
});

// ── Status handler ────────────────────────────────────────────────────────

/**
 * Process a single status object from Meta's webhook payload.
 *
 * Status object shape:
 * {
 *   id:        "wamid.xxx",   ← the WhatsApp message ID
 *   status:    "sent" | "delivered" | "read" | "failed",
 *   timestamp: "1716000000",  ← Unix timestamp (seconds)
 *   recipient_id: "14155552671"
 * }
 */
function handleStatusUpdate(statusObj) {
  const { id: wamId, status, timestamp } = statusObj;

  if (!wamId || !status) return;

  // Only handle the statuses we care about
  const tracked = ['sent', 'delivered', 'read', 'failed'];
  if (!tracked.includes(status)) return;

  // Convert Unix timestamp (seconds) → JS Date
  const ts = timestamp ? new Date(parseInt(timestamp, 10) * 1000) : new Date();

  const updated = messageStore.updateStatus(wamId, status, ts);

  if (!updated) {
    // Could be a message sent before the server started — log and skip
    console.warn(`[Webhook] Received status "${status}" for unknown wamId: ${wamId}`);
    return;
  }

  console.log(`[Webhook] ${wamId} → ${status} at ${ts.toISOString()}`);

  // Push the update to all connected browser clients via WebSocket
  broadcast({ type: 'STATUS_UPDATE', message: updated });
}

module.exports = router;
