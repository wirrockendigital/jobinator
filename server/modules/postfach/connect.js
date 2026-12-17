// Mail connections for way A. Tests replace both through buildApp({ mail: { smtp, imap } }).
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { createSecrets } from '../../secrets.js';

/** The account password, only for opening a connection: never into a response, a log or the AI. */
export function accountPassword(ctx, account) {
  return createSecrets(ctx.dataDir).open(Buffer.from(account.password_sealed, 'base64')).toString('utf8');
}

export const defaultMail = {
  /** A nodemailer transport for the account (STARTTLS on 587, TLS on 465). */
  smtp: (account, pass) => nodemailer.createTransport({
    host: account.smtp_host, port: Number(account.smtp_port), secure: Number(account.smtp_port) === 465,
    requireTLS: Number(account.smtp_port) !== 465, auth: { user: account.username, pass },
  }),
  /** An ImapFlow client for the account, not yet connected. */
  imap: (account, pass) => new ImapFlow({
    host: account.imap_host, port: Number(account.imap_port), secure: true, auth: { user: account.username, pass }, logger: false,
  }),
};

/** ctx.mail with what the tests did not replace. */
export const mailOf = (ctx) => ({ ...defaultMail, ...ctx.mail });
