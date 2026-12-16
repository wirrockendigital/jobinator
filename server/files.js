// File store: bytes in <data>/files/<id>, metadata in the synced table "files".
// Photos, signature, templates, documents and attachments all live here. Every route needs a login.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createTable } from './db.js';
import { httpError } from './records.js';

const LIMIT = 50 * 1024 * 1024;
// Only these open in the browser; anything else (HTML, SVG, scripts) is a download, so an uploaded file can never run as the app.
const INLINE = new Set(['image/jpeg', 'image/png', 'application/pdf']);
// Photo and signature come only through their own browser-only routes in module stimme.
const PRIVATE_KINDS = new Set(['photo', 'signature']);

export function createFiles(db, store, dataDir) {
  createTable(db, 'files', ['name', 'mime', 'size', 'sha256', 'kind', 'notes']);
  const dir = path.join(dataDir, 'files');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return {
    /** @param {Buffer} bytes @param {{name: string, mime: string, kind?: string}} meta */
    put(bytes, { name, mime, kind = null, notes = null }) {
      const row = store.insert('files', { name, mime, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), kind, notes });
      writeFileSync(path.join(dir, row.id), bytes, { mode: 0o600 });
      return row;
    },
    /** Replaces the bytes of a file, keeping its id (a new version of a document). */
    replace(id, bytes) {
      if (!store.get('files', id)) throw httpError(404, 'not found');
      writeFileSync(path.join(dir, id), bytes, { mode: 0o600 });
      return store.update('files', id, { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    },
    meta: (id) => store.get('files', id),
    read(id) {
      if (!store.get('files', id)) throw httpError(404, 'not found');
      return readFileSync(path.join(dir, id));
    },
    list: (kind) => store.list('files', kind ? { kind } : {}),
    remove: (id) => store.remove('files', id), // soft delete; bytes stay for sync and history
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
      if (PRIVATE_KINDS.has(request.query.kind)) throw httpError(400, 'use the stimme routes for photos and the signature');
      const mime = String(request.headers['content-type'] || 'application/octet-stream').split(';')[0];
      return reply.code(201).send(files.put(request.body, { name: request.query.name, mime, kind: request.query.kind ?? null }));
    });
  });
  app.get('/api/v1/files', { schema: { tags, querystring: { type: 'object', properties: { kind: { type: 'string' } } } } }, (request) => files.list(request.query.kind));
  app.get('/api/v1/files/:id/meta', { schema: { tags } }, (request) => files.meta(request.params.id) ?? Promise.reject(httpError(404, 'not found')));
  app.get('/api/v1/files/:id', { schema: { tags } }, (request, reply) => {
    const bytes = files.read(request.params.id);
    const { mime, name } = files.meta(request.params.id);
    const inline = INLINE.has(mime);
    return reply.type(inline ? mime : 'application/octet-stream')
      .header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`).send(bytes);
  });
  app.delete('/api/v1/files/:id', { schema: { tags } }, (request, reply) => {
    files.remove(request.params.id);
    return reply.code(204).send();
  });
}
