import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";

const identifier = (name) => '"' + name.replaceAll('"', '""') + '"';
const settings = "BusinessSettings";
const migrationTable = "_prisma_migrations";

function sqliteValue(value, type) {
  if (value === null) return null;
  switch (type.toUpperCase()) {
    case "BOOLEAN":
      if (value !== 0 && value !== 1) throw new Error("Invalid SQLite boolean");
      return value === 1;
    case "DATETIME": {
      // Prisma wrote milliseconds, but SQL DEFAULT CURRENT_TIMESTAMP wrote UTC text.
      const utc = typeof value === "string" && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)
        ? value.replace(" ", "T") + "Z" : value;
      return new Date(utc).toISOString();
    }
    case "JSON":
    case "JSONB":
      return JSON.parse(value);
    default:
      return value;
  }
}

async function transfer(source, tx) {
  const columns = await tx.$queryRaw`
    SELECT table_name AS name, column_name AS column
    FROM information_schema.columns WHERE table_schema = current_schema()
    ORDER BY table_name, ordinal_position
  `;
  const tables = new Map();
  for (const { name, column } of columns) {
    if (name === migrationTable) continue;
    if (!tables.has(name)) tables.set(name, []);
    tables.get(name).push(column);
  }
  const sourceTables = source.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()
    .map(({ name }) => name).filter((name) => name !== migrationTable);
  const newFieldTables = new Set(["FieldStockBalance", "FieldStockIssue", "FieldStockReturn"]);
  const missing = [...tables.keys()].filter(name => !sourceTables.includes(name));
  if (missing.some(name => !newFieldTables.has(name)) || !sourceTables.every(name => tables.has(name))) {
    throw new Error("The SQLite and PostgreSQL table lists differ. Apply the PostgreSQL migrations and use a current HUHI snapshot.");
  }
  const dependencies = await tx.$queryRaw`
    SELECT child.relname AS child, parent.relname AS parent
    FROM pg_constraint fk
    JOIN pg_class child ON child.oid = fk.conrelid
    JOIN pg_class parent ON parent.oid = fk.confrelid
    JOIN pg_namespace ns ON ns.oid = child.relnamespace
    WHERE fk.contype = 'f' AND ns.nspname = current_schema()
  `;

  // Exclude other writers and reject a populated destination before touching it.
  await tx.$executeRawUnsafe(`LOCK TABLE ${[...tables.keys()].map(identifier).join(", ")} IN SHARE ROW EXCLUSIVE MODE`);
  for (const name of tables.keys()) {
    const where = name === settings ? ` WHERE NOT (
      id = 1 AND version = 0 AND "businessName" = 'HUHI Energy'
      AND "receiptContact" = '' AND "receiptAddress" = '' AND "paybillNumber" = ''
      AND "paybillAccount" = '' AND "cashDepositDestination" = '' AND "discountMinimumCylinders" IS NULL
    )` : "";
    const [row] = await tx.$queryRawUnsafe(`SELECT EXISTS (SELECT 1 FROM ${identifier(name)}${where}) AS occupied`);
    if (row.occupied) throw new Error(`Destination already contains records in ${name}. Use a fresh PostgreSQL database.`);
  }
  await tx.$executeRaw`DELETE FROM "BusinessSettings"`;

  const verified = {};
  for (const name of missing) {
    verified[name] = 0;
    tables.delete(name);
  }
  while (tables.size) {
    const name = [...tables.keys()].find((table) =>
      !dependencies.some(({ child, parent }) => child === table && tables.has(parent)));
    if (!name) throw new Error("Circular foreign key dependency in the destination");
    const table = identifier(name);
    const sourceColumns = source.prepare(`PRAGMA table_info(${table})`).all();
    const targetColumns = tables.get(name);
    const comparableColumns = name === "Sale" && !sourceColumns.some(column => column.name === "fieldEmptyReturns")
      ? targetColumns.filter(column => column !== "fieldEmptyReturns") : targetColumns;
    if (sourceColumns.length !== comparableColumns.length ||
        !sourceColumns.every(({ name: column }) => comparableColumns.includes(column))) {
      throw new Error(`Column mismatch for ${name}`);
    }
    const { total } = source.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get();
    if (name === settings && total !== 1) throw new Error("Expected one BusinessSettings row in the SQLite snapshot.");

    let batch = [];
    async function insert() {
      const inserted = await tx.$executeRawUnsafe(
        `INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`,
        JSON.stringify(batch),
      );
      if (inserted !== batch.length) throw new Error(`Insert count differs for ${name}`);
      batch = [];
    }
    try {
      for (const row of source.prepare(`SELECT * FROM ${table}`).iterate()) {
        batch.push(Object.fromEntries(sourceColumns.map(({ name: column, type }) =>
          [column, sqliteValue(row[column], type)])));
        if (batch.length === 250) await insert();
      }
      if (batch.length) await insert();
    } catch {
      throw new Error(`Could not import ${name}. Check the source types, unique keys and foreign keys.`);
    }
    const [target] = await tx.$queryRawUnsafe(`SELECT COUNT(*) AS total FROM ${table}`);
    if (target.total !== BigInt(total)) throw new Error(`Row count differs for ${name}`);
    verified[name] = total;
    tables.delete(name);
  }
  return verified;
}

const [snapshot, ...extra] = process.argv.slice(2);
let sqlite;
let postgres;
try {
  if (!snapshot || extra.length || !/^postgres(?:ql)?:\/\//.test(process.env.DATABASE_URL ?? "")) {
    throw new Error("Set DATABASE_URL to a fresh migrated PostgreSQL database and pass the SQLite backup path.");
  }
  sqlite = new DatabaseSync(snapshot, { readOnly: true });
  sqlite.exec("BEGIN");
  if (sqlite.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
      sqlite.prepare("PRAGMA foreign_key_check").get()) {
    throw new Error("The SQLite backup failed integrity or foreign-key checks");
  }
  postgres = new PrismaClient();
  const counts = await postgres.$transaction((tx) => transfer(sqlite, tx), { timeout: 120_000 });
  console.table(counts);
} catch (error) {
  // Prisma backend errors can include record values. Leave those out of terminal logs.
  console.error(error.code ? `PostgreSQL import failed (${error.code}).` : error.message);
  process.exitCode = 1;
} finally {
  sqlite?.close();
  await postgres?.$disconnect();
}
