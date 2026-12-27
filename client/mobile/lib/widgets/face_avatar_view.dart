import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

enum FaceAvatarPreset {
  off('off'),
  veil('veil'),
  fox('fox'),
  cat('cat'),
  robot('robot'),
  dog('dog'),
  chicken('chicken'),
  cow('cow');

  const FaceAvatarPreset(this.wireName);

  final String wireName;

  static FaceAvatarPreset fromWire(String? raw) {
    if (raw == null) return FaceAvatarPreset.off;
    for (final preset in FaceAvatarPreset.values) {
      if (preset.wireName == raw) return preset;
    }
    return FaceAvatarPreset.off;
  }
}

class FaceExpression {
  const FaceExpression({
    this.yaw = 0,
    this.pitch = 0,
    this.roll = 0,
    this.eyeBlinkLeft = 0,
    this.eyeBlinkRight = 0,
    this.jawOpen = 0,
    this.mouthSmile = 0,
    this.browRaise = 0,
    this.cheekPuff = 0,
    this.detected = false,
  });

  const FaceExpression.neutral() : this();

  final double yaw;
  final double pitch;
  final double roll;
  final double eyeBlinkLeft;
  final double eyeBlinkRight;
  final double jawOpen;
  final double mouthSmile;
  final double browRaise;
  final double cheekPuff;
  final bool detected;

  static double _clamp(double value, double min, double max) {
    if (!value.isFinite) return min;
    return value.clamp(min, max).toDouble();
  }

  static double _lerp(double a, double b, double t) => a + (b - a) * t;

  static double _round3(double value) => (value * 1000).round() / 1000;

  static FaceExpression fromPoseMetrics({
    required double? headEulerAngleY,
    required double? headEulerAngleX,
    required double? headEulerAngleZ,
    required double? leftEyeOpenProbability,
    required double? rightEyeOpenProbability,
    required double? smilingProbability,
    double jawOpen = 0,
    double browRaise = 0,
    double cheekPuff = 0,
  }) {
    // ML Kit reports angles in degrees. Mirror yaw & roll so turning left/right
    // matches a natural selfie mirror view.
    final yaw = headEulerAngleY != null
        ? _clamp(-headEulerAngleY / 35.0, -1, 1)
        : 0.0;
    final pitch = headEulerAngleX != null
        ? _clamp(-headEulerAngleX / 30.0, -1, 1)
        : 0.0;
    final roll = headEulerAngleZ != null
        ? _clamp((-headEulerAngleZ * math.pi) / 180.0, -0.55, 0.55)
        : 0.0;

    final blinkL = leftEyeOpenProbability != null
        ? _clamp(1.0 - leftEyeOpenProbability, 0, 1)
        : 0.0;
    final blinkR = rightEyeOpenProbability != null
        ? _clamp(1.0 - rightEyeOpenProbability, 0, 1)
        : 0.0;
    final smile = smilingProbability != null
        ? _clamp(smilingProbability, 0, 1)
        : 0.0;

    return FaceExpression(
      yaw: yaw,
      pitch: pitch,
      roll: roll,
      eyeBlinkLeft: blinkL,
      eyeBlinkRight: blinkR,
      jawOpen: _clamp(jawOpen, 0, 1),
      mouthSmile: smile,
      browRaise: _clamp(browRaise, 0, 1),
      cheekPuff: _clamp(cheekPuff, 0, 1),
      detected: true,
    );
  }

  FaceExpression smooth(FaceExpression target, {double alpha = 0.4}) {
    final t = _clamp(alpha, 0, 1);
    return FaceExpression(
      yaw: _lerp(yaw, target.yaw, t),
      pitch: _lerp(pitch, target.pitch, t),
      roll: _lerp(roll, target.roll, t),
      eyeBlinkLeft: _lerp(eyeBlinkLeft, target.eyeBlinkLeft, t),
      eyeBlinkRight: _lerp(eyeBlinkRight, target.eyeBlinkRight, t),
      jawOpen: _lerp(jawOpen, target.jawOpen, t),
      mouthSmile: _lerp(mouthSmile, target.mouthSmile, t),
      browRaise: _lerp(browRaise, target.browRaise, t),
      cheekPuff: _lerp(cheekPuff, target.cheekPuff, t),
      detected: target.detected,
    );
  }

  Map<String, dynamic> toPacket(FaceAvatarPreset preset) {
    return <String, dynamic>{
      'p': preset.wireName,
      'y': _round3(yaw),
      'x': _round3(pitch),
      'r': _round3(roll),
      'bl': _round3(eyeBlinkLeft),
      'br': _round3(eyeBlinkRight),
      'j': _round3(jawOpen),
      's': _round3(mouthSmile),
      'b': _round3(browRaise),
      'c': _round3(cheekPuff),
      'd': detected ? 1 : 0,
    };
  }

