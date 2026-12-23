import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:http/http.dart' as http;

import '../models/veil_models.dart';

class MobileNotificationService {
  MobileNotificationService({FlutterLocalNotificationsPlugin? plugin})
    : _plugin = plugin ?? FlutterLocalNotificationsPlugin();

  final FlutterLocalNotificationsPlugin _plugin;
  final Map<String, Uint8List> _avatarCache = {};
  bool _initialized = false;

  void clearAvatarCache() => _avatarCache.clear();

  Future<Uint8List?> _fetchAvatarBytes(
    String? url,
    String? accessToken,
  ) async {
    if (url == null || url.isEmpty) return null;
    final cached = _avatarCache[url];
    if (cached != null) return cached;
    try {
      final res = await http
          .get(
            Uri.parse(url),
            headers: accessToken != null
                ? {'Authorization': 'Bearer $accessToken'}
                : null,
          )
          .timeout(const Duration(milliseconds: 2500));
      if (res.statusCode == 200 && res.bodyBytes.isNotEmpty) {
        if (_avatarCache.length > 50) {
          _avatarCache.remove(_avatarCache.keys.first);
        }
        _avatarCache[url] = res.bodyBytes;
        return res.bodyBytes;
      }
    } catch (_) {}
    return null;
  }

  bool get _supported => !kIsWeb && (Platform.isAndroid || Platform.isIOS);

  static bool shouldNotifyMessage({
    required NotificationPreferences prefs,
    required bool conversationMuted,
    required bool isOwnMessage,
    required bool isActiveConversation,
    required bool appInForeground,
  }) {
    if (!prefs.messagesEnabled || conversationMuted || isOwnMessage) {
      return false;
    }
    if (appInForeground && isActiveConversation) {
      return false;
    }
    return true;
  }

  static String formatMessageBody({
    required MessageView message,
    required NotificationPreferences prefs,
    required String localeCode,
  }) {
    final isVi = localeCode == 'vi';
    if (!prefs.showPreview) {
      return isVi ? 'Tin nhắn mới' : 'New message';
    }
    if (message.body.trim().isNotEmpty) {
      return message.body.trim();
    }
    if (message.attachments.isNotEmpty) {
      return isVi ? 'Đã gửi tệp đính kèm' : 'Sent an attachment';
    }
    return isVi ? 'Tin nhắn mới' : 'New message';
  }

  static int _idFor(String key) => key.hashCode & 0x7FFFFFFF;

  Future<void> initialize() async {
    if (_initialized || !_supported) return;
    const settings = InitializationSettings(
      android: AndroidInitializationSettings('@drawable/ic_stat_veil'),
      iOS: DarwinInitializationSettings(),
    );
    try {
      await _plugin.initialize(settings);
      if (Platform.isAndroid) {
        final android = _plugin
            .resolvePlatformSpecificImplementation<
              AndroidFlutterLocalNotificationsPlugin
            >();
        await android?.requestNotificationsPermission();
      }
      _initialized = true;
    } catch (_) {
      // Skip cleanly if plugin channel is unavailable.
    }
  }

  Future<void> notifyMessage({
    required MessageView message,
    required ConversationView? conversation,
    required NotificationPreferences prefs,
    required String? currentUserId,
    required bool isActiveConversation,
    required bool appInForeground,
    required String localeCode,
    String? avatarUrl,
    String? accessToken,
    String? currentUserName,
  }) async {
    if (!_supported) return;
    final shouldShow = shouldNotifyMessage(
      prefs: prefs,
      conversationMuted: conversation?.muted ?? false,
      isOwnMessage: currentUserId != null && message.senderId == currentUserId,
      isActiveConversation: isActiveConversation,
      appInForeground: appInForeground,
    );
    if (!shouldShow) return;
    if (!_initialized) await initialize();

    final senderName =
        message.senderDisplayName ??
        message.senderUsername ??
        conversation?.displayTitle ??
        'Veil';
    final isGroup = conversation?.kind == 'group';
    final title = isGroup
        ? '${conversation!.displayTitle} · $senderName'
        : senderName;
    final body = formatMessageBody(
      message: message,
      prefs: prefs,
      localeCode: localeCode,
    );
    final avatarBytes = await _fetchAvatarBytes(avatarUrl, accessToken);
    final timestamp =
        DateTime.tryParse(message.createdAt)?.toLocal() ?? DateTime.now();

    final messagingStyle = MessagingStyleInformation(
      Person(name: currentUserName ?? 'Me', key: currentUserId ?? 'me'),
      groupConversation: isGroup,
      conversationTitle: isGroup ? conversation!.displayTitle : null,
      messages: [
        Message(
          body,
          timestamp,
          Person(
            name: senderName,
            key: message.senderId,
            icon: avatarBytes != null ? ByteArrayAndroidIcon(avatarBytes) : null,
          ),
        ),
      ],
    );

    final details = NotificationDetails(
      android: AndroidNotificationDetails(
        'veil_messages',
        'Messages',
        channelDescription: 'Direct and group message notifications',
        importance: Importance.high,
        priority: Priority.high,
        playSound: prefs.soundEnabled,
        icon: '@drawable/ic_stat_veil',
        largeIcon: avatarBytes != null
            ? ByteArrayAndroidBitmap(avatarBytes)
            : null,
        styleInformation: messagingStyle,
      ),
      iOS: DarwinNotificationDetails(presentSound: prefs.soundEnabled),
    );
    try {
      await _plugin.show(
        _idFor('msg:${message.conversationId}'),
        title,
        body,
        details,
      );
    } catch (_) {}
  }

