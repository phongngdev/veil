import 'package:flutter_test/flutter_test.dart';
import 'package:veil/widgets/face_avatar_view.dart';

void main() {
  group('FaceAvatarPreset', () {
    test(
      'round-trips wireName for all presets and defaults unknown to off',
      () {
        for (final preset in FaceAvatarPreset.values) {
          expect(FaceAvatarPreset.fromWire(preset.wireName), preset);
        }
        expect(FaceAvatarPreset.fromWire('unknown'), FaceAvatarPreset.off);
        expect(FaceAvatarPreset.fromWire(null), FaceAvatarPreset.off);
      },
    );
  });

  group('FaceExpression', () {
    test('maps ML Kit pose metrics with mirroring and clamping', () {
      final expr = FaceExpression.fromPoseMetrics(
        headEulerAngleY: 35,
        headEulerAngleX: -15,
        headEulerAngleZ: 90,
        leftEyeOpenProbability: 0.2,
        rightEyeOpenProbability: 1.0,
        smilingProbability: 0.75,
        jawOpen: 1.4,
      );

      expect(expr.detected, isTrue);
      expect(expr.yaw, closeTo(-1.0, 0.001));
      expect(expr.pitch, closeTo(0.5, 0.001));
      expect(expr.roll, closeTo(-0.55, 0.001));
      expect(expr.eyeBlinkLeft, closeTo(0.8, 0.001));
      expect(expr.eyeBlinkRight, closeTo(0.0, 0.001));
      expect(expr.mouthSmile, closeTo(0.75, 0.001));
      expect(expr.jawOpen, closeTo(1.0, 0.001));
    });

    test('round-trips compact packet serialization', () {
      const expr = FaceExpression(
        yaw: 0.3456,
        pitch: -0.2345,
        roll: 0.1234,
        eyeBlinkLeft: 0.8,
        eyeBlinkRight: 0.1,
        jawOpen: 0.4,
        mouthSmile: 0.65,
        browRaise: 0.3,
        cheekPuff: 0.15,
        detected: true,
      );

      final packet = expr.toPacket(FaceAvatarPreset.dog);
      final parsed = FaceExpression.fromPacket(packet);

      expect(parsed, isNotNull);
      expect(parsed!.preset, FaceAvatarPreset.dog);
      expect(parsed.expression.yaw, closeTo(0.346, 0.001));
      expect(parsed.expression.pitch, closeTo(-0.235, 0.001));
      expect(parsed.expression.eyeBlinkLeft, closeTo(0.8, 0.001));
      expect(parsed.expression.jawOpen, closeTo(0.4, 0.001));
      expect(parsed.expression.detected, isTrue);
    });

    test('smooth interpolates numeric values toward target', () {
      const prev = FaceExpression.neutral();
      const target = FaceExpression(yaw: 0.8, jawOpen: 1.0, detected: true);

      final next = prev.smooth(target, alpha: 0.5);
      expect(next.yaw, closeTo(0.4, 0.001));
      expect(next.jawOpen, closeTo(0.5, 0.001));
      expect(next.detected, isTrue);
    });
  });
}
