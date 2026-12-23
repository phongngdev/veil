import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';

import '../core/ws_client.dart';
import '../models/veil_models.dart';

enum CallPhase {
  idle,
  outgoing,
  incoming,
  connecting,
  active,
  reconnecting,
  ended,
}

class ActiveCallInfo {
  const ActiveCallInfo({
    required this.callId,
    required this.conversationId,
    required this.peer,
    required this.mediaType,
    required this.direction,
    this.startedAt,
    this.endReason,
  });

  final String callId;
  final String conversationId;
  final UserSummary peer;
  final String mediaType;
  final String direction;
  final DateTime? startedAt;
  final String? endReason;

  ActiveCallInfo copyWith({
    String? callId,
    DateTime? startedAt,
    String? endReason,
  }) => ActiveCallInfo(
    callId: callId ?? this.callId,
    conversationId: conversationId,
    peer: peer,
    mediaType: mediaType,
    direction: direction,
    startedAt: startedAt ?? this.startedAt,
    endReason: endReason ?? this.endReason,
  );
}

class CallController extends ChangeNotifier {
  CallController({
    required this.fetchIceServers,
    required this.sendWs,
  });

  final Future<List<IceServerEntry>> Function() fetchIceServers;
  final bool Function(String type, Map<String, dynamic> payload) sendWs;

  CallPhase phase = CallPhase.idle;
  ActiveCallInfo? activeCall;
  bool audioMuted = false;
  bool videoEnabled = false;
  bool speakerOn = false;
  bool peerAudioMuted = false;
  bool peerVideoEnabled = false;
  bool peerScreenSharing = false;
  bool minimized = false;
  int elapsedSeconds = 0;
  String? errorMessage;
  bool renderersReady = false;
  bool hasRemoteVideo = false;

  RTCVideoRenderer? localRenderer;
  RTCVideoRenderer? remoteRenderer;

  RTCPeerConnection? _pc;
  MediaStream? _localStream;
  MediaStream? _remoteStream;
  Future<List<IceServerEntry>>? _iceServersFuture;
  Future<void>? _peerInitFuture;
  final List<RTCIceCandidate> _pendingIce = [];
  bool _remoteDescSet = false;
  bool _iceRestartAttempted = false;
  bool _cancelledBeforeRinging = false;
  Timer? _durationTimer;
  Timer? _endedTimer;

  bool get inCall => phase != CallPhase.idle && phase != CallPhase.ended;

  Future<void> _ensureRenderers() async {
    if (renderersReady) return;
    localRenderer ??= RTCVideoRenderer();
    remoteRenderer ??= RTCVideoRenderer();
    await localRenderer!.initialize();
    await remoteRenderer!.initialize();
    renderersReady = true;
  }

  Future<MediaStream> _acquireLocalMedia({required bool video}) async {
    return navigator.mediaDevices.getUserMedia({
      'audio': true,
      'video': video
          ? {
              'facingMode': 'user',
              'width': {'ideal': 640},
              'height': {'ideal': 480},
            }
          : false,
    });
  }

  Future<void> startCall(ConversationView conv, String mediaType) async {
    final peer = conv.peer;
    if (inCall || conv.kind != 'direct' || peer == null || !conv.canSend) {
      return;
    }

    _clearEndedTimer();
    final wantVideo = mediaType == 'video';
    errorMessage = null;
    _cancelledBeforeRinging = false;
    _iceRestartAttempted = false;
    _remoteDescSet = false;
    _pendingIce.clear();
    minimized = false;
    audioMuted = false;
    videoEnabled = wantVideo;
    speakerOn = wantVideo;
    hasRemoteVideo = false;
    peerAudioMuted = false;
    peerVideoEnabled = wantVideo;
    peerScreenSharing = false;
    elapsedSeconds = 0;

    activeCall = ActiveCallInfo(
      callId: '',
      conversationId: conv.id,
      peer: UserSummary(
        id: peer.id,
        username: peer.username,
        displayName: peer.displayName,
        hasAvatar: peer.hasAvatar,
      ),
      mediaType: wantVideo ? 'video' : 'audio',
      direction: 'outgoing',
    );
    phase = CallPhase.outgoing;
    notifyListeners();

    _iceServersFuture = _safeFetchIceServers();

    try {
      await _ensureRenderers();
      final stream = await _acquireLocalMedia(video: wantVideo);
      if (phase != CallPhase.outgoing) {
        await _stopStream(stream);
        return;
      }
      _localStream = stream;
      localRenderer?.srcObject = stream;
      await _applySpeakerphone(wantVideo);
      notifyListeners();
    } catch (e) {
      errorMessage = e.toString();
      final callId = activeCall?.callId ?? '';
      if (callId.isNotEmpty) {
        sendWs('call.cancel', {'callId': callId});
      } else {
        _cancelledBeforeRinging = true;
      }
      _teardown(sendHangup: false, showEnded: false);
      return;
    }

    final sent = sendWs('call.invite', {
      'conversationId': conv.id,
      'mediaType': wantVideo ? 'video' : 'audio',
    });
    if (!sent) {
      errorMessage = 'Connection lost. Try again when reconnected.';
      _teardown(sendHangup: false, showEnded: false);
    }
  }

