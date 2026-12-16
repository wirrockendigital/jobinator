import { ref } from 'vue';

export const lang = ref(navigator.language.startsWith('de') ? 'de' : 'en');
export const STATUSES = ['new', 'interesting', 'in_progress', 'ready', 'sent', 'reply', 'interview', 'offer', 'accepted', 'rejected', 'discarded'];

// key: [de, en]
const WORDS = {
  new: ['Neu', 'New'], interesting: ['Interessant', 'Interesting'], in_progress: ['In Arbeit', 'In progress'], ready: ['Bereit', 'Ready'],
  sent: ['Gesendet', 'Sent'], reply: ['Antwort', 'Reply'], interview: ['Gespräch', 'Interview'], offer: ['Angebot', 'Offer'],
  accepted: ['Zusage', 'Accepted'], rejected: ['Absage', 'Rejected'], discarded: ['Verworfen', 'Discarded'],
  today: ['Heute', 'Today'], applications: ['Bewerbungen', 'Applications'], settings: ['Einstellungen', 'Settings'], areas: ['Bereiche', 'Areas'],
  pipeline: ['Pipeline', 'Pipeline'], table: ['Tabelle', 'Table'], calendar: ['Kalender', 'Calendar'], evidence: ['Nachweisliste', 'Evidence list'],
  stats: ['Auswertung', 'Statistics'], import: ['Import', 'Import'], application: ['Bewerbung', 'Application'],
  company: ['Firma', 'Company'], job: ['Stelle', 'Job'], status: ['Status', 'Status'], followUp: ['Wiedervorlage', 'Follow-up'],
  source: ['Quelle', 'Source'], appliedAt: ['Beworben am', 'Applied on'], notes: ['Notizen', 'Notes'], contacts: ['Kontakte', 'Contacts'],
  history: ['Verlauf', 'History'], tasks: ['Aufgaben & Termine', 'Tasks & appointments'], task: ['Aufgabe', 'Task'], appointment: ['Termin', 'Appointment'],
  title: ['Titel', 'Title'], date: ['Datum', 'Date'], name: ['Name', 'Name'], email: ['E-Mail', 'Email'], phone: ['Telefon', 'Phone'], address: ['Anschrift', 'Address'],
  add: ['Hinzufügen', 'Add'], save: ['Speichern', 'Save'], saved: ['Gespeichert', 'Saved'], delete: ['Löschen', 'Delete'],
  confirmDelete: ['Diese Bewerbung samt Verlauf löschen?', 'Delete this application and its history?'],
  newApplication: ['Neue Bewerbung', 'New application'], note: ['Notiz', 'Note'], empty: ['Noch nichts hier.', 'Nothing here yet.'],
  dueFollowUps: ['Wiedervorlagen fällig', 'Follow-ups due'], recent: ['Zuletzt passiert', 'Recent history'], all: ['Alle', 'All'],
  previous: ['Vorheriger Monat', 'Previous month'], next: ['Nächster Monat', 'Next month'], total: ['Gesamt', 'Total'], print: ['Drucken', 'Print'],
  created: ['angelegt', 'created'], done: ['erledigt', 'done'], notFound: ['Nicht gefunden.', 'Not found.'],
  password: ['Passwort (mindestens 10 Zeichen)', 'Password (at least 10 characters)'], passwordOnly: ['Passwort', 'Password'],
  setupCode: ['Einrichtungscode (steht im Server-Log)', 'Setup code (see the server log)'], setup: ['Einrichten', 'Set up'],
  totp: ['6-stelliger Code', '6-digit code'], login: ['Anmelden', 'Log in'], logout: ['Abmelden', 'Log out'], next_: ['Weiter', 'Continue'],
  scan: ['Mit einer Authenticator-App scannen, dann den Code eingeben.', 'Scan with an authenticator app, then enter the code.'],
  secretKey: ['Oder Schlüssel abtippen', 'Or type the key'],
  language: ['Sprache', 'Language'], appUrl: ['Adresse der App', 'App address'], modules: ['Module', 'Modules'], verwaltung: ['Verwaltung', 'Management'],
  apiKeys: ['API-Schlüssel', 'API keys'], keyName: ['Name des Geräts oder Programms', 'Device or program name'], create: ['Erstellen', 'Create'],
  revoke: ['Sperren', 'Revoke'], keyOnce: ['Jetzt kopieren, der Schlüssel wird nur einmal gezeigt:', 'Copy it now, the key is shown only once:'],
  lastUsed: ['zuletzt benutzt', 'last used'], reenroll: ['Zwei-Faktor neu einrichten', 'Set up two-factor again'],
  importHint: ['Excel-Datei (.xlsx) mit bisherigen Bewerbungen. Ein zweiter Import legt nichts doppelt an.', 'Excel file (.xlsx) of past applications. Importing again adds nothing twice.'],
  importResult: ['neu angelegt, schon vorhanden, ohne Firma übersprungen', 'created, already there, skipped without company'],
  locked: ['Zu viele Fehlversuche. 15 Minuten gesperrt.', 'Too many attempts. Locked for 15 minutes.'],
  wrong: ['Das war falsch.', 'That was wrong.'],
};

export const t = (key) => WORDS[key]?.[lang.value === 'de' ? 0 : 1] ?? key;
export const fmt = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00` : iso).toLocaleDateString(lang.value === 'de' ? 'de-DE' : 'en-GB') : '');
export const eventText = (e) => (e.type === 'status' ? `${e.from_status ? t(e.from_status) : t('created')} → ${t(e.to_status)}` : e.text);
