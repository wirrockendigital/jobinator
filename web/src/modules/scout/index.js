import ScoutProfiles from './ScoutProfiles.vue';

export default {
  id: 'scout',
  views: [
    // the suggestions now sit on top of the companies page (#/targets); the old address still works
    { id: 'scout', area: 'find', hidden: true, component: { mounted() { location.replace('#/targets'); }, render: () => null } },
    { id: 'scoutProfiles', area: 'settings', component: ScoutProfiles }, // region, branches, keywords, per week
  ],
};
