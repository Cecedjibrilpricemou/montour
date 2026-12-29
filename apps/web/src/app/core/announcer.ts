import { Injectable } from '@angular/core';
import type { UiLanguage } from '@qms/shared';
import { translate } from './i18n';
import { KioskVoice, spokenNumber } from './kiosk-voice';
import type { Call } from './models';

export { spokenNumber };

type Announced = Pick<Call, 'number' | 'counterLabel'> & { language?: string };

/** « Guichet 3 » se dit « counter 3 » en anglais ; un libellé choisi par le client est dit tel quel. */
export function counterInEnglish(label: string): string {
  return label.replace(/^guichet\s+/i, 'counter ');
}

/**
 * Voix et phrase de l'annonce : dans la langue du ticket ; sans voix installée dans cette langue,
 * en français (le numéro doit être entendu). Null si le poste n'a aucune voix utile.
 */
export function announcement(voices: SpeechSynthesisVoice[], call: Announced): { voice: SpeechSynthesisVoice; text: string } | null {
  const lang: UiLanguage = call.language === 'en' ? 'en' : 'fr';
  const voice = KioskVoice.pick(voices, lang);
  if (voice) return { voice, text: Announcer.spoken(call, lang) };
  const fr = lang === 'fr' ? null : KioskVoice.pick(voices, 'fr');
  return fr ? { voice: fr, text: Announcer.spoken(call, 'fr') } : null;
}

/**
 * Annonce sonore d'un appel au grand écran (slide 3) : carillon, puis annonce vocale dans la
 * langue choisie à la borne (français ou anglais). Les annonces enregistrées par des voix
 * natives en soussou, maninka et poular viendront plus tard.
 * Sur le mini-PC d'affichage, lancer Chromium avec `--autoplay-policy=no-user-gesture-required`.
 */
@Injectable({ providedIn: 'root' })
export class Announcer {
  private ctx?: AudioContext;

  announce(call: Announced): void {
    this.chime();
    setTimeout(() => this.speak(call), 900);
  }

  /** Signal bref au poste agent : une personne attend (slide 6). */
  alert(): void {
    this.tone([880, 880], 0.18);
  }

  /** « C-045 » se dit « C 45 ». */
  static spoken(call: Pick<Call, 'number' | 'counterLabel'>, lang: UiLanguage = 'fr'): string {
    const counter = lang === 'en' ? counterInEnglish(call.counterLabel) : call.counterLabel;
    return translate(lang, 'call.voice', { n: spokenNumber(call.number), counter });
  }

  private chime(): void {
    this.tone([659.25, 523.25], 0.35);
  }

  private tone(freqs: number[], step: number): void {
    try {
      this.ctx ??= new AudioContext();
      const now = this.ctx.currentTime;
      const dur = Math.min(0.6, step * 0.9);
      freqs.forEach((freq, i) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.frequency.value = freq;
        osc.type = 'sine';
        gain.gain.setValueAtTime(0.0001, now + i * step);
        gain.gain.exponentialRampToValueAtTime(0.4, now + i * step + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * step + dur);
        osc.connect(gain).connect(this.ctx!.destination);
        osc.start(now + i * step);
        osc.stop(now + i * step + dur + 0.05);
      });
    } catch {
      /* pas de sortie audio : l'affichage suffit */
    }
  }

  private speak(call: Announced): void {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const a = announcement(synth.getVoices(), call);
    if (!a) return;
    const { voice, text } = a;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.9;
    synth.speak(u);
  }
}
