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
const TEXT = 'Vertraulicher Beispieltext.';
const META = ['application_id', 'date', 'direction', 'from', 'matched_by', 'subject', 'to'];

function eml(id, { from = 'personal@example.com', to = FROM, replyTo, refs, type = 'text/plain; charset=utf-8', text = TEXT } = {}) {
  return Buffer.from([
    `From: ${from}`, `To: ${to}`, `Subject: Beispiel ${id}`, 'Date: Tue, 15 Dec 2026 10:00:00 +0000',
    ...(id ? [`Message-ID: <${id}@example.com>`] : []),
    ...(replyTo ? [`In-Reply-To: ${replyTo}`] : []),
    ...(refs ? [`References: ${refs}`] : []),
    'MIME-Version: 1.0', `Content-Type: ${type}`, '', text,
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
  const company = (website = null) => createRecord(store, 'companies', { name: 'Beispiel GmbH', website }).id;
  const application = (company_id, status = 'sent') => createRecord(store, 'applications', { company_id, status }).id;
  const contact = (company_id, email) => createRecord(store, 'contacts', { company_id, name: 'Personalteam', email });
  const thread = (id, headers) => call('GET', `${MAIL}/applications/${id}/mails`, undefined, headers);
  const unassigned = (headers) => call('GET', `${MAIL}/unassigned`, undefined, headers);
  const importEml = (raw, id, headers, mime = EML) => call('POST',
    id ? `${MAIL}/applications/${id}/import-eml` : `${MAIL}/import-eml`, raw, { 'content-type': mime, ...headers });
  return { app, call, cookies, store, account, company, application, contact, thread, unassigned, importEml };
}

test('IMAP reads only new UIDs, matches replies and unique domains, and handles UIDVALIDITY changes', async (t) => {
  let validity = 1n;
  let messages = [];
  let logouts = 0;
  let mutations = 0;
  const ranges = [];
  const mutate = () => { mutations++; };
  const ctx = await fixture(t, (account, password) => {
    assert.equal(account.address, FROM);
    assert.equal(password, PASS);
    return {
      async connect() {},
      async mailboxOpen(folder, options) {
        assert.equal(folder, 'Bewerbungen');
        assert.deepEqual(options, { readOnly: true });
        return { uidValidity: validity };
      },
      async *fetch(range, query, options) {
        assert.deepEqual(query, { uid: true, source: true });
        assert.deepEqual(options, { uid: true });
        ranges.push(range);
        const first = Number(range.split(':')[0]);
        // A server can include its last UID even when * is below the requested start.
        const last = Math.max(...messages.map((message) => message.uid));
        yield* messages.filter((message) => message.uid >= Math.min(first, last));
      },
      async logout() { logouts++; },
      messageFlagsSet: mutate, messageFlagsAdd: mutate, messageFlagsRemove: mutate,
      messageMove: mutate, messageDelete: mutate, append: mutate, expunge: mutate,
    };
  });

  const account = ctx.account();
  ctx.account({ password_sealed: null });
  const replyCompany = ctx.company('https://www.beispiel.example/karriere');
  const replyApp = ctx.application(replyCompany);
  ctx.application(replyCompany, 'rejected');
  ctx.contact(replyCompany, 'bewerbung@gmail.com');
  const contactCompany = ctx.company();
  const contactApp = ctx.application(contactCompany);
  ctx.contact(contactCompany, 'bewerbung@kontakt.example');
  const double = ctx.company('https://doppelt.example');
  ctx.application(double);
  ctx.application(double);

  ctx.store.insert('postfach_mails', {
    application_id: replyApp, direction: 'out', source: 'send', message_id: '<sent@example.com>',
    from_addr: FROM, to_addr: 'personal@beispiel.example', subject: 'Bewerbung', date: '2026-12-14T09:00:00.000Z',
  });
  messages = [
    { uid: 1, source: eml('reply', { from: 'bewerbung@doppelt.example', replyTo: '<sent@example.com>' }) },
    { uid: 2, source: eml('refs', { from: 'bewerbung@gmail.com', refs: '<sent@example.com> <other@example.com>' }) },
    { uid: 3, source: eml('company', { from: 'personal@BEISPIEL.example' }) },
    { uid: 4, source: eml('contact', { from: 'personal@kontakt.example' }) },
    { uid: 5, source: eml('freemail', { from: 'bewerbung@gmail.com' }) },
    { uid: 6, source: eml('ambiguous', { from: 'bewerbung@doppelt.example' }) },
    { uid: 7, source: eml('') },
  ];
  const fetch = () => ctx.call('POST', `${MAIL}/fetch`);
  assert.deepEqual(await Promise.all([fetch(), fetch()]), [
    { status: 200, body: { fetched: 7, assigned: 4 } },
    { status: 200, body: { fetched: 7, assigned: 4 } },
  ]);
  assert.deepEqual((await ctx.thread(replyApp)).body.map((mail) => [mail.direction, mail.matched_by]), [
    ['out', null], ['in', 'thread'], ['in', 'thread'], ['in', 'domain'],
  ]);
  assert.equal((await ctx.thread(contactApp)).body[0].matched_by, 'domain');
  assert.deepEqual((await ctx.unassigned()).body.map((mail) => mail.from), [
    'bewerbung@gmail.com', 'bewerbung@doppelt.example', 'personal@example.com',
  ]);
  assert.equal(ctx.store.get('applications', replyApp).status, 'reply');
  assert.equal(ctx.store.list('events', { application_id: replyApp, type: 'mail_in' }).length, 3);

  assert.deepEqual((await fetch()).body, { fetched: 0, assigned: 0 });
  validity = 2n;
  messages = [
    { ...messages[0], uid: 1 }, { ...messages[6], uid: 2 },
    { uid: 3, source: eml('new-epoch', { from: 'personal@beispiel.example' }) },
  ];
  assert.deepEqual((await fetch()).body, { fetched: 1, assigned: 1 });
  const { uid_validity, last_uid, last_check_at, last_error } = ctx.store.get('postfach_accounts', account.id);
  assert.deepEqual({ uid_validity, last_uid, last_error }, { uid_validity: '2', last_uid: 3, last_error: null });
  assert.ok(last_check_at);
  assert.deepEqual(ranges, ['1:*', '8:*', '1:*']);
  assert.equal(logouts, 3);
  assert.equal(mutations, 0);
});

test('a failed account does not stop the next account or leak connection errors', async (t) => {
  let broken = true;
  const logouts = [];
  const ctx = await fixture(t, (account) => ({
    async connect() {
      if (account.username === 'kaputt@example.com' && broken) throw new Error(PASS);
    },
    async mailboxOpen() { return { uidValidity: 1n, uidNext: 2 }; },
    async *fetch() { yield { uid: 1, source: eml(account.username) }; },
    async logout() { logouts.push(account.username); },
  }));
  const failed = ctx.account({ username: 'kaputt@example.com' });
  ctx.account();
  assert.deepEqual(await ctx.call('POST', `${MAIL}/fetch`), { status: 200, body: { fetched: 1, assigned: 0 } });
  const first = ctx.store.get('postfach_accounts', failed.id);
  assert.equal(first.last_error, 'mailImapConnectionFailed');
  assert.ok(first.last_check_at);
  assert.equal(first.last_uid, null);
  assert.deepEqual(logouts, ['kaputt@example.com', FROM]);

  broken = false;
  assert.deepEqual((await ctx.call('POST', `${MAIL}/fetch`)).body, { fetched: 1, assigned: 0 });
  assert.equal(ctx.store.get('postfach_accounts', failed.id).last_error, null);
});

test('the UID advances past an unreadable mail and the next fetch only asks for newer UIDs', async (t) => {
  const ranges = [];
  let uidNext = 3;
  const ctx = await fixture(t, () => ({
    async connect() {},
    async mailboxOpen() { return { uidValidity: 1n, uidNext }; },
    async *fetch(range) {
      ranges.push(range);
      if (range === '1:*') {
        yield { uid: 1, source: null };
        assert.equal(ctx.store.get('postfach_accounts', account.id).last_uid, 1);
        yield { uid: 2, source: eml('second') };
      } else {
        yield { uid: 3, source: eml('third') };
      }
    },
    async logout() {},
  }));
  const account = ctx.account();
  assert.deepEqual((await ctx.call('POST', `${MAIL}/fetch`)).body, { fetched: 1, assigned: 0 });
  assert.equal(ctx.store.get('postfach_accounts', account.id).last_uid, 2);
  assert.equal(ctx.store.get('postfach_accounts', account.id).last_error, 'mail_parse_failed');

  uidNext = 4;
  assert.deepEqual((await ctx.call('POST', `${MAIL}/fetch`)).body, { fetched: 1, assigned: 0 });
  assert.deepEqual(ranges, ['1:*', '3:*']);
  assert.equal(ctx.store.get('postfach_accounts', account.id).last_uid, 3);
  assert.equal(ctx.store.get('postfach_accounts', account.id).last_error, null);
});

test('changing the read folder during a fetch keeps the new cursor reset', async (t) => {
  const ctx = await fixture(t, () => ({
    async connect() {},
    async mailboxOpen() { return { uidValidity: 1n }; },
    async *fetch() {
      yield { uid: 1, source: eml('before-change') };
      assert.equal((await ctx.call('PATCH', `${MAIL}/accounts/${account.id}`, { read_folder: 'Neuer Ordner' })).status, 200);
      yield { uid: 2, source: eml('after-change') };
    },
    async logout() {},
  }));
  const account = ctx.account();
  assert.deepEqual((await ctx.call('POST', `${MAIL}/fetch`)).body, { fetched: 1, assigned: 0 });
  const updated = ctx.store.get('postfach_accounts', account.id);
  assert.deepEqual([updated.read_folder, updated.uid_validity, updated.last_uid], ['Neuer Ordner', null, 0]);
});

test('EML import matches automatically or records a manual assignment and preserves the raw mail', async (t) => {
  const ctx = await fixture(t);
  ctx.account();
  const id = ctx.application(ctx.company('www.beispiel.example/karriere'));
  const other = ctx.application(ctx.company());
  const html = eml('html', {
    from: 'personal@beispiel.example', type: 'multipart/alternative; boundary=x',
    text: '--x\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hallo &amp; Beispiel</p>\r\n--x--',
  });
  const incoming = await ctx.importEml(html);
  assert.equal(incoming.status, 201);
  assert.equal(incoming.body.application_id, id);
  assert.equal(incoming.body.matched_by, 'domain');
  assert.equal(incoming.body.source, 'eml');
  assert.equal(incoming.body.direction, 'in');
  assert.equal(incoming.body.text, 'Hallo & Beispiel');
  assert.equal(ctx.store.get('applications', id).status, 'reply', 'an answer to a sent application');

  const outgoing = await ctx.importEml(eml('out', { from: FROM.toUpperCase(), to: 'personal@beispiel.example' }), id);
  assert.equal(outgoing.status, 201);
  assert.equal(outgoing.body.direction, 'out');
  assert.equal(outgoing.body.matched_by, 'manual');
  assert.equal(outgoing.body.application_id, id);
  assert.equal((await ctx.thread(id)).body.length, 2);

  assert.deepEqual(await ctx.importEml(html, other), { status: 200, body: { ...incoming.body, duplicate: true } });
  assert.equal((await ctx.thread(other)).body.length, 0);
  assert.equal(ctx.store.list('events', { application_id: id, type: 'mail_in' }).length, 1);
  const [outEvent] = ctx.store.list('events', { application_id: id, type: 'mail_out' });
  assert.equal(outEvent?.text, outgoing.body.subject);
  assert.equal(ctx.store.list('files', { kind: 'mail' }).length, 2);

  const file = `/api/v1/files/${incoming.body.file_id}`;
  assert.equal((await ctx.call('PUT', `${file}/content`, eml('replacement'), { 'content-type': EML })).status, 409);
  assert.equal((await ctx.call('DELETE', file)).status, 409);
  const download = await ctx.app.inject({ url: `${MAIL}/mails/${incoming.body.id}/eml`, cookies: ctx.cookies });
  assert.equal(download.statusCode, 200);
  assert.equal(download.headers['content-type'], EML);
  assert.match(download.headers['content-disposition'], /^attachment;.*\.eml/);
  assert.deepEqual(download.rawPayload, html);
});

test('an automatic receipt is assigned but does not count as an answer', async (t) => {
  const ctx = await fixture(t);
  const id = ctx.application(ctx.company('www.automat.example'));
  const receipt = Buffer.from(eml('receipt', { from: 'noreply@automat.example' }).toString().replace('Subject:', 'Auto-Submitted: auto-replied\r\nSubject:'));
  assert.equal((await ctx.importEml(receipt)).body.application_id, id);
  const subject = Buffer.from(eml('receipt2', { from: 'jobs@automat.example' }).toString().replace('Subject: Beispiel receipt2', 'Subject: Eingangsbestätigung Ihrer Bewerbung'));
  assert.equal((await ctx.importEml(subject)).body.application_id, id);
  assert.equal(ctx.store.get('applications', id).status, 'sent');
  assert.equal(ctx.store.list('events', { application_id: id, type: 'mail_in' }).length, 2);
});

test('assigning a mail by hand turns sent into reply', async (t) => {
  const ctx = await fixture(t);
  const id = ctx.application(ctx.company());
  const { body: mail } = await ctx.importEml(eml('answer'));
  await ctx.call('POST', `${MAIL}/mails/${mail.id}/assign`, { application_id: id });
  assert.equal(ctx.store.get('applications', id).status, 'reply');
});

test('manual assignment adds one event and leaves a later status alone', async (t) => {
  const ctx = await fixture(t);
  const id = ctx.application(ctx.company(), 'interview');
  const raw = eml('manual', { text: 'ä'.repeat(60 * 1024) });
  const { body: mail } = await ctx.importEml(raw);
  assert.equal((await ctx.unassigned()).body[0].id, mail.id);
  assert.equal(Buffer.byteLength(mail.text), 100 * 1024);
  const assign = (application_id) => ctx.call('POST', `${MAIL}/mails/${mail.id}/assign`, { application_id });
  assert.equal((await assign('missing')).status, 404);
  assert.equal((await assign(id)).body.matched_by, 'manual');
  assert.equal((await assign(id)).status, 200);
  assert.equal((await ctx.unassigned()).body.length, 0);
  assert.equal((await ctx.thread(id)).body[0].id, mail.id);
  const { body: events } = await ctx.call('GET', `/api/v1/events?application_id=${id}`);
  assert.equal(events.filter((event) => event.type === 'mail_in').length, 1);
  assert.equal(ctx.store.get('applications', id).status, 'interview');
});

test('API keys can only read the allowed mail metadata', async (t) => {
  const ctx = await fixture(t);
  const id = ctx.application(ctx.company());
  const { body: mail } = await ctx.importEml(eml('private'), id);
  await ctx.importEml(eml('unassigned'));
  const { body: { key } } = await ctx.call('POST', '/api/v1/keys', { name: 'Testschlüssel' });
  const headers = { authorization: `Bearer ${key}` };
  for (const { status, body } of [await ctx.unassigned(headers), await ctx.thread(id, headers)]) {
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body[0]).sort(), META);
  }
  assert.equal((await ctx.thread(id)).body[0].text, TEXT);
  for (const path of [`${MAIL}/mails/${mail.id}/eml`, `/api/v1/files/${mail.file_id}`, `/api/v1/files/${mail.file_id}/meta`]) {
    assert.equal((await ctx.call('GET', path, undefined, headers)).status, 403);
  }
  assert.deepEqual((await ctx.call('GET', '/api/v1/files?kind=mail', undefined, headers)).body, []);
  assert.equal((await ctx.call('POST', `${MAIL}/fetch`, undefined, headers)).status, 403);
  assert.equal((await ctx.call('POST', `${MAIL}/mails/${mail.id}/assign`, { application_id: id }, headers)).status, 403);
  assert.equal((await ctx.importEml(eml('blocked'), undefined, headers)).status, 403);
  assert.equal((await ctx.importEml(eml('blocked'), id, headers)).status, 403);
});

