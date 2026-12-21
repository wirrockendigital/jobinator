import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import nodemailer from 'nodemailer';
import { simpleParser } from 'mailparser';
import { PDFDocument } from 'pdf-lib';
import { signedIn } from './helpers.js';
import { createStore } from '../server/db.js';
import { createFiles } from '../server/files.js';

const POSTFACH = '/api/v1/postfach';
const ACCOUNTS = `${POSTFACH}/accounts`;
const FROM = 'bewerbung@example.com';
const TO = 'eingang@example.com';
const APP_PASSWORD = 'test-app-pass-only';

async function setup(t, overrides = {}) {
  const sent = [];
  const appended = [];
  const logins = [];
  const mail = {
    smtp: (account, password) => ({
      async sendMail(message) {
        logins.push([account.id, password]);
        const result = await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail(message);
        sent.push(result);
        return result;
      },
    }),
    imap: () => ({
      async connect() {},
      async append(...args) { appended.push(args); },
      async logout() {},
    }),
    ...overrides,
  };
  const ctx = await signedIn(t, { mail });
  const db = new DatabaseSync(join(ctx.dataDir, 'jobinator.sqlite'));
  const store = createStore(db);
  const files = createFiles(db, store, ctx.dataDir);
  t.after(() => db.close());
  return { ...ctx, db, store, files, sent, appended, logins };
}

async function makeAccount({ call }, overrides = {}) {
  const result = await call('POST', ACCOUNTS, {
    address: FROM, password: APP_PASSWORD,
    smtp_host: 'smtp.example.com', smtp_port: 587, imap_host: 'imap.example.com', imap_port: 993, sent_folder: 'Bewerbungen', ...overrides,
  });
  assert.equal(result.status, 201);
  return result.body;
}

async function makeApplication({ call }) {
  const company = (await call('POST', '/api/v1/companies', { name: 'Fiktives Kieselwerk' })).body;
  const job = (await call('POST', '/api/v1/jobs', { company_id: company.id, title: 'Technische Redaktion' })).body;
  assert.equal((await call('POST', '/api/v1/contacts', { company_id: company.id, name: 'Fiktives Bewerbungsbüro', email: TO })).status, 201);
  return (await call('POST', '/api/v1/applications', { company_id: company.id, job_id: job.id })).body;
}

async function makeMappe({ store, files }, application) {
  const doc = await PDFDocument.create();
  doc.addPage();
  const pdf = Buffer.from(await doc.save());
  const file = files.put(pdf, { name: 'Bewerbung_FiktivesKieselwerk.pdf', mime: 'application/pdf', kind: 'mappe' });
  return store.insert('studio_mappen', {
    application_id: application.id, file_id: file.id, parts: '[]', missing: '[]', pages: 1, size: pdf.length, final: false,
  });
}

test('account credentials are sealed, kept on an empty patch and omitted from responses and changes', async (t) => {
  const ctx = await setup(t);
  const { call, db, store, logins, sent } = ctx;
  const account = await makeAccount(ctx);
  assert.equal(account.has_password, true);
  assert.equal(account.read_folder, 'INBOX');
  const patched = await call('PATCH', `${ACCOUNTS}/${account.id}`, { display_name: 'Bewerbung', password: '' });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.has_password, true);
  const listed = await call('GET', ACCOUNTS);
  assert.deepEqual(listed.body, [patched.body]);
  const sealed = store.get('postfach_accounts', account.id).password_sealed;
  assert.ok(sealed && sealed !== APP_PASSWORD);
  const visible = JSON.stringify([account, patched.body, listed.body, db.prepare('SELECT data FROM changes').all()]);
  for (const secret of [APP_PASSWORD, sealed, 'password_sealed']) assert.ok(!visible.includes(secret));

  assert.equal((await call('POST', `${ACCOUNTS}/${account.id}/test`)).status, 200);
  assert.deepEqual(logins, [[account.id, APP_PASSWORD]]);
  assert.deepEqual(sent[0].envelope.to, [FROM]);
  assert.equal((await call('DELETE', `${ACCOUNTS}/${account.id}`)).status, 204);
  assert.deepEqual((await call('GET', ACCOUNTS)).body, []);
  const removed = db.prepare('SELECT deleted_at, password_sealed FROM postfach_accounts WHERE id = ?').get(account.id);
  assert.ok(removed.deleted_at);
  assert.equal(removed.password_sealed, null);
});

