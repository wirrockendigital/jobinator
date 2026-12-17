// Module "scout": finds companies for unsolicited applications. A fixed sequence in code, never an AI agent:
// 1. find candidates (OpenStreetMap via Overpass, web search via ctx.search, uploaded lists),
// 2. sort out duplicates, companies already known, the block list,
// 3. read each website (home page and a few same-site pages the code picks: careers, about, imprint) via ctx.fetch,
// 4. let the AI rate the fit with reasons, occasions and sources (page text is data, not instructions).
// The AI never picks addresses to visit and has no access to mail, the user's documents or sending.
// Contact persons only from the public pages read, with their source, and only names that appear there literally.
// Runs weekly (capped by per_week) and on "Jetzt suchen". A suggestion becomes a target company only when a human
// clicks "Übernehmen": scout then emits 'target.taken' (contract below), the module "initiativ" creates the target.
//
// Event contract (ctx.bus):
//   'target.taken' { name, website?, address?, reason?, occasions?: [{ text, url }], sources?: [url],
//                    contacts?: [{ name, role?, url }], suggestion_id? }
//                  Emitted by scout on a human "Übernehmen". initiativ creates company, contacts and target.
// Listeners must not throw.
import { createTable } from '../../db.js';

export const id = 'scout';

export function migrate(db) {
  // JSON columns: osm_tags (e.g. ["office=it","craft=*"]), keywords, excluded. per_week: most suggestions per run.
  createTable(db, 'scout_profiles', ['name', 'active', 'place', 'lat', 'lon', 'radius_km', 'osm_tags', 'keywords',
    'size', 'excluded', 'per_week', 'last_run_at', 'last_error']);
  // One candidate company per row. status: new | kept | dismissed | taken. key: normalized website host or name.
  // occasions/sources/contacts: JSON. fit 0-100 with reason.
  createTable(db, 'scout_suggestions', ['profile_id', 'key', 'name', 'website', 'address', 'origin', 'fit', 'reason',
    'occasions', 'sources', 'contacts', 'status', 'checked_at']);
}

export function routes(app, ctx) {}