test('EML import enforces content type and size limits', async (t) => {
  const ctx = await fixture(t);
  assert.equal((await ctx.importEml(eml('bytes'), undefined, undefined, 'application/octet-stream')).status, 415);
  assert.equal((await ctx.importEml(Buffer.from('no mail headers'))).status, 400);
  assert.equal((await ctx.importEml(Buffer.alloc(25 * 1024 * 1024 + 1))).status, 413);
  assert.equal(ctx.store.list('postfach_mails').length, 0);
});

test('all mails are listed newest first, filtered by application, and an assignment can be undone', async (t) => {
  const ctx = await fixture(t);
  const id = ctx.application(ctx.company());
  const { body: mine } = await ctx.importEml(eml('mine'), id);
  const { body: loose } = await ctx.importEml(eml('loose'));
  const all = (query = '') => ctx.call('GET', `${MAIL}/mails${query}`).then((r) => r.body.map((m) => m.id).sort());
  assert.deepEqual(await all(), [loose.id, mine.id].sort());
  assert.deepEqual(await all(`?application_id=${id}`), [mine.id]);
  assert.equal((await ctx.call('POST', `${MAIL}/mails/${mine.id}/unassign`)).body.application_id, null);
  assert.deepEqual((await ctx.unassigned()).body.map((m) => m.id).sort(), [loose.id, mine.id].sort());
  assert.deepEqual(await all(`?application_id=${id}`), []);
  assert.equal((await ctx.call('POST', `${MAIL}/mails/nope/unassign`)).status, 404);
  const { body: { key } } = await ctx.call('POST', '/api/v1/keys', { name: 'Testschlüssel' });
  assert.equal((await ctx.call('POST', `${MAIL}/mails/${mine.id}/unassign`, undefined, { authorization: `Bearer ${key}` })).status, 403);
});

