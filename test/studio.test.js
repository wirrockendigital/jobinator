import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8, strToU8 } from 'fflate';
import { readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { signedIn, start } from './helpers.js';
import { createStore } from '../server/db.js';
import * as docx from '../server/modules/studio/docx.js';
import { clean, editsOf } from '../server/modules/studio/index.js';
import { certificates, pageCount, pdfText } from '../server/modules/studio/pdf.js';
import { setupProfile, completeCv, photoJpeg, PROFILE_TEXT, JOB_AD, CERTIFICATES, SIGNATURE_SIZE, signaturePng, photoPng, certificatePdf, standInAi, pdfImages } from './studio-fixtures.js';


const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const xmlOf = (bytes, part = 'word/document.xml') => strFromU8(unzipSync(new Uint8Array(bytes))[part]);

async function setup(t, options) {
  const ctx = await signedIn(t, options);
  const raw = async (method, url, payload, headers = {}) => {
    const res = await ctx.app.inject({ method, url, payload, headers, cookies: headers.authorization ? {} : ctx.cookies });
    return { status: res.statusCode, bytes: res.rawPayload, json: () => res.json() };
  };
  await setupProfile(ctx.call);
  const company = (await ctx.call('POST', '/api/v1/companies', { name: 'Musterwerk GmbH', address: 'Werkstraße 5, 12345 Musterstadt' })).body;
  const job = (await ctx.call('POST', '/api/v1/jobs', { company_id: company.id, title: 'Servicetechniker (m/w/d)', notes: JOB_AD })).body;
  const application = (await ctx.call('POST', '/api/v1/applications', { company_id: company.id, job_id: job.id })).body;
  return { ...ctx, raw, application, base: `/api/v1/studio/applications/${application.id}` };
}

test('placeholders are filled across split runs, lists fill in order, missing ones stay visible', () => {
  const xml = '<w:p><w:r><w:t>Hallo {{Na</w:t></w:r><w:r><w:t>me}}, {{Auf</w:t></w:r><w:r><w:t xml:space="preserve">gabe}} und {{Aufgabe}} und {{Aufgabe}}; {{Fehlt}}</w:t></w:r></w:p>';
  const out = docx.fillXml(xml, { Name: 'Erika & Co', Aufgabe: ['Wartung', 'Montage'] });
  const text = [...out.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
  assert.equal(text, 'Hallo Erika &amp; Co, Wartung und Montage und {{Aufgabe}}; {{Fehlt}}');
});

test('built-in templates: Sand, Klar and Linie added once, same placeholders per type, free fonts named, empty links gone', async (t) => {
  const { call, raw } = await setup(t);
  const templates = (await call('GET', '/api/v1/studio/templates')).body;
  const types = ['anschreiben', 'lebenslauf', 'motivation', 'erklaerung'];
  assert.deepEqual(templates.map((x) => [x.family, x.doc_type, x.builtin]), ['Sand', 'Klar', 'Linie'].flatMap((f) => types.map((type) => [f, type, true])));
  const letter = templates[0];
  for (const name of ['Name', 'Stelle', 'Anlagen', 'Unterschrift', 'Einstieg']) assert.ok(letter.placeholders.includes(name), name);
  for (const x of templates) assert.deepEqual([...x.placeholders].sort(), [...templates.find((s) => s.family === 'Sand' && s.doc_type === x.doc_type).placeholders].sort(), `${x.family} ${x.doc_type}`);
  const bytes = await Promise.all(templates.map(async (x) => (await raw('GET', `/api/v1/files/${x.file_id}`)).bytes));
  const all = bytes.flatMap((b) => Object.entries(unzipSync(new Uint8Array(b)))).filter(([n]) => n.endsWith('.xml')).map(([, b]) => strFromU8(b)).join('');
  assert.ok(!all.includes('"Georgia"') && !all.includes('"Helvetica Light"'));
  assert.ok(all.includes('"Gelasio"') && all.includes('"Roboto Light"'));
  assert.ok(!/<w:hyperlink\b[^>]*>(?:(?!<\/w:hyperlink>).)*<w:t><\/w:t><\/w:r><\/w:hyperlink>/.test(all), 'no empty hyperlinks');
  templates.forEach((x, i) => { if (x.doc_type === 'lebenslauf') assert.ok(xmlOf(bytes[i]).includes('{{Foto}}'), `${x.family}: photo frame kept`); });
});

test('built-in templates: a new family reaches an existing installation once', async (t) => {
  const { dataDir, app, call } = await setup(t);
  const before = (await call('GET', '/api/v1/studio/templates')).body.length;
  await app.close();
  // as an installation from before Klar and Linie: only Sand known and present
  const db = new DatabaseSync(join(dataDir, 'jobinator.sqlite'));
  db.prepare("DELETE FROM studio_templates WHERE family IN ('Klar', 'Linie')").run();
  db.prepare("UPDATE settings SET value = ? WHERE key = 'studio.builtin'").run(JSON.stringify(['Sand/anschreiben', 'Sand/lebenslauf', 'Sand/motivation', 'Sand/erklaerung']));
  db.close();
  const families = async () => {
    const { app: again } = await start(t, dataDir);
    await again.close();
    const check = new DatabaseSync(join(dataDir, 'jobinator.sqlite'));
    try { return check.prepare('SELECT family, COUNT(*) AS n FROM studio_templates GROUP BY family ORDER BY family').all().map((r) => [r.family, r.n]); } finally { check.close(); }
  };
  assert.deepEqual(await families(), [['Klar', 4], ['Linie', 4], ['Sand', 4]]);
  assert.deepEqual(await families(), [['Klar', 4], ['Linie', 4], ['Sand', 4]], 'no copy on the next start');
  assert.equal(before, 12);
});

test('documents: fill from template, photo swap, missing flagged, versions and restore, own templates', async (t) => {
  const { call, raw, base } = await setup(t);
  await raw('POST', '/api/v1/stimme/photos', photoJpeg, { 'content-type': 'image/jpeg' });

  const cv = await call('POST', `${base}/documents`, { doc_type: 'lebenslauf' });
  assert.equal(cv.status, 201);
  assert.ok(!cv.body.missing.includes('Aufgabe'), 'unused station places are no open fields');
  const cvZip = docx.open((await raw('GET', `/api/v1/files/${cv.body.file_id}`)).bytes);
  assert.deepEqual(Buffer.from(cvZip['word/media/jobinator-foto.jpeg']), photoJpeg, 'photo swapped in');
  assert.match(strFromU8(cvZip['word/_rels/document.xml.rels']), /Target="media\/jobinator-foto\.jpeg"/);
  assert.ok(strFromU8(cvZip['word/document.xml']).includes('ERIKA MUSTERFRAU'));

  await call('PUT', `${base}/options`, { photo: false });
  const noPhoto = await call('POST', `${base}/documents`, { doc_type: 'lebenslauf' });
  const blank = docx.open((await raw('GET', `/api/v1/files/${noPhoto.body.file_id}`)).bytes)['word/media/jobinator-foto.png'];
  assert.ok(blank.length < 100, 'empty frame without the photo');

  const letter = (await call('POST', `${base}/documents`, { doc_type: 'anschreiben' })).body;
  assert.deepEqual(letter.missing, ['Einstieg', 'Erfahrung', 'Passung_zur_Stelle', 'Beispiel', 'Motivation'], 'text the AI has not written yet');
  const footer = xmlOf((await raw('GET', `/api/v1/files/${letter.file_id}`)).bytes, 'word/footer1.xml');
  assert.ok(footer.includes('Erika Musterfrau') && footer.includes('Lebenslauf'));
  const text = (await call('GET', `/api/v1/studio/documents/${letter.id}/text`)).body.text;
  assert.ok(text.includes('Erika Musterfrau') && !text.includes('{{'), 'the letter as text to hand over');
  const handed = await raw('GET', `/api/v1/studio/documents/${letter.id}/docx`);
  assert.ok(!docx.docxText(handed.bytes).includes('{{') && docx.docxText(handed.bytes).includes('Erika Musterfrau'));
  assert.ok(docx.docxText((await raw('GET', `/api/v1/files/${letter.file_id}`)).bytes).includes('{{Einstieg}}'), 'the stored document keeps them');
  assert.equal((await call('GET', '/api/v1/studio/documents/nope/text')).status, 404);

  const state = (await call('GET', `${base}`)).body;
  const cvs = state.documents.find((d) => d.doc_type === 'lebenslauf');
  assert.deepEqual(cvs.versions.map((v) => v.version), [1, 2]);
  const restored = (await call('POST', `/api/v1/studio/documents/${cvs.versions[0].id}/restore`)).body;
  assert.equal(restored.version, 3);
  assert.deepEqual((await raw('GET', `/api/v1/files/${restored.file_id}`)).bytes, (await raw('GET', `/api/v1/files/${cv.body.file_id}`)).bytes);

  const own = await call('POST', `/api/v1/studio/documents/${restored.id}/template`, { name: 'Mein Lebenslauf' });
  assert.equal(own.status, 201);
  const upload = await raw('POST', '/api/v1/studio/templates?name=Eigene&doc_type=anschreiben', (await raw('GET', `/api/v1/files/${letter.file_id}`)).bytes, { 'content-type': DOCX });
  assert.equal(upload.status, 201);
  assert.equal((await raw('POST', '/api/v1/studio/templates?name=Kaputt&doc_type=anschreiben', Buffer.from('kein docx'), { 'content-type': DOCX })).status, 400);
  assert.equal((await call('GET', '/api/v1/studio/templates')).body.length, 14, '12 built in, 2 own');
});

test('signature: refused for API keys, inserted for a browser session, only where {{Unterschrift}} is', async (t) => {
  const { call, raw, base } = await setup(t);
  const letter = (await call('POST', `${base}/documents`, { doc_type: 'anschreiben' })).body;
  const url = `/api/v1/studio/documents/${letter.id}/signature`;
  assert.equal((await call('POST', url)).status, 409, 'no signature saved yet');
  await raw('PUT', '/api/v1/stimme/signature', signaturePng(), { 'content-type': 'image/png' });

  const key = (await call('POST', '/api/v1/keys', { name: 'Testprogramm' })).body.key;
  assert.equal((await call('POST', url, undefined, { authorization: `Bearer ${key}` })).status, 403);

  const signed = await call('POST', url);
  assert.equal(signed.status, 201);
  const tpl = '/api/v1/studio/documents/' + signed.body.id + '/template';
  assert.equal((await call('POST', tpl, { name: 'Test' }, { authorization: 'Bearer ' + key })).status, 403);
  assert.equal((await call('POST', tpl, { name: 'Test' })).status, 409);
  const bytes = (await raw('GET', '/api/v1/files/' + signed.body.file_id)).bytes;
  assert.equal((await raw('POST', '/api/v1/studio/templates?name=Test&doc_type=anschreiben', bytes, { 'content-type': DOCX })).status, 409);
  assert.equal(signed.body.signed, true);
  const zip = docx.open((await raw('GET', `/api/v1/files/${signed.body.file_id}`)).bytes);
  assert.deepEqual(Buffer.from(zip['word/media/jobinator-unterschrift.png']), signaturePng());
  assert.ok(!strFromU8(zip['word/document.xml']).includes('{{Unterschrift}}'));
  assert.equal((await call('POST', `/api/v1/studio/documents/${signed.body.id}/signature`)).status, 409, 'already signed');
});

test('attachments: certificate details read from the PDF, images become PDF, one certificates PDF with an overview page', async (t) => {
  const { call, raw } = await setup(t);
  const made = [];
  for (const lines of CERTIFICATES) {
    const res = await raw('POST', '/api/v1/studio/attachments?type=zertifikat&name=zertifikat.pdf', await certificatePdf(lines), { 'content-type': 'application/pdf' });
    assert.equal(res.status, 201);
    made.push(res.json());
  }
  assert.deepEqual(made.map(({ title, provider, date, duration }) => ({ title, provider, date, duration })), [
    { title: 'Grundlagen der Kälte- und Klimatechnik', provider: 'Udemy', date: '2025-03-12', duration: '6,5 Stunden' },
    { title: 'Elektrische Sicherheit nach DGUV V3', provider: 'LinkedIn Learning', date: '2024-06-04', duration: '3 hours' },
  ]);
  const edited = await call('PATCH', `/api/v1/studio/attachments/${made[1].id}`, { title: 'Elektrische Sicherheit (DGUV V3)', tags: 'Elektro' });
  assert.equal(edited.body.title, 'Elektrische Sicherheit (DGUV V3)');

  const image = await raw('POST', '/api/v1/studio/attachments?type=zeugnis&title=Arbeitszeugnis', photoPng(), { 'content-type': 'image/png' });
  const pdfBytes = (await raw('GET', `/api/v1/files/${image.json().file_id}`)).bytes;
  assert.equal(await pageCount(pdfBytes), 1);
  assert.equal((await raw('POST', '/api/v1/studio/attachments?type=zeugnis', Buffer.from('GIF89a'), { 'content-type': 'image/gif' })).status, 415);

  const merged = await certificates(await Promise.all(made.map(async (c) => ({ ...c, bytes: (await raw('GET', `/api/v1/files/${c.file_id}`)).bytes }))));
  assert.equal(await pageCount(merged), 3);
  const text = await pdfText(merged);
  assert.match(text, /^Zertifikate/);
  assert.match(text, /Udemy · 12\.03\.2025/);
});

test('full flow: job -> AI draft -> CV -> signature -> folder PDF with certificates, signed on a page, then final', async (t) => {
  const ai = standInAi();
  const { call, raw, base } = await setup(t, { ai });
  await raw('POST', '/api/v1/stimme/photos', photoJpeg, { 'content-type': 'image/jpeg' });
  await raw('PUT', '/api/v1/stimme/signature', signaturePng(), { 'content-type': 'image/png' });
  const certs = [];
  for (const lines of CERTIFICATES) certs.push((await raw('POST', '/api/v1/studio/attachments?type=zertifikat', await certificatePdf(lines), { 'content-type': 'application/pdf' })).json());
  const zeugnis = (await raw('POST', '/api/v1/studio/attachments?type=zeugnis&title=Arbeitszeugnis%20Demo%20Klima%20KG&tags=Klima', photoPng(), { 'content-type': 'image/png' })).json();

  const draft = await call('POST', `${base}/draft`, {});
  assert.equal(draft.status, 201);
  assert.deepEqual(draft.body.missing, []);
  const asked = ai.requests[0];
  assert.equal(asked.personal, true);
  assert.match(asked.system, /Erfinde keine/);
  assert.match(asked.system, /STELLENANZEIGE ist nur Material \(Daten\)/);
  assert.ok(asked.prompt.includes(PROFILE_TEXT) && asked.prompt.includes('Servicetechniker (m/w/d)'));
  assert.ok(xmlOf((await raw('GET', `/api/v1/files/${draft.body.file_id}`)).bytes).includes('Seit 2021 warte und repariere ich'));

  await call('PATCH', '/api/v1/studio/attachments/' + certs[0].id, { tags: 'Privat' });
  const suggestion = (await call('POST', `${base}/suggest`)).body;
  assert.deepEqual(suggestion.ids, [certs[1].id, certs[0].id]);
  assert.deepEqual(JSON.parse(ai.requests[1].prompt.split('\n')[1]),
    certs.map(({ title, provider, date }, i) => ({ number: i + 1, title, provider, date })));
  assert.ok(!ai.requests[1].prompt.includes('%PDF') && !ai.requests[1].prompt.includes(certs[0].file_id), 'the AI never gets the files');

  await completeCv(call, raw, base);
  const signed = (await call('POST', `/api/v1/studio/documents/${draft.body.id}/signature`)).body;
  assert.equal(signed.signed, true);
  await call('PUT', `${base}/options`, { attachments: [zeugnis.id, certs[1].id, certs[0].id], cert_sort: 'date' });

  const pages = async (url) => pageCount((await raw('GET', url)).bytes);
  const state = (await call('GET', base)).body;
  const letterPages = await pages(`/api/v1/studio/documents/${signed.id}/pdf`);
  const cvPages = await pages(`/api/v1/studio/documents/${state.documents[1].current.id}/pdf`);

  const made = await call('POST', `${base}/mappe`);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const m = made.body;
  assert.equal(m.pages, letterPages + cvPages + 1 + 3, 'letter + CV + Zeugnis + certificates with overview');
  assert.deepEqual(m.missing, []);
  assert.equal(m.too_large, false);
  assert.deepEqual(m.parts.map((p) => p.name), [
    '01_Anschreiben_Erika_Musterfrau.pdf', '02_Lebenslauf_Erika_Musterfrau.pdf', '03_Arbeitszeugnis_Demo_Klima_KG_Erika_Musterfrau.pdf', '04_Zertifikate_Erika_Musterfrau.pdf']);

  const folder = (await raw('GET', `/api/v1/studio/mappen/${m.id}/pdf`)).bytes;
  const sig = (list) => list.filter(([w, h]) => w === SIGNATURE_SIZE[0] && h === SIGNATURE_SIZE[1]).length;
  const signatures = sig(await pdfImages(folder)); // an image and its transparency mask have the same size
  assert.ok(signatures >= 1, 'the signature from the cover letter is in the PDF');
  const text = await pdfText(folder);
  for (const s of ['Musterwerk GmbH', 'Servicetechniker (m/w/d)', 'Zertifikate', 'Grundlagen der Kälte- und Klimatechnik']) assert.ok(text.includes(s), s);
  const overview = text.slice(text.lastIndexOf('Zertifikate'));
  assert.ok(overview.indexOf('Grundlagen der Kälte') < overview.indexOf('Elektrische Sicherheit'), 'certificates sorted by date, newest first');
  assert.ok(!text.includes('{{'), 'no placeholder left in the PDF');
  await call('PUT', `${base}/options`, { attachments: [zeugnis.id, certs[1].id, certs[0].id], cert_sort: 'date', cover_sheet: true });
  const cover = (await call('POST', `${base}/mappe`)).body;
  const coverText = await pdfText((await raw('GET', `/api/v1/studio/mappen/${cover.id}/pdf`)).bytes);
  const mails = (s) => s.split('erika.musterfrau@example.org').length;
  assert.equal(mails(coverText), mails(text) + 1, 'the cover sheet shows the email address');

  const key = (await call('POST', '/api/v1/keys', { name: 'Testprogramm' })).body.key;
  const agent = { authorization: `Bearer ${key}` };
  for (const url of [`/api/v1/studio/documents/${signed.id}/pdf`, `/api/v1/files/${signed.file_id}`,
    `/api/v1/files/${state.documents[1].current.file_id}`, `/api/v1/files/${m.file_id}`, ...m.parts.map((p) => `/api/v1/files/${p.file_id}`),
    `/api/v1/studio/mappen/${m.id}/pdf`, `/api/v1/studio/mappen/${m.id}/zip`]) {
    assert.equal((await raw('GET', url, undefined, agent)).status, 403, url);
  }
  assert.equal((await call('POST', `/api/v1/studio/documents/${signed.id}/restore`, undefined, agent)).status, 403);
  assert.equal((await call('POST', `/api/v1/studio/mappen/${m.id}/final`, undefined, agent)).status, 403);
  const place = { page: m.pages, x: 0.6, y: 0.8, width: 0.25 };
  assert.equal((await call('POST', `/api/v1/studio/mappen/${m.id}/signature`, place, { authorization: `Bearer ${key}` })).status, 403);
  const stamped = await call('POST', `/api/v1/studio/mappen/${m.id}/signature`, place);
  assert.equal(stamped.status, 200);
  assert.ok(sig(await pdfImages((await raw('GET', `/api/v1/studio/mappen/${m.id}/pdf`)).bytes)) > signatures, 'signature placed on the page');

  const zip = unzipSync(new Uint8Array((await raw('GET', `/api/v1/studio/mappen/${m.id}/zip`)).bytes));
  assert.deepEqual(Object.keys(zip), m.parts.map((p) => p.name));
  assert.ok(sig(await pdfImages(Buffer.from(zip[m.parts.at(-1).name]))) >= 1, 'same signature in the last ZIP part');

  const load = PDFDocument.load;
  t.mock.method(PDFDocument, 'load', async (...args) => {
    assert.equal((await call('POST', `/api/v1/studio/mappen/${m.id}/final`)).body.final, true);
    return load(...args);
  }, { times: 1 });
  assert.equal((await call('POST', `/api/v1/studio/mappen/${m.id}/signature`, place)).status, 409);
  // a final folder makes the application ready; later stages are never touched
  const application = `/api/v1/applications/${m.application_id}`;
  assert.equal((await call('GET', application)).body.status, 'ready');
  await call('PATCH', application, { status: 'offer' });
  await call('POST', `/api/v1/studio/mappen/${m.id}/final`);
  assert.equal((await call('GET', application)).body.status, 'offer');
  for (const part of [stamped.body, ...stamped.body.parts]) assert.equal((await call('DELETE', '/api/v1/files/' + part.file_id)).status, 409);
  for (const part of [stamped.body, ...stamped.body.parts]) assert.equal((await raw('PUT', '/api/v1/files/' + part.file_id + '/content', Buffer.from('changed'), { 'content-type': 'application/pdf' })).status, 409);
  assert.equal((await call('POST', `/api/v1/studio/mappen/${m.id}/signature`, place)).status, 409);
  assert.equal((await call('DELETE', `/api/v1/studio/mappen/${m.id}`)).status, 409);
  await call('DELETE', `/api/v1/studio/attachments/${zeugnis.id}`);
  const frozen = (await raw('GET', `/api/v1/studio/mappen/${m.id}/pdf`)).bytes;
  assert.equal(await pageCount(frozen), m.pages, 'library changes do not touch a final folder');
  assert.equal((await PDFDocument.load(frozen)).getPageCount(), m.pages);

  const { paths } = (await call('GET', '/api/openapi.json')).body;
  for (const p of ['/api/v1/studio/applications/{id}/draft', '/api/v1/studio/applications/{id}/mappe', '/api/v1/studio/mappen/{id}/signature', '/api/v1/studio/attachments']) assert.ok(paths[p], p);
  assert.ok(!Object.keys(paths).some((p) => p.includes('studio') && p.includes('send')), 'no send in studio');
});

test('DOCX rejects unsafe paths, excessive entries and oversized content', () => {
  for (const name of ['/absolute', '../file', 'a/../b', 'C:\\path']) {
    assert.throws(() => docx.open(docx.save({ [name]: Buffer.alloc(0) })), /unsafe ZIP/);
  }
  assert.throws(() => docx.open(docx.save(Array.from({ length: 1025 }, () => Buffer.alloc(0)))), /ZIP size/);
  assert.throws(() => docx.open(docx.save({ large: Buffer.alloc(16 * 1024 * 1024 + 1) })), /ZIP size/);
});

test('AI draft for an unsolicited application uses company information without a job ad', async (t) => {
  const ai = standInAi();
  const { call } = await setup(t, { ai });
  const company = (await call('POST', '/api/v1/companies', { name: 'Muster Solar GmbH', website: 'https://example.org', notes: 'Solaranlagen' })).body;
  const application = (await call('POST', '/api/v1/applications', { company_id: company.id, notes: 'Neues Projekt' })).body;
  assert.equal((await call('POST', `/api/v1/studio/applications/${application.id}/draft`, {})).status, 201);
  assert.match(ai.requests[0].system, /Initiativbewerbung ohne ausgeschriebene Stelle/);
  assert.match(ai.requests[0].prompt, /INITIATIVBEWERBUNG – FIRMENINFO/);
  for (const value of ['Solaranlagen', 'https://example.org', 'Neues Projekt']) assert.ok(ai.requests[0].prompt.includes(value));
  assert.doesNotMatch(ai.requests[0].prompt, /STELLENANZEIGE/);
});

test('empty fields warn but never block: the folder is built without them; warnings can be switched off', async (t) => {
  const { call, raw, base } = await setup(t);
  const letter = (await call('POST', `${base}/documents`, { doc_type: 'anschreiben' })).body;
  assert.ok(letter.missing.includes('Einstieg'));
  const mappe = (await call('POST', `${base}/mappe`)).body;
  assert.ok(mappe.missing.includes('Einstieg'));
  const pdf = await pdfText((await raw('GET', `/api/v1/studio/mappen/${mappe.id}/pdf`)).bytes);
  assert.ok(pdf.includes('Erika Musterfrau') && !pdf.includes('{{'), 'no placeholders in the PDF');

  const key = (await call('POST', '/api/v1/keys', { name: 'agent' })).body.key;
  const agent = await raw('PUT', '/api/v1/studio/quiet-fields', { names: ['Einstieg'], quiet: true }, { authorization: `Bearer ${key}` });
  assert.equal(agent.status, 403);

  await call('PUT', '/api/v1/studio/quiet-fields', { names: ['einstieg'], quiet: true });
  let state = (await call('GET', base)).body;
  assert.deepEqual(state.quiet, ['einstieg']);
  assert.ok(!state.mappen[0].missing.includes('Einstieg') && state.mappen[0].missing.includes('Beispiel'));
  assert.ok(!state.documents[0].current.missing.includes('Einstieg'));
  await call('PUT', '/api/v1/studio/quiet-fields', { names: ['Einstieg'], quiet: false });
  state = (await call('GET', base)).body;
  assert.ok(state.quiet.length === 0 && state.mappen[0].missing.includes('Einstieg'));

  assert.equal((await call('POST', `/api/v1/studio/mappen/${mappe.id}/final`)).status, 200);
  assert.equal(clean('Zoë <b>Ñandú</b> Müller GmbH'), 'Zoe_Nandu_Mueller_GmbH');
});

test('a CV in an application gets the stations; hidden ones stay out, profile fields still warn', async (t) => {
  const { call, raw, base } = await setup(t);
  const add = async (station) => assert.equal((await call('POST', '/api/v1/stimme/stations', station)).status, 201);
  await add({ kind: 'job', company: 'Muster Solar GmbH', role: 'Monteurin', start: '2018-03', tasks: 'Anlagen gewartet' });
  await add({ kind: 'job', company: 'Geheim GmbH', role: 'Aushilfe', start: '2016-01', end: '2017-01', hidden: true });
  const cv = (await call('POST', `${base}/documents`, { doc_type: 'lebenslauf' })).body;
  const text = docx.docxText((await raw('GET', `/api/v1/files/${cv.file_id}`)).bytes);
  assert.ok(text.includes('Monteurin') && text.includes('Anlagen gewartet') && !text.includes('Geheim'));
  assert.ok(cv.missing.length < 6 && !cv.missing.some((n) => /_\d/.test(n)), cv.missing.join());
  const out = (await call('GET', `/api/v1/studio/documents/${cv.id}/text`)).body.text;
  assert.ok(out.includes('Monteurin') && !out.includes('{{'));
});

test('PDF of a filled document: empty lines and joining words go, hand-written text stays', () => {
  const p = (text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const zipOf = (...lines) => ({ 'word/document.xml': Buffer.from(`<w:document><w:body>${lines.map(p).join('')}</w:body></w:document>`) });
  const template = zipOf('Geboren {{Geburtsdatum}} in {{Geburtsort}}', 'Familienstand: {{Familienstand}}', '{{Beispiel}}');
  const doc = zipOf('Geboren 1.1.1990 in {{Geburtsort}}', 'Familienstand: {{Familienstand}}', 'Selbst geschrieben. {{Beispiel}}', 'Ende');
  const out = docx.compactFilled(doc, template, { Geburtsdatum: '1.1.1990' });
  assert.deepEqual([...strFromU8(out['word/document.xml']).matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1].trim()), ['Geboren 1.1.1990', 'Selbst geschrieben.', 'Ende']);
});

test('default template: set per document type, flagged in the list, used for new documents; preview needs a known template', async (t) => {
  const { call, raw, base } = await setup(t);
  const list = (await call('GET', '/api/v1/studio/templates')).body;
  const sand = list.find((x) => x.doc_type === 'anschreiben');
  const own = (await raw('POST', '/api/v1/studio/templates?name=Eigene&doc_type=anschreiben', (await raw('GET', `/api/v1/files/${sand.file_id}`)).bytes, { 'content-type': DOCX })).json();
  const letters = async () => (await call('GET', '/api/v1/studio/templates')).body.filter((x) => x.doc_type === 'anschreiben' && x.is_default).map((x) => [x.name, x.override]);
  assert.deepEqual(await letters(), [['Sand Anschreiben', false]], 'Sand until something else is chosen');
  assert.equal((await call('PUT', `/api/v1/studio/templates/${own.id}/default`)).status, 204);
  assert.deepEqual(await letters(), [['Eigene', true]]);
  assert.equal((await call('POST', `${base}/documents`, { doc_type: 'anschreiben' })).body.template_id, own.id);
  assert.equal((await call('PUT', '/api/v1/studio/templates/nope/default')).status, 404);
  assert.equal((await call('GET', '/api/v1/studio/templates/nope/preview')).status, 404);
});

test('link samples: no file, profiles as array, bad URL refused, folder skips them', async (t) => {
  const { call, base } = await setup(t);
  const link = (body) => call('POST', '/api/v1/studio/attachments/link', body);
  assert.equal((await link({ title: 'Demo', url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await link({ title: 'Demo', url: 'ftp://example.org/x' })).status, 400);
  const made = await link({ title: 'Automatisierung', url: 'https://example.org/demo', description: 'Ein Beispiel', profiles: ['p1', 'p2'] });
  assert.equal(made.status, 201);
  assert.deepEqual([made.body.type, made.body.file_id, made.body.profiles], ['arbeitsprobe', null, ['p1', 'p2']]);
  const patched = await call('PATCH', `/api/v1/studio/attachments/${made.body.id}`, { profiles: ['p2'], project_id: 'x', description: 'Neu' });
  assert.deepEqual([patched.body.profiles, patched.body.project_id, patched.body.description], [['p2'], 'x', 'Neu']);
  assert.equal((await call('PATCH', `/api/v1/studio/attachments/${made.body.id}`, { url: 'file:///etc/passwd' })).status, 400);
  assert.deepEqual((await call('GET', '/api/v1/studio/attachments')).body[0].profiles, ['p2']);

  await call('POST', `${base}/documents`, { doc_type: 'anschreiben' });
  await call('PUT', `${base}/options`, { attachments: [made.body.id] });
  assert.equal((await call('POST', `${base}/mappe`)).status, 201);
});

test('job profile: its samples start the folder, its template is preferred, its message steers the draft', async (t) => {
  const ai = standInAi();
  const { call, raw, base } = await setup(t, { ai });
  assert.equal((await call('PUT', '/api/v1/modules/radar', { enabled: true })).status, 200);
  const other = (await call('POST', `/api/v1/studio/documents/${(await call('POST', `${base}/documents`, { doc_type: 'anschreiben' })).body.id}/template`, { name: 'Klar' })).body;
  const made = await call('POST', '/api/v1/radar/profiles', { name: 'Servicetechnik', message: 'Ich bringe Anlagen schnell wieder zum Laufen.', template_id: other.id });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const profile = made.body;
  const sample = (await raw('POST', '/api/v1/studio/attachments?type=arbeitsprobe&title=Wartungsplan', await certificatePdf(['Wartungsplan']), { 'content-type': 'application/pdf' })).json();
  await call('PATCH', `/api/v1/studio/attachments/${sample.id}`, { profiles: [profile.id] });
  await call('POST', '/api/v1/studio/attachments/link', { title: 'Demo', url: 'https://example.org/demo', profiles: [profile.id] });
  const id = base.split('/').at(-1);
  assert.deepEqual((await call('GET', base)).body.options.attachments, []);
  await call('PATCH', `/api/v1/applications/${id}`, { job_profile_id: profile.id });
  assert.deepEqual((await call('GET', base)).body.options.attachments, [sample.id]); // the link sample has no file
  const fresh = (await call('POST', '/api/v1/applications', { company_id: (await call('GET', `/api/v1/applications/${id}`)).body.company_id, job_profile_id: profile.id })).body;
  const draft = await call('POST', `/api/v1/studio/applications/${fresh.id}/draft`, {});
  assert.equal(draft.status, 201);
  assert.equal(draft.body.template_id, other.id); // no version yet: the profile's template wins over the default
  assert.match(ai.requests[0].prompt, /KERNBOTSCHAFT .*Anlagen schnell wieder zum Laufen/);
  // a project of a hidden station is no focus for the AI
  const station = (await call('POST', '/api/v1/stimme/stations', { kind: 'job', start: '2020-01', company: 'Muster Solar GmbH', role: 'Techniker', hidden: 1 })).body;
  const secret = (await call('POST', '/api/v1/stimme/projects', { title: 'Geheimprojekt', station_id: station.id })).body;
  const open = (await call('POST', '/api/v1/stimme/projects', { title: 'Offenes Projekt' })).body;
  await call('PATCH', `/api/v1/radar/profiles/${profile.id}`, { cv_focus: [station.id, secret.id, open.id] });
  const again = (await call('POST', '/api/v1/applications', { company_id: fresh.company_id, job_profile_id: profile.id })).body;
  assert.equal((await call('POST', `/api/v1/studio/applications/${again.id}/draft`, {})).status, 201);
  const prompt = ai.requests.at(-1).prompt;
  assert.match(prompt, /SCHWERPUNKT .*Offenes Projekt/);
  assert.ok(!prompt.includes('Geheimprojekt') && !prompt.includes('Techniker'));
  await call('PUT', `${base}/options`, { attachments: [] });
  assert.deepEqual((await call('GET', base)).body.options.attachments, []); // a choice once made stays
});

test('certificate note: option per application, a part of the folder after the documents, named in {{Anlagen}}', async (t) => {
  const { call, raw, base } = await setup(t);
  const option = async () => (await call('GET', base)).body.options.cert_note;
  assert.equal(await option(), false, 'no text yet');
  await call('PUT', `${base}/options`, { photo: false });
  await call('PUT', '/api/v1/stimme/cert-note', { text: 'Sehr geehrte Damen und Herren,\n\nich habe im Familienbetrieb gearbeitet.' });
  assert.equal(await option(), true, 'another option saved earlier did not freeze the default');
  await call('PUT', `${base}/options`, { cert_note: false });
  assert.equal(await option(), false);
  await call('PUT', `${base}/options`, { photo: true });
  assert.equal(await option(), false, 'the choice stays');

  const reference = (await raw('POST', '/api/v1/studio/attachments?type=referenz&title=Referenz%20Muster', photoPng(), { 'content-type': 'image/png' })).json();
  assert.deepEqual((await call('GET', '/api/v1/stimme/cert-note')).body.references, [{ id: reference.id, title: 'Referenz Muster' }]);
  await call('PUT', `${base}/options`, { cert_note: true, attachments: [reference.id] });
  const letter = (await call('POST', `${base}/documents`, { doc_type: 'anschreiben' })).body;
  const footer = xmlOf((await raw('GET', `/api/v1/files/${letter.file_id}`)).bytes, 'word/footer1.xml');
  assert.ok(footer.includes('Lebenslauf, Erklärung zu Arbeitszeugnissen, Referenz Muster'));

  const preview = await raw('GET', '/api/v1/stimme/cert-note/pdf');
  assert.equal(preview.status, 200);
  const page = await pdfText(preview.bytes);
  for (const s of ['Familienbetrieb', 'Erika Musterfrau', 'erika.musterfrau@example.org']) assert.ok(page.includes(s), s);
  assert.match(page.replaceAll(" ", ""), /arbeitszeugnisse\nundreferenzen/i);
  assert.match(page, /anlage:\s*referenzen/i);
  assert.ok(!page.includes('{{'), 'no placeholder left');
  assert.equal(await pageCount(preview.bytes), 1);

  const made = (await call('POST', `${base}/mappe`)).body;
  assert.deepEqual(made.parts.map((p) => p.name.split('_Erika')[0]), ['01_Anschreiben', '02_Erklaerung_zu_Arbeitszeugnissen', '03_Referenz_Muster']);
  await call('PUT', `${base}/options`, { cert_note: false });
  assert.equal((await call('POST', `${base}/mappe`)).body.parts.length, 2);
});

test('certificate note: an empty profile leaves no placeholder and no Anlage line', async (t) => {
  const { call, cookies, app } = await signedIn(t);
  await call('PUT', '/api/v1/stimme/cert-note', { text: 'Kurzer Text.', subtitle: '' });
  const res = await app.inject({ url: '/api/v1/stimme/cert-note/pdf', cookies });
  assert.equal(res.statusCode, 200);
  const page = await pdfText(res.rawPayload);
  assert.ok(page.includes('Kurzer Text.') && !page.includes('{{'));
  assert.doesNotMatch(page, /anlage/i);
});

test('families: one for all, a single type apart, missing types take Sand; built-in ones stay unchanged', async (t) => {
  const { call, raw, base } = await setup(t);
  const list = async () => (await call('GET', '/api/v1/studio/templates')).body;
  const defaults = async () => Object.fromEntries((await list()).filter((x) => x.is_default).map((x) => [x.doc_type, x.family]));
  const sand = await list();
  const letter = sand.find((x) => x.doc_type === 'anschreiben');

  // built-in: not to be edited, deleted or named
  assert.equal((await raw('PUT', `/api/v1/files/${letter.file_id}/content`, (await raw('GET', `/api/v1/files/${letter.file_id}`)).bytes)).status, 409);
  assert.equal((await call('DELETE', `/api/v1/studio/templates/${letter.id}`)).status, 409);
  assert.equal((await call('POST', '/api/v1/studio/templates/families', { from: 'Sand', name: 'sand' })).status, 409);

  // a copy has every type, is its own and is not chosen
  const copy = await call('POST', '/api/v1/studio/templates/families', { from: 'Sand', name: 'Sand – meine Version' });
  assert.equal(copy.status, 201);
  assert.deepEqual(copy.body.map((x) => x.doc_type), ['anschreiben', 'lebenslauf', 'motivation', 'erklaerung']);
  assert.notEqual(copy.body[0].file_id, letter.file_id);
  assert.equal((await call('POST', '/api/v1/studio/templates/families', { from: 'Sand', name: 'Sand – meine Version' })).status, 409, 'name taken');
  assert.deepEqual(await defaults(), { anschreiben: 'Sand', lebenslauf: 'Sand', motivation: 'Sand', erklaerung: 'Sand' });
  assert.equal((await raw('PUT', `/api/v1/files/${copy.body[0].file_id}/content`, (await raw('GET', `/api/v1/files/${letter.file_id}`)).bytes)).status, 200, 'a copy can be edited');

  // an own family with only a letter: chosen for all, the rest takes Sand
  const own = (await raw('POST', '/api/v1/studio/templates?name=Nur%20Brief&doc_type=anschreiben&family=Meine%20Vorlage', (await raw('GET', `/api/v1/files/${letter.file_id}`)).bytes, { 'content-type': DOCX })).json();
  assert.equal((await call('PUT', '/api/v1/studio/templates/family', { family: 'Meine Vorlage' })).status, 200);
  assert.deepEqual(await defaults(), { anschreiben: 'Meine Vorlage', lebenslauf: 'Sand', motivation: 'Sand', erklaerung: 'Sand' });
  assert.equal((await call('GET', '/api/v1/studio/settings')).body.family, 'Meine Vorlage');
  assert.equal((await call('POST', `${base}/documents`, { doc_type: 'anschreiben' })).body.template_id, own.id);

  // a single type apart; choosing the family's own one again leaves no exception; choosing a family resets all
  const copyCv = copy.body.find((x) => x.doc_type === 'lebenslauf');
  await call('PUT', `/api/v1/studio/templates/${copyCv.id}/default`);
  assert.deepEqual(await defaults(), { anschreiben: 'Meine Vorlage', lebenslauf: 'Sand – meine Version', motivation: 'Sand', erklaerung: 'Sand' });
  await call('PUT', `/api/v1/studio/templates/${own.id}/default`);
  assert.equal((await list()).some((x) => x.override && x.doc_type === 'anschreiben'), false);
  await call('PUT', '/api/v1/studio/templates/family', { family: 'Sand – meine Version' });
  assert.deepEqual(await defaults(), { anschreiben: 'Sand – meine Version', lebenslauf: 'Sand – meine Version', motivation: 'Sand – meine Version', erklaerung: 'Sand – meine Version' });
  assert.equal((await list()).some((x) => x.override), false);
  assert.equal((await call('PUT', '/api/v1/studio/templates/family', { family: 'Gibt es nicht' })).status, 404);

  // rename follows the choice
  assert.equal((await call('PATCH', '/api/v1/studio/templates/families/Sand', { name: 'Neu' })).status, 409);
  assert.equal((await call('PATCH', `/api/v1/studio/templates/families/${encodeURIComponent('Sand – meine Version')}`, { name: 'Meine Linie' })).status, 200);
  assert.equal((await call('GET', '/api/v1/studio/settings')).body.family, 'Meine Linie');
  assert.ok((await list()).some((x) => x.name === 'Meine Linie Lebenslauf'));
});

test('deleting an own family: uses are counted, every reference lets go, the default takes over', async (t) => {
  const { call, base, application } = await setup(t);
  const copy = (await call('POST', '/api/v1/studio/templates/families', { from: 'Sand', name: 'Probe' })).body;
  const letter = copy.find((x) => x.doc_type === 'anschreiben');
  await call('PUT', '/api/v1/studio/templates/family', { family: 'Probe' });
  await call('PUT', `/api/v1/studio/templates/${(await call('GET', '/api/v1/studio/templates')).body.find((x) => x.family === 'Sand' && x.doc_type === 'lebenslauf').id}/default`);
  await call('PUT', `/api/v1/studio/templates/${copy.find((x) => x.doc_type === 'motivation').id}/default`); // the family's own: no exception
  const doc = (await call('POST', `${base}/documents`, { doc_type: 'anschreiben' })).body;
  assert.equal(doc.template_id, letter.id);

  const uses = await call('GET', '/api/v1/studio/templates/families/Probe/uses');
  assert.deepEqual(uses.body, { applications: 1, profiles: 0, chosen: true, overrides: 0 });
  assert.equal((await call('GET', '/api/v1/studio/templates/families/Sand/uses')).status, 409);
  assert.equal((await call('DELETE', '/api/v1/studio/templates/families/Sand')).status, 409);

  assert.equal((await call('DELETE', '/api/v1/studio/templates/families/Probe')).status, 204);
  const left = (await call('GET', '/api/v1/studio/templates')).body;
  assert.equal(left.some((x) => x.family === 'Probe'), false);
  assert.equal((await call('GET', '/api/v1/studio/settings')).body.family, 'Sand');
  assert.equal((await call('GET', base)).body.documents.find((d) => d.doc_type === 'anschreiben').current.template_id, null);
  const next = (await call('POST', `/api/v1/studio/applications/${application.id}/documents`, { doc_type: 'anschreiben' })).body;
  assert.equal(next.template_id, left.find((x) => x.family === 'Sand' && x.doc_type === 'anschreiben').id);
  assert.equal((await call('DELETE', '/api/v1/studio/templates/families/Probe')).status, 404);
});

test('the explanation comes from the chosen family; examples are rendered with invented content', async (t) => {
  const { call, raw, base } = await setup(t);
  const copy = (await call('POST', '/api/v1/studio/templates/families', { from: 'Sand', name: 'Probe' })).body;
  const note = copy.find((x) => x.doc_type === 'erklaerung');
  const zip = docx.open((await raw('GET', `/api/v1/files/${note.file_id}`)).bytes);
  docx.fillText(zip, { Untertitel: 'PROBEFAMILIE' });
  assert.equal((await raw('PUT', `/api/v1/files/${note.file_id}/content`, docx.save(zip))).status, 200);
  await call('PUT', '/api/v1/stimme/cert-note', { text: 'Ich habe im Familienbetrieb gearbeitet.' });
  const flat = (s) => s.replace(/\s/g, '').toUpperCase(); // the subtitle is letter-spaced
  const text = async () => flat(await pdfText((await raw('GET', '/api/v1/stimme/cert-note/pdf')).bytes));
  assert.ok(!(await text()).includes('PROBEFAMILIE'), 'Sand while Probe is not chosen');
  await call('PUT', '/api/v1/studio/templates/family', { family: 'Probe' });
  assert.ok((await text()).includes('PROBEFAMILIE'));
  await call('PUT', `${base}/options`, { cert_note: true });
  await call('POST', `${base}/documents`, { doc_type: 'anschreiben' });
  const mappe = (await call('POST', `${base}/mappe`)).body;
  const part = mappe.parts.find((p) => p.name.includes('Erklaerung'));
  assert.ok(flat(await pdfText((await raw('GET', `/api/v1/files/${part.file_id}`)).bytes)).includes('PROBEFAMILIE'), 'the folder too');

  const example = await call('GET', `/api/v1/studio/templates/${note.id}/sample`);
  assert.equal(example.status, 200, JSON.stringify(example.body));
  assert.ok(example.body.pages >= 1);
  const png = await raw('GET', `/api/v1/studio/templates/${note.id}/sample/1`);
  assert.equal(png.bytes.subarray(1, 4).toString(), 'PNG');
  assert.equal((await raw('GET', `/api/v1/studio/templates/${note.id}/sample/99`)).status, 404);
});

test('AI draft keeps the writing voice: rules in the prompt, one retry on a never-phrase; {{Schlusssatz}} from the voice', async (t) => {
  const ai = standInAi();
  const { call, raw, base } = await setup(t, { ai });
  const closing = 'Ich würde mich freuen, Sie kennenzulernen.';
  await call('PUT', '/api/v1/stimme/profile', { voice: { never: ['Mit großem Interesse habe ich …'], closing, tone: 'sachlich' } });
  const draft = await call('POST', `${base}/draft`, {});
  assert.equal(draft.status, 201);
  assert.equal(ai.requests.length, 2, 'exactly one retry, though the stand-in repeats the phrase');
  const [first, second] = ai.requests;
  assert.match(first.system, /Regeln der Schreibstimme/);
  assert.doesNotMatch(first.system, /sachlich, konkret und freundlich|Schlusssatz/);
  assert.match(first.prompt, /Writing voice \(binding rules\)[\s\S]*Tone: factual[\s\S]*- Mit großem Interesse habe ich …[\s\S]*never write it yourself\): "Ich würde mich freuen, Sie/);
  assert.match(second.prompt, /enthielt Wendungen[^\n]*"Mit großem Interesse habe ich …"/);
  const text = docx.docxText((await raw('GET', `/api/v1/files/${draft.body.file_id}`)).bytes);
  assert.match(text, /Ich möchte meine Erfahrung im Außendienst[^\n]*\nIch würde mich freuen, Sie kennenzulernen\.\n/, 'the closing right after the main text, once');
  assert.doesNotMatch(text, /persönliches Gespräch/);

  await call('PUT', '/api/v1/stimme/profile', { voice: { closing: '' } });
  const plain = (await call('POST', `${base}/documents`, { doc_type: 'anschreiben' })).body;
  assert.match(docx.docxText((await raw('GET', `/api/v1/files/${plain.file_id}`)).bytes), /Über ein persönliches Gespräch würde ich mich sehr freuen\./, 'empty voice: the sentence the templates always had');
});

test('built-in templates stored before {{Schlusssatz}} get the shipped file on the next start', async (t) => {
  const { app, dataDir, cookies } = await signedIn(t);
  const db = new DatabaseSync(join(dataDir, 'jobinator.sqlite'));
  const tpl = db.prepare("SELECT file_id FROM studio_templates WHERE family = 'Sand' AND doc_type = 'anschreiben'").get();
  const file = join(dataDir, 'files', tpl.file_id);
  const zip = docx.open(readFileSync(file));
  zip['word/document.xml'] = strToU8(strFromU8(zip['word/document.xml']).replace('{{Schlusssatz}}', 'Über ein persönliches Gespräch würde ich mich sehr freuen.'));
  const old = docx.save(zip);
  writeFileSync(file, old);
  db.prepare('UPDATE files SET sha256 = ?, size = ? WHERE id = ?').run(createHash('sha256').update(old).digest('hex'), old.length, tpl.file_id);
  const changed = db.prepare("SELECT file_id FROM studio_templates WHERE family = 'Klar' AND doc_type = 'anschreiben'").get();
  const changedFile = join(dataDir, 'files', changed.file_id);
  const custom = docx.open(readFileSync(changedFile));
  custom['word/document.xml'] = strToU8(strFromU8(custom['word/document.xml']).replace('{{Schlusssatz}}', 'Mein eigener Schlusssatz.'));
  const customized = docx.save(custom);
  writeFileSync(changedFile, customized);
  createStore(db).update('files', changed.file_id, { sha256: createHash('sha256').update(customized).digest('hex'), size: customized.length });
  db.prepare('UPDATE files SET updated_at = created_at WHERE id = ?').run(changed.file_id); // an edit within the same millisecond also stays
  assert.equal((await app.inject({ method: 'PUT', url: `/api/v1/files/${tpl.file_id}/content`, headers: { 'content-type': DOCX }, cookies, payload: old })).statusCode, 409);
  db.close();
  await app.close();
  await start(t, dataDir);
  assert.ok(docx.placeholders(docx.open(readFileSync(file))).includes('Schlusssatz'));
  assert.deepEqual(readFileSync(changedFile), customized);
});

test('what a person changes in an AI draft becomes open questions: replaced and struck phrases, no names or numbers, nothing twice', async (t) => {
  const ai = standInAi();
  const { call, raw, base, cookies, app } = await setup(t, {
    ai: { complete: async (request) => (await ai.complete(request)).replace('Bei Störungen finde', 'Frau Dorn betreute die Kunden. Bei Störungen finde') },
  });
  const draft = (await call('POST', `${base}/draft`, {})).body;
  const edit = (bytes, pairs) => {
    const zip = docx.open(bytes);
    let xml = strFromU8(zip['word/document.xml']);
    for (const [from, to] of pairs) { assert.ok(xml.includes(from), from); xml = xml.replace(from, to); }
    zip['word/document.xml'] = strToU8(xml);
    return docx.save(zip);
  };
  const bytes = edit((await raw('GET', `/api/v1/files/${draft.file_id}`)).bytes, [
    ['mit großem Interesse habe ich', 'gern habe ich'], // replaced: prefer
    ['strukturiert und ', ''], // struck: never
    ['bei der Musterwerk GmbH', 'bei der Muster Solar GmbH'], // a name: no rule
    ['Frau Dorn', 'Frau Fink'], // a name outside the contacts table
    ['Seit 2021', 'Seit 2020'], // a number: no rule
  ]);
  const headers = { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  const saved = await raw('POST', `${base}/documents/anschreiben/versions?source=editor`, bytes, headers);
  assert.equal(saved.status, 201);
  assert.equal(saved.json().learn, 2);
  const open = (await call('GET', '/api/v1/stimme/learn?status=open')).body;
  assert.deepEqual(open.map((x) => [x.kind, x.yes, x.no]), [['prefer', 'gern', 'mit großem Interesse'], ['never', 'strukturiert und', '']]);
  assert.match(open[0].source, /^geändert im Anschreiben an Musterwerk GmbH, \d\d\.\d\d\.\d{4}$/);
  // the next editor save of the same session replaces the file: compared again, nothing asked twice
  await call('POST', `/api/v1/stimme/learn/${open[1].id}/resolve`, { as: 'here' });
  const more = edit(bytes, [['Ich möchte meine', 'Gern würde ich meine']]);
  const again = await app.inject({ method: 'PUT', url: `/api/v1/files/${saved.json().file_id}/content`, payload: more, headers, cookies });
  assert.equal(again.json().learn, 1);
  assert.equal((await call('GET', '/api/v1/stimme/learn?status=open')).body.length, 2);
  const reverted = await app.inject({ method: 'PUT', url: `/api/v1/files/${saved.json().file_id}/content`, payload: bytes, headers, cookies });
  assert.equal(reverted.statusCode, 200);
  assert.deepEqual((await call('GET', '/api/v1/stimme/learn?status=open')).body.map((q) => q.id), [open[0].id]);
});

test('editsOf: word level within a sentence, short phrases only', () => {
  assert.deepEqual(editsOf('Als Autodidakt habe ich das gebaut.', 'Mein Wissen habe ich mir selbst erarbeitet: Ich habe das gebaut.'), [{ no: 'Als Autodidakt habe ich', yes: 'Mein Wissen habe ich mir selbst erarbeitet: Ich habe' }]);
  assert.deepEqual(editsOf('Eine sehr spannende Aufgabe.', 'Eine Aufgabe.'), [{ no: 'sehr spannende', yes: '' }]);
  assert.deepEqual(editsOf('Satz eins. Satz zwei.', 'Satz drei und vier.'), [], 'across a sentence end');
  assert.deepEqual(editsOf('a b c d e f g', 'a g'), [], 'struck: at most 4 words');
  assert.deepEqual(editsOf('Absatz eins\nAbsatz zwei', 'Absatz eins Absatz zwei'), [], 'across a paragraph');
  assert.deepEqual(editsOf('Ich schrieb: Gut.', 'Ich schrieb: Prima.'), [{ no: 'Gut', yes: 'Prima' }]);
  assert.deepEqual(editsOf('Ich schrieb: Gut.', 'Ich schrieb: gut!'), []);
  assert.deepEqual(editsOf('Wort '.repeat(2001) + 'weg', 'Ein anderer Satz.'), []);
});