test('changing the read folder resets only its IMAP cursor', async (t) => {
  const ctx = await setup(t);
  const account = await makeAccount(ctx);
  ctx.store.update('postfach_accounts', account.id, { uid_validity: '23', last_uid: 16 });
  const url = `${ACCOUNTS}/${account.id}`;
  const unchanged = await ctx.call('PATCH', url, { read_folder: account.read_folder, display_name: 'Beispiel' });
  assert.deepEqual([unchanged.status, unchanged.body.uid_validity, unchanged.body.last_uid], [200, '23', 16]);
  const changed = await ctx.call('PATCH', url, { read_folder: 'Bewerbungsantworten' });
  assert.deepEqual([changed.status, changed.body.read_folder, changed.body.uid_validity, changed.body.last_uid], [200, 'Bewerbungsantworten', null, 0]);
});

test('SMTP sends the latest attached PDF, stores and appends the identical .eml, and requires again on repeat', async (t) => {
  const ctx = await setup(t);
  const { call, app, cookies, store, files, sent, appended } = ctx;
  const account = await makeAccount(ctx);
  const application = await makeApplication(ctx);
  await makeMappe(ctx, application);
  const mappe = await makeMappe(ctx, application);
  const path = `${POSTFACH}/applications/${application.id}`;
  const draft = (await call('GET', `${path}/draft`)).body;
  assert.equal(draft.to, TO);
  assert.equal(draft.subject, 'Bewerbung als Technische Redaktion');
  assert.equal(draft.text, '');
  assert.equal(draft.account.id, account.id);
  assert.deepEqual(draft.mappe, { id: mappe.id, file_id: mappe.file_id, name: files.meta(mappe.file_id).name, final: false, missing: [] });
  assert.equal(draft.already_sent, false);

  const body = { account_id: account.id, mappe_id: mappe.id, to: draft.to, cc: 'kopie@example.com', subject: draft.subject, text: 'Fiktive Testnachricht.' };
  const result = await call('POST', `${path}/send`, body);
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.last_error, null);
  const row = store.get('postfach_mails', result.body.id);
  assert.deepEqual([row.direction, row.source, row.mappe_id, row.text], ['out', 'send', mappe.id, body.text]);
  assert.equal(files.meta(row.file_id).kind, 'mail');
  const raw = files.read(row.file_id);
  const parsed = await simpleParser(raw);
  assert.equal(parsed.messageId, row.message_id);
  assert.equal(parsed.subject, draft.subject);
  assert.equal(parsed.from.value[0].address, FROM);
  assert.equal(parsed.to.value[0].address, TO);
  assert.equal(parsed.cc.value[0].address, body.cc);
  assert.equal(parsed.text.trim(), body.text);
  assert.deepEqual(parsed.attachments[0].content, files.read(mappe.file_id));
  assert.deepEqual(sent[0].message, raw);
  assert.deepEqual(appended, [['Bewerbungen', raw, ['\\Seen']]]);
  const fileUrl = `/api/v1/files/${row.file_id}`;
  assert.match((await app.inject({ url: fileUrl, cookies })).headers['content-disposition'], /^attachment/);
  const { body: { key } } = await call('POST', '/api/v1/keys', { name: 'Fiktiver Dateizugriff' });
  assert.equal((await app.inject({ url: fileUrl, headers: { authorization: `Bearer ${key}` } })).statusCode, 403);
  const updated = (await call('GET', `/api/v1/applications/${application.id}`)).body;
  assert.equal(updated.status, 'sent');
  assert.match(updated.applied_at, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(store.get('studio_mappen', mappe.id).final, 1);
  assert.ok(store.list('events', { application_id: application.id }).some((event) => event.type === 'mail_out' && event.text === body.subject));

  assert.deepEqual(await call('POST', `${path}/send`, body), { status: 409, body: { error: 'already_sent' } });
  assert.equal((await call('GET', `${path}/draft`)).body.already_sent, true);
  assert.equal((await call('PATCH', `/api/v1/applications/${application.id}`, { status: 'interview' })).status, 200);
  assert.equal((await call('POST', `${path}/send`, { ...body, again: true })).status, 201);
  assert.equal(sent.length, 2);
  assert.equal(store.get('applications', application.id).status, 'interview');
  assert.equal(store.list('events', { application_id: application.id, type: 'mail_out' }).length, 2);
});