test('kind of an answer: by words, no AI; deleting moves the mail to the server Trash first and keeps it when that fails', async (t) => {
  const moves = [];
  let fail = false;
  const ctx = await fixture(t, () => ({
    async connect() { if (fail) throw new Error('down'); },
    async list() { return [{ path: 'Papierkorb', specialUse: '\\Trash' }]; },
    async mailboxOpen(folder) { moves.push(['open', folder]); },
    async search(query) { moves.push(['search', query.header['message-id']]); return [7]; },
    async messageMove(uids, to) { moves.push(['move', uids, to]); return { destination: to }; },
    async logout() {},
  }));
  const id = ctx.application(ctx.company('www.kinds.example'));
  const kinds = {};
  for (const [key, subject, text] of [
    ['inv', 'Einladung zum Gespräch', 'Wir laden Sie zu einem Telefonat ein.'], ['rej', 'Ihre Bewerbung', 'Leider müssen wir Ihnen absagen.'],
    ['qst', 'Rückfrage', 'Haben Sie ein Zeugnis?'], ['con', 'Eingangsbestätigung', 'Danke.'], ['plain', 'Hallo', 'Guten Tag.']]) {
    const raw = Buffer.from(eml(key, { from: 'jobs@kinds.example', text }).toString().replace(`Beispiel ${key}`, subject));
    kinds[key] = (await ctx.importEml(raw, id)).body;
  }
  assert.deepEqual(Object.fromEntries(Object.entries(kinds).map(([k, m]) => [k, m.kind])),
    { inv: 'invitation', rej: 'rejection', qst: 'question', con: 'confirmation', plain: null });

  const account = ctx.account();
  const stored = ctx.store.insert('postfach_mails', { account_id: account.id, direction: 'in', source: 'imap', message_id: '<weg@example.com>', from_addr: 'a@kinds.example', subject: 'Weg' });
  fail = true;
  assert.equal((await ctx.call('POST', `${MAIL}/mails/${stored.id}/trash`)).status, 502);
  assert.ok(ctx.store.get('postfach_mails', stored.id), 'the mail stays when the server could not be reached');
  fail = false;
  assert.equal((await ctx.call('POST', `${MAIL}/mails/${stored.id}/trash`)).status, 204);
  assert.deepEqual(moves, [['open', 'Bewerbungen'], ['search', '<weg@example.com>'], ['move', [7], 'Papierkorb']]);
  assert.equal(ctx.store.get('postfach_mails', stored.id), undefined);
  assert.equal((await ctx.call('POST', `${MAIL}/mails/${kinds.inv.id}/trash`)).status, 204, 'a loaded .eml only leaves Jobinator, no server involved');
  const sentMail = ctx.store.insert('postfach_mails', { direction: 'out', source: 'send', subject: 'x' });
  assert.equal((await ctx.call('POST', `${MAIL}/mails/${sentMail.id}/trash`)).status, 409);
});
