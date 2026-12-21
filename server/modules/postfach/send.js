import { resolveMx } from 'node:dns/promises';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import MailComposer from 'nodemailer/lib/mail-composer';
import { createRecord, getSettings, httpError, updateRecord } from '../../records.js';
import { createSecrets } from '../../secrets.js';
import { finalizeMappe, loudFields, staleFolder } from '../studio/index.js';
import { accountPassword, mailOf } from './connect.js';

const ACCOUNTS = 'postfach_accounts';
const MAILS = 'postfach_mails';
const SENT = new Set(['send', 'self', 'portal']); // outgoing rows that count as "applied"
const PRE_SEND = new Set(['new', 'interesting', 'in_progress', 'ready']);
const human = { config: { sessionOnly: true } };
const str = (maxLength, minLength = 0) => ({ type: 'string', maxLength, minLength });
const email = { ...str(254, 1), format: 'email' };
const port = { type: 'integer', minimum: 1, maximum: 65535 };
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const accountFields = {
  address: email, display_name: str(200), username: str(500, 1), password: str(4096),
  smtp_host: str(253, 1), smtp_port: port, imap_host: str(253, 1), imap_port: port,
  read_folder: str(500, 1), sent_folder: { ...str(500), type: ['string', 'null'] },
};
const manualFields = { mappe_id: str(64, 1), to: email, subject: str(998), portal: { type: 'boolean' } };

const providers = [
  [['icloud.com', 'me.com', 'mac.com'], ['icloud.com'], 'imap.mail.me.com', 'smtp.mail.me.com'],
  [['gmail.com', 'googlemail.com'], ['google.com', 'googlemail.com'], 'imap.gmail.com', 'smtp.gmail.com'],
  [['gmx.de', 'gmx.net'], ['gmx.de', 'gmx.net'], 'imap.gmx.net', 'mail.gmx.net'],
  [['web.de'], ['web.de'], 'imap.web.de', 'smtp.web.de'],
  [['ionos.de', 'ionos.com', '1und1.de'], ['ionos.de', 'ionos.com', 'kundenserver.de', 'perfora.net'], 'imap.ionos.de', 'smtp.ionos.de'],
  [['strato.de', 'strato.com'], ['strato.de', 'strato.com', 'rzone.de'], 'imap.strato.de', 'smtp.strato.de'],
  [['hostinger.de', 'hostinger.com'], ['hostinger.com', 'hostinger.io'], 'imap.hostinger.com', 'smtp.hostinger.com'],
];

async function preset(address) {
  const domain = address.split('@').at(-1).toLowerCase();
  let provider = providers.find(([domains]) => domains.includes(domain));
  if (!provider) {
    const records = await resolveMx(domain).catch(() => []);
    for (const { exchange } of records.sort((a, b) => a.priority - b.priority)) {
      const host = exchange.toLowerCase().replace(/\.$/, '');
      provider = providers.find(([, mx]) => mx.some((suffix) => host === suffix || host.endsWith(`.${suffix}`)));
      if (provider) break;
    }
  }
  // found: false means the hosts are only a guess, so a failed connection most likely means "server not found"
  return { imap_host: provider?.[2] ?? `mail.${domain}`, imap_port: 993, smtp_host: provider?.[3] ?? `mail.${domain}`, smtp_port: 587, found: Boolean(provider) };
}

function accountView({ password_sealed, ...account }) {
  return { ...account, has_password: Boolean(password_sealed) };
}

