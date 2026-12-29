import { Injectable } from '@angular/core';
import { spokenNumber } from './announcer';

/** « A, B ou C » */
function list(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ou ${items.at(-1)}`;
}

const lower = (s: string) => s.charAt(0).toLocaleLowerCase('fr') + s.slice(1);

/**
 * Écran des services : la consigne, puis les services de la page affichée. « Choisissez votre
 * service » convient à toute liste (Caisse à la banque, Radiologie à l'hôpital).
 */
export function servicesPhrase(names: string[], more: boolean): string {
  const base = `Choisissez votre service : ${list(names)}. Touchez celui qui vous concerne.`;
  return more ? `${base} Pour les autres services, touchez : Autres services.` : base;
}

/** Écran des situations prioritaires. */
export function priorityPhrase(labels: string[]): string {
  return (
    `Êtes-vous dans l’une de ces situations : ${list(labels.map(lower))} ? ` +
    'Sinon, touchez le grand bouton : Non, prendre mon ticket.'
  );
}

/** Ticket : le numéro est dit deux fois, pour qu'on le retienne sans lire. */
export function ticketPhrase(r: { number: string; serviceName: string; peopleAhead: number }, printed: boolean): string {
  const n = spokenNumber(r.number);
  const ahead =
    r.peopleAhead === 0 ? 'Vous êtes le prochain.' : r.peopleAhead === 1 ? '1 personne devant vous.' : `${r.peopleAhead} personnes devant vous.`;
  const end = printed
    ? 'Prenez votre ticket : votre numéro sera appelé à l’écran.'
    : `Le ticket n’a pas pu être imprimé : retenez votre numéro, ${n}. Il sera appelé à l’écran.`;
  return `Votre numéro est ${n}, pour ${r.serviceName}. Je répète : ${n}. ${ahead} ${end}`;
}

/** « J'ai un rendez-vous » : les deux façons de donner son code. */
export function visitScanPhrase(): string {
  return 'Vous avez un rendez-vous : présentez devant la caméra le QR code reçu par e-mail, ou tapez votre code, puis touchez : Valider.';
}

/** Rendez-vous reconnu : la personne visitée est prévenue. */
export function visitArrivedPhrase(hostName: string): string {
  return `Bienvenue. Nous avons prévenu ${hostName} de votre arrivée. Installez-vous : on viendra vous chercher.`;
}

/** « Je viens voir quelqu'un » (sans rendez-vous), une consigne par étape. */
export function walkInHostPhrase(): string {
  return 'Vous venez voir quelqu’un : tapez les premières lettres de son nom, puis touchez son nom.';
}
export function walkInNamePhrase(): string {
  return 'Tapez votre prénom et votre nom, puis touchez : Continuer.';
}
export function walkInPhonePhrase(): string {
  return 'Tapez votre numéro de téléphone, puis touchez : Continuer.';
}
export function walkInPurposePhrase(): string {
  return 'Pourquoi venez-vous ? Touchez un motif ou tapez-le, puis touchez : Continuer.';
}
export function walkInConfirmPhrase(hostName: string): string {
  return `Vérifiez vos informations, puis touchez : Prévenir ${hostName}.`;
}
/** Demande envoyée : la personne répond, l'accueil transmet. */
export function walkInSentPhrase(hostName: string): string {
  return `Merci. Nous avons prévenu ${hostName} de votre visite. Installez-vous : l’accueil vous donnera sa réponse.`;
}

/**
 * Voix de la borne (slide 6 : pictogrammes avec audio), en français avec la voix du poste.
 * Sans voix française installée, la borne reste muette plutôt que de parler avec un accent
 * étranger. Les voix natives en soussou, maninka et poular viendront en phase 3 (slide 15).
 * Sur la borne, lancer Chromium avec `--autoplay-policy=no-user-gesture-required`.
 */
@Injectable({ providedIn: 'root' })
export class KioskVoice {
  private voice: SpeechSynthesisVoice | null = null;

  constructor() {
    const synth = globalThis.speechSynthesis;
    if (!synth) return;
    // Les voix arrivent après le chargement de la page dans Chrome.
    const pick = () => (this.voice = KioskVoice.french(synth.getVoices()));
    pick();
    synth.addEventListener?.('voiceschanged', pick);
  }

  /** fr-FR d'abord, puis tout autre français ; une voix du poste avant une voix en ligne. */
  static french(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
    const fr = voices.filter((v) => v.lang.toLowerCase().startsWith('fr'));
    const rank = (v: SpeechSynthesisVoice) => (v.lang.toLowerCase() === 'fr-fr' ? 0 : 2) + (v.localService ? 0 : 1);
    return fr.sort((a, b) => rank(a) - rank(b))[0] ?? null;
  }

  speak(text: string): void {
    const synth = globalThis.speechSynthesis;
    if (!synth || !this.voice) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = this.voice;
    u.lang = this.voice.lang;
    u.rate = 0.92;
    synth.speak(u);
  }

  stop(): void {
    globalThis.speechSynthesis?.cancel();
  }
}
