import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AccountApi } from './account/account-api';
import { Auth } from './account/auth';
import { CallOverlay } from './call/call-overlay';
import { ChatStore, IncomingMessageToast } from './chat/chat-store';
import { I18nService } from './core/i18n/i18n';
import { PresenceTracker } from './core/presence-tracker';
import { ThemeService } from './core/theme';
import { UserAvatar } from './core/user-avatar';
import { VeilLogo } from './core/veil-logo';
import { WsClient } from './core/ws-client';
import { SocialStore } from './social/social-store';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet, UserAvatar, VeilLogo, CallOverlay],
  selector: 'app-root',
  templateUrl: './app.html',
  host: {
    '(window:click)': 'closeMenu()',
    '(window:keydown)': 'onGlobalKeydown($event)',
    '(window:online)': 'onWindowOnline()',
  },
})
export class App {
  protected readonly auth = inject(Auth);
  protected readonly account = inject(AccountApi);
  protected readonly theme = inject(ThemeService);
  protected readonly i18n = inject(I18nService);
  protected readonly social = inject(SocialStore);
  protected readonly chat = inject(ChatStore);
  protected readonly presence = inject(PresenceTracker);
  private readonly ws = inject(WsClient);
  private readonly router = inject(Router);

  private readonly shortcutsDialog = viewChild<ElementRef<HTMLDialogElement>>('shortcutsDialog');

  protected readonly menuOpen = signal(false);
  protected readonly statusText = computed(() => {
    switch (this.presence.effectiveStatus()) {
      case 'online':
        return this.i18n.t('nav.online');
      case 'away':
        return this.i18n.t('nav.away');
      default:
        return this.i18n.t('nav.offline');
    }
  });

  protected readonly shortcuts = computed(() => [
    { keys: 'Alt + 1', action: this.i18n.t('shortcuts.openChats') },
    { keys: 'Alt + 2', action: this.i18n.t('shortcuts.openFriends') },
    { keys: 'Alt + 3', action: this.i18n.t('shortcuts.openGroups') },
    { keys: 'Alt + ,', action: this.i18n.t('shortcuts.openSettings') },
    { keys: 'Ctrl + /  or  ?', action: this.i18n.t('shortcuts.openShortcuts') },
    { keys: 'Enter', action: this.i18n.t('shortcuts.sendMessage') },
    { keys: 'Shift + Enter', action: this.i18n.t('shortcuts.newLine') },
    { keys: 'Esc', action: this.i18n.t('shortcuts.closeOverlay') },
  ]);

  constructor() {
    effect(() => {
      const state = this.auth.state();
      if (state === 'signedIn') {
        void this.account.profile().catch(() => {});
      } else if (state === 'signedOut') {
        this.menuOpen.set(false);
        this.account.clearCachedProfile();
      }
    });

    effect(() => {
      const count = this.auth.state() === 'signedIn' ? this.chat.totalUnreadCount() : 0;
      if (typeof window !== 'undefined') {
        window.veilDesktop?.setBadgeCount?.(count);
      }
    });

    const sub = this.ws.events$.subscribe((event) => {
      if (event.type === 'profile.updated' && this.auth.state() === 'signedIn') {
        void this.account.profile().catch(() => {});
      }
    });
    const unsubscribeDesktopNav =
      typeof window !== 'undefined'
        ? window.veilDesktop?.onNavigate?.((route) => {
            void this.router.navigateByUrl(route);
          })
        : undefined;
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      unsubscribeDesktopNav?.();
    });
  }

  protected toggleMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.menuOpen.update((open) => !open);
  }

  protected closeMenu(): void {
    if (this.menuOpen()) {
      this.menuOpen.set(false);
    }
  }

  protected openMyProfile(): void {
    this.menuOpen.set(false);
    const username = this.account.currentProfile()?.username;
    if (username) {
      void this.router.navigate(['/users', username]);
    } else {
      void this.router.navigate(['/settings']);
    }
  }

  protected openSettings(): void {
    this.menuOpen.set(false);
    void this.router.navigate(['/settings']);
  }

  protected openShortcuts(): void {
    this.menuOpen.set(false);
    this.shortcutsDialog()?.nativeElement.showModal();
  }

  protected toggleAway(): void {
    this.presence.setManualAway(!this.presence.manualAway());
  }

  protected toggleTheme(): void {
    this.theme.toggle();
  }

  protected signOut(): void {
    this.menuOpen.set(false);
    void this.auth.logout();
  }

  protected openToast(toast: IncomingMessageToast): void {
    this.chat.dismissToast();
    const base = toast.kind === 'group' ? '/groups' : '/chats';
    void this.router.navigate([base, toast.conversationId]);
  }

  protected onDialogBackdropClick(event: MouseEvent, dialog: HTMLDialogElement): void {
    if ('closedBy' in HTMLDialogElement.prototype || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) dialog.close();
  }

  protected onWindowOnline(): void {
    if (this.auth.state() === 'unavailable') {
      void this.auth.restore();
    }
  }

  protected onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.closeMenu();
      return;
    }
    if (this.auth.state() !== 'signedIn') return;

    if ((event.ctrlKey || event.metaKey) && event.key === '/') {
      event.preventDefault();
      this.openShortcuts();
      return;
    }

    const target = event.target as HTMLElement | null;
    const editing =
      target !== null &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);
    if (editing) return;

    if (event.altKey && !event.ctrlKey && !event.metaKey) {
      if (event.key === '1') {
        event.preventDefault();
        void this.router.navigate(['/chats']);
      } else if (event.key === '2') {
        event.preventDefault();
        void this.router.navigate(['/friends']);
      } else if (event.key === '3') {
        event.preventDefault();
        void this.router.navigate(['/groups']);
      } else if (event.key === ',') {
        event.preventDefault();
        void this.router.navigate(['/settings']);
      }
      return;
    }

    if (event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      this.openShortcuts();
    }
  }
}
