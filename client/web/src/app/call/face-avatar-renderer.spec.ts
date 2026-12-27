import {
  ActiveFaceAvatarPreset,
  createNeutralExpression,
  extractFaceExpression,
  renderFaceAvatar,
  smoothExpression,
} from './face-avatar-renderer';

function createMockCanvasContext(): CanvasRenderingContext2D {
  const noop = () => undefined;
  const gradient = { addColorStop: noop };
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    shadowColor: '',
    shadowBlur: 0,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    fillRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    arcTo: noop,
    ellipse: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    fill: noop,
    stroke: noop,
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
  } as unknown as CanvasRenderingContext2D;
}

describe('face-avatar-renderer', () => {
  it('creates a neutral undetected expression', () => {
    const expr = createNeutralExpression();
    expect(expr.detected).toBe(false);
    expect(expr.yaw).toBe(0);
    expect(expr.pitch).toBe(0);
    expect(expr.roll).toBe(0);
    expect(expr.jawOpen).toBe(0);
    expect(expr.eyeBlinkLeft).toBe(0);
    expect(expr.eyeBlinkRight).toBe(0);
  });

  it('extracts and clamps blendshapes and head pose from MediaPipe outputs', () => {
    const categories = [
      { categoryName: 'eyeBlinkLeft', score: 0.85 },
      { categoryName: 'eyeBlinkRight', score: 1.4 },
      { categoryName: 'jawOpen', score: 0.6 },
      { categoryName: 'mouthSmileLeft', score: 0.5 },
      { categoryName: 'mouthSmileRight', score: 0.9 },
      { categoryName: 'browInnerUp', score: 0.4 },
      { categoryName: 'cheekPuff', score: -0.2 },
    ];

    // Column-major 4x4 rotation matrix tilted moderately
    const matrix = [0.95, 0.25, 0, 0, -0.25, 0.95, 0, 0, 0.35, -0.2, 0.9, 0, 0, 0, 0, 1];

    const expr = extractFaceExpression(categories, matrix);
    expect(expr.detected).toBe(true);
    expect(expr.eyeBlinkLeft).toBeCloseTo(0.85, 5);
    expect(expr.eyeBlinkRight).toBe(1);
    expect(expr.jawOpen).toBeCloseTo(0.6, 5);
    expect(expr.mouthSmile).toBeCloseTo(0.7, 5);
    expect(expr.browRaise).toBeCloseTo(0.4, 5);
    expect(expr.cheekPuff).toBe(0);
    expect(expr.yaw).toBeGreaterThanOrEqual(-1);
    expect(expr.yaw).toBeLessThanOrEqual(1);
    expect(expr.pitch).toBeGreaterThanOrEqual(-1);
    expect(expr.pitch).toBeLessThanOrEqual(1);
    expect(expr.roll).toBeGreaterThanOrEqual(-0.55);
    expect(expr.roll).toBeLessThanOrEqual(0.55);
  });

  it('smoothly interpolates expressions toward target', () => {
    const prev = createNeutralExpression();
    const next = {
      ...createNeutralExpression(),
      jawOpen: 1,
      yaw: 0.8,
      detected: true,
    };

    const smoothed = smoothExpression(prev, next, 0.5);
    expect(smoothed.jawOpen).toBeCloseTo(0.5, 5);
    expect(smoothed.yaw).toBeCloseTo(0.4, 5);
    expect(smoothed.detected).toBe(true);
  });

  it('renders all seven avatar presets without errors', () => {
    const ctx = createMockCanvasContext();
    const presets: ActiveFaceAvatarPreset[] = [
      'veil',
      'fox',
      'cat',
      'robot',
      'dog',
      'chicken',
      'cow',
    ];
    const expr = {
      ...createNeutralExpression(),
      jawOpen: 0.45,
      mouthSmile: 0.6,
      eyeBlinkLeft: 0.2,
      eyeBlinkRight: 0.8,
      browRaise: 0.5,
      detected: true,
    };

    for (const preset of presets) {
      expect(() => renderFaceAvatar(ctx, 640, 480, preset, expr, 1.5)).not.toThrow();
      expect(() =>
        renderFaceAvatar(ctx, 640, 480, preset, createNeutralExpression(), 4.0),
      ).not.toThrow();
    }
  });
});
