// Wayrise · the synced records table.
// items is keyed by (user_id, id): each user only ever reads and writes their own rows, and one user can
// never overwrite another's record by sending the same id. A table from before accounts (keyed by id
// alone) is converted once; all its rows belong to the owner.
import { OWNER } from "./usage.js";

let itemsReady = false;
export async function ensureItems(db) {
  if (itemsReady) return;
  const cols = (await db.prepare("SELECT name FROM pragma_table_info('items')").all()).results.map(r => r.name);
  const create = name => db.prepare(`CREATE TABLE IF NOT EXISTS ${name} (user_id TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, ` +
    "updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, data TEXT, server_ts INTEGER NOT NULL, PRIMARY KEY (user_id, id))");
  if (cols.length && !cols.includes("user_id")) {
    // Records from before accounts all belong to the owner.
    await db.batch([
      create("items_v2"),
      db.prepare(`INSERT OR IGNORE INTO items_v2 (user_id, id, kind, updated_at, deleted, data, server_ts) SELECT '${OWNER}', id, kind, updated_at, deleted, data, server_ts FROM items`),
      db.prepare("DROP TABLE items"),
      db.prepare("ALTER TABLE items_v2 RENAME TO items"),
    ]);
  } else if (!cols.length) {
    await create("items").run();
  }
  await db.prepare("CREATE INDEX IF NOT EXISTS items_user_ts ON items (user_id, server_ts)").run();
  itemsReady = true;
}

