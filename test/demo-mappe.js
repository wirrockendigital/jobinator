// Builds the demo folder (fictional data only) into docs/demo/: node test/demo-mappe.js [--serve]
// --serve keeps the app running on 127.0.0.1:8799 and prints a session cookie (for screenshots).
import { writeFileSync, mkdirSync } from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { signedIn } from './helpers.js';
import { setupProfile, completeCv, photoJpeg, JOB_AD, CERTIFICATES, signaturePng, certificatePdf, standInAi } from './studio-fixtures.js';

const OUT = new URL('../docs/demo/', import.meta.url).pathname;
const cleanups = [];
const t = { after: (fn) => cleanups.push(fn) };
async function zeugnisPdf() {
  const doc = await PDFDocument.create();
  const [font, bold] = [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold)];
  const page = doc.addPage([595.28, 841.89]);
  const lines = [['Demo Klima KG · Klimaweg 2 · 12345 Musterstadt', 9], ['', 11], ['Arbeitszeugnis', 18, bold], ['', 11],
    ['Frau Erika Musterfrau, geboren am 01.01.1995, war vom 01.08.2017 bis 31.07.2021 als Monteurin', 11],
    ['in unserem Unternehmen tätig. Zu ihren Aufgaben gehörten Montage und Inbetriebnahme von', 11],
    ['Klimaanlagen sowie Dichtheitsprüfungen. Sie erledigte alle Aufgaben stets zu unserer vollsten', 11],
    ['Zufriedenheit. (Fiktives Beispiel, keine echte Person.)', 11], ['', 11], ['Musterstadt, 31.07.2021', 11]];
  lines.forEach(([text, size, f = font], i) => page.drawText(text, { x: 64, y: 760 - i * 22, size, font: f }));
  return Buffer.from(await doc.save());
}

const ctx = await signedIn(t, { ai: standInAi() });
const { app, cookies, call } = ctx;
const raw = async (method, url, payload, headers = {}) => (await app.inject({ method, url, payload, headers, cookies })).rawPayload;
const post = async (url, bytes, type) => JSON.parse((await raw('POST', url, bytes, { 'content-type': type })).toString());

await setupProfile(call);
await post('/api/v1/stimme/photos', photoJpeg, 'image/jpeg');
await raw('PUT', '/api/v1/stimme/signature', signaturePng(), { 'content-type': 'image/png' });
const certs = [];
for (const lines of CERTIFICATES) certs.push(await post('/api/v1/studio/attachments?type=zertifikat&name=zertifikat.pdf', await certificatePdf(lines), 'application/pdf'));
const zeugnis = await post('/api/v1/studio/attachments?type=zeugnis&title=Arbeitszeugnis%20Demo%20Klima%20KG&date=2021-07-31&tags=Klima', await zeugnisPdf(), 'application/pdf');

const company = (await call('POST', '/api/v1/companies', { name: 'Musterwerk GmbH', address: 'Werkstraße 5, 12345 Musterstadt' })).body;
const job = (await call('POST', '/api/v1/jobs', { company_id: company.id, title: 'Servicetechniker (m/w/d)', notes: JOB_AD })).body;
const application = (await call('POST', '/api/v1/applications', { company_id: company.id, job_id: job.id, status: 'in_progress' })).body;
const base = `/api/v1/studio/applications/${application.id}`;

await call('PUT', `${base}/options`, { attachments: [zeugnis.id, certs[0].id, certs[1].id], cover_sheet: true });
const letter = (await call('POST', `${base}/draft`, {})).body;
const cv = await completeCv(call, raw, base);
await call('POST', `/api/v1/studio/documents/${letter.id}/signature`);
const pages = async (docId) => (await PDFDocument.load(await raw('GET', `/api/v1/studio/documents/${docId}/pdf`))).getPageCount();
const m = (await call('POST', `${base}/mappe`)).body;
if (!m.id) throw new Error(JSON.stringify(m));
const cvLast = 1 + (await pages(letter.id)) + 1 + (await pages(cv.id)) - 1; // cover sheet + letter + CV
await call('POST', `/api/v1/studio/mappen/${m.id}/signature`, { page: cvLast, x: 0.6, y: 0.86, width: 0.22 });

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}demo-mappe.pdf`, await raw('GET', `/api/v1/studio/mappen/${m.id}/pdf`));
console.log(`docs/demo/demo-mappe.pdf: ${m.pages} pages, parts: ${m.parts.map((p) => p.name).join(', ')}, missing: ${m.missing.join(', ') || 'none'}`);

if (process.argv.includes('--serve')) {
  await app.listen({ port: 8799, host: '127.0.0.1' });
  console.log(`serving http://127.0.0.1:8799/#/mappe/${application.id} cookie jobinator_session=${cookies.jobinator_session}`);
  process.on('SIGTERM', async () => { for (const fn of cleanups.reverse()) await fn(); process.exit(0); });
} else {
  for (const fn of cleanups.reverse()) await fn();
}
