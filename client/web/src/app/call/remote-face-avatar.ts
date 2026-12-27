import { Component, DestroyRef, ElementRef, inject, input, viewChild } from '@angular/core';
import { ActiveFaceAvatarPreset, FaceExpression, renderFaceAvatar } from './face-avatar-renderer';

const FRAME_INTERVAL_MS = 33;

@Component({
  selector: 'app-remote-face-avatar',
  template: `<canvas #canvas class="block h-full w-full"></canvas>`,
})
export class RemoteFaceAvatar {
  readonly preset = input.required<ActiveFaceAvatarPreset>();
  readonly expression = input.required<FaceExpression>();

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private rafId: number | null = null;
  private lastFrameMs = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      this.scheduleNextFrame();
    }

    inject(DestroyRef).onDestroy(() => {
      if (this.rafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    });
  }

  private scheduleNextFrame(): void {
    this.rafId = window.requestAnimationFrame((nowMs) => {
      this.rafId = null;
      if (nowMs - this.lastFrameMs >= FRAME_INTERVAL_MS) {
        this.lastFrameMs = nowMs;
        this.render(nowMs / 1000);
      }
      this.scheduleNextFrame();
    });
  }

  private render(timeSec: number): void {
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    const width = Math.max(320, Math.round(canvas.clientWidth || 640));
    const height = Math.max(240, Math.round(canvas.clientHeight || 480));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    renderFaceAvatar(ctx, width, height, this.preset(), this.expression(), timeSec);
  }
}
