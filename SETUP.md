# Setup

You need: **Docker Desktop** (for local running), a **Google account** (yours) and later a host such as **Railway** or **Fly.io** plus **Cloudflare R2**.

## 1. Google Cloud project (one-time, ~10 minutes)

1. Go to <https://console.cloud.google.com/>, create a project (e.g. "photo-delivery").
2. **APIs & Services → Library** → enable **Google Drive API**.

### 1a. Service account (reads your Drive)

1. **IAM & Admin → Service Accounts → Create service account**. Name it `gallery`. No roles needed. Done.
2. Open it → **Keys → Add key → Create new key → JSON**. A file downloads.
3. Rename it `service-account.json` and put it in the project folder (it is git-ignored, never commit it).
4. Note its email, e.g. `gallery@photo-delivery.iam.gserviceaccount.com`. The admin page also shows it.

**To publish a gallery:** in Google Drive, right-click the client folder → **Share** → paste that email → **Viewer** → Send (untick "Notify"). Files stay in your Drive and use no extra storage.

### 1b. Google sign-in for the admin area

1. **APIs & Services → OAuth consent screen**: User type **External**, fill app name + your email. Add yourself as a test user. (Sign-in only asks for your email/profile, so it doesn't need Google verification.)
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorised redirect URI: `http://localhost:3000/api/auth/callback/google`
   - Add your production one later: `https://YOUR-DOMAIN/api/auth/callback/google`
3. Copy the **Client ID** and **Client secret**.

## 2. Configure

```bash
cp .env.example .env
```

Fill in `ADMIN_EMAIL` (your Google email), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and two random secrets:

```bash
openssl rand -base64 32   # SESSION_SECRET
openssl rand -base64 32   # NEXTAUTH_SECRET
```

Leave the database and S3 values as they are for local use: docker compose provides Postgres and MinIO.

## 3. Run locally

```bash
docker compose up --build
```

- Site: <http://localhost:3000> (portfolio)
- Admin: <http://localhost:3000/admin> → Sign in with Google
- MinIO console (local thumbnail storage): <http://localhost:9001> (minio / minio-secret)

Create a gallery: **Admin → New gallery** → paste the Drive folder link. The worker indexes the folder and makes previews in the background (refresh after a minute). Then send the client the `/g/<slug>` link and password.

Portfolio: put album folders inside one "Portfolio" folder, share it with the service account, then **Admin → Portfolio** → paste its link.

### Without Docker for the app (optional)

Install `ffmpeg`, `libheif` (`brew install ffmpeg libheif`) and Node 22, keep Postgres + MinIO in Docker:

```bash
docker compose up postgres minio minio-init
npm install
npm run db:migrate
npm run dev        # terminal 1: web
npm run worker     # terminal 2: background jobs
```

## 4. Tests

```bash
npm test
```

Runs unit tests plus database tests against a throwaway Postgres (no Docker needed).

## 5. Deploy (Railway example)

1. **Cloudflare R2**: create a bucket `photo-delivery`, then an API token with Object Read & Write. Note the account endpoint `https://<account-id>.r2.cloudflarestorage.com`.
2. **Railway**: New project → Deploy from GitHub repo → add a **PostgreSQL** plugin.
3. Create **two services from the same repo** (both use the Dockerfile):
   - **web**: default command. Expose port 3000, add your domain.
   - **worker**: start command `npm run worker`.
4. Variables on both services:
   - `DATABASE_URL` (from the Railway Postgres)
   - `ADMIN_EMAIL`, `SESSION_SECRET`, `NEXTAUTH_SECRET`
   - `NEXTAUTH_URL=https://your-domain`
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_SERVICE_ACCOUNT_JSON` = the contents of service-account.json, on one line
   - `S3_ENDPOINT`, `S3_REGION=auto`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
5. Add the production redirect URI to your Google OAuth client (step 1b).

Fly.io works the same way: one app with two process groups (`web` and `worker`).

## How it behaves (reference)

| Thing | Behaviour |
|---|---|
| Sync | Gallery index refreshes when opened if older than 10 min; "Resync now" in admin |
| Removed from Drive | Hidden from clients; stars/comments kept in admin; restored if the file returns |
| RAW + JPEG same name | One photo; "Original RAW" download option |
| RAW only | Previews and conversions use the camera's embedded JPEG |
| HEIC | Decoded with libheif (`heif-dec`/`heif-convert`) |
| Video | MP4/MOV/WebM play in the browser; always downloaded as original |
| 1 file | Direct download |
| 2+ files | Streamed ZIP (section folders kept) |
| >100 converted files | Built in background, link valid 7 days |
| Converted files | Colour profile + copyright/camera kept, GPS removed |
| Password | 10 tries per 15 min per IP; remembered 30 days |
