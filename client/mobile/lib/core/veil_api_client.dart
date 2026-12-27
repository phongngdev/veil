import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../models/veil_models.dart';
import 'e2ee_service.dart';

class ApiException implements Exception {
  const ApiException({
    required this.statusCode,
    required this.code,
    required this.detail,
  });

  final int statusCode;
  final String code;
  final String detail;

  @override
  String toString() => detail;
}

class NativeAuthTokens {
  const NativeAuthTokens({
    required this.accessToken,
    required this.refreshToken,
    required this.expiresIn,
    required this.sessionId,
  });

  final String accessToken;
  final String refreshToken;
  final int expiresIn;
  final String sessionId;

  factory NativeAuthTokens.fromJson(Map<String, dynamic> json) =>
      NativeAuthTokens(
        accessToken: json['accessToken'] as String,
        refreshToken: json['refreshToken'] as String,
        expiresIn: (json['expiresIn'] as num?)?.toInt() ?? 600,
        sessionId: json['sessionId'] as String,
      );
}

class VeilApiClient {
  VeilApiClient({
    required String serverUrl,
    required this.onRefresh,
    http.Client? httpClient,
  }) : _serverUrl = normalizeServerUrl(serverUrl),
       _http = httpClient ?? http.Client();

  String _serverUrl;
  String? accessToken;
  final Future<String?> Function() onRefresh;
  final http.Client _http;

  String get serverUrl => _serverUrl;

  set serverUrl(String value) {
    _serverUrl = normalizeServerUrl(value);
  }

  static String defaultServerUrl() {
    const defined = String.fromEnvironment('VEIL_SERVER_URL');
    if (defined.isNotEmpty) {
      return normalizeServerUrl(defined);
    }
    if (!kIsWeb && Platform.isAndroid) {
      return 'http://10.0.2.2:8080';
    }
    return 'http://localhost:8080';
  }

  static String normalizeServerUrl(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return 'http://localhost:8080';
    return trimmed.replaceAll(RegExp(r'/+$'), '');
  }

  static List<String> rewriteIceUrlsForHost(
    List<String> urls,
    String serverHost,
  ) {
    if (serverHost.isEmpty ||
        serverHost == 'localhost' ||
        serverHost == '127.0.0.1') {
      return urls;
    }
    final pattern = RegExp(
      r'^((?:stun|turns?):)(?:localhost|127\.0\.0\.1)(?=[/:?]|$)',
      caseSensitive: false,
    );
    return urls
        .map(
          (url) => url.replaceFirstMapped(pattern, (m) => '${m[1]}$serverHost'),
        )
        .toList();
  }

  Uri _uri(String path, [Map<String, String>? query]) {
    final base = Uri.parse('$_serverUrl$path');
    if (query == null || query.isEmpty) return base;
    return base.replace(queryParameters: query);
  }

  String buildWsUrl(String ticket) {
    final base = Uri.parse(_serverUrl);
    final scheme = base.scheme == 'https' ? 'wss' : 'ws';
    return base
        .replace(
          scheme: scheme,
          path: '/api/v1/ws',
          queryParameters: {'ticket': ticket},
        )
        .toString();
  }

  String avatarUrl(String userId, {int? version}) {
    final base = '$_serverUrl/api/v1/users/$userId/avatar';
    return version != null ? '$base?v=$version' : base;
  }

  String myAvatarUrl({int? version}) {
    final base = '$_serverUrl/api/v1/users/me/avatar';
    return version != null ? '$base?v=$version' : base;
  }

  String myBannerUrl({int? version}) {
    final base = '$_serverUrl/api/v1/users/me/banner';
    return version != null ? '$base?v=$version' : base;
  }

  String userBannerUrl(String userId, {int? version}) {
    final base = '$_serverUrl/api/v1/users/$userId/banner';
    return version != null ? '$base?v=$version' : base;
  }

  String attachmentUrl(String attachmentId) =>
      '$_serverUrl/api/v1/attachments/$attachmentId?download=false';

  Map<String, String> _headers({bool jsonBody = false, String? bearer}) {
    return {
      if (jsonBody) 'Content-Type': 'application/json',
      if (bearer != null) 'Authorization': 'Bearer $bearer',
    };
  }

