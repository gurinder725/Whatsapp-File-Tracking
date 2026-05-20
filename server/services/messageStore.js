'use strict';

/**
 * In-memory message store.
 * Maps wam_id (WhatsApp message ID) → message record.
 *
 * In production you'd swap this for a database (Postgres, MongoDB, etc.)
 * but for a single-server deployment this is perfectly fine.
 */

/** @type {Map<string, MessageRecord>} */
const store = new Map();

/**
 * @typedef {Object} MessageRecord
 * @property {string}  id          - Internal UUID (used by the frontend)
 * @property {string}  wamId       - WhatsApp message ID (wam_id)
 * @property {string}  fileName
 * @property {number}  fileSize
 * @property {string}  mimeType
 * @property {string}  category    - image | video | document | audio
 * @property {string}  recipient   - Display name
 * @property {string}  toPhone     - E.164 phone number
 * @property {string}  status      - sending | sent | delivered | read | failed
 * @property {object}  timestamps  - { sending, sent, delivered, read }
 */

/**
 * Save a new message record keyed by wam_id.
 * @param {MessageRecord} record
 */
function save(record) {
  store.set(record.wamId, record);
}

/**
 * Retrieve a record by wam_id.
 * @param {string} wamId
 * @returns {MessageRecord|undefined}
 */
function getByWamId(wamId) {
  return store.get(wamId);
}

/**
 * Update the status and timestamp for a message.
 * @param {string} wamId
 * @param {string} status  - sent | delivered | read | failed
 * @param {Date}   ts
 * @returns {MessageRecord|null}
 */
function updateStatus(wamId, status, ts) {
  const record = store.get(wamId);
  if (!record) return null;

  record.status = status;
  record.timestamps[status] = ts;
  return record;
}

/**
 * Return all records as an array, newest first.
 * @returns {MessageRecord[]}
 */
function getAll() {
  return Array.from(store.values()).reverse();
}

module.exports = { save, getByWamId, updateStatus, getAll };
