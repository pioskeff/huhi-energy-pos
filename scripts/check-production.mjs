const secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 32 || secret.startsWith("build-only-") || secret.startsWith("replace-with-")) {
  throw new Error("Set a unique SESSION_SECRET before starting the production server.");
}

const url = URL.parse(process.env.APP_URL ?? "");
if (!url || url.protocol !== "https:" || url.href !== url.origin + "/") {
  throw new Error("APP_URL must be the public HTTPS origin for the POS.");
}
