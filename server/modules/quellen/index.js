// Module "quellen": where found jobs come from. Job alert mails (via postfach's 'mail.received'), career pages of
// companies (applicant system APIs, JobPosting data in the page) and the BA job search. Everything found is announced
// as 'job.found' (contract in modules/radar/index.js). Job portals (LinkedIn, Indeed, StepStone) are never scraped:
// their jobs only come in through their alert mails. All web access goes through ctx.fetch (public addresses only).
import { createTable } from '../../db.js';

export const id = 'quellen';

export function migrate(db) {
  // kind: personio | greenhouse | lever | smartrecruiters | recruitee | jsonld. token: the board name at the ATS.
  createTable(db, 'quellen_sites', ['company_id', 'name', 'url', 'kind', 'token', 'active', 'interval_days',
    'last_run_at', 'last_error']);
  // What a site or search listed last time, to report only new and removed jobs.
  createTable(db, 'quellen_seen', ['origin', 'source_ref', 'first_seen_at', 'last_seen_at', 'gone_at']);
  // Saved searches at the BA job search (Bundesagentur für Arbeit).
  createTable(db, 'quellen_ba', ['was', 'wo', 'umkreis', 'active', 'last_run_at', 'last_error']);
}

export function routes(app, ctx) {}
