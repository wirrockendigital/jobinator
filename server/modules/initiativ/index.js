// Module "initiativ": target companies for unsolicited applications, from a scout suggestion ('target.taken', contract
// in modules/scout/index.js) or entered by hand. A target collects what speaks for the company (reason, occasions with
// sources, contact persons) and becomes an application (source 'initiativ', no job) when a human clicks
// "Bewerbung anlegen". The AI draft then comes from studio, which uses the target's research as data.
import { createTable } from '../../db.js';

export const id = 'initiativ';

export function migrate(db) {
  // status: new | researching | ready | applied | dropped. occasions/sources: JSON. contact_id: chosen contact person.
  createTable(db, 'initiativ_targets', ['company_id', 'status', 'reason', 'occasions', 'sources', 'contact_id',
    'application_id', 'notes']);
}

export function routes(app, ctx) {}
