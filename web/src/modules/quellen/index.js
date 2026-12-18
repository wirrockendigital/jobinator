import Sources from './Sources.vue';
import Alerts from './Alerts.vue';

export default {
  id: 'quellen',
  views: [
    { id: 'sources', area: 'settings', component: Sources }, // career sites and Arbeitsagentur searches
    { id: 'alerts', area: 'settings', component: Alerts }, // job alert mails that were read
  ],
};
