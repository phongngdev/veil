import {
  computed,
  Component,
  effect,
  ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { I18nService } from '../core/i18n/i18n';

export const SNAKE_GRID_SIZE = 16;

export const SNAKE_SPEEDS = [
  { label: '1x', intervalMs: 150 },
  { label: '1.5x', intervalMs: 105 },
  { label: '2x', intervalMs: 70 },
] as const;

const BEST_SCORE_STORAGE_KEY = 'veil:call-snake:best';
const SWIPE_THRESHOLD_PX = 18;

export type SnakeDirection = 'up' | 'down' | 'left' | 'right';

export interface GridPoint {
  x: number;
  y: number;
}

export interface SnakeGameState {
  snake: GridPoint[];
  direction: SnakeDirection;
  queue: SnakeDirection[];
  food: GridPoint | null;
  score: number;
  gameOver: boolean;
  won: boolean;
}

export function isOppositeDirection(a: SnakeDirection, b: SnakeDirection): boolean {
  return (
    (a === 'up' && b === 'down') ||
    (a === 'down' && b === 'up') ||
    (a === 'left' && b === 'right') ||
    (a === 'right' && b === 'left')
  );
}

export function spawnFood(
  snake: GridPoint[],
  gridSize = SNAKE_GRID_SIZE,
  rng: () => number = Math.random,
): GridPoint | null {
  const occupied = new Set(snake.map((segment) => `${segment.x},${segment.y}`));
  const freeCells: GridPoint[] = [];
  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      if (!occupied.has(`${x},${y}`)) {
        freeCells.push({ x, y });
      }
    }
  }
  if (freeCells.length === 0) {
    return null;
  }
  const index = Math.min(freeCells.length - 1, Math.floor(rng() * freeCells.length));
  return freeCells[index];
}

export function createInitialSnakeState(
  gridSize = SNAKE_GRID_SIZE,
  rng: () => number = Math.random,
): SnakeGameState {
  const midY = Math.floor(gridSize / 2);
  const headX = Math.floor(gridSize / 2);
  const snake: GridPoint[] = [
    { x: headX, y: midY },
    { x: headX - 1, y: midY },
    { x: headX - 2, y: midY },
  ];
  return {
    snake,
    direction: 'right',
    queue: [],
    food: spawnFood(snake, gridSize, rng),
    score: 0,
    gameOver: false,
    won: false,
  };
}

export function queueSnakeDirection(state: SnakeGameState, next: SnakeDirection): SnakeGameState {
  if (state.gameOver) {
    return state;
  }
  const last = state.queue.length > 0 ? state.queue[state.queue.length - 1] : state.direction;
  if (last === next || isOppositeDirection(last, next) || state.queue.length >= 2) {
    return state;
  }
  return {
    ...state,
    queue: [...state.queue, next],
  };
}

export function stepSnakeState(
  state: SnakeGameState,
  gridSize = SNAKE_GRID_SIZE,
  rng: () => number = Math.random,
): SnakeGameState {
  if (state.gameOver || state.snake.length === 0) {
    return state;
  }

  let direction = state.direction;
  let queue = state.queue;
  if (queue.length > 0) {
    direction = queue[0];
    queue = queue.slice(1);
  }

  const head = state.snake[0];
  let nextHead: GridPoint;
  switch (direction) {
    case 'up':
      nextHead = { x: head.x, y: (head.y - 1 + gridSize) % gridSize };
      break;
    case 'down':
      nextHead = { x: head.x, y: (head.y + 1) % gridSize };
      break;
    case 'left':
      nextHead = { x: (head.x - 1 + gridSize) % gridSize, y: head.y };
      break;
    case 'right':
      nextHead = { x: (head.x + 1) % gridSize, y: head.y };
      break;
  }

  const willEat = state.food !== null && nextHead.x === state.food.x && nextHead.y === state.food.y;
  const bodyToCheck = willEat ? state.snake : state.snake.slice(0, state.snake.length - 1);
  if (bodyToCheck.some((segment) => segment.x === nextHead.x && segment.y === nextHead.y)) {
    return {
      ...state,
      direction,
      queue,
      gameOver: true,
    };
  }

  const nextSnake = willEat
    ? [nextHead, ...state.snake]
    : [nextHead, ...state.snake.slice(0, state.snake.length - 1)];
  const nextScore = willEat ? state.score + 1 : state.score;
  const nextFood = willEat ? spawnFood(nextSnake, gridSize, rng) : state.food;
  const won = willEat && nextFood === null;

  return {
    snake: nextSnake,
    direction,
    queue,
    food: nextFood,
    score: nextScore,
    gameOver: won,
    won,
  };
}

