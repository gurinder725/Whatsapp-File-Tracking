'use strict';

require('dotenv').config();

const express    = require('express');
const cors       = require('cors');
const path       = require('path');
const http       = require('http');
const WebSocket  = require('ws');
const fs         = require('fs');

const whatsappRouter = require('./routes/whatsapp');
const webhookRouter  = require('./routes/webhook');
const { broadcast }  = require('./services/wsService');

// ── Ensure upload directory exists ────────────────────────────────────────
const uploadDir = process.env.UPLOAD_DIR || 'uploads';
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

// ── Express app ───────────────────────────────────────────────────────────
const app = express();

app.use(cors());
app.use(express.json());

// Serve the frontend from the workspace root (one level up from /server)
app.use(express.static(path.join(__dirname, '..')));

// ── Routes ────────────────────────────────────────────────────────────────
app.use('/api/whatsapp', whatsappRouter);
app.use('/webhook',      webhookRouter);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── HTTP + WebSocket server ───────────────────────────────────────────────
const PORT   = process.env.PORT || 3000;
const server = http.createServer(app);

// Attach WebSocket server to the same HTTP server
const wss = new WebSocket.Server({ server, path: '/ws' });

wss.on('connection', (ws) => {
  console.log('[WS] Client connected');
  ws.on('close', () => console.log('[WS] Client disconnected'));
  ws.on('error', (err) => console.error('[WS] Error:', err.message));
});

// Make wss available to other modules via the wsService
require('./services/wsService').init(wss);

server.listen(PORT, () => {
  console.log(`\n✅  WhatsApp File Tracker running`);
  console.log(`   Local:   http://localhost:${PORT}`);
  console.log(`   Webhook: http://localhost:${PORT}/webhook`);
  console.log(`\n   ⚠️  For Meta to reach your webhook, expose this port publicly.`);
  console.log(`   Run: npx ngrok http ${PORT}  — then set the ngrok URL in Meta Dashboard.\n`);
});
