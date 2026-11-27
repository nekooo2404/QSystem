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
  // Local UI-only runs stay on the web origin and use the existing fallback data.
  async rewrites() {
    const api = process.env.QSYSTEM_API_URL?.trim();
    return api ? [{ source: '/api/:path*', destination: `${api}/:path*` }] : [];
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
