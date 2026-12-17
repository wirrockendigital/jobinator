// "Stimme & Profil": who the user is, what can be proven, photo and signature.
// Photo and signature are never given to the AI and never placed anywhere automatically.
// Their bytes are for the browser session only: API keys (agents, MCP) get 403, also on /api/v1/files (see app.js).
import { createTable } from '../../db.js';
import { getSettings, setSetting, httpError } from '../../records.js';
import { createSecrets } from '../../secrets.js';

export const id = 'stimme';

const PROFILE = ['name', 'headline', 'address', 'city', 'phone', 'email', 'birth_date', 'birth_place', 'cv_facts', 'usp', 'style', 'taboo', 'salutation', 'signoff'];

export function migrate(db) {
  createTable(db, 'stimme_profile', [...PROFILE, 'roles']);
  createTable(db, 'stimme_evidence', ['statement', 'source', 'file_id']);
}

const getProfile = (store) => {
  const row = store.list('stimme_profile')[0];
  return { ...Object.fromEntries(PROFILE.map((f) => [f, row?.[f] ?? ''])), roles: JSON.parse(row?.roles ?? '[]') };
};
const evidence = (store) => store.list('stimme_evidence').map(({ id, statement, source, file_id }) => ({ id, statement, source, file_id }));

/** Profile and evidence as plain text for a prompt. No contact or birth data: templates fill those locally. */
export function profileForAi(store) {
  const p = getProfile(store);
  const proofs = evidence(store);
  if (!p.name && !p.headline && !p.cv_facts && !p.usp && !p.roles.length && !proofs.length) return '';
  const lines = (title, value) => (value ? [`## ${title}`, value, ''] : []);
  return [
    'Only claim about the person what is stated in this profile or the evidence below. Never invent facts.',
    '',
    ...lines('Name', p.name),
    ...lines('Headline', p.headline),
    ...lines('CV facts', p.cv_facts),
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
  return {
    Name: p.name, Headline: p.headline, Adresse: p.address, Ort: p.city, Telefon: p.phone, Email: p.email,
    Geburtsdatum: p.birth_date && date(new Date(`${p.birth_date}T00:00`)), Geburtsort: p.birth_place,
    Datum: date(new Date()), Anrede: p.salutation, Grussformel: p.signoff,
  };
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
        roles: { type: 'array', maxItems: 30, items: role },
      }),
    },
  }, (request) => {
    const data = { ...request.body, ...(request.body.roles && { roles: JSON.stringify(request.body.roles) }) };
    const row = store.list('stimme_profile')[0];
    if (row) store.update('stimme_profile', row.id, data);
    else store.insert('stimme_profile', data);
    return getProfile(store);
  });

  const fields = { statement: { type: 'string', minLength: 1, maxLength: 2000 }, source: str(2000), file_id: { type: ['string', 'null'], maxLength: 64 } };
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
