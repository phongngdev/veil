import { DestroyRef, inject, Service, signal } from '@angular/core';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import {
  ActiveFaceAvatarPreset,
  createNeutralExpression,
  extractFaceExpression,
  FaceExpression,
  renderFaceAvatar,
  smoothExpression,
} from './face-avatar-renderer';

const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const AVATAR_WIDTH = 640;
const AVATAR_HEIGHT = 480;
const TARGET_FPS = 30;
const FRAME_INTERVAL_MS = Math.floor(1000 / TARGET_FPS);

@Service()
export class FaceAvatarPipeline {
  readonly loading = signal(false);
  readonly error = signal('');

  private landmarker: FaceLandmarker | null = null;
  private landmarkerPromise: Promise<FaceLandmarker> | null = null;

  private hiddenVideo: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private outputStream: MediaStream | null = null;
  private outputTrack: MediaStreamTrack | null = null;

  private activePreset: ActiveFaceAvatarPreset = 'veil';
  private expression: FaceExpression = createNeutralExpression();
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private lastVideoTime = -1;
  private running = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      if (this.landmarker) {
        try {
          this.landmarker.close();
        } catch {
          // Ignore close errors during teardown
        }
        this.landmarker = null;
      }
      this.landmarkerPromise = null;
    });
  }

  async start(
    cameraTrack: MediaStreamTrack,
    preset: ActiveFaceAvatarPreset,
  ): Promise<MediaStreamTrack> {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      throw new Error('Face avatar is unavailable in this environment.');
    }

    this.stop();
    this.error.set('');
    this.activePreset = preset;
    this.expression = createNeutralExpression();

    const landmarker = await this.ensureLandmarker();
    if (!landmarker) {
      throw new Error('Could not initialize face tracker.');
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = new MediaStream([cameraTrack]);
    try {
      await video.play();
    } catch {
      // Allow loop to proceed even if autoplay waits for metadata
    }

    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_WIDTH;
    canvas.height = AVATAR_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      video.srcObject = null;
      throw new Error('Canvas 2D context is unavailable.');
    }

    this.hiddenVideo = video;
    this.canvas = canvas;
    this.ctx = ctx;
    this.lastVideoTime = -1;
    this.lastFrameMs = 0;
    this.running = true;

    // Render an initial frame immediately so WebRTC never receives a blank track.
    renderFaceAvatar(ctx, AVATAR_WIDTH, AVATAR_HEIGHT, preset, this.expression, 0);

    const stream = canvas.captureStream(TARGET_FPS);
    const track = stream.getVideoTracks()[0];
    if (!track) {
      this.stop();
      throw new Error('Could not capture avatar video stream.');
    }
    this.outputStream = stream;
    this.outputTrack = track;

    this.scheduleNextFrame();
    return track;
  }

  setPreset(preset: ActiveFaceAvatarPreset): void {
    this.activePreset = preset;
    if (this.ctx && this.canvas) {
      renderFaceAvatar(
        this.ctx,
        this.canvas.width,
        this.canvas.height,
        preset,
        this.expression,
        performance.now() / 1000,
      );
    }
  }

  updateSourceTrack(cameraTrack: MediaStreamTrack): void {
    if (!this.hiddenVideo || typeof MediaStream === 'undefined') {
      return;
    }
    this.lastVideoTime = -1;
    this.hiddenVideo.srcObject = new MediaStream([cameraTrack]);
    void this.hiddenVideo.play().catch(() => {});
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.outputTrack) {
      this.outputTrack.stop();
      this.outputTrack = null;
    }
    if (this.outputStream) {
      for (const track of this.outputStream.getTracks()) {
        track.stop();
      }
      this.outputStream = null;
    }
    if (this.hiddenVideo) {
      this.hiddenVideo.pause();
      this.hiddenVideo.srcObject = null;
      this.hiddenVideo = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.lastVideoTime = -1;
    this.expression = createNeutralExpression();
  }

  private async ensureLandmarker(): Promise<FaceLandmarker> {
    if (this.landmarker) {
      return this.landmarker;
    }
    if (this.landmarkerPromise) {
      return this.landmarkerPromise;
    }

    this.loading.set(true);
    this.error.set('');

    this.landmarkerPromise = (async () => {
      try {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
        try {
          const instance = await vision.FaceLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: FACE_LANDMARKER_MODEL_URL,
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          });
          this.landmarker = instance;
          return instance;
        } catch {
          const fallback = await vision.FaceLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: FACE_LANDMARKER_MODEL_URL,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          });
          this.landmarker = fallback;
          return fallback;
        }
      } catch (err: unknown) {
        this.landmarkerPromise = null;
        const message = err instanceof Error ? err.message : 'Unable to load face tracking model.';
        this.error.set(message);
        throw err;
      } finally {
        this.loading.set(false);
      }
    })();

    return this.landmarkerPromise;
  }

  private scheduleNextFrame(): void {
    if (!this.running || typeof window === 'undefined') {
      return;
    }
    this.rafId = window.requestAnimationFrame((nowMs) => {
      this.rafId = null;
      if (!this.running) {
        return;
      }
      if (nowMs - this.lastFrameMs >= FRAME_INTERVAL_MS) {
        this.lastFrameMs = nowMs;
        this.processFrame(nowMs);
      }
      this.scheduleNextFrame();
    });
  }

  private processFrame(nowMs: number): void {
    const video = this.hiddenVideo;
    const ctx = this.ctx;
    const canvas = this.canvas;
    const landmarker = this.landmarker;
    if (!video || !ctx || !canvas || !landmarker) {
      return;
    }

    if (video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = video.currentTime;
      try {
        const result = landmarker.detectForVideo(video, nowMs);
        const categories = result.faceBlendshapes?.[0]?.categories;
        const matrixData = result.facialTransformationMatrixes?.[0]?.data;
        if (categories && categories.length > 0) {
          const next = extractFaceExpression(categories, matrixData);
          this.expression = smoothExpression(this.expression, next, 0.4);
        } else {
          const fallback = { ...createNeutralExpression(), detected: false };
          this.expression = smoothExpression(this.expression, fallback, 0.12);
        }
      } catch {
        // Keep last valid expression if a single frame fails
      }
    }

    renderFaceAvatar(
      ctx,
      canvas.width,
      canvas.height,
      this.activePreset,
      this.expression,
      nowMs / 1000,
    );
  }
}
