import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // La generación de PDF usa Chromium. En Vercel no se puede empaquetar el
  // navegador de Playwright, así que se usa el binario de @sparticuz/chromium:
  // hay que incluirlo en el trace de las funciones y no dejar que Next lo
  // intente bundlear.
  serverExternalPackages: ["@sparticuz/chromium", "playwright-core", "ffmpeg-static"],
  outputFileTracingIncludes: {
    // playwright-core lee browsers.json en runtime y el trace no lo detecta: sin él, todo PDF falla en Vercel.
    "/api/**/*": ["./node_modules/@sparticuz/chromium/bin/**/*", "./node_modules/playwright-core/*.json"],
    // Binario de ffmpeg (lo descarga el postinstall de ffmpeg-static): solo para transcribir grabaciones.
    "/api/panel/reuniones/[id]/transcribir": ["./node_modules/ffmpeg-static/ffmpeg"],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
    ],
  },
  async redirects() {
    // La pantalla vieja de empaque vive ahora dentro del panel (Operaciones → Empaque).
    return [{ source: "/empaque/:path*", destination: "/panel/empaque", permanent: true }];
  },
  async headers() {
    // CSP se genera por request (con nonce) en proxy.ts, no aquí.
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
      {
        // La página del conductor comparte su ubicación; el resto del sitio la sigue bloqueando.
        source: "/conductor/:path*",
        headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" }],
      },
      {
        // Reuniones en vivo: dictado y grabación usan el micrófono. Solo aquí.
        source: "/panel/reuniones/:path*",
        headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" }],
      },
    ];
  },
};

export default nextConfig;
