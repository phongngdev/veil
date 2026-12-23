import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Auth } from '../account/auth';
import { ConversationView } from '../chat/chat-api';
import { NotificationService } from '../core/notification-service';
import { WsClient, WsEnvelope } from '../core/ws-client';
import { CallStore, MEDIA_DEVICES_PROVIDER, RTC_PEER_CONNECTION_FACTORY } from './call-store';

class FakeMediaTrack {
  enabled = true;
  readyState: MediaStreamTrackState = 'live';
  stopped = false;
  onended: (() => void) | null = null;

  constructor(
    readonly kind: 'audio' | 'video',
    readonly id: string,
  ) {}

  stop() {
    this.stopped = true;
    this.readyState = 'ended';
  }
}

class FakeMediaStream {
  private readonly tracks: FakeMediaTrack[];

  constructor(tracks: FakeMediaTrack[]) {
    this.tracks = [...tracks];
  }

  getTracks() {
    return this.tracks;
  }

  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio');
  }

  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video');
  }

  addTrack(track: FakeMediaTrack) {
    this.tracks.push(track);
  }
}

class FakeRtpSender {
  replaceTrack = vi.fn(async (next: FakeMediaTrack | null) => {
    this.track = next;
  });

  constructor(public track: FakeMediaTrack | null) {}
}

class FakePeerConnection {
  signalingState: RTCSignalingState = 'stable';
  iceConnectionState: RTCIceConnectionState = 'new';
  connectionState: RTCPeerConnectionState = 'new';
  localDescription: RTCSessionDescription | null = null;
  remoteDescription: RTCSessionDescription | null = null;

  onicecandidate: ((ev: { candidate: RTCIceCandidate | null }) => void) | null = null;
  ontrack: ((ev: { track: MediaStreamTrack; streams: MediaStream[] }) => void) | null = null;
  onnegotiationneeded: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;

  senders: FakeRtpSender[] = [];
  addedIce: RTCIceCandidateInit[] = [];
  offerCalls: Array<RTCOfferOptions | undefined> = [];
  closed = false;

  addTrack(track: FakeMediaTrack) {
    const sender = new FakeRtpSender(track);
    this.senders.push(sender);
    return sender as unknown as RTCRtpSender;
  }

  getSenders() {
    return this.senders as unknown as RTCRtpSender[];
  }

  async createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
    this.offerCalls.push(options);
    return { type: 'offer', sdp: options?.iceRestart ? 'v=0\r\nrestart' : 'v=0\r\noffer' };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'v=0\r\nanswer' };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit) {
    this.localDescription = desc as RTCSessionDescription;
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit) {
    this.remoteDescription = desc as RTCSessionDescription;
  }

  async addIceCandidate(candidate: RTCIceCandidateInit) {
    this.addedIce.push(candidate);
  }

  close() {
    this.closed = true;
  }

  emitIceConnectionState(state: RTCIceConnectionState) {
    this.iceConnectionState = state;
    this.oniceconnectionstatechange?.();
  }
}

const directConv: ConversationView = {
  id: 'conv-1',
  kind: 'direct',
  peer: {
    id: 'bob',
    username: 'bob',
    displayName: 'Bob',
    hasAvatar: false,
    online: true,
  },
  canSend: true,
  lastMessage: null,
  unreadCount: 0,
  lastSeq: 0,
  myLastReadSeq: 0,
  peerLastDeliveredSeq: 0,
  peerLastReadSeq: 0,
  muted: false,
  updatedAt: '2026-12-17T00:00:00Z',
};

