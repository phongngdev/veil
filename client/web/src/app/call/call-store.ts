import {
  computed,
  DestroyRef,
  effect,
  inject,
  InjectionToken,
  Service,
  signal,
} from '@angular/core';
import { Auth } from '../account/auth';
import { ConversationView } from '../chat/chat-api';
import { NotificationService } from '../core/notification-service';
import { WsClient, WsEnvelope } from '../core/ws-client';
import { UserSummary } from '../social/social-api';
import { CallApi, CallMediaType, IceServerEntry } from './call-api';
import { FaceAvatarPipeline } from './face-avatar-pipeline';
import {
  ActiveFaceAvatarPreset,
  FaceAvatarPreset,
  FaceExpression,
  smoothExpression,
} from './face-avatar-renderer';

export type CallPhase =
  'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active' | 'reconnecting' | 'ended';

export interface ActiveCallState {
  callId: string;
  conversationId: string;
  peer: UserSummary;
  mediaType: CallMediaType;
  direction: 'outgoing' | 'incoming';
  startedAtMs: number | null;
  endReason?: string | null;
}

export interface PeerMediaState {
  audioMuted: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
}

export const RTC_PEER_CONNECTION_FACTORY = new InjectionToken<
  (config: RTCConfiguration) => RTCPeerConnection
>('RTC_PEER_CONNECTION_FACTORY', {
  providedIn: 'root',
  factory: () => (config: RTCConfiguration) => new RTCPeerConnection(config),
});

export const MEDIA_DEVICES_PROVIDER = new InjectionToken<() => MediaDevices | null>(
  'MEDIA_DEVICES_PROVIDER',
  {
    providedIn: 'root',
    factory: () => () =>
      typeof navigator !== 'undefined' && navigator.mediaDevices ? navigator.mediaDevices : null,
  },
);

@Service()
export class CallStore {
  private readonly api = inject(CallApi);
  private readonly notifications = inject(NotificationService);
  private readonly auth = inject(Auth);
  private readonly ws = inject(WsClient);
  private readonly avatarPipeline = inject(FaceAvatarPipeline);
  private readonly createPeerConnection = inject(RTC_PEER_CONNECTION_FACTORY);
  private readonly getMediaDevices = inject(MEDIA_DEVICES_PROVIDER);

  readonly phase = signal<CallPhase>('idle');
  readonly activeCall = signal<ActiveCallState | null>(null);
  readonly localStream = signal<MediaStream | null>(null);
  readonly remoteStream = signal<MediaStream | null>(null);
  readonly audioMuted = signal(false);
  readonly videoEnabled = signal(false);
  readonly screenSharing = signal(false);
  readonly faceAvatar = signal<FaceAvatarPreset>('off');
  readonly faceAvatarLoading = computed(() => this.avatarPipeline.loading());
  readonly peerAvatar = signal<{
    preset: ActiveFaceAvatarPreset;
    expression: FaceExpression;
  } | null>(null);
  readonly peerMediaState = signal<PeerMediaState>({
    audioMuted: false,
    videoEnabled: false,
    screenSharing: false,
  });

  readonly audioInputs = signal<MediaDeviceInfo[]>([]);
  readonly videoInputs = signal<MediaDeviceInfo[]>([]);
  readonly audioOutputs = signal<MediaDeviceInfo[]>([]);
  readonly selectedAudioInputId = signal('');
  readonly selectedVideoInputId = signal('');
  readonly selectedAudioOutputId = signal('');

  readonly minimized = signal(false);
  readonly elapsedSeconds = signal(0);
  readonly error = signal('');

  readonly inCall = computed(() => {
    const p = this.phase();
    return p !== 'idle' && p !== 'ended';
  });

  private pc: RTCPeerConnection | null = null;
  private peerInitPromise: Promise<void> | null = null;
  private iceServersPromise: Promise<RTCIceServer[]> | null = null;
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private makingOffer = false;
  private ignoreOffer = false;
  private iceRestartAttempted = false;
  private cancelledBeforeRinging = false;
  private startingCall = false;

  private cameraTrack: MediaStreamTrack | null = null;
  private screenTrack: MediaStreamTrack | null = null;
  private avatarTrack: MediaStreamTrack | null = null;
  private avatarDataChannel: RTCDataChannel | null = null;
  private remoteBackingStream: MediaStream | null = null;

  private durationTimer?: ReturnType<typeof setInterval>;
  private iceRestartTimer?: ReturnType<typeof setTimeout>;
  private endedDismissTimer?: ReturnType<typeof setTimeout>;
  private ringtoneTimer?: ReturnType<typeof setInterval>;
  private audioCtx: AudioContext | null = null;

