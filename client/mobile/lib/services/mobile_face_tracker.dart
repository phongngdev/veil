import 'dart:io';

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';

import '../widgets/face_avatar_view.dart';

class MobileFaceTracker {
  CameraController? _cameraController;
  FaceDetector? _faceDetector;
  bool _processing = false;
  bool _running = false;
  FaceExpression _lastExpression = const FaceExpression.neutral();

  Future<void> start(
    void Function(FaceExpression expression) onExpression,
  ) async {
    if (kIsWeb || (!Platform.isAndroid && !Platform.isIOS)) {
      throw UnsupportedError('Face tracking is supported on Android and iOS.');
    }

    await stop();

    final cameras = await availableCameras();
    if (cameras.isEmpty) {
      throw StateError('No camera available on this device.');
    }

    final camera = cameras.firstWhere(
      (c) => c.lensDirection == CameraLensDirection.front,
      orElse: () => cameras.first,
    );

    final controller = CameraController(
      camera,
      ResolutionPreset.low,
      enableAudio: false,
      imageFormatGroup: Platform.isAndroid
          ? ImageFormatGroup.nv21
          : ImageFormatGroup.bgra8888,
    );
    await controller.initialize();

    final detector = FaceDetector(
      options: FaceDetectorOptions(
        enableClassification: true,
        enableContours: false,
        performanceMode: FaceDetectorMode.fast,
      ),
    );

    _cameraController = controller;
    _faceDetector = detector;
    _lastExpression = const FaceExpression.neutral();
    _running = true;

    await controller.startImageStream((CameraImage image) async {
      if (!_running || _processing) return;
      _processing = true;
      try {
        final inputImage = _toInputImage(image, camera);
        if (inputImage == null) return;
        final faces = await detector.processImage(inputImage);
        if (!_running) return;
        if (faces.isEmpty) {
          _lastExpression = _lastExpression.smooth(
            const FaceExpression.neutral(),
            alpha: 0.14,
          );
          onExpression(_lastExpression);
          return;
        }

        final face = faces.first;
        final smile = face.smilingProbability ?? 0.0;
        final jawOpen = smile > 0.55 ? (smile - 0.55) * 0.6 : 0.0;
        final raw = FaceExpression.fromPoseMetrics(
          headEulerAngleY: face.headEulerAngleY,
          headEulerAngleX: face.headEulerAngleX,
          headEulerAngleZ: face.headEulerAngleZ,
          leftEyeOpenProbability: face.leftEyeOpenProbability,
          rightEyeOpenProbability: face.rightEyeOpenProbability,
          smilingProbability: face.smilingProbability,
          jawOpen: jawOpen,
        );
        _lastExpression = _lastExpression.smooth(raw, alpha: 0.42);
        onExpression(_lastExpression);
      } catch (_) {
        // Ignore single-frame detection failures
      } finally {
        _processing = false;
      }
    });
  }

  InputImage? _toInputImage(CameraImage image, CameraDescription camera) {
    final rotation = InputImageRotationValue.fromRawValue(
      camera.sensorOrientation,
    );
    if (rotation == null) return null;

    final format = InputImageFormatValue.fromRawValue(image.format.raw);
    if (format == null) return null;

    final plane = image.planes.first;
    final Uint8List bytes;
    if (image.planes.length == 1) {
      bytes = plane.bytes;
    } else {
      final buffer = WriteBuffer();
      for (final p in image.planes) {
        buffer.putUint8List(p.bytes);
      }
      bytes = buffer.done().buffer.asUint8List();
    }

    return InputImage.fromBytes(
      bytes: bytes,
      metadata: InputImageMetadata(
        size: Size(image.width.toDouble(), image.height.toDouble()),
        rotation: rotation,
        format: format,
        bytesPerRow: plane.bytesPerRow,
      ),
    );
  }

  Future<void> stop() async {
    _running = false;
    final controller = _cameraController;
    _cameraController = null;
    if (controller != null) {
      try {
        if (controller.value.isStreamingImages) {
          await controller.stopImageStream();
        }
      } catch (_) {}
      try {
        await controller.dispose();
      } catch (_) {}
    }

    final detector = _faceDetector;
    _faceDetector = null;
    if (detector != null) {
      try {
        await detector.close();
      } catch (_) {}
    }
    _processing = false;
    _lastExpression = const FaceExpression.neutral();
  }

  Future<void> dispose() => stop();
}
