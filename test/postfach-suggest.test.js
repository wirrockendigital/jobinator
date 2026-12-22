import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, createStore } from '../server/db.js';
import { createRecord } from '../server/records.js';
import { createSecrets } from '../server/secrets.js';
import { signedIn } from './helpers.js';

const MAIL = '/api/v1/postfach';
const EML = 'message/rfc822';
const FROM = 'bewerbungen@example.com';
const PASS = 'fiktives-imap-passwort';

function eml(id, { from = 'personal@example.com', to = FROM, subject, text } = {}) {
  return Buffer.from([
    `From: ${from}`, `To: ${to}`, `Subject: ${subject ?? `Beispiel ${id}`}`, 'Date: Tue, 15 Dec 2026 10:00:00 +0000',
    `Message-ID: <${id}@example.com>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', text ?? 'Guten Tag.',
  ].join('\r\n'));
}

async function fixture(t, imap = () => assert.fail('Unexpected IMAP connection')) {
  const { app, call, cookies, dataDir } = await signedIn(t, { mail: { imap } });
  const db = openDb(dataDir);
  const store = createStore(db);
  t.after(() => db.close());
  const account = (overrides = {}) => store.insert('postfach_accounts', {
    address: FROM, username: FROM, imap_host: 'imap.example.com', imap_port: 993, read_folder: 'Bewerbungen',
    password_sealed: createSecrets(dataDir).seal(Buffer.from(PASS)).toString('base64'), ...overrides,
  });
  const company = (name = 'Beispiel GmbH') => createRecord(store, 'companies', { name }).id;
  const application = (company_id, status = 'sent') => createRecord(store, 'applications', { company_id, status }).id;
  const importEml = (raw, id) => call('POST',
    id ? `${MAIL}/applications/${id}/import-eml` : `${MAIL}/import-eml`, raw, { 'content-type': EML });
  const suggestions = (id) => call('GET', `${MAIL}/mails/${id}/suggestions`);
  return { app, call, cookies, store, account, company, application, importEml, suggestions };
}

test('each kind of answer suggests its own task, with the company name when the mail has one', async (t) => {
  const ctx = await fixture(t);
  const id = ctx.application(ctx.company('Musterwerk AG'));
  const cases = [
    ['rejection', 'Ihre Bewerbung', 'Leider müssen wir Ihnen absagen.', [{
      kind: 'task', title: 'Grund der Absage festhalten – Musterwerk AG',
      reason: 'Die Mail sieht nach einer Absage aus.', action: 'note_rejection',
    }]],
    ['invitation', 'Einladung', 'Wir laden Sie zu einem Vorstellungsgespräch ein.', [{
      kind: 'task', title: 'Termin anlegen', reason: 'Die Mail sieht nach einer Einladung zu einem Gespräch aus.', action: 'create_appointment',
    }]],
    ['question', 'Rückfrage', 'Haben Sie ein Zeugnis?', [{
      kind: 'task', title: 'Antwort-Entwurf anlegen', reason: 'Die Mail stellt eine Rückfrage.', action: 'create_reply_draft',
    }]],
    ['confirmation', 'Eingangsbestätigung', 'Ihre Bewerbung ist bei uns eingegangen.', []],
    ['plain', 'Hallo', 'Guten Tag.', []],
  ];
  for (const [key, subject, text, expected] of cases) {
    const { status, body } = await ctx.importEml(eml(key, { from: 'jobs@example.com', subject, text }), id);
    assert.equal(status, 201);
    assert.deepEqual(await ctx.suggestions(body.id), { status: 200, body: expected });
  }
});

test('a rejection without an application names no company, and a sent mail suggests nothing', async (t) => {
  const ctx = await fixture(t);
  const { body: loose } = await ctx.importEml(eml('loose', { from: 'jobs@example.com', subject: 'Ihre Bewerbung', text: 'Leider müssen wir absagen.' }));
  assert.deepEqual((await ctx.suggestions(loose.id)).body, [{
    kind: 'task', title: 'Grund der Absage festhalten',
    reason: 'Die Mail sieht nach einer Absage aus.', action: 'note_rejection',
  }]);

  ctx.account();
  const application = ctx.application(ctx.company());
  const { body: sent } = await ctx.importEml(eml('sent', { from: FROM.toUpperCase(), to: 'jobs@example.com' }), application);
  assert.equal(sent.direction, 'out');
  assert.deepEqual((await ctx.suggestions(sent.id)).body, []);

  const draft = ctx.store.insert('postfach_mails', { direction: 'out', source: 'draft', subject: 'x' });
  assert.deepEqual((await ctx.suggestions(draft.id)).body, []);
});

test('an unknown mail is a 404 and suggestions are for a signed-in person only', async (t) => {
  const ctx = await fixture(t);
  assert.equal((await ctx.suggestions('nope')).status, 404);
  const { body: mail } = await ctx.importEml(eml('reject', { from: 'jobs@example.com', subject: 'Absage', text: 'Leider müssen wir absagen.' }));
  const { body: { key } } = await ctx.call('POST', '/api/v1/keys', { name: 'Testschlüssel' });
  assert.equal((await ctx.call('GET', `${MAIL}/mails/${mail.id}/suggestions`, undefined, { authorization: `Bearer ${key}` })).status, 403);
  assert.equal(ctx.store.list('tasks').length, 0, 'nothing was saved');
});
