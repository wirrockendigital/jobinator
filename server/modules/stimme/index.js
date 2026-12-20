// "Stimme & Profil": who the user is, what can be proven, photo and signature.
// Photo and signature are never given to the AI and never placed anywhere automatically.
// Their bytes are for the browser session only: API keys (agents, MCP) get 403, also on /api/v1/files (see app.js).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createTable } from '../../db.js';
import { getSettings, setSetting, httpError } from '../../records.js';
import { createSecrets } from '../../secrets.js';
import { cvRoutes, stations, certNote, references, HIDDEN } from './cv.js';
import * as docx from '../studio/docx.js';
import * as pdf from '../studio/pdf.js';
import { defaultTemplate } from '../studio/index.js';

export const id = 'stimme';

const PROFILE = ['name', 'headline', 'street', 'postal_code', 'city', 'phone', 'mobile', 'email', 'birth_date', 'birth_place', 'marital_status', 'married_since',
  'cv_facts', 'usp', 'style', 'taboo', 'salutation', 'signoff'];
const JSON_FIELDS = { roles: [], children: [], links: [], visibility: {} };
const MARITAL = ['single', 'married', 'partnership', 'divorced', 'widowed'];
const MARITAL_DE = { single: 'ledig', married: 'verheiratet', partnership: 'in Partnerschaft', divorced: 'geschieden', widowed: 'verwitwet' };
// Who may see a field: 'cv' (CV and AI), 'ai' (AI only), 'private' (nobody).
const VISIBLE = [...PROFILE, ...Object.keys(JSON_FIELDS)].filter((f) => f !== 'visibility');
const PRIVATE_BY_DEFAULT = ['marital_status', 'married_since', 'children', 'birth_place', 'birth_date']; // the voluntary details

export function migrate(db) {
  createTable(db, 'stimme_profile', [...PROFILE, 'address', ...Object.keys(JSON_FIELDS)]); // address: the old "street\nZIP" text, read until a save
  // hidden: 1 = "not in documents": left out of everything the AI and the templates are given (the person sees it, nobody else).
  // kind: job|apprenticeship|study|training|self_employed|volunteer|break|other; start/end 'YYYY-MM' (end '' = today).
  // cert_*: certificate state, the studio attachment, and the saved AI reading (JSON).
  createTable(db, 'stimme_stations', ['kind', 'start', 'end', 'company', 'role', 'place', 'description', 'tasks', 'achievements', 'skills',
    'cert_status', 'cert_requested_at', 'cert_reason', 'cert_attachment_id', 'cert_check', 'hidden']);
  createTable(db, 'stimme_projects', ['station_id', 'title', 'start', 'end', 'role', 'team_size', 'tech', 'result', 'description', 'hidden']);
  createTable(db, 'stimme_evidence', ['statement', 'source', 'file_id', 'hidden']);
}

const getProfile = (store) => {
  const row = store.list('stimme_profile')[0];
  const json = Object.fromEntries(Object.entries(JSON_FIELDS).map(([f, empty]) => [f, row?.[f] ? JSON.parse(row[f]) : empty]));
  const defaults = Object.fromEntries(VISIBLE.map((f) => [f, PRIVATE_BY_DEFAULT.includes(f) ? 'private' : 'cv']));
  // birth_date was 'cv' by default until schema 5: a profile saved before keeps it (every save since stores the choice)
  if (row && !('birth_date' in json.visibility)) defaults.birth_date = 'cv';
  const { address: addressVis, ...visibility } = json.visibility;
  const old = addressVis ? { street: addressVis, postal_code: addressVis } : {};
  return { ...Object.fromEntries(PROFILE.map((f) => [f, row?.[f] ?? ''])), ...splitAddress(row), ...json, visibility: { ...defaults, ...old, ...visibility } };
};

