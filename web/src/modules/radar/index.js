import Finds from './Finds.vue';
import Profiles from './Profiles.vue';

export default {
  id: 'radar',
  views: [
    { id: 'radar', area: 'applications', component: Finds }, // found jobs: score, reasons, take or dismiss
    { id: 'profiles', area: 'settings', component: Profiles }, // search profiles
  ],
};
