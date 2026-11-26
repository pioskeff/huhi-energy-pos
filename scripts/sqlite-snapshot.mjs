import { open, rm } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { DatabaseSync, backup as sqliteBackup } from "node:sqlite";
import { fileURLToPath } from "node:url";

function primaryPath(value) {
  if (!value?.startsWith("file:")) throw new Error("Set DATABASE_URL to a persistent SQLite file.");
  const locator = value.split(/[?#]/)[0];
  const path = locator.startsWith("file://") ? fileURLToPath(locator) : decodeURIComponent(locator.slice(5));
  if (!path || path === ":memory:") throw new Error("Set DATABASE_URL to a persistent SQLite file.");
  return isAbsolute(path) ? path : resolve("prisma", path);
}

function verify(database) {
  const result = database.prepare("PRAGMA quick_check").all();
  if (result.length !== 1 || result[0].quick_check !== "ok") throw new Error("SQLite integrity check failed.");
  if (database.prepare("PRAGMA foreign_key_check").get()) throw new Error("SQLite foreign key check failed.");
  if (!database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'Sale'").get()) {
    throw new Error("The file is missing the HUHI sales schema.");
  }
}

async function copySnapshot(source, destination) {
  const input = new DatabaseSync(source, { readOnly: true });
  try {
    const reservation = await open(destination, "wx", 0o600);
    try {
      await reservation.close();
      await sqliteBackup(input, destination);
      const output = new DatabaseSync(destination, { readOnly: true });
      try {
        verify(output);
      } finally {
        output.close();
      }
    } catch (error) {
      await rm(destination, { force: true });
      throw error;
    }
  } finally {
    input.close();
  }
}

try {
  const [action, first, second, ...rest] = process.argv.slice(2);
  if (rest.length || !first || (action === "backup" ? !!second : action !== "restore" || !second)) {
    throw new Error("Usage: db:snapshot -- backup <new-file> or db:snapshot -- restore <backup-file> <new-file>");
  }
  const source = action === "backup" ? primaryPath(process.env.DATABASE_URL) : resolve(first);
  const destination = resolve(action === "backup" ? first : second);
  await copySnapshot(source, destination);
  console.log(`Verified SQLite ${action} at ${destination}`);
} catch (error) {
  console.error(error.code === "EEXIST" ? "Destination already exists. Choose a new file." : error.message);
  process.exitCode = 1;
}
