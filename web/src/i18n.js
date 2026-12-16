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
  ai: ['KI', 'AI'], aiOrder: ['Anbieter und Reihenfolge', 'Provider and order'], aiModel: ['Modellname', 'Model name'],
  aiKey: ['API-Schlüssel (LiteLLM)', 'API key (LiteLLM)'], aiKeySet: ['gesetzt (leer lassen = behalten)', 'set (leave empty to keep)'],
  aiKeyRemove: ['Schlüssel entfernen', 'Remove key'], aiPersonal: ['Darf persönliche Daten bekommen', 'May receive personal data'],
  aiTest: ['Testen', 'Test'], aiAsking: ['Frage läuft …', 'Asking …'], aiSignedIn: ['angemeldet', 'signed in'],
  aiSignedOut: ['installiert, aber nicht angemeldet', 'installed, but not signed in'], aiMissing: ['nicht gefunden', 'not found'],
  stimme: ['Stimme & Profil', 'Voice & profile'], card_person: ['Über mich', 'About me'], card_voice: ['Stimme', 'Voice'],
  p_name: ['Name', 'Name'], p_headline: ['Kurzbeschreibung', 'Headline'], p_address: ['Anschrift', 'Address'], p_city: ['Ort (für die Datumszeile)', 'City (for the date line)'],
  p_phone: ['Telefon', 'Phone'], p_email: ['E-Mail', 'Email'], p_birth_date: ['Geburtsdatum (freiwillig)', 'Date of birth (optional)'], p_birth_place: ['Geburtsort (freiwillig)', 'Place of birth (optional)'],
  p_usp: ['Was mich ausmacht (USP)', 'What makes me stand out (USP)'], p_cv_facts: ['Lebenslauf in Stichpunkten', 'CV in short points'], p_style: ['Schreibstil', 'Writing style'],
  p_taboo: ['Tabu-Wörter', 'Words never to use'], p_salutation: ['Bevorzugte Anrede', 'Preferred salutation'], p_signoff: ['Grußformel', 'Sign-off'],
  saveProfile: ['Profil speichern', 'Save profile'], roles: ['Rollen-Varianten', 'Role variants'], roleName: ['Rolle', 'Role'], roleFocus: ['Schwerpunkte', 'Focus points'],
  proofs: ['Belege', 'Evidence'], proofsHint: ['Die KI darf nur behaupten, was im Profil oder hier steht.', 'The AI may only claim what is in the profile or listed here.'],
  statement: ['Aussage', 'Statement'], file: ['Datei', 'File'], edit: ['Ändern', 'Edit'], cancel: ['Abbrechen', 'Cancel'],
  photos: ['Bewerbungsfoto', 'Application photo'], photo: ['Foto', 'Photo'], photosHint: ['Die KI bekommt das Foto nie. Aufnahmeort und andere Zusatzdaten werden entfernt.', 'The AI never gets the photo. Location and other metadata are removed.'],
  uploadPhoto: ['Foto hochladen (JPG, PNG, HEIC)', 'Upload photo (JPG, PNG, HEIC)'], cannotDecode: ['Dieses Bild kann der Browser nicht öffnen. Bitte als JPG oder PNG speichern.', 'This browser cannot open the picture. Please save it as JPG or PNG.'],
  cropArea: ['Ausschnitt, mit der Maus oder den Reglern verschieben', 'Crop, move with the mouse or the sliders'], zoom: ['Vergrößern', 'Zoom'], horizontal: ['Links – rechts', 'Left – right'], vertical: ['Oben – unten', 'Up – down'],
  usePhoto: ['Ausschnitt speichern', 'Save crop'], isDefault: ['Standard', 'Default'], makeDefault: ['Als Standard', 'Make default'],
  signature: ['Unterschrift', 'Signature'], signatureHint: ['Mit Maus oder Finger zeichnen. Die KI bekommt sie nie; eingesetzt wird sie nur per Klick.', 'Draw with mouse or finger. The AI never gets it; it is only placed by a click.'],
  drawHere: ['Zeichenfläche für die Unterschrift', 'Drawing area for the signature'], clear: ['Leeren', 'Clear'], uploadSignature: ['Oder Foto hochladen (weißes Papier)', 'Or upload a photo (white paper)'],
};

export const t = (key) => WORDS[key]?.[lang.value === 'de' ? 0 : 1] ?? key;
export const fmt = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00` : iso).toLocaleDateString(lang.value === 'de' ? 'de-DE' : 'en-GB') : '');
export const eventText = (e) => (e.type === 'status' ? `${e.from_status ? t(e.from_status) : t('created')} → ${t(e.to_status)}` : e.text);
