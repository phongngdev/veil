import { Routes } from '@angular/router';
import { accountGuard, guestGuard, signedOutGuard } from './account/auth';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in | Veil',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./account/credentials-page').then((m) => m.CredentialsPage),
  },
  {
    path: 'register',
    title: 'Create account | Veil',
    canActivate: [signedOutGuard],
    data: { registration: true },
    loadComponent: () => import('./account/credentials-page').then((m) => m.CredentialsPage),
  },
  {
    path: 'forgot-password',
    title: 'Reset password | Veil',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./account/forgot-password-page').then((m) => m.ForgotPasswordPage),
  },
  {
    path: 'chats',
    title: 'Chats | Veil',
    canActivate: [accountGuard],
    data: { mode: 'direct' },
    loadComponent: () => import('./chat/chats-page').then((m) => m.ChatsPage),
  },
  {
    path: 'chats/:conversationId',
    title: 'Chats | Veil',
    canActivate: [accountGuard],
    data: { mode: 'direct' },
    loadComponent: () => import('./chat/chats-page').then((m) => m.ChatsPage),
  },
  {
    path: 'groups',
    title: 'Groups | Veil',
    canActivate: [accountGuard],
    data: { mode: 'group' },
    loadComponent: () => import('./chat/chats-page').then((m) => m.ChatsPage),
  },
  {
    path: 'groups/:conversationId',
    title: 'Groups | Veil',
    canActivate: [accountGuard],
    data: { mode: 'group' },
    loadComponent: () => import('./chat/chats-page').then((m) => m.ChatsPage),
  },
  {
    path: 'invite/:code',
    title: 'Join group | Veil',
    canActivate: [accountGuard],
    loadComponent: () => import('./chat/invite-join-page').then((m) => m.InviteJoinPage),
  },
  {
    path: 'friends',
    title: 'Friends | Veil',
    canActivate: [accountGuard],
    loadComponent: () => import('./social/friends-page').then((m) => m.FriendsPage),
  },
  {
    path: 'settings',
    title: 'Settings | Veil',
    canActivate: [accountGuard],
    loadComponent: () => import('./account/settings-page').then((m) => m.SettingsPage),
  },
  {
    path: 'users/:username',
    title: 'Profile | Veil',
    canActivate: [accountGuard],
    loadComponent: () => import('./account/user-profile-page').then((m) => m.UserProfilePage),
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
  {
    path: '',
    pathMatch: 'full',
    title: 'Veil — Private, real-time communication',
    canActivate: [guestGuard],
    loadComponent: () => import('./landing/landing-page').then((m) => m.LandingPage),
  },
  { path: '**', redirectTo: '' },
];
