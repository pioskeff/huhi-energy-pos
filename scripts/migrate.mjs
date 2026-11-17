import { spawnSync } from "node:child_process";
import { join } from "node:path";

// Prisma 6.19's SQLite schema engine can fail silently unless this log level is set.
const prismaCli = join(process.cwd(), "node_modules", "prisma", "build", "index.js");
const result = spawnSync(process.execPath, [prismaCli, "migrate", "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, RUST_LOG: process.env.RUST_LOG || "info" },
});

process.exit(result.status ?? 1);
