import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Auth } from './account/auth';
import { App } from './app';

describe('App', () => {
  it('renders the Veil shell and session restoration status', () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { state: () => 'restoring', access: () => null } },
      ],
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const shell = fixture.nativeElement as HTMLElement;
    expect(shell.querySelector('header a')?.textContent).toContain('Veil');
    expect(shell.querySelector('[role=status]')?.textContent).toContain('Restoring session');
  });
});
