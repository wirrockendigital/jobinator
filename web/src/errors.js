// Server error messages in everyday words, in one place. api.js puts the result into error.text;
// error.message stays the server's code, because callers compare it. No imports: the tests load this file.
const ERRORS = {
  'not found': ['Das gibt es nicht (mehr). Lade die Seite neu.', 'That does not exist (any more). Reload the page.'],
  unauthorized: ['Du bist nicht mehr angemeldet. Bitte neu anmelden.', 'You are no longer signed in. Please sign in again.'],
  locked: ['Zu viele Fehlversuche. 15 Minuten gesperrt.', 'Too many attempts. Locked for 15 minutes.'],
  network: ['Jobinator ist nicht erreichbar. Läuft es, und bist du im richtigen Netz?', 'Jobinator cannot be reached. Is it running, and are you on the right network?'],
  input: ['Bitte prüfe deine Eingaben.', 'Please check your inputs.'],
  module_disabled: ['Dieses Modul ist ausgeschaltet. Du schaltest es in den Einstellungen ein.', 'This module is off. Switch it on in the settings.'],
  'not a readable .xlsx file': ['Das ist keine lesbare Excel-Datei. Speichere sie in Excel als .xlsx und versuche es noch einmal.', 'This is not a readable Excel file. Save it as .xlsx in Excel and try again.'],
  'no header row with a company column found': ['In der Tabelle fehlt eine Spalte „Firma“ in der Kopfzeile.', 'The table has no “company” column in its header row.'],
  'not a .docx file': ['Das ist keine Word-Datei (.docx).', 'This is not a Word file (.docx).'],
  'invalid DOCX archive': ['Die Word-Datei ist beschädigt. Speichere sie neu.', 'The Word file is damaged. Save it again.'],
  'invalid DOCX XML': ['Die Word-Datei ist beschädigt. Speichere sie neu.', 'The Word file is damaged. Save it again.'],
  'not a PDF': ['Das ist keine PDF-Datei.', 'This is not a PDF file.'],
  'not a JPEG': ['Das ist kein JPG-Bild.', 'This is not a JPG picture.'],
  'invalid mail': ['Diese Mail-Datei lässt sich nicht lesen.', 'This mail file cannot be read.'],
  'empty mail': ['Diese Mail-Datei ist leer.', 'This mail file is empty.'],
  'empty body': ['Die Datei ist leer.', 'The file is empty.'],
  'company required': ['Bitte gib zuerst den Firmennamen an.', 'Please enter the company name first.'],
  'job belongs to another company': ['Die Stelle gehört zu einer anderen Firma.', 'The job belongs to another company.'],
  'contact belongs to another company': ['Der Kontakt gehört zu einer anderen Firma.', 'The contact belongs to another company.'],
  'invalid job URL': ['Die Adresse der Stelle ist ungültig. Sie beginnt mit https://.', 'The job address is not valid. It starts with https://.'],
  'Invalid SearXNG URL': ['Die SearXNG-Adresse ist ungültig. Sie beginnt mit http:// oder https://.', 'The SearXNG address is not valid. It starts with http:// or https://.'],
  'this folder is final': ['Diese Mappe ist final und lässt sich nicht mehr ändern.', 'This application PDF is final and cannot be changed.'],
  'this folder changed meanwhile': ['Die Mappe wurde inzwischen geändert. Lade die Seite neu.', 'The application PDF changed meanwhile. Reload the page.'],
  'no documents yet': ['Erstelle zuerst Anschreiben oder Lebenslauf.', 'Create a cover letter or CV first.'],
  'no signature saved': ['Zeichne zuerst deine Unterschrift unter „Ich“.', 'Draw your signature under “Me” first.'],
  'the profile is empty: the AI would have nothing true to write about': ['Dein Profil ist leer. Fülle es unter „Ich“ aus, sonst hat die KI nichts zu schreiben.', 'Your profile is empty. Fill it in under “Me”, or the AI has nothing to write.'],
  'the AI gave an empty answer': ['Die KI hat nichts geantwortet. Versuche es noch einmal.', 'The AI gave no answer. Try again.'],
  'the AI did not answer with JSON': ['Die Antwort der KI war unbrauchbar. Versuche es noch einmal.', 'The AI answer could not be used. Try again.'],
  aiBadResponse: ['Die Antwort der KI war unbrauchbar. Versuche es noch einmal.', 'The AI answer could not be used. Try again.'],
  'the AI call failed': ['Die KI ist nicht erreichbar. Prüfe den Abschnitt „KI“ in den Einstellungen.', 'The AI cannot be reached. Check “AI” in the settings.'],
  ai: ['Die KI ist nicht erreichbar. Prüfe den Abschnitt „KI“ in den Einstellungen.', 'The AI cannot be reached. Check “AI” in the settings.'],
  'an appointment needs a date': ['Ein Termin braucht ein Datum.', 'An appointment needs a date.'],
  'folder has open fields': ['In den Unterlagen sind noch Felder offen. Fülle sie, dann erstelle die Mappe neu.', 'Some fields in the documents are still open. Fill them, then build the folder again.'],
  'the appointment has no date': ['Der Termin hat noch kein Datum.', 'The appointment has no date yet.'],
  app_url_missing: ['Trage zuerst unter „Einstellungen“ die Adresse ein, unter der du Jobinator erreichst.', 'First enter the address where you reach Jobinator under “Settings”.'],
  'already applied': ['Dafür gibt es schon eine Bewerbung.', 'There is already an application for this.'],
  'already taken': ['Das wurde schon übernommen.', 'This has already been taken.'],
};
// module codes that have their own text in i18n.js
const OWN = /^(source|scout|link|hook|mail|dav)[A-Z_]|^(radar_disabled|already_sent|smtp_failed|imap_append_failed)$/;

export function errorText(code, lang, words = {}) {
  const i = lang === 'de' ? 0 : 1;
  const key = /^(body|querystring|params)[ /]/.test(code) ? 'input' : /^(LiteLLM|Claude Code):/.test(code) ? 'ai' : code;
  const hit = (Object.hasOwn(ERRORS, key) && ERRORS[key]) || (OWN.test(key) && words[key]);
  return hit ? hit[i] : `${['Das hat nicht geklappt', 'That did not work'][i]} (${code})`;
}

export function fileSize(bytes, locale) {
  const [value, unit] = bytes < 1024 * 1024 ? [Math.max(1, Math.round(bytes / 1024)), 'KB'] : [bytes / 1024 / 1024, 'MB'];
  return `${value.toLocaleString(locale, { maximumFractionDigits: 1 })} ${unit}`;
}
