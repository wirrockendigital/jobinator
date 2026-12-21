// Fictional demo data for every module. Refuses to touch a database that already has data of its own.
// Nothing here may reach out: connections have no password or key, sources, scout and webhook are off.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { openDb, createStore, defaultDataDir } from './db.js';
import { createFiles } from './files.js';
import { createSecrets } from './secrets.js';
import { createRecord, updateRecord, today } from './records.js';
import { modules } from './modules/index.js';
import * as docx from './modules/studio/docx.js';
import { placeholders } from './modules/stimme/index.js';

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString('sv');
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
const json = JSON.stringify;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PATH = ['new', 'interesting', 'in_progress', 'ready', 'sent', 'reply', 'interview', 'offer'];

// company, website host, job, contact, status, follow-up (days), applied (days), source
const APPLICATIONS = [
  ['Muster Solar GmbH', 'solar.example.org', 'Prozessautomatisierung (m/w/d)', 'Kim Probe', 'interview', 3, -18, 'Firmenwebseite'],
  ['Beispiel Logistik AG', 'logistik.example.net', 'KI-Koordination', 'Max Mustermann', 'sent', -1, -16, 'Alarm-Mail'],
  ['Demo Digital KG', 'digital.example.com', 'Webentwicklung', 'Toni Test', 'reply', 0, -9, 'Radar'],
  ['Testwerk GmbH', 'testwerk.example.org', 'IT-Administration', 'Alex Muster', 'in_progress', 1, null, 'Initiativ'],
  ['Musterwerk GmbH', 'musterwerk.example.com', 'Anwendungsbetreuung', 'Sascha Vorlage', 'ready', 0, null, 'Radar'],
  ['Probe Energie eG', 'energie.example.net', 'Digitalisierung im Kundendienst', 'Robin Exempel', 'sent', 6, -4, 'Internet'],
  ['Exempel Medien GmbH', 'medien.example.org', 'Redaktionssysteme', 'Jona Beispiel', 'offer', 2, -35, 'Empfehlung'],
  ['Vorlage Versand SE', 'versand.example.com', 'Shop-Betreuung', 'Mika Muster', 'interesting', null, null, 'Zeitung'],
  ['Schablone Software GmbH', 'software.example.net', 'Support', 'Nico Probe', 'new', null, null, 'Alarm-Mail'],
  ['Fantasie IT UG', 'it.example.org', 'Helpdesk', 'Charlie Test', 'rejected', null, -42, 'Internet'],
  ['Attrappe Bau KG', 'bau.example.com', 'Bauleitung IT', 'Kai Vorlage', 'discarded', null, null, 'Initiativ'],
];

async function pdf(title, lines = []) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595.28, 841.89]);
  page.drawText(title, { x: 64, y: 760, size: 18, font });
  [...lines, '(Fiktives Beispiel.)'].forEach((line, i) => page.drawText(line, { x: 64, y: 720 - i * 20, size: 11, font }));
  return Buffer.from(await doc.save());
}

