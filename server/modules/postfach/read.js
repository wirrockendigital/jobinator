import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { domainToASCII } from 'node:url';
import { simpleParser } from 'mailparser';
import { CLOSED } from '../../entities.js';
import { getSettings, httpError, updateRecord } from '../../records.js';
import { accountPassword, mailOf } from './connect.js';
import { suggestions } from './suggest.js';

const EML = 'message/rfc822';
const MAILS = 'postfach_mails';
const ACCOUNTS = 'postfach_accounts';
const TEXT_LIMIT = 100 * 1024;
const PARSE_OPTIONS = { skipImageLinks: true, skipTextToHtml: true };

const FREEMAIL = new Set([
  'gmail.com', 'googlemail.com', 'gmx.net', 'web.de', 'icloud.com', 'me.com', 'mac.com',
  'msn.com', 'ymail.com', 'rocketmail.com', 't-online.de', 'magenta.de', 'freenet.de',
  'arcor.de', 'vodafone.de', 'online.de', 'bluewin.ch', 'sunrise.ch',
  'aol.com', 'aol.de', 'mail.de', 'mail.com', 'email.de', 'proton.me', 'protonmail.com',
  'protonmail.ch', 'pm.me', 'tuta.com', 'tuta.io', 'tutanota.com', 'fastmail.com',
  'posteo.de', 'mailbox.org', 'hey.com', 'zoho.com', 'zohomail.eu', 'yandex.ru', 'yandex.com', 'mail.ru',
]);
const isFreemail = (domain) => FREEMAIL.has(domain)
  || /^(gmx|yahoo|hotmail|outlook|live)\.(com|net|de|at|ch|fr|it|es|co\.uk|co\.jp|com\.au|ca|nl|be|com\.br|com\.mx)$/.test(domain);

const domainOf = (address) => address?.includes('@') ? domainToASCII(address.split('@').at(-1).trim().replace(/\.$/, '')) : '';
function websiteDomain(website) {
  try {
    const url = new URL(website.includes('://') ? website : `https://${website}`);
    return url.hostname.replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return '';
  }
}

function application(store, id) {
  const row = store.get('applications', id);
  if (!row) throw httpError(404, 'application not found');
  return row;
}

// RFC 3834 and common vendor headers, plus subjects of receipts that are no real answer
const AUTO_SUBJECT = /eingangsbestätigung|automatische antwort|abwesenheit|out of office|auto(matic)?[- ]?reply|ihre bewerbung (ist )?(bei uns )?eingegangen/i;
export function isAutoReply(headers, subject) {
  const auto = headers.get('auto-submitted');
  if (auto && String(auto).toLowerCase() !== 'no') return true;
  if (headers.has('x-autoreply') || headers.has('x-autorespond')) return true;
  if (/^(auto_reply|bulk|junk)$/i.test(String(headers.get('precedence') ?? '').trim())) return true;
  return AUTO_SUBJECT.test(subject ?? '');
}

// What kind of answer a mail is, by words alone (no AI, nothing is sent anywhere). The first rule that fits wins.
const KIND_RULES = [
  ['confirmation', AUTO_SUBJECT],
  ['rejection', /absage|leider (müssen|können|haben)|nicht berücksichtigen|nicht weiter(verfolgen|führen)|(für )?(einen )?anderen? (bewerber|kandidat)/i],
  ['invitation', /einladung|laden (sie|wir sie).{0,30}ein|vorstellungsgespräch|kennenlerngespräch|telefonat|interview|terminvorschlag/i],
  ['question', /rückfrage|\?/],
];
export const mailKind = ({ direction, subject, text }) => (direction === 'out' ? null
  : KIND_RULES.find(([, re]) => re.test(subject ?? '') || (re !== AUTO_SUBJECT && re.test(text ?? '')))?.[0] ?? null);

function mailEvent(store, mail, auto = false) {
  store.insert('events', {
    application_id: mail.application_id, at: new Date().toISOString(),
    type: mail.direction === 'out' ? 'mail_out' : 'mail_in', text: mail.subject,
  });
  // an answer to a sent application; only this step, so later stages are never touched
  if (!auto && mail.direction === 'in' && store.get('applications', mail.application_id)?.status === 'sent') {
    updateRecord(store, 'applications', mail.application_id, { status: 'reply' });
  }
}

