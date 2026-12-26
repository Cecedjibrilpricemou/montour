/**
 * Contrôle de santé du conteneur : interroge /api/health en local (HTTP ou HTTPS selon la
 * configuration). Le certificat est propre à l'agence ; on ne parle qu'à soi-même (127.0.0.1).
 */
import http from 'node:http';
import https from 'node:https';

const port = Number(process.env.PORT ?? 3004);
const tls = !!process.env.TLS_CERT_FILE;
const req = (tls ? https : http).get(
  { host: '127.0.0.1', port, path: '/api/health', timeout: 4000, rejectUnauthorized: false },
  (res) => process.exit(res.statusCode === 200 ? 0 : 1),
);
req.on('timeout', () => req.destroy());
req.on('error', () => process.exit(1));
