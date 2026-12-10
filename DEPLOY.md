# Deploying for free: Vercel + Neon + Cloudflare R2

| Piece | Service | Free tier |
|---|---|---|
| Website | Vercel (Hobby) | yes (personal, non-commercial use) |
| Database | Neon (Postgres) | yes |
| Thumbnail / ZIP storage | Cloudflare R2 | 10 GB (may ask for a card on file) |
| Photos | Your Google Drive | — |

No background worker runs on Vercel. Drive sync happens when you click **Resync** or a gallery is opened, previews are made the first time a photo is viewed, and converted downloads (JPEG/PNG/WebP) are limited to 30 photos at a time. Original-format downloads have no count limit.

## 1. Database: Neon (2 min)

1. Sign up at <https://neon.tech> → **Create project** (any name, region near you, e.g. Europe/Frankfurt for Lagos).
2. On the dashboard click **Connect**, tick **Connection pooling**, and copy the connection string. It looks like
   `postgresql://user:pass@ep-xxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`
   This is your `DATABASE_URL`.

Tables are created automatically on every Vercel deploy.

## 2. Storage: Cloudflare R2 (5 min)

1. Sign up at <https://dash.cloudflare.com> → **R2 Object Storage** → enable R2 → **Create bucket** named `photo-delivery`.
2. **R2 → Manage API tokens → Create API token**: permission **Object Read & Write**, limited to the `photo-delivery` bucket.
3. Copy the **Access Key ID**, **Secret Access Key** and the **S3 endpoint** (`https://<account-id>.r2.cloudflarestorage.com`).

## 3. Vercel environment variables

Vercel → your project → **Settings → Environment Variables**. Add these for **Production** (and Preview if you like):

| Name | Value |
|---|---|
| `ADMIN_PASSWORD` | your admin password |
| `SESSION_SECRET` | a **new** random string: `openssl rand -base64 32` |
| `APP_URL` | your site address, e.g. `https://photo-delivery-mebi3.vercel.app` |
| `GOOGLE_API_KEY` | your Google API key |
| `DATABASE_URL` | the Neon pooled connection string |
| `S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
| `S3_REGION` | `auto` |
| `S3_BUCKET` | `photo-delivery` |
| `S3_ACCESS_KEY_ID` | from R2 |
| `S3_SECRET_ACCESS_KEY` | from R2 |

Don't set `WORKER_ENABLED`.

Google API key: under **API restrictions** keep it limited to *Google Drive API*, but leave **Application restrictions** on *None*. A website (referrer) restriction blocks the server's requests.

## 4. Deploy

Push to GitHub (or click **Redeploy** in Vercel after adding the variables). Then open `https://<your-site>/admin`, log in, and add a gallery.

## Later: full features on Railway

When you want background ZIPs for large converted sets, HEIC/RAW conversion with the original files, and previews prepared ahead of time, deploy the same repo on Railway (it uses the Dockerfile) with a second service running `npm run worker`, and set `WORKER_ENABLED=true` on both. No code changes needed.
