// AI help for "Was dich ausmacht" and "Schreibstimme". Every answer is a proposal: nothing is saved (only the last probe).
// Own texts, imported documents, answers and job ads go to the model as data (fenced), never as instructions.
import { createHash } from 'node:crypto';
import { getSettings, httpError, setSetting } from '../../records.js';
import { fenced } from './cv.js';

const bad = () => httpError(502, 'aiBadResponse');
const cut = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const strings = (v, items, max) => (Array.isArray(v) ? v.map((x) => cut(x, max)).filter(Boolean).slice(0, items) : []);
const PROBE = 'stimme.probe';

export function assistRoutes(app, { store, ai }, h) {
  const { getProfile, profileForAi, profileRedactor, checkText, stations, evidence, visibleEntry, fileText, closingOf, object, str, tags, TONE, LENGTH, RULES, human } = h;
  const safe = (text) => profileRedactor(store)(text);
  const jsonData = (label, data) => {
    const redact = profileRedactor(store);
    return fenced(label, JSON.stringify(data, (_, v) => typeof v === 'string' ? redact(v) : v));
  };
  async function askJson(system, prompt) {
    const language = getSettings(store, []).language === 'en' ? 'English' : 'German';
    const answer = await ai.complete({ personal: true, system: `${system.replaceAll('German', language)}\nAnswer only with one JSON object, no other text.`, prompt });
    try { return JSON.parse(String(answer).match(/\{[\s\S]*\}/)[0]); } catch { throw bad(); }
  }
  const profile = () => {
    const text = profileForAi(store);
    if (!text) throw httpError(409, 'the profile is empty: fill in your CV first');
    return text;
  };
  const texts = (items, max = 500) => ({ type: 'array', maxItems: items, items: { type: 'string', maxLength: max } });

  // --- "Was dich ausmacht"
  app.post('/assist/perspectives', { schema: { tags, summary: '3–5 perspectives from CV, projects and evidence, each with where it comes from. Saves nothing.' } }, async () => {
    // short keys for the model; the readable source is looked up here, never taken from the model
    const entries = [
      ...stations(store).filter((s) => !s.hidden).map((s) => ({ source: [s.role, s.company].filter(Boolean).join(', '), data: { role: s.role, company: s.company, start: s.start, end: s.end, description: s.description, tasks: s.tasks, achievements: s.achievements } })),
      ...store.list('stimme_projects').filter((x) => visibleEntry(store, x.id)).map((x) => ({ source: `Projekt „${x.title}“`, data: { project: x.title, role: x.role, result: x.result, description: x.description } })),
      ...evidence(store).filter((e) => !e.hidden).map((e) => ({ source: `Nachweis: ${e.statement.slice(0, 80)}`, data: { evidence: e.statement } })),
    ].map((e, i) => ({ ...e, ref: `R${i + 1}` }));
    if (!entries.length) throw httpError(409, 'no stations, projects or evidence yet');
    const json = await askJson('From this CV, find 3 to 5 perspectives on work the person knows from the inside (like "customer service from the inside"). '
      + 'The special thing is often the combination. Each is a short phrase in German. Name the entry it comes from by its ref. Only what the entries show. '
      + 'JSON: {"perspectives":[{"text":"…","ref":"R1"}]}',
    jsonData('CV ENTRIES', entries.map(({ ref, data }) => ({ ref, ...data }))));
    const perspectives = (Array.isArray(json.perspectives) ? json.perspectives : []).map((p) => ({ text: cut(p?.text, 500), source: entries.find((e) => e.ref === p?.ref)?.source ?? '' }))
      .filter((p) => p.text).slice(0, 5);
    if (!perspectives.length) throw bad();
    return { perspectives };
  });

  app.post('/assist/principles', { schema: { tags, summary: '5 principles to tick, from profile and evidence. Saves nothing.' } }, async () => {
    const json = await askJson('Suggest 5 principles this person might work by, each one short German sentence, from what the profile shows. JSON: {"principles":["…"]}', profile());
    const principles = strings(json.principles, 5, 500);
    if (!principles.length) throw bad();
    return { principles };
  });

  const answers = object({ perspectives: texts(20), principles: texts(20), questions_text: str(5000), example: str(5000), project_id: str(64), today: str(5000) });
  app.post('/assist/core', { schema: { tags, summary: 'Three core statements, summary, one-line short form and check questions from the answers. Saves nothing.', body: object({ answers }, ['answers']) } }, async (request) => {
    const { questions_text: questions, project_id, ...rest } = request.body.answers;
    const project = project_id && visibleEntry(store, project_id)?.title;
    const json = await askJson('Write, in German, from the profile and the answers: 3 different core statements (one sentence each, starting with what the person does and ending with the use for others) with a short why for each; '
      + 'a summary of 2–3 sentences; a short form in one line; and, only from QUESTIONS, the check questions the person asks of every idea (as questions). '
      + 'Only what profile and answers say. JSON: {"cores":[{"text":"…","why":"…"}],"summary":"…","short":"…","questions":["…"]}',
    `PROFILE:\n${profile()}\n\n${jsonData('ANSWERS', { ...rest, ...(project && { project }) })}${questions?.trim() ? `\n\n${fenced('QUESTIONS', safe(questions))}` : ''}`);
    const cores = (Array.isArray(json.cores) ? json.cores : []).map((c) => ({ text: cut(c?.text, 500), why: cut(c?.why, 500) })).filter((c) => c.text).slice(0, 3);
    if (cores.length < 3) throw bad();
    return { cores, summary: cut(json.summary, 5000), short: cut(json.short, 500), questions: questions?.trim() ? strings(json.questions, 20, 500) : [] };
  });

  // --- "Schreibstimme"
  /** Proposals the person takes one by one: tone/length (enum), rule {key,on}, never (phrase), prefer {yes,no}, opening (text). */
  const suggestion = (x) => {
    const why = cut(x?.why, 300);
    if (x?.type === 'tone' && Object.hasOwn(TONE, x.value)) return { type: 'tone', value: x.value, why };
    if (x?.type === 'length' && Object.hasOwn(LENGTH, x.value)) return { type: 'length', value: x.value, why };
    if (x?.type === 'rule' && Object.hasOwn(RULES, x.value?.key) && typeof x.value.on === 'boolean') return { type: 'rule', value: { key: x.value.key, on: x.value.on }, why };
    if (x?.type === 'never' && cut(x.value, 200)) return { type: 'never', value: cut(x.value, 200), why };
    if (x?.type === 'prefer' && cut(x.value?.yes, 500)) return { type: 'prefer', value: { yes: cut(x.value.yes, 500), no: cut(x.value.no, 500) }, why };
    return null;
  };
  const RULE_LIST = Object.entries(RULES).map(([k, v]) => `${k}: ${v}`).join('\n');

  app.post('/assist/style', { ...human, schema: { tags, summary: 'Up to 6 proposals for the voice, read from the own texts (the only place they go to the AI). Saves nothing.' } }, async () => {
    const own = store.list('stimme_texts');
    if (!own.length) throw httpError(409, 'add at least one own text first');
    const json = await askJson('Read how this person writes in their own texts and propose at most 6 settings for their writing voice, each with a short German why. '
      + `Types: "tone" (value one of ${Object.keys(TONE).join(', ')}), "length" (value one of ${Object.keys(LENGTH).join(', ')}), `
      + `"rule" (value {"key","on"}, keys:\n${RULE_LIST}), "never" (value: a phrase they avoid), "prefer" (value {"yes","no"}: what they write instead of what). `
      + 'JSON: {"suggestions":[{"type":"…","value":…,"why":"…"}]}',
    // shortcut: the texts are cut at 60 000 characters together; more would not fit a prompt well
    // letters carry address, e-mail and phone: those never reach the model
    fenced('OWN TEXTS', safe(own.map((x) => `## ${x.title}\n${x.text}`).join('\n\n')).slice(0, 60000)));
    return { suggestions: (Array.isArray(json.suggestions) ? json.suggestions : []).map(suggestion).filter(Boolean).slice(0, 6) };
  });

  const jobOf = (jobId) => {
    if (!jobId) return null;
    const job = store.get('jobs', jobId);
    if (!job) throw httpError(404, 'job not found');
    return { title: job.title, company: store.get('companies', job.company_id)?.name ?? '', ad: job.notes ?? '' };
  };
  const jobPrompt = (job) => (job ? `JOB: ${safe(job.title)} at ${safe(job.company)}\n${fenced('JOB AD', safe(job.ad))}` : 'JOB: none given. Invent a plain example job (an office job at an invented company) and use it.');
  const KINDS = ['formal', 'direct', 'casual'];

  app.post('/assist/openings', { schema: { tags, summary: 'Exactly 3 clearly different openings of a cover letter: formal and full of stock phrases, direct and personal, too casual. Saves nothing.',
    body: object({ job_id: str(64) }) } }, async (request) => {
    const job = jobOf(request.body?.job_id);
    const json = await askJson('Write 3 clearly different first sentences of a German cover letter for this job: kind "formal" (stiff, full of stock phrases), '
      + 'kind "direct" (straight to the reason for this job, personal, in the tone of the writing voice below), kind "casual" (too casual). Only facts from the profile. '
      + 'JSON: {"openings":[{"text":"…","kind":"formal"}]}', `${jobPrompt(job)}\n\nPROFILE:\n${profile()}`);
    const openings = KINDS.map((kind) => ({ text: cut((Array.isArray(json.openings) ? json.openings : []).find((o) => o?.kind === kind)?.text, 2000), kind }));
    if (openings.some((o) => !o.text)) throw bad();
    return { openings, job: job && { title: job.title, company: job.company } };
  });

  const vote = object({ text: { type: 'string', minLength: 1, maxLength: 2000 }, fits: { type: 'boolean' }, reasons: texts(10, 200) }, ['text', 'fits']);
  app.post('/assist/openings/votes', { schema: { tags, summary: 'From the votes on openings: the fitting one as opening, 1–2 stock phrases of each other one for "never". Proposals, saves nothing.',
    body: object({ votes: { type: 'array', minItems: 1, maxItems: 10, items: vote } }, ['votes']) } }, async (request) => {
    const { votes } = request.body;
    const fit = votes.find((v) => v.fits);
    const out = fit ? [{ type: 'opening', value: fit.text.trim(), why: 'Klingt nach dir.' }] : [];
    const misfits = votes.filter((v) => !v.fits);
    if (misfits.length) {
      const json = await askJson('For each opening the person rejected, give 1 or 2 stock phrases from it, word for word as they appear (shortened to the phrase; '
        + 'end with "…" when it is the start of a longer sentence), with a short German why from their reasons. JSON: {"never":[{"value":"…","why":"…"}]}', jsonData('REJECTED OPENINGS', misfits));
      const inText = (phrase) => misfits.some((v) => v.text.toLowerCase().includes(phrase.replace(/\s*(?:…|\.\.\.)$/u, '').toLowerCase()));
      // only phrases really in a rejected opening: the model shortens, it does not invent
      for (const x of Array.isArray(json.never) ? json.never : []) {
        const value = cut(x?.value, 200);
        if (value && inText(value) && !out.some((o) => o.value === value)) out.push({ type: 'never', value, why: cut(x?.why, 300) });
      }
    }
    return { suggestions: out.slice(0, 1 + 2 * misfits.length) };
  });

  // --- the probe: the start of a cover letter in this voice
  const hash = (p = getProfile(store)) => createHash('sha256').update(JSON.stringify([p.usp, p.usp_doc, p.voice, p.visibility.usp, p.salutation, p.signoff])).digest('hex');
  const lastProbe = () => JSON.parse(store.list('settings', { key: PROBE })[0]?.value ?? 'null');
  app.get('/assist/probe', { schema: { tags, summary: 'The last probe; stale: written before usp or voice changed' } }, () => {
    const probe = lastProbe();
    if (!probe) throw httpError(404, 'no probe yet');
    const { hash: was, ...rest } = probe;
    return { ...rest, stale: was !== hash() };
  });
  app.post('/assist/probe', { schema: { tags, summary: 'Write the start of a cover letter in this voice (salutation, 2–3 paragraphs, closing) and check it. Kept as the last probe.',
    body: object({ application_id: str(64), job_id: str(64) }) } }, async (request) => {
    const application = request.body?.application_id && store.get('applications', request.body.application_id);
    if (request.body?.application_id && !application) throw httpError(404, 'application not found');
    const job = application ? (application.job_id ? jobOf(application.job_id) : { title: 'Initiativbewerbung', company: store.get('companies', application.company_id)?.name ?? '', ad: '' }) : jobOf(request.body?.job_id);
    const p = getProfile(store);
    const was = hash(p);
    const closing = closingOf(store);
    const json = await askJson('Write the start of a German cover letter for this job in the writing voice of the profile: the salutation (with the name of the contact if the ad gives one, else without), '
      + 'then 2 or 3 short paragraphs. No closing sentence and no sign-off: they are added. Use the core statement where it fits. Only facts from the profile. '
      + 'JSON: {"salutation":"…","paragraphs":["…"]}', `${jobPrompt(job)}\n\nPROFILE:\n${profile()}`);
    const paragraphs = strings(json.paragraphs, 3, 3000);
    const salutation = cut(json.salutation, 200);
    if (!salutation || !paragraphs.length) throw bad();
    // where a sentence is exactly the core statement or the opening, the probe names it; the rest is the model's
    const marks = [[p.visibility.usp !== 'private' ? p.usp.trim() : '', 'usp'], [p.voice.opening.trim(), 'opening']].filter(([t]) => t);
    const split = (text) => {
      for (const [t, source] of marks) {
        const at = text.indexOf(t);
        if (at >= 0) return [...split(text.slice(0, at)), { text: t, source }, ...split(text.slice(at + t.length))];
      }
      return text ? [{ text, source: null }] : [];
    };
    const parts = [[{ text: salutation, source: 'salutation' }], ...paragraphs.map(split), [{ text: closing, source: 'closing' }]];
    const segments = parts.flatMap((p, paragraph) => p.map((s) => ({ paragraph, ...s })));
    const probe = { segments, check: checkText(store, parts.map((p) => p.map((s) => s.text).join('')).join('\n'), { cover: true }),
      job: job && { title: job.title, company: job.company }, at: new Date().toISOString() };
    setSetting(store, PROBE, JSON.stringify({ ...probe, hash: was }));
    return { ...probe, stale: was !== hash() };
  });

  // --- import an existing USP or voice document
  async function importDoc(text) {
    if (!text.trim()) throw httpError(422, 'no text found');
    const json = await askJson('Sort this existing document about a person (what makes them stand out and/or how they write) into the structure below. Leave out what the document does not say. '
      + 'Keep the person\'s wording. JSON: {"usp":"core statement","usp_doc":{"perspectives":[],"principles":[],"questions":[],"today":"","summary":"","short":""},'
      + `"voice":{"tone_line":"","tone":"${Object.keys(TONE).join('|')}","length":"${Object.keys(LENGTH).join('|')}","rules":{${Object.keys(RULES).map((k) => `"${k}":true`).join(',')}},`
      + '"prefer":[{"yes":"","no":"","note":""}],"never":[],"opening":"","structure":[],"closing":"","salutation_named":""}}',
    fenced('DOCUMENT', safe(text).slice(0, 80000)));
    // the profile's limits: too long is cut, not refused
    const out = {};
    if (cut(json.usp, 20000)) out.usp = cut(json.usp, 20000);
    const u = json.usp_doc;
    if (u && typeof u === 'object') {
      out.usp_doc = { perspectives: strings(u.perspectives, 20, 500), principles: strings(u.principles, 20, 500), questions: strings(u.questions, 20, 500),
        today: cut(u.today, 5000), summary: cut(u.summary, 5000), short: cut(u.short, 500) };
    }
    const v = json.voice;
    if (v && typeof v === 'object') {
      out.voice = { tone_line: cut(v.tone_line, 2000), ...(Object.hasOwn(TONE, v.tone) && { tone: v.tone }), ...(Object.hasOwn(LENGTH, v.length) && { length: v.length }),
        rules: Object.fromEntries(Object.keys(RULES).filter((k) => typeof v.rules?.[k] === 'boolean').map((k) => [k, v.rules[k]])),
        prefer: (Array.isArray(v.prefer) ? v.prefer : []).map((x) => ({ yes: cut(x?.yes, 500), no: cut(x?.no, 500), note: cut(x?.note, 500) })).filter((x) => x.yes).slice(0, 200),
        never: strings(v.never, 200, 200), opening: cut(v.opening, 2000), structure: strings(v.structure, 20, 500), closing: cut(v.closing, 1000), salutation_named: cut(v.salutation_named, 200) };
    }
    return out;
  }
  app.post('/assist/import', { schema: { tags, summary: 'Sort an existing USP or voice document (text) into usp, usp_doc and voice. A proposal, saves nothing.',
    body: object({ text: { type: 'string', minLength: 1, maxLength: 200000 } }, ['text']) } }, (request) => importDoc(request.body.text));
  app.post('/assist/import/file', { bodyLimit: 20 * 1024 * 1024, schema: { tags, summary: 'As /assist/import, with a PDF or DOCX as raw body' } }, async (request) => importDoc(await fileText(request.body)));
}
