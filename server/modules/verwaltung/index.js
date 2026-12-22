import { createTable } from '../../db.js';
import { CLOSED } from '../../entities.js';
import { APPLICATION_SELECT } from '../../core.js';
import { httpError, getSettings } from '../../records.js';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { importFile } from './import.js';
import { scanFolder, KINDS } from './folder-scan.js';
import { proposeFromFolder } from './folder-proposal.js';
import { fenced } from '../stimme/cv.js';
import { proposeSplit } from './pdf-split.js';
import { todayRoutes } from './today.js';
import { RANGES, since, stats, evidence, evidencePdf } from './report.js';

export const id = 'verwaltung';

export function migrate(db) {
  createTable(db, 'verwaltung_imports', ['key', 'application_id']);
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function routes(app, { db, store, modules, ai }) {
  const schema = { tags: [id] };
  const open = CLOSED.map((s) => `'${s}'`).join(', ');
  const followUps = (until = '9999-12-31') =>
    db.prepare(`${APPLICATION_SELECT} AND a.follow_up_at <= ? AND a.status NOT IN (${open}) ORDER BY a.follow_up_at`).all(until);
  todayRoutes(app, { db, store, modules });
  app.get('/followups', { schema }, () => followUps());

  const day = { type: 'string', format: 'date' };
  app.get('/calendar', {
    schema: { ...schema, querystring: { type: 'object', required: ['from', 'to'], properties: { from: day, to: day } } },
  }, (request) => {
    const { from, to } = request.query;
    return db.prepare(`
      SELECT 'followup' AS type, a.id, a.follow_up_at AS date, NULL AS title, c.name AS company_name, j.title AS job_title,
          a.id AS application_id, 0 AS done, NULL AS location, NULL AS notes
        FROM applications a LEFT JOIN companies c ON c.id = a.company_id LEFT JOIN jobs j ON j.id = a.job_id
        WHERE a.deleted_at IS NULL AND a.follow_up_at BETWEEN ? AND ? AND a.status NOT IN (${open})
      UNION ALL
      SELECT t.kind, t.id, t.due_at, t.title, c.name, j.title, t.application_id, COALESCE(t.done, 0), t.location, t.notes
        FROM tasks t LEFT JOIN applications a ON a.id = t.application_id AND a.deleted_at IS NULL
        LEFT JOIN companies c ON c.id = a.company_id LEFT JOIN jobs j ON j.id = a.job_id
        WHERE t.deleted_at IS NULL AND substr(t.due_at, 1, 10) BETWEEN ? AND ?
      ORDER BY date`).all(from, to, from, to);
  });

  // Reports: ?range=30|3m|year|all (default all). Evidence = what was sent, newest first.
  const range = { type: 'object', properties: { range: { type: 'string', enum: RANGES } } };
  app.get('/evidence', { schema: { ...schema, querystring: range } }, (request) => evidence(db, APPLICATION_SELECT, since(request.query.range)));
  app.get('/evidence.pdf', { schema: { ...schema, querystring: range } }, async (request, reply) => {
    const { range: r = 'all' } = request.query;
    let name = '';
    try { name = store.list('stimme_profile')[0]?.name ?? ''; } catch { /* module off: no name on the sheet */ }
    const pdf = await evidencePdf(evidence(db, APPLICATION_SELECT, since(r)), { range: r, name, lang: getSettings(store, modules).language });
    return reply.type('application/pdf').header('content-disposition', 'attachment; filename="nachweis-bewerbungen.pdf"').send(pdf);
  });

  app.get('/stats', { schema: { ...schema, querystring: range } }, (request) => stats(db, since(request.query.range)));

  for (const type of [XLSX, 'application/octet-stream', 'text/csv']) app.addContentTypeParser(type, { parseAs: 'buffer' }, (request, payload, done) => done(null, payload));
  app.addContentTypeParser('application/pdf', { parseAs: 'buffer' }, (request, payload, done) => done(null, payload));
  app.post('/pdf-split/propose', {
    bodyLimit: 50 * 1024 * 1024,
    schema: { ...schema, summary: 'Suggest document boundaries in a PDF without saving it.', consumes: ['application/pdf'] },
  }, async (request) => {
    if (!Buffer.isBuffer(request.body)) throw httpError(400, 'send the file as the request body');
    return proposeSplit(request.body);
  });

  app.post('/import', {
    bodyLimit: 10 * 1024 * 1024,
    schema: {
      ...schema,
      summary: 'Import an .xlsx or .csv of past applications (raw file as body). Repeating it adds nothing twice. dry_run=true only reads and returns columns and a preview; map is JSON {columnIndex: field} to override the detected columns.',
      consumes: [XLSX],
      querystring: { type: 'object', additionalProperties: false, properties: { dry_run: { type: 'boolean' }, map: { type: 'string', maxLength: 2000 } } },
    },
  }, async (request) => {
    if (!Buffer.isBuffer(request.body)) throw httpError(400, 'send the file as the request body');
    let map = {};
    try { map = JSON.parse(request.query.map || '{}'); } catch { throw httpError(400, 'invalid column mapping'); }
    return importFile(store, request.body, { map, dryRun: request.query.dry_run });
  });
  // Resolves a folder below JOBINATOR_IMPORT_ROOT; anything else is a 400.
  const importFolder = async (wanted) => {
    if (!process.env.JOBINATOR_IMPORT_ROOT) throw httpError(400, 'JOBINATOR_IMPORT_ROOT is not set');
    let root; let folder;
    try {
      root = await realpath(process.env.JOBINATOR_IMPORT_ROOT);
      folder = await realpath(path.resolve(root, wanted));
    } catch { throw httpError(400, 'folder not found'); }
    const rel = path.relative(root, folder);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw httpError(400, 'folder is outside the import root');
    return folder;
  };
  const pathBody = { type: 'object', required: ['path'], additionalProperties: false, properties: { path: { type: 'string', minLength: 1, maxLength: 1000 } } };
  // A proposal only: reads a folder under JOBINATOR_IMPORT_ROOT and says what kind each file is. Saves nothing.
  app.post('/folder-scan', {
    schema: { ...schema, summary: 'Read an application folder (below JOBINATOR_IMPORT_ROOT) and propose a kind for every file. Saves nothing.',
      body: pathBody },
  }, async (request) => {
    const folder = await importFolder(request.body.path);
    let asked = 0;
    let broken = false; // no provider or a failing one: ask no more
    const classify = async ({ path: file, hints, text }) => {
      if (broken || asked++ >= 100) return null;
      try {
        const answer = await ai.complete({ personal: true, prompt: fenced('FILE', JSON.stringify({ path: file, ...hints, text: text.slice(0, 1500) })),
          system: `Sort one file of a job application folder. Kinds: ${KINDS.join(', ')}. Answer only with JSON: {"kind":"…"}. Use "other" when unsure.` });
        return JSON.parse(String(answer).match(/\{[\s\S]*\}/)[0]);
      } catch { broken = true; return null; }
    };
    return scanFolder(folder, { classify });
  });
  // A proposal only: what importing a folder would create. Saves nothing.
  app.post('/folder-proposal', {
    schema: { ...schema, summary: 'Propose companies, applications, mails and attachments for an application folder (below JOBINATOR_IMPORT_ROOT). Saves nothing.', body: pathBody },
  }, async (request) => {
    const folder = await importFolder(request.body.path);
    const scan = await scanFolder(folder);
    return proposeFromFolder(scan, { readFile: (rel) => readFile(path.join(folder, rel)) });
  });
}
