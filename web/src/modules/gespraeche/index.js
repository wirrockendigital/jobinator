import CheatSheetPage from './CheatSheetPage.vue';

// MeetingTab.vue is the "Gespräch" tab of an application (views/Application.vue)
export default {
  id: 'gespraeche',
  views: [
    { id: 'cheatsheet', area: 'applications', component: CheatSheetPage, hidden: true }, // #/cheatsheet/<task id>: the sheet alone, for its own window
  ],
};