  static ({FaceAvatarPreset preset, FaceExpression expression})? fromPacket(
    Map<String, dynamic> json,
  ) {
    final rawPreset = json['p'];
    if (rawPreset is! String) return null;
    final preset = FaceAvatarPreset.fromWire(rawPreset);
    if (preset == FaceAvatarPreset.off) {
      return (preset: preset, expression: const FaceExpression.neutral());
    }

    double numField(String key, double min, double max) {
      final raw = json[key];
      if (raw is! num) return 0;
      return _clamp(raw.toDouble(), min, max);
    }

    final dRaw = json['d'];
    final detected = dRaw is num ? dRaw != 0 : (dRaw is bool ? dRaw : true);

    return (
      preset: preset,
      expression: FaceExpression(
        yaw: numField('y', -1, 1),
        pitch: numField('x', -1, 1),
        roll: numField('r', -0.55, 0.55),
        eyeBlinkLeft: numField('bl', 0, 1),
        eyeBlinkRight: numField('br', 0, 1),
        jawOpen: numField('j', 0, 1),
        mouthSmile: numField('s', 0, 1),
        browRaise: numField('b', 0, 1),
        cheekPuff: numField('c', 0, 1),
        detected: detected,
      ),
    );
  }
}

class FaceAvatarView extends StatefulWidget {
  const FaceAvatarView({
    super.key,
    required this.preset,
    required this.expressionListenable,
    this.compact = false,
  });

  final FaceAvatarPreset preset;
  final ValueListenable<FaceExpression> expressionListenable;
  final bool compact;

  @override
  State<FaceAvatarView> createState() => _FaceAvatarViewState();
}

class _FaceAvatarViewState extends State<FaceAvatarView>
    with SingleTickerProviderStateMixin {
  late final AnimationController _clock;
  late FaceExpression _displayExpression;

  @override
  void initState() {
    super.initState();
    _displayExpression = widget.expressionListenable.value;
    _clock = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 12),
    )..repeat();
  }

  @override
  void dispose() {
    _clock.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.preset == FaceAvatarPreset.off) {
      return const SizedBox.shrink();
    }
    return AnimatedBuilder(
      animation: _clock,
      builder: (context, _) {
        final timeSec = _clock.value * 12.0;
        _displayExpression = _displayExpression.smooth(
          widget.expressionListenable.value,
          alpha: 0.28,
        );
        return CustomPaint(
          size: Size.infinite,
          painter: _FaceAvatarPainter(
            preset: widget.preset,
            expression: _displayExpression,
            timeSec: timeSec,
            compact: widget.compact,
          ),
        );
      },
    );
  }
}

class _FaceAvatarPainter extends CustomPainter {
  const _FaceAvatarPainter({
    required this.preset,
    required this.expression,
    required this.timeSec,
    required this.compact,
  });

  final FaceAvatarPreset preset;
  final FaceExpression expression;
  final double timeSec;
  final bool compact;

  static double _idleBlink(double timeSec) {
    final cycle = timeSec % 4.2;
    if (cycle < 3.92) return 0;
    final p = (cycle - 3.92) / 0.28;
    return math.sin(p * math.pi);
  }

  static (Color top, Color bottom, Color glow) _palette(
    FaceAvatarPreset preset,
  ) {
    return switch (preset) {
      FaceAvatarPreset.veil => (
        const Color(0xFF071316),
        const Color(0xFF0B1020),
        const Color(0x3D10B981),
      ),
      FaceAvatarPreset.fox => (
        const Color(0xFF24130B),
        const Color(0xFF140C10),
        const Color(0x3DF97316),
      ),
      FaceAvatarPreset.cat => (
        const Color(0xFF1B1629),
        const Color(0xFF0F111C),
        const Color(0x3DA78BFA),
      ),
      FaceAvatarPreset.robot => (
        const Color(0xFF0B1929),
        const Color(0xFF0A0F1A),
        const Color(0x4238BDF8),
      ),
      FaceAvatarPreset.dog => (
        const Color(0xFF241A10),
        const Color(0xFF14100B),
        const Color(0x42D99B52),
      ),
      FaceAvatarPreset.chicken => (
        const Color(0xFF241F12),
        const Color(0xFF14110C),
        const Color(0x3DFACC15),
      ),
      FaceAvatarPreset.cow => (
        const Color(0xFF162018),
        const Color(0xFF0D1310),
        const Color(0x38F472B6),
      ),
      FaceAvatarPreset.off => (
        const Color(0xFF0B0D12),
        const Color(0xFF0B0D12),
        const Color(0x00000000),
      ),
    };
  }

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final (bgTop, bgBottom, glow) = _palette(preset);

