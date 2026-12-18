import Templates from './Templates.vue';
import Attachments from './Attachments.vue';
import Studio from './Studio.vue';

export default {
  id: 'studio',
  views: [
    { id: 'templates', area: 'docs', component: Templates },
    { id: 'attachments', area: 'docs', component: Attachments },
    // per application, opened from the application page: #/mappe/<applicationId>
    { id: 'mappe', area: 'applications', component: Studio, hidden: true },
  ],
};
