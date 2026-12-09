import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));

// En-têtes de sécurité de toutes les pages. Next insère de petits scripts en ligne : 'unsafe-inline' reste
// nécessaire pour les scripts, mais aucun domaine tiers n'est autorisé, hormis les polices Google.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  transpilePackages: [],
  poweredByHeader: false,
  // Image Docker autonome : serveur et dépendances strictement nécessaires (monorepo : racine à deux niveaux).
  output: 'standalone',
  outputFileTracingRoot: join(ici, '../../'),
  // Import de bordereaux CSV et de certificats de RAS (PDF/images) via les server actions.
  experimental: { serverActions: { bodySizeLimit: '6mb' } },
  async headers() {
    return [{
      source: '/:chemin*',
      headers: [
        { key: 'Content-Security-Policy', value: CSP },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
      ],
    }];
  },
};
