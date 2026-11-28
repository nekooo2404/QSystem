import stylexPlugin from '@stylexswc/nextjs-plugin';

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['@qsystem/contracts'],
  onDemandEntries: {
    maxInactiveAge: 60 * 1000,
    pagesBufferLength: 2,
  },
  experimental: {
    optimizePackageImports: ['@astryxdesign/core', 'lucide-react'],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'Content-Security-Policy-Report-Only',
            value: "require-trusted-types-for 'script'",
          },
        ],
      },
    ];
  },
  // Same-origin proxy is enabled only when the deployment provides an API URL.
  // Keep `/api/v1/:path*` mapped 1:1 to `${api}/api/v1/:path*` BEFORE the legacy
  // `/api/:path*` -> `${api}/:path*` fallback so v1 routes never lose their `/api` prefix.
  async rewrites() {
    const api = process.env.QSYSTEM_API_URL?.trim().replace(/\/+$/, '');
    return api
      ? [
          { source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` },
          { source: '/api/:path*', destination: `${api}/:path*` },
        ]
      : [];
  },
};

export default stylexPlugin({
  // Emit unlayered StyleX rules above Astryx's `@layer reset/astryx-base/astryx-theme`
  // so `_stylex-webpack-generated.css` chunk order never drops app rules below astryx-base.
  useCSSLayers: false,
  rsOptions: {
    aliases: { '@/*': ['./src/*'] },
    unstable_moduleResolution: { type: 'commonJS' },
    exclude: [/node_modules[\\/]@astryxdesign/],
  },
})(nextConfig);
