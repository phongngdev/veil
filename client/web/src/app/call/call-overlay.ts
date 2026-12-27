import { Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { I18nService } from '../core/i18n/i18n';
import { UserAvatar } from '../core/user-avatar';
import { CallSnakeGame } from './call-snake-game';
import { CallStore } from './call-store';
import { FaceAvatarPreset } from './face-avatar-renderer';
import { RemoteFaceAvatar } from './remote-face-avatar';

type SinkCapableElement = HTMLMediaElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

@Component({
  selector: 'app-call-overlay',
  imports: [UserAvatar, CallSnakeGame, RemoteFaceAvatar],
  template: `
    @let phase = callStore.phase();
    @let call = callStore.activeCall();

    @if (phase === 'incoming' && call) {
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby="incoming-call-title"
        aria-live="assertive"
        class="veil-pop fixed top-4 right-4 left-4 z-50 mx-auto max-w-sm rounded-3xl border border-outline-variant/60 bg-surface-high p-4 shadow-2xl md:left-auto"
      >
        <div class="flex items-center gap-3">
          <app-user-avatar
            [userId]="call.peer.id"
            [name]="call.peer.displayName"
            [hasAvatar]="call.peer.hasAvatar"
            size="md"
          />
          <div class="min-w-0 flex-1">
            <h2 id="incoming-call-title" class="truncate text-base font-semibold">
              {{ call.peer.displayName }}
            </h2>
            <p class="text-xs text-on-surface-variant">
              {{
                call.mediaType === 'video'
                  ? i18n.t('call.incomingVideo')
                  : i18n.t('call.incomingVoice')
              }}
            </p>
          </div>
        </div>
        <div class="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            class="m3-btn-danger"
            [attr.aria-label]="i18n.t('call.decline')"
            (click)="callStore.rejectCall()"
          >
            <span class="material-symbols-rounded" aria-hidden="true">call_end</span>
            {{ i18n.t('call.decline') }}
          </button>
          @if (call.mediaType === 'video') {
            <button
              type="button"
              class="m3-btn-tonal"
              [attr.aria-label]="i18n.t('call.voiceOnly')"
              (click)="callStore.acceptCall(false)"
            >
              <span class="material-symbols-rounded" aria-hidden="true">call</span>
              {{ i18n.t('call.voiceOnly') }}
            </button>
            <button
              type="button"
              class="m3-btn-filled"
              [attr.aria-label]="i18n.t('call.accept')"
              (click)="callStore.acceptCall(true)"
            >
              <span class="material-symbols-rounded" aria-hidden="true">videocam</span>
              {{ i18n.t('call.accept') }}
            </button>
          } @else {
            <button
              type="button"
              class="m3-btn-filled"
              [attr.aria-label]="i18n.t('call.accept')"
              (click)="callStore.acceptCall(false)"
            >
              <span class="material-symbols-rounded" aria-hidden="true">call</span>
              {{ i18n.t('call.accept') }}
            </button>
          }
        </div>
      </div>
    } @else if (
      call &&
      (phase === 'outgoing' ||
        phase === 'connecting' ||
        phase === 'active' ||
        phase === 'reconnecting')
    ) {
      @if (callStore.minimized()) {
        <div
          role="region"
          aria-label="Active call bar"
          class="veil-pop fixed top-4 right-4 z-50 flex items-center gap-3 rounded-full border border-outline-variant/60 bg-surface-high py-2 pr-2 pl-3 shadow-xl"
        >
          <video
            #remoteVideo
            autoplay
            playsinline
            class="pointer-events-none absolute size-px opacity-0"
          ></video>
          <app-user-avatar
            [userId]="call.peer.id"
            [name]="call.peer.displayName"
            [hasAvatar]="call.peer.hasAvatar"
            size="sm"
          />
          <div class="min-w-0 pr-1">
            <p class="max-w-36 truncate text-xs font-semibold">{{ call.peer.displayName }}</p>
            <p class="text-[11px] text-on-surface-variant">{{ statusSubtitle() }}</p>
          </div>
          <button
            type="button"
            class="m3-icon-btn size-9"
            [attr.aria-label]="callStore.audioMuted() ? i18n.t('call.unmute') : i18n.t('call.mute')"
            [attr.aria-pressed]="callStore.audioMuted()"
            (click)="callStore.toggleMute()"
          >
            <span class="material-symbols-rounded" aria-hidden="true">
              {{ callStore.audioMuted() ? 'mic_off' : 'mic' }}
            </span>
          </button>
          <button
            type="button"
            class="m3-icon-btn size-9"
            [attr.aria-label]="i18n.t('call.expand')"
            (click)="callStore.setMinimized(false)"
          >
            <span class="material-symbols-rounded" aria-hidden="true">open_in_full</span>
          </button>
          <button
            type="button"
            class="inline-flex size-9 cursor-pointer items-center justify-center rounded-full bg-error text-on-error transition hover:opacity-90"
            [attr.aria-label]="i18n.t('call.hangup')"
            (click)="callStore.hangup()"
          >
            <span class="material-symbols-rounded" aria-hidden="true">call_end</span>
          </button>
        </div>
      } @else {
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="active-call-title"
          class="fixed inset-0 z-50 flex flex-col bg-surface-dim/95 text-on-surface backdrop-blur-md"
        >
          <header
            class="flex items-center justify-between gap-3 border-b border-outline-variant/40 bg-surface-lowest/80 px-5 py-3"
          >
            <div class="flex min-w-0 items-center gap-3">
              <app-user-avatar
                [userId]="call.peer.id"
                [name]="call.peer.displayName"
                [hasAvatar]="call.peer.hasAvatar"
                size="sm"
              />
              <div class="min-w-0">
                <h2 id="active-call-title" class="truncate text-base font-semibold">
                  {{ call.peer.displayName }}
                </h2>
                <p class="text-xs text-on-surface-variant">{{ statusSubtitle() }}</p>
              </div>
            </div>
            <div class="flex items-center gap-2">
              @if (callStore.peerMediaState().audioMuted) {
                <span
                  class="inline-flex items-center gap-1 rounded-full bg-surface-container px-2.5 py-1 text-xs text-on-surface-variant"
                >
                  <span class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true"
                    >mic_off</span
                  >
                  {{ i18n.t('call.peerMuted') }}
                </span>
              }
              <button
                type="button"
                class="m3-icon-btn"
                [attr.aria-label]="i18n.t('call.minimize')"
                (click)="callStore.setMinimized(true)"
              >
                <span class="material-symbols-rounded" aria-hidden="true"
                  >picture_in_picture_alt</span
                >
              </button>
            </div>
          </header>

          @if (callStore.error()) {
            <p role="alert" class="m3-error-banner mx-auto mt-3 max-w-md">
              {{ callStore.error() }}
            </p>
          }

          <div
            class="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-8 overflow-hidden p-4 sm:flex-row sm:gap-12"
          >
            <video
              #remoteVideo
              autoplay
              playsinline
              [class]="
                showRemoteVideo()
                  ? 'max-h-full max-w-full rounded-3xl bg-black object-contain shadow-2xl'
                  : 'pointer-events-none absolute size-px opacity-0'
              "
            ></video>

            @let peerAv = callStore.peerAvatar();
            @if (!showRemoteVideo() && peerAv) {
              <app-remote-face-avatar
                [preset]="peerAv.preset"
                [expression]="peerAv.expression"
                class="h-full max-h-[540px] w-full max-w-[720px] overflow-hidden rounded-3xl shadow-2xl"
              />
            } @else if (!showRemoteVideo()) {
              <div class="flex flex-col items-center gap-4 text-center">
                <div
                  [class]="
                    'rounded-full p-2 ' +
                    (phase === 'outgoing' || phase === 'connecting'
                      ? 'animate-pulse ring-4 ring-primary/30'
                      : 'ring-2 ring-outline-variant/60')
                  "
                >
                  <app-user-avatar
                    [userId]="call.peer.id"
                    [name]="call.peer.displayName"
                    [hasAvatar]="call.peer.hasAvatar"
                    size="lg"
                  />
                </div>
                <div>
                  <p class="text-xl font-semibold">{{ call.peer.displayName }}</p>
                  <p class="mt-1 text-sm text-on-surface-variant">{{ statusSubtitle() }}</p>
                </div>
              </div>
            }

            @if (showLocalVideo()) {
              <div
                class="absolute right-5 bottom-5 overflow-hidden rounded-2xl border border-outline-variant/70 bg-black shadow-xl"
              >
                <video
                  #localVideo
                  autoplay
                  playsinline
                  muted
                  [class]="
                    'h-32 w-44 object-cover sm:h-40 sm:w-56 ' +
                    (callStore.screenSharing() || callStore.faceAvatar() !== 'off'
                      ? ''
                      : '-scale-x-100')
                  "
                ></video>
                @if (callStore.screenSharing()) {
                  <span
                    class="absolute bottom-1.5 left-2 rounded-full bg-surface-high/90 px-2 py-0.5 text-[11px] font-medium text-on-surface"
                  >
                    {{ i18n.t('call.sharingScreen') }}
                  </span>
                }
              </div>
            }

            @if (!snakeOpen()) {
              <button
                type="button"
                class="absolute bottom-4 left-4 z-10 inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-outline-variant/30 bg-surface-high/40 text-on-surface opacity-25 backdrop-blur-sm transition hover:opacity-85 focus-visible:opacity-90"
                [attr.aria-label]="i18n.t('call.snakeOpen')"
                [attr.title]="i18n.t('call.snakeOpen')"
                (click)="snakeOpen.set(true)"
              >
                <svg
                  viewBox="0 0 24 24"
                  class="size-5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 17c0-2 1.8-3 4-3h5c2.2 0 4-1 4-3s-1.8-3-4-3h-4a3 3 0 1 1 0-6h5" />
                  <circle cx="17" cy="5" r="1.4" fill="currentColor" stroke="none" />
                  <path d="M18.6 5H21" />
                </svg>
              </button>
            } @else if (showRemoteVideo()) {
              <div
                class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4"
              >
                <app-call-snake-game class="pointer-events-auto" (closed)="snakeOpen.set(false)" />
              </div>
            } @else {
              <app-call-snake-game class="relative z-20" (closed)="snakeOpen.set(false)" />
            }
          </div>

          <footer
            class="relative border-t border-outline-variant/40 bg-surface-lowest/90 px-4 py-4"
          >
            @if (avatarMenuOpen()) {
              <div
                role="region"
                [attr.aria-label]="i18n.t('call.avatarTitle')"
                class="mx-auto mb-3 max-w-md rounded-2xl border border-outline-variant/60 bg-surface-high p-3.5 shadow-xl"
              >
                <div class="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <span
                      class="block text-xs font-semibold uppercase tracking-wide text-on-surface-variant"
                    >
                      {{ i18n.t('call.avatarTitle') }}
                    </span>
                    <span class="text-[11px] text-on-surface-variant">
                      {{ i18n.t('call.avatarHint') }}
                    </span>
                  </div>
                  <button
                    type="button"
                    class="m3-btn-text py-0.5 text-xs"
                    (click)="avatarMenuOpen.set(false)"
                  >
                    Done
                  </button>
                </div>

                @if (callStore.faceAvatarLoading()) {
                  <p class="mb-2 text-xs text-primary">{{ i18n.t('call.avatarLoading') }}</p>
                }

                <div class="grid grid-cols-4 gap-2">
                  @for (option of avatarOptions; track option.id) {
                    <button
                      type="button"
                      [disabled]="callStore.faceAvatarLoading()"
                      [class]="
                        'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-2.5 text-[11px] font-medium transition disabled:cursor-wait disabled:opacity-60 ' +
                        (callStore.faceAvatar() === option.id
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-outline-variant/50 bg-surface-container text-on-surface hover:bg-surface-container-highest')
                      "
                      [attr.aria-pressed]="callStore.faceAvatar() === option.id"
                      (click)="selectAvatar(option.id)"
                    >
                      <span class="text-lg leading-none" aria-hidden="true">{{ option.icon }}</span>
                      <span class="truncate">{{ i18n.t(option.labelKey) }}</span>
                    </button>
                  }
                </div>
              </div>
            }

            @if (devicesOpen()) {
              <div
                role="region"
                aria-label="Audio and video devices"
                class="mx-auto mb-3 max-w-md rounded-2xl border border-outline-variant/60 bg-surface-high p-3.5 shadow-xl"
              >
                <div class="mb-2 flex items-center justify-between">
                  <span
                    class="text-xs font-semibold uppercase tracking-wide text-on-surface-variant"
                  >
                    Media devices
                  </span>
                  <button
                    type="button"
                    class="m3-btn-text py-0.5 text-xs"
                    (click)="devicesOpen.set(false)"
                  >
                    Done
                  </button>
                </div>
                <div class="space-y-2.5 text-xs">
                  @if (callStore.audioInputs().length > 0) {
                    <label class="block">
                      <span class="mb-1 block text-on-surface-variant">Microphone</span>
                      <select
                        class="m3-input py-1.5 text-xs"
                        [value]="callStore.selectedAudioInputId()"
                        (change)="callStore.switchAudioInput($any($event.target).value)"
                      >
                        @for (dev of callStore.audioInputs(); track dev.deviceId) {
                          <option [value]="dev.deviceId">
                            {{ dev.label || 'Microphone ' + ($index + 1) }}
                          </option>
                        }
                      </select>
                    </label>
                  }
                  @if (callStore.videoInputs().length > 0) {
                    <label class="block">
                      <span class="mb-1 block text-on-surface-variant">Camera</span>
                      <select
                        class="m3-input py-1.5 text-xs"
                        [value]="callStore.selectedVideoInputId()"
                        (change)="callStore.switchVideoInput($any($event.target).value)"
                      >
                        @for (dev of callStore.videoInputs(); track dev.deviceId) {
                          <option [value]="dev.deviceId">
                            {{ dev.label || 'Camera ' + ($index + 1) }}
                          </option>
                        }
                      </select>
                    </label>
                  }
                  @if (supportsSinkId() && callStore.audioOutputs().length > 0) {
                    <label class="block">
                      <span class="mb-1 block text-on-surface-variant">Speaker</span>
                      <select
                        class="m3-input py-1.5 text-xs"
                        [value]="callStore.selectedAudioOutputId()"
                        (change)="callStore.switchAudioOutput($any($event.target).value)"
                      >
                        @for (dev of callStore.audioOutputs(); track dev.deviceId) {
                          <option [value]="dev.deviceId">
                            {{ dev.label || 'Speaker ' + ($index + 1) }}
                          </option>
                        }
                      </select>
                    </label>
                  }
                </div>
              </div>
            }

            <div class="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                [class]="
                  callStore.audioMuted()
                    ? 'm3-btn-filled bg-error-container text-on-error-container'
                    : 'm3-btn-tonal'
                "
                [attr.aria-label]="
                  callStore.audioMuted() ? i18n.t('call.unmute') : i18n.t('call.mute')
                "
                [attr.aria-pressed]="callStore.audioMuted()"
                (click)="callStore.toggleMute()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">
                  {{ callStore.audioMuted() ? 'mic_off' : 'mic' }}
                </span>
                <span class="hidden sm:inline">{{
                  callStore.audioMuted() ? i18n.t('call.unmute') : i18n.t('call.mute')
                }}</span>
              </button>

              <button
                type="button"
                [class]="callStore.videoEnabled() ? 'm3-btn-filled' : 'm3-btn-tonal'"
                [attr.aria-label]="
                  callStore.videoEnabled() ? i18n.t('call.cameraOff') : i18n.t('call.cameraOn')
                "
                [attr.aria-pressed]="callStore.videoEnabled()"
                (click)="callStore.toggleVideo()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">
                  {{ callStore.videoEnabled() ? 'videocam' : 'videocam_off' }}
                </span>
                <span class="hidden sm:inline">Camera</span>
              </button>

              <button
                type="button"
                [class]="callStore.faceAvatar() !== 'off' ? 'm3-btn-filled' : 'm3-btn-tonal'"
                [attr.aria-label]="i18n.t('call.avatarTitle')"
                [attr.aria-expanded]="avatarMenuOpen()"
                (click)="toggleAvatarMenu()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">masks</span>
                <span class="hidden sm:inline">{{ i18n.t('call.avatar') }}</span>
              </button>

              <button
                type="button"
                [class]="callStore.screenSharing() ? 'm3-btn-filled' : 'm3-btn-tonal'"
                [disabled]="phase !== 'active' && phase !== 'reconnecting'"
                [attr.aria-label]="
                  callStore.screenSharing()
                    ? i18n.t('call.stopSharing')
                    : i18n.t('call.shareScreen')
                "
                [attr.aria-pressed]="callStore.screenSharing()"
                (click)="callStore.toggleScreenShare()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">
                  {{ callStore.screenSharing() ? 'stop_screen_share' : 'present_to_all' }}
                </span>
                <span class="hidden sm:inline">Share</span>
              </button>

              <button
                type="button"
                class="m3-btn-tonal"
                aria-label="Choose audio or video devices"
                [attr.aria-expanded]="devicesOpen()"
                (click)="toggleDevices()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">tune</span>
                <span class="hidden sm:inline">Devices</span>
              </button>

              <button
                type="button"
                class="m3-btn-danger"
                aria-label="End call"
                (click)="callStore.hangup()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">call_end</span>
                <span>{{ i18n.t('call.hangup') }}</span>
              </button>
            </div>
          </footer>
        </div>
      }
    } @else if (phase === 'ended' && (callStore.error() || call?.endReason)) {
      <div
        role="status"
        [class]="
          callStore.error()
            ? 'fixed top-4 right-4 z-50 flex items-center gap-3 rounded-2xl border border-error/50 bg-surface-high px-4 py-3 text-sm shadow-xl'
            : 'fixed top-4 right-4 z-50 flex items-center gap-3 rounded-2xl border border-outline-variant/60 bg-surface-high px-4 py-3 text-sm shadow-xl'
        "
      >
        <span
          [class]="
            callStore.error()
              ? 'material-symbols-rounded text-error'
              : 'material-symbols-rounded text-on-surface-variant'
          "
          aria-hidden="true"
        >
          {{ callStore.error() ? 'error_outline' : 'call_end' }}
        </span>
        <span>{{ endedBannerText() }}</span>
        <button
          type="button"
          class="m3-icon-btn size-7"
          aria-label="Dismiss call status"
          (click)="callStore.dismissEnded()"
        >
          <span class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true"
            >close</span
          >
        </button>
      </div>
    }
  `,
})
export class CallOverlay {
  protected readonly callStore = inject(CallStore);
  protected readonly i18n = inject(I18nService);
  protected readonly devicesOpen = signal(false);
  protected readonly avatarMenuOpen = signal(false);
  protected readonly snakeOpen = signal(false);

  protected readonly avatarOptions: readonly {
    id: FaceAvatarPreset;
    icon: string;
    labelKey:
      | 'call.avatarOff'
      | 'call.avatarVeil'
      | 'call.avatarFox'
      | 'call.avatarCat'
      | 'call.avatarRobot'
      | 'call.avatarDog'
      | 'call.avatarChicken'
      | 'call.avatarCow';
  }[] = [
    { id: 'off', icon: '🚫', labelKey: 'call.avatarOff' },
    { id: 'veil', icon: '🎭', labelKey: 'call.avatarVeil' },
    { id: 'fox', icon: '🦊', labelKey: 'call.avatarFox' },
    { id: 'cat', icon: '🐱', labelKey: 'call.avatarCat' },
    { id: 'robot', icon: '🤖', labelKey: 'call.avatarRobot' },
    { id: 'dog', icon: '🐶', labelKey: 'call.avatarDog' },
    { id: 'chicken', icon: '🐔', labelKey: 'call.avatarChicken' },
    { id: 'cow', icon: '🐮', labelKey: 'call.avatarCow' },
  ];

  private readonly remoteVideo = viewChild<ElementRef<HTMLVideoElement>>('remoteVideo');
  private readonly localVideo = viewChild<ElementRef<HTMLVideoElement>>('localVideo');

  protected readonly supportsSinkId = computed(
    () => typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype,
  );

  protected readonly showRemoteVideo = computed(() => {
    const peer = this.callStore.peerMediaState();
    return Boolean(this.callStore.remoteStream()) && (peer.videoEnabled || peer.screenSharing);
  });

  protected readonly showLocalVideo = computed(
    () =>
      Boolean(this.callStore.localStream()) &&
      (this.callStore.videoEnabled() || this.callStore.screenSharing()),
  );

  protected readonly statusSubtitle = computed(() => {
    switch (this.callStore.phase()) {
      case 'outgoing':
        return this.i18n.t('call.calling');
      case 'connecting':
        return this.i18n.t('call.connecting');
      case 'reconnecting':
        return this.i18n.t('call.reconnecting');
      case 'active':
        return this.formatDuration(this.callStore.elapsedSeconds());
      default:
        return '';
    }
  });

  protected readonly endedBannerText = computed(() => {
    if (this.callStore.error()) return this.callStore.error();
    switch (this.callStore.activeCall()?.endReason) {
      case 'rejected':
        return 'Call declined';
      case 'timeout':
        return 'No answer';
      case 'connection_lost':
        return 'Call connection lost';
      default:
        return 'Call ended';
    }
  });

  constructor() {
    effect(() => {
      const stream = this.callStore.remoteStream();
      const el = this.remoteVideo()?.nativeElement as SinkCapableElement | undefined;
      if (el && el.srcObject !== stream) {
        el.srcObject = stream;
      }
      const sinkId = this.callStore.selectedAudioOutputId();
      if (el && sinkId && typeof el.setSinkId === 'function') {
        void el.setSinkId(sinkId).catch(() => {});
      }
    });

    effect(() => {
      const stream = this.callStore.localStream();
      const el = this.localVideo()?.nativeElement;
      if (el) {
        el.muted = true;
        if (el.srcObject !== stream) {
          el.srcObject = stream;
        }
      }
    });

    effect(() => {
      const phase = this.callStore.phase();
      const minimized = this.callStore.minimized();
      const active =
        phase === 'outgoing' ||
        phase === 'connecting' ||
        phase === 'active' ||
        phase === 'reconnecting';
      if (minimized || !active) {
        this.snakeOpen.set(false);
        this.avatarMenuOpen.set(false);
      }
    });
  }

  protected toggleDevices(): void {
    const next = !this.devicesOpen();
    this.devicesOpen.set(next);
    if (next) {
      this.avatarMenuOpen.set(false);
      void this.callStore.refreshDevices();
    }
  }

  protected toggleAvatarMenu(): void {
    const next = !this.avatarMenuOpen();
    this.avatarMenuOpen.set(next);
    if (next) {
      this.devicesOpen.set(false);
    }
  }

  protected selectAvatar(preset: FaceAvatarPreset): void {
    void this.callStore.setFaceAvatar(preset);
  }

  private formatDuration(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
}
