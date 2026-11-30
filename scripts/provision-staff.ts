import { hash } from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { newPassword, recoveryEmail } from "@/lib/password-recovery";
import { normalizeKenyanPhone } from "@/lib/phone";

const account = z.object({
  role: z.enum(["BOSS", "WORKER", "MANAGER"]),
  name: z.string().trim().min(1).max(100),
  email: recoveryEmail,
  phone: z.string().max(30).transform(normalizeKenyanPhone),
});

async function provision() {
  const [role, name, email, phone, ...extra] = process.argv.slice(2);
  const result = account.safeParse({ role, name, email, phone });
  if (!result.success || extra.length || process.stdin.isTTY) {
    throw new Error("Provide the role, name, email and Kenyan phone as arguments. Pass the password through standard input.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 74) throw new Error("Use a password of at least 12 characters and at most 72 UTF-8 bytes.");
    chunks.push(bytes);
  }
  const password = Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  if (/[\r\n]/.test(password) || !newPassword.safeParse(password).success) {
    throw new Error("Use one password of at least 12 characters and at most 72 UTF-8 bytes.");
  }
  await db.user.create({ data: { ...result.data, passwordHash: await hash(password, 12) } });
  console.log(`Created an active ${result.data.role} account.`);
}

provision().catch((error: unknown) => {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  console.error(code === "P2002" ? "An account already uses that email or phone." :
    code ? "Staff provisioning failed. Check that the target database is available and migrated." :
      error instanceof Error ? error.message : "Staff provisioning failed.");
  process.exitCode = 1;
}).finally(() => db.$disconnect());
