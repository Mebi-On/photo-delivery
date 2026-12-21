# photo-delivery

Client photo delivery from Google Drive, with a public portfolio.

- **Client galleries** (`/g/<slug>`): a Drive folder per gallery (subfolders become sections), optional password, name + email sign-in, stars, comments, multi-select downloads in Original / Original RAW / JPEG / PNG / WebP at full or web size. 2+ files are delivered as a ZIP; large converted sets are prepared in the background.
- **Portfolio** (`/portfolio`, `/p/<album>`): subfolders of one Drive folder, view only.
- **Admin** (`/admin`): protected by a password from `.env`. Galleries, settings, comments inbox, stars by person + CSV export, download log, visitors, portfolio order and covers.
- Supports JPEG/PNG/WebP/TIFF, HEIC, RAW (embedded previews) and video.

Styling is intentionally absent: this is the functional base.

**Getting started:** see [SETUP.md](SETUP.md). **Deploying:** see [DEPLOY.md](DEPLOY.md).

## Stack

Next.js 15 (App Router) · TypeScript · PostgreSQL + Drizzle ORM · pg-boss (background jobs in Postgres) · sharp, libheif, exiftool, ffmpeg · previews stored in a local folder, the database, or S3-compatible storage · Google Drive API (API key for "anyone with the link" folders, optional service account).

## Layout

```
src/app/            pages, server actions and API routes
  g/[slug]/         client gallery, viewer, download progress
  p/[album]/        portfolio
  admin/            admin area
  api/              media streaming, downloads, job status, auth
src/lib/            drive, sync, media processing, downloads/zip, access control
src/db/             schema + migrations runner (SQL in /drizzle)
src/worker/         background worker (sync, thumbnails, big ZIPs, cleanup)
tests/              unit + Postgres integration tests
```

After changing `src/db/schema.ts`, run `npm run db:generate` to create a new migration.

## Group by person

Each gallery's admin page has a **People** tab. **Group by person** finds faces in your browser (the model is served from this site, in `public/face`, copied there by `npm install`), groups them by person, and lets you name, merge, skip and check people. **Create folders** makes one hidden folder per person plus **One-offs**. After a Resync finds new photos, **Scan new photos** adds them to the people already found. Only face fingerprints are stored; **Forget face data** removes them (folders stay).

## Folder share links

Any folder's ⋯ menu (and each person on the People tab) has **Share link**: a private `/f/…` address showing only that folder's photos, with Copy, WhatsApp, an optional password, **Make new link** and **Turn off link**. Downloads, stars, comments and expiry follow the gallery's settings; visitors show in admin as "Guest N · via <folder> link".
