import LinksSettings from './LinksSettings.vue';

// LinksTab.vue is the "Links" tab of an application (views/Application.vue)
export default {
  id: 'links',
  views: [
    { id: 'linksSettings', area: 'settings', component: LinksSettings }, // Shlink address, domain, key, last check
  ],
};
