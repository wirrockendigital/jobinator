// Replacing the bytes of a stored file (the editor saving a document). Login required like all of /api.
import { httpError } from './records.js';
import { MAPPE_KINDS } from './files.js';
import { check } from './modules/studio/docx.js';
import { isBuiltIn, learnFromEdit } from './modules/studio/index.js';

const LIMIT = 50 * 1024 * 1024;

export function fileContentRoutes(app, { db, store, files }) {
  // Documents of the studio module keep every version: never overwritten here, the answer says where to post.
  // Only the newest version, when the editor made it, takes the further saves of the same editing session (fresh:
  // its first save makes a version of its own): autosave would make a version a minute.
  const versioned = (fileId, fresh) => db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'studio_documents'").get()
    && db.prepare(`SELECT application_id, doc_type FROM studio_documents d WHERE file_id = ? AND deleted_at IS NULL
      AND (? OR NOT (source IS 'editor' AND version IS (SELECT max(version) FROM studio_documents e WHERE e.application_id = d.application_id AND e.doc_type = d.doc_type AND e.deleted_at IS NULL)))`).get(fileId, fresh ? 1 : 0);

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
      if (meta.kind === 'template' && db.prepare('SELECT family FROM studio_templates WHERE file_id = ? AND deleted_at IS NULL').all(id).some((t) => isBuiltIn(t.family))) {
        throw httpError(409, 'built-in templates stay as they are');
      }
      const document = versioned(id, request.query.fresh === '1');
      if (document) return reply.code(409).send({ error: 'versioned', ...document });
      if (/\.docx$/i.test(meta.name)) check(request.body, meta.kind === 'template');
      const replaced = files.replace(id, request.body);
      // a further editor save of a studio version: what the person changed in the AI draft may become a rule
      const doc = meta.kind === 'document' && store.list('studio_documents', { file_id: id })[0];
      return doc ? { ...replaced, learn: learnFromEdit(store, files, doc) } : replaced;
    });
  });
}