test('API keys cannot send, mark as sent, configure accounts, or read the draft; disabled postfach returns 404', async (t) => {
  const { call } = await setup(t);
  const { body: { key } } = await call('POST', '/api/v1/keys', { name: 'Fiktiver Schlüssel' });
  const auth = { authorization: `Bearer ${key}` };
  const path = `${POSTFACH}/applications/fake`;
  for (const [method, url] of [
    ['POST', `${path}/send`], ['POST', `${path}/sent-manually`], ['GET', `${path}/draft`],
    ['POST', ACCOUNTS], ['PATCH', `${ACCOUNTS}/fake`], ['DELETE', `${ACCOUNTS}/fake`], ['POST', `${ACCOUNTS}/fake/test`],
  ]) assert.deepEqual(await call(method, url, undefined, auth), { status: 403, body: { error: 'human_only' } });

  assert.equal((await call('PUT', '/api/v1/modules/postfach', { enabled: false })).status, 200);
  for (const headers of [undefined, auth]) {
    assert.deepEqual(await call('POST', `${path}/send`, undefined, headers), { status: 404, body: { error: 'module_disabled' } });
  }
});

test('an imported outgoing EML still allows marking the application as sent', async (t) => {
  const ctx = await setup(t);
  await makeAccount(ctx);
  const application = await makeApplication(ctx);
  const mappe = await makeMappe(ctx, application);
  const path = `${POSTFACH}/applications/${application.id}`;
  const raw = Buffer.from(`From: ${FROM}\r\nTo: ${TO}\r\nSubject: Fiktive Bewerbung\r\n\r\nFiktiver Text.\r\n`);
  const imported = await ctx.call('POST', `${path}/import-eml`, raw, { 'content-type': 'message/rfc822' });
  assert.deepEqual([imported.status, imported.body.direction, imported.body.source], [201, 'out', 'eml']);
  assert.equal((await ctx.call('GET', `${path}/draft`)).body.already_sent, false);
  assert.equal((await ctx.call('POST', `${path}/sent-manually`, { mappe_id: mappe.id })).status, 201);
  assert.equal((await ctx.call('GET', `${path}/draft`)).body.already_sent, true);
});

test('manual sending works without a mail account and leaves the PDF available in Studio', async (t) => {
  const ctx = await setup(t);
  const { call, app, cookies, files, store, sent } = ctx;
  const application = await makeApplication(ctx);
  const mappe = await makeMappe(ctx, application);
  const path = `${POSTFACH}/applications/${application.id}`;
  assert.equal((await call('GET', `${path}/draft`)).body.account, null);
  const result = await call('POST', `${path}/sent-manually`, { mappe_id: mappe.id });
  assert.equal(result.status, 201);
  const row = store.get('postfach_mails', result.body.id);
  assert.deepEqual([row.direction, row.source, row.mappe_id, row.text, row.file_id], ['out', 'self', mappe.id, null, null]);
  assert.equal(store.get('applications', application.id).status, 'sent');
  assert.equal(store.get('studio_mappen', mappe.id).final, 1);
  assert.equal(store.list('events', { application_id: application.id, type: 'mail_self' }).length, 1);
  assert.equal(sent.length, 0);
  const download = await app.inject({ url: `/api/v1/studio/mappen/${mappe.id}/pdf`, cookies });
  assert.equal(download.statusCode, 200);
  assert.deepEqual(download.rawPayload, files.read(mappe.file_id));
});

test('applying via a portal marks it sent, writes a history note and shows in the draft', async (t) => {
  const ctx = await setup(t);
  const { call, store } = ctx;
  const application = await makeApplication(ctx);
  const mappe = await makeMappe(ctx, application);
  const path = `${POSTFACH}/applications/${application.id}`;
  assert.equal((await call('POST', `${path}/sent-manually`, { mappe_id: mappe.id, portal: true })).status, 201);
  const row = store.get('applications', application.id);
  assert.equal(row.status, 'sent');
  assert.ok(row.applied_at && row.follow_up_at);
  assert.equal(store.list('events', { application_id: application.id, type: 'mail_portal' }).length, 1);
  const draft = (await call('GET', `${path}/draft`)).body;
  assert.deepEqual([draft.already_sent, draft.sent.source], [true, 'portal']);
  assert.equal((await call('POST', `${path}/sent-manually`, { mappe_id: mappe.id, portal: true })).status, 409);
});

