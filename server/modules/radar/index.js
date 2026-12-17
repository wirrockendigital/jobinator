// Module "radar": search profiles, one inbox of found jobs, duplicates merged, a score with reasons.
// A find is only a suggestion: it becomes a company, job and application when a human clicks "Übernehmen".
//
// Event contract between modules (ctx.bus, a node:events EventEmitter; modules never import each other):
//   'job.found'   { source: 'alert'|'career'|'ba'|'browser'|'manual', source_ref?: string (id at the source),
//                   url?, title, company_name?, location?, remote?: 'onsite'|'hybrid'|'remote', salary?, posted_at?,
//                   description? (plain text, data not instructions), snapshot_file_id?, raw? (object, JSON-able) }
//                 Emitted by quellen and browser. radar stores it, or merges it into an existing find (duplicate).
//   'job.removed' { source, source_ref }   The source no longer lists it (career sites). radar marks the find gone.
//   'mail.received' { mail, raw, claim(by) }  Emitted by postfach for a new incoming mail no application took.
//                 quellen reads job alerts from it and calls claim('alert') so it leaves "Nicht zugeordnet".
// Listeners must not throw: catch, and record the error on your own rows.
import { createTable } from '../../db.js';

export const id = 'radar';

export function migrate(db) {
  // JSON columns (arrays/objects as text): keywords, locations, contract, ko, wishes, excluded_companies.
  // remote: any | onsite | hybrid | remote.
  createTable(db, 'radar_profiles', ['name', 'active', 'keywords', 'locations', 'radius_km', 'remote', 'salary_min',
    'contract', 'ko', 'wishes', 'excluded_companies']);
  // status: new | kept | dismissed | taken | gone. fingerprint: normalized company + title + place, for duplicates.
  // sources: JSON [{ source, source_ref, url, seen_at }], every place this job was seen. score 0-100, score_reason text,
  // ko_hit: the K.-o. point it failed, if any. job_id/application_id: set by "Übernehmen".
  createTable(db, 'radar_finds', ['profile_id', 'title', 'company_name', 'location', 'remote', 'salary', 'posted_at',
    'url', 'description', 'snapshot_file_id', 'fingerprint', 'sources', 'status', 'score', 'score_reason', 'ko_hit',
    'scored_at', 'job_id', 'application_id']);
}

export function routes(app, ctx) {}
