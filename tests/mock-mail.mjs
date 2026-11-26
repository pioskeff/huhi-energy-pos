import { appendFileSync } from "node:fs";

// Production-mode tests record only fictional messages. Never contact a mail provider.
const realFetch = global.fetch;
global.fetch = async (input, init) => {
  const destination = typeof input === "string" ? input : input.url;
  if (destination !== "https://api.resend.com/emails") return realFetch(input, init);
  if (new Headers(init?.headers ?? input.headers).get("authorization") !== "Bearer release-test") {
    throw new Error("Unexpected credential in the local mail test.");
  }
  appendFileSync(process.env.HUHI_TEST_OUTBOX, (init?.body ?? await input.text()) + "\n", { mode: 0o600 });
  return Response.json({ id: "local-release-test" });
};
