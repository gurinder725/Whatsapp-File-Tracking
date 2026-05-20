'use strict';

/**
 * WhatsApp File Tracker — Frontend
 *
 * Connects to the Node.js backend via:
 *   - POST /api/whatsapp/send      → upload & send a file
 *   - GET  /api/whatsapp/messages  → load history on page load
 *   - WebSocket /ws                → receive real-time status updates
 */

// ── Config ─────────────────────────────────────────────────────────────────
// When served by the Node server, window.location points to the right host.
const API_BASE = `${window.location.protocol}//${window.location.host}`;
const WS_URL   = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`;

// ── State ──────────────────────────────────────────────────────────────────
const state = {
  messages:     [],   // array of message records
  filter:       'all',
  selectedFile: null,
};

// ── DOM refs ───────────────────────────────────────────────────────────────
const dropZone       = document.getElementById('dropZone');
const fileInput      = document.getElementById('fileInput');
const filePreview    = document.getElementById('filePreview');
const recipientInput = document.getElementById('recipientInput');
const phoneInput     = document.getElementById('phoneInput');
const sendBtn        = document.getElementById('sendBtn');
const feed           = document.getElementById('feed');
const emptyState     = document.getElementById('emptyState');
const filterBtns     = document.querySelectorAll('.filter-btn');
const connBadge      = document.getElementById('connBadge');

// Stats
const statTotal     = document.getElementById('statTotal');
const statSent      = document.getElementById('statSent');
const statDelivered = document.getElementById('statDelivered');
const statRead      = document.getElementById('statRead');

// ── File type helpers ──────────────────────────────────────────────────────
const FILE_ICONS = {
  image:    '🖼️',
  video:    '🎬',
  document: '📄',
  audio:    '🎵',
  default:  '📎',
};

function getIcon(category) {
  return FILE_ICONS[category] || FILE_ICONS.default;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024, sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function formatTime(dateOrStr) {
  if (!dateOrStr) return '';
  const d = new Date(dateOrStr);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDateTime(dateOrStr) {
  if (!dateOrStr) return '';
  const d = new Date(dateOrStr);
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + formatTime(d);
}

// ── WebSocket ──────────────────────────────────────────────────────────────
let ws;
let wsReconnectTimer;

function connectWS() {
  ws = new WebSocket(WS_URL);

  ws.addEventListener('open', () => {
    console.log('[WS] Connected');
    setConnBadge('connected');
    clearTimeout(wsReconnectTimer);
  });

  ws.addEventListener('message', (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (payload.type === 'STATUS_UPDATE') {
        handleStatusUpdate(payload.message);
      }
    } catch (e) {
      console.error('[WS] Bad message:', e);
    }
  });

  ws.addEventListener('close', () => {
    console.warn('[WS] Disconnected — reconnecting in 3s…');
    setConnBadge('disconnected');
    wsReconnectTimer = setTimeout(connectWS, 3000);
  });

  ws.addEventListener('error', () => {
    setConnBadge('disconnected');
  });
}

function setConnBadge(status) {
  if (!connBadge) return;
  connBadge.className = `conn-badge conn-${status}`;
  connBadge.textContent = status === 'connected' ? '● Live' : '○ Reconnecting…';
}

// ── Status update handler (from WS) ───────────────────────────────────────
function handleStatusUpdate(msg) {
  const idx = state.messages.findIndex(m => m.id === msg.id || m.wamId === msg.wamId);
  if (idx === -1) {
    // New message (e.g. "sending" broadcast)
    state.messages.unshift(msg);
  } else {
    state.messages[idx] = msg;
  }
  renderOrUpdateCard(msg);
  updateStats();
}

// ── File selection ─────────────────────────────────────────────────────────
function handleFileSelect(file) {
  if (!file) return;
  state.selectedFile = file;

  filePreview.innerHTML = `
    <span class="preview-icon">${getIcon(guessCategoryFromMime(file.type))}</span>
    <div class="preview-info">
      <div class="preview-name" title="${escHtml(file.name)}">${escHtml(file.name)}</div>
      <div class="preview-meta">${file.type || 'unknown'} · ${formatBytes(file.size)}</div>
    </div>
    <button class="preview-clear" id="clearFile" title="Remove">✕</button>
  `;
  filePreview.classList.remove('hidden');
  document.getElementById('clearFile').addEventListener('click', clearFile);
  updateSendBtn();
}

function guessCategoryFromMime(mime = '') {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'document';
}

function clearFile() {
  state.selectedFile = null;
  fileInput.value = '';
  filePreview.classList.add('hidden');
  filePreview.innerHTML = '';
  updateSendBtn();
}

function updateSendBtn() {
  sendBtn.disabled = !state.selectedFile;
}

// ── Drag & drop ────────────────────────────────────────────────────────────
dropZone.addEventListener('click', () => fileInput.click());

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) handleFileSelect(file);
});

fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) handleFileSelect(fileInput.files[0]);
});

// ── Send ───────────────────────────────────────────────────────────────────
sendBtn.addEventListener('click', sendFile);

async function sendFile() {
  if (!state.selectedFile) return;

  const toPhone   = (phoneInput?.value || '').replace(/\D/g, '');
  const recipient = (recipientInput?.value || '').trim() || 'Unknown';

  if (!toPhone) {
    alert('Please enter the recipient\'s phone number (with country code, digits only).');
    phoneInput?.focus();
    return;
  }

  sendBtn.disabled = true;
  sendBtn.textContent = 'Sending…';

  const formData = new FormData();
  formData.append('file',      state.selectedFile);
  formData.append('toPhone',   toPhone);
  formData.append('recipient', recipient);

  try {
    const res = await fetch(`${API_BASE}/api/whatsapp/send`, {
      method: 'POST',
      body:   formData,
    });

    const data = await res.json();

    if (!res.ok) {
      alert(`Error: ${data.error}\n${data.details || ''}`);
    }
    // On success the WS broadcast already updated the UI
    clearFile();
    if (phoneInput) phoneInput.value = '';
    if (recipientInput) recipientInput.value = '';

  } catch (err) {
    alert(`Network error: ${err.message}`);
  } finally {
    sendBtn.disabled = false;
    sendBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
      Send
    `;
    updateSendBtn();
  }
}