@Component({
  selector: 'app-call-snake-game',
  host: {
    '(window:keydown)': 'onKeydown($event)',
  },
  template: `
    <section
      role="region"
      [attr.aria-label]="i18n.t('call.snakeTitle')"
      class="veil-pop w-full max-w-[320px] rounded-3xl border border-outline-variant/60 bg-surface-high/95 p-3.5 text-on-surface shadow-2xl backdrop-blur-md sm:max-w-[340px]"
    >
      <div class="mb-2.5 flex items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-2">
          <span
            class="inline-flex size-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              class="size-4"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M5 17c0-2 1.8-3 4-3h5c2.2 0 4-1 4-3s-1.8-3-4-3h-4a3 3 0 1 1 0-6h5" />
              <circle cx="17" cy="5" r="1.4" fill="currentColor" stroke="none" />
              <path d="M18.6 5H21" />
            </svg>
          </span>
          <span class="truncate text-sm font-semibold">{{ i18n.t('call.snakeTitle') }}</span>
        </div>

        <div class="flex items-center gap-1.5">
          <span
            class="rounded-full bg-surface-container px-2 py-0.5 text-[11px] font-medium tabular-nums text-on-surface-variant"
          >
            {{ i18n.t('call.snakeScore') }}:
            <strong class="text-on-surface">{{ gameState().score }}</strong>
          </span>
          <span
            class="rounded-full bg-surface-container px-2 py-0.5 text-[11px] font-medium tabular-nums text-on-surface-variant"
          >
            {{ i18n.t('call.snakeBest') }}:
            <strong class="text-on-surface">{{ bestScore() }}</strong>
          </span>
        </div>
      </div>

      <div
        class="relative aspect-square w-full overflow-hidden rounded-2xl border border-outline-variant/50 bg-[#0d1117] touch-none select-none"
        (pointerdown)="onPointerDown($event)"
        (pointermove)="onPointerMove($event)"
        (pointerup)="onPointerEnd()"
        (pointercancel)="onPointerEnd()"
      >
        <canvas #boardCanvas class="block h-full w-full"></canvas>

        @if (gameState().gameOver) {
          <div
            class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0d1117]/80 p-4 text-center backdrop-blur-[2px]"
          >
            <p class="text-lg font-bold text-white">{{ i18n.t('call.snakeGameOver') }}</p>
            <p class="text-xs font-medium text-white/75 tabular-nums">
              {{ i18n.t('call.snakeScore') }}: {{ gameState().score }} ·
              {{ i18n.t('call.snakeBest') }}: {{ bestScore() }}
            </p>
            <div class="flex items-center gap-2">
              <button type="button" class="m3-btn-filled py-1.5 text-xs" (click)="restart()">
                <span class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true"
                  >replay</span
                >
                {{ i18n.t('call.snakePlayAgain') }}
              </button>
              <button type="button" class="m3-btn-tonal py-1.5 text-xs" (click)="closed.emit()">
                <span class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true"
                  >close</span
                >
                {{ i18n.t('call.snakeClose') }}
              </button>
            </div>
          </div>
        }
      </div>

      <div class="mt-2.5 flex items-center justify-between gap-2">
        <p class="truncate text-[11px] text-on-surface-variant">
          {{ i18n.t('call.snakeHint') }}
        </p>
        <div class="flex shrink-0 items-center gap-1">
          <button
            type="button"
            class="inline-flex h-7 cursor-pointer items-center justify-center rounded-full border border-outline-variant/50 bg-surface-container px-2 text-[11px] font-semibold tabular-nums text-on-surface transition hover:bg-surface-container-highest"
            [attr.aria-label]="i18n.t('call.snakeSpeed') + ': ' + currentSpeed().label"
            [attr.title]="i18n.t('call.snakeSpeed')"
            (click)="cycleSpeed()"
          >
            {{ currentSpeed().label }}
          </button>
          <button
            type="button"
            class="m3-icon-btn size-8"
            [disabled]="gameState().gameOver"
            [attr.aria-label]="paused() ? i18n.t('call.snakeResume') : i18n.t('call.snakePause')"
            [attr.title]="paused() ? i18n.t('call.snakeResume') : i18n.t('call.snakePause')"
            (click)="togglePause()"
          >
            <span class="material-symbols-rounded" style="font-size: 18px" aria-hidden="true">
              {{ paused() ? 'play_arrow' : 'pause' }}
            </span>
          </button>
          <button
            type="button"
            class="m3-icon-btn size-8"
            [attr.aria-label]="i18n.t('call.snakeClose')"
            [attr.title]="i18n.t('call.snakeClose')"
            (click)="closed.emit()"
          >
            <span class="material-symbols-rounded" style="font-size: 18px" aria-hidden="true"
              >close</span
            >
          </button>
        </div>
      </div>
    </section>
  `,
})
export class CallSnakeGame {
  protected readonly i18n = inject(I18nService);

