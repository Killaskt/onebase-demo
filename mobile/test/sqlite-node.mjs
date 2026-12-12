// A stand-in for expo-sqlite's SQLiteDatabase in Node tests: the three synchronous calls src/db.js uses, on Node's
// built-in SQLite (the same SQLite engine, so the same SQL behaves the same).
import { DatabaseSync } from 'node:sqlite';
export function openTestDatabase() {
  const d = new DatabaseSync(':memory:');
  return {
    getAllSync: (sql, params = []) => d.prepare(sql).all(...params).map((r) => ({ ...r })),
    runSync: (sql, params = []) => d.prepare(sql).run(...params),
    execSync: (sql) => d.exec(sql),
  };
}
