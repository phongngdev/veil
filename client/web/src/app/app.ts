import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Auth } from './account/auth';
import { ChatStore } from './chat/chat-store';
import { ThemeService } from './core/theme';
import { SocialStore } from './social/social-store';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {
  protected readonly auth = inject(Auth);
  protected readonly theme = inject(ThemeService);
  protected readonly social = inject(SocialStore);
  protected readonly chat = inject(ChatStore);
}
