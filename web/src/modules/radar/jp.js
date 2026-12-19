import { t } from '../../i18n.js';

// "Nur remote", "Umkreis 50 km um Fulda", "Umkreis … · hybrid"; '' = no rule
export function whereText(p) {
  if (p.remote === 'remote') return t('jpRemoteOnly');
  if (p.remote !== 'onsite' && p.remote !== 'hybrid') return '';
  const area = p.locations[0] ? t('jpAround').replace('{km}', p.radius_km ?? '?').replace('{place}', p.locations[0]) : t('jpMode_onsite');
  return p.remote === 'hybrid' ? `${area} · ${t('jpHybrid')}` : area;
}
export const lateralText = (p) => (p.lateral ? t(p.lateral === 'yes' ? 'jpLateralYes' : 'jpLateralNo') : '');
