import Browser from './Browser.vue';
import Bookmark from './Bookmark.vue';

export default {
  id: 'browser',
  views: [
    { id: 'browser', area: 'find', component: Browser, hidden: true }, // open a page, take it as a job
    { id: 'bookmark', area: 'find', component: Bookmark, hidden: true }, // filled by the bookmarklet
  ],
};