  readonly closed = output<void>();

  protected readonly gameState = signal<SnakeGameState>(createInitialSnakeState());
  protected readonly paused = signal(false);
  protected readonly speedIndex = signal(0);
  protected readonly currentSpeed = computed(() => SNAKE_SPEEDS[this.speedIndex()]);
  protected readonly bestScore = signal(this.loadBestScore());

  private readonly boardCanvas = viewChild<ElementRef<HTMLCanvasElement>>('boardCanvas');
  private pointerAnchor: GridPoint | null = null;
  private activePointerId: number | null = null;

  constructor() {
    effect(() => {
      const state = this.gameState();
      if (state.score > this.bestScore()) {
        this.bestScore.set(state.score);
        this.saveBestScore(state.score);
      }
      this.drawBoard(state);
    });

    effect((onCleanup) => {
      const intervalMs = this.currentSpeed().intervalMs;
      if (typeof window === 'undefined') {
        return;
      }
      const timerId = window.setInterval(() => {
        if (this.paused() || this.gameState().gameOver) {
          return;
        }
        this.gameState.update((state) => stepSnakeState(state));
      }, intervalMs);

      onCleanup(() => {
        window.clearInterval(timerId);
      });
    });
  }

  protected cycleSpeed(): void {
    this.speedIndex.update((index) => (index + 1) % SNAKE_SPEEDS.length);
  }

  protected togglePause(): void {
    if (this.gameState().gameOver) {
      return;
    }
    this.paused.update((value) => !value);
  }

  protected restart(): void {
    this.paused.set(false);
    this.gameState.set(createInitialSnakeState());
  }

  protected onKeydown(event: KeyboardEvent): void {
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closed.emit();
      return;
    }

