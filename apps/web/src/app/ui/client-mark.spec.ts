import { TestBed } from '@angular/core/testing';
import { ClientMark } from './client-mark';

function initials(name: string, sector = 'BANK'): string {
  const fixture = TestBed.createComponent(ClientMark);
  fixture.componentRef.setInput('name', name);
  fixture.componentRef.setInput('sector', sector);
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).querySelector('.initials')!.textContent!.trim();
}

describe('ClientMark', () => {
  it('deux lettres au plus : première et dernière partie significative du nom', () => {
    expect(initials('Hôpital d’essai de Donka', 'HOSPITAL')).toBe('HD');
    expect(initials('Banque Démo')).toBe('BD');
  });

  it('un seul mot (un sigle) : ses deux premières lettres, pour tenir dans la pastille', () => {
    expect(initials('ABC')).toBe('AB');
    expect(initials('Exemplia')).toBe('EX');
  });

  it('teinte et pictogramme du secteur', () => {
    const fixture = TestBed.createComponent(ClientMark);
    fixture.componentRef.setInput('name', 'Clinique Pasteur');
    fixture.componentRef.setInput('sector', 'CLINIC');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).classList).toContain('s-CLINIC');
  });
});
