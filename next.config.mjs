/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["sharp", "exiftool-vendored", "pg-boss", "archiver"],
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
};
export default nextConfig;
