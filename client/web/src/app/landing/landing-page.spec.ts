import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LandingPage } from './landing-page';

describe('LandingPage', () => {
  it('renders the hero headline, auth navigation links, and capability cards', () => {
    TestBed.configureTestingModule({
      imports: [LandingPage],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(LandingPage);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toContain('Quiet, reliable messaging.');
    expect(element.querySelector('a[href="/register"]')?.textContent).toContain('Create account');
    expect(element.querySelector('a[href="/login"]')?.textContent).toContain('Sign in');
    expect(element.querySelectorAll('article').length).toBe(6);
  });
});
