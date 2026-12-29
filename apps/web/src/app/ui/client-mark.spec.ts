import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ClientMark } from './client-mark';
import { SectorsStore } from '../core/sectors.store';
import { sectorsFixture } from '../../testing/sectors';

function initials(name: string, sector = 'BANK'): string {
  const fixture = TestBed.createComponent(ClientMark);
  fixture.componentRef.setInput('name', name);
  fixture.componentRef.setInput('sector', sector);
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).querySelector('.initials')!.textContent!.trim();
}

describe('ClientMark', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient()] }));

  it('deux lettres au plus : première et dernière partie significative du nom', () => {
    expect(initials('Hôpital d’essai de Donka', 'HOSPITAL')).toBe('HD');
    expect(initials('Banque Démo')).toBe('BD');
  });

  it('un seul mot (un sigle) : ses deux premières lettres, pour tenir dans la pastille', () => {
    expect(initials('ABC')).toBe('AB');
    expect(initials('Exemplia')).toBe('EX');
  });

  it('couleur de la charte du client ; sinon celle de son secteur ; texte lisible dessus', () => {
    TestBed.inject(SectorsStore).sectors.set(sectorsFixture());
    const fixture = TestBed.createComponent(ClientMark);
    fixture.componentRef.setInput('name', 'Clinique Pasteur');
    fixture.componentRef.setInput('sector', 'CLINIC');
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.style.background).toBe('rgb(123, 63, 160)');
    fixture.componentRef.setInput('color', '#ffd200');
    fixture.detectChanges();
    expect(host.style.background).toBe('rgb(255, 210, 0)');
    expect(host.style.color).not.toBe('rgb(255, 255, 255)');
  });
});
