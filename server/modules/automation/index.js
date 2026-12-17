// Outgoing webhooks (for n8n): what happened, signed, at least once. Reads the change log with a cursor
// per hook, so nothing is lost while n8n is down and no module has to announce anything.
// n8n answers through the normal API with an API key; nothing here can send an application.
// Etappe 6 skeleton: 6c fills the routes and the worker.
import { createTable } from '../../db.js';

export const id = 'automation';
export function migrate(db) {
  // secret_sealed: the HMAC secret, secrets.seal() as base64, shown once on creation, never in the change log
  createTable(db, 'automation_hooks', ['name', 'url', 'events', 'active', 'secret_sealed', 'last_seq', 'last_status',
    'last_error', 'last_sent_at']);
}

export function routes(app, { store }) {
  const schema = { tags: [id] };
  app.get('/hooks', { schema }, () => store.list('automation_hooks'));
}
