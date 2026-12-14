/**
 * BUILD_ID changes with every deployment. Pages compare the version they were
 * loaded with against /api/version to tell visitors when to refresh.
 */
const buildId = process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || `local-${Date.now()}`;

/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["sharp", "exiftool-vendored", "pg-boss", "archiver"],
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
};
export default nextConfig;
