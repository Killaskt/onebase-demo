// Node test loader: does what metro.config.js does on the phone. A shared module in ../js importing './db.js' gets
// src/db.js (expo-sqlite API) instead of the web build's js/db.js (sql.js + IndexedDB).
import { register } from 'node:module';
register('./resolve-hook.mjs', import.meta.url);
