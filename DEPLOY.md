# Deploying for free: Vercel + Neon (no card needed)

| Piece | Service | Cost |
|---|---|---|
| Website | Vercel (Hobby) | free (personal, non-commercial use) |
| Database **and** preview storage | Neon (Postgres) | free (0.5 GB) |
| Photos | Your Google Drive | — |

Previews are stored inside the Neon database, so there's no separate storage service to sign up for. Each photo uses roughly 300–350 KB (small thumbnail + large preview), so the free 0.5 GB holds previews for about 1,200–1,400 photos. Deleting a gallery frees its previews; the photos in Drive are never touched.

No background worker runs on Vercel. Drive sync happens when you click **Resync** or a gallery is opened, previews are made the first time a photo is viewed, and converted downloads (JPEG/PNG/WebP) are limited to 30 photos at a time. Original-format downloads have no count limit.

## 1. Database: Neon (2 min)

1. Sign up at <https://neon.tech> → **Create project** (region near you, e.g. AWS Europe/Frankfurt).
2. On the dashboard click **Connect**, tick **Connection pooling**, and copy the connection string, e.g.
   `postgresql://user:pass@ep-xxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`
   This is your `DATABASE_URL`.

Tables are created automatically on every Vercel deploy.

## 2. Vercel environment variables

Vercel → your project → **Settings → Environment Variables** (Production):

| Name | Value |
|---|---|
| `DATABASE_URL` | the Neon pooled connection string |
| `ADMIN_PASSWORD` | your admin password |
| `SESSION_SECRET` | a **new** random string: `openssl rand -base64 32` |
| `APP_URL` | your site address, e.g. `https://photo-delivery-mebi3.vercel.app` |
| `GOOGLE_API_KEY` | your Google API key |

Don't set `WORKER_ENABLED` or any `S3_*` variables.

Google API key: under **API restrictions** keep it limited to *Google Drive API*, but leave **Application restrictions** on *None* (a website restriction blocks the server).

## 3. Deploy

Push to GitHub, or click **Redeploy** in Vercel after adding the variables. Then open `https://<your-site>/admin`, log in, and add a gallery.

## Outgrowing the free space

Move previews to a file storage service by setting `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (any S3-compatible service: Supabase Storage, Cloudflare R2, Firebase/Google Cloud Storage). Existing previews are simply re-made on first view.

For background ZIPs of large converted sets and previews prepared ahead of time, run on Railway with the Dockerfile plus a second service running `npm run worker`, and `WORKER_ENABLED=true` on both.
