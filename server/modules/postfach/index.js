// Module "postfach": mail for applications. The fixed lines are in the plan ("Mail: feste Linien und drei Wege"):
// way A, one address only for applications (the app reads and sends there); way C, no mail access
// (send yourself, drop replies in as .eml). Only a human sends; the AI never sees passwords; mail text is data.
import { createTable } from '../../db.js';
import { sendRoutes } from './send.js';
import { readRoutes } from './read.js';

export const id = 'postfach';

export function migrate(db) {
  // password_sealed: secrets.seal() as base64, never in a response or the change log (db.js SECRET)
  createTable(db, 'postfach_accounts', ['address', 'display_name', 'username', 'password_sealed', 'smtp_host', 'smtp_port',
    'imap_host', 'imap_port', 'read_folder', 'sent_folder', 'uid_validity', 'last_uid', 'last_check_at', 'last_error']);
  // direction: in | out. source: imap | eml | send | self (way C: sent by the user outside the app) | portal (applied in a job portal).
  // Another folder starts from the beginning, also when the change arrives by sync (module abgleich).
  db.exec(`CREATE TRIGGER IF NOT EXISTS postfach_folder AFTER UPDATE OF read_folder ON postfach_accounts
    WHEN old.read_folder IS NOT new.read_folder
    BEGIN UPDATE postfach_accounts SET uid_validity = NULL, last_uid = 0 WHERE id = new.id; END`);
  // matched_by: thread | domain | manual | null (not assigned yet). The raw message lies in the file store (file_id, kind 'mail').
  createTable(db, 'postfach_mails', ['application_id', 'account_id', 'direction', 'source', 'matched_by', 'message_id',
    'in_reply_to', 'refs', 'from_addr', 'to_addr', 'subject', 'date', 'text', 'file_id', 'mappe_id']);
}

export function routes(app, ctx) {
  sendRoutes(app, ctx);
  readRoutes(app, ctx);
}