export function sendRoutes(app, ctx) {
  const { store, files, dataDir, modules } = ctx;
  const { smtp, imap } = mailOf(ctx);
  const sending = new Set();

  function get(table, id) {
    const row = store.get(table, id);
    if (!row) throw httpError(404, 'not found');
    return row;
  }

  const alreadySent = (id) => store.list(MAILS, { application_id: id, direction: 'out' })
    .some(({ source }) => SENT.has(source));
  const inStudio = () => getSettings(store, modules).modules.studio;
  function applicationMappe(id, applicationId) {
    if (!inStudio()) throw httpError(404, 'module_disabled');
    const mappe = get('studio_mappen', id);
    if (mappe.application_id !== applicationId) throw httpError(404, 'not found');
    return mappe;
  }

  function accountChanges({ password, ...fields }) {
    if (password) fields.password_sealed = createSecrets(dataDir).seal(Buffer.from(password)).toString('base64');
    if (fields.sent_folder === '') fields.sent_folder = null;
    return fields;
  }

  // the name on the mail: the one set at the account, else the name from "Ich" (the module may be off)
  const profileName = () => { try { return store.list('stimme_profile')[0]?.name ?? ''; } catch { return ''; } };
  const sender = (account) => ({ name: account.display_name || profileName(), address: account.address });
  async function sendMail(account, message) {
    try {
      await smtp(account, accountPassword(ctx, account)).sendMail(message);
      return true;
    } catch {
      // Server replies may contain credentials. Keep a fixed error code only.
      store.update(ACCOUNTS, account.id, { last_error: 'smtp_failed' });
      return false;
    }
  }

  /** Puts a copy into the Sent folder. Gives an error code, never the server's text. */
  async function appendSent(account, raw) {
    let client;
    try {
      client = imap(account, accountPassword(ctx, account));
      client.on?.('error', () => {}); // ImapFlow also reports command failures through their promises.
      await client.connect();
      try {
        const folder = account.sent_folder || (await client.list()).find((entry) => entry.specialUse === '\\Sent')?.path || 'Sent';
        return await client.append(folder, raw, ['\\Seen']) === false ? 'imap_append_failed' : null;
      } finally {
        await client.logout();
      }
    } catch {
      client?.close?.();
      return 'imap_append_failed';
    }
  }

  function recordSent(id, fields) {
    return store.tx(() => {
      const mail = store.insert(MAILS, { application_id: id, direction: 'out', ...fields });
      const application = store.get('applications', id);
      if (application) {
        if (PRE_SEND.has(application.status)) updateRecord(store, 'applications', id, { status: 'sent' });
        createRecord(store, 'events', {
          application_id: id, ...(fields.source === 'portal' ? { type: 'mail_portal', text: fields.subject ?? null }
            : { type: fields.source === 'self' ? 'mail_self' : 'mail_out', text: fields.subject ?? null }),
        });
      }
      return mail;
    });
  }

  app.get('/accounts', () => store.list(ACCOUNTS).map(accountView));
  app.get('/accounts/preset', { schema: { querystring: object({ address: email }, ['address']) } }, (request) => preset(request.query.address));
  app.post('/accounts', {
    ...human, schema: { body: object(accountFields, ['address', 'smtp_host', 'smtp_port', 'imap_host', 'imap_port']) },
  }, (request, reply) => {
    const account = store.insert(ACCOUNTS, {
      username: request.body.address, read_folder: 'INBOX', sent_folder: null, ...accountChanges(request.body),
    });
    return reply.code(201).send(accountView(account));
  });
  app.patch('/accounts/:id', { ...human, schema: { body: object(accountFields) } }, (request) => {
    const account = get(ACCOUNTS, request.params.id);
    const changes = accountChanges(request.body);
    if (changes.read_folder !== undefined && changes.read_folder !== account.read_folder) {
      Object.assign(changes, { uid_validity: null, last_uid: 0 });
    }
    return accountView(store.update(ACCOUNTS, account.id, changes));
  });
  app.delete('/accounts/:id', human, (request, reply) => {
    store.tx(() => {
      const account = get(ACCOUNTS, request.params.id);
      store.update(ACCOUNTS, account.id, { password_sealed: null });
      store.remove(ACCOUNTS, account.id);
    });
    return reply.code(204).send();
  });
  app.post('/accounts/:id/test', human, async (request, reply) => {
    const account = get(ACCOUNTS, request.params.id);
    if (!account.password_sealed) {
      store.update(ACCOUNTS, account.id, { last_error: 'mail_password_missing' });
      return reply.code(409).send({ error: 'mail_password_missing' });
    }
    const ok = await sendMail(account, {
      from: sender(account), to: account.address, subject: 'Jobinator Testmail', text: 'Jobinator SMTP test.',
    });
    if (!ok) return reply.code(502).send({ error: 'smtp_failed' });
    store.update(ACCOUNTS, account.id, { last_error: null });
    return { ok: true };
  });

  app.get('/applications/:id/draft', human, (request) => {
    const application = get('applications', request.params.id);
    const contact = store.list('contacts', { company_id: application.company_id }).find((row) => row.email?.trim());
    const job = application.job_id && store.get('jobs', application.job_id);
    const mappe = inStudio() && store.list('studio_mappen', { application_id: application.id }).at(-1);
    const file = mappe && files.meta(mappe.file_id);
    const account = store.list(ACCOUNTS)[0];
    return {
      to: contact?.email.trim() ?? '', subject: job ? `Bewerbung als ${job.title}` : 'Bewerbung', text: '',
      account: account ? accountView(account) : null,
      mappe: file ? { id: mappe.id, file_id: file.id, name: file.name, final: Boolean(mappe.final), missing: loudFields(store, JSON.parse(mappe.missing ?? '[]')) } : null,
      already_sent: alreadySent(application.id),
      sent: store.list(MAILS, { application_id: application.id, direction: 'out' }).filter((m) => SENT.has(m.source)).at(-1) ?? null,
    };
  });

  app.post('/applications/:id/send', {
    ...human,
    schema: {
      body: object({
        ...manualFields, account_id: str(64, 1), cc: email, subject: str(998, 1), text: str(20000), again: { type: 'boolean' }, offline_ok: { type: 'boolean' },
      }, ['account_id', 'to', 'subject', 'text', 'mappe_id']),
    },
  }, async (request, reply) => {
    const { id } = request.params;
    const { account_id, to, cc, subject, text, mappe_id, again, offline_ok } = request.body;
    // a paired device first learns whether it was already sent elsewhere
    try {
      await ctx.sync();
    } catch {
      if (!offline_ok) return reply.code(409).send({ error: 'sync failed' });
    }
    get('applications', id);
    if (sending.has(id)) return reply.code(409).send({ error: 'mail_sending' });
    if (!again && alreadySent(id)) return reply.code(409).send({ error: 'already_sent' });
    const account = get(ACCOUNTS, account_id);
    if (!account.password_sealed) return reply.code(409).send({ error: 'mail_password_missing' });
    const mappe = applicationMappe(mappe_id, id);
    if (staleFolder(mappe)) return reply.code(409).send({ error: 'mail_mappe_incomplete' });
    const attachment = { filename: files.meta(mappe.file_id)?.name, content: files.read(mappe.file_id), contentType: 'application/pdf' };
    finalizeMappe(store, mappe.id, id);

    sending.add(id);
    try {
      const date = new Date();
      const message = new MailComposer({ from: sender(account), to, cc, subject, text, date, attachments: [attachment] }).compile();
      const raw = await message.build();
      const file = files.put(raw, { name: 'mail.eml', mime: 'message/rfc822', kind: 'mail' });
      const ok = await sendMail(account, { envelope: message.getEnvelope(), raw });
      if (!ok) {
        if (!mappe.final) store.update('studio_mappen', mappe.id, { final: false });
        files.remove(file.id);
        rmSync(join(dataDir, 'files', file.id), { force: true });
        return reply.code(502).send({ error: 'smtp_failed' });
      }
      const mail = recordSent(id, {
        account_id, source: 'send', message_id: message.messageId(), from_addr: account.address,
        to_addr: to, subject, date: date.toISOString(), text, file_id: file.id, mappe_id,
      });

      const last_error = await appendSent(account, raw);
      store.update(ACCOUNTS, account.id, { last_error });
      ctx.sync().catch(() => {}); // tell the hub soon that this one is sent
      return reply.code(201).send({ id: mail.id, last_error });
    } finally {
      sending.delete(id);
    }
  });

  // --- drafts: a reply or a thank-you mail. A draft is a mail row (source "draft"); only a person sends it, and it never counts as "applied".
  const draftFields = { to: { ...str(254), format: 'email' }, subject: str(998), text: str(20000) };
  const draft = (id) => {
    const mail = get(MAILS, id);
    if (mail.source !== 'draft') throw httpError(404, 'not found');
    return mail;
  };
  app.post('/applications/:id/drafts', { ...human, schema: { body: object(draftFields) } }, (request, reply) => {
    get('applications', request.params.id);
    const { to, subject = '', text = '' } = request.body;
    return reply.code(201).send(store.insert(MAILS, {
      application_id: request.params.id, direction: 'out', source: 'draft', to_addr: to ?? null, subject, text, date: new Date().toISOString(),
      account_id: store.list(ACCOUNTS)[0]?.id ?? null,
    }));
  });
  // the answer to a received mail: to the sender, "Re: …", in the same thread; asking again gives the draft already there
  app.post('/mails/:id/reply', human, (request, reply) => {
    const mail = get(MAILS, request.params.id);
    if (mail.direction !== 'in' || !mail.from_addr) throw httpError(409, 'nothing to reply to');
    const open = mail.message_id && store.list(MAILS, { source: 'draft', in_reply_to: mail.message_id })[0];
    if (open) return open;
    const refs = [...JSON.parse(mail.refs ?? '[]'), mail.message_id].filter(Boolean);
    const subject = mail.subject ?? '';
    return reply.code(201).send(store.insert(MAILS, {
      application_id: mail.application_id, direction: 'out', source: 'draft', to_addr: mail.from_addr, text: '',
      subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`.trim(), date: new Date().toISOString(),
      in_reply_to: mail.message_id, refs: JSON.stringify(refs), account_id: mail.account_id ?? store.list(ACCOUNTS)[0]?.id ?? null,
    }));
  });
  app.patch('/drafts/:id', { ...human, schema: { body: object(draftFields) } }, (request) => {
    const { to, ...rest } = request.body;
    return store.update(MAILS, draft(request.params.id).id, { ...rest, ...(to !== undefined && { to_addr: to }) });
  });
  app.delete('/drafts/:id', human, (request, reply) => {
    store.remove(MAILS, draft(request.params.id).id);
    return reply.code(204).send();
  });
  app.post('/drafts/:id/send', { ...human, schema: { body: object({ offline_ok: { type: 'boolean' } }) } }, async (request, reply) => {
    const mail = draft(request.params.id);
    try {
      await ctx.sync();
    } catch {
      if (!request.body?.offline_ok) return reply.code(409).send({ error: 'sync failed' });
    }
    if (!mail.to_addr || !mail.subject || !mail.text?.trim()) return reply.code(400).send({ error: 'draft_incomplete' });
    const account = mail.account_id && store.get(ACCOUNTS, mail.account_id);
    if (!account?.password_sealed) return reply.code(409).send({ error: 'mail_password_missing' });
    if (sending.has(mail.id)) return reply.code(409).send({ error: 'mail_sending' });
    sending.add(mail.id);
    try {
      const date = new Date();
      const message = new MailComposer({
        from: sender(account), to: mail.to_addr, subject: mail.subject, text: mail.text, date,
        inReplyTo: mail.in_reply_to || undefined, references: JSON.parse(mail.refs ?? '[]'),
      }).compile();
      const raw = await message.build();
      if (!await sendMail(account, { envelope: message.getEnvelope(), raw })) return reply.code(502).send({ error: 'smtp_failed' });
      const file = files.put(raw, { name: 'mail.eml', mime: 'message/rfc822', kind: 'mail' });
      const sent = store.tx(() => {
        const row = store.update(MAILS, mail.id, { source: 'reply', message_id: message.messageId(), from_addr: account.address, date: date.toISOString(), file_id: file.id });
        if (mail.application_id) createRecord(store, 'events', { application_id: mail.application_id, type: 'mail_out', text: mail.subject });
        return row;
      });
      const last_error = await appendSent(account, raw);
      store.update(ACCOUNTS, account.id, { last_error });
      ctx.sync().catch(() => {});
      return reply.code(201).send({ id: sent.id, last_error });
    } finally {
      sending.delete(mail.id);
    }
  });

  app.post('/applications/:id/sent-manually', {
    ...human, schema: { body: object(manualFields, ['mappe_id']) },
  }, (request, reply) => {
    const { id } = request.params;
    const { mappe_id, to, subject, portal } = request.body;
    get('applications', id);
    if (sending.has(id)) return reply.code(409).send({ error: 'mail_sending' });
    if (alreadySent(id)) return reply.code(409).send({ error: 'already_sent' });
    const mappe = applicationMappe(mappe_id, id);
    const mail = store.tx(() => {
      finalizeMappe(store, mappe.id, id);
      return recordSent(id, { source: portal ? 'portal' : 'self', to_addr: to, subject, date: new Date().toISOString(), mappe_id });
    });
    return reply.code(201).send({ id: mail.id });
  });
}