  Future<void> acceptCall({bool? withVideo}) async {
    final call = activeCall;
    if (phase != CallPhase.incoming || call == null) return;

    errorMessage = null;
    _iceRestartAttempted = false;
    _remoteDescSet = false;
    _pendingIce.clear();
    final wantVideo = withVideo ?? call.mediaType == 'video';
    audioMuted = false;
    videoEnabled = wantVideo;
    speakerOn = wantVideo;
    hasRemoteVideo = false;
    phase = CallPhase.connecting;
    notifyListeners();

    _peerInitFuture = () async {
      await _ensureRenderers();
      final results = await Future.wait([
        _safeFetchIceServers(),
        _acquireLocalMedia(video: wantVideo),
      ]);
      final iceServers = results[0] as List<IceServerEntry>;
      final stream = results[1] as MediaStream;
      if (phase != CallPhase.connecting) {
        await _stopStream(stream);
        return;
      }
      _localStream = stream;
      localRenderer?.srcObject = stream;
      await _applySpeakerphone(wantVideo);
      await _initPeerConnection(iceServers, stream);
    }();

    try {
      await _peerInitFuture;
    } catch (e) {
      _peerInitFuture = null;
      errorMessage = e.toString();
      sendWs('call.reject', {'callId': call.callId});
      _teardown(sendHangup: false, showEnded: false);
      return;
    }
    _peerInitFuture = null;

    if (phase != CallPhase.connecting) return;

    sendWs('call.accept', {'callId': call.callId});
    _sendMediaState();
    notifyListeners();
  }

  void rejectCall() {
    final call = activeCall;
    if (phase != CallPhase.incoming || call == null) return;
    sendWs('call.reject', {'callId': call.callId});
    _teardown(sendHangup: false, showEnded: false);
  }

  void cancelCall() {
    final call = activeCall;
    if (phase != CallPhase.outgoing || call == null) return;
    if (call.callId.isNotEmpty) {
      sendWs('call.cancel', {'callId': call.callId});
    } else {
      _cancelledBeforeRinging = true;
    }
    _teardown(sendHangup: false, showEnded: false);
  }

  void hangup() {
    final call = activeCall;
    if (!inCall || call == null) return;
    if (call.callId.isNotEmpty) {
      if (phase == CallPhase.outgoing) {
        sendWs('call.cancel', {'callId': call.callId});
      } else {
        sendWs('call.hangup', {'callId': call.callId});
      }
    }
    _teardown(sendHangup: false, showEnded: true, endReason: 'hangup');
  }

  void toggleAudioMuted() {
    audioMuted = !audioMuted;
    final tracks = _localStream?.getAudioTracks() ?? const [];
    for (final t in tracks) {
      t.enabled = !audioMuted;
    }
    _sendMediaState();
    notifyListeners();
  }

  Future<void> toggleVideoEnabled() async {
    final next = !videoEnabled;
    if (next) {
      final existing = _localStream?.getVideoTracks() ?? const [];
      if (existing.isNotEmpty) {
        for (final t in existing) {
          t.enabled = true;
        }
        videoEnabled = true;
        _sendMediaState();
        notifyListeners();
        return;
      }
      try {
        await _ensureRenderers();
        final camStream = await _acquireLocalMedia(video: true);
        final videoTrack = camStream.getVideoTracks().firstOrNull;
        if (videoTrack == null) return;
        if (_localStream != null) {
          await _localStream!.addTrack(videoTrack);
          localRenderer?.srcObject = _localStream;
          if (_pc != null) {
            await _pc!.addTrack(videoTrack, _localStream!);
            if (activeCall?.direction == 'outgoing') {
              await _createAndSendOffer(iceRestart: false);
            }
          }
        }
        videoEnabled = true;
        _sendMediaState();
        notifyListeners();
      } catch (e) {
        errorMessage = e.toString();
        notifyListeners();
      }
    } else {
      final tracks = _localStream?.getVideoTracks() ?? const [];
      for (final t in tracks) {
        t.enabled = false;
      }
      videoEnabled = false;
      _sendMediaState();
      notifyListeners();
    }
  }

