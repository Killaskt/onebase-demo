// Opens the phone's database once (a file in the app's Documents folder) and makes sure the bookkeeping tables and, on the
// very first open, the starter apps exist. Everything else reads through src/db.js, which openStore() points at this file.
import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';
import { openStore } from './store';

let opened: { fresh: boolean; interfaces: number } | null = null;

export function openDevice() {
  if (!opened) opened = openStore(SQLite.openDatabaseSync('onebase.db'));
  return opened;
}

/** On the web preview the SQLite worker loads asynchronously and the sync open refuses until it has; on a phone this does nothing. */
export async function warmUp() {
  if (Platform.OS !== 'web') return;
  const d = await SQLite.openDatabaseAsync('onebase.db');
  await d.closeAsync();
}
