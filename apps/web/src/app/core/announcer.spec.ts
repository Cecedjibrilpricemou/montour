import { Announcer } from './announcer';

describe('Annonce vocale', () => {
  it('« C-045 » au « Guichet 3 » se dit « Numéro C 45, Guichet 3 »', () => {
    expect(Announcer.spoken({ number: 'C-045', counterLabel: 'Guichet 3' })).toBe('Numéro C 45, Guichet 3');
  });
});
