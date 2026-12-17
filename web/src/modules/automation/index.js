import Automation from './Automation.vue';

export default {
  id: 'automation',
  views: [
    { id: 'automation', area: 'settings', component: Automation }, // webhooks for n8n: address, events, secret, last delivery
  ],
};
