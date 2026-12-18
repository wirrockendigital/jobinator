// Rules for core records, shared by the API, the import and the seed.
import { ENTITIES, REFS, STATUSES } from './entities.js';

export const today = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return d.toLocaleDateString('sv'); }; // local YYYY-MM-DD
export const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const RESTRICT = { companies: [['contacts', 'company_id'], ['jobs', 'company_id'], ['applications', 'company_id']], jobs: [['applications', 'job_id']] };
const CASCADE = { companies: [['initiativ_targets', 'company_id']], applications: [['events', 'application_id'], ['tasks', 'application_id'], ['documents', 'application_id'],
  ['links_links', 'application_id'], ['links_visits', 'application_id']],
  tasks: [['gespraeche_meetings', 'task_id']] };

// patch: on update only the references that are in it (a dead link elsewhere must not block e.g. a status change)
function checkRefs(store, table, row, patch) {
  for (const [field, target] of Object.entries(REFS)) {
    if (field in ENTITIES[table].fields && (!patch || field in patch) && row[field] && !store.get(target, row[field])) throw httpError(400, `unknown ${field}`);
  }
  if (table === 'applications' && row.job_id && store.get('jobs', row.job_id).company_id !== row.company_id) {
    throw httpError(400, 'job belongs to another company');
  }
}

// an appointment needs a date; old dateless ones stay editable as long as kind and date are left alone
function checkAppointment(row, patch) {
  if (row.kind === 'appointment' && !row.due_at && (!patch || 'kind' in patch || 'due_at' in patch)) throw httpError(400, 'an appointment needs a date');
}

const statusEvent = (store, id, from, to) =>
  store.insert('events', { application_id: id, at: new Date().toISOString(), type: 'status', from_status: from, to_status: to });

export function createRecord(store, table, data) {
  return store.tx(() => {
    const row = { ...data };
    if (table === 'applications') row.status ??= 'new';
    if (table === 'events') { row.at ??= new Date().toISOString(); row.type ??= 'note'; }
    if (table === 'tasks') { row.kind ??= 'task'; row.done ??= false; }
    checkRefs(store, table, row);
    if (table === 'tasks') checkAppointment(row);
    const created = store.insert(table, row);
    if (table === 'applications') statusEvent(store, created.id, null, created.status);
    // an appointment means the application reached the interview; only forward, never past offer or a closed one
    if (table === 'tasks' && row.kind === 'appointment' && row.application_id
      && STATUSES.indexOf(store.get('applications', row.application_id).status) < STATUSES.indexOf('interview')) {
      updateRecord(store, 'applications', row.application_id, { status: 'interview' });
    }
    return created;
  });
}

export function updateRecord(store, table, id, patch) {
  return store.tx(() => {
    const old = store.get(table, id);
    if (!old) throw httpError(404, 'not found');
    const next = { ...patch };
    checkRefs(store, table, { ...old, ...next }, next);
    if (table === 'tasks') checkAppointment({ ...old, ...next }, next);
    const statusChanged = table === 'applications' && next.status && next.status !== old.status;
    if (statusChanged && next.status === 'sent' && !old.applied_at && !('applied_at' in next)) next.applied_at = today();
    // a follow-up date is always there once sent: a week from now unless one was set
    if (statusChanged && next.status === 'sent' && !old.follow_up_at && !('follow_up_at' in next)) next.follow_up_at = today(7);
    const updated = store.update(table, id, next);
    if (statusChanged) statusEvent(store, id, old.status, next.status);
    return updated;
  });
}

export function deleteRecord(store, table, id) {
  return store.tx(() => {
    if (!store.get(table, id)) throw httpError(404, 'not found');
    for (const [child, field] of RESTRICT[table] ?? []) {
      if (store.list(child, { [field]: id }).length) throw httpError(409, `still used by ${child}`);
    }
    // children of children too: a preparation goes with its appointment, wherever that was moved to
    const remove = (parent, key) => {
      for (const [child, field] of CASCADE[parent] ?? []) {
        for (const row of store.list(child, { [field]: key })) remove(child, row.id);
      }
      store.remove(parent, key);
    };
    remove(table, id);
  });
}

export function getSettings(store, modules) {
  const map = Object.fromEntries(store.list('settings').map((s) => [s.key, s.value]));
  return {
    language: map.language ?? 'de',
    app_url: map.app_url ?? '',
    modules: Object.fromEntries(modules.map((m) => [m.id, m.alwaysOn || map[`module.${m.id}`] !== '0'])),
  };
}

export function setSetting(store, key, value) {
  store.tx(() => {
    const row = store.list('settings', { key })[0];
    if (row) store.update('settings', row.id, { value });
    else store.insert('settings', { key, value });
  });
}