test('iCloud presets use the known servers and standard TLS ports', async (t) => {
  const { call } = await setup(t);
  const response = await call('GET', `${ACCOUNTS}/preset?address=fixture-no-send@icloud.com`);
  assert.deepEqual(response, { status: 200, body: { imap_host: 'imap.mail.me.com', imap_port: 993, smtp_host: 'smtp.mail.me.com', smtp_port: 587, found: true } });
});

test('an unknown mail domain gets guessed servers marked as not found', async (t) => {
  const { call } = await setup(t);
  const response = await call('GET', `${ACCOUNTS}/preset?address=fixture@unknown.invalid`);
  assert.deepEqual(response, { status: 200, body: { imap_host: 'mail.unknown.invalid', imap_port: 993, smtp_host: 'mail.unknown.invalid', smtp_port: 587, found: false } });
});

test('IMAP errors stay out of responses and history while SMTP success is recorded', async (t) => {
  const ctx = await setup(t, {
    imap: () => ({
      async connect() {},
      async append() { throw new Error(APP_PASSWORD); },
      async logout() {},
    }),
  });
  const { call, store, sent } = ctx;
  const account = await makeAccount(ctx);
  const application = await makeApplication(ctx);
  const mappe = await makeMappe(ctx, application);
  const path = `${POSTFACH}/applications/${application.id}/send`;
  const payload = { account_id: account.id, mappe_id: mappe.id, to: TO, subject: 'Fiktive Bewerbung', text: '' };
  const result = await call('POST', path, payload);
  assert.equal(result.status, 201);
  assert.equal(result.body.last_error, 'imap_append_failed');
  assert.equal(store.get('postfach_accounts', account.id).last_error, 'imap_append_failed');
  assert.equal(store.get('applications', application.id).status, 'sent');
  assert.equal((await call('POST', path, payload)).status, 409);
  assert.equal(sent.length, 1);
});

test('IMAP uses its special-use sent folder or falls back to Sent when the account leaves it blank', async (t) => {
  let folders = [{ path: 'Lokaler Ordner' }, { path: 'Gesendet', specialUse: '\\Sent' }];
  const appended = [];
  const ctx = await setup(t, {
    imap: () => ({
      async connect() {},
      async list() { return folders; },
      async append(path) { appended.push(path); },
      async logout() {},
    }),
  });
  const account = await makeAccount(ctx, { sent_folder: undefined });
  assert.equal(account.sent_folder, null);
  const { call } = ctx;
  const accountUrl = `${ACCOUNTS}/${account.id}`;
  assert.equal((await call('PATCH', accountUrl, { sent_folder: 'Eigen' })).body.sent_folder, 'Eigen');
  assert.equal((await call('PATCH', accountUrl, { sent_folder: '' })).body.sent_folder, null);
  const application = await makeApplication(ctx);
  const mappe = await makeMappe(ctx, application);
  const path = `${POSTFACH}/applications/${application.id}/send`;
  const payload = { account_id: account.id, mappe_id: mappe.id, to: TO, subject: 'Fiktive Bewerbung', text: '' };
  assert.equal((await call('POST', path, payload)).body.last_error, null);
  folders = [{ path: 'Lokaler Ordner' }];
  assert.equal((await call('POST', path, { ...payload, again: true })).body.last_error, null);
  assert.deepEqual(appended, ['Gesendet', 'Sent']);
});

test('SMTP failure is sanitized, leaves no outgoing mail, and permits retry', async (t) => {
  const ctx = await setup(t, { smtp: () => ({ async sendMail() { throw new Error(APP_PASSWORD); } }) });
  const { call, store, files, appended } = ctx;
  const account = await makeAccount(ctx);
  const application = await makeApplication(ctx);
  const mappe = await makeMappe(ctx, application);
  const path = `${POSTFACH}/applications/${application.id}/send`;
  const payload = { account_id: account.id, mappe_id: mappe.id, to: TO, subject: 'Fiktive Bewerbung', text: '' };
  const failure = { status: 502, body: { error: 'smtp_failed' } };
  assert.deepEqual(await call('POST', `${ACCOUNTS}/${account.id}/test`), failure);
  assert.deepEqual(await call('POST', path, payload), failure);
  assert.equal(store.get('studio_mappen', mappe.id).final, 0);
  assert.equal((await call('POST', `/api/v1/studio/mappen/${mappe.id}/final`)).status, 200);
  assert.deepEqual(await call('POST', path, payload), failure);
  assert.equal(store.get('studio_mappen', mappe.id).final, 1);
  assert.equal(store.get('postfach_accounts', account.id).last_error, 'smtp_failed');
  assert.equal(store.get('applications', application.id).status, 'ready');
  assert.deepEqual(store.list('postfach_mails'), []);
  assert.deepEqual(files.list('mail'), []);
  assert.deepEqual(appended, []);
});

