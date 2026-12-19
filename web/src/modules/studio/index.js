import Templates from './Templates.vue';
import Attachments from './Attachments.vue';
import Samples from './Samples.vue';
import Studio from './Studio.vue';

export default {
  id: 'studio',
  views: [
    { id: 'samples', area: 'samples', component: Samples }, // the work sample library
    { id: 'templates', area: 'me', component: Templates, hidden: true },
    { id: 'attachments', area: 'me', component: Attachments, hidden: true },
    // per application, opened from the application page: #/mappe/<applicationId>
    { id: 'mappe', area: 'applications', component: Studio, hidden: true },
  ],
};
