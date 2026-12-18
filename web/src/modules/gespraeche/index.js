import Meetings from './Meetings.vue';

// MeetingTab.vue is the "Gespräch" tab of an application (views/Application.vue)
export default {
  id: 'gespraeche',
  views: [
    { id: 'meetings', area: 'applications', component: Meetings, hidden: true }, // upcoming appointments with their preparation
  ],
};