  ApiException _parseError(http.Response response) {
    try {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic>) {
        final code = decoded['code'] as String? ?? 'request_failed';
        final detail =
            decoded['detail'] as String? ??
            'Request failed (${response.statusCode}).';
        return ApiException(
          statusCode: response.statusCode,
          code: code,
          detail: detail,
        );
      }
    } catch (_) {
      // Fallback below.
    }
    return ApiException(
      statusCode: response.statusCode,
      code: 'http_${response.statusCode}',
      detail: 'Request failed (${response.statusCode}).',
    );
  }

  Future<http.Response> _sendAuthorized(
    Future<http.Response> Function(String? token) call,
  ) async {
    final response = await call(accessToken);
    if (response.statusCode != 401) {
      return response;
    }
    final refreshed = await onRefresh();
    if (refreshed == null) {
      return response;
    }
    return call(refreshed);
  }

  Future<dynamic> _decodeJsonOrThrow(http.Response response) async {
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw _parseError(response);
    }
    if (response.body.isEmpty) return null;
    return jsonDecode(utf8.decode(response.bodyBytes));
  }

  // Auth (native)
  Future<UserProfile> register(
    String username,
    String password,
    String displayName, {
    String? email,
  }) async {
    final trimmedEmail = email?.trim();
    final res = await _http.post(
      _uri('/api/v1/auth/register'),
      headers: _headers(jsonBody: true),
      body: jsonEncode({
        'username': username,
        'password': password,
        'displayName': displayName,
        if (trimmedEmail != null && trimmedEmail.isNotEmpty)
          'email': trimmedEmail,
      }),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    return UserProfile.fromJson(data);
  }

  Future<NativeAuthTokens> loginNative(String username, String password) async {
    final platform = kIsWeb
        ? 'web'
        : Platform.isAndroid
        ? 'android'
        : Platform.isIOS
        ? 'ios'
        : 'unknown';
    final deviceName = kIsWeb
        ? 'Web browser'
        : Platform.isAndroid
        ? 'Android app'
        : Platform.isIOS
        ? 'iOS app'
        : 'Veil app';
    final res = await _http.post(
      _uri('/api/v1/auth/native/login'),
      headers: _headers(jsonBody: true),
      body: jsonEncode({
        'username': username,
        'password': password,
        'platform': platform,
        'deviceName': deviceName,
      }),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    return NativeAuthTokens.fromJson(data);
  }

  Future<NativeAuthTokens> refreshNative(String refreshToken) async {
    final res = await _http.post(
      _uri('/api/v1/auth/native/refresh'),
      headers: _headers(jsonBody: true),
      body: jsonEncode({'refreshToken': refreshToken}),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    return NativeAuthTokens.fromJson(data);
  }

  Future<void> logoutNative(String refreshToken) async {
    await _http.post(
      _uri('/api/v1/auth/native/logout'),
      headers: _headers(jsonBody: true),
      body: jsonEncode({'refreshToken': refreshToken}),
    );
  }

  Future<List<SessionInfo>> sessions() async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/auth/sessions'),
        headers: _headers(bearer: token),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as List<dynamic>;
    return data
        .map((e) => SessionInfo.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> revokeSession(String sessionId) async {
    final res = await _sendAuthorized(
      (token) => _http.delete(
        _uri('/api/v1/auth/sessions/$sessionId'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<int> revokeOtherSessions() async {
    final res = await _sendAuthorized(
      (token) => _http.delete(
        _uri('/api/v1/auth/sessions'),
        headers: _headers(bearer: token),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>?;
    return (data?['revokedCount'] as num?)?.toInt() ?? 0;
  }

  Future<void> changePassword(
    String currentPassword,
    String newPassword,
  ) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/auth/password'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({
          'currentPassword': currentPassword,
          'newPassword': newPassword,
        }),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<void> forgotPassword(String email) async {
    final res = await _http.post(
      _uri('/api/v1/auth/password/forgot'),
      headers: _headers(jsonBody: true),
      body: jsonEncode({'email': email.trim()}),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<void> resetPassword(
    String email,
    String code,
    String newPassword,
  ) async {
    final res = await _http.post(
      _uri('/api/v1/auth/password/reset'),
      headers: _headers(jsonBody: true),
      body: jsonEncode({
        'email': email.trim(),
        'code': code.trim(),
        'newPassword': newPassword,
      }),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<UserProfile> setEmail(String email) async {
    final res = await _sendAuthorized(
      (token) => _http.put(
        _uri('/api/v1/users/me/email'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'email': email.trim()}),
      ),
    );
    return UserProfile.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<UserProfile> removeEmail() async {
    final res = await _sendAuthorized(
      (token) => _http.delete(
        _uri('/api/v1/users/me/email'),
        headers: _headers(bearer: token),
      ),
    );
    return UserProfile.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<void> resendEmailCode() async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/users/me/email/resend'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<UserProfile> verifyEmail(String code) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/users/me/email/verify'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'code': code.trim()}),
      ),
    );
    return UserProfile.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<UserProfile> setSecurityAlerts(bool enabled) async {
    final res = await _sendAuthorized(
      (token) => _http.patch(
        _uri('/api/v1/users/me/email/alerts'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'enabled': enabled}),
      ),
    );
    return UserProfile.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  // Profile, Privacy & Notifications
  Future<UserProfile> profile() async {
    final res = await _sendAuthorized(
      (token) =>
          _http.get(_uri('/api/v1/users/me'), headers: _headers(bearer: token)),
    );
    return UserProfile.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<UserProfile> updateProfile({
    String? username,
    String? displayName,
    String? bio,
    String? statusText,
  }) async {
    final body = <String, dynamic>{
      'username': ?username,
      'displayName': ?displayName,
      'bio': ?bio,
      'statusText': ?statusText,
    };
    final res = await _sendAuthorized(
      (token) => _http.patch(
        _uri('/api/v1/users/me'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode(body),
      ),
    );
    return UserProfile.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<PublicUserProfile> getUserProfileByUsername(String username) async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/users/by-username/$username'),
        headers: _headers(bearer: token),
      ),
    );
    return PublicUserProfile.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<PublicUserProfile> getUserProfile(String userId) async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/users/$userId/profile'),
        headers: _headers(bearer: token),
      ),
    );
    return PublicUserProfile.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<void> uploadBanner(String filePath, String fileName) async {
    Future<http.Response> send(String? token) async {
      final request = http.MultipartRequest(
        'PUT',
        _uri('/api/v1/users/me/banner'),
      );
      if (token != null) {
        request.headers['Authorization'] = 'Bearer $token';
      }
      request.files.add(
        await http.MultipartFile.fromPath('file', filePath, filename: fileName),
      );
      final streamed = await request.send();
      return http.Response.fromStream(streamed);
    }

    final res = await _sendAuthorized(send);
    await _decodeJsonOrThrow(res);
  }

  Future<void> deleteBanner() async {
    final res = await _sendAuthorized(
      (token) => _http.delete(
        _uri('/api/v1/users/me/banner'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<PrivacyPreferences> privacy() async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/users/me/privacy'),
        headers: _headers(bearer: token),
      ),
    );
    return PrivacyPreferences.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<PrivacyPreferences> updatePrivacy(Map<String, dynamic> patch) async {
    final res = await _sendAuthorized(
      (token) => _http.patch(
        _uri('/api/v1/users/me/privacy'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode(patch),
      ),
    );
    return PrivacyPreferences.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<NotificationPreferences> notificationPreferences() async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/users/me/notifications'),
        headers: _headers(bearer: token),
      ),
    );
    return NotificationPreferences.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<NotificationPreferences> updateNotificationPreferences(
    Map<String, dynamic> patch,
  ) async {
    final res = await _sendAuthorized(
      (token) => _http.patch(
        _uri('/api/v1/users/me/notifications'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode(patch),
      ),
    );
    return NotificationPreferences.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  // Social
  Future<List<FriendView>> friends() async {
    final res = await _sendAuthorized(
      (token) =>
          _http.get(_uri('/api/v1/friends'), headers: _headers(bearer: token)),
    );
    final data = await _decodeJsonOrThrow(res) as List<dynamic>;
    return data
        .map((e) => FriendView.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<({List<FriendRequestView> incoming, List<FriendRequestView> outgoing})>
  friendRequests() async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/friends/requests'),
        headers: _headers(bearer: token),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    final incoming = (data['incoming'] as List<dynamic>? ?? [])
        .map((e) => FriendRequestView.fromJson(e as Map<String, dynamic>))
        .toList();
    final outgoing = (data['outgoing'] as List<dynamic>? ?? [])
        .map((e) => FriendRequestView.fromJson(e as Map<String, dynamic>))
        .toList();
    return (incoming: incoming, outgoing: outgoing);
  }

  Future<List<UserSearchResult>> searchUsers(String query) async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/users/search', {'q': query, 'limit': '20'}),
        headers: _headers(bearer: token),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as List<dynamic>;
    return data
        .map((e) => UserSearchResult.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> sendFriendRequest(String targetUserId) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/friends/requests'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'targetUserId': targetUserId}),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<void> acceptRequest(String requestId) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/friends/requests/$requestId/accept'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<void> rejectRequest(String requestId) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/friends/requests/$requestId/reject'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<void> cancelRequest(String requestId) async {
    final res = await _sendAuthorized(
      (token) => _http.delete(
        _uri('/api/v1/friends/requests/$requestId'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<void> removeFriend(String userId) async {
    final res = await _sendAuthorized(
      (token) => _http.delete(
        _uri('/api/v1/friends/$userId'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<List<BlockedUserView>> blocks() async {
    final res = await _sendAuthorized(
      (token) =>
          _http.get(_uri('/api/v1/blocks'), headers: _headers(bearer: token)),
    );
    final data = await _decodeJsonOrThrow(res) as List<dynamic>;
    return data
        .map((e) => BlockedUserView.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> blockUser(String userId) async {
    final res = await _sendAuthorized(
      (token) => _http.put(
        _uri('/api/v1/blocks/$userId'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<void> unblockUser(String userId) async {
    final res = await _sendAuthorized(
      (token) => _http.delete(
        _uri('/api/v1/blocks/$userId'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  // WebSocket Ticket
  Future<String> mintWsTicket() async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/ws/ticket'),
        headers: _headers(bearer: token),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    return data['ticket'] as String;
  }

  // Conversations & Messaging
  Future<List<ConversationView>> conversations() async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/conversations'),
        headers: _headers(bearer: token),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as List<dynamic>;
    return data
        .map((e) => ConversationView.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<ConversationView> openDirect(String peerUserId) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/conversations/direct'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'peerUserId': peerUserId}),
      ),
    );
    return ConversationView.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<ConversationView> createGroup({
    required String title,
    required List<String> memberIds,
  }) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/conversations/groups'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'title': title, 'memberIds': memberIds}),
      ),
    );
    return ConversationView.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  static String extractInviteCode(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return '';
    final match = RegExp(r'/invite/([A-Za-z0-9_-]+)').firstMatch(trimmed);
    if (match != null) {
      return match.group(1)!;
    }
    return trimmed
        .split('?')
        .first
        .split('#')
        .first
        .replaceAll(RegExp(r'^/+|/+$'), '')
        .trim();
  }

  Future<ConversationView> joinInvite(String code) async {
    final normalized = extractInviteCode(code);
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/invites/$normalized/join'),
        headers: _headers(bearer: token),
      ),
    );
    return ConversationView.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<MessagePage> messages(
    String conversationId, {
    int? beforeSeq,
    int? afterSeq,
    String? updatedSince,
    int limit = 50,
  }) async {
    final query = <String, String>{
      'limit': limit.toString(),
      if (beforeSeq != null) 'beforeSeq': beforeSeq.toString(),
      if (afterSeq != null) 'afterSeq': afterSeq.toString(),
      'updatedSince': ?updatedSince,
    };
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/conversations/$conversationId/messages', query),
        headers: _headers(bearer: token),
      ),
    );
    return MessagePage.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<void> markRead(String conversationId, int lastReadSeq) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/conversations/$conversationId/read'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'lastReadSeq': lastReadSeq}),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<MessageView> editMessage(
    String conversationId,
    String messageId,
    String body, {
    EncryptedEnvelopePayload? envelope,
  }) async {
    final res = await _sendAuthorized(
      (token) => _http.patch(
        _uri('/api/v1/conversations/$conversationId/messages/$messageId'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode(
          envelope != null
              ? {'body': '', ...envelope.toJson()}
              : {'body': body},
        ),
      ),
    );
    return MessageView.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<PeerE2eeKeyView> registerE2eeKey(String publicKey) async {
    final res = await _sendAuthorized(
      (token) => _http.put(
        _uri('/api/v1/e2ee/keys'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'publicKey': publicKey}),
      ),
    );
    return PeerE2eeKeyView.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<PeerE2eeKeyView> getPeerE2eeKey(String peerUserId) async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/e2ee/users/$peerUserId/key'),
        headers: _headers(bearer: token),
      ),
    );
    return PeerE2eeKeyView.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<bool> setConversationE2ee(String conversationId, bool enabled) async {
    final res = await _sendAuthorized(
      (token) => _http.patch(
        _uri('/api/v1/conversations/$conversationId/e2ee'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'enabled': enabled}),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    return data['e2eeEnabled'] as bool? ?? enabled;
  }

  Future<void> deleteMessage(String conversationId, String messageId) async {
    final res = await _sendAuthorized(
      (token) => _http.delete(
        _uri('/api/v1/conversations/$conversationId/messages/$messageId'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<List<ReactionSummaryView>> toggleReaction(
    String conversationId,
    String messageId,
    String emoji,
  ) async {
    final res = await _sendAuthorized(
      (token) => _http.put(
        _uri(
          '/api/v1/conversations/$conversationId/messages/$messageId/reactions',
        ),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'emoji': emoji}),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    return (data['reactions'] as List<dynamic>? ?? [])
        .map((e) => ReactionSummaryView.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<bool> updateConversationNotifications(
    String conversationId,
    bool muted,
  ) async {
    final res = await _sendAuthorized(
      (token) => _http.patch(
        _uri('/api/v1/conversations/$conversationId/notifications'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'muted': muted}),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    return data['muted'] as bool? ?? muted;
  }

  Future<AttachmentView> uploadAttachment(
    String conversationId,
    String filePath,
    String fileName,
  ) async {
    Future<http.Response> send(String? token) async {
      final request = http.MultipartRequest(
        'POST',
        _uri('/api/v1/conversations/$conversationId/attachments'),
      );
      if (token != null) {
        request.headers['Authorization'] = 'Bearer $token';
      }
      request.files.add(
        await http.MultipartFile.fromPath('file', filePath, filename: fileName),
      );
      final streamed = await request.send();
      return http.Response.fromStream(streamed);
    }

    final res = await _sendAuthorized(send);
    return AttachmentView.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<void> uploadAvatar(String filePath, String fileName) async {
    Future<http.Response> send(String? token) async {
      final request = http.MultipartRequest(
        'PUT',
        _uri('/api/v1/users/me/avatar'),
      );
      if (token != null) {
        request.headers['Authorization'] = 'Bearer $token';
      }
      request.files.add(
        await http.MultipartFile.fromPath('file', filePath, filename: fileName),
      );
      final streamed = await request.send();
      return http.Response.fromStream(streamed);
    }

    final res = await _sendAuthorized(send);
    await _decodeJsonOrThrow(res);
  }

  Future<void> deleteAvatar() async {
    final res = await _sendAuthorized(
      (token) => _http.delete(
        _uri('/api/v1/users/me/avatar'),
        headers: _headers(bearer: token),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<List<GroupMemberView>> groupMembers(String conversationId) async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/conversations/$conversationId/members'),
        headers: _headers(bearer: token),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as List<dynamic>;
    return data
        .map((e) => GroupMemberView.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<List<GroupInviteView>> listInvites(String conversationId) async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/conversations/$conversationId/invites'),
        headers: _headers(bearer: token),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as List<dynamic>;
    return data
        .map((e) => GroupInviteView.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<GroupInviteView> createInvite(String conversationId) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/conversations/$conversationId/invites'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({}),
      ),
    );
    return GroupInviteView.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<void> leaveGroup(
    String conversationId, {
    bool dissolve = false,
  }) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/conversations/$conversationId/leave'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({'dissolve': dissolve}),
      ),
    );
    await _decodeJsonOrThrow(res);
  }

  Future<List<IceServerEntry>> getIceServers() async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/rtc/ice-servers'),
        headers: _headers(bearer: token),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    final host = Uri.tryParse(_serverUrl)?.host ?? '';
    return (data['iceServers'] as List<dynamic>? ?? []).map((e) {
      final entry = IceServerEntry.fromJson(e as Map<String, dynamic>);
      return IceServerEntry(
        urls: rewriteIceUrlsForHost(entry.urls, host),
        username: entry.username,
        credential: entry.credential,
      );
    }).toList();
  }

  Future<AiStatus> aiStatus() async {
    final res = await _sendAuthorized(
      (token) => _http.get(
        _uri('/api/v1/ai/status'),
        headers: _headers(bearer: token),
      ),
    );
    return AiStatus.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<AiTranslation> aiTranslate({
    required String conversationId,
    required String messageId,
    required String targetLanguage,
  }) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/ai/translate'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({
          'conversationId': conversationId,
          'messageId': messageId,
          'targetLanguage': targetLanguage,
        }),
      ),
    );
    return AiTranslation.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<AiSummary> aiSummarize({
    required String conversationId,
    int messageLimit = 30,
    String? language,
  }) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/ai/summarize'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({
          'conversationId': conversationId,
          'messageLimit': messageLimit,
          'language': ?language,
        }),
      ),
    );
    return AiSummary.fromJson(
      await _decodeJsonOrThrow(res) as Map<String, dynamic>,
    );
  }

  Future<String> aiAssist(List<AiAssistantTurn> messages) async {
    final res = await _sendAuthorized(
      (token) => _http.post(
        _uri('/api/v1/ai/assistant'),
        headers: _headers(jsonBody: true, bearer: token),
        body: jsonEncode({
          'messages': messages.map((m) => m.toJson()).toList(),
        }),
      ),
    );
    final data = await _decodeJsonOrThrow(res) as Map<String, dynamic>;
    return data['reply'] as String? ?? '';
  }

  void dispose() {
    _http.close();
  }
}