/** Core records, profile and import mark. Returns what the other modules hang on to. */
function fill(store) {
  const applications = APPLICATIONS.map(([company, host, title, person, status, followUp, applied, source]) => {
    const c = createRecord(store, 'companies', { name: company, address: 'Musterstraße 1, 12345 Musterstadt', website: `https://${host}` });
    createRecord(store, 'contacts', { company_id: c.id, name: person, email: `personal@${host}`, role: 'Personal' });
    const j = createRecord(store, 'jobs', { company_id: c.id, title, location: 'Musterstadt',
      notes: `Gesucht: ${title}. Aufgaben: Abläufe verbessern, Werkzeuge betreuen, Team unterstützen.` });
    const end = PATH.indexOf(status);
    const steps = end >= 0 ? PATH.slice(0, end + 1) : status === 'rejected' ? [...PATH.slice(0, 5), status] : ['new', status];
    const a = createRecord(store, 'applications', { company_id: c.id, job_id: j.id, status: steps[0], source,
      follow_up_at: followUp === null ? null : day(followUp) });
    for (const next of steps.slice(1)) {
      updateRecord(store, 'applications', a.id, { status: next, ...(next === 'sent' && { applied_at: day(applied) }) });
    }
    return { ...a, company: c, job: j, person };
  });
  const [solar, logistik, digital, testwerk, musterwerk, , medien] = applications;
  const bau = applications.at(-1);

  createRecord(store, 'events', { application_id: solar.id, at: ago(5), text: 'Telefonat: Einladung zum Gespräch, Unterlagen sind angekommen.' });
  createRecord(store, 'events', { application_id: logistik.id, at: ago(16), text: 'Über das Formular abgeschickt, Eingangsbestätigung abgelegt.' });
  const task = (application, title, extra) => createRecord(store, 'tasks', { application_id: application.id, title, ...extra });
  const meeting = task(solar, 'Vorstellungsgespräch Muster Solar', { kind: 'appointment', due_at: `${day(3)}T10:00` });
  const call = task(medien, 'Telefonat zum Angebot', { kind: 'appointment', due_at: `${day(6)}T15:30` });
  task(solar, 'Erstes Kennenlernen am Telefon', { kind: 'appointment', due_at: `${day(-6)}T09:00` }); // past, no outcome yet: "Wie lief es?"
  task(musterwerk, 'Unterlagen prüfen und absenden', { due_at: day(0) });
  task(testwerk, 'Ansprechperson recherchieren', { due_at: day(2) });
  task(digital, 'Rückfrage beantworten', { due_at: day(1) });
  task(logistik, 'Nachgefasst', { due_at: day(-2), done: true });
  task(digital, 'Zeugnis nachreichen', { kind: 'deadline', due_at: day(4), location: 'per Mail an die Personalabteilung', notes: 'Die Firma möchte noch das letzte Arbeitszeugnis.' });
  createRecord(store, 'documents', { application_id: solar.id, name: 'Stellenanzeige', kind: 'Anzeige' });

  // verwaltung: one application that came from a spreadsheet import
  store.insert('verwaltung_imports', { key: 'demo-import', application_id: bau.id });

  // stimme
  store.insert('stimme_profile', {
    name: 'Erika Beispiel', headline: 'Prozesse vereinfachen, Werkzeuge bauen', street: 'Beispielweg 3',
    postal_code: '12345', city: 'Musterstadt', phone: '01234 567890', email: 'erika@example.org', birth_date: '1990-01-01', birth_place: 'Musterstadt',
    cv_facts: '2019–2025 Sachbearbeitung und Prozessverbesserung bei der Demo Klima KG.',
    usp: 'Verbindet Fachabteilung und IT.',
    usp_doc: json({ perspectives: ['Kundendienst von innen', 'Abläufe selbst umbauen'], principles: ['Erst zuhören, dann bauen.'], questions: ['Fragen die Leute danach weniger nach?'],
      today: '', summary: '', short: 'Vom Kunden her gedacht.' }),
    voice: json({ tone_line: 'Klar, freundlich, ohne Floskeln.', tone: 'ausgewogen', length: 'mittel', rules: { evidence: true, no_retell: true, true_only: true, conditional: true },
      prefer: [{ yes: 'verantwortet', no: 'zuständig gewesen', note: '' }], never: ['dynamisch', 'Synergien'], opening: '', closing: 'Über ein persönliches Gespräch würde ich mich sehr freuen.',
      salutation_named: 'Guten Tag Frau Muster,', structure: ['Warum genau diese Stelle', 'Ein konkreter Beleg aus deiner Arbeit', 'Was du dort tun würdest'] }),
    salutation: 'Guten Tag,', signoff: 'Freundliche Grüße',
    roles: json([{ name: 'Prozessautomatisierung', focus: 'Abläufe aufnehmen und automatisieren' },
      { name: 'IT-Koordination', focus: 'Schnittstelle zwischen Team und IT' }]),
  });
  store.insert('stimme_evidence', { statement: 'Rechnungslauf von zwei Tagen auf zwei Stunden verkürzt.', source: 'Arbeitszeugnis Demo Klima KG' });
  store.insert('stimme_evidence', { statement: 'Ticketsystem für 40 Personen eingeführt.', source: 'Projektbericht' });
  const station = store.insert('stimme_stations', { kind: 'job', start: '2019-03', end: '2025-02', company: 'Demo Klima KG', role: 'Sachbearbeitung und Prozessverbesserung',
    place: 'Musterstadt', description: 'Abläufe im Innendienst verbessert.', tasks: 'Rechnungslauf, Ticketsystem', skills: 'Excel, Automatisierung', cert_status: 'present' });
  store.insert('stimme_projects', { station_id: station.id, title: 'Ticketsystem einführen', start: '2023-01', end: '2023-06', team_size: 3, result: 'Eingeführt für 40 Personen.' });
  store.insert('stimme_texts', { title: 'Mail an eine Kundin', source: 'pasted', text: 'Guten Tag Frau Muster,\nanbei die Unterlagen. Freundliche Grüße', words: 10 });
  store.insert('stimme_versions', { kind: 'voice', number: 1, changes: json(['Ton und Grundregeln festgelegt']), snapshot: json({}) });
  store.insert('stimme_learn', { kind: 'never', yes: 'spannend', no: '', source: 'in 2 Anschreiben gestrichen', status: 'open' });
  return { solar, logistik, testwerk, meetings: [meeting, call] };
}

