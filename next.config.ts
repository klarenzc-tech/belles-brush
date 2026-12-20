import type { NextConfig } from "next";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseImagePattern = supabaseUrl
  ? [{ protocol: "https" as const, hostname: new URL(supabaseUrl).hostname, pathname: "/storage/v1/object/public/bb-media/**" }]
  : [];

const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: "security",
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: supabaseImagePattern,
  },
  poweredByHeader: false,
};

export default nextConfig;
