// Task suggestions from the kind of an incoming mail: proposals only. Nothing is saved, sent or done.
// The kind comes from read.js (words alone, no AI); the person decides what to do with a suggestion.
import { mailKind } from './read.js';

export function suggestions(mail, companyName) {
  if (mail.direction === 'out') return [];
  switch (mailKind(mail)) {
    case 'rejection':
      return [{
        kind: 'task',
        title: `Grund der Absage festhalten${companyName ? ` – ${companyName}` : ''}`,
        reason: 'Die Mail sieht nach einer Absage aus.',
        action: 'note_rejection',
      }];
    case 'invitation':
      return [{
        kind: 'task',
        title: 'Termin anlegen',
        reason: 'Die Mail sieht nach einer Einladung zu einem Gespräch aus.',
        action: 'create_appointment',
      }];
    case 'question':
      return [{
        kind: 'task',
        title: 'Antwort-Entwurf anlegen',
        reason: 'Die Mail stellt eine Rückfrage.',
        action: 'create_reply_draft',
      }];
    default: // 'confirmation' is an automatic receipt, an unrecognized mail says nothing yet
      return [];
  }
}
