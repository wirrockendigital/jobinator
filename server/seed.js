// Fictional demo data. Refuses to touch a database that already has applications.
import { openDb, createStore, defaultDataDir } from './db.js';
import { createRecord, updateRecord, today } from './records.js';

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString('sv');

export function seed(store) {
  if (store.list('applications').length) throw new Error('database already has applications, not seeding');
  const demo = [
    ['Musterwerk GmbH', 'Prozess-Automatisierer (m/w/d)', 'Erika Musterfrau', 'in_progress', 0, 'Firmenwebseite'],
    ['Beispiel Logistik AG', 'KI-Koordination', 'Max Mustermann', 'sent', -1, 'Alarm-Mail'],
    ['Demo Digital KG', 'Webentwicklung', 'Kim Beispiel', 'interview', 2, 'Internet'],
    ['Testwerk GmbH', 'IT-Administration', 'Toni Probe', 'interesting', null, 'Initiativ'],
    ['Fantasie IT UG', 'Support', 'Alex Muster', 'rejected', null, 'Zeitung'],
  ];
  store.tx(() => {
    for (const [company, title, person, status, followUp, source] of demo) {
      const c = createRecord(store, 'companies', { name: company, address: 'Musterstraße 1, 12345 Musterstadt' });
      createRecord(store, 'contacts', { company_id: c.id, name: person, email: 'personal@example.org' });
      const j = createRecord(store, 'jobs', { company_id: c.id, title });
      const sent = ['sent', 'interview', 'rejected'].includes(status);
      const a = createRecord(store, 'applications', {
        company_id: c.id, job_id: j.id, status: sent ? 'ready' : status, source,
        follow_up_at: followUp === null ? null : day(followUp), applied_at: sent ? day(-14) : null,
      });
      if (sent) updateRecord(store, 'applications', a.id, { status });
      if (status === 'interview') createRecord(store, 'tasks', { application_id: a.id, title: 'Gespräch', kind: 'appointment', due_at: `${day(2)}T10:00` });
    }
  });
  return demo.length;
}

if (import.meta.main) {
  const db = openDb(defaultDataDir());
  console.log(`Seeded ${seed(createStore(db))} fictional applications (${today()}) into ${defaultDataDir()}`);
  db.close();
}