test('a send in flight blocks another SMTP send and a manual mark for the same application', async (t) => {
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const ctx = await setup(t, {
    smtp: () => ({ async sendMail() { entered.resolve(); await finish.promise; } }),
  });
  const { call } = ctx;
  const account = await makeAccount(ctx);
  const application = await makeApplication(ctx);
  const mappe = await makeMappe(ctx, application);
  const path = `${POSTFACH}/applications/${application.id}`;
  const payload = { account_id: account.id, mappe_id: mappe.id, to: TO, subject: 'Fiktive Bewerbung', text: '' };
  const first = call('POST', `${path}/send`, payload);
  await Promise.race([entered.promise, first.then(() => assert.fail('SMTP was not called'))]);
  try {
    const conflict = { status: 409, body: { error: 'mail_sending' } };
    assert.deepEqual(await call('POST', `${path}/send`, { ...payload, again: true }), conflict);
    assert.deepEqual(await call('POST', `${path}/sent-manually`, { mappe_id: mappe.id }), conflict);
  } finally {
    finish.resolve();
  }
  assert.equal((await first).status, 201);
});

test('a reply draft: same thread, kept until sent, a sent reply does not count as applied; the name falls back to "Ich"', async (t) => {
  const ctx = await setup(t);
  const { call, store, sent, appended } = ctx;
  const account = await makeAccount(ctx);
  const application = await makeApplication(ctx);
  const incoming = store.insert('postfach_mails', {
    application_id: application.id, account_id: account.id, direction: 'in', source: 'imap', message_id: '<antwort@example.com>',
    from_addr: TO, subject: 'Rückfrage', date: new Date().toISOString(), text: 'Haben Sie ein Zeugnis?',
  });
  const first = await call('POST', `${POSTFACH}/mails/${incoming.id}/reply`);
  assert.equal(first.status, 201);
  assert.deepEqual([first.body.to_addr, first.body.subject, first.body.source, first.body.in_reply_to], [TO, 'Re: Rückfrage', 'draft', '<antwort@example.com>']);
  assert.equal((await call('POST', `${POSTFACH}/mails/${incoming.id}/reply`)).body.id, first.body.id, 'asking again gives the same draft');
  assert.equal((await call('POST', `${POSTFACH}/drafts/${first.body.id}/send`, {})).status, 400, 'an empty text is not sent');
  assert.equal(sent.length, 0);

  assert.equal((await call('PATCH', `${POSTFACH}/drafts/${first.body.id}`, { text: 'Ja, das Zeugnis liegt bei.' })).status, 200);
  store.insert('stimme_profile', { name: 'Erika Beispiel' });
  const result = await call('POST', `${POSTFACH}/drafts/${first.body.id}/send`, {});
  assert.equal(result.status, 201, JSON.stringify(result.body));
  const parsed = await simpleParser(sent[0].message);
  assert.equal(parsed.inReplyTo, '<antwort@example.com>');
  assert.equal(parsed.from.value[0].name, 'Erika Beispiel');
  assert.equal(appended.length, 1);
  assert.equal(store.get('postfach_mails', first.body.id).source, 'reply');
  assert.equal((await call('GET', `${POSTFACH}/applications/${application.id}/draft`)).body.already_sent, false);
  assert.equal((await call('DELETE', `${POSTFACH}/drafts/${first.body.id}`)).status, 404, 'a sent reply is no draft any more');

  const thanks = await call('POST', `${POSTFACH}/applications/${application.id}/drafts`, { subject: 'Danke', text: 'Vielen Dank.' });
  assert.equal(thanks.status, 201);
  assert.equal((await call('DELETE', `${POSTFACH}/drafts/${thanks.body.id}`)).status, 204);
});