function match(store, { in_reply_to, refs, from_addr }) {
  for (const id of [in_reply_to, ...refs.toReversed()]) {
    if (!id) continue;
    const original = store.list(MAILS, { message_id: id })
      .find((mail) => mail.application_id && store.get('applications', mail.application_id));
    if (original) return { application_id: original.application_id, matched_by: 'thread' };
  }

  const domain = domainOf(from_addr);
  if (!domain || isFreemail(domain)) return {};
  const companies = new Set(store.list('companies')
    .filter((company) => company.website && websiteDomain(company.website) === domain).map((company) => company.id));
  for (const contact of store.list('contacts')) {
    if (domainOf(contact.email) === domain) companies.add(contact.company_id);
  }
  const matches = store.list('applications').filter((row) => companies.has(row.company_id) && !CLOSED.includes(row.status));
  return matches.length === 1 ? { application_id: matches[0].id, matched_by: 'domain' } : {};
}

async function saveMail(ctx, raw, { source, accountId, applicationId }) {
  const { store, files } = ctx;
  if (!Buffer.isBuffer(raw) || !raw.length) throw httpError(400, 'empty mail');
  const parsed = await simpleParser(raw, PARSE_OPTIONS);
  if (source === 'eml' && !parsed.headers.size) throw httpError(400, 'invalid mail');
  const refs = [].concat(parsed.references ?? []);
  const from = parsed.from?.value[0]?.address ?? null;
  let text = parsed.text;
  if (!text && parsed.html) {
    // Mailparser only converts some HTML parts automatically. Convert the extracted HTML as a single part.
    const htmlOnly = 'Content-Type: text/html; charset=utf-8\r\n\r\n' + parsed.html.slice(0, 1024 * 1024);
    text = (await simpleParser(htmlOnly, PARSE_OPTIONS)).text;
  }

  let file;
  let result;
  try {
    result = store.tx(() => {
      if (applicationId) application(store, applicationId);
      const messageId = parsed.messageId || null;
      const duplicate = messageId
        ? store.list(MAILS, { message_id: messageId })[0]
        : store.list('files', { kind: 'mail', sha256: createHash('sha256').update(raw).digest('hex') })
          .map(({ id }) => store.list(MAILS, { file_id: id })[0]).find(Boolean);
      if (duplicate) return { mail: duplicate, created: false };

      const own = source === 'eml' && from && store.list(ACCOUNTS).find((row) => row.address?.toLowerCase() === from.toLowerCase());
      const assigned = applicationId ? { application_id: applicationId, matched_by: 'manual' }
        : match(store, { in_reply_to: parsed.inReplyTo, refs, from_addr: from });
      const bytes = Buffer.from((text ?? '').slice(0, TEXT_LIMIT));
      file = files.put(raw, { name: 'mail.eml', mime: EML, kind: 'mail' });
      const mail = store.insert(MAILS, {
        ...assigned, account_id: accountId ?? own?.id, direction: own ? 'out' : 'in', source,
        message_id: messageId, in_reply_to: parsed.inReplyTo, refs: JSON.stringify(refs),
        from_addr: from, to_addr: [].concat(parsed.to ?? []).map((to) => to.text).join(', ') || null,
        subject: parsed.subject, date: parsed.date?.toISOString() ?? new Date().toISOString(),
        text: new TextDecoder().decode(bytes.subarray(0, TEXT_LIMIT), { stream: true }), file_id: file.id,
      });
      if (mail.application_id) mailEvent(store, mail, isAutoReply(parsed.headers, parsed.subject));
      return { mail, created: true };
    });
  } catch (error) {
    // The transaction rolls back metadata, but the file store has already written the bytes.
    if (file) rmSync(join(ctx.dataDir, 'files', file.id), { force: true });
    throw error;
  }
  // A new incoming mail no application claimed: other modules may take it (module quellen reads job alerts).
  // claim(by) keeps it out of "Nicht zugeordnet". Listeners must not throw (the mail is saved already).
  if (result.created && result.mail.direction === 'in' && !result.mail.application_id) {
    ctx.bus.emit('mail.received', { mail: result.mail, raw, claim: (by) => store.update(MAILS, result.mail.id, { matched_by: by }) });
  }
  return result;
}

