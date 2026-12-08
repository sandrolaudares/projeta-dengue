import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  output: 'standalone',
  // O app vive em crossgeo.com.br/dengue-mg/ (proxy no crossgeo-site) e em projeta-dengue.fly.dev/dengue-mg. Mantém src/lib/base.ts em sincronia.
  basePath: '/dengue-mg',
  reactStrictMode: true,
  transpilePackages: ['maplibre-gl'],
  // Endereços antigos (projeta-dengue.fly.dev/pt/3d etc.) continuam funcionando, redirecionando para /dengue-mg.
  async redirects() {
    return [
      { source: '/', destination: '/dengue-mg', permanent: false, basePath: false as const },
      { source: '/:locale(pt|en)/:path*', destination: '/dengue-mg/:locale/:path*', permanent: false, basePath: false as const },
      { source: '/data/:path*', destination: '/dengue-mg/data/:path*', permanent: false, basePath: false as const },
    ];
  },
  async rewrites() {
    return [
      { source: '/en/about', destination: '/en/sobre' },
    ];
  },
  webpack: (config) => {
    config.module.rules.push({
      test: /\.geojson$/,
      type: 'json',
    });
    return config;
  },
};

export default withNextIntl(nextConfig);
