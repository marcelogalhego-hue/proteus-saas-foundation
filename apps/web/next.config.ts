import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  // Lets a separate deployment of this same checkout (e.g. a staging
  // instance run via `next start` behind a reverse proxy) build into its
  // own directory instead of `.next` — the one the local `next dev` server
  // owns. Unset (the default for dev and any plain production build run
  // from this checkout) keeps the standard `.next` behavior unchanged.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),

  async headers() {
    // Opt-in only: sends `X-Robots-Tag` on every response, but only when
    // explicitly enabled (a staging deployment's own env). Absent this
    // variable, behavior is completely unchanged — never set for local dev
    // or a real production deployment.
    if (process.env.PROTEUS_NOINDEX !== "1") return [];
    return [
      {
        source: "/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
