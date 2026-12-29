import { Injectable } from '@angular/core';
import type { UiLanguage } from '@qms/shared';
import { plural, translate } from './i18n';

/** « C-045 » se dit « C 45 ». */
export function spokenNumber(number: string): string {
  const [letter, digits] = number.split('-');
  return digits === undefined ? number : `${letter} ${Number(digits)}`;
}

/** « A, B ou C » (« A, B or C » en anglais). */
function list(items: string[], lang: UiLanguage): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} ${translate(lang, 'kiosk.voice.or')} ${items.at(-1)}`;
}

const lower = (s: string, lang: UiLanguage) => s.charAt(0).toLocaleLowerCase(lang) + s.slice(1);

/**
 * Écran des services : la consigne, puis les services de la page affichée. « Choisissez votre
 * service » convient à toute liste (Caisse à la banque, Radiologie à l'hôpital).
 */
export function servicesPhrase(names: string[], more: boolean, lang: UiLanguage = 'fr'): string {
  const base = translate(lang, 'kiosk.voice.services', { list: list(names, lang) });
  return more ? `${base} ${translate(lang, 'kiosk.voice.moreServices')}` : base;
}

/** Écran des situations prioritaires. */
export function priorityPhrase(labels: string[], lang: UiLanguage = 'fr'): string {
  return translate(lang, 'kiosk.voice.priority', { list: list(labels.map((l) => lower(l, lang)), lang) });
}

/** Ticket : le numéro est dit deux fois, pour qu'on le retienne sans lire. */
export function ticketPhrase(
  r: { number: string; serviceName: string; peopleAhead: number },
  printed: boolean,
  lang: UiLanguage = 'fr',
): string {
  const n = spokenNumber(r.number);
  const ahead = r.peopleAhead === 0 ? translate(lang, 'kiosk.voice.next') : plural(lang, 'kiosk.voice.ahead', r.peopleAhead);
  const end = printed ? translate(lang, 'kiosk.voice.printed') : translate(lang, 'kiosk.voice.notPrinted', { n });
  return translate(lang, 'kiosk.voice.ticket', { n, service: r.serviceName, ahead, end });
}

/** « J'ai un rendez-vous » : les deux façons de donner son code. */
export function visitScanPhrase(lang: UiLanguage = 'fr'): string {
  return translate(lang, 'kiosk.voice.visitScan');
}

/** Rendez-vous reconnu : la personne visitée est prévenue. */
export function visitArrivedPhrase(hostName: string, lang: UiLanguage = 'fr'): string {
  return translate(lang, 'kiosk.voice.visitArrived', { host: hostName });
}

/** « Je viens voir quelqu'un » (sans rendez-vous), une consigne par étape. */
export function walkInHostPhrase(lang: UiLanguage = 'fr'): string {
  return translate(lang, 'kiosk.voice.walkInHost');
}
export function walkInNamePhrase(lang: UiLanguage = 'fr'): string {
  return translate(lang, 'kiosk.voice.walkInName');
}
export function walkInPhonePhrase(lang: UiLanguage = 'fr'): string {
  return translate(lang, 'kiosk.voice.walkInPhone');
}
export function walkInPurposePhrase(lang: UiLanguage = 'fr'): string {
  return translate(lang, 'kiosk.voice.walkInPurpose');
}
export function walkInConfirmPhrase(hostName: string, lang: UiLanguage = 'fr'): string {
  return translate(lang, 'kiosk.voice.walkInConfirm', { host: hostName });
}
/** Demande envoyée : la personne répond, l'accueil transmet. */
export function walkInSentPhrase(hostName: string, lang: UiLanguage = 'fr'): string {
  return translate(lang, 'kiosk.voice.walkInSent', { host: hostName });
}

/** Accent préféré de chaque langue, puis les autres variantes. */
const PREFERRED: Record<UiLanguage, string[]> = { fr: ['fr-fr'], en: ['en-gb', 'en-us'] };

/**
 * Voix de la borne (slide 6 : pictogrammes avec audio), dans la langue choisie par le visiteur,
 * avec une voix du poste. Sans voix installée dans cette langue, la borne reste muette plutôt que
 * de parler avec un accent étranger. Les voix en soussou, maninka et poular viendront plus tard.
 * Sur la borne, lancer Chromium avec `--autoplay-policy=no-user-gesture-required`.
 */
@Injectable({ providedIn: 'root' })
export class KioskVoice {
  private voices: SpeechSynthesisVoice[] = [];
  private lang: UiLanguage = 'fr';

  constructor() {
    const synth = globalThis.speechSynthesis;
    if (!synth) return;
    // Les voix arrivent après le chargement de la page dans Chrome.
    const load = () => (this.voices = synth.getVoices());
    load();
    synth.addEventListener?.('voiceschanged', load);
  }

  /** Accent préféré d'abord, puis toute variante de la langue ; une voix du poste avant une voix en ligne. */
  static pick(voices: SpeechSynthesisVoice[], lang: UiLanguage): SpeechSynthesisVoice | null {
    const preferred = PREFERRED[lang];
    const rank = (v: SpeechSynthesisVoice) => {
      const i = preferred.indexOf(v.lang.toLowerCase().replace('_', '-'));
      return (i < 0 ? preferred.length : i) * 2 + (v.localService ? 0 : 1);
    };
    return voices.filter((v) => v.lang.toLowerCase().startsWith(lang)).sort((a, b) => rank(a) - rank(b))[0] ?? null;
  }

  /** Langue des prochaines consignes (celle choisie par le visiteur). */
  use(lang: UiLanguage): void {
    this.lang = lang;
  }

  speak(text: string): void {
    const synth = globalThis.speechSynthesis;
    const voice = synth && KioskVoice.pick(this.voices, this.lang);
    if (!synth || !voice) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.92;
    synth.speak(u);
  }

  stop(): void {
    globalThis.speechSynthesis?.cancel();
  }
}
