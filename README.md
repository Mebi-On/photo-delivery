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
