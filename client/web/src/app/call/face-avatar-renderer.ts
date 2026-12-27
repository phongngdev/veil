export type FaceAvatarPreset = 'off' | 'veil' | 'fox' | 'cat' | 'robot' | 'dog' | 'chicken' | 'cow';
export type ActiveFaceAvatarPreset = Exclude<FaceAvatarPreset, 'off'>;

export interface FaceExpression {
  yaw: number;
  pitch: number;
  roll: number;
  eyeBlinkLeft: number;
  eyeBlinkRight: number;
  jawOpen: number;
  mouthSmile: number;
  browRaise: number;
  cheekPuff: number;
  detected: boolean;
}

export interface BlendshapeCategory {
  categoryName: string;
  score: number;
}

export function createNeutralExpression(): FaceExpression {
  return {
    yaw: 0,
    pitch: 0,
    roll: 0,
    eyeBlinkLeft: 0,
    eyeBlinkRight: 0,
    jawOpen: 0,
    mouthSmile: 0,
    browRaise: 0,
    cheekPuff: 0,
    detected: false,
  };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function extractFaceExpression(
  categories: readonly BlendshapeCategory[] | undefined,
  matrixData: ArrayLike<number> | undefined,
): FaceExpression {
  const scores = new Map<string, number>();
  if (categories) {
    for (const item of categories) {
      scores.set(item.categoryName, clamp(item.score, 0, 1));
    }
  }

  const get = (name: string) => scores.get(name) ?? 0;

  const smile = clamp((get('mouthSmileLeft') + get('mouthSmileRight')) / 2, 0, 1);
  const brow = clamp(
    Math.max(get('browInnerUp'), (get('browOuterUpLeft') + get('browOuterUpRight')) / 2),
    0,
    1,
  );

  let yaw = 0;
  let pitch = 0;
  let roll = 0;

  if (matrixData && matrixData.length >= 16) {
    // Column-major 4x4 transformation matrix from MediaPipe Face Landmarker.
    // Basis vectors:
    //   X: (m[0], m[1], m[2])
    //   Y: (m[4], m[5], m[6])
    //   Z: (m[8], m[9], m[10])
    const m0 = matrixData[0];
    const m1 = matrixData[1];
    const m2 = matrixData[2];
    const m8 = matrixData[8];
    const m9 = matrixData[9];
    const m10 = matrixData[10];

    const rawYaw = Math.atan2(m8, Math.max(0.001, Math.hypot(m9, m10)));
    const rawPitch = Math.atan2(-m9, Math.max(0.001, Math.hypot(m8, m10)));
    const rawRoll = Math.atan2(m1, Math.max(0.001, Math.hypot(m0, m2)));

    // Negate yaw & roll so the avatar mirrors natural head movement.
    yaw = clamp(-rawYaw / 0.65, -1, 1);
    pitch = clamp(-rawPitch / 0.55, -1, 1);
    roll = clamp(-rawRoll, -0.55, 0.55);
  }

  return {
    yaw,
    pitch,
    roll,
    eyeBlinkLeft: get('eyeBlinkLeft'),
    eyeBlinkRight: get('eyeBlinkRight'),
    jawOpen: get('jawOpen'),
    mouthSmile: smile,
    browRaise: brow,
    cheekPuff: get('cheekPuff'),
    detected: true,
  };
}

export function smoothExpression(
  prev: FaceExpression,
  next: FaceExpression,
  alpha = 0.38,
): FaceExpression {
  const t = clamp(alpha, 0, 1);
  return {
    yaw: lerp(prev.yaw, next.yaw, t),
    pitch: lerp(prev.pitch, next.pitch, t),
    roll: lerp(prev.roll, next.roll, t),
    eyeBlinkLeft: lerp(prev.eyeBlinkLeft, next.eyeBlinkLeft, t),
    eyeBlinkRight: lerp(prev.eyeBlinkRight, next.eyeBlinkRight, t),
    jawOpen: lerp(prev.jawOpen, next.jawOpen, t),
    mouthSmile: lerp(prev.mouthSmile, next.mouthSmile, t),
    browRaise: lerp(prev.browRaise, next.browRaise, t),
    cheekPuff: lerp(prev.cheekPuff, next.cheekPuff, t),
    detected: next.detected,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function getIdleBlink(timeSec: number): number {
  const cycle = timeSec % 4.2;
  if (cycle < 3.92) return 0;
  const p = (cycle - 3.92) / 0.28;
  return Math.sin(p * Math.PI);
}

interface Palette {
  bgTop: string;
  bgBottom: string;
  glow: string;
}

const PRESET_PALETTES: Record<ActiveFaceAvatarPreset, Palette> = {
  veil: {
    bgTop: '#071316',
    bgBottom: '#0b1020',
    glow: 'rgba(16, 185, 129, 0.24)',
  },
  fox: {
    bgTop: '#24130b',
    bgBottom: '#140c10',
    glow: 'rgba(249, 115, 22, 0.24)',
  },
  cat: {
    bgTop: '#1b1629',
    bgBottom: '#0f111c',
    glow: 'rgba(167, 139, 250, 0.24)',
  },
  robot: {
    bgTop: '#0b1929',
    bgBottom: '#0a0f1a',
    glow: 'rgba(56, 189, 248, 0.26)',
  },
  dog: {
    bgTop: '#241a10',
    bgBottom: '#14100b',
    glow: 'rgba(217, 155, 82, 0.26)',
  },
  chicken: {
    bgTop: '#241f12',
    bgBottom: '#14110c',
    glow: 'rgba(250, 204, 21, 0.24)',
  },
  cow: {
    bgTop: '#162018',
    bgBottom: '#0d1310',
    glow: 'rgba(244, 114, 182, 0.22)',
  },
};

export function renderFaceAvatar(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  preset: ActiveFaceAvatarPreset,
  expr: FaceExpression,
  timeSec: number,
): void {
  const palette = PRESET_PALETTES[preset];

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, palette.bgTop);
  bg.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Ambient glow behind head
  const cx = width / 2;
  const cy = height / 2 + height * 0.03;
  const unit = Math.min(width, height) * 0.34;
  const idlePulse = 0.92 + Math.sin(timeSec * 2.1) * 0.08;
  const glowRadius = unit * (expr.detected ? 1.85 : 1.7 * idlePulse);

  const radial = ctx.createRadialGradient(cx, cy - unit * 0.1, unit * 0.15, cx, cy, glowRadius);
  radial.addColorStop(0, palette.glow);
  radial.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, width, height);

  // Subtle idle breathing & blink when no face is currently tracked
  const bob = Math.sin(timeSec * 2.2) * (unit * 0.035);
  const idleBlink = expr.detected ? 0 : getIdleBlink(timeSec);
  const blinkL = clamp(Math.max(expr.eyeBlinkLeft, idleBlink), 0, 1);
  const blinkR = clamp(Math.max(expr.eyeBlinkRight, idleBlink), 0, 1);
  const effective: FaceExpression = {
    ...expr,
    eyeBlinkLeft: blinkL,
    eyeBlinkRight: blinkR,
  };

  ctx.save();
  ctx.translate(cx + expr.yaw * unit * 0.16, cy + bob + expr.pitch * unit * 0.12);
  ctx.rotate(expr.roll);

  // Subtle standby halo ring when waiting for face detection
  if (!expr.detected) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(2, unit * 0.02);
    ctx.beginPath();
    ctx.arc(0, 0, unit * (1.28 + Math.sin(timeSec * 2.5) * 0.04), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  switch (preset) {
    case 'veil':
      drawVeilMask(ctx, unit, effective, timeSec);
      break;
    case 'fox':
      drawFoxAvatar(ctx, unit, effective);
      break;
    case 'cat':
      drawCatAvatar(ctx, unit, effective);
      break;
    case 'robot':
      drawRobotAvatar(ctx, unit, effective, timeSec);
      break;
    case 'dog':
      drawDogAvatar(ctx, unit, effective);
      break;
    case 'chicken':
      drawChickenAvatar(ctx, unit, effective);
      break;
    case 'cow':
      drawCowAvatar(ctx, unit, effective);
      break;
  }

  ctx.restore();
}

function drawVeilMask(
  ctx: CanvasRenderingContext2D,
  unit: number,
  expr: FaceExpression,
  timeSec: number,
): void {
  const px = expr.yaw * unit * 0.13;
  const py = expr.pitch * unit * 0.09;
  const cheekScale = 1 + expr.cheekPuff * 0.08;

  // Shoulders silhouette
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(0, unit * 1.15, unit * 0.92, unit * 0.45, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Outer sleek mask contour
  ctx.save();
  ctx.scale(cheekScale, 1);
  const maskGrad = ctx.createLinearGradient(0, -unit, 0, unit * 0.95);
  maskGrad.addColorStop(0, '#1f2937');
  maskGrad.addColorStop(0.55, '#111827');
  maskGrad.addColorStop(1, '#090d16');

  ctx.beginPath();
  ctx.moveTo(0, -unit * 0.96);
  ctx.bezierCurveTo(unit * 0.85, -unit * 0.94, unit * 0.88, -unit * 0.08, unit * 0.62, unit * 0.46);
  ctx.quadraticCurveTo(unit * 0.34, unit * 0.88, 0, unit * 0.95);
  ctx.quadraticCurveTo(-unit * 0.34, unit * 0.88, -unit * 0.62, unit * 0.46);
  ctx.bezierCurveTo(-unit * 0.88, -unit * 0.08, -unit * 0.85, -unit * 0.94, 0, -unit * 0.96);
  ctx.closePath();
  ctx.fillStyle = maskGrad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(52, 211, 153, 0.52)';
  ctx.lineWidth = Math.max(2, unit * 0.024);
  ctx.stroke();

  // Subtle center ridge
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = Math.max(1.5, unit * 0.015);
  ctx.beginPath();
  ctx.moveTo(px * 0.45, -unit * 0.88);
  ctx.lineTo(px * 0.85, unit * 0.84);
  ctx.stroke();
  ctx.restore();

  // Glowing brow plates (move with browRaise)
  const browLift = expr.browRaise * unit * 0.14;
  ctx.strokeStyle = '#6ee7b7';
  ctx.lineWidth = Math.max(3, unit * 0.036);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px - unit * 0.46, py - unit * 0.24 - browLift * 0.6);
  ctx.lineTo(px - unit * 0.14, py - unit * 0.18 - browLift);
  ctx.moveTo(px + unit * 0.46, py - unit * 0.24 - browLift * 0.6);
  ctx.lineTo(px + unit * 0.14, py - unit * 0.18 - browLift);
  ctx.stroke();

  // Glowing cyan-emerald eyes
  const drawEye = (side: -1 | 1, blink: number) => {
    const ex = px + side * unit * 0.3;
    const ey = py - unit * 0.02;
    const open = Math.max(0.08, 1 - blink);
    const ew = unit * 0.24;
    const eh = unit * 0.11 * open;

    ctx.save();
    ctx.shadowColor = '#34d399';
    ctx.shadowBlur = unit * 0.14;
    ctx.fillStyle = '#5eead4';
    ctx.beginPath();
    ctx.ellipse(ex, ey, ew * 0.52, eh, side * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawEye(-1, expr.eyeBlinkLeft);
  drawEye(1, expr.eyeBlinkRight);

  // Expressive voice-reactive mouth bars
  const mx = px;
  const my = py + unit * 0.44;
  const barCount = 5;
  const barGap = unit * 0.09;
  const smileLift = expr.mouthSmile * unit * 0.06;
  ctx.save();
  ctx.fillStyle = '#34d399';
  ctx.shadowColor = '#10b981';
  ctx.shadowBlur = unit * 0.1;
  for (let i = 0; i < barCount; i++) {
    const offset = i - 2;
    const centerWeight = 1 - Math.abs(offset) * 0.24;
    const pulse = 0.02 * Math.sin(timeSec * 8 + i * 1.1);
    const barH = unit * (0.045 + Math.max(0, expr.jawOpen * 0.26 + pulse) * centerWeight);
    const barW = unit * 0.052;
    const bx = mx + offset * barGap - barW / 2;
    const by = my - barH / 2 - Math.abs(offset) * smileLift * 0.55;
    drawRoundedRectPath(ctx, bx, by, barW, barH, barW / 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawFoxAvatar(ctx: CanvasRenderingContext2D, unit: number, expr: FaceExpression): void {
  const px = expr.yaw * unit * 0.14;
  const py = expr.pitch * unit * 0.09;
  const earTwitch = expr.browRaise * 0.12;
  const cheekScale = 1 + expr.cheekPuff * 0.1;

  // Pointed fox ears
  const drawEar = (side: -1 | 1) => {
    ctx.save();
    ctx.rotate(side * earTwitch);
    ctx.beginPath();
    ctx.moveTo(side * unit * 0.24, -unit * 0.46);
    ctx.lineTo(side * unit * 0.72, -unit * 1.05);
    ctx.lineTo(side * unit * 0.76, -unit * 0.2);
    ctx.closePath();
    ctx.fillStyle = '#ea580c';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(side * unit * 0.34, -unit * 0.48);
    ctx.lineTo(side * unit * 0.66, -unit * 0.9);
    ctx.lineTo(side * unit * 0.66, -unit * 0.32);
    ctx.closePath();
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.restore();
  };
  drawEar(-1);
  drawEar(1);

  // Fluffy head shape
  ctx.save();
  ctx.scale(cheekScale, 1);
  ctx.beginPath();
  ctx.moveTo(0, -unit * 0.72);
  ctx.bezierCurveTo(unit * 0.68, -unit * 0.72, unit * 0.98, -unit * 0.1, unit * 0.88, unit * 0.26);
  ctx.quadraticCurveTo(unit * 0.6, unit * 0.74, 0, unit * 0.82);
  ctx.quadraticCurveTo(-unit * 0.6, unit * 0.74, -unit * 0.88, unit * 0.26);
  ctx.bezierCurveTo(-unit * 0.98, -unit * 0.1, -unit * 0.68, -unit * 0.72, 0, -unit * 0.72);
  ctx.closePath();
  ctx.fillStyle = '#f97316';
  ctx.fill();

  // Cream cheek & muzzle fur
  ctx.beginPath();
  ctx.moveTo(-unit * 0.84, unit * 0.2);
  ctx.quadraticCurveTo(-unit * 0.42, unit * 0.06, 0, unit * 0.24);
  ctx.quadraticCurveTo(unit * 0.42, unit * 0.06, unit * 0.84, unit * 0.2);
  ctx.quadraticCurveTo(unit * 0.54, unit * 0.72, 0, unit * 0.8);
  ctx.quadraticCurveTo(-unit * 0.54, unit * 0.72, -unit * 0.84, unit * 0.2);
  ctx.closePath();
  ctx.fillStyle = '#fff7ed';
  ctx.fill();
  ctx.restore();

  // Brows
  const browLift = expr.browRaise * unit * 0.12;
  ctx.strokeStyle = '#7c2d12';
  ctx.lineWidth = Math.max(2.5, unit * 0.032);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px - unit * 0.42, py - unit * 0.28 - browLift);
  ctx.quadraticCurveTo(
    px - unit * 0.3,
    py - unit * 0.34 - browLift,
    px - unit * 0.18,
    py - unit * 0.27 - browLift,
  );
  ctx.moveTo(px + unit * 0.18, py - unit * 0.27 - browLift);
  ctx.quadraticCurveTo(
    px + unit * 0.3,
    py - unit * 0.34 - browLift,
    px + unit * 0.42,
    py - unit * 0.28 - browLift,
  );
  ctx.stroke();

  // Eyes
  drawCuteEye(ctx, px - unit * 0.3, py - unit * 0.02, unit * 0.13, expr.eyeBlinkLeft, '#1c1917');
  drawCuteEye(ctx, px + unit * 0.3, py - unit * 0.02, unit * 0.13, expr.eyeBlinkRight, '#1c1917');

  // Nose
  ctx.fillStyle = '#1c1917';
  ctx.beginPath();
  ctx.ellipse(px, py + unit * 0.28, unit * 0.11, unit * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();

  // Mouth
  drawCuteMouth(ctx, px, py + unit * 0.43, unit, expr, '#7c2d12', '#fb7185');
}

function drawCatAvatar(ctx: CanvasRenderingContext2D, unit: number, expr: FaceExpression): void {
  const px = expr.yaw * unit * 0.14;
  const py = expr.pitch * unit * 0.09;
  const earLift = expr.browRaise * 0.09;
  const cheekScale = 1 + expr.cheekPuff * 0.1;

  // Cat ears
  const drawEar = (side: -1 | 1) => {
    ctx.save();
    ctx.rotate(side * earLift);
    ctx.beginPath();
    ctx.moveTo(side * unit * 0.2, -unit * 0.56);
    ctx.lineTo(side * unit * 0.64, -unit * 1.02);
    ctx.lineTo(side * unit * 0.72, -unit * 0.26);
    ctx.closePath();
    ctx.fillStyle = '#a78bfa';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(side * unit * 0.3, -unit * 0.56);
    ctx.lineTo(side * unit * 0.58, -unit * 0.88);
    ctx.lineTo(side * unit * 0.62, -unit * 0.36);
    ctx.closePath();
    ctx.fillStyle = '#f9a8d4';
    ctx.fill();
    ctx.restore();
  };
  drawEar(-1);
  drawEar(1);

  // Round head
  ctx.save();
  ctx.scale(cheekScale, 1);
  const headGrad = ctx.createLinearGradient(0, -unit * 0.8, 0, unit * 0.8);
  headGrad.addColorStop(0, '#c4b5fd');
  headGrad.addColorStop(1, '#7c3aed');
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.04, unit * 0.82, unit * 0.74, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Whiskers
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = Math.max(1.8, unit * 0.02);
  ctx.lineCap = 'round';
  for (const side of [-1, 1] as const) {
    for (const dy of [-0.04, 0.08, 0.2]) {
      ctx.beginPath();
      ctx.moveTo(px + side * unit * 0.44, py + unit * (0.26 + dy * 0.6));
      ctx.lineTo(px + side * unit * 0.86, py + unit * (0.22 + dy * 1.1));
      ctx.stroke();
    }
  }

  // Blush cheeks when smiling
  if (expr.mouthSmile > 0.1) {
    ctx.fillStyle = `rgba(244, 114, 182, ${0.15 + expr.mouthSmile * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(px - unit * 0.44, py + unit * 0.22, unit * 0.13, unit * 0.075, 0, 0, Math.PI * 2);
    ctx.ellipse(px + unit * 0.44, py + unit * 0.22, unit * 0.13, unit * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Eyes
  drawCuteEye(ctx, px - unit * 0.3, py - unit * 0.02, unit * 0.145, expr.eyeBlinkLeft, '#1e1b4b');
  drawCuteEye(ctx, px + unit * 0.3, py - unit * 0.02, unit * 0.145, expr.eyeBlinkRight, '#1e1b4b');

  // Pink triangular nose
  ctx.fillStyle = '#f472b6';
  ctx.beginPath();
  ctx.moveTo(px, py + unit * 0.28);
  ctx.lineTo(px - unit * 0.08, py + unit * 0.19);
  ctx.lineTo(px + unit * 0.08, py + unit * 0.19);
  ctx.closePath();
  ctx.fill();

  // Mouth
  drawCuteMouth(ctx, px, py + unit * 0.39, unit, expr, '#2e1065', '#fb7185');
}

function drawRobotAvatar(
  ctx: CanvasRenderingContext2D,
  unit: number,
  expr: FaceExpression,
  timeSec: number,
): void {
  const px = expr.yaw * unit * 0.13;
  const py = expr.pitch * unit * 0.09;

  // Antenna
  const antSway = Math.sin(timeSec * 3.2) * unit * 0.05;
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = Math.max(3, unit * 0.04);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -unit * 0.72);
  ctx.lineTo(antSway, -unit * 1.04);
  ctx.stroke();

  ctx.save();
  ctx.fillStyle = '#38bdf8';
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = unit * 0.16;
  ctx.beginPath();
  ctx.arc(antSway, -unit * 1.06, unit * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Side ear pods
  ctx.fillStyle = '#475569';
  drawRoundedRectPath(ctx, -unit * 0.96, -unit * 0.18, unit * 0.18, unit * 0.42, unit * 0.08);
  ctx.fill();
  drawRoundedRectPath(ctx, unit * 0.78, -unit * 0.18, unit * 0.18, unit * 0.42, unit * 0.08);
  ctx.fill();

  // Head shell
  const shellGrad = ctx.createLinearGradient(0, -unit * 0.75, 0, unit * 0.78);
  shellGrad.addColorStop(0, '#cbd5e1');
  shellGrad.addColorStop(1, '#64748b');
  ctx.fillStyle = shellGrad;
  drawRoundedRectPath(ctx, -unit * 0.82, -unit * 0.72, unit * 1.64, unit * 1.44, unit * 0.42);
  ctx.fill();

  // Dark visor screen
  ctx.fillStyle = '#0f172a';
  drawRoundedRectPath(ctx, -unit * 0.68, -unit * 0.48, unit * 1.36, unit * 1.0, unit * 0.28);
  ctx.fill();

  // LED eyes (smile arcs when smiling wide, otherwise glowing rounded squares)
  const happy = expr.mouthSmile > 0.45 && expr.eyeBlinkLeft < 0.5 && expr.eyeBlinkRight < 0.5;
  const drawLedEye = (side: -1 | 1, blink: number) => {
    const ex = px + side * unit * 0.29;
    const ey = py - unit * 0.08 - expr.browRaise * unit * 0.08;
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = unit * 0.12;
    if (happy) {
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = Math.max(3.5, unit * 0.048);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(ex, ey + unit * 0.05, unit * 0.13, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else {
      const open = Math.max(0.12, 1 - blink);
      const ew = unit * 0.22;
      const eh = unit * 0.2 * open;
      ctx.fillStyle = '#7dd3fc';
      drawRoundedRectPath(ctx, ex - ew / 2, ey - eh / 2, ew, eh, ew * 0.35);
      ctx.fill();
    }
    ctx.restore();
  };
  drawLedEye(-1, expr.eyeBlinkLeft);
  drawLedEye(1, expr.eyeBlinkRight);

  // LED bar mouth
  const barCount = 5;
  const barGap = unit * 0.1;
  ctx.save();
  ctx.fillStyle = '#38bdf8';
  ctx.shadowColor = '#0ea5e9';
  ctx.shadowBlur = unit * 0.1;
  for (let i = 0; i < barCount; i++) {
    const offset = i - 2;
    const weight = 1 - Math.abs(offset) * 0.22;
    const barW = unit * 0.062;
    const barH = unit * (0.045 + expr.jawOpen * 0.22 * weight);
    const bx = px + offset * barGap - barW / 2;
    const by = py + unit * 0.3 - barH / 2 - Math.abs(offset) * expr.mouthSmile * unit * 0.035;
    drawRoundedRectPath(ctx, bx, by, barW, barH, barW / 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawDogAvatar(ctx: CanvasRenderingContext2D, unit: number, expr: FaceExpression): void {
  const px = expr.yaw * unit * 0.14;
  const py = expr.pitch * unit * 0.09;
  const cheekScale = 1 + expr.cheekPuff * 0.09;
  const earLift = expr.browRaise * unit * 0.06;

  // Floppy puppy ears (sway gently with head roll)
  const drawEar = (side: -1 | 1) => {
    ctx.save();
    ctx.translate(side * unit * 0.68, -unit * 0.34 - earLift);
    ctx.rotate(side * 0.26 + expr.roll * 0.45);
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.ellipse(
      side * unit * 0.12,
      unit * 0.38,
      unit * 0.28,
      unit * 0.56,
      side * 0.14,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(
      side * unit * 0.1,
      unit * 0.42,
      unit * 0.18,
      unit * 0.38,
      side * 0.14,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();
  };
  drawEar(-1);
  drawEar(1);

  // Golden-brown head
  ctx.save();
  ctx.scale(cheekScale, 1);
  const headGrad = ctx.createLinearGradient(0, -unit * 0.8, 0, unit * 0.8);
  headGrad.addColorStop(0, '#f59e0b');
  headGrad.addColorStop(1, '#b45309');
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, unit * 0.82, unit * 0.78, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cream forehead blaze
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.ellipse(px * 0.25, -unit * 0.28, unit * 0.18, unit * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rounded cream muzzle
  ctx.fillStyle = '#fffbeb';
  ctx.beginPath();
  ctx.ellipse(px * 0.5, unit * 0.36, unit * 0.5, unit * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Expressive eyebrows
  const browLift = expr.browRaise * unit * 0.12;
  ctx.strokeStyle = '#fef3c7';
  ctx.lineWidth = Math.max(3, unit * 0.042);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px - unit * 0.42, py - unit * 0.3 - browLift);
  ctx.quadraticCurveTo(
    px - unit * 0.3,
    py - unit * 0.36 - browLift,
    px - unit * 0.18,
    py - unit * 0.29 - browLift,
  );
  ctx.moveTo(px + unit * 0.18, py - unit * 0.29 - browLift);
  ctx.quadraticCurveTo(
    px + unit * 0.3,
    py - unit * 0.36 - browLift,
    px + unit * 0.42,
    py - unit * 0.3 - browLift,
  );
  ctx.stroke();

  // Cute blinking eyes
  drawCuteEye(ctx, px - unit * 0.3, py - unit * 0.04, unit * 0.135, expr.eyeBlinkLeft, '#1c1917');
  drawCuteEye(ctx, px + unit * 0.3, py - unit * 0.04, unit * 0.135, expr.eyeBlinkRight, '#1c1917');

  // Dark shiny puppy nose
  ctx.fillStyle = '#1c1917';
  ctx.beginPath();
  ctx.ellipse(px, py + unit * 0.24, unit * 0.145, unit * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.beginPath();
  ctx.ellipse(px - unit * 0.05, py + unit * 0.21, unit * 0.045, unit * 0.025, -0.3, 0, Math.PI * 2);
  ctx.fill();

  // Vertical philtrum + happy mouth with tongue
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = Math.max(2, unit * 0.024);
  ctx.beginPath();
  ctx.moveTo(px, py + unit * 0.33);
  ctx.lineTo(px, py + unit * 0.43);
  ctx.stroke();
  drawCuteMouth(ctx, px, py + unit * 0.46, unit, expr, '#78350f', '#fb7185');
}

function drawChickenAvatar(
  ctx: CanvasRenderingContext2D,
  unit: number,
  expr: FaceExpression,
): void {
  const px = expr.yaw * unit * 0.14;
  const py = expr.pitch * unit * 0.09;
  const cheekScale = 1 + expr.cheekPuff * 0.1;
  const combBob = expr.browRaise * unit * 0.08;

  // 3-lobed bright red comb on top
  ctx.save();
  ctx.translate(px * 0.3, -combBob);
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(-unit * 0.2, -unit * 0.72, unit * 0.18, 0, Math.PI * 2);
  ctx.arc(0, -unit * 0.86, unit * 0.22, 0, Math.PI * 2);
  ctx.arc(unit * 0.22, -unit * 0.7, unit * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Side cheek / wing feather tufts
  ctx.fillStyle = '#e5e7eb';
  for (const side of [-1, 1] as const) {
    ctx.beginPath();
    ctx.ellipse(
      side * unit * 0.76,
      unit * 0.22,
      unit * 0.18,
      unit * 0.26,
      side * -0.45,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Round cream-white head
  ctx.save();
  ctx.scale(cheekScale, 1);
  const bodyGrad = ctx.createLinearGradient(0, -unit * 0.78, 0, unit * 0.82);
  bodyGrad.addColorStop(0, '#fffdf7');
  bodyGrad.addColorStop(1, '#f3f4f6');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.04, unit * 0.78, unit * 0.76, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Rosy cheeks
  ctx.fillStyle = `rgba(251, 113, 133, ${0.22 + expr.mouthSmile * 0.28})`;
  ctx.beginPath();
  ctx.ellipse(px - unit * 0.44, py + unit * 0.14, unit * 0.12, unit * 0.07, 0, 0, Math.PI * 2);
  ctx.ellipse(px + unit * 0.44, py + unit * 0.14, unit * 0.12, unit * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes
  drawCuteEye(ctx, px - unit * 0.3, py - unit * 0.08, unit * 0.12, expr.eyeBlinkLeft, '#1c1917');
  drawCuteEye(ctx, px + unit * 0.3, py - unit * 0.08, unit * 0.12, expr.eyeBlinkRight, '#1c1917');

  // Red wattle below beak
  const beakOpen = expr.jawOpen * unit * 0.2;
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.ellipse(
    px - unit * 0.06,
    py + unit * 0.36 + beakOpen * 0.55,
    unit * 0.08,
    unit * 0.13,
    0.15,
    0,
    Math.PI * 2,
  );
  ctx.ellipse(
    px + unit * 0.06,
    py + unit * 0.36 + beakOpen * 0.55,
    unit * 0.08,
    unit * 0.13,
    -0.15,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Beak opening dark interior
  const beakHalfW = unit * (0.2 + expr.mouthSmile * 0.05);
  const beakMidY = py + unit * 0.19;
  if (beakOpen > unit * 0.025) {
    ctx.fillStyle = '#7c2d12';
    ctx.beginPath();
    ctx.ellipse(
      px,
      beakMidY + beakOpen * 0.15,
      beakHalfW * 0.72,
      beakOpen * 0.65,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Upper beak triangle
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.moveTo(px - beakHalfW, beakMidY - beakOpen * 0.15);
  ctx.lineTo(px, beakMidY - unit * 0.17 - beakOpen * 0.2);
  ctx.lineTo(px + beakHalfW, beakMidY - beakOpen * 0.15);
  ctx.closePath();
  ctx.fill();

  // Lower beak triangle
  ctx.fillStyle = '#d97706';
  ctx.beginPath();
  ctx.moveTo(px - beakHalfW * 0.88, beakMidY + beakOpen * 0.18);
  ctx.lineTo(px, beakMidY + unit * 0.13 + beakOpen * 0.75);
  ctx.lineTo(px + beakHalfW * 0.88, beakMidY + beakOpen * 0.18);
  ctx.closePath();
  ctx.fill();
}

function drawCowAvatar(ctx: CanvasRenderingContext2D, unit: number, expr: FaceExpression): void {
  const px = expr.yaw * unit * 0.14;
  const py = expr.pitch * unit * 0.09;
  const cheekScale = 1 + expr.cheekPuff * 0.09;
  const earPerk = expr.browRaise * 0.14;

  // Small curved beige horns
  const drawHorn = (side: -1 | 1) => {
    ctx.fillStyle = '#fde68a';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = Math.max(1.5, unit * 0.016);
    ctx.beginPath();
    ctx.moveTo(side * unit * 0.34, -unit * 0.66);
    ctx.quadraticCurveTo(side * unit * 0.52, -unit * 1.02, side * unit * 0.34, -unit * 1.08);
    ctx.quadraticCurveTo(side * unit * 0.26, -unit * 0.92, side * unit * 0.18, -unit * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  drawHorn(-1);
  drawHorn(1);

  // Side cow ears
  const drawEar = (side: -1 | 1) => {
    ctx.save();
    ctx.translate(side * unit * 0.72, -unit * 0.24);
    ctx.rotate(side * (-0.28 - earPerk));
    ctx.fillStyle = '#f3f4f6';
    ctx.beginPath();
    ctx.ellipse(side * unit * 0.24, 0, unit * 0.3, unit * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f9a8d4';
    ctx.beginPath();
    ctx.ellipse(side * unit * 0.24, 0, unit * 0.2, unit * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawEar(-1);
  drawEar(1);

  // Cream-white head
  ctx.save();
  ctx.scale(cheekScale, 1);
  const headGrad = ctx.createLinearGradient(0, -unit * 0.8, 0, unit * 0.82);
  headGrad.addColorStop(0, '#ffffff');
  headGrad.addColorStop(1, '#e5e7eb');
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.02, unit * 0.8, unit * 0.76, 0, 0, Math.PI * 2);
  ctx.fill();

  // Asymmetric dark-brown cow spots
  ctx.fillStyle = '#451a03';
  ctx.beginPath();
  ctx.ellipse(-unit * 0.38, -unit * 0.32, unit * 0.3, unit * 0.24, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(unit * 0.48, -unit * 0.18, unit * 0.22, unit * 0.28, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Blinking eyes
  drawCuteEye(ctx, px - unit * 0.3, py - unit * 0.08, unit * 0.125, expr.eyeBlinkLeft, '#1c1917');
  drawCuteEye(ctx, px + unit * 0.3, py - unit * 0.08, unit * 0.125, expr.eyeBlinkRight, '#1c1917');

  // Wide soft-pink oval muzzle
  ctx.fillStyle = '#fbcfe8';
  ctx.beginPath();
  ctx.ellipse(px, py + unit * 0.36, unit * 0.58, unit * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f472b6';
  ctx.lineWidth = Math.max(2, unit * 0.02);
  ctx.stroke();

  // Nostrils
  ctx.fillStyle = '#831843';
  ctx.beginPath();
  ctx.ellipse(px - unit * 0.22, py + unit * 0.26, unit * 0.065, unit * 0.09, -0.2, 0, Math.PI * 2);
  ctx.ellipse(px + unit * 0.22, py + unit * 0.26, unit * 0.065, unit * 0.09, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Expressive mouth on muzzle
  drawCuteMouth(ctx, px, py + unit * 0.47, unit, expr, '#831843', '#fb7185');
}

function drawCuteEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  blink: number,
  color: string,
): void {
  if (blink > 0.65) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(3, radius * 0.26);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - radius * 0.95, y);
    ctx.quadraticCurveTo(x, y + radius * 0.45, x + radius * 0.95, y);
    ctx.stroke();
    return;
  }

  const open = Math.max(0.2, 1 - blink * 0.85);
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, radius, radius * open, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sparkle highlight
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(
    x - radius * 0.32,
    y - radius * 0.32 * open,
    radius * 0.32 * Math.min(1, open + 0.1),
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.restore();
}

function drawCuteMouth(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  unit: number,
  expr: FaceExpression,
  strokeColor: string,
  tongueColor: string,
): void {
  const spread = unit * (0.14 + expr.mouthSmile * 0.08);
  const openH = expr.jawOpen * unit * 0.22;

  if (openH > unit * 0.04) {
    ctx.fillStyle = '#3b0764';
    ctx.beginPath();
    ctx.ellipse(x, y + openH * 0.3, spread * 0.72, openH * 0.65 + unit * 0.03, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = tongueColor;
    ctx.beginPath();
    ctx.ellipse(x, y + openH * 0.55, spread * 0.42, openH * 0.32 + unit * 0.015, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  const curve = unit * (0.06 + expr.mouthSmile * 0.09);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = Math.max(2.5, unit * 0.03);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - spread, y - expr.mouthSmile * unit * 0.03);
  ctx.quadraticCurveTo(x - spread * 0.45, y + curve, x, y - unit * 0.02);
  ctx.quadraticCurveTo(x + spread * 0.45, y + curve, x + spread, y - expr.mouthSmile * unit * 0.03);
  ctx.stroke();
}
