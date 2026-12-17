import Meetings from './Meetings.vue';

// MeetingTab.vue is the "Gespräch" tab of an application (views/Application.vue)
export default {
  id: 'gespraeche',
  views: [
    { id: 'meetings', area: 'applications', component: Meetings }, // upcoming appointments with their preparation
  ],
};
