import { fmt, lang } from '../../i18n.js';

// date and time; a bare date stays a date
export const when = (iso) => (iso && iso.length > 10
  ? new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  : fmt(iso));
