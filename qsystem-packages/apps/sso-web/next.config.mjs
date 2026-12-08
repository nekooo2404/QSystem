import stylexPlugin from '@stylexswc/nextjs-plugin';

const basePath = (process.env.NEXT_PUBLIC_SSO_BASE_PATH ?? '').trim().replace(/\/+$/, '');

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(basePath ? { basePath } : {}),
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    optimizePackageImports: ['@astryxdesign/core', 'lucide-react'],
  },
  async rewrites() {
    const api = (process.env.SSO_API_URL?.trim() || 'http://localhost:4100').replace(/\/+$/, '');
    return [
      { source: '/sso/:path*', destination: `${api}/sso/:path*` },
      { source: '/oauth/:path*', destination: `${api}/oauth/:path*` },
      { source: '/.well-known/:path*', destination: `${api}/.well-known/:path*` },
    ];
  },
};

export default stylexPlugin({
  useCSSLayers: false,
  rsOptions: {
    unstable_moduleResolution: { type: 'commonJS' },
    exclude: [/node_modules[\\/]@astryxdesign/],
  },
})(nextConfig);
