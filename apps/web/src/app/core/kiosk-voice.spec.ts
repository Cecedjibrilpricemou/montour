import { priorityPhrase, servicesPhrase, ticketPhrase } from './kiosk-voice';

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
