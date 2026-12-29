import { announcement, Announcer, counterInEnglish } from './announcer';

const v = (lang: string, localService = true) => ({ lang, localService, name: lang }) as SpeechSynthesisVoice;

describe('Annonce vocale', () => {
  it('« C-045 » au « Guichet 3 » se dit « Numéro C 45, Guichet 3 »', () => {
    expect(Announcer.spoken({ number: 'C-045', counterLabel: 'Guichet 3' })).toBe('Numéro C 45, Guichet 3');
  });

  it('ticket pris en anglais : annonce en anglais, « Guichet 3 » devient « counter 3 »', () => {
    expect(Announcer.spoken({ number: 'C-045', counterLabel: 'Guichet 3' }, 'en')).toBe('Number C 45, please go to counter 3');
    expect(counterInEnglish('Guichet 12')).toBe('counter 12');
    // libellé choisi par le client : dit tel quel
    expect(counterInEnglish('Caisse rapide')).toBe('Caisse rapide');
  });

  it('voix de la langue du ticket ; sans voix anglaise, annonce en français plutôt que rien', () => {
    const call = { number: 'C-045', counterLabel: 'Guichet 3', language: 'en' };
    expect(announcement([v('fr-FR'), v('en-GB')], call)).toEqual({ voice: expect.objectContaining({ lang: 'en-GB' }), text: 'Number C 45, please go to counter 3' });
    expect(announcement([v('fr-FR')], call)).toEqual({ voice: expect.objectContaining({ lang: 'fr-FR' }), text: 'Numéro C 45, Guichet 3' });
    expect(announcement([v('fr-FR'), v('en-GB')], { ...call, language: 'fr' })!.text).toBe('Numéro C 45, Guichet 3');
    // langue locale d'un ancien ticket : en français
    expect(announcement([v('fr-FR')], { ...call, language: 'sus' })!.voice.lang).toBe('fr-FR');
    expect(announcement([v('de-DE')], call)).toBeNull();
  });
});
