'use strict';

/**
 * WebSocket service — holds a reference to the WS server
 * and exposes a broadcast() helper used by the webhook route
 * to push real-time status updates to all connected browser clients.
 */

const WebSocket = require('ws');

let wss = null;

/**
 * Called once from index.js after the WS server is created.
 * @param {WebSocket.Server} server
 */
function init(server) {
  wss = server;
}

/**
 * Broadcast a JSON payload to every connected browser client.
 * @param {object} payload
 */
function broadcast(payload) {
  if (!wss) return;
  const data = JSON.stringify(payload);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  });
}

module.exports = { init, broadcast };