/** Until schema 7 street and ZIP were one text ("Weg 3\n12345" or "c/o X, Weg 3, 12345 Ort"): split it while the new fields were never saved. */
function splitAddress(row) {
  if (!row?.address || row.street != null || row.postal_code != null) return {};
  const parts = row.address.split(/\r?\n|,/u).map((s) => s.trim()).filter(Boolean);
  const at = parts.findIndex((s, i) => i > 0 && ZIP.test(s)); // the street comes before the ZIP
  if (at < 0) return { street: parts.join(', '), postal_code: '', city: row.city ?? '' };
  const [, postal_code, place] = parts[at].match(ZIP);
  return { street: parts.slice(0, at).join(', '), postal_code, city: row.city || place };
}
const ZIP = /^(?:(?:D|A|CH)-\s?)?(\d{4,5})\s*(.*)$/u;
const evidence = (store) => store.list('stimme_evidence').map(({ id, statement, source, file_id, hidden }) => ({ id, statement, source, file_id, hidden: hidden ? 1 : 0 }));

/** A station or project the AI may mention: not hidden itself, and a project not of a hidden station. Else null. */
export function visibleEntry(store, id) {
  const station = store.get('stimme_stations', id);
  if (station) return station.hidden ? null : station;
  const project = store.get('stimme_projects', id);
  if (!project || project.hidden) return null;
  return project.station_id && store.get('stimme_stations', project.station_id)?.hidden ? null : project;
}

/** Profile and evidence as plain text for a prompt. No contact or birth data: templates fill those locally. */
export function profileForAi(store) {
  const all = getProfile(store);
  // Private fields never leave; contact and birth data are not listed below at all.
  const p = Object.fromEntries(Object.entries(all).map(([f, v]) => [f, all.visibility[f] === 'private' ? (Array.isArray(v) ? [] : '') : v]));
  const shown = (x) => !x.hidden;
  const proofs = evidence(store).filter(shown);
  const jobs = stations(store).filter(shown);
  // a project of a hidden station is hidden with it (it would otherwise turn up as a project without a station)
  const projects = store.list('stimme_projects').filter((x) => visibleEntry(store, x.id));
  if (!p.name && !p.headline && !p.cv_facts && !p.usp && !p.roles.length && !proofs.length && !jobs.length) return '';
  const lines = (title, value) => (value ? [`## ${title}`, value, ''] : []);
  const project = (x) => `  - Project: ${[x.title, x.role, x.team_size && `team of ${x.team_size}`, x.tech && `tech: ${x.tech}`, x.result && `result: ${x.result}`, x.description].filter(Boolean).join('; ')}`;
  const station = (s) => [`- ${s.start} to ${s.end || 'today'} (${s.kind}): ${[s.role, s.company, s.place].filter(Boolean).join(', ')}`,
    ...[['Description', s.description], ['Tasks', s.tasks], ['Achievements', s.achievements], ['Skills', s.skills]].filter(([, v]) => v).map(([k, v]) => `  ${k}: ${v}`),
    ...projects.filter((x) => x.station_id === s.id).map(project)].join('\n');
  // only the status and the number: no names, years or dates
  const family = [p.marital_status && `Marital status: ${p.marital_status}`, p.children.length && `Children: ${p.children.length}`].filter(Boolean).join('\n');
  return [
    'Only claim about the person what is stated in this profile or the evidence below. Never invent facts.',
    '',
    ...lines('Name', p.name),
    ...lines('Headline', p.headline),
    ...lines('Career stations', jobs.map(station).join('\n')),
    ...lines('Projects without a station', projects.filter((x) => !jobs.some((s) => s.id === x.station_id)).map(project).join('\n')),
    ...lines('Family', family),
    ...lines('Further CV facts', p.cv_facts),
    ...lines('What makes this person stand out', p.usp),
    ...lines('Writing style', p.style),
    ...lines('Words never to use', p.taboo),
    ...lines('Salutation', p.salutation),
    ...lines('Sign-off', p.signoff),
    ...lines('Role variants', p.roles.map((r) => `- ${r.name}: ${r.focus}`).join('\n')),
    ...lines('Evidence', proofs.map((e) => `- ${e.statement} (source: ${e.source || 'none given'})`).join('\n')),
  ].join('\n').trim();
}

