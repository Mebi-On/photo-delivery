# One image for both the web app and the worker.
FROM node:22-bookworm-slim AS base
# ffmpeg: video thumbnails · libheif-examples: HEIC decoding (heif-convert) · perl: exiftool (RAW previews)
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libheif-examples perl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build

FROM base AS run
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY . .
EXPOSE 3000
# Default: web server (runs migrations first). The worker overrides this command.
CMD ["sh", "-c", "npm run db:migrate && npm start"]
