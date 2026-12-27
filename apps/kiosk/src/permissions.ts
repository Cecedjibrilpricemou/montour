/**
 * Permissions de la fenêtre de la borne : seule la caméra est accordée, et seulement à la page du
 * serveur configuré, pour lire le QR code des rendez-vous (slide 8). Micro, géolocalisation,
 * notifications et le reste sont refusés : par défaut, Electron accorderait tout.
 */
export function allowPermission(permission: string, requestingUrl: string, serverUrl: string, mediaTypes: readonly string[] = []): boolean {
  if (permission !== 'media') return false;
  if (!mediaTypes.length || mediaTypes.some((t) => t !== 'video')) return false;
  return sameOrigin(requestingUrl, serverUrl);
}

/** Vérification sans demande (liste des caméras) : même règle d'origine. */
export function allowPermissionCheck(permission: string, requestingOrigin: string, serverUrl: string): boolean {
  return permission === 'media' && sameOrigin(requestingOrigin, serverUrl);
}

function sameOrigin(url: string, serverUrl: string): boolean {
  try {
    return new URL(url).origin === new URL(serverUrl).origin;
  } catch {
    return false;
  }
}
