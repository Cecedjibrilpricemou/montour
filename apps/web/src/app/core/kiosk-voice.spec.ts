import { KioskVoice, priorityPhrase, servicesPhrase, ticketPhrase, visitArrivedPhrase, walkInConfirmPhrase } from './kiosk-voice';

describe('Voix de la borne (français)', () => {
  it('écran des services : la question puis les services de la page', () => {
    expect(servicesPhrase(['Caisse', 'Ouverture de compte', 'Crédit'], false)).toBe(
      'Choisissez votre service : Caisse, Ouverture de compte ou Crédit. Touchez celui qui vous concerne.',
    );
    expect(servicesPhrase(['Caisse'], false)).toBe('Choisissez votre service : Caisse. Touchez celui qui vous concerne.');
  });

  it('plusieurs pages : indique comment voir les autres services', () => {
    expect(servicesPhrase(['Consultation', 'Pharmacie'], true)).toBe(
      'Choisissez votre service : Consultation ou Pharmacie. Touchez celui qui vous concerne. Pour les autres services, touchez : Autres services.',
    );
  });

  it('écran des situations : les situations, puis le grand bouton pour les autres', () => {
    expect(priorityPhrase(['Personne âgée', 'Femme enceinte', 'Urgence'])).toBe(
      'Êtes-vous dans l’une de ces situations : personne âgée, femme enceinte ou urgence ? ' +
        'Sinon, touchez le grand bouton : Non, prendre mon ticket.',
    );
  });

  it('ticket : le numéro dit deux fois, le service, les personnes devant', () => {
    expect(ticketPhrase({ number: 'C-045', serviceName: 'Caisse', peopleAhead: 3 }, true)).toBe(
      'Votre numéro est C 45, pour Caisse. Je répète : C 45. 3 personnes devant vous. ' +
        'Prenez votre ticket : votre numéro sera appelé à l’écran.',
    );
    expect(ticketPhrase({ number: 'K-007', serviceName: 'Crédit', peopleAhead: 0 }, true)).toContain('Vous êtes le prochain.');
    expect(ticketPhrase({ number: 'K-007', serviceName: 'Crédit', peopleAhead: 1 }, true)).toContain('1 personne devant vous.');
  });

  it('ticket non imprimé : invite à retenir le numéro', () => {
    expect(ticketPhrase({ number: 'C-045', serviceName: 'Caisse', peopleAhead: 3 }, false)).toContain(
      'Le ticket n’a pas pu être imprimé : retenez votre numéro, C 45. Il sera appelé à l’écran.',
    );
  });
});

describe('Voix de la borne (anglais)', () => {
  it('les mêmes consignes, en anglais', () => {
    expect(servicesPhrase(['Cash desk', 'Loans'], false, 'en')).toBe('Choose your service: Cash desk or Loans. Touch the one you need.');
    expect(servicesPhrase(['Cash desk'], true, 'en')).toContain('To see the other services, touch: More services.');
    expect(priorityPhrase(['Older person', 'Emergency'], 'en')).toBe(
      'Does one of these apply to you: older person or emergency? If not, touch the big button: No, take my ticket.',
    );
  });

  it('ticket : numéro dit deux fois, personnes devant au singulier comme au pluriel', () => {
    const r = { number: 'C-045', serviceName: 'Cash desk', peopleAhead: 3 };
    expect(ticketPhrase(r, true, 'en')).toBe(
      'Your number is C 45, for Cash desk. Again: C 45. 3 people ahead of you. Take your ticket: your number will be called on the screen.',
    );
    expect(ticketPhrase({ ...r, peopleAhead: 1 }, true, 'en')).toContain('1 person ahead of you.');
    expect(ticketPhrase({ ...r, peopleAhead: 0 }, false, 'en')).toContain('You are next. The ticket could not be printed: remember your number, C 45.');
  });

  it('visiteurs : consignes en anglais', () => {
    expect(visitArrivedPhrase('Mariama Diallo', 'en')).toBe(
      'Welcome. We have told Mariama Diallo you are here. Please take a seat: someone will come for you.',
    );
    expect(walkInConfirmPhrase('Mariama Diallo', 'en')).toBe('Check your details, then touch: Notify Mariama Diallo.');
  });
});

describe('Choix de la voix du poste', () => {
  const v = (lang: string, localService = true, name = lang) => ({ lang, localService, name }) as SpeechSynthesisVoice;

  it('français : fr-FR du poste d’abord ; anglais : en-GB, puis en-US, puis tout anglais', () => {
    const voices = [v('en-US'), v('fr-CA'), v('fr-FR', false), v('fr-FR'), v('en-GB', false), v('en-IN')];
    expect(KioskVoice.pick(voices, 'fr')).toBe(voices[3]);
    expect(KioskVoice.pick(voices, 'en')).toBe(voices[4]);
    expect(KioskVoice.pick([v('en-IN'), v('en-US')], 'en')!.lang).toBe('en-US');
    expect(KioskVoice.pick([v('en-IN')], 'en')!.lang).toBe('en-IN');
  });

  it('pas de voix dans la langue : la borne se tait plutôt que de parler avec un accent étranger', () => {
    expect(KioskVoice.pick([v('fr-FR')], 'en')).toBeNull();
    expect(KioskVoice.pick([v('en-GB')], 'fr')).toBeNull();
  });

  it('parle avec la voix de la langue choisie', () => {
    const spoken: SpeechSynthesisUtterance[] = [];
    const synth = { getVoices: () => [v('fr-FR'), v('en-GB')], speak: (u: SpeechSynthesisUtterance) => spoken.push(u), cancel: vi.fn(), addEventListener: vi.fn() };
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', class { voice: unknown = null; lang = ''; rate = 1; constructor(public text: string) {} });
    try {
      const voice = new KioskVoice();
      voice.speak('Bonjour');
      voice.use('en');
      voice.speak('Hello');
      expect(spoken.map((u) => [u.text, u.lang])).toEqual([['Bonjour', 'fr-FR'], ['Hello', 'en-GB']]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
