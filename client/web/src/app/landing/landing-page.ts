import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { VeilLogo } from '../core/veil-logo';

interface Capability {
  icon: string;
  title: string;
  description: string;
}

interface Pillar {
  icon: string;
  title: string;
  description: string;
}

@Component({
  imports: [RouterLink, VeilLogo],
  template: `
    <div class="mx-auto max-w-6xl px-5 py-12 sm:py-16 lg:py-20">
      <!-- Hero Section -->
      <section class="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
        <div class="flex flex-col items-start lg:col-span-6">
          <span
            class="veil-enter inline-flex items-center gap-2 rounded-full bg-secondary-container px-3.5 py-1 text-xs font-medium text-on-secondary-container"
          >
            <span class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true"
              >shield</span
            >
            Privacy-oriented communication
          </span>

          <h1
            class="veil-enter mt-5 text-4xl font-bold tracking-tight text-on-surface sm:text-5xl lg:leading-[1.1]"
            style="--veil-delay: 60ms"
          >
            Quiet, reliable messaging.
          </h1>

          <p
            class="veil-enter mt-4 max-w-xl text-base leading-relaxed text-on-surface-variant sm:text-lg"
            style="--veil-delay: 120ms"
          >
            Veil brings real-time direct chats, group spaces, file sharing, and direct WebRTC voice
            and video calls together in a calm, distraction-free workspace.
          </p>

          <div
            class="veil-enter mt-8 flex flex-wrap items-center gap-3"
            style="--veil-delay: 180ms"
          >
            <a routerLink="/register" class="m3-btn-filled px-6 no-underline">
              Create account
              <span class="material-symbols-rounded" style="font-size: 18px" aria-hidden="true"
                >arrow_forward</span
              >
            </a>
            <a routerLink="/login" class="m3-btn-outlined px-6 no-underline">Sign in</a>
          </div>
        </div>

        <!-- Flat UI Preview Window -->
        <div class="veil-enter lg:col-span-6" style="--veil-delay: 180ms" aria-hidden="true">
          <div
            class="overflow-hidden rounded-3xl border border-outline-variant/60 bg-surface-lowest shadow-sm"
          >
            <!-- Top Window Bar -->
            <div
              class="flex items-center justify-between border-b border-outline-variant/50 bg-surface-container px-4 py-2.5"
            >
              <div class="flex items-center gap-1.5">
                <span class="size-2.5 rounded-full bg-outline-variant"></span>
                <span class="size-2.5 rounded-full bg-outline-variant"></span>
                <span class="size-2.5 rounded-full bg-outline-variant"></span>
              </div>
              <span class="text-[11px] font-medium text-on-surface-variant">veil.local/chats</span>
              <span class="size-10"></span>
            </div>

            <!-- App Body Preview -->
            <div class="grid min-h-[20rem] grid-cols-12">
              <!-- Mini Rail -->
              <div
                class="col-span-2 hidden flex-col items-center gap-3 border-r border-outline-variant/50 bg-surface-container/60 py-4 sm:flex"
              >
                <div
                  class="flex size-8 items-center justify-center rounded-xl bg-primary-container text-on-primary-container"
                >
                  <app-veil-logo size="sm" />
                </div>
                <div
                  class="flex size-9 items-center justify-center rounded-xl bg-secondary-container text-on-secondary-container"
                >
                  <span class="material-symbols-rounded filled" style="font-size: 18px"
                    >chat_bubble</span
                  >
                </div>
                <div
                  class="flex size-9 items-center justify-center rounded-xl text-on-surface-variant"
                >
                  <span class="material-symbols-rounded" style="font-size: 18px">group</span>
                </div>
                <div
                  class="flex size-9 items-center justify-center rounded-xl text-on-surface-variant"
                >
                  <span class="material-symbols-rounded" style="font-size: 18px">groups</span>
                </div>
              </div>

              <!-- Thread List -->
              <div
                class="col-span-4 hidden flex-col gap-1.5 border-r border-outline-variant/50 bg-surface-low p-3 sm:flex"
              >
                <div class="px-1.5 pb-1 text-xs font-semibold text-on-surface">Chats</div>
                <div
                  class="flex items-center gap-2.5 rounded-xl bg-secondary-container px-2.5 py-2 text-on-secondary-container"
                >
                  <span
                    class="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-on-primary"
                    >M</span
                  >
                  <div class="min-w-0 flex-1">
                    <div class="truncate text-xs font-semibold">Minh Anh</div>
                    <div class="truncate text-[10px] opacity-80">Ready for the call?</div>
                  </div>
                </div>
                <div class="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-on-surface">
                  <span
                    class="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-highest text-[11px] font-semibold text-on-surface-variant"
                    >K</span
                  >
                  <div class="min-w-0 flex-1">
                    <div class="truncate text-xs font-medium">Khanh</div>
                    <div class="truncate text-[10px] text-on-surface-variant">Shared notes.pdf</div>
                  </div>
                </div>
                <div class="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-on-surface">
                  <span
                    class="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container"
                  >
                    <span class="material-symbols-rounded" style="font-size: 14px">groups</span>
                  </span>
                  <div class="min-w-0 flex-1">
                    <div class="truncate text-xs font-medium">Design Sync</div>
                    <div class="truncate text-[10px] text-on-surface-variant">4 members</div>
                  </div>
                </div>
              </div>

              <!-- Active Chat Pane -->
              <div class="col-span-12 flex flex-col bg-surface sm:col-span-6">
                <div
                  class="flex items-center justify-between border-b border-outline-variant/50 bg-surface-lowest px-3.5 py-2.5"
                >
                  <div class="flex items-center gap-2">
                    <span
                      class="flex size-7 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-on-primary"
                      >M</span
                    >
                    <div>
                      <div class="text-xs font-semibold text-on-surface">Minh Anh</div>
                      <div class="flex items-center gap-1.5 text-[10px] text-on-surface-variant">
                        <span class="size-1.5 rounded-full bg-success"></span>
                        Online
                      </div>
                    </div>
                  </div>
                  <div class="flex items-center gap-1 text-on-surface-variant">
                    <span
                      class="flex size-7 items-center justify-center rounded-full bg-surface-container"
                    >
                      <span class="material-symbols-rounded" style="font-size: 15px">call</span>
                    </span>
                    <span
                      class="flex size-7 items-center justify-center rounded-full bg-surface-container"
                    >
                      <span class="material-symbols-rounded" style="font-size: 15px">videocam</span>
                    </span>
                  </div>
                </div>

                <div class="flex flex-1 flex-col gap-2.5 p-3.5">
                  <div
                    class="max-w-[82%] self-start rounded-2xl rounded-bl-sm bg-surface-container px-3 py-2 text-xs text-on-surface"
                  >
                    Uploaded the updated slides for tomorrow.
                  </div>
                  <div
                    class="max-w-[82%] self-end rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-xs text-on-primary"
                  >
                    Got them! Want to review over a quick screen share?
                  </div>
                  <div
                    class="flex items-center gap-2 self-center rounded-xl border border-outline-variant/60 bg-surface-low px-3 py-1.5 text-[11px] text-on-surface-variant"
                  >
                    <span class="material-symbols-rounded text-primary" style="font-size: 15px"
                      >videocam</span
                    >
                    <span>Video call · 12m 40s</span>
                  </div>
                  <div
                    class="inline-flex items-center gap-2 self-start rounded-2xl rounded-bl-sm bg-surface-container px-3 py-2 text-on-surface-variant"
                  >
                    <span class="veil-typing-dots">
                      <span></span>
                      <span></span>
                      <span></span>
                    </span>
                  </div>
                </div>

                <div
                  class="flex items-center gap-2 border-t border-outline-variant/50 bg-surface-lowest px-3 py-2.5"
                >
                  <div
                    class="flex-1 rounded-xl border border-outline-variant/70 bg-surface-low px-3 py-1.5 text-[11px] text-on-surface-variant"
                  >
                    Write a message…
                  </div>
                  <span
                    class="flex size-7 items-center justify-center rounded-full bg-primary text-on-primary"
                  >
                    <span class="material-symbols-rounded" style="font-size: 14px">send</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Capabilities Grid -->
      <section aria-labelledby="capabilities-heading" class="mt-20 sm:mt-24">
        <div class="veil-scroll-reveal max-w-2xl">
          <h2
            id="capabilities-heading"
            class="text-2xl font-bold tracking-tight text-on-surface sm:text-3xl"
          >
            Built around everyday communication
          </h2>
          <p class="mt-2 text-sm leading-relaxed text-on-surface-variant sm:text-base">
            Focused essentials without clutter or noisy feeds.
          </p>
        </div>

        <div class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          @for (item of capabilities; track item.title) {
            <article
              class="veil-scroll-reveal flex flex-col gap-3 rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6 transition-colors duration-150 hover:border-outline"
            >
              <div
                class="flex size-10 items-center justify-center rounded-xl bg-primary-container text-on-primary-container"
                aria-hidden="true"
              >
                <span class="material-symbols-rounded" style="font-size: 20px">{{
                  item.icon
                }}</span>
              </div>
              <h3 class="text-base font-semibold text-on-surface">{{ item.title }}</h3>
              <p class="text-sm leading-relaxed text-on-surface-variant">{{ item.description }}</p>
            </article>
          }
        </div>
      </section>

      <!-- Privacy & Architecture Strip -->
      <section
        aria-labelledby="principles-heading"
        class="veil-scroll-reveal mt-16 rounded-3xl border border-outline-variant/60 bg-surface-low p-6 sm:mt-20 sm:p-8"
      >
        <h2 id="principles-heading" class="sr-only">Privacy and architecture principles</h2>
        <div class="grid gap-8 md:grid-cols-3">
          @for (pillar of pillars; track pillar.title) {
            <div class="flex flex-col gap-2">
              <div class="flex items-center gap-2 text-primary">
                <span class="material-symbols-rounded" style="font-size: 20px" aria-hidden="true">{{
                  pillar.icon
                }}</span>
                <h3 class="text-sm font-semibold text-on-surface">{{ pillar.title }}</h3>
              </div>
              <p class="text-sm leading-relaxed text-on-surface-variant">
                {{ pillar.description }}
              </p>
            </div>
          }
        </div>
      </section>

      <!-- Closing CTA -->
      <section
        aria-labelledby="cta-heading"
        class="veil-scroll-reveal mt-16 rounded-3xl border border-outline-variant/60 bg-surface-lowest px-6 py-12 text-center sm:mt-20 sm:px-10"
      >
        <h2 id="cta-heading" class="text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
          Start a private conversation
        </h2>
        <p
          class="mx-auto mt-3 max-w-md text-sm leading-relaxed text-on-surface-variant sm:text-base"
        >
          Create your account in moments and connect with the people you trust.
        </p>
        <div class="mt-7 flex flex-wrap items-center justify-center gap-3">
          <a routerLink="/register" class="m3-btn-filled px-6 no-underline">Create account</a>
          <a routerLink="/login" class="m3-btn-text px-5 no-underline">Sign in</a>
        </div>
      </section>

      <!-- Minimalist Footer -->
      <footer
        class="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-outline-variant/50 pt-6 text-xs text-on-surface-variant sm:mt-20"
      >
        <div class="flex items-center gap-2 font-medium text-on-surface">
          <app-veil-logo size="sm" />
          <span>Veil</span>
        </div>
        <p>Privacy-oriented real-time communication</p>
      </footer>
    </div>
  `,
})
export class LandingPage {
  protected readonly capabilities: Capability[] = [
    {
      icon: 'chat_bubble',
      title: 'Real-time messaging',
      description:
        'Instant 1-to-1 delivery over WebSocket with automatic reconnection, offline sync, and duplicate prevention.',
    },
    {
      icon: 'groups',
      title: 'Group spaces',
      description:
        'Create private groups with invite links, member roles, message editing, and validated image or file attachments.',
    },
    {
      icon: 'videocam',
      title: 'Voice, video & screen',
      description:
        'Direct one-to-one calls with camera switching, mute controls, and screen sharing right inside your chat.',
    },
    {
      icon: 'shield',
      title: 'Privacy controls',
      description:
        'Choose who can find you, send friend requests, see your online presence, or receive read receipts.',
    },
    {
      icon: 'contrast',
      title: 'Light & dark surfaces',
      description:
        'Calm, high-contrast flat Material 3 surfaces that adapt automatically to your system preference.',
    },
    {
      icon: 'bolt',
      title: 'Keyboard-first speed',
      description:
        'Jump between chats, friends, groups, and settings instantly with built-in keyboard shortcuts.',
    },
  ];

  protected readonly pillars: Pillar[] = [
    {
      icon: 'hub',
      title: 'Direct WebRTC media',
      description:
        'Calls negotiate peer-to-peer with STUN and short-lived HMAC-signed TURN credentials when relaying is needed.',
    },
    {
      icon: 'visibility_off',
      title: 'Symmetric privacy signals',
      description:
        'When you disable read receipts, you neither send nor view them—clear and predictable for everyone.',
    },
    {
      icon: 'devices',
      title: 'Session-aware authentication',
      description:
        'Rotating refresh tokens, CSRF protection, and a dedicated Sessions view let you revoke access anytime.',
    },
  ];
}
