import Accounts from './Accounts.vue';
import Inbox from './Inbox.vue';

export default {
  id: 'postfach',
  views: [
    { id: 'accounts', area: 'settings', component: Accounts }, // stage 3a: mail accounts (way A)
    { id: 'inbox', area: 'applications', component: Inbox }, // stage 3b: mails not assigned yet
  ],
};
