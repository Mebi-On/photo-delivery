# Setup

You need **Docker Desktop**, **Node 22** and a **Google account**.

## 1. Google API key (one-time, ~5 minutes)

1. Go to <https://console.cloud.google.com/>, create a project (e.g. "photo-delivery").
2. **APIs & Services → Library** → search **Google Drive API** → **Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**. Copy it.
4. Click the key → **API restrictions → Restrict key → Google Drive API** → Save. (Keeps the key useless for anything else.)

**To publish a gallery:** in Google Drive, right-click the client folder → **Share** → General access: **Anyone with the link** (Viewer) → copy the link.

> The site password protects the gallery page, but anyone who has the *Drive folder link itself* can open it in Drive. Only give clients the site link.
> For truly private folders, use a service account instead: see "Private folders" at the bottom.

## 2. Configure

```bash
cp .env.example .env
```

Fill in:
- `ADMIN_PASSWORD`: the password for `/admin`
- `SESSION_SECRET`: run `openssl rand -base64 32` and paste the result
- `GOOGLE_API_KEY`: from step 1

Leave the rest as they are for local use.

## 3. Run locally (VS Code terminal)

```bash
npm install
docker compose up -d postgres     # database
npm run db:migrate                # create tables (first time / after updates)
npm run dev                       # website → http://localhost:3000
```

That's all: no worker needed. Drive sync runs when you open a gallery or click **Resync**, and previews are made on first view.

- Admin: <http://localhost:3000/admin> → enter `ADMIN_PASSWORD`
- **New gallery** → paste the Drive folder link → send the client the `/g/<slug>` link (+ password if set).
- Portfolio: one "Portfolio" folder with an album subfolder per album, shared "Anyone with the link" → **Admin → Portfolio** → paste its link.

Optional background worker (prepares previews ahead of time, allows converted downloads of 100+ photos): add `WORKER_ENABLED=true` to `.env` and run `npm run worker` in a second terminal. `docker compose up --build` runs everything including the worker.

Media tools for HEIC/RAW/video when converting locally: `brew install ffmpeg libheif`.

## 4. Tests

```bash
npm test
```

## 5. Deploy

Free hosting on Vercel + Neon (no card needed): see [DEPLOY.md](DEPLOY.md).

## Private folders (optional)

1. Google Cloud → **IAM & Admin → Service Accounts → Create** (no roles) → **Keys → Add key → JSON**.
2. Save as `service-account.json` in the project and set `GOOGLE_SERVICE_ACCOUNT_FILE=./service-account.json` in `.env`.
3. Share each folder (Viewer) with the service account's email. When a service account is configured it is used instead of the API key.

## How it behaves (reference)

| Thing | Behaviour |
|---|---|
| Sync | Gallery index refreshes when opened if older than 10 min; "Resync now" in admin |
| Removed from Drive | Hidden from clients; stars/comments kept in admin; restored if the file returns |
| RAW + JPEG same name | One photo; "Original RAW" download option |
| RAW only | Previews and conversions use the camera's embedded JPEG |
| HEIC | Decoded with libheif |
| Video | MP4/MOV/WebM play in the browser; always downloaded as original |
| 1 file / 2+ files | Direct download / streamed ZIP (section folders kept) |
| >100 converted files | Built in background, link valid 7 days |
| Converted files | Colour profile + copyright/camera kept, GPS removed |
| Passwords | 10 tries per 15 min per IP; gallery remembered 30 days, admin 30 days |
