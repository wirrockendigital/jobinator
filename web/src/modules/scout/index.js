import Suggestions from './Suggestions.vue';
import ScoutProfiles from './ScoutProfiles.vue';

export default {
  id: 'scout',
  views: [
    { id: 'scout', area: 'find', component: Suggestions, hidden: true }, // suggested companies: fit, reasons, take or dismiss
    { id: 'scoutProfiles', area: 'settings', component: ScoutProfiles }, // region, branches, keywords, per week
  ],
};
