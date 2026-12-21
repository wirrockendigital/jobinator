// Core tables and their API fields. Table and column names only ever come from here or from a module.
export const STATUSES = ['new', 'interesting', 'in_progress', 'ready', 'sent', 'reply', 'interview', 'offer', 'accepted', 'rejected', 'discarded'];
export const CLOSED = ['accepted', 'rejected', 'discarded'];

const text = { type: ['string', 'null'], maxLength: 20000 };
const name = { type: 'string', minLength: 1, maxLength: 500 };
const id = { type: 'string', minLength: 1, maxLength: 64 };
const optId = { type: ['string', 'null'], maxLength: 64 };
const date = { type: ['string', 'null'], format: 'date' };
const dateTime = { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}([T ]\\d{2}:\\d{2}.*)?$' };

export const ENTITIES = {
  companies: { required: ['name'], fields: { name, address: text, website: text, notes: text } },
  contacts: { required: ['company_id', 'name'], fields: { company_id: id, name, email: text, phone: text, role: text, notes: text } },
  jobs: { required: ['company_id', 'title'], fields: { company_id: id, title: name, location: text, url: text, notes: text } },
  applications: {
    required: ['company_id'],
    fields: { company_id: id, job_id: optId, status: { type: 'string', enum: STATUSES }, follow_up_at: date, source: text, applied_at: date, notes: text, job_profile_id: optId },
  },
  events: { required: ['application_id', 'text'], fields: { application_id: id, at: dateTime, type: { type: 'string', enum: ['note', 'status'] }, from_status: text, to_status: text, text } },
  tasks: { required: ['title'], fields: { application_id: optId, title: name, kind: { type: 'string', enum: ['task', 'appointment', 'deadline'] }, due_at: dateTime, done: { type: 'boolean' }, notes: text, location: text } },
  documents: { required: ['name'], fields: { application_id: optId, name, kind: text, notes: text } },
};

export const REFS = { company_id: 'companies', job_id: 'jobs', application_id: 'applications', job_profile_id: 'radar_profiles' };