  Future<void> notifyFriendRequest({
    required String senderName,
    required NotificationPreferences prefs,
    required String localeCode,
    String? avatarUrl,
    String? accessToken,
  }) async {
    if (!_supported || !prefs.friendRequestsEnabled) return;
    if (!_initialized) await initialize();

    final isVi = localeCode == 'vi';
    final title = isVi ? 'Lời mời kết bạn mới' : 'New friend request';
    final body = isVi
        ? '$senderName đã gửi cho bạn lời mời kết bạn.'
        : '$senderName sent you a friend request.';
    final avatarBytes = await _fetchAvatarBytes(avatarUrl, accessToken);

    final details = NotificationDetails(
      android: AndroidNotificationDetails(
        'veil_requests',
        'Friend requests',
        channelDescription: 'Incoming friend request notifications',
        importance: Importance.defaultImportance,
        priority: Priority.defaultPriority,
        playSound: prefs.soundEnabled,
        icon: '@drawable/ic_stat_veil',
        largeIcon: avatarBytes != null
            ? ByteArrayAndroidBitmap(avatarBytes)
            : null,
      ),
      iOS: DarwinNotificationDetails(presentSound: prefs.soundEnabled),
    );
    try {
      await _plugin.show(_idFor('req:$senderName'), title, body, details);
    } catch (_) {}
  }

  Future<void> notifyIncomingCall({
    required String callId,
    required String callerName,
    required String mediaType,
    required NotificationPreferences prefs,
    required String localeCode,
    String? avatarUrl,
    String? accessToken,
  }) async {
    if (!_supported || !prefs.callsEnabled) return;
    if (!_initialized) await initialize();

    final isVi = localeCode == 'vi';
    final isVideo = mediaType == 'video';
    final body = isVi
        ? (isVideo ? 'Cuộc gọi video đến…' : 'Cuộc gọi thoại đến…')
        : (isVideo ? 'Incoming video call…' : 'Incoming voice call…');
    final avatarBytes = await _fetchAvatarBytes(avatarUrl, accessToken);

    final details = NotificationDetails(
      android: AndroidNotificationDetails(
        'veil_calls',
        'Calls',
        channelDescription: 'Incoming voice and video call alerts',
        importance: Importance.max,
        priority: Priority.max,
        category: AndroidNotificationCategory.call,
        playSound: prefs.soundEnabled,
        icon: '@drawable/ic_stat_veil',
        largeIcon: avatarBytes != null
            ? ByteArrayAndroidBitmap(avatarBytes)
            : null,
      ),
      iOS: DarwinNotificationDetails(presentSound: prefs.soundEnabled),
    );
    try {
      await _plugin.show(_idFor('call:$callId'), callerName, body, details);
    } catch (_) {}
  }

  Future<void> dismissCall(String callId) async {
    if (!_supported || !_initialized) return;
    try {
      await _plugin.cancel(_idFor('call:$callId'));
    } catch (_) {}
  }

  Future<void> dismissConversation(String conversationId) async {
    if (!_supported || !_initialized) return;
    try {
      await _plugin.cancel(_idFor('msg:$conversationId'));
    } catch (_) {}
  }

  Future<void> dismissAll() async {
    if (!_supported || !_initialized) return;
    try {
      await _plugin.cancelAll();
    } catch (_) {}
  }
}
