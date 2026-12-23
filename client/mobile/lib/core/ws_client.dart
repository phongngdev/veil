import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:uuid/uuid.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

class WsEnvelope {
  const WsEnvelope({
    required this.type,
    this.requestId,
    this.ts,
    required this.payload,
  });

  final String type;
  final String? requestId;
  final String? ts;
  final dynamic payload;

  factory WsEnvelope.fromJson(Map<String, dynamic> json) => WsEnvelope(
    type: json['type'] as String? ?? '',
    requestId: json['requestId'] as String?,
    ts: json['ts'] as String?,
    payload: json['payload'],
  );
}

class WsClient {
  WsClient({
    required this.mintTicket,
    required this.buildWsUrl,
    required this.onSessionRevoked,
    this.onConnectionChanged,
  });

  final Future<String> Function() mintTicket;
  final String Function(String ticket) buildWsUrl;
  final Future<bool> Function() onSessionRevoked;
  final void Function(bool connected)? onConnectionChanged;

  final StreamController<WsEnvelope> _events =
      StreamController<WsEnvelope>.broadcast();
  final _uuid = const Uuid();
  final _random = Random();

  WebSocketChannel? _channel;
  StreamSubscription<dynamic>? _subscription;
  Timer? _heartbeatTimer;
  Timer? _reconnectTimer;
  bool _manualClose = false;
  bool _connecting = false;
  bool _connected = false;
  int _attempt = 0;

  Stream<WsEnvelope> get events => _events.stream;
  bool get isConnected => _connected;

  Future<void> connect() async {
    if (_connecting || _connected) return;
    _manualClose = false;
    _connecting = true;
    _reconnectTimer?.cancel();

    try {
      final ticket = await mintTicket();
      if (_manualClose) return;
      final channel = WebSocketChannel.connect(Uri.parse(buildWsUrl(ticket)));
      _channel = channel;
      _connected = true;
      onConnectionChanged?.call(true);
      _attempt = 0;
      _startHeartbeat();

      _subscription = channel.stream.listen(
        (raw) {
          if (raw is! String) return;
          try {
            final decoded = jsonDecode(raw) as Map<String, dynamic>;
            final envelope = WsEnvelope.fromJson(decoded);
            if (envelope.type == 'pong') return;
            _events.add(envelope);
          } catch (_) {
            // Ignore malformed server frames.
          }
        },
        onError: (_) {},
        onDone: () {
          final code = channel.closeCode;
          _cleanupSocket();
          if (_manualClose) return;
          if (code == 4001) {
            unawaited(_handleRevoked());
          } else {
            _scheduleReconnect();
          }
        },
      );
    } catch (_) {
      _cleanupSocket();
      if (!_manualClose) {
        _scheduleReconnect();
      }
    } finally {
      _connecting = false;
    }
  }

  bool send(String type, Map<String, dynamic> payload, {String? requestId}) {
    final channel = _channel;
    if (channel == null || !_connected) return false;
    try {
      channel.sink.add(
        jsonEncode({
          'type': type,
          'requestId': requestId ?? _uuid.v4(),
          'ts': DateTime.now().toUtc().toIso8601String(),
          'payload': payload,
        }),
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  void disconnect() {
    _manualClose = true;
    _attempt = 0;
    _reconnectTimer?.cancel();
    _cleanupSocket();
  }

  void _cleanupSocket() {
    final wasConnected = _connected;
    _connected = false;
    if (wasConnected) {
      onConnectionChanged?.call(false);
    }
    _heartbeatTimer?.cancel();
    _subscription?.cancel();
    _subscription = null;
    try {
      _channel?.sink.close();
    } catch (_) {
      // Ignore close error.
    }
    _channel = null;
  }

  void _startHeartbeat() {
    _heartbeatTimer?.cancel();
    _heartbeatTimer = Timer.periodic(
      const Duration(seconds: 25),
      (_) => send('ping', {}),
    );
  }

  Future<void> _handleRevoked() async {
    final ok = await onSessionRevoked();
    if (ok && !_manualClose) {
      _scheduleReconnect();
    }
  }

  void _scheduleReconnect() {
    _reconnectTimer?.cancel();
    final baseMs = min(30000, 1000 * (1 << min(_attempt, 5)));
    final delayMs = (baseMs * (0.75 + _random.nextDouble() * 0.5)).round();
    _attempt++;
    _reconnectTimer = Timer(Duration(milliseconds: delayMs), () {
      if (!_manualClose) unawaited(connect());
    });
  }

  void dispose() {
    disconnect();
    _events.close();
  }
}