/** Values for template placeholders like {{Name}}. Photo and signature are not here: a human places them. */
export function placeholders(store) {
  const p = getProfile(store);
  const locale = getSettings(store, []).language === 'de' ? 'de-DE' : 'en-GB';
  const date = (d) => d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  const open = (f) => (p.visibility[f] === 'cv' ? p[f] : ''); // only fields shown in the CV fill a template ('ai' = for the AI only)
  const zipCity = [open('postal_code'), open('city')].filter(Boolean).join(' ');
  return {
    Name: open('name'), Headline: open('headline'), Strasse: open('street'), PLZ: open('postal_code'), Ort: open('city'), PLZ_Ort: zipCity,
    Adresse: [open('street'), zipCity].filter(Boolean).join(', '), Telefon: open('phone'), Mobil: open('mobile'), Email: open('email'),
    Familienstand: open('marital_status') && (MARITAL_DE[p.marital_status] ?? ''),
    Geburtsdatum: open('birth_date') && date(new Date(`${open('birth_date')}T00:00`)), Geburtsort: open('birth_place'),
    Datum: date(new Date()), Anrede: open('salutation'), Grussformel: open('signoff'),
  };
}

const SLOT_BULLETS = [3, 2, 1, 4, 2, 2]; // "Aufgabe" lines of the six jobs in the Sand CV, in order
const mmYyyy = (m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
const span = (s) => `${mmYyyy(s.start)} – ${s.end ? mmYyyy(s.end) : 'heute'}`;
const bullets = (s) => `${s.tasks ?? ''}\n${s.achievements ?? ''}`.split(/\n|;/).map((x) => x.trim()).filter(Boolean);
const at = (...parts) => parts.filter(Boolean).join(', ');

/** The CV's placeholders: the profile (as placeholders()) and the stations in the slots of the Sand CV. Hidden stations stay out. */
// shortcut: the slots are the Sand CV's names; another template gets what matches its names, the rest stays empty.
export function cvValues(store, now = new Date()) {
  const p = placeholders(store);
  const { links, usp, visibility } = getProfile(store);
  const shown = stations(store).filter((s) => !s.hidden);
  const work = shown.filter((s) => ['job', 'self_employed'].includes(s.kind));
  const jobs = work.slice(0, 6);
  const edu = shown.find((s) => ['apprenticeship', 'study'].includes(s.kind));
  const other = shown.find((s) => ['volunteer', 'other'].includes(s.kind));
  const first = work.map((s) => s.start).sort()[0];
  const years = first ? Math.floor((now.getFullYear() * 12 + now.getMonth() - (Number(first.slice(0, 4)) * 12 + Number(first.slice(5, 7)) - 1)) / 12) : 0;
  const shownLinks = visibility.links === 'cv' ? links.map((l) => l.label || l.url) : [];
  const v = {
    ...p, NAME: p.Name.toUpperCase(), EMail: p.Email, FACHGEBIET: p.Headline, Jahre: years ? String(years) : '', Kurzprofil: visibility.usp === 'cv' ? usp : '',
    Aufgabe: SLOT_BULLETS.flatMap((n, i) => Array.from({ length: n }, (_, k) => (jobs[i] ? bullets(jobs[i])[k] ?? '' : ''))),
    Kompetenz: [...new Set(shown.flatMap((s) => (s.skills ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)))].slice(0, 8),
    Weiterbildung: shown.filter((s) => s.kind === 'training').map((s) => at(s.role, s.company, s.end?.slice(0, 4))),
    Link_1: shownLinks[0], Link_2: shownLinks[1],
  };
  jobs.forEach((s, i) => Object.assign(v, { [`Zeitraum_${i + 1}`]: span(s), [`Position_${i + 1}`]: s.role || s.company, [`Firma_${i + 1}`]: at(s.role && s.company, s.place) }));
  if (edu) Object.assign(v, { Zeitraum_Ausbildung: span(edu), Abschluss: edu.role || edu.company, Schule: at(edu.role && edu.company, edu.place) });
  if (other) Object.assign(v, { Zeitraum_Station: span(other), Station: other.role || other.company, Detail: bullets(other).slice(0, 3), Stationsort: at(other.role && other.company, other.place) });
  return v;
}

/** The explanation for missing certificates as PDF, unsigned, in the given template (bytes; none: Sand's). Used by the preview and by studio's folder. */
export function certNotePdf(store, withReferences, template = null) {
  const note = certNote(store);
  const zip = docx.prepareTemplate(docx.open(template ?? readFileSync(new URL('../../../vorlagen/sand/erklaerung.docx', import.meta.url))));
  const p = placeholders(store);
  // as the preview: the mobile number first
  const values = { ...p, EMail: p.Email, Telefon: p.Mobil || p.Telefon, Titel: note.title, Untertitel: note.subtitle, Erklaerung: note.text, Anlagenzeile: withReferences ? 'Anlage: Referenzen' : '' };
  // this page cannot be edited as a document: whatever has no value (also the signature) stays blank, never "{{…}}"
  docx.fillText(zip, Object.fromEntries(docx.placeholders(zip).map((n) => [n, values[n] || ' '])));
  return pdf.docxToPdf(docx.save(zip));
}

// Drops EXIF, XMP, IPTC and comments (location, camera, names) from a JPEG.
function stripJpeg(bytes) {
  const bad = () => httpError(400, 'not a JPEG');
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw bad();
  const keep = [bytes.subarray(0, 2)];
  for (let at = 2; ;) {
    if (bytes[at] !== 0xff || at + 4 > bytes.length) throw bad();
    const marker = bytes[at + 1];
    if (marker === 0xda) return Buffer.concat([...keep, bytes.subarray(at)]); // image data starts
    const end = at + 2 + bytes.readUInt16BE(at + 2);
    if (![0xe1, 0xed, 0xfe].includes(marker)) keep.push(bytes.subarray(at, end));
    at = end;
  }
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const signatureId = (store, files) => files.meta(store.list('settings', { key: 'stimme.signature' })[0]?.value ?? '')?.id ?? null;

/** The active signature as PNG bytes, or null. It is stored encrypted; studio places it only on a human click. */
export function signaturePng({ store, files, dataDir }) {
  const fileId = signatureId(store, files);
  return fileId ? createSecrets(dataDir).open(files.read(fileId)) : null;
}

function chosenPhoto(store, list) {
  const id = store.list('settings', { key: 'stimme.photo' })[0]?.value;
  return list.find((f) => f.id === id) ?? list[0];
}

/** cvValues() as this template takes them: a Sand CV added before it had {{Firma_1}} keeps the first company in its title line. */
export const cvFor = (zip, values) => (docx.placeholders(zip).includes('Firma_1') ? values : { ...values, Position_1: at(values.Position_1, values.Firma_1) });

/** Fills an opened CV template with cvValues(), without gaps. */
export const fillCv = (zip, values) => docx.fillCompact(zip, cvFor(zip, values));

export function defaultPhoto({ store, files }) {
  const photo = chosenPhoto(store, files.list('photo'));
  return photo ? { mime: photo.mime, bytes: files.read(photo.id) } : null;
}

export function routes(app, ctx) {
  const { store, files, dataDir } = ctx;
  // Only the person at the browser may change photos and the signature or see the signature, never an API key.
  const human = { config: { sessionOnly: true } };
  const tags = [id];
  const schema = { tags };
  const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, ...(required.length && { required }) });
  const str = (maxLength = 20000) => ({ type: 'string', maxLength });

  app.get('/profile', { schema }, () => getProfile(store));
  const role = object({ name: { type: 'string', minLength: 1, maxLength: 200 }, focus: str(2000) }, ['name', 'focus']);
  app.put('/profile', {
    schema: {
      tags,
      body: object({
        ...Object.fromEntries(PROFILE.map((f) => [f, str()])),
        birth_date: { type: 'string', anyOf: [{ const: '' }, { format: 'date' }] },
        married_since: { type: 'string', anyOf: [{ const: '' }, { format: 'date' }] },
        marital_status: { type: 'string', enum: ['', ...MARITAL] },
        roles: { type: 'array', maxItems: 30, items: role },
        children: { type: 'array', maxItems: 20, items: object({ name: str(200), birth_date: { type: 'string', anyOf: [{ const: '' }, { format: 'date' }] } }, ['name']) },
        links: { type: 'array', maxItems: 30, items: object({ label: str(200), url: { type: 'string', maxLength: 2000, pattern: '^https?://\\S+$' } }, ['url']) },
        visibility: object(Object.fromEntries(VISIBLE.map((f) => [f, { type: 'string', enum: ['cv', 'ai', 'private'] }]))),
      }),
    },
  }, (request) => {
    // the choices are stored in full, also those not sent, so a later change of a default never changes a saved profile
    // an old one-text address is written split, so a save that sends only some of its fields keeps the others
    const body = { ...splitAddress(store.list('stimme_profile')[0]), ...request.body, visibility: { ...getProfile(store).visibility, ...request.body.visibility } };
    const data = Object.fromEntries(Object.entries(body).map(([f, v]) => [f, f in JSON_FIELDS ? JSON.stringify(v) : v]));
    const row = store.list('stimme_profile')[0];
    if (row) store.update('stimme_profile', row.id, data);
    else store.insert('stimme_profile', data);
    return getProfile(store);
  });

  cvRoutes(app, ctx, { getProfile, tags, object, str });

  app.get('/cert-note/pdf', { ...human, schema: { tags, summary: 'The explanation for missing certificates as PDF. Humans only.' } }, async (request, reply) => {
    if (!certNote(store).text.trim()) throw httpError(409, 'no text yet');
    const tpl = defaultTemplate(store, 'erklaerung');
    const bytes = await certNotePdf(store, references(ctx.db, store).length > 0, tpl && files.read(tpl.file_id));
    return reply.type('application/pdf').header('content-disposition', 'inline; filename="Erklaerung.pdf"').send(bytes);
  });

  // The CV in the template studio would take, as PNG pages. Rendered once per content (the newest few are kept).
  const previews = new Map(); // key → Promise of PNG buffers
  app.get('/cv/preview', { ...human, schema: { tags, summary: 'Render the CV in its template; answers the key and page count for /cv/preview/:key/:page. Humans only (the photo is in it).' } }, async () => {
    const tpl = defaultTemplate(store, 'lebenslauf');
    if (!tpl) throw httpError(409, 'no template for lebenslauf');
    const values = cvValues(store);
    const photo = defaultPhoto(ctx);
    // the content, not the id: an own template keeps its id when it is edited
    const key = createHash('sha256').update(JSON.stringify([files.meta(tpl.file_id)?.sha256, values])).update(photo?.bytes ?? '').digest('hex').slice(0, 32);
    if (!previews.has(key)) {
      const zip = docx.open(files.read(tpl.file_id));
      fillCv(zip, values);
      docx.setPhoto(zip, photo);
      const job = pdf.docxToPngs(docx.save(zip));
      job.catch(() => previews.delete(key));
      previews.set(key, job);
      if (previews.size > 6) previews.delete(previews.keys().next().value);
    }
    return { key, pages: (await previews.get(key)).length, template: { id: tpl.id, name: tpl.name } };
  });
  app.get('/cv/preview/:key/:page', { ...human, schema }, async (request, reply) => {
    const png = (await previews.get(request.params.key))?.[Number(request.params.page) - 1];
    if (!png) throw httpError(404, 'not found');
    return reply.type('image/png').header('cache-control', 'private, max-age=86400').send(png);
  });

  const fields = { statement: { type: 'string', minLength: 1, maxLength: 2000 }, source: str(2000), file_id: { type: ['string', 'null'], maxLength: 64 }, hidden: HIDDEN };
  const checkFile = ({ file_id }) => {
    if (file_id && !files.meta(file_id)) throw httpError(400, 'unknown file_id');
  };
  const one = (evidenceId) => evidence(store).find((e) => e.id === evidenceId);
  app.get('/evidence', { schema }, () => evidence(store));
  app.post('/evidence', { schema: { tags, body: object(fields, ['statement']) } }, (request, reply) => {
    checkFile(request.body);
    reply.code(201);
    return one(store.insert('stimme_evidence', request.body).id);
  });
  app.patch('/evidence/:id', { schema: { tags, body: object(fields) } }, (request) => {
    checkFile(request.body);
    if (!store.update('stimme_evidence', request.params.id, request.body)) throw httpError(404, 'not found');
    return one(request.params.id);
  });
  app.delete('/evidence/:id', { schema }, (request, reply) => {
    if (!store.remove('stimme_evidence', request.params.id)) throw httpError(404, 'not found');
    return reply.code(204).send();
  });

  for (const type of ['image/jpeg', 'image/png']) app.addContentTypeParser(type, { parseAs: 'buffer' }, (request, payload, done) => done(null, payload));
  const upload = (summary, mime) => ({ bodyLimit: 10 * 1024 * 1024, schema: { tags, summary, consumes: [mime] } });

  const photos = () => {
    const list = files.list('photo');
    const chosen = chosenPhoto(store, list)?.id;
    return list.map((f) => ({ id: f.id, name: f.name, created_at: f.created_at, default: f.id === chosen }));
  };
  const photo = (photoId) => {
    if (files.meta(photoId)?.kind !== 'photo') throw httpError(404, 'not found');
    return photoId;
  };
  app.get('/photos', { ...human, schema }, photos);
  app.post('/photos', { ...human, ...upload('Add a cropped photo (raw JPEG body). Metadata is removed. Humans only.', 'image/jpeg') }, (request, reply) => {
    if (!Buffer.isBuffer(request.body)) throw httpError(400, 'send a JPEG as the request body');
    files.put(stripJpeg(request.body), { name: 'photo.jpg', mime: 'image/jpeg', kind: 'photo' });
    reply.code(201);
    return photos();
  });
  app.put('/photos/default', { ...human, schema: { tags, body: object({ id: { type: 'string', maxLength: 64 } }, ['id']) } }, (request) => {
    setSetting(store, 'stimme.photo', photo(request.body.id));
    return photos();
  });
  app.delete('/photos/:id', { ...human, schema }, (request) => {
    files.remove(photo(request.params.id));
    return photos();
  });

  const signature = () => ({ id: signatureId(store, files) });
  app.get('/signature', { ...human, schema }, signature);
  app.get('/signature/image', { ...human, schema: { tags, summary: 'The signature as PNG. Humans only.' } }, (request, reply) => {
    const png = signaturePng(ctx);
    if (!png) throw httpError(404, 'not found');
    return reply.type('image/png').send(png);
  });
  app.put('/signature', { ...human, ...upload('Set the signature (raw PNG body), stored encrypted. Humans only.', 'image/png') }, (request) => {
    if (!Buffer.isBuffer(request.body) || !request.body.subarray(0, 8).equals(PNG)) throw httpError(400, 'send a PNG as the request body');
    const sealed = createSecrets(dataDir).seal(request.body);
    setSetting(store, 'stimme.signature', files.put(sealed, { name: 'signature.png.enc', mime: 'application/octet-stream', kind: 'signature', notes: 'aes-256-gcm' }).id);
    return signature();
  });
  app.delete('/signature', { ...human, schema }, () => {
    const current = signature().id;
    if (current) files.remove(current);
    return signature();
  });
}