    if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      event.stopPropagation();
      if (this.gameState().gameOver) {
        this.restart();
      } else {
        this.togglePause();
      }
      return;
    }

    const direction = this.mapKeyToDirection(event.key);
    if (!direction) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.gameState.update((state) => queueSnakeDirection(state, direction));
  }

  protected onPointerDown(event: PointerEvent): void {
    if (this.gameState().gameOver) {
      return;
    }
    this.activePointerId = event.pointerId;
    this.pointerAnchor = { x: event.clientX, y: event.clientY };
  }

  protected onPointerMove(event: PointerEvent): void {
    if (this.activePointerId !== event.pointerId || !this.pointerAnchor) {
      return;
    }
    const dx = event.clientX - this.pointerAnchor.x;
    const dy = event.clientY - this.pointerAnchor.y;
    if (Math.hypot(dx, dy) < SWIPE_THRESHOLD_PX) {
      return;
    }
    const direction: SnakeDirection =
      Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    this.gameState.update((state) => queueSnakeDirection(state, direction));
    this.pointerAnchor = { x: event.clientX, y: event.clientY };
  }

  protected onPointerEnd(): void {
    this.activePointerId = null;
    this.pointerAnchor = null;
  }

  private mapKeyToDirection(key: string): SnakeDirection | null {
    switch (key) {
      case 'ArrowUp':
      case 'w':
      case 'W':
        return 'up';
      case 'ArrowDown':
      case 's':
      case 'S':
        return 'down';
      case 'ArrowLeft':
      case 'a':
      case 'A':
        return 'left';
      case 'ArrowRight':
      case 'd':
      case 'D':
        return 'right';
      default:
        return null;
    }
  }

  private drawBoard(state: SnakeGameState): void {
    const canvas = this.boardCanvas()?.nativeElement;
    if (!canvas || typeof window === 'undefined') {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const cssSize = Math.max(200, Math.round(canvas.clientWidth || 288));
    const dpr = window.devicePixelRatio || 1;
    const targetSize = Math.round(cssSize * dpr);
    if (canvas.width !== targetSize || canvas.height !== targetSize) {
      canvas.width = targetSize;
      canvas.height = targetSize;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, cssSize, cssSize);

    const cell = cssSize / SNAKE_GRID_SIZE;

    // Subtle grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i < SNAKE_GRID_SIZE; i++) {
      const pos = Math.round(i * cell) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, cssSize);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(cssSize, pos);
      ctx.stroke();
    }

    // Food with soft glow
    if (state.food) {
      const fx = (state.food.x + 0.5) * cell;
      const fy = (state.food.y + 0.5) * cell;
      const radius = cell * 0.34;
      ctx.save();
      ctx.shadowColor = '#fb7185';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(fx, fy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#fecdd3';
      ctx.beginPath();
      ctx.arc(fx - radius * 0.25, fy - radius * 0.25, radius * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }

    // Snake segments from tail to head
    const total = Math.max(1, state.snake.length - 1);
    for (let i = state.snake.length - 1; i >= 0; i--) {
      const seg = state.snake[i];
      const isHead = i === 0;
      const pad = isHead ? cell * 0.08 : cell * 0.13;
      const x = seg.x * cell + pad;
      const y = seg.y * cell + pad;
      const size = cell - pad * 2;
      const r = size * (isHead ? 0.36 : 0.28);

      const t = i / total;
      const g = Math.round(215 - t * 65);
      const b = Math.round(135 - t * 40);
      ctx.fillStyle = isHead ? '#34d399' : `rgb(16, ${g}, ${b})`;

      this.drawRoundedRect(ctx, x, y, size, size, r);
      ctx.fill();

      if (isHead) {
        this.drawEyes(ctx, x, y, size, state.direction);
      }
    }

    ctx.restore();
  }

  private drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
  ): void {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  private drawEyes(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    direction: SnakeDirection,
  ): void {
    const eyeRadius = Math.max(1.3, size * 0.11);
    const near = 0.28;
    const far = 0.72;
    let first: GridPoint;
    let second: GridPoint;

    switch (direction) {
      case 'up':
        first = { x: x + size * near, y: y + size * near };
        second = { x: x + size * far, y: y + size * near };
        break;
      case 'down':
        first = { x: x + size * near, y: y + size * far };
        second = { x: x + size * far, y: y + size * far };
        break;
      case 'left':
        first = { x: x + size * near, y: y + size * near };
        second = { x: x + size * near, y: y + size * far };
        break;
      case 'right':
        first = { x: x + size * far, y: y + size * near };
        second = { x: x + size * far, y: y + size * far };
        break;
    }

    ctx.fillStyle = '#06281e';
    ctx.beginPath();
    ctx.arc(first.x, first.y, eyeRadius, 0, Math.PI * 2);
    ctx.arc(second.x, second.y, eyeRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  private loadBestScore(): number {
    if (typeof localStorage === 'undefined') {
      return 0;
    }
    try {
      const raw = localStorage.getItem(BEST_SCORE_STORAGE_KEY);
      const parsed = raw ? Number.parseInt(raw, 10) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  private saveBestScore(score: number): void {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(score));
    } catch {
      // Ignore storage quota or privacy errors
    }
  }
}