  constructor() {
    effect(() => {
      if (this.auth.state() === 'signedOut') {
        this.teardownCall(false);
      }
    });

    const sub = this.ws.events$.subscribe((event) => this.handleWsEvent(event));

    const onPageHide = () => {
      const call = this.activeCall();
      if (this.inCall() && call?.callId) {
        this.ws.send('call.hangup', { callId: call.callId });
      }
      this.cleanupMediaAndPc();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', onPageHide);
    }

    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
      }
      this.teardownCall(false);
    });
  }

  async startCall(conversation: ConversationView, mediaType: CallMediaType): Promise<void> {
    if (
      this.inCall() ||
      this.startingCall ||
      conversation.kind !== 'direct' ||
      !conversation.peer ||
      !conversation.canSend
    ) {
      return;
    }

    this.startingCall = true;
    this.clearEndedTimer();
    this.error.set('');
    this.cancelledBeforeRinging = false;
    this.iceRestartAttempted = false;
    this.minimized.set(false);
    this.audioMuted.set(false);
    this.videoEnabled.set(mediaType === 'video');
    this.screenSharing.set(false);
    this.peerMediaState.set({
      audioMuted: false,
      videoEnabled: mediaType === 'video',
      screenSharing: false,
    });

    this.iceServersPromise = this.fetchIceServers();

    let stream: MediaStream;
    try {
      stream = await this.acquireLocalMedia(mediaType === 'video');
    } catch (err: unknown) {
      this.startingCall = false;
      this.error.set(this.describeMediaError(err));
      this.teardownCall(true);
      return;
    }

    this.startingCall = false;
    if (this.auth.state() === 'signedOut' || this.inCall()) {
      this.stopStream(stream);
      return;
    }

    this.localStream.set(stream);
    this.cameraTrack = stream.getVideoTracks()[0] ?? null;
    void this.refreshDevices();
    this.activeCall.set({
      callId: '',
      conversationId: conversation.id,
      peer: conversation.peer,
      mediaType,
      direction: 'outgoing',
      startedAtMs: null,
    });
    this.phase.set('outgoing');
    this.startRingtone('outgoing');

    const sent = this.ws.send('call.invite', {
      conversationId: conversation.id,
      mediaType,
    });
    if (!sent) {
      this.stopRingtone();
      this.error.set('WebSocket is disconnected. Try again when connected.');
      this.teardownCall(true);
    }
  }

  async acceptCall(withVideo?: boolean): Promise<void> {
    const call = this.activeCall();
    if (this.phase() !== 'incoming' || !call) {
      return;
    }

    this.stopRingtone();
    this.notifications.dismissCall(call.callId);
    this.error.set('');
    this.iceRestartAttempted = false;
    const wantVideo = withVideo ?? call.mediaType === 'video';
    this.audioMuted.set(false);
    this.videoEnabled.set(wantVideo);
    this.screenSharing.set(false);
    this.phase.set('connecting');

    this.peerInitPromise = (async () => {
      const [iceServers, stream] = await Promise.all([
        this.fetchIceServers(),
        this.acquireLocalMedia(wantVideo),
      ]);
      if (this.phase() !== 'connecting') {
        this.stopStream(stream);
        return;
      }
      this.localStream.set(stream);
      this.cameraTrack = stream.getVideoTracks()[0] ?? null;
      void this.refreshDevices();
      this.initPeerConnection(iceServers, stream);
    })();

    try {
      await this.peerInitPromise;
    } catch (err: unknown) {
      this.peerInitPromise = null;
      this.error.set(this.describeMediaError(err));
      this.ws.send('call.reject', { callId: call.callId });
      this.teardownCall(true);
      return;
    }
    this.peerInitPromise = null;

    if (this.phase() !== 'connecting') {
      return;
    }

    this.ws.send('call.accept', { callId: call.callId });
    this.sendMediaState();
  }

  rejectCall(): void {
    const call = this.activeCall();
    if (this.phase() !== 'incoming' || !call) {
      return;
    }
    this.ws.send('call.reject', { callId: call.callId });
    this.notifications.dismissCall(call.callId);
    this.teardownCall(false);
  }

  cancelCall(): void {
    const call = this.activeCall();
    if (this.phase() !== 'outgoing' || !call) {
      return;
    }
    if (call.callId) {
      this.ws.send('call.cancel', { callId: call.callId });
    } else {
      this.cancelledBeforeRinging = true;
    }
    this.teardownCall(false);
  }

  hangup(): void {
    const call = this.activeCall();
    if (!call) {
      this.teardownCall(false);
      return;
    }
    if (this.phase() === 'incoming') {
      this.rejectCall();
      return;
    }
    if (this.phase() === 'outgoing') {
      this.cancelCall();
      return;
    }
    if (call.callId) {
      this.ws.send('call.hangup', { callId: call.callId });
    }
    this.teardownCall(false);
  }

  toggleMute(): void {
    const stream = this.localStream();
    const nextMuted = !this.audioMuted();
    this.audioMuted.set(nextMuted);
    if (stream) {
      for (const track of stream.getAudioTracks()) {
        track.enabled = !nextMuted;
      }
    }
    this.sendMediaState();
  }

  async toggleVideo(): Promise<void> {
    if (!this.inCall()) return;
    const nextEnabled = !this.videoEnabled();
    const stream = this.localStream();

    if (!nextEnabled) {
      const hadAvatar = this.faceAvatar() !== 'off';
      if (hadAvatar) {
        this.stopFaceAvatarInternal();
      }
      this.videoEnabled.set(false);
      if (this.cameraTrack) {
        this.cameraTrack.enabled = false;
      }
      if (stream) {
        for (const track of stream.getVideoTracks()) {
          if (track !== this.screenTrack) {
            track.enabled = false;
          }
        }
      }
      if (hadAvatar && !this.screenSharing()) {
        const audioTracks = stream ? stream.getAudioTracks() : [];
        const nextTracks = [...audioTracks];
        const cam =
          this.cameraTrack && this.cameraTrack.readyState === 'live' ? this.cameraTrack : null;
        if (cam) {
          nextTracks.push(cam);
        }
        this.localStream.set(this.buildStream(nextTracks));
        if (this.pc) {
          const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
          if (videoSender) {
            await videoSender.replaceTrack(cam);
          }
        }
      }
      this.sendMediaState();
      return;
    }

    if (this.cameraTrack && this.cameraTrack.readyState === 'live') {
      this.cameraTrack.enabled = true;
      this.videoEnabled.set(true);
      this.sendMediaState();
      return;
    }

    // Upgrade voice call to video by capturing a camera track
    const devices = this.getMediaDevices();
    if (!devices) return;
    try {
      const videoConstraint: boolean | MediaTrackConstraints = this.selectedVideoInputId()
        ? { deviceId: { exact: this.selectedVideoInputId() } }
        : true;
      const camStream = await devices.getUserMedia({ video: videoConstraint, audio: false });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return;

      this.cameraTrack = newTrack;
      this.videoEnabled.set(true);

      const audioTracks = stream ? stream.getAudioTracks() : [];
      const activeVideoTrack =
        this.screenSharing() && this.screenTrack ? this.screenTrack : newTrack;
      this.localStream.set(this.buildStream([...audioTracks, activeVideoTrack]));

      if (this.pc && !this.screenSharing()) {
        const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newTrack);
        } else {
          this.pc.addTrack(newTrack, this.localStream()!);
          await this.negotiate(false);
        }
      }
      void this.refreshDevices();
      this.sendMediaState();
    } catch (err: unknown) {
      this.error.set(this.describeMediaError(err));
    }
  }

  async toggleScreenShare(): Promise<void> {
    if (!this.pc || !this.inCall()) return;

    if (this.screenSharing()) {
      await this.stopScreenShare();
      return;
    }

    const devices = this.getMediaDevices();
    if (!devices || typeof devices.getDisplayMedia !== 'function') {
      this.error.set('Screen sharing is not supported in this browser.');
      return;
    }

    try {
      const displayStream = await devices.getDisplayMedia({ video: true, audio: false });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      this.screenTrack = screenTrack;
      this.screenSharing.set(true);
      screenTrack.onended = () => {
        if (this.screenSharing()) {
          void this.stopScreenShare();
        }
      };

      const stream = this.localStream();
      const audioTracks = stream ? stream.getAudioTracks() : [];
      this.localStream.set(this.buildStream([...audioTracks, screenTrack]));

      const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
      if (videoSender) {
        await videoSender.replaceTrack(screenTrack);
      } else {
        this.pc.addTrack(screenTrack, this.localStream()!);
        await this.negotiate(false);
      }
      this.sendMediaState();
    } catch (err: unknown) {
      const name = err instanceof DOMException ? err.name : '';
      if (name !== 'AbortError' && name !== 'NotAllowedError') {
        this.error.set('Could not start screen sharing.');
      }
    }
  }

  async stopScreenShare(): Promise<void> {
    const track = this.screenTrack;
    this.screenTrack = null;
    this.screenSharing.set(false);
    if (track) {
      track.onended = null;
      track.stop();
    }

    const stream = this.localStream();
    const audioTracks = stream ? stream.getAudioTracks() : [];
    const nextTracks = [...audioTracks];
    let restoreVideoTrack: MediaStreamTrack | null = null;
    if (this.faceAvatar() !== 'off' && this.avatarTrack && this.avatarTrack.readyState === 'live') {
      restoreVideoTrack = this.avatarTrack;
      nextTracks.push(this.avatarTrack);
    } else if (this.cameraTrack && this.cameraTrack.readyState === 'live') {
      this.cameraTrack.enabled = this.videoEnabled();
      restoreVideoTrack = this.cameraTrack;
      nextTracks.push(this.cameraTrack);
    }
    this.localStream.set(this.buildStream(nextTracks));

    if (this.pc) {
      const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
      if (videoSender) {
        await videoSender.replaceTrack(restoreVideoTrack);
      }
    }
    this.sendMediaState();
  }

  async setFaceAvatar(preset: FaceAvatarPreset): Promise<void> {
    if (!this.inCall()) return;
    this.error.set('');

    if (preset === 'off') {
      this.stopFaceAvatarInternal();
      if (!this.screenSharing()) {
        const stream = this.localStream();
        const audioTracks = stream ? stream.getAudioTracks() : [];
        const cam =
          this.cameraTrack && this.cameraTrack.readyState === 'live' ? this.cameraTrack : null;
        if (cam) {
          cam.enabled = this.videoEnabled();
        }
        const nextTracks = cam ? [...audioTracks, cam] : [...audioTracks];
        this.localStream.set(this.buildStream(nextTracks));
        if (this.pc) {
          const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
          if (videoSender) {
            await videoSender.replaceTrack(cam);
          }
        }
      }
      this.sendMediaState();
      return;
    }

    if (this.faceAvatar() !== 'off' && this.avatarTrack?.readyState === 'live') {
      this.avatarPipeline.setPreset(preset);
      this.faceAvatar.set(preset);
      return;
    }

    // Ensure a live camera track is available for local tracking.
    if (!this.cameraTrack || this.cameraTrack.readyState !== 'live') {
      const devices = this.getMediaDevices();
      if (!devices) {
        this.error.set('Media devices are unavailable in this browser.');
        return;
      }
      try {
        const videoConstraint: boolean | MediaTrackConstraints = this.selectedVideoInputId()
          ? { deviceId: { exact: this.selectedVideoInputId() } }
          : true;
        const camStream = await devices.getUserMedia({ video: videoConstraint, audio: false });
        const newTrack = camStream.getVideoTracks()[0];
        if (!newTrack) return;
        this.cameraTrack = newTrack;
        void this.refreshDevices();
      } catch (err: unknown) {
        this.error.set(this.describeMediaError(err));
        return;
      }
    }

    if (!this.inCall() || !this.cameraTrack) {
      return;
    }
    this.cameraTrack.enabled = true;

    let avatarTrack: MediaStreamTrack;
    try {
      avatarTrack = await this.avatarPipeline.start(this.cameraTrack, preset);
    } catch {
      this.error.set(this.avatarPipeline.error() || 'Could not start face avatar.');
      return;
    }

    if (!this.inCall()) {
      this.avatarPipeline.stop();
      return;
    }

    this.avatarTrack = avatarTrack;
    this.faceAvatar.set(preset);
    this.videoEnabled.set(true);

    if (!this.screenSharing()) {
      const stream = this.localStream();
      const audioTracks = stream ? stream.getAudioTracks() : [];
      const nextStream = this.buildStream([...audioTracks, avatarTrack]);
      this.localStream.set(nextStream);

      if (this.pc) {
        const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(avatarTrack);
        } else {
          this.pc.addTrack(avatarTrack, nextStream);
          await this.negotiate(false);
        }
      }
    }
    this.sendMediaState();
  }

  private stopFaceAvatarInternal(): void {
    this.avatarPipeline.stop();
    if (this.avatarTrack) {
      this.avatarTrack.stop();
      this.avatarTrack = null;
    }
    this.faceAvatar.set('off');
  }

  async refreshDevices(): Promise<void> {
    const devices = this.getMediaDevices();
    if (!devices || typeof devices.enumerateDevices !== 'function') return;
    try {
      const list = await devices.enumerateDevices();
      this.audioInputs.set(list.filter((d) => d.kind === 'audioinput'));
      this.videoInputs.set(list.filter((d) => d.kind === 'videoinput'));
      this.audioOutputs.set(list.filter((d) => d.kind === 'audiooutput'));
    } catch {
      // Ignore enumeration failures
    }
  }

  async switchAudioInput(deviceId: string): Promise<void> {
    this.selectedAudioInputId.set(deviceId);
    const devices = this.getMediaDevices();
    if (!devices || !this.inCall()) return;

    try {
      const next = await devices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
        video: false,
      });
      const newTrack = next.getAudioTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = !this.audioMuted();

      const oldStream = this.localStream();
      if (oldStream) {
        for (const t of oldStream.getAudioTracks()) {
          t.stop();
        }
      }
      const videoTracks = oldStream ? oldStream.getVideoTracks() : [];
      this.localStream.set(this.buildStream([newTrack, ...videoTracks]));

      if (this.pc) {
        const sender = this.pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }
    } catch (err: unknown) {
      this.error.set(this.describeMediaError(err));
    }
  }

  async switchVideoInput(deviceId: string): Promise<void> {
    this.selectedVideoInputId.set(deviceId);
    const devices = this.getMediaDevices();
    if (!devices || !this.inCall()) return;

    try {
      const next = await devices.getUserMedia({
        audio: false,
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
      });
      const newTrack = next.getVideoTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = this.videoEnabled();

      if (this.cameraTrack) {
        this.cameraTrack.stop();
      }
      this.cameraTrack = newTrack;

      if (this.faceAvatar() !== 'off' && this.avatarTrack?.readyState === 'live') {
        newTrack.enabled = true;
        this.avatarPipeline.updateSourceTrack(newTrack);
      } else if (!this.screenSharing()) {
        const oldStream = this.localStream();
        const audioTracks = oldStream ? oldStream.getAudioTracks() : [];
        this.localStream.set(this.buildStream([...audioTracks, newTrack]));

        if (this.pc) {
          const sender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) {
            await sender.replaceTrack(newTrack);
          } else {
            this.pc.addTrack(newTrack, this.localStream()!);
            await this.negotiate(false);
          }
        }
      }
    } catch (err: unknown) {
      this.error.set(this.describeMediaError(err));
    }
  }

  switchAudioOutput(deviceId: string): void {
    this.selectedAudioOutputId.set(deviceId);
  }

  setMinimized(minimized: boolean): void {
    this.minimized.set(minimized);
  }

  dismissEnded(): void {
    this.clearEndedTimer();
    if (this.phase() === 'ended') {
      this.phase.set('idle');
      this.activeCall.set(null);
      this.error.set('');
    }
  }

  handleWsEvent(event: WsEnvelope): void {
    switch (event.type) {
      case 'hello': {
        const call = this.activeCall();
        if (this.inCall() && call?.callId) {
          this.ws.send('call.resume', { callId: call.callId });
        }
        break;
      }
      case 'call.ringing': {
        const payload = event.payload as { callId?: string };
        if (payload?.callId && this.phase() === 'outgoing') {
          if (this.cancelledBeforeRinging) {
            this.ws.send('call.cancel', { callId: payload.callId });
            this.cancelledBeforeRinging = false;
            return;
          }
          this.activeCall.update((c) => (c ? { ...c, callId: payload.callId! } : c));
        }
        break;
      }
      case 'call.incoming': {
        const payload = event.payload as {
          callId?: string;
          conversationId?: string;
          caller?: UserSummary;
          mediaType?: CallMediaType;
        };
        if (this.inCall() || !payload?.callId || !payload.conversationId || !payload.caller) {
          return;
        }
        this.clearEndedTimer();
        this.error.set('');
        this.iceRestartAttempted = false;
        this.minimized.set(false);
        this.audioMuted.set(false);
        const mediaType = payload.mediaType === 'video' ? 'video' : 'audio';
        this.videoEnabled.set(mediaType === 'video');
        this.screenSharing.set(false);
        this.peerMediaState.set({
          audioMuted: false,
          videoEnabled: mediaType === 'video',
          screenSharing: false,
        });
        this.activeCall.set({
          callId: payload.callId,
          conversationId: payload.conversationId,
          peer: payload.caller,
          mediaType,
          direction: 'incoming',
          startedAtMs: null,
        });
        this.phase.set('incoming');
        this.startRingtone('incoming');
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          this.notifications.notifyIncomingCall({
            callId: payload.callId,
            conversationId: payload.conversationId,
            caller: payload.caller,
            mediaType,
          });
        }
        break;
      }
      case 'call.accepted': {
        const payload = event.payload as { callId?: string };
        if (this.phase() !== 'outgoing' || !payload?.callId) return;
        this.stopRingtone();
        this.phase.set('connecting');
        void this.startOfferAfterAccept(payload.callId);
        break;
      }
      case 'call.answered_elsewhere': {
        const payload = event.payload as { callId?: string };
        if (payload?.callId) {
          this.notifications.dismissCall(payload.callId);
        }
        if (this.activeCall()?.callId === payload?.callId) {
          this.teardownCall(false);
        }
        break;
      }
      case 'call.offer': {
        const payload = event.payload as { callId?: string; sdp?: string; iceRestart?: boolean };
        if (payload?.callId && payload.sdp && this.activeCall()?.callId === payload.callId) {
          void this.onRemoteOffer(payload.callId, payload.sdp);
        }
        break;
      }
      case 'call.answer': {
        const payload = event.payload as { callId?: string; sdp?: string };
        if (payload?.callId && payload.sdp && this.activeCall()?.callId === payload.callId) {
          void this.onRemoteAnswer(payload.sdp);
        }
        break;
      }
      case 'call.ice': {
        const payload = event.payload as {
          callId?: string;
          candidate?: string;
          sdpMid?: string | null;
          sdpMLineIndex?: number | null;
        };
        if (
          payload?.callId &&
          payload.candidate !== undefined &&
          this.activeCall()?.callId === payload.callId
        ) {
          void this.onRemoteIce({
            candidate: payload.candidate,
            sdpMid: payload.sdpMid ?? undefined,
            sdpMLineIndex: payload.sdpMLineIndex ?? undefined,
          });
        }
        break;
      }
      case 'call.media_state': {
        const payload = event.payload as {
          callId?: string;
          audioMuted?: boolean;
          videoEnabled?: boolean;
          screenSharing?: boolean;
        };
        if (payload?.callId && this.activeCall()?.callId === payload.callId) {
          this.peerMediaState.set({
            audioMuted: Boolean(payload.audioMuted),
            videoEnabled: Boolean(payload.videoEnabled),
            screenSharing: Boolean(payload.screenSharing),
          });
        }
        break;
      }
      case 'call.ended': {
        const payload = event.payload as { callId?: string; reason?: string };
        const current = this.activeCall();
        if (!current || (payload?.callId && current.callId && current.callId !== payload.callId)) {
          return;
        }
        const reason = payload?.reason ?? 'hangup';
        if (current.callId) {
          this.notifications.dismissCall(current.callId);
        }
        if (reason === 'timeout' && current.direction === 'incoming') {
          this.notifications.notifyMissedCall({
            callId: current.callId,
            conversationId: current.conversationId,
            peer: current.peer,
            mediaType: current.mediaType,
          });
        }
        const showBanner =
          reason === 'rejected' || reason === 'timeout' || reason === 'connection_lost';
        if (showBanner) {
          this.activeCall.update((c) => (c ? { ...c, endReason: reason } : c));
          this.teardownCall(true);
        } else {
          this.teardownCall(false);
        }
        break;
      }
      case 'error': {
        const payload = event.payload as { code?: string; detail?: string };
        if (
          payload?.code === 'callee_busy' ||
          payload?.code === 'already_in_call' ||
          payload?.code === 'cannot_call_user'
        ) {
          if (this.phase() === 'outgoing') {
            this.error.set(payload.detail ?? 'Unable to start call.');
            this.teardownCall(true);
          }
        }
        break;
      }
    }
  }

  private async startOfferAfterAccept(callId: string): Promise<void> {
    try {
      const iceServers = await (this.iceServersPromise ?? this.fetchIceServers());
      const stream = this.localStream();
      if (!stream || this.phase() !== 'connecting' || this.activeCall()?.callId !== callId) {
        return;
      }
      this.initPeerConnection(iceServers, stream);
      this.sendMediaState();
      await this.negotiate(false);
    } catch (err: unknown) {
      this.error.set(err instanceof Error ? err.message : 'Failed to negotiate call.');
      this.hangup();
    }
  }

  private initPeerConnection(iceServers: RTCIceServer[], stream: MediaStream): void {
    if (this.pc) {
      return;
    }
    const pc = this.createPeerConnection({ iceServers });
    this.pc = pc;
    this.pendingIceCandidates = [];
    this.makingOffer = false;
    this.ignoreOffer = false;

    for (const track of stream.getTracks()) {
      pc.addTrack(track, stream);
    }

    pc.ondatachannel = (event) => {
      if (event.channel.label === 'veil-avatar') {
        this.attachPeerAvatarChannel(event.channel);
      }
    };

    if (this.activeCall()?.direction === 'outgoing' && typeof pc.createDataChannel === 'function') {
      const channel = pc.createDataChannel('veil-avatar', {
        ordered: false,
        maxRetransmits: 0,
      });
      this.attachPeerAvatarChannel(channel);
    }

    pc.onicecandidate = (event) => {
      const callId = this.activeCall()?.callId;
      if (event.candidate && callId) {
        this.ws.send('call.ice', {
          callId,
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
        });
      }
    };

    pc.ontrack = (event) => {
      const incomingStream = event.streams[0];
      if (incomingStream) {
        this.remoteBackingStream = incomingStream;
        this.remoteStream.set(incomingStream);
        return;
      }
      if (!this.remoteBackingStream) {
        this.remoteBackingStream = this.buildStream([event.track]);
      } else {
        this.remoteBackingStream.addTrack(event.track);
        this.remoteBackingStream = this.buildStream(this.remoteBackingStream.getTracks());
      }
      this.remoteStream.set(this.remoteBackingStream);
    };

    pc.onnegotiationneeded = () => {
      if (this.phase() === 'active' || this.phase() === 'reconnecting') {
        void this.negotiate(false);
      }
    };

    pc.oniceconnectionstatechange = () => {
      this.handleConnectionStateChange(pc.iceConnectionState);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.markActive();
      } else if (pc.connectionState === 'failed') {
        this.handleConnectionFailed();
      }
    };
  }

  private handleConnectionStateChange(state: RTCIceConnectionState): void {
    if (state === 'connected' || state === 'completed') {
      this.markActive();
    } else if (state === 'disconnected') {
      if (this.phase() === 'active') {
        this.phase.set('reconnecting');
        if (this.iceRestartTimer !== undefined) clearTimeout(this.iceRestartTimer);
        this.iceRestartTimer = setTimeout(() => {
          if (this.phase() === 'reconnecting' && this.activeCall()?.direction === 'outgoing') {
            void this.negotiate(true);
          }
        }, 3000);
      }
    } else if (state === 'failed') {
      this.handleConnectionFailed();
    }
  }

  private markActive(): void {
    if (this.iceRestartTimer !== undefined) {
      clearTimeout(this.iceRestartTimer);
      this.iceRestartTimer = undefined;
    }
    this.iceRestartAttempted = false;
    if (this.phase() !== 'connecting' && this.phase() !== 'reconnecting') {
      return;
    }
    this.phase.set('active');
    const current = this.activeCall();
    if (current && current.startedAtMs === null) {
      const startedAtMs = Date.now();
      this.activeCall.set({ ...current, startedAtMs });
      this.startDurationTimer(startedAtMs);
    }
  }

  private handleConnectionFailed(): void {
    if (!this.iceRestartAttempted && this.activeCall()?.direction === 'outgoing') {
      this.iceRestartAttempted = true;
      this.phase.set('reconnecting');
      void this.negotiate(true);
      return;
    }
    this.error.set('Media connection failed.');
    this.hangup();
  }

  private async negotiate(iceRestart: boolean): Promise<void> {
    const pc = this.pc;
    const callId = this.activeCall()?.callId;
    if (!pc || !callId || this.makingOffer) {
      return;
    }
    this.makingOffer = true;
    try {
      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      if (pc.signalingState !== 'stable') {
        return;
      }
      await pc.setLocalDescription(offer);
      const sdp = pc.localDescription?.sdp ?? offer.sdp;
      if (sdp) {
        this.ws.send('call.offer', { callId, sdp, iceRestart });
      }
    } finally {
      this.makingOffer = false;
    }
  }

  private async onRemoteOffer(callId: string, sdp: string): Promise<void> {
    if (this.peerInitPromise) {
      await this.peerInitPromise;
    }
    const pc = this.pc;
    if (!pc) return;

    const polite = this.activeCall()?.direction === 'incoming';
    const offerCollision = this.makingOffer || pc.signalingState !== 'stable';
    this.ignoreOffer = !polite && offerCollision;
    if (this.ignoreOffer) {
      return;
    }

    await pc.setRemoteDescription({ type: 'offer', sdp });
    await this.flushPendingIce();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    const answerSdp = pc.localDescription?.sdp ?? answer.sdp;
    if (answerSdp) {
      this.ws.send('call.answer', { callId, sdp: answerSdp });
    }
  }

  private async onRemoteAnswer(sdp: string): Promise<void> {
    if (this.peerInitPromise) {
      await this.peerInitPromise;
    }
    const pc = this.pc;
    if (!pc) return;
    await pc.setRemoteDescription({ type: 'answer', sdp });
    await this.flushPendingIce();
  }

  private async onRemoteIce(candidate: RTCIceCandidateInit): Promise<void> {
    const pc = this.pc;
    if (!pc || !pc.remoteDescription) {
      this.pendingIceCandidates.push(candidate);
      return;
    }
    try {
      await pc.addIceCandidate(candidate);
    } catch {
      if (!this.ignoreOffer) {
        // Ignore late or incompatible candidates
      }
    }
  }

  private async flushPendingIce(): Promise<void> {
    const pc = this.pc;
    if (!pc || this.pendingIceCandidates.length === 0) return;
    const batch = this.pendingIceCandidates.splice(0);
    for (const candidate of batch) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        // Ignore individual invalid candidate
      }
    }
  }

  private sendMediaState(): void {
    const callId = this.activeCall()?.callId;
    if (!callId) return;
    this.ws.send('call.media_state', {
      callId,
      audioMuted: this.audioMuted(),
      videoEnabled: this.videoEnabled(),
      screenSharing: this.screenSharing(),
    });
  }

  private async fetchIceServers(): Promise<RTCIceServer[]> {
    try {
      const response = await this.api.getIceServers();
      return response.iceServers.map((entry) => this.toRtcIceServer(entry));
    } catch {
      return [{ urls: 'stun:localhost:3478' }];
    }
  }

  private toRtcIceServer(entry: IceServerEntry): RTCIceServer {
    const server: RTCIceServer = { urls: entry.urls };
    if (entry.username) server.username = entry.username;
    if (entry.credential) server.credential = entry.credential;
    return server;
  }

  private async acquireLocalMedia(video: boolean): Promise<MediaStream> {
    const devices = this.getMediaDevices();
    if (!devices || typeof devices.getUserMedia !== 'function') {
      throw new Error('Media devices are unavailable in this browser.');
    }
    const audioConstraint: boolean | MediaTrackConstraints = this.selectedAudioInputId()
      ? { deviceId: { exact: this.selectedAudioInputId() } }
      : true;
    const videoConstraint: boolean | MediaTrackConstraints = !video
      ? false
      : this.selectedVideoInputId()
        ? { deviceId: { exact: this.selectedVideoInputId() } }
        : true;
    return devices.getUserMedia({ audio: audioConstraint, video: videoConstraint });
  }

  private teardownCall(keepEndedBanner: boolean): void {
    this.stopRingtone();
    this.stopDurationTimer();
    if (this.iceRestartTimer !== undefined) {
      clearTimeout(this.iceRestartTimer);
      this.iceRestartTimer = undefined;
    }
    this.cleanupMediaAndPc();
    this.audioMuted.set(false);
    this.videoEnabled.set(false);
    this.screenSharing.set(false);
    this.minimized.set(false);
    this.elapsedSeconds.set(0);
    this.iceServersPromise = null;
    this.peerInitPromise = null;
    this.pendingIceCandidates = [];
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.iceRestartAttempted = false;
    this.startingCall = false;

    if (keepEndedBanner) {
      this.phase.set('ended');
      this.clearEndedTimer();
      this.endedDismissTimer = setTimeout(() => this.dismissEnded(), this.error() ? 5000 : 3500);
    } else {
      this.phase.set('idle');
      this.activeCall.set(null);
    }
  }

  private attachPeerAvatarChannel(channel: RTCDataChannel): void {
    if (this.avatarDataChannel && this.avatarDataChannel !== channel) {
      try {
        this.avatarDataChannel.close();
      } catch {
        // Ignore close errors
      }
    }
    this.avatarDataChannel = channel;
    channel.onmessage = (event) => {
      if (typeof event.data !== 'string') {
        return;
      }
      try {
        const packet = JSON.parse(event.data) as Record<string, unknown>;
        const rawPreset = packet['p'];
        if (rawPreset === 'off') {
          this.peerAvatar.set(null);
          return;
        }
        const validPresets: readonly ActiveFaceAvatarPreset[] = [
          'veil',
          'fox',
          'cat',
          'robot',
          'dog',
          'chicken',
          'cow',
        ];
        if (
          typeof rawPreset !== 'string' ||
          !validPresets.includes(rawPreset as ActiveFaceAvatarPreset)
        ) {
          return;
        }
        const num = (key: string, min: number, max: number) => {
          const val = packet[key];
          if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
          return Math.max(min, Math.min(max, val));
        };
        const incoming: FaceExpression = {
          yaw: num('y', -1, 1),
          pitch: num('x', -1, 1),
          roll: num('r', -0.55, 0.55),
          eyeBlinkLeft: num('bl', 0, 1),
          eyeBlinkRight: num('br', 0, 1),
          jawOpen: num('j', 0, 1),
          mouthSmile: num('s', 0, 1),
          browRaise: num('b', 0, 1),
          cheekPuff: num('c', 0, 1),
          detected: packet['d'] !== 0,
        };
        const current = this.peerAvatar();
        const preset = rawPreset as ActiveFaceAvatarPreset;
        const expression =
          current && current.preset === preset
            ? smoothExpression(current.expression, incoming, 0.45)
            : incoming;
        this.peerAvatar.set({ preset, expression });
      } catch {
        // Ignore malformed avatar packets
      }
    };
    channel.onclose = () => {
      if (this.avatarDataChannel === channel) {
        this.avatarDataChannel = null;
        this.peerAvatar.set(null);
      }
    };
  }

  private cleanupMediaAndPc(): void {
    this.stopFaceAvatarInternal();
    this.peerAvatar.set(null);
    if (this.avatarDataChannel) {
      this.avatarDataChannel.onmessage = null;
      this.avatarDataChannel.onclose = null;
      try {
        this.avatarDataChannel.close();
      } catch {
        // Ignore close errors
      }
      this.avatarDataChannel = null;
    }
    if (this.screenTrack) {
      this.screenTrack.onended = null;
      this.screenTrack.stop();
      this.screenTrack = null;
    }
    if (this.cameraTrack) {
      this.cameraTrack.stop();
      this.cameraTrack = null;
    }
    this.stopStream(this.localStream());
    this.localStream.set(null);
    this.remoteBackingStream = null;
    this.remoteStream.set(null);

    if (this.pc) {
      this.pc.onicecandidate = null;
      this.pc.ontrack = null;
      this.pc.onnegotiationneeded = null;
      this.pc.oniceconnectionstatechange = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }
  }

  private stopStream(stream: MediaStream | null): void {
    if (!stream) return;
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }

  private buildStream(tracks: MediaStreamTrack[]): MediaStream {
    if (typeof MediaStream !== 'undefined') {
      return new MediaStream(tracks);
    }
    return {
      getTracks: () => tracks,
      getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
      getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
      addTrack: (t: MediaStreamTrack) => tracks.push(t),
    } as unknown as MediaStream;
  }

  private startDurationTimer(startedAtMs: number): void {
    this.stopDurationTimer();
    this.elapsedSeconds.set(0);
    this.durationTimer = setInterval(() => {
      this.elapsedSeconds.set(Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)));
    }, 1000);
  }

  private stopDurationTimer(): void {
    if (this.durationTimer !== undefined) {
      clearInterval(this.durationTimer);
      this.durationTimer = undefined;
    }
  }

  private clearEndedTimer(): void {
    if (this.endedDismissTimer !== undefined) {
      clearTimeout(this.endedDismissTimer);
      this.endedDismissTimer = undefined;
    }
  }

  private startRingtone(mode: 'incoming' | 'outgoing'): void {
    this.stopRingtone();
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') {
      return;
    }
    const playTone = () => {
      try {
        if (!this.audioCtx) {
          this.audioCtx = new AudioContext();
        }
        const ctx = this.audioCtx;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = mode === 'incoming' ? 523.25 : 440;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.05, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.38);
      } catch {
        // Ignore audio context restrictions
      }
    };
    playTone();
    this.ringtoneTimer = setInterval(playTone, mode === 'incoming' ? 2200 : 3000);
  }

  private stopRingtone(): void {
    if (this.ringtoneTimer !== undefined) {
      clearInterval(this.ringtoneTimer);
      this.ringtoneTimer = undefined;
    }
  }

  private describeMediaError(err: unknown): string {
    if (err instanceof DOMException) {
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        return 'Microphone or camera permission was denied.';
      }
      if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        return 'No microphone or camera device was found.';
      }
      if (err.name === 'NotReadableError') {
        return 'Microphone or camera is already in use by another application.';
      }
    }
    return err instanceof Error ? err.message : 'Unable to access media devices.';
  }
}
