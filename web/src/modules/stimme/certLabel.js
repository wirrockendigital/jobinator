import { t, fmt } from '../../i18n.js';

/** The certificate pill of a station: text and colour group. */
export function certLabel(s) {
  const grade = s.cert_check?.grade;
  switch (s.cert_status) {
    case 'present': return { text: `✓ ${t('me_cert_present')}${grade ? ` · ${t('me_grade')} ${grade}` : ''}`, group: 'talk' };
    case 'requested': return { text: `${t('me_cert_requested')}${s.cert_requested_at ? ` ${fmt(s.cert_requested_at)}` : ''}`, group: 'sent' };
    case 'missing': return { text: t('me_cert_missing'), group: 'work' };
    case 'unobtainable': return { text: t('me_cert_unobtainable'), group: 'done' };
    case 'not_needed': return { text: t('me_cert_not_needed'), group: 'done' };
    default: return { text: t('me_cert_unknown'), group: 'done' };
  }
}