  Future<void> switchCamera() async {
    final videoTrack = _localStream?.getVideoTracks().firstOrNull;
    if (videoTrack == null) return;
    try {
      await Helper.switchCamera(videoTrack);
    } catch (_) {}
  }

  Future<void> toggleSpeaker() async {
    speakerOn = !speakerOn;
    await _applySpeakerphone(speakerOn);
    notifyListeners();
  }

  void setMinimized(bool value) {
    if (minimized == value) return;
    minimized = value;
    notifyListeners();
  }

  void dismissEnded() {
    _clearEndedTimer();
    if (phase == CallPhase.ended) {
      phase = CallPhase.idle;
      activeCall = null;
      errorMessage = null;
      notifyListeners();
    }
  }

  void reset() {
    _teardown(sendHangup: false, showEnded: false);
  }

  void handleWsEvent(WsEnvelope event) {
    final payload = event.payload;
    switch (event.type) {
      case 'hello':
        final call = activeCall;
        if (inCall && call != null && call.callId.isNotEmpty) {
          sendWs('call.resume', {'callId': call.callId});
        }
      case 'call.ringing':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          if (callId != null && phase == CallPhase.outgoing) {
            if (_cancelledBeforeRinging) {
              sendWs('call.cancel', {'callId': callId});
              _cancelledBeforeRinging = false;
              return;
            }
            activeCall = activeCall?.copyWith(callId: callId);
            notifyListeners();
          }
        }
      case 'call.incoming':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          final convId = payload['conversationId'] as String?;
          final callerJson = payload['caller'] as Map<String, dynamic>?;
          if (inCall || callId == null || convId == null || callerJson == null) {
            return;
          }
          _clearEndedTimer();
          errorMessage = null;
          _iceRestartAttempted = false;
          _remoteDescSet = false;
          _pendingIce.clear();
          minimized = false;
          audioMuted = false;
          final mediaType = payload['mediaType'] == 'video' ? 'video' : 'audio';
          videoEnabled = mediaType == 'video';
          speakerOn = mediaType == 'video';
          hasRemoteVideo = false;
          peerAudioMuted = false;
          peerVideoEnabled = mediaType == 'video';
          peerScreenSharing = false;
          elapsedSeconds = 0;

          activeCall = ActiveCallInfo(
            callId: callId,
            conversationId: convId,
            peer: UserSummary.fromJson(callerJson),
            mediaType: mediaType,
            direction: 'incoming',
          );
          phase = CallPhase.incoming;
          notifyListeners();
        }
      case 'call.accepted':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          if (phase != CallPhase.outgoing || callId == null) return;
          activeCall = activeCall?.copyWith(callId: callId);
          phase = CallPhase.connecting;
          notifyListeners();
          unawaited(_startOfferAfterAccept(callId));
        }
      case 'call.answered_elsewhere':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          if (activeCall?.callId == callId) {
            _teardown(sendHangup: false, showEnded: false);
          }
        }
      case 'call.offer':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          final sdp = payload['sdp'] as String?;
          if (callId != null && sdp != null && activeCall?.callId == callId) {
            unawaited(_onRemoteOffer(callId, sdp));
          }
        }
      case 'call.answer':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          final sdp = payload['sdp'] as String?;
          if (callId != null && sdp != null && activeCall?.callId == callId) {
            unawaited(_onRemoteAnswer(sdp));
          }
        }
      case 'call.ice':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          final candidate = payload['candidate'] as String?;
          if (callId != null &&
              candidate != null &&
              activeCall?.callId == callId) {
            unawaited(
              _onRemoteIce(
                RTCIceCandidate(
                  candidate,
                  payload['sdpMid'] as String?,
                  (payload['sdpMLineIndex'] as num?)?.toInt(),
                ),
              ),
            );
          }
        }
      case 'call.media_state':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          if (callId != null && activeCall?.callId == callId) {
            peerAudioMuted = payload['audioMuted'] as bool? ?? false;
            peerVideoEnabled = payload['videoEnabled'] as bool? ?? false;
            peerScreenSharing = payload['screenSharing'] as bool? ?? false;
            notifyListeners();
          }
        }
      case 'call.ended':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          if (callId != null && activeCall?.callId == callId) {
            final reason = payload['reason'] as String?;
            _teardown(sendHangup: false, showEnded: true, endReason: reason);
          }
        }
    }
  }

  Future<List<IceServerEntry>> _safeFetchIceServers() async {
    try {
      return await fetchIceServers();
    } catch (_) {
      return const [];
    }
  }

  Future<void> _applySpeakerphone(bool enabled) async {
    if (kIsWeb || (!Platform.isAndroid && !Platform.isIOS)) return;
    try {
      await Helper.setSpeakerphoneOn(enabled);
    } catch (_) {}
  }

  Future<void> _startOfferAfterAccept(String callId) async {
    final stream = _localStream;
    if (stream == null) return;
    try {
      final iceServers = await (_iceServersFuture ?? _safeFetchIceServers());
      if (phase != CallPhase.connecting || activeCall?.callId != callId) {
        return;
      }
      await _initPeerConnection(iceServers, stream);
      await _createAndSendOffer(iceRestart: false);
      _sendMediaState();
    } catch (e) {
      errorMessage = e.toString();
      sendWs('call.hangup', {'callId': callId});
      _teardown(sendHangup: false, showEnded: true, endReason: 'failed');
    }
  }

  Future<void> _initPeerConnection(
    List<IceServerEntry> iceServers,
    MediaStream localStream,
  ) async {
    final config = <String, dynamic>{
      'iceServers': iceServers.map((s) => s.toRtcMap()).toList(),
      'sdpSemantics': 'unified-plan',
    };
    final pc = await createPeerConnection(config);
    _pc = pc;

    pc.onIceCandidate = (candidate) {
      final callId = activeCall?.callId ?? '';
      if (callId.isEmpty || candidate.candidate == null) return;
      sendWs('call.ice', {
        'callId': callId,
        'candidate': candidate.candidate,
        'sdpMid': candidate.sdpMid,
        'sdpMLineIndex': candidate.sdpMLineIndex,
      });
    };

    pc.onTrack = (event) {
      if (event.streams.isNotEmpty) {
        _remoteStream = event.streams.first;
        remoteRenderer?.srcObject = _remoteStream;
      }
      if (event.track.kind == 'video') {
        hasRemoteVideo = true;
      }
      notifyListeners();
    };

    pc.onAddStream = (stream) {
      _remoteStream = stream;
      remoteRenderer?.srcObject = stream;
      if (stream.getVideoTracks().isNotEmpty) {
        hasRemoteVideo = true;
      }
      notifyListeners();
    };

    pc.onIceConnectionState = (state) {
      if (!inCall) return;
      switch (state) {
        case RTCIceConnectionState.RTCIceConnectionStateConnected:
        case RTCIceConnectionState.RTCIceConnectionStateCompleted:
          _iceRestartAttempted = false;
          if (phase != CallPhase.active) {
            phase = CallPhase.active;
            activeCall = activeCall?.copyWith(
              startedAt: activeCall?.startedAt ?? DateTime.now(),
            );
            _startDurationTimer();
            notifyListeners();
          }
        case RTCIceConnectionState.RTCIceConnectionStateDisconnected:
        case RTCIceConnectionState.RTCIceConnectionStateFailed:
          if (phase == CallPhase.active || phase == CallPhase.connecting) {
            phase = CallPhase.reconnecting;
            notifyListeners();
            if (!_iceRestartAttempted && activeCall?.direction == 'outgoing') {
              _iceRestartAttempted = true;
              unawaited(_createAndSendOffer(iceRestart: true));
            }
          }
        default:
          break;
      }
    };

    for (final track in localStream.getTracks()) {
      await pc.addTrack(track, localStream);
    }
  }

  Future<void> _createAndSendOffer({required bool iceRestart}) async {
    final pc = _pc;
    final callId = activeCall?.callId ?? '';
    if (pc == null || callId.isEmpty) return;
    final offer = await pc.createOffer(
      iceRestart ? {'iceRestart': true} : <String, dynamic>{},
    );
    await pc.setLocalDescription(offer);
    sendWs('call.offer', {
      'callId': callId,
      'sdp': offer.sdp,
      'iceRestart': iceRestart,
    });
  }

  Future<void> _onRemoteOffer(String callId, String sdp) async {
    if (_peerInitFuture != null) {
      await _peerInitFuture;
    }
    final pc = _pc;
    if (pc == null || activeCall?.callId != callId) return;
    await pc.setRemoteDescription(RTCSessionDescription(sdp, 'offer'));
    _remoteDescSet = true;
    await _flushPendingIce();
    final answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    sendWs('call.answer', {'callId': callId, 'sdp': answer.sdp});
  }

  Future<void> _onRemoteAnswer(String sdp) async {
    final pc = _pc;
    if (pc == null) return;
    await pc.setRemoteDescription(RTCSessionDescription(sdp, 'answer'));
    _remoteDescSet = true;
    await _flushPendingIce();
  }

  Future<void> _onRemoteIce(RTCIceCandidate candidate) async {
    final pc = _pc;
    if (pc == null || !_remoteDescSet) {
      _pendingIce.add(candidate);
      return;
    }
    try {
      await pc.addCandidate(candidate);
    } catch (_) {}
  }

  Future<void> _flushPendingIce() async {
    final pc = _pc;
    if (pc == null) return;
    final queued = List<RTCIceCandidate>.from(_pendingIce);
    _pendingIce.clear();
    for (final c in queued) {
      try {
        await pc.addCandidate(c);
      } catch (_) {}
    }
  }

  void _sendMediaState() {
    final callId = activeCall?.callId ?? '';
    if (callId.isEmpty) return;
    sendWs('call.media_state', {
      'callId': callId,
      'audioMuted': audioMuted,
      'videoEnabled': videoEnabled,
      'screenSharing': false,
    });
  }

  void _startDurationTimer() {
    _durationTimer?.cancel();
    _durationTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      final started = activeCall?.startedAt;
      if (started == null) return;
      elapsedSeconds = DateTime.now().difference(started).inSeconds;
      notifyListeners();
    });
  }

  void _clearEndedTimer() {
    _endedTimer?.cancel();
    _endedTimer = null;
  }

  Future<void> _stopStream(MediaStream? stream) async {
    if (stream == null) return;
    for (final track in stream.getTracks()) {
      try {
        await track.stop();
      } catch (_) {}
    }
    try {
      await stream.dispose();
    } catch (_) {}
  }

  void _cleanupMediaAndPc() {
    _durationTimer?.cancel();
    _durationTimer = null;
    _pendingIce.clear();
    _remoteDescSet = false;
    _iceServersFuture = null;
    _peerInitFuture = null;

    localRenderer?.srcObject = null;
    remoteRenderer?.srcObject = null;

    final local = _localStream;
    _localStream = null;
    unawaited(_stopStream(local));

    final remote = _remoteStream;
    _remoteStream = null;
    if (remote != null) {
      unawaited(_stopStream(remote));
    }

    final pc = _pc;
    _pc = null;
    if (pc != null) {
      unawaited(pc.close().catchError((_) {}));
    }
  }

  void _teardown({
    required bool sendHangup,
    required bool showEnded,
    String? endReason,
  }) {
    final call = activeCall;
    if (sendHangup && call != null && call.callId.isNotEmpty) {
      sendWs('call.hangup', {'callId': call.callId});
    }
    _cleanupMediaAndPc();
    _clearEndedTimer();
    minimized = false;
    hasRemoteVideo = false;
    audioMuted = false;
    videoEnabled = false;
    speakerOn = false;
    peerAudioMuted = false;
    peerVideoEnabled = false;
    peerScreenSharing = false;
    _cancelledBeforeRinging = false;
    _iceRestartAttempted = false;

    if (showEnded && call != null) {
      phase = CallPhase.ended;
      activeCall = call.copyWith(endReason: endReason);
      notifyListeners();
      _endedTimer = Timer(const Duration(seconds: 2), () {
        if (phase == CallPhase.ended) {
          phase = CallPhase.idle;
          activeCall = null;
          errorMessage = null;
          notifyListeners();
        }
      });
    } else {
      phase = CallPhase.idle;
      activeCall = null;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _clearEndedTimer();
    _cleanupMediaAndPc();
    localRenderer?.dispose();
    remoteRenderer?.dispose();
    super.dispose();
  }
}