// ── Load history on page load ──────────────────────────────────────────────
async function loadHistory() {
  try {
    const res  = await fetch(`${API_BASE}/api/whatsapp/messages`);
    const msgs = await res.json();
    state.messages = msgs;
    renderFeed();
    updateStats();
  } catch (e) {
    console.warn('[History] Could not load:', e.message);
  }
}

// ── Rendering ─────────────────────────────────────────────────────────────
function renderFeed() {
  emptyState.style.display = 'none';

  state.messages.forEach((msg, idx) => {
    let card = feed.querySelector(`.msg-card[data-id="${msg.id}"]`);
    if (!card) {
      card = buildCard(msg);
      const cards = feed.querySelectorAll('.msg-card');
      feed.insertBefore(card, cards[idx] || null);
    } else {
      card.innerHTML = cardHTML(msg);
    }
    applyFilter(card, msg);
  });

  if (state.messages.length === 0) emptyState.style.display = '';
}

function renderOrUpdateCard(msg) {
  emptyState.style.display = 'none';
  let card = feed.querySelector(`.msg-card[data-id="${msg.id}"]`);
  if (!card) {
    card = buildCard(msg);
    feed.insertBefore(card, feed.firstChild);
  } else {
    card.innerHTML = cardHTML(msg);
  }
  applyFilter(card, msg);
  if (state.messages.length === 0) emptyState.style.display = '';
}

function buildCard(msg) {
  const card = document.createElement('div');
  card.className = 'msg-card';
  card.dataset.id = msg.id;
  card.innerHTML = cardHTML(msg);
  return card;
}

function cardHTML(msg) {
  const steps = ['sending', 'sent', 'delivered', 'read'];
  const labels = { sending: 'Sending', sent: 'Sent', delivered: 'Delivered', read: 'Read' };
  const currentIdx = steps.indexOf(msg.status);

  const timelineHTML = steps.map((step, i) => {
    const isDone   = i < currentIdx;
    const isActive = i === currentIdx && msg.status !== 'failed';
    const cls      = isDone ? 'done' : isActive ? 'active' : '';
    const ts       = msg.timestamps?.[step];

    return `
      <div class="timeline-step ${cls}">
        <div class="step-dot">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
               fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </div>
        <span class="step-label">${labels[step]}</span>
        <span class="step-time">${ts ? formatTime(ts) : ''}</span>
      </div>
    `;
  }).join('');

  const isFailed   = msg.status === 'failed';
  const badgeClass = isFailed ? 'badge-failed' : `badge-${msg.status}`;
  const badgeLabel = isFailed ? 'Failed' : msg.status.charAt(0).toUpperCase() + msg.status.slice(1);

  return `
    <div class="msg-card-header">
      <span class="msg-file-icon">${getIcon(msg.category)}</span>
      <div class="msg-file-info">
        <div class="msg-file-name" title="${escHtml(msg.fileName)}">${escHtml(msg.fileName)}</div>
        <div class="msg-file-meta">
          ${escHtml(msg.category?.toUpperCase() || 'FILE')} · ${formatBytes(msg.fileSize)}
          · ${formatDateTime(msg.timestamps?.sending)}
        </div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
        <span class="status-badge ${badgeClass}">${badgeLabel}</span>
        <span class="msg-recipient">To: <strong>${escHtml(msg.recipient)}</strong></span>
        ${msg.toPhone ? `<span class="msg-phone">${escHtml(msg.toPhone)}</span>` : ''}
      </div>
    </div>
    <div class="msg-timeline">${timelineHTML}</div>
  `;
}

// ── Filter ─────────────────────────────────────────────────────────────────
filterBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    filterBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.filter = btn.dataset.filter;
    applyFilterAll();
  });
});

function applyFilterAll() {
  state.messages.forEach(msg => {
    const card = feed.querySelector(`.msg-card[data-id="${msg.id}"]`);
    if (card) applyFilter(card, msg);
  });
  const visible = feed.querySelectorAll('.msg-card:not(.hidden)').length;
  emptyState.style.display = visible === 0 ? '' : 'none';
}

function applyFilter(card, msg) {
  const show = state.filter === 'all' || msg.status === state.filter;
  card.classList.toggle('hidden', !show);
}

// ── Stats ──────────────────────────────────────────────────────────────────
function updateStats() {
  const msgs = state.messages;
  statTotal.textContent     = msgs.length;
  statSent.textContent      = msgs.filter(m => m.status === 'sent').length;
  statDelivered.textContent = msgs.filter(m => m.status === 'delivered').length;
  statRead.textContent      = msgs.filter(m => m.status === 'read').length;
}

// ── Utility ────────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── Init ───────────────────────────────────────────────────────────────────
updateSendBtn();
connectWS();
loadHistory();
