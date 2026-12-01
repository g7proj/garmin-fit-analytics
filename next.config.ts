import type { NextConfig } from "next";

function resolveConnectSources(): string {
  const sources = ["'self'"];
  const rawSupabaseUrl = process.env["NEXT_PUBLIC_SUPABASE_URL"];
  if (rawSupabaseUrl) {
    try {
      const origin = new URL(rawSupabaseUrl).origin;
      if (!sources.includes(origin)) {
        sources.push(origin);
      }
    } catch {
      // Ignore malformed build-time URL; runtime Zod validator enforces valid URLs.
    }
  }
  return `connect-src ${sources.join(" ")}`;
}

const isDev = process.env["NODE_ENV"] !== "production";

const securityHeaders = [
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "no-referrer",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://server.arcgisonline.com https://services.arcgisonline.com https://*.tile.openstreetmap.org",
      "font-src 'self'",
      resolveConnectSources(),
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
