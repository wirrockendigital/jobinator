// Interviews: an appointment is a core task of kind 'appointment'; this module adds how and where,
// who, an AI preparation (a suggestion from stored text) and notes, and a calendar file.
// Etappe 6 skeleton: 6b fills the routes.
import { createTable } from '../../db.js';

export const id = 'gespraeche';
export function migrate(db) {
  createTable(db, 'gespraeche_meetings', ['task_id', 'application_id', 'mode', 'place', 'people', 'prep', 'prep_at', 'notes']);
}

export function routes(app, { store }) {
  const schema = { tags: [id] };
  app.get('/meetings', { schema }, () => store.list('gespraeche_meetings'));
}