describe('CallStore', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  async function flushMicrotasks(turns = 10) {
    for (let i = 0; i < turns; i++) {
      await Promise.resolve();
    }
  }

  function setup() {
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedIn');
    const events$ = new Subject<WsEnvelope>();
    const send = vi.fn().mockReturnValue(true);
    const pcs: FakePeerConnection[] = [];
    let trackSeq = 0;

    const fakeDevices = {
      getUserMedia: vi.fn(async (constraints: MediaStreamConstraints) => {
        const tracks: FakeMediaTrack[] = [];
        if (constraints.audio) tracks.push(new FakeMediaTrack('audio', `aud-${++trackSeq}`));
        if (constraints.video) tracks.push(new FakeMediaTrack('video', `vid-${++trackSeq}`));
        return new FakeMediaStream(tracks) as unknown as MediaStream;
      }),
      getDisplayMedia: vi.fn(async () => {
        const screenTrack = new FakeMediaTrack('video', `scr-${++trackSeq}`);
        return new FakeMediaStream([screenTrack]) as unknown as MediaStream;
      }),
      enumerateDevices: vi.fn(async () => [
        { kind: 'audioinput', deviceId: 'mic-1', label: 'Mic 1' },
        { kind: 'videoinput', deviceId: 'cam-1', label: 'Cam 1' },
        { kind: 'audiooutput', deviceId: 'spk-1', label: 'Speaker 1' },
      ]),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { state: authState.asReadonly() } },
        { provide: WsClient, useValue: { events$: events$.asObservable(), send } },
        {
          provide: NotificationService,
          useValue: {
            notifyIncomingCall: vi.fn(),
            notifyMissedCall: vi.fn(),
            dismissCall: vi.fn(),
          },
        },
        {
          provide: RTC_PEER_CONNECTION_FACTORY,
          useValue: () => {
            const pc = new FakePeerConnection();
            pcs.push(pc);
            return pc as unknown as RTCPeerConnection;
          },
        },
        { provide: MEDIA_DEVICES_PROVIDER, useValue: () => fakeDevices as unknown as MediaDevices },
      ],
    });

    const store = TestBed.inject(CallStore);
    const http = TestBed.inject(HttpTestingController);
    TestBed.flushEffects();

    return { store, http, events$, send, pcs, fakeDevices, authState };
  }

  it('negotiates outgoing video call, toggles mute & screen share, and handles ICE restart + WS resume', async () => {
    vi.useFakeTimers();
    const { store, http, events$, send, pcs } = setup();

    const startPromise = store.startCall(directConv, 'video');
    http.expectOne('/api/v1/rtc/ice-servers').flush({
      iceServers: [{ urls: ['stun:localhost:3478'] }],
      ttlSeconds: 3600,
    });
    await startPromise;

    expect(store.phase()).toBe('outgoing');
    expect(send).toHaveBeenCalledWith('call.invite', {
      conversationId: 'conv-1',
      mediaType: 'video',
    });

    events$.next({ type: 'call.ringing', payload: { callId: 'call-1' } });
    expect(store.activeCall()?.callId).toBe('call-1');

    events$.next({ type: 'call.accepted', payload: { callId: 'call-1' } });
    await flushMicrotasks();

    expect(pcs.length).toBe(1);
    const pc = pcs[0];
    expect(send).toHaveBeenCalledWith('call.offer', {
      callId: 'call-1',
      sdp: 'v=0\r\noffer',
      iceRestart: false,
    });

    // Queue ICE before remote answer arrives, then flush on answer
    events$.next({
      type: 'call.ice',
      payload: { callId: 'call-1', candidate: 'cand-1', sdpMid: '0', sdpMLineIndex: 0 },
    });
    expect(pc.addedIce.length).toBe(0);

    events$.next({ type: 'call.answer', payload: { callId: 'call-1', sdp: 'v=0\r\nanswer' } });
    await flushMicrotasks();
    expect(pc.addedIce.length).toBe(1);

    pc.emitIceConnectionState('connected');
    expect(store.phase()).toBe('active');

    store.toggleMute();
    expect(store.audioMuted()).toBe(true);
    expect(send).toHaveBeenCalledWith('call.media_state', {
      callId: 'call-1',
      audioMuted: true,
      videoEnabled: true,
      screenSharing: false,
    });

    await store.toggleScreenShare();
    expect(store.screenSharing()).toBe(true);
    const videoSender = pc.senders.find((s) => s.track?.kind === 'video');
    expect(videoSender?.track?.id).toContain('scr-');

    // Browser native "Stop sharing" reverts back to camera
    videoSender!.track!.onended?.();
    await flushMicrotasks();
    expect(store.screenSharing()).toBe(false);
    expect(videoSender?.track?.id).toContain('vid-');

    // Transient ICE disconnect triggers ICE restart after 3s
    pc.emitIceConnectionState('disconnected');
    expect(store.phase()).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(3000);
    await flushMicrotasks();
    expect(pc.offerCalls.some((o) => o?.iceRestart === true)).toBe(true);

    // WS reconnect hello sends call.resume
    events$.next({ type: 'hello', payload: { connectionId: 'conn-2', userId: 'alice' } });
    expect(send).toHaveBeenCalledWith('call.resume', { callId: 'call-1' });

    store.hangup();
    expect(send).toHaveBeenCalledWith('call.hangup', { callId: 'call-1' });
    expect(store.phase()).toBe('idle');
    expect(pc.closed).toBe(true);
    http.verify();
  });

  it('handles incoming call accept and remote offer cleanly', async () => {
    const { store, http, events$, send, pcs } = setup();

    events$.next({
      type: 'call.incoming',
      payload: {
        callId: 'call-2',
        conversationId: 'conv-1',
        caller: directConv.peer,
        mediaType: 'audio',
      },
    });
    expect(store.phase()).toBe('incoming');

    const acceptPromise = store.acceptCall(false);
    http.expectOne('/api/v1/rtc/ice-servers').flush({
      iceServers: [{ urls: ['stun:localhost:3478'] }],
      ttlSeconds: 3600,
    });
    await acceptPromise;

    expect(send).toHaveBeenCalledWith('call.accept', { callId: 'call-2' });
    expect(pcs.length).toBe(1);

    events$.next({
      type: 'call.offer',
      payload: { callId: 'call-2', sdp: 'v=0\r\noffer', iceRestart: false },
    });
    await flushMicrotasks();

    expect(send).toHaveBeenCalledWith('call.answer', {
      callId: 'call-2',
      sdp: 'v=0\r\nanswer',
    });

    events$.next({
      type: 'call.ended',
      payload: { callId: 'call-2', reason: 'hangup' },
    });
    expect(store.phase()).toBe('idle');
    http.verify();
  });

  it('shows an error banner without flickering outgoing when camera is missing', async () => {
    const { store, http, send, fakeDevices } = setup();
    const seenPhases: string[] = [];
    const origSet = store.phase.set.bind(store.phase);
    vi.spyOn(store.phase, 'set').mockImplementation((next) => {
      seenPhases.push(next);
      origSet(next);
    });
    fakeDevices.getUserMedia.mockRejectedValueOnce(
      new DOMException('Requested device not found', 'NotFoundError'),
    );

    const startPromise = store.startCall(directConv, 'video');
    http.expectOne('/api/v1/rtc/ice-servers').flush({
      iceServers: [{ urls: ['stun:localhost:3478'] }],
      ttlSeconds: 3600,
    });
    await startPromise;

    expect(seenPhases).not.toContain('outgoing');
    expect(send).not.toHaveBeenCalledWith('call.invite', expect.anything());
    expect(store.phase()).toBe('ended');
    expect(store.error()).toBe('No microphone or camera device was found.');
    http.verify();
  });
});
