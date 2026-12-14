import { Routes } from '@angular/router';
import { accountGuard } from './account/auth';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in | Veil',
    loadComponent: () => import('./account/credentials-page').then((m) => m.CredentialsPage),
  },
  {
    path: 'register',
    title: 'Create account | Veil',
    data: { registration: true },
    loadComponent: () => import('./account/credentials-page').then((m) => m.CredentialsPage),
  },
  {
    path: 'profile',
    title: 'Profile | Veil',
    canActivate: [accountGuard],
    loadComponent: () => import('./account/profile-page').then((m) => m.ProfilePage),
  },
  {
    path: 'sessions',
    title: 'Sessions | Veil',
    canActivate: [accountGuard],
    loadComponent: () => import('./account/sessions-page').then((m) => m.SessionsPage),
  },
  { path: '', pathMatch: 'full', redirectTo: 'profile' },
  { path: '**', redirectTo: 'profile' },
];
