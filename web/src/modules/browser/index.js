import Browser from './Browser.vue';
import Bookmark from './Bookmark.vue';

export default {
  id: 'browser',
  views: [
    { id: 'browser', area: 'applications', component: Browser }, // open a page, take it as a job
    { id: 'bookmark', area: 'applications', component: Bookmark, hidden: true }, // filled by the bookmarklet
  ],
};
