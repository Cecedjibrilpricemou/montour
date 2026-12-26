import type { Sector } from './domain.ts';

/**
 * Pièces du dossier d'un client, demandées par l'éditeur avant ou pendant l'ouverture de son
 * compte. Liste proposée pour la Guinée, à valider avec le service juridique de l'éditeur : elle
 * se complète ici, sans autre changement de code.
 */
export interface ClientDocument {
  /** Identifiant stable, enregistré avec le client. */
  code: string;
  label: string;
  /** Ce qui est attendu exactement (validité, signataire…). */
  hint: string;
  /** Obligatoire pour un dossier complet ; sinon conseillé. */
  required: boolean;
}

const RCCM = (required: boolean, hint = 'Registre du commerce et du crédit mobilier, daté de moins de 3 mois.'): ClientDocument => ({
  code: 'RCCM',
  label: 'Extrait du RCCM',
  hint,
  required,
});
const NIF = (required: boolean): ClientDocument => ({
  code: 'NIF',
  label: 'Attestation d’immatriculation fiscale (NIF)',
  hint: 'Numéro d’identification fiscale de l’établissement.',
  required,
});
const STATUTS: ClientDocument = {
  code: 'STATUTS',
  label: 'Statuts de la société',
  hint: 'Copie à jour, certifiée conforme.',
  required: true,
};
const REPRESENTANT: ClientDocument = {
  code: 'ID_REPRESENTANT',
  label: 'Pièce d’identité du représentant légal',
  hint: 'Carte d’identité ou passeport en cours de validité du signataire du contrat.',
  required: true,
};
const DESIGNATION: ClientDocument = {
  code: 'DESIGNATION_ADMIN',
  label: 'Lettre de désignation de l’administrateur de la plateforme',
  hint: 'Signée par le représentant légal : nom, fonction et e-mail professionnel de la personne qui recevra l’accès.',
  required: true,
};
const CONTRAT: ClientDocument = {
  code: 'CONTRAT',
  label: 'Contrat de service signé',
  hint: 'Ou bon de commande signé et cacheté.',
  required: true,
};
const SITES: ClientDocument = {
  code: 'LISTE_SITES',
  label: 'Liste des agences ou sites à équiper',
  hint: 'Adresse, nombre de guichets et services de chacun : prépare l’installation des bornes et des écrans.',
  required: false,
};

export const CLIENT_DOCUMENTS: Readonly<Partial<Record<Sector, readonly ClientDocument[]>>> = {
  BANK: [
    RCCM(true),
    NIF(true),
    STATUTS,
    {
      code: 'AGREMENT_BCRG',
      label: 'Agrément de la Banque centrale (BCRG)',
      hint: 'Décision d’agrément de l’établissement de crédit.',
      required: true,
    },
    REPRESENTANT,
    DESIGNATION,
    CONTRAT,
    SITES,
  ],
  CLINIC: [
    RCCM(true),
    NIF(true),
    STATUTS,
    {
      code: 'AUTORISATION_SANTE',
      label: 'Autorisation d’ouverture et d’exploitation',
      hint: 'Délivrée par le ministère de la Santé.',
      required: true,
    },
    REPRESENTANT,
    DESIGNATION,
    CONTRAT,
    SITES,
  ],
  HOSPITAL: [
    {
      code: 'ACTE_CREATION',
      label: 'Acte de création de l’établissement',
      hint: 'Décret ou arrêté pour un hôpital public ; autorisation du ministère de la Santé pour un hôpital privé.',
      required: true,
    },
    {
      code: 'NOMINATION_DIRECTEUR',
      label: 'Acte de nomination du directeur',
      hint: 'Hôpital public : il tient lieu de statuts et désigne le signataire.',
      required: false,
    },
    RCCM(false, 'Hôpital privé seulement, daté de moins de 3 mois.'),
    NIF(false),
    REPRESENTANT,
    DESIGNATION,
    CONTRAT,
    SITES,
  ],
};

/** Pièces demandées pour un secteur (aucune si le secteur n'a pas de liste). */
export function clientDocuments(sector: Sector | string): readonly ClientDocument[] {
  return CLIENT_DOCUMENTS[sector as Sector] ?? [];
}

/** Pièces obligatoires pas encore reçues. */
export function missingDocuments(sector: Sector | string, received: readonly string[]): ClientDocument[] {
  return clientDocuments(sector).filter((d) => d.required && !received.includes(d.code));
}

/** Codes inconnus pour ce secteur (saisie à refuser). */
export function unknownDocuments(sector: Sector | string, codes: readonly string[]): string[] {
  const known = new Set(clientDocuments(sector).map((d) => d.code));
  return codes.filter((c) => !known.has(c));
}