export async function fetchAccount(ctx, account) {
  const { db, store } = ctx;
  // what was read stays on this instance: written past the change log, so it never syncs or conflicts
  const remember = (patch) => db.prepare(`UPDATE ${ACCOUNTS} SET ${Object.keys(patch).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .run(...Object.values(patch), account.id);
  const counts = { fetched: 0, assigned: 0 };
  const sameFolder = () => store.get(ACCOUNTS, account.id)?.read_folder === account.read_folder;
  let client;
  let lastError = null;
  let phase = 'mailImapConnectionFailed';
  try {
    client = mailOf(ctx).imap(account, accountPassword(ctx, account));
    client.on?.('error', () => {}); // ImapFlow also reports command failures through their promises.
    await client.connect();
    phase = 'mailImapFolderFailed';
    const mailbox = await client.mailboxOpen(account.read_folder || 'INBOX', { readOnly: true });
    if (!sameFolder()) return counts;
    const validity = String(mailbox.uidValidity);
    let lastUid = Number(account.last_uid) || 0;
    if (validity !== String(account.uid_validity)) {
      lastUid = 0;
      remember({ uid_validity: validity, last_uid: 0 });
    }
    phase = 'mailFetchFailed';
    let highestUid = lastUid;
    if (mailbox.uidNext == null || mailbox.uidNext > lastUid + 1) {
      // ImapFlow translates source:true to BODY.PEEK[], leaving the Seen flag alone.
      for await (const { uid, source } of client.fetch(`${lastUid + 1}:*`, { uid: true, source: true }, { uid: true })) {
        if (!sameFolder()) break;
        if (uid <= lastUid) continue; // An IMAP range ending in * can also run backwards.
        try {
          const { mail, created } = await saveMail(ctx, source, { source: 'imap', accountId: account.id });
          if (created) {
            counts.fetched++;
            if (mail.application_id) counts.assigned++;
          }
        } catch {
          lastError = 'mail_parse_failed';
        }
        if (!sameFolder()) break;
        highestUid = Math.max(highestUid, uid);
        remember({ last_uid: highestUid });
      }
    }
  } catch {
    lastError ??= phase;
  } finally {
    if (client) {
      try { await client.logout(); }
      catch {
        client.close?.();
        lastError ??= 'mailImapLogoutFailed';
      }
    }
    if (sameFolder()) remember({ last_check_at: new Date().toISOString(), last_error: lastError });
  }
  return counts;
}

function mailView(mail, auth) {
  const { from_addr: from, to_addr: to, subject, date, application_id, matched_by, direction } = mail;
  const meta = { from, to, subject, date, application_id, matched_by, direction };
  return auth === 'session' ? { ...meta, id: mail.id, text: mail.text, file_id: mail.file_id, source: mail.source, kind: mailKind(mail) } : meta;
}

export function readRoutes(app, ctx) {
  const { store, files } = ctx;
  const schema = { tags: ['postfach'] };
  const human = { config: { sessionOnly: true }, schema };
  const mails = (id, auth) => store.list(MAILS, { application_id: id })
    .sort((a, b) => Date.parse(a.date ?? a.created_at) - Date.parse(b.date ?? b.created_at))
    .map((mail) => mailView(mail, auth));

  async function fetchAll() {
    const result = { fetched: 0, assigned: 0 };
    if (getSettings(store, ctx.modules).modules.postfach) {
      for (const account of store.list(ACCOUNTS)) {
        if (!account.password_sealed || !account.imap_host) continue;
        const { fetched, assigned } = await fetchAccount(ctx, account);
        result.fetched += fetched;
        result.assigned += assigned;
      }
    }
    return result;
  }

  let pending;
  const fetchNow = () => pending ??= fetchAll().finally(() => { pending = undefined; });
  if (!ctx.mail) {
    const timer = setInterval(() => {
      if (ctx.primary()) fetchNow().catch(() => app.log.error('Postfach polling failed'));
    }, 5 * 60 * 1000).unref();
    app.addHook('onClose', async () => {
      clearInterval(timer);
      await pending;
    });
  }

  const getMail = (id) => {
    const mail = store.get(MAILS, id);
    if (!mail) throw httpError(404, 'mail not found');
    return mail;
  };

  app.post('/fetch', human, fetchNow);
  app.get('/applications/:id/mails', { schema }, (request) => {
    application(store, request.params.id);
    return mails(request.params.id, request.auth);
  });
  app.get('/unassigned', { schema }, (request) => mails(null, request.auth).filter((mail) => !mail.matched_by));
  // every mail, newest first; ?application_id= keeps one application's. Mails a module claimed without an application are left out.
  app.get('/mails', {
    schema: { ...schema, summary: 'All mails, newest first', querystring: { type: 'object', properties: { application_id: { type: 'string', maxLength: 64 } } } },
  }, (request) => store.list(MAILS)
    .filter((mail) => (request.query.application_id ? mail.application_id === request.query.application_id : mail.application_id || !mail.matched_by))
    .sort((a, b) => Date.parse(b.date ?? b.created_at) - Date.parse(a.date ?? a.created_at))
    .map((mail) => mailView(mail, request.auth)));
  app.get('/mails/:id/eml', human, (request, reply) => {
    const mail = getMail(request.params.id);
    if (!mail.file_id) throw httpError(404, 'EML not found');
    return reply.type(EML).header('content-disposition', 'attachment; filename="mail.eml"').send(files.read(mail.file_id));
  });
  app.post('/mails/:id/assign', {
    ...human,
    schema: { ...schema, body: {
      type: 'object', additionalProperties: false, required: ['application_id'],
      properties: { application_id: { type: 'string', minLength: 1, maxLength: 64 } },
    } },
  }, (request) => store.tx(() => {
    const mail = getMail(request.params.id);
    const id = request.body.application_id;
    application(store, id);
    const updated = store.update(MAILS, mail.id, { application_id: id, matched_by: 'manual' });
    if (mail.application_id !== id) mailEvent(store, updated);
    return mailView(updated, request.auth);
  }));

  // undo an assignment: the mail is "not assigned" again (its history entry stays)
  app.post('/mails/:id/unassign', human, (request) => mailView(store.update(MAILS, getMail(request.params.id).id, { application_id: null, matched_by: null }), request.auth));

  // Task suggestions from the mail's kind: proposals only, nothing is saved or done here.
  app.get('/mails/:id/suggestions', human, (request) => {
    const mail = getMail(request.params.id);
    const application = mail.application_id && store.get('applications', mail.application_id);
    const company = application && store.get('companies', application.company_id);
    return suggestions(mail, company?.name ?? null);
  });

  // Delete a received mail: it goes to the Trash folder on the mail server too (found by its Message-ID), then it leaves Jobinator (soft-deleted).
  // When the server cannot be reached the mail stays, so the two never disagree. A mail without account (a loaded .eml) only leaves Jobinator.
  app.post('/mails/:id/trash', human, async (request, reply) => {
    const mail = getMail(request.params.id);
    if (mail.direction !== 'in') throw httpError(409, 'only a received mail can be deleted');
    const account = mail.account_id && store.get(ACCOUNTS, mail.account_id);
    if (account && mail.message_id && mail.source === 'imap') {
      if (!account.password_sealed) return reply.code(409).send({ error: 'mail_password_missing' });
      let client;
      try {
        client = mailOf(ctx).imap(account, accountPassword(ctx, account));
        client.on?.('error', () => {});
        await client.connect();
        const trash = (await client.list()).find((entry) => entry.specialUse === '\\Trash')?.path || 'Trash';
        await client.mailboxOpen(account.read_folder || 'INBOX');
        const uids = await client.search({ header: { 'message-id': mail.message_id } }, { uid: true });
        if (uids?.length && !await client.messageMove(uids, trash, { uid: true })) throw new Error('move failed');
        await client.logout();
      } catch {
        client?.close?.();
        return reply.code(502).send({ error: 'imap_trash_failed' });
      }
    }
    store.remove(MAILS, mail.id);
    return reply.code(204).send();
  });

  app.addContentTypeParser(EML, { parseAs: 'buffer' }, (request, payload, done) => done(null, payload));
  const options = { ...human, bodyLimit: 25 * 1024 * 1024, schema: { ...schema, consumes: [EML] } };
  const importEml = async (request, reply) => {
    const { mail, created } = await saveMail(ctx, request.body, { source: 'eml', applicationId: request.params.id });
    return reply.code(created ? 201 : 200).send({ ...mailView(mail, request.auth), duplicate: !created });
  };
  app.post('/applications/:id/import-eml', options, importEml);
  app.post('/import-eml', options, importEml);
}
