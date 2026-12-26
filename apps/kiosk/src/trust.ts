import { X509Certificate } from 'node:crypto';

export type TrustDecision = 'accept' | 'default';

/**
 * Confiance dans le serveur local de l'agence, dont le certificat HTTPS est signé par l'autorité
 * propre à l'agence (scripts/tls/creer-certificats.sh) plutôt que par une autorité publique.
 *
 * Renvoie 'accept' seulement pour l'adresse du serveur configuré, avec un certificat de serveur
 * (pas d'autorité) signé par cette autorité, en cours de validité et couvrant cette adresse.
 * Sinon 'default' : le système vérifie comme d'habitude (et refuse un certificat inconnu).
 */
export function createServerTrust(caPem: string, serverUrl: string) {
  let ca: X509Certificate;
  try {
    ca = new X509Certificate(caPem);
  } catch {
    throw new Error("Configuration de la borne : caFile ne contient pas un certificat d'autorité lisible");
  }
  if (!ca.ca) throw new Error("Configuration de la borne : caFile n'est pas un certificat d'autorité");
  const host = new URL(serverUrl).hostname.replace(/^\[|\]$/g, '');
  const isIp = /^[\d.]+$/.test(host) || host.includes(':');

  return (hostname: string, certPem: string, now: Date = new Date()): TrustDecision => {
    if (hostname.replace(/^\[|\]$/g, '') !== host) return 'default';
    try {
      const cert = new X509Certificate(certPem);
      if (cert.ca) return 'default';
      if (!cert.checkIssued(ca) || !cert.verify(ca.publicKey)) return 'default';
      if (now < new Date(cert.validFrom) || now > new Date(cert.validTo)) return 'default';
      const covered = isIp ? cert.checkIP(host) : cert.checkHost(host);
      return covered ? 'accept' : 'default';
    } catch {
      return 'default';
    }
  };
}
