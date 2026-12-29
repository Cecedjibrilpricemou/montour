import { Injectable } from '@angular/core';
import type { Call } from './models';

/** « C-045 » se dit « C 45 ». */
export function spokenNumber(number: string): string {
  const [letter, digits] = number.split('-');
  return digits === undefined ? number : `${letter} ${Number(digits)}`;
}

/**
 * Annonce sonore d'un appel au grand écran (slide 3) : carillon, puis annonce vocale en
 * français si le poste dispose d'une voix française. Les annonces enregistrées par des voix
 * natives en soussou, maninka et poular remplaceront la synthèse (phrases assemblées).
 * Sur le mini-PC d'affichage, lancer Chromium avec `--autoplay-policy=no-user-gesture-required`.
 */
@Injectable({ providedIn: 'root' })
export class Announcer {
  private ctx?: AudioContext;

  announce(call: Pick<Call, 'number' | 'counterLabel'>): void {
    this.chime();
    setTimeout(() => this.speak(call), 900);
  }

  /** Signal bref au poste agent : une personne attend (slide 6). */
  alert(): void {
    this.tone([880, 880], 0.18);
  }

  /** « C-045 » se dit « C 45 ». */
  static spoken(call: Pick<Call, 'number' | 'counterLabel'>): string {
    return `Numéro ${spokenNumber(call.number)}, ${call.counterLabel}`;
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

  private speak(call: Pick<Call, 'number' | 'counterLabel'>): void {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith('fr'));
    if (!voice) return;
    const u = new SpeechSynthesisUtterance(Announcer.spoken(call));
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.9;
    synth.speak(u);
  }
}