    canvas.drawRect(
      rect,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [bgTop, bgBottom],
        ).createShader(rect),
    );

    final cx = size.width / 2;
    final cy = size.height / 2 + size.height * (compact ? 0.04 : 0.02);
    final unit = math.min(size.width, size.height) * (compact ? 0.36 : 0.28);
    final pulse = 0.92 + math.sin(timeSec * 2.1) * 0.08;
    final glowRadius = unit * (expression.detected ? 1.85 : 1.7 * pulse);

    canvas.drawRect(
      rect,
      Paint()
        ..shader = RadialGradient(
          center: Alignment(0, compact ? 0.02 : -0.02),
          radius: glowRadius / math.max(1, math.min(size.width, size.height)),
          colors: [glow, glow.withValues(alpha: 0)],
        ).createShader(rect),
    );

    final bob = math.sin(timeSec * 2.2) * (unit * 0.035);
    final idleBlink = expression.detected ? 0.0 : _idleBlink(timeSec);
    final eff = FaceExpression(
      yaw: expression.yaw,
      pitch: expression.pitch,
      roll: expression.roll,
      eyeBlinkLeft: math.max(expression.eyeBlinkLeft, idleBlink).clamp(0, 1),
      eyeBlinkRight: math.max(expression.eyeBlinkRight, idleBlink).clamp(0, 1),
      jawOpen: expression.jawOpen,
      mouthSmile: expression.mouthSmile,
      browRaise: expression.browRaise,
      cheekPuff: expression.cheekPuff,
      detected: expression.detected,
    );

    canvas.save();
    canvas.translate(
      cx + eff.yaw * unit * 0.16,
      cy + bob + eff.pitch * unit * 0.12,
    );
    canvas.rotate(eff.roll);

    if (!eff.detected) {
      canvas.drawCircle(
        Offset.zero,
        unit * (1.26 + math.sin(timeSec * 2.5) * 0.04),
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = math.max(1.5, unit * 0.02)
          ..color = Colors.white.withValues(alpha: 0.14),
      );
    }

    switch (preset) {
      case FaceAvatarPreset.veil:
        _drawVeilMask(canvas, unit, eff, timeSec);
      case FaceAvatarPreset.fox:
        _drawFox(canvas, unit, eff);
      case FaceAvatarPreset.cat:
        _drawCat(canvas, unit, eff);
      case FaceAvatarPreset.robot:
        _drawRobot(canvas, unit, eff, timeSec);
      case FaceAvatarPreset.dog:
        _drawDog(canvas, unit, eff);
      case FaceAvatarPreset.chicken:
        _drawChicken(canvas, unit, eff);
      case FaceAvatarPreset.cow:
        _drawCow(canvas, unit, eff);
      case FaceAvatarPreset.off:
        break;
    }

    canvas.restore();
  }

  void _drawVeilMask(
    Canvas canvas,
    double unit,
    FaceExpression e,
    double timeSec,
  ) {
    final px = e.yaw * unit * 0.13;
    final py = e.pitch * unit * 0.09;
    final cheek = 1 + e.cheekPuff * 0.08;

    // Shoulders
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(0, unit * 1.12),
        width: unit * 1.84,
        height: unit * 0.85,
      ),
      Paint()..color = const Color(0xFF0F172A),
    );

    canvas.save();
    canvas.scale(cheek, 1);
    final maskPath = Path()
      ..moveTo(0, -unit * 0.96)
      ..cubicTo(
        unit * 0.85,
        -unit * 0.94,
        unit * 0.88,
        -unit * 0.08,
        unit * 0.62,
        unit * 0.46,
      )
      ..quadraticBezierTo(unit * 0.34, unit * 0.88, 0, unit * 0.95)
      ..quadraticBezierTo(-unit * 0.34, unit * 0.88, -unit * 0.62, unit * 0.46)
      ..cubicTo(
        -unit * 0.88,
        -unit * 0.08,
        -unit * 0.85,
        -unit * 0.94,
        0,
        -unit * 0.96,
      )
      ..close();

    canvas.drawPath(
      maskPath,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFF1F2937), Color(0xFF111827), Color(0xFF090D16)],
        ).createShader(Rect.fromLTRB(-unit, -unit, unit, unit)),
    );
    canvas.drawPath(
      maskPath,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = math.max(2, unit * 0.024)
        ..color = const Color(0x8534D399),
    );
    canvas.restore();

    // Brow plates
    final browLift = e.browRaise * unit * 0.14;
    final browPaint = Paint()
      ..color = const Color(0xFF6EE7B7)
      ..style = PaintingStyle.stroke
      ..strokeWidth = math.max(2.5, unit * 0.036)
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(
      Offset(px - unit * 0.46, py - unit * 0.24 - browLift * 0.6),
      Offset(px - unit * 0.14, py - unit * 0.18 - browLift),
      browPaint,
    );
    canvas.drawLine(
      Offset(px + unit * 0.46, py - unit * 0.24 - browLift * 0.6),
      Offset(px + unit * 0.14, py - unit * 0.18 - browLift),
      browPaint,
    );

    // Glowing eyes
    void drawEye(double side, double blink) {
      final ex = px + side * unit * 0.3;
      final ey = py - unit * 0.02;
      final open = math.max(0.08, 1 - blink);
      canvas.save();
      canvas.translate(ex, ey);
      canvas.rotate(side * 0.12);
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset.zero,
          width: unit * 0.28,
          height: unit * 0.25 * open,
        ),
        Paint()..color = const Color(0x4434D399),
      );
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset.zero,
          width: unit * 0.24,
          height: unit * 0.2 * open,
        ),
        Paint()..color = const Color(0xFF5EEAD4),
      );
      canvas.restore();
    }

    drawEye(-1, e.eyeBlinkLeft);
    drawEye(1, e.eyeBlinkRight);

    // Voice-reactive bars
    final my = py + unit * 0.44;
    final barPaint = Paint()..color = const Color(0xFF34D399);
    for (var i = 0; i < 5; i++) {
      final offset = i - 2;
      final weight = 1 - offset.abs() * 0.24;
      final pulse = 0.02 * math.sin(timeSec * 8 + i * 1.1);
      final barH =
          unit * (0.045 + math.max(0, e.jawOpen * 0.26 + pulse) * weight);
      final barW = unit * 0.052;
      final bx = px + offset * unit * 0.09 - barW / 2;
      final by = my - barH / 2 - offset.abs() * e.mouthSmile * unit * 0.035;
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromLTWH(bx, by, barW, barH),
          Radius.circular(barW / 2),
        ),
        barPaint,
      );
    }
  }

  void _drawFox(Canvas canvas, double unit, FaceExpression e) {
    final px = e.yaw * unit * 0.14;
    final py = e.pitch * unit * 0.09;
    final earTwitch = e.browRaise * 0.12;
    final cheek = 1 + e.cheekPuff * 0.1;

    void drawEar(double side) {
      canvas.save();
      canvas.rotate(side * earTwitch);
      final outer = Path()
        ..moveTo(side * unit * 0.24, -unit * 0.46)
        ..lineTo(side * unit * 0.72, -unit * 1.05)
        ..lineTo(side * unit * 0.76, -unit * 0.2)
        ..close();
      canvas.drawPath(outer, Paint()..color = const Color(0xFFEA580C));
      final inner = Path()
        ..moveTo(side * unit * 0.34, -unit * 0.48)
        ..lineTo(side * unit * 0.66, -unit * 0.9)
        ..lineTo(side * unit * 0.66, -unit * 0.32)
        ..close();
      canvas.drawPath(inner, Paint()..color = const Color(0xFFFEF3C7));
      canvas.restore();
    }

    drawEar(-1);
    drawEar(1);

    canvas.save();
    canvas.scale(cheek, 1);
    final head = Path()
      ..moveTo(0, -unit * 0.72)
      ..cubicTo(
        unit * 0.68,
        -unit * 0.72,
        unit * 0.98,
        -unit * 0.1,
        unit * 0.88,
        unit * 0.26,
      )
      ..quadraticBezierTo(unit * 0.6, unit * 0.74, 0, unit * 0.82)
      ..quadraticBezierTo(-unit * 0.6, unit * 0.74, -unit * 0.88, unit * 0.26)
      ..cubicTo(
        -unit * 0.98,
        -unit * 0.1,
        -unit * 0.68,
        -unit * 0.72,
        0,
        -unit * 0.72,
      )
      ..close();
    canvas.drawPath(head, Paint()..color = const Color(0xFFF97316));

    final muzzle = Path()
      ..moveTo(-unit * 0.84, unit * 0.2)
      ..quadraticBezierTo(-unit * 0.42, unit * 0.06, 0, unit * 0.24)
      ..quadraticBezierTo(unit * 0.42, unit * 0.06, unit * 0.84, unit * 0.2)
      ..quadraticBezierTo(unit * 0.54, unit * 0.72, 0, unit * 0.8)
      ..quadraticBezierTo(-unit * 0.54, unit * 0.72, -unit * 0.84, unit * 0.2)
      ..close();
    canvas.drawPath(muzzle, Paint()..color = const Color(0xFFFFF7ED));
    canvas.restore();

    _drawCuteEye(
      canvas,
      Offset(px - unit * 0.3, py - unit * 0.02),
      unit * 0.13,
      e.eyeBlinkLeft,
      const Color(0xFF1C1917),
    );
    _drawCuteEye(
      canvas,
      Offset(px + unit * 0.3, py - unit * 0.02),
      unit * 0.13,
      e.eyeBlinkRight,
      const Color(0xFF1C1917),
    );

    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px, py + unit * 0.28),
        width: unit * 0.22,
        height: unit * 0.15,
      ),
      Paint()..color = const Color(0xFF1C1917),
    );
    _drawCuteMouth(
      canvas,
      Offset(px, py + unit * 0.43),
      unit,
      e,
      const Color(0xFF7C2D12),
      const Color(0xFFFB7185),
    );
  }

  void _drawCat(Canvas canvas, double unit, FaceExpression e) {
    final px = e.yaw * unit * 0.14;
    final py = e.pitch * unit * 0.09;
    final earLift = e.browRaise * 0.09;
    final cheek = 1 + e.cheekPuff * 0.1;

    void drawEar(double side) {
      canvas.save();
      canvas.rotate(side * earLift);
      final outer = Path()
        ..moveTo(side * unit * 0.2, -unit * 0.56)
        ..lineTo(side * unit * 0.64, -unit * 1.02)
        ..lineTo(side * unit * 0.72, -unit * 0.26)
        ..close();
      canvas.drawPath(outer, Paint()..color = const Color(0xFFA78BFA));
      final inner = Path()
        ..moveTo(side * unit * 0.3, -unit * 0.56)
        ..lineTo(side * unit * 0.58, -unit * 0.88)
        ..lineTo(side * unit * 0.62, -unit * 0.36)
        ..close();
      canvas.drawPath(inner, Paint()..color = const Color(0xFFF9A8D4));
      canvas.restore();
    }

    drawEar(-1);
    drawEar(1);

    canvas.save();
    canvas.scale(cheek, 1);
    final headRect = Rect.fromCenter(
      center: Offset(0, unit * 0.04),
      width: unit * 1.64,
      height: unit * 1.48,
    );
    canvas.drawOval(
      headRect,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFFC4B5FD), Color(0xFF7C3AED)],
        ).createShader(headRect),
    );
    canvas.restore();

    final whiskerPaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.55)
      ..strokeWidth = math.max(1.5, unit * 0.02)
      ..strokeCap = StrokeCap.round;
    for (final side in const [-1.0, 1.0]) {
      for (final dy in const [-0.04, 0.08, 0.2]) {
        canvas.drawLine(
          Offset(px + side * unit * 0.44, py + unit * (0.26 + dy * 0.6)),
          Offset(px + side * unit * 0.86, py + unit * (0.22 + dy * 1.1)),
          whiskerPaint,
        );
      }
    }

    if (e.mouthSmile > 0.1) {
      final blush = Paint()
        ..color = Color.fromRGBO(244, 114, 182, 0.15 + e.mouthSmile * 0.35);
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(px - unit * 0.44, py + unit * 0.22),
          width: unit * 0.26,
          height: unit * 0.15,
        ),
        blush,
      );
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(px + unit * 0.44, py + unit * 0.22),
          width: unit * 0.26,
          height: unit * 0.15,
        ),
        blush,
      );
    }

    _drawCuteEye(
      canvas,
      Offset(px - unit * 0.3, py - unit * 0.02),
      unit * 0.145,
      e.eyeBlinkLeft,
      const Color(0xFF1E1B4B),
    );
    _drawCuteEye(
      canvas,
      Offset(px + unit * 0.3, py - unit * 0.02),
      unit * 0.145,
      e.eyeBlinkRight,
      const Color(0xFF1E1B4B),
    );

    final nose = Path()
      ..moveTo(px, py + unit * 0.28)
      ..lineTo(px - unit * 0.08, py + unit * 0.19)
      ..lineTo(px + unit * 0.08, py + unit * 0.19)
      ..close();
    canvas.drawPath(nose, Paint()..color = const Color(0xFFF472B6));

    _drawCuteMouth(
      canvas,
      Offset(px, py + unit * 0.39),
      unit,
      e,
      const Color(0xFF2E1065),
      const Color(0xFFFB7185),
    );
  }

  void _drawRobot(
    Canvas canvas,
    double unit,
    FaceExpression e,
    double timeSec,
  ) {
    final px = e.yaw * unit * 0.13;
    final py = e.pitch * unit * 0.09;
    final antSway = math.sin(timeSec * 3.2) * unit * 0.05;

    canvas.drawLine(
      Offset(0, -unit * 0.72),
      Offset(antSway, -unit * 1.04),
      Paint()
        ..color = const Color(0xFF94A3B8)
        ..strokeWidth = math.max(2.5, unit * 0.04)
        ..strokeCap = StrokeCap.round,
    );
    canvas.drawCircle(
      Offset(antSway, -unit * 1.06),
      unit * 0.1,
      Paint()..color = const Color(0xFF38BDF8),
    );

    final podPaint = Paint()..color = const Color(0xFF475569);
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(-unit * 0.96, -unit * 0.18, unit * 0.18, unit * 0.42),
        Radius.circular(unit * 0.08),
      ),
      podPaint,
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(unit * 0.78, -unit * 0.18, unit * 0.18, unit * 0.42),
        Radius.circular(unit * 0.08),
      ),
      podPaint,
    );

    final shellRect = Rect.fromLTWH(
      -unit * 0.82,
      -unit * 0.72,
      unit * 1.64,
      unit * 1.44,
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(shellRect, Radius.circular(unit * 0.42)),
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFFCBD5E1), Color(0xFF64748B)],
        ).createShader(shellRect),
    );

    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(-unit * 0.68, -unit * 0.48, unit * 1.36, unit * 1.0),
        Radius.circular(unit * 0.28),
      ),
      Paint()..color = const Color(0xFF0F172A),
    );

    final happy =
        e.mouthSmile > 0.45 && e.eyeBlinkLeft < 0.5 && e.eyeBlinkRight < 0.5;
    void drawLedEye(double side, double blink) {
      final ex = px + side * unit * 0.29;
      final ey = py - unit * 0.08 - e.browRaise * unit * 0.08;
      if (happy) {
        canvas.drawArc(
          Rect.fromCircle(
            center: Offset(ex, ey + unit * 0.05),
            radius: unit * 0.13,
          ),
          math.pi * 1.15,
          math.pi * 0.7,
          false,
          Paint()
            ..color = const Color(0xFF7DD3FC)
            ..style = PaintingStyle.stroke
            ..strokeWidth = math.max(3, unit * 0.048)
            ..strokeCap = StrokeCap.round,
        );
      } else {
        final open = math.max(0.12, 1 - blink);
        final ew = unit * 0.22;
        final eh = unit * 0.2 * open;
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromCenter(center: Offset(ex, ey), width: ew, height: eh),
            Radius.circular(ew * 0.35),
          ),
          Paint()..color = const Color(0xFF7DD3FC),
        );
      }
    }

    drawLedEye(-1, e.eyeBlinkLeft);
    drawLedEye(1, e.eyeBlinkRight);

    final mouthPaint = Paint()..color = const Color(0xFF38BDF8);
    for (var i = 0; i < 5; i++) {
      final offset = i - 2;
      final weight = 1 - offset.abs() * 0.22;
      final barW = unit * 0.062;
      final barH = unit * (0.045 + e.jawOpen * 0.22 * weight);
      final bx = px + offset * unit * 0.1 - barW / 2;
      final by =
          py +
          unit * 0.3 -
          barH / 2 -
          offset.abs() * e.mouthSmile * unit * 0.035;
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromLTWH(bx, by, barW, barH),
          Radius.circular(barW / 2),
        ),
        mouthPaint,
      );
    }
  }

  void _drawDog(Canvas canvas, double unit, FaceExpression e) {
    final px = e.yaw * unit * 0.14;
    final py = e.pitch * unit * 0.09;
    final cheek = 1 + e.cheekPuff * 0.09;
    final earLift = e.browRaise * unit * 0.06;

    void drawEar(double side) {
      canvas.save();
      canvas.translate(side * unit * 0.68, -unit * 0.34 - earLift);
      canvas.rotate(side * 0.26 + e.roll * 0.45);
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(side * unit * 0.12, unit * 0.38),
          width: unit * 0.56,
          height: unit * 1.12,
        ),
        Paint()..color = const Color(0xFF92400E),
      );
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(side * unit * 0.1, unit * 0.42),
          width: unit * 0.36,
          height: unit * 0.76,
        ),
        Paint()..color = const Color(0xFF78350F),
      );
      canvas.restore();
    }

    drawEar(-1);
    drawEar(1);

    canvas.save();
    canvas.scale(cheek, 1);
    final headRect = Rect.fromCenter(
      center: Offset.zero,
      width: unit * 1.64,
      height: unit * 1.56,
    );
    canvas.drawOval(
      headRect,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFFF59E0B), Color(0xFFB45309)],
        ).createShader(headRect),
    );
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px * 0.25, -unit * 0.28),
        width: unit * 0.36,
        height: unit * 0.68,
      ),
      Paint()..color = const Color(0xFFFEF3C7),
    );
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px * 0.5, unit * 0.36),
        width: unit * 1.0,
        height: unit * 0.68,
      ),
      Paint()..color = const Color(0xFFFFFBEB),
    );
    canvas.restore();

    _drawCuteEye(
      canvas,
      Offset(px - unit * 0.3, py - unit * 0.04),
      unit * 0.135,
      e.eyeBlinkLeft,
      const Color(0xFF1C1917),
    );
    _drawCuteEye(
      canvas,
      Offset(px + unit * 0.3, py - unit * 0.04),
      unit * 0.135,
      e.eyeBlinkRight,
      const Color(0xFF1C1917),
    );

    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px, py + unit * 0.24),
        width: unit * 0.29,
        height: unit * 0.2,
      ),
      Paint()..color = const Color(0xFF1C1917),
    );
    canvas.drawLine(
      Offset(px, py + unit * 0.33),
      Offset(px, py + unit * 0.43),
      Paint()
        ..color = const Color(0xFF78350F)
        ..strokeWidth = math.max(1.8, unit * 0.024),
    );
    _drawCuteMouth(
      canvas,
      Offset(px, py + unit * 0.46),
      unit,
      e,
      const Color(0xFF78350F),
      const Color(0xFFFB7185),
    );
  }

  void _drawChicken(Canvas canvas, double unit, FaceExpression e) {
    final px = e.yaw * unit * 0.14;
    final py = e.pitch * unit * 0.09;
    final cheek = 1 + e.cheekPuff * 0.1;
    final combBob = e.browRaise * unit * 0.08;

    // Red comb
    canvas.save();
    canvas.translate(px * 0.3, -combBob);
    final combPaint = Paint()..color = const Color(0xFFEF4444);
    canvas.drawCircle(
      Offset(-unit * 0.2, -unit * 0.72),
      unit * 0.18,
      combPaint,
    );
    canvas.drawCircle(Offset(0, -unit * 0.86), unit * 0.22, combPaint);
    canvas.drawCircle(Offset(unit * 0.22, -unit * 0.7), unit * 0.17, combPaint);
    canvas.restore();

    // Side feather tufts
    final featherPaint = Paint()..color = const Color(0xFFE5E7EB);
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(-unit * 0.76, unit * 0.22),
        width: unit * 0.36,
        height: unit * 0.52,
      ),
      featherPaint,
    );
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(unit * 0.76, unit * 0.22),
        width: unit * 0.36,
        height: unit * 0.52,
      ),
      featherPaint,
    );

    canvas.save();
    canvas.scale(cheek, 1);
    final headRect = Rect.fromCenter(
      center: Offset(0, unit * 0.04),
      width: unit * 1.56,
      height: unit * 1.52,
    );
    canvas.drawOval(
      headRect,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFFFFFDF7), Color(0xFFF3F4F6)],
        ).createShader(headRect),
    );
    canvas.restore();

    final blush = Paint()
      ..color = Color.fromRGBO(251, 113, 133, 0.22 + e.mouthSmile * 0.28);
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px - unit * 0.44, py + unit * 0.14),
        width: unit * 0.24,
        height: unit * 0.14,
      ),
      blush,
    );
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px + unit * 0.44, py + unit * 0.14),
        width: unit * 0.24,
        height: unit * 0.14,
      ),
      blush,
    );

    _drawCuteEye(
      canvas,
      Offset(px - unit * 0.3, py - unit * 0.08),
      unit * 0.12,
      e.eyeBlinkLeft,
      const Color(0xFF1C1917),
    );
    _drawCuteEye(
      canvas,
      Offset(px + unit * 0.3, py - unit * 0.08),
      unit * 0.12,
      e.eyeBlinkRight,
      const Color(0xFF1C1917),
    );

    final beakOpen = e.jawOpen * unit * 0.2;
    final wattlePaint = Paint()..color = const Color(0xFFDC2626);
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px - unit * 0.06, py + unit * 0.36 + beakOpen * 0.55),
        width: unit * 0.16,
        height: unit * 0.26,
      ),
      wattlePaint,
    );
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px + unit * 0.06, py + unit * 0.36 + beakOpen * 0.55),
        width: unit * 0.16,
        height: unit * 0.26,
      ),
      wattlePaint,
    );

    final beakHalfW = unit * (0.2 + e.mouthSmile * 0.05);
    final beakMidY = py + unit * 0.19;
    if (beakOpen > unit * 0.025) {
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(px, beakMidY + beakOpen * 0.15),
          width: beakHalfW * 1.44,
          height: beakOpen * 1.3,
        ),
        Paint()..color = const Color(0xFF7C2D12),
      );
    }

    final upperBeak = Path()
      ..moveTo(px - beakHalfW, beakMidY - beakOpen * 0.15)
      ..lineTo(px, beakMidY - unit * 0.17 - beakOpen * 0.2)
      ..lineTo(px + beakHalfW, beakMidY - beakOpen * 0.15)
      ..close();
    canvas.drawPath(upperBeak, Paint()..color = const Color(0xFFF59E0B));

    final lowerBeak = Path()
      ..moveTo(px - beakHalfW * 0.88, beakMidY + beakOpen * 0.18)
      ..lineTo(px, beakMidY + unit * 0.13 + beakOpen * 0.75)
      ..lineTo(px + beakHalfW * 0.88, beakMidY + beakOpen * 0.18)
      ..close();
    canvas.drawPath(lowerBeak, Paint()..color = const Color(0xFFD97706));
  }

  void _drawCow(Canvas canvas, double unit, FaceExpression e) {
    final px = e.yaw * unit * 0.14;
    final py = e.pitch * unit * 0.09;
    final cheek = 1 + e.cheekPuff * 0.09;
    final earPerk = e.browRaise * 0.14;

    void drawHorn(double side) {
      final path = Path()
        ..moveTo(side * unit * 0.34, -unit * 0.66)
        ..quadraticBezierTo(
          side * unit * 0.52,
          -unit * 1.02,
          side * unit * 0.34,
          -unit * 1.08,
        )
        ..quadraticBezierTo(
          side * unit * 0.26,
          -unit * 0.92,
          side * unit * 0.18,
          -unit * 0.7,
        )
        ..close();
      canvas.drawPath(path, Paint()..color = const Color(0xFFFDE68A));
      canvas.drawPath(
        path,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = math.max(1.5, unit * 0.016)
          ..color = const Color(0xFFD97706),
      );
    }

    drawHorn(-1);
    drawHorn(1);

    void drawEar(double side) {
      canvas.save();
      canvas.translate(side * unit * 0.72, -unit * 0.24);
      canvas.rotate(side * (-0.28 - earPerk));
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(side * unit * 0.24, 0),
          width: unit * 0.6,
          height: unit * 0.3,
        ),
        Paint()..color = const Color(0xFFF3F4F6),
      );
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(side * unit * 0.24, 0),
          width: unit * 0.4,
          height: unit * 0.18,
        ),
        Paint()..color = const Color(0xFFF9A8D4),
      );
      canvas.restore();
    }

    drawEar(-1);
    drawEar(1);

    canvas.save();
    canvas.scale(cheek, 1);
    final headRect = Rect.fromCenter(
      center: Offset(0, unit * 0.02),
      width: unit * 1.6,
      height: unit * 1.52,
    );
    canvas.drawOval(
      headRect,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Colors.white, Color(0xFFE5E7EB)],
        ).createShader(headRect),
    );
    final spotPaint = Paint()..color = const Color(0xFF451A03);
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(-unit * 0.38, -unit * 0.32),
        width: unit * 0.6,
        height: unit * 0.48,
      ),
      spotPaint,
    );
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(unit * 0.48, -unit * 0.18),
        width: unit * 0.44,
        height: unit * 0.56,
      ),
      spotPaint,
    );
    canvas.restore();

    _drawCuteEye(
      canvas,
      Offset(px - unit * 0.3, py - unit * 0.08),
      unit * 0.125,
      e.eyeBlinkLeft,
      const Color(0xFF1C1917),
    );
    _drawCuteEye(
      canvas,
      Offset(px + unit * 0.3, py - unit * 0.08),
      unit * 0.125,
      e.eyeBlinkRight,
      const Color(0xFF1C1917),
    );

    final muzzleRect = Rect.fromCenter(
      center: Offset(px, py + unit * 0.36),
      width: unit * 1.16,
      height: unit * 0.7,
    );
    canvas.drawOval(muzzleRect, Paint()..color = const Color(0xFFFBCFE8));
    canvas.drawOval(
      muzzleRect,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = math.max(1.8, unit * 0.02)
        ..color = const Color(0xFFF472B6),
    );

    final nostrilPaint = Paint()..color = const Color(0xFF831843);
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px - unit * 0.22, py + unit * 0.26),
        width: unit * 0.13,
        height: unit * 0.18,
      ),
      nostrilPaint,
    );
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(px + unit * 0.22, py + unit * 0.26),
        width: unit * 0.13,
        height: unit * 0.18,
      ),
      nostrilPaint,
    );

    _drawCuteMouth(
      canvas,
      Offset(px, py + unit * 0.47),
      unit,
      e,
      const Color(0xFF831843),
      const Color(0xFFFB7185),
    );
  }

  void _drawCuteEye(
    Canvas canvas,
    Offset center,
    double radius,
    double blink,
    Color color,
  ) {
    if (blink > 0.65) {
      final path = Path()
        ..moveTo(center.dx - radius * 0.95, center.dy)
        ..quadraticBezierTo(
          center.dx,
          center.dy + radius * 0.45,
          center.dx + radius * 0.95,
          center.dy,
        );
      canvas.drawPath(
        path,
        Paint()
          ..color = color
          ..style = PaintingStyle.stroke
          ..strokeWidth = math.max(2.5, radius * 0.26)
          ..strokeCap = StrokeCap.round,
      );
      return;
    }

    final open = math.max(0.2, 1 - blink * 0.85);
    canvas.drawOval(
      Rect.fromCenter(
        center: center,
        width: radius * 2,
        height: radius * 2 * open,
      ),
      Paint()..color = color,
    );
    canvas.drawCircle(
      Offset(center.dx - radius * 0.32, center.dy - radius * 0.32 * open),
      radius * 0.32 * math.min(1, open + 0.1),
      Paint()..color = Colors.white,
    );
  }

  void _drawCuteMouth(
    Canvas canvas,
    Offset center,
    double unit,
    FaceExpression e,
    Color strokeColor,
    Color tongueColor,
  ) {
    final spread = unit * (0.14 + e.mouthSmile * 0.08);
    final openH = e.jawOpen * unit * 0.22;

    if (openH > unit * 0.04) {
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(center.dx, center.dy + openH * 0.3),
          width: spread * 1.44,
          height: openH * 1.3 + unit * 0.06,
        ),
        Paint()..color = const Color(0xFF3B0764),
      );
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(center.dx, center.dy + openH * 0.55),
          width: spread * 0.84,
          height: openH * 0.64 + unit * 0.03,
        ),
        Paint()..color = tongueColor,
      );
      return;
    }

    final curve = unit * (0.06 + e.mouthSmile * 0.09);
    final path = Path()
      ..moveTo(center.dx - spread, center.dy - e.mouthSmile * unit * 0.03)
      ..quadraticBezierTo(
        center.dx - spread * 0.45,
        center.dy + curve,
        center.dx,
        center.dy - unit * 0.02,
      )
      ..quadraticBezierTo(
        center.dx + spread * 0.45,
        center.dy + curve,
        center.dx + spread,
        center.dy - e.mouthSmile * unit * 0.03,
      );
    canvas.drawPath(
      path,
      Paint()
        ..color = strokeColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = math.max(2.2, unit * 0.03)
        ..strokeCap = StrokeCap.round,
    );
  }

  @override
  bool shouldRepaint(covariant _FaceAvatarPainter oldDelegate) {
    return true;
  }
}
