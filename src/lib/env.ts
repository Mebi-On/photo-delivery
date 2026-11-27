/** Environment access. Lazy so `next build` works without every variable set. */
function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return v;
}

export const env = {
  get DATABASE_URL() { return req("DATABASE_URL"); },
  get SESSION_SECRET() { return req("SESSION_SECRET"); },
  get ADMIN_EMAIL() { return req("ADMIN_EMAIL").toLowerCase(); },
  /** Either the JSON itself or a path to the key file. */
  get GOOGLE_SERVICE_ACCOUNT() {
    return process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? process.env.GOOGLE_SERVICE_ACCOUNT_FILE ?? req("GOOGLE_SERVICE_ACCOUNT_FILE");
  },
  get S3_ENDPOINT() { return process.env.S3_ENDPOINT || undefined; },
  get S3_REGION() { return process.env.S3_REGION || "auto"; },
  get S3_BUCKET() { return req("S3_BUCKET"); },
  get S3_ACCESS_KEY_ID() { return req("S3_ACCESS_KEY_ID"); },
  get S3_SECRET_ACCESS_KEY() { return req("S3_SECRET_ACCESS_KEY"); },
  get S3_FORCE_PATH_STYLE() { return process.env.S3_FORCE_PATH_STYLE !== "false"; },
};

/** Tunables (decided in the design review). */
export const config = {
  syncStaleMs: 10 * 60 * 1000,
  streamConvertLimit: 100,
  jobLinkDays: 7,
  passwordCookieDays: 30,
  loginMaxAttempts: 10,
  loginWindowMs: 15 * 60 * 1000,
  webSize: 2048,
  thumbSize: 480,
  previewSize: 2048,
  maxConcurrentConversions: 2,
};
