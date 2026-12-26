import { HttpErrorResponse } from '@angular/common/http';
import { apiMessage, isTechnical, OFFLINE, UNEXPECTED } from './api-message';

const http = (status: number, error: unknown = null) => new HttpErrorResponse({ status, error });

describe('Messages d’échec montrés à l’utilisateur', () => {
  it('message écrit pour l’utilisateur : affiché tel quel', () => {
    const m = 'Dossier incomplet : 1 pièce obligatoire manque : Contrat de service signé. Le client n’est pas créé.';
    expect(apiMessage(http(400, { message: m }))).toBe(m);
    expect(apiMessage(http(502, { message: 'L’e-mail d’accès n’a pas pu être envoyé à a@b.gn : rien n’a été créé.' }))).toContain('rien n’a été créé');
    expect(apiMessage(new Error('Code incorrect. 2 essais restants.'))).toBe('Code incorrect. 2 essais restants.');
  });

  it('jamais de jargon : configuration, anglais du serveur, codes système, traces', () => {
    for (const m of [
      'Aucun service d’envoi d’e-mails configuré (MAIL_TRANSPORT)',
      'admin.email must be an email',
      'property agencyCode should not exist',
      'Validation failed (uuid is expected)',
      'ThrottlerException: Too Many Requests',
      'Forbidden resource',
      'Internal server error',
      'connect ECONNREFUSED 127.0.0.1:5432',
      'Cannot GET /api/inconnu',
      'Http failure response for http://localhost/api: 500 Internal Server Error',
      "TypeError: Cannot read properties of undefined (reading 'id')",
    ]) {
      expect(isTechnical(m), m).toBe(true);
    }
    expect(isTechnical('Le code d’agence KALOUM est déjà utilisé chez ce client')).toBe(false);
    expect(isTechnical('Patientez 30 s avant de demander un nouveau code.')).toBe(false);
  });

  it('message technique remplacé par une phrase claire selon la situation', () => {
    expect(apiMessage(http(400, { message: ['admin.email must be an email'] }))).toBe(
      'Certaines informations ne sont pas valides. Vérifiez la saisie puis réessayez.',
    );
    expect(apiMessage(http(403, { message: 'Forbidden resource' }))).toBe('Vous n’avez pas l’autorisation de faire cette action.');
    expect(apiMessage(http(404, { message: 'Cannot GET /api/x' }))).toMatch(/introuvable/);
    expect(apiMessage(http(429, { message: 'ThrottlerException: Too Many Requests' }))).toMatch(/Patientez/);
    expect(apiMessage(http(500, { message: 'Internal server error' }))).toBe(
      'Le service est momentanément indisponible. Réessayez dans quelques minutes.',
    );
    expect(apiMessage(http(502, 'Bad Gateway'))).toMatch(/momentanément indisponible/);
  });

  it('serveur injoignable : la phrase prévue par l’écran, sinon la phrase générale', () => {
    expect(apiMessage(http(0))).toBe(OFFLINE);
    expect(apiMessage(http(0), 'La borne ne joint plus le serveur. Adressez-vous à l’accueil.')).toContain('accueil');
  });

  it('erreur du navigateur : phrase générale', () => {
    expect(apiMessage(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(UNEXPECTED);
    expect(apiMessage('quelque chose')).toBe(UNEXPECTED);
  });
});
