// File store: bytes in <data>/files/<id>, metadata in the synced table "files".
// Photos, signature, templates, documents and attachments all live here. Every route needs a login.
import { mkdirSync, writeFileSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { createTable } from './db.js';
import { httpError } from './records.js';

const LIMIT = 50 * 1024 * 1024;
// Only these open in the browser; anything else (HTML, SVG, scripts) is a download, so an uploaded file can never run as the app.
const INLINE = new Set(['image/jpeg', 'image/png', 'application/pdf']);
// Photo and signature come only through their own browser-only routes in module stimme, raw mails through module postfach.
const PRIVATE_KINDS = new Set(['photo', 'signature', 'mail']);
export const MAPPE_KINDS = new Set(['mappe', 'mappe-part']);
// Existing studio files may already embed the photo or signature, including in their PDF exports.
export const sessionFile = (file) => PRIVATE_KINDS.has(file?.kind) || MAPPE_KINDS.has(file?.kind)
  || ['document', 'template'].includes(file?.kind);

export function createFiles(db, store, dataDir) {
  createTable(db, 'files', ['name', 'mime', 'size', 'sha256', 'kind', 'notes']);
  const dir = path.join(dataDir, 'files');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const checkFinal = (id) => {
    if (store.list('studio_mappen', { final: true }).some((m) =>
      m.file_id === id || JSON.parse(m.parts).some((part) => part.file_id === id))) throw httpError(409, 'this folder is final');
  };
  return {
    /** @param {Buffer} bytes @param {{name: string, mime: string, kind?: string}} meta */
    put(bytes, { name, mime, kind = null, notes = null }) {
      const row = store.insert('files', { name, mime, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), kind, notes });
      try {
        writeFileSync(path.join(dir, row.id), bytes, { mode: 0o600 });
      } catch (error) {
        store.remove('files', row.id); // no entry without bytes (disk full)
        throw error;
      }
      return row;
    },
    /** Replaces the bytes of a file, keeping its id (a new version of a document). */
    replace(id, bytes) {
      if (!store.get('files', id)) throw httpError(404, 'not found');
      checkFinal(id);
      const temp = path.join(dir, randomUUID() + '.part');
      try {
        writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' });
        renameSync(temp, path.join(dir, id));
      } finally {
        rmSync(temp, { force: true });
      }
      return store.update('files', id, { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    },
    meta: (id) => store.get('files', id),
    read(id) {
      if (!store.get('files', id)) throw httpError(404, 'not found');
      return readFileSync(path.join(dir, id));
    },
    list: (kind) => store.list('files', kind ? { kind } : {}),
    remove(id) {
      checkFinal(id);
      return store.remove('files', id);
    },
  };
}

export function fileRoutes(app, files) {
  const tags = ['files'];
  app.register(async (scope) => {
    scope.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: LIMIT }, (request, payload, done) => done(null, payload));
    scope.post('/api/v1/files', {
      bodyLimit: LIMIT,
      schema: { tags, summary: 'Upload a file as the raw request body', querystring: { type: 'object', required: ['name'], properties: { name: { type: 'string', minLength: 1, maxLength: 300 }, kind: { type: 'string', maxLength: 50 } } } },
    }, (request, reply) => {
      if (!Buffer.isBuffer(request.body) || !request.body.length) throw httpError(400, 'empty body');
      if (PRIVATE_KINDS.has(request.query.kind)) throw httpError(400, 'use the stimme or postfach routes for this kind');
      const mime = String(request.headers['content-type'] || 'application/octet-stream').split(';')[0];
      return reply.code(201).send(files.put(request.body, { name: request.query.name, mime, kind: request.query.kind ?? null }));
    });
  });
  app.get('/api/v1/files', { schema: { tags, querystring: { type: 'object', properties: { kind: { type: 'string' } } } } }, (request) => {
    const list = files.list(request.query.kind);
    return request.auth === 'session' ? list : list.filter((f) => !sessionFile(f));
  });
  app.get('/api/v1/files/:id/meta', { schema: { tags } }, (request) => files.meta(request.params.id) ?? Promise.reject(httpError(404, 'not found')));
  app.get('/api/v1/files/:id', { schema: { tags } }, (request, reply) => {
    const bytes = files.read(request.params.id);
    const { mime, name } = files.meta(request.params.id);
    const inline = INLINE.has(mime);
    return reply.type(inline ? mime : 'application/octet-stream')
      .header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`).send(bytes);
  });
  app.delete('/api/v1/files/:id', { schema: { tags } }, (request, reply) => {
    if (sessionFile(files.meta(request.params.id))) throw httpError(409, 'this file is managed by its module');
    files.remove(request.params.id);
    return reply.code(204).send();
  });
}
