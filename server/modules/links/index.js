// Own short links per application on the user's Shlink, and their clicks (a hint, not proof).
// Etappe 6 skeleton: 6a fills the routes, the Shlink client and the poller.
import { createTable } from '../../db.js';

export const id = 'links';
export function migrate(db) {
  // one row: the Shlink connection (secret_sealed: the API key, secrets.seal() as base64, never in a response or the change log)
  createTable(db, 'links_shlink', ['url', 'domain', 'secret_sealed', 'last_poll_at', 'last_error']);
  createTable(db, 'links_links', ['application_id', 'label', 'target_url', 'short_url', 'short_code', 'domain', 'visits',
    'last_visit_at', 'last_checked_at']);
  // key: dedup of a visit (Shlink visits carry no id); bots are never stored
  createTable(db, 'links_visits', ['link_id', 'application_id', 'at', 'place', 'browser', 'device', 'referer', 'key']);
}

export function routes(app, { store }) {
  const schema = { tags: [id] };
  app.get('/links', { schema }, () => store.list('links_links'));
}