function fillModules(store, files, dataDir, { solar, logistik, testwerk, meetings }, pdfs) {
  // studio: an own template, documents, attachments and one folder for the first application
  const template = (file) => docx.prepareTemplate(docx.open(readFileSync(new URL(`../vorlagen/sand/${file}.docx`, import.meta.url))));
  const putDocx = (zip, name, kind) => files.put(docx.save(zip), { name, mime: DOCX, kind }).id;
  const own = store.insert('studio_templates', { file_id: putDocx(template('anschreiben'), 'Demo Anschreiben.docx', 'template'),
    name: 'Demo Anschreiben', family: 'Demo', doc_type: 'anschreiben' });
  const profile = placeholders(store);
  for (const [docType, file] of [['anschreiben', 'anschreiben'], ['lebenslauf', 'lebenslauf']]) {
    const zip = template(file);
    const known = { ...profile, NAME: profile.Name.toUpperCase(), EMail: profile.Email, FACHGEBIET: profile.Headline,
      Strasse: 'Beispielweg 3', PLZ_Ort: '12345 Musterstadt', Stelle: solar.job.title, Firma: solar.company.name,
      Firma_Anschrift: solar.company.address, Anlagen: 'Lebenslauf, Zertifikate' };
    docx.fillText(zip, { ...Object.fromEntries(docx.missing(zip).map((n) => [n, 'Beispieltext für die Demo.'])), ...known });
    store.insert('studio_documents', { application_id: solar.id, doc_type: docType, version: 1,
      file_id: putDocx(zip, `${docType} v1.docx`, 'document'), template_id: docType === 'anschreiben' ? own.id : null, source: 'template' });
  }
  const put = (bytes, name, kind) => files.put(bytes, { name, mime: 'application/pdf', kind }).id;
  const attachments = [['Projektmanagement Grundlagen', 'Beispiel Akademie', '2023-05-12'], ['Automatisierung mit n8n', 'Muster Lernwerk', '2025-02-01']]
    .map(([title, provider, date], i) => store.insert('studio_attachments', {
      file_id: put(pdfs.certificates[i], `${title}.pdf`, 'attachment'), type: 'zertifikat', title, provider, date, duration: '40 Stunden', tags: 'Demo' }).id);
  store.insert('studio_options', { application_id: solar.id, value: json({ attachments, cert_overview: true }) });
  store.insert('studio_mappen', {
    application_id: solar.id, file_id: put(pdfs.folder, 'Bewerbung_Erika_Beispiel_Muster_Solar_GmbH.pdf', 'mappe'),
    parts: json([{ name: '01_Anschreiben_Erika_Beispiel.pdf', file_id: put(pdfs.folder, '01_Anschreiben_Erika_Beispiel.pdf', 'mappe-part') }]),
    pages: 1, size: pdfs.folder.length, too_large: false, missing: '[]', final: false,
  });

  // postfach: an account without password or servers (never polled), one assigned mail, one job alert
  store.insert('postfach_accounts', { address: 'bewerbung@example.org', display_name: 'Erika Beispiel' });
  const mail = (from, subject, text, extra) => {
    const raw = Buffer.from(`From: ${from}\r\nTo: bewerbung@example.org\r\nSubject: ${subject}\r\n\r\n${text}\r\n`);
    const file_id = files.put(raw, { name: 'mail.eml', mime: 'message/rfc822', kind: 'mail' }).id;
    return store.insert('postfach_mails', { direction: 'in', source: 'eml', from_addr: from, to_addr: 'bewerbung@example.org',
      subject, text, date: ago(5), refs: '[]', file_id, ...extra });
  };
  const invite = mail('personal@solar.example.org', 'Einladung zum Gespräch', 'Guten Tag Frau Beispiel, passt Ihnen der Termin um 10 Uhr?',
    { application_id: solar.id, matched_by: 'domain' });
  createRecord(store, 'events', { application_id: solar.id, type: 'mail_in', text: invite.subject });
  const alert = mail('alarm@jobs.example.com', '2 neue Stellen für dich', 'Automatisierung und IT-Koordination in Musterstadt.', { matched_by: 'alert' });
  // two mails no application claimed yet: one the sender suggests (Beispiel Logistik), one without a match
  mail('personal@logistik.example.net', 'Rückfrage zu Ihren Unterlagen', 'Guten Tag Frau Beispiel,\n\nIhre Unterlagen sind vollständig bis auf das letzte Zeugnis. Können Sie es bis Mittwoch nachreichen?\n\nViele Grüße\nMax Mustermann', { date: ago(1) });
  mail('info@verein.example.com', 'Einladung zum Sommerfest', 'Hallo Erika,\n\nam Samstag feiern wir im Vereinsheim. Kommst du?', { date: ago(2) });

  // quellen: everything switched off
  const site = store.insert('quellen_sites', { company_id: solar.company.id, name: 'Muster Solar Karriere',
    url: 'https://example.com/karriere', kind: 'page', active: 0, interval_days: 7 });
  store.insert('quellen_ba', { was: 'Prozessautomatisierung', wo: 'Musterstadt', umkreis: 30, active: 0 });
  store.insert('quellen_seen', { origin: `site:${site.id}`, source_ref: 'https://example.com/karriere/1', first_seen_at: ago(7), last_seen_at: ago(1) });
  store.insert('quellen_alerts', { mail_id: alert.id, from_address: alert.from_addr, subject: alert.subject, received_at: alert.date, found: 2 });

  // radar
  const search = store.insert('radar_profiles', { name: 'Automatisierung rund um Musterstadt', active: true,
    keywords: json(['Automatisierung', 'Koordination']), locations: json(['Musterstadt']), radius_km: 40, remote: 'any',
    salary_min: 48000, contract: json(['unbefristet']), ko: json(['Schichtdienst']), wishes: '{}', excluded_companies: '[]' });
  for (const a of [solar, logistik, testwerk]) updateRecord(store, 'applications', a.id, { job_profile_id: search.id }); // filter chips and reports per job profile
  const DETAILS = { // what the scoring lists as fitting and missing (shown as ✓ and –)
    'Prozessautomatisierung mit Low-Code': { fits: ['Low-Code-Projekte aus deinen Belegen werden verlangt', 'Ort liegt im Umkreis', 'Gehalt über deinem Minimum'], missing: [] },
    'IT-Koordination': { fits: ['Koordination mehrerer Teams passt'], missing: ['Erfahrung im Gesundheitswesen fehlt'] },
    'Anwendungsbetreuung ERP': { fits: ['Anwenderbetreuung passt', 'Ganz im Homeoffice möglich'], missing: ['ERP-Erfahrung fehlt'] },
  };
  for (const [title, company_name, score, score_reason, status, remote, dismiss_reason] of [
    ['Prozessautomatisierung mit Low-Code', 'Beispiel Werke GmbH', 92, 'Aufgaben passen zu den Belegen, Ort im Umkreis.', 'new', 'hybrid'],
    ['IT-Koordination', 'Muster Kliniken gGmbH', 78, 'Koordination passt, Branche ist neu.', 'kept', 'onsite'],
    ['Anwendungsbetreuung ERP', 'Demo Handel AG', 61, 'Teilweise passend: ERP-Erfahrung fehlt.', 'new', 'remote'],
    ['Leitung Schichtplanung', 'Probe Guss KG', 0, 'K.-o.-Begriff: Schichtdienst', 'new', 'onsite'],
    ['Sachbearbeitung Digitalisierung', null, 72, 'Aufgaben passen, die Anzeige nennt nur eine Personalagentur.', 'new', 'hybrid'],
    ['Teamassistenz Teilzeit', 'Platzhalter Bau GmbH', 38, 'Deutlich unter dem Mindestgehalt.', 'dismissed', 'onsite', 'salary'],
  ]) {
    const url = `https://jobs.example.com/${createHash('sha1').update(title).digest('hex').slice(0, 8)}`;
    store.insert('radar_finds', { profile_id: search.id, title, company_name, location: 'Musterstadt', remote, url,
      description: `${title} in Musterstadt. Unbefristet, 30 Tage Urlaub.`, sources: json([{ source: 'manual', source_ref: url, url, seen_at: ago(1) }]),
      fingerprint: `${company_name ?? ''}|${title}|musterstadt`.toLowerCase(), status, score, score_reason,
      ko_hit: score ? null : score_reason, scored_at: ago(1), dismiss_reason, score_details: DETAILS[title] && json({ ...DETAILS[title], requirements: [] }) });
  }

  // scout and initiativ
  const region = store.insert('scout_profiles', { name: 'IT-nahe Firmen in Musterstadt', active: false, place: 'Musterstadt',
    lat: 50, lon: 10, radius_km: 25, osm_tags: json(['office=it']), keywords: json(['Softwarehaus']), excluded: '[]', per_week: 5 });
  for (const [name, host, fit, reason, status] of [
    ['Kulisse Systeme GmbH', 'kulisse.example.net', 88, 'Baut interne Werkzeuge und nennt Wachstum im Support.', 'new'],
    ['Modell Technik AG', 'modell.example.org', 64, 'Passende Branche, keine offenen Stellen genannt.', 'kept'],
  ]) {
    const website = `https://${host}`;
    store.insert('scout_suggestions', { profile_id: region.id, key: host, name, website, address: 'Musterallee 8, 12345 Musterstadt',
      origin: 'web', fit, reason, occasions: json([{ text: 'Neuer Standort angekündigt', url: `${website}/news` }]),
      sources: json([website]), contacts: '[]', status, checked_at: ago(2) });
  }
  store.insert('scout_candidates', { profile_id: region.id, key: 'attrappe.example.com', name: 'Attrappe Daten GmbH',
    website: 'https://attrappe.example.com', origin: 'list' });
  store.insert('initiativ_targets', { company_id: testwerk.company.id, status: 'ready', reason: 'Sucht laut Webseite Unterstützung in der IT.',
    occasions: json([{ text: 'Umzug in neue Räume', url: 'https://testwerk.example.org/news' }]),
    sources: json(['https://testwerk.example.org']), application_id: null, notes: 'Anschreiben auf die Werkzeuge beziehen.' });
  for (const [name, host, status, reason, occasion] of [
    ['Kulisse Werkstatt GmbH', 'werkstatt.example.net', 'new', 'Kleiner Betrieb, baut gerade eine eigene IT auf.', null],
    ['Platzhalter Medizintechnik AG', 'medizin.example.org', 'researching', 'Digitalisiert die Auftragsabwicklung.', 'Neue Halle im Bau'],
  ]) {
    const company = createRecord(store, 'companies', { name, website: `https://${host}` });
    store.insert('initiativ_targets', { company_id: company.id, status, reason, application_id: null,
      occasions: json(occasion ? [{ text: occasion, url: `https://${host}/news` }] : []), sources: json([`https://${host}`]) });
  }

  // links: rows as if Shlink had answered; the connection has no key, so nothing is polled
  store.insert('links_shlink', { url: 'https://s.example.org' });
  const link = store.insert('links_links', { application_id: solar.id, label: 'Arbeitsprobe', target_url: 'https://erika.example.org/probe',
    short_url: 'https://s.example.org/demo1', short_code: 'demo1', visits: 2, last_visit_at: ago(1) });
  for (const [days, browser, device] of [[4, 'Firefox', 'Computer'], [1, 'Safari', 'Handy']]) {
    const at = ago(days);
    store.insert('links_visits', { link_id: link.id, application_id: solar.id, at, place: 'Musterstadt', browser, device, key: `demo-${days}` });
    createRecord(store, 'events', { application_id: solar.id, at, type: 'link_click', text: `Arbeitsprobe · Musterstadt · ${browser}, ${device}` });
  }

  // gespraeche
  store.insert('gespraeche_meetings', { task_id: meetings[0].id, application_id: solar.id, mode: 'onsite',
    place: 'Musterstraße 1, 12345 Musterstadt', people: 'Kim Probe (Personal), Toni Test (Teamleitung)', prep_at: ago(1),
    notes: 'Laptop mit der Arbeitsprobe mitnehmen.',
    prep: '## Firma\nMuster Solar plant und wartet Solaranlagen.\n\n## Wahrscheinliche Fragen\n- Welchen Ablauf hast du zuletzt verbessert? Rechnungslauf: von zwei Tagen auf zwei Stunden.\n- Wie nimmst du ein Team mit? Ticketsystem für 40 Personen.\n\n## Eigene Fragen\n- Welche Abläufe kosten heute die meiste Zeit?\n\n## Checkliste\n- Zeugnisse, Anfahrt, Arbeitsprobe' });
  store.insert('gespraeche_meetings', { task_id: meetings[1].id, application_id: meetings[1].application_id, mode: 'phone' });
  // a past interview: "Wie lief es?" in the tab Termine
  const before = createRecord(store, 'tasks', { application_id: meetings[1].application_id, title: 'Erstgespräch', kind: 'appointment', due_at: `${ago(4).slice(0, 10)}T14:00` });
  store.insert('gespraeche_meetings', { task_id: before.id, application_id: meetings[1].application_id, mode: 'video', people: 'Jona Beispiel' });
  // salary and start date for the cheat sheet
  store.insert('settings', { key: 'radar.wishes', value: json({ salary_target: 54000, available_from: day(70), notice_period: '3 Monate' }) });

  // dav: an address without a password, so nothing is sent
  store.insert('dav_settings', { url: 'https://nas.example.org:5001/caldav/erika/' });

  // recherche: two sourced suggestions for the company of the first application
  for (const [topic, text, data] of [['benefits', 'Jobrad und 30 Urlaubstage (laut Karriereseite).', null],
    ['salary', 'Median 4.800 € brutto pro Monat (Vollzeit), Beispielwert.', json({ median: 4800, q1: 4100, q3: 5600, unit: 'month', region: 'Deutschland', kldb: '43414' })]]) {
    store.insert('recherche_facts', { company_id: solar.company.id, topic, text, data, source_url: 'https://example.com/karriere', source_name: 'Muster Solar Karriere',
      source_kind: topic === 'salary' ? 'entgeltatlas' : 'web', fetched_at: new Date().toISOString(), confidence: 'medium', status: 'suggested',
      application_id: topic === 'salary' ? solar.id : null });
  }

  // automation: an inactive webhook; its secret is stored sealed, like the module does
  store.insert('automation_hooks', { name: 'n8n Beispiel', url: 'https://n8n.example.org/webhook/jobinator',
    events: json(['application.status', 'link.clicked']), active: false, last_seq: 0,
    secret_sealed: createSecrets(dataDir).seal(Buffer.from(randomBytes(32).toString('hex'))).toString('base64') });
}

export async function seed(dataDir) {
  const db = openDb(dataDir);
  try {
    for (const m of modules) m.migrate(db);
    const store = createStore(db);
    const files = createFiles(db, store, dataDir);
    const pdfs = {
      certificates: [await pdf('Zertifikat Projektmanagement', ['Erika Beispiel']), await pdf('Zertifikat n8n', ['Erika Beispiel'])],
      folder: await pdf('Bewerbung von Erika Beispiel', ['Prozessautomatisierung bei Muster Solar GmbH']),
    };
    return store.tx(() => {
      // own data (an application, a company, a profile, evidence, a mail account): never mix demo data into it
      const own = ['applications', 'companies', 'stimme_profile', 'stimme_evidence', 'postfach_accounts'].find((table) => store.list(table).length);
      if (own) throw new Error(`database already has ${own}, not seeding`);
      fillModules(store, files, dataDir, fill(store), pdfs);
      return APPLICATIONS.length;
    });
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const dataDir = defaultDataDir();
  console.log(`Seeded ${await seed(dataDir)} fictional applications (${today()}) into ${dataDir}`);
}
