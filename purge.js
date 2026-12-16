import { db } from './server/db.js';
db.prepare('DELETE FROM search_cache').run();
console.log('SEARCH CACHE PURGED SUCCESSFULLY');
