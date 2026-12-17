// Replacing the bytes of a stored file (the editor saving a document). Login required like all of /api.
import { httpError } from './records.js';
import { MAPPE_KINDS } from './files.js';
import { check } from './modules/studio/docx.js';

const LIMIT = 50 * 1024 * 1024;

export function fileContentRoutes(app, { db, files }) {
  // Documents of the studio module keep every version: never overwritten here, the answer says where to post.
  const versioned = (fileId) => db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'studio_documents'").get()
    && db.prepare('SELECT application_id, doc_type FROM studio_documents WHERE file_id = ? AND deleted_at IS NULL').get(fileId);

  app.register(async (scope) => {
    scope.removeAllContentTypeParsers(); // every body is bytes, whatever it calls itself
    scope.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: LIMIT }, (request, payload, done) => done(null, payload));
    // shortcut: other files are overwritten in place (last save wins); version them too once that matters.
    scope.put('/api/v1/files/:id/content', {
      bodyLimit: LIMIT,
      config: { sessionOnly: true }, // the editor runs in a browser; an API key must not swap a photo or signature
      schema: { tags: ['files'], summary: 'Replace a file with the raw request body' },
    }, (request, reply) => {
      const { id } = request.params;
      const meta = files.meta(id);
      if (!meta) throw httpError(404, 'not found');
      if (!Buffer.isBuffer(request.body) || !request.body.length) throw httpError(400, 'empty body');
      if (MAPPE_KINDS.has(meta.kind) || ['photo', 'signature', 'mail'].includes(meta.kind)) throw httpError(409, 'this file is managed by its module');
      const document = versioned(id);
      if (document) return reply.code(409).send({ error: 'versioned', ...document });
      if (/\.docx$/i.test(meta.name)) check(request.body, meta.kind === 'template');
      return files.replace(id, request.body);
    });
  });
}
