import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../core/e2ee_service.dart';
import '../core/notification_service.dart';
import '../core/secure_store.dart';
import '../core/veil_api_client.dart';
import '../core/ws_client.dart';
import '../models/veil_models.dart';
import 'call_controller.dart';

enum AuthState { restoring, signedIn, signedOut }

class VeilController extends ChangeNotifier {
  VeilController({
    KeyValueStore? store,
    VeilApiClient? api,
    MobileNotificationService? notifications,
    bool autoRestore = true,
  }) : _store = store ?? const FlutterSecureKeyValueStore(),
       notifications = notifications ?? MobileNotificationService() {
    _api =
        api ??
        VeilApiClient(
          serverUrl: VeilApiClient.defaultServerUrl(),
          onRefresh: _refreshAccessToken,
        );
    _ws = WsClient(
      mintTicket: _api.mintWsTicket,
      buildWsUrl: _api.buildWsUrl,
      onSessionRevoked: () async => (await _refreshAccessToken()) != null,
      onConnectionChanged: (connected) {
        if (wsConnected == connected) return;
        wsConnected = connected;
        notifyListeners();
      },
    );
    _wsSub = _ws.events.listen(_handleWsEvent);
    call = CallController(
      fetchIceServers: _api.getIceServers,
      sendWs: _ws.send,
    );
    e2ee = E2eeService(store: _store, api: _api);
    if (autoRestore) {
      unawaited(restore());
    } else {
      authState = AuthState.signedOut;
    }
  }

  final KeyValueStore _store;
  final MobileNotificationService notifications;
  late final VeilApiClient _api;
  late final WsClient _ws;
  late final CallController call;
  late final E2eeService e2ee;
  late final StreamSubscription<WsEnvelope> _wsSub;
  final _uuid = const Uuid();
  bool _disposed = false;

  AuthState authState = AuthState.restoring;
  String? currentSessionId;
  UserProfile? profile;
  PrivacyPreferences? privacy;
  AiStatus? aiStatus;
  NotificationPreferences notificationPrefs = NotificationPreferences.defaults;
  List<SessionInfo> sessions = [];
  String? lastRealtimeError;

  List<ConversationView> conversations = [];
  Map<String, List<MessageView>> messagesByConversation = {};
  Map<String, bool> hasMoreByConversation = {};
  Map<String, Set<String>> typingByConversation = {};
  String? activeConversationId;

  List<FriendView> friends = [];
  List<FriendRequestView> incomingRequests = [];
  List<FriendRequestView> outgoingRequests = [];
  List<BlockedUserView> blockedUsers = [];

  bool loadingConversations = false;
  bool loadingMessages = false;
  bool wsConnected = false;
  bool appInForeground = true;
  ThemeMode themeMode = ThemeMode.system;
  String accentName = 'graphite';
  String localeCode = 'en';
  int avatarVersion = 0;
  bool _initialHelloSeen = false;
  String? _lastSyncedAt;
  Future<String?>? _refreshing;

  String get serverUrl => _api.serverUrl;
  String? get accessToken => _api.accessToken;
  String avatarUrl(String userId) =>
      _api.avatarUrl(userId, version: avatarVersion);
  String myAvatarUrl() => _api.myAvatarUrl(version: avatarVersion);
  String myBannerUrl() => _api.myBannerUrl(version: avatarVersion);
  String userBannerUrl(String userId) =>
      _api.userBannerUrl(userId, version: avatarVersion);
  String attachmentUrl(String attachmentId) => _api.attachmentUrl(attachmentId);
  int get totalUnreadCount =>
      conversations.fold(0, (sum, c) => sum + c.unreadCount);
  int get pendingRequestCount => incomingRequests.length;

  Future<void> restore() async {
    authState = AuthState.restoring;
    notifyListeners();
    final savedUrl = await _store.read(StoreKeys.serverUrl);
    if (savedUrl != null && savedUrl.trim().isNotEmpty) {
      _api.serverUrl = savedUrl;
    }
    final savedTheme = await _store.read(StoreKeys.themeMode);
    if (savedTheme != null) {
      themeMode = switch (savedTheme) {
        'light' => ThemeMode.light,
        'dark' => ThemeMode.dark,
        _ => ThemeMode.system,
      };
    }
    final savedAccent = await _store.read(StoreKeys.accent);
    if (savedAccent != null && savedAccent.isNotEmpty) {
      accentName = savedAccent;
    }
    final savedLocale = await _store.read(StoreKeys.locale);
    if (savedLocale == 'vi') {
      localeCode = 'vi';
    } else if (savedLocale == 'en') {
      localeCode = 'en';
    }
    final refreshToken = await _store.read(StoreKeys.refreshToken);
    if (refreshToken == null || refreshToken.isEmpty) {
      authState = AuthState.signedOut;
      notifyListeners();
      return;
    }
    final token = await _refreshAccessToken();
    if (token != null) {
      authState = AuthState.signedIn;
      notifyListeners();
      await _onSignedIn();
    } else {
      authState = AuthState.signedOut;
      notifyListeners();
    }
  }

  Future<void> setServerUrl(String url) async {
    final normalized = VeilApiClient.normalizeServerUrl(url);
    _api.serverUrl = normalized;
    await _store.write(StoreKeys.serverUrl, normalized);
    notifyListeners();
  }

  void setAppInForeground(bool value) {
    appInForeground = value;
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    themeMode = mode;
    notifyListeners();
    await _store.write(StoreKeys.themeMode, mode.name);
  }

  Future<void> setAccent(String accent) async {
    accentName = accent;
    notifyListeners();
    await _store.write(StoreKeys.accent, accent);
  }

  Future<void> setLocale(String code) async {
    if (code != 'en' && code != 'vi') return;
    localeCode = code;
    notifyListeners();
    await _store.write(StoreKeys.locale, code);
  }

  Future<void> login(String username, String password) async {
    final tokens = await _api.loginNative(username, password);
    await _store.write(StoreKeys.refreshToken, tokens.refreshToken);
    _api.accessToken = tokens.accessToken;
    currentSessionId = tokens.sessionId;
    authState = AuthState.signedIn;
    notifyListeners();
    await _onSignedIn();
  }

  Future<UserProfile> register(
    String username,
    String password,
    String displayName, {
    String? email,
  }) {
    return _api.register(username, password, displayName, email: email);
  }

  Future<void> forgotPassword(String email) => _api.forgotPassword(email);

  Future<void> resetPassword(String email, String code, String newPassword) =>
      _api.resetPassword(email, code, newPassword);

  Future<void> logout() async {
    _ws.disconnect();
    final refreshToken = await _store.read(StoreKeys.refreshToken);
    if (refreshToken != null) {
      try {
        await _api.logoutNative(refreshToken);
      } catch (_) {
        // Clear local state even if backend is unreachable.
      }
    }
    await _clearSession();
  }

  Future<String?> _refreshAccessToken() {
    _refreshing ??= _performRefresh().whenComplete(() {
      _refreshing = null;
    });
    return _refreshing!;
  }

  Future<String?> _performRefresh() async {
    final refreshToken = await _store.read(StoreKeys.refreshToken);
    if (refreshToken == null || refreshToken.isEmpty) {
      return null;
    }
    try {
      final tokens = await _api.refreshNative(refreshToken);
      await _store.write(StoreKeys.refreshToken, tokens.refreshToken);
      _api.accessToken = tokens.accessToken;
      currentSessionId = tokens.sessionId;
      return tokens.accessToken;
    } catch (_) {
      await _clearSession();
      return null;
    }
  }

  Future<void> _clearSession() async {
    call.reset();
    notifications.clearAvatarCache();
    unawaited(notifications.dismissAll());
    _ws.disconnect();
    await _store.delete(StoreKeys.refreshToken);
    _api.accessToken = null;
    currentSessionId = null;
    profile = null;
    privacy = null;
    notificationPrefs = NotificationPreferences.defaults;
    sessions = [];
    conversations = [];
    messagesByConversation = {};
    hasMoreByConversation = {};
    typingByConversation = {};
    activeConversationId = null;
    friends = [];
    incomingRequests = [];
    outgoingRequests = [];
    blockedUsers = [];
    _initialHelloSeen = false;
    _lastSyncedAt = null;
    authState = AuthState.signedOut;
    notifyListeners();
  }

  Future<void> _onSignedIn() async {
    unawaited(notifications.initialize());
    unawaited(_ws.connect());
    await Future.wait([
      refreshProfile(),
      loadConversations(),
      refreshSocial(),
      refreshPrivacy(),
      refreshAiStatus(),
      refreshNotificationPrefs(),
      refreshSessions(),
    ]);
  }

  Future<void> refreshProfile() async {
    try {
      profile = await _api.profile();
      notifyListeners();
    } catch (_) {}
  }

  Future<void> updateProfile({
    String? username,
    String? displayName,
    String? bio,
    String? statusText,
  }) async {
    profile = await _api.updateProfile(
      username: username,
      displayName: displayName,
      bio: bio,
      statusText: statusText,
    );
    notifyListeners();
  }

  Future<PublicUserProfile> getUserProfileByUsername(String username) =>
      _api.getUserProfileByUsername(username);

  Future<PublicUserProfile> getUserProfile(String userId) =>
      _api.getUserProfile(userId);

  Future<void> uploadBanner(String filePath, String fileName) async {
    await _api.uploadBanner(filePath, fileName);
    avatarVersion++;
    await refreshProfile();
  }

  Future<void> deleteBanner() async {
    await _api.deleteBanner();
    avatarVersion++;
    await refreshProfile();
  }

  Future<void> setEmail(String email) async {
    profile = await _api.setEmail(email);
    notifyListeners();
  }

  Future<void> removeEmail() async {
    profile = await _api.removeEmail();
    notifyListeners();
  }

  Future<void> resendEmailCode() => _api.resendEmailCode();

  Future<void> verifyEmail(String code) async {
    profile = await _api.verifyEmail(code);
    notifyListeners();
  }

  Future<void> setSecurityAlerts(bool enabled) async {
    profile = await _api.setSecurityAlerts(enabled);
    notifyListeners();
  }

  Future<void> uploadAvatar(String filePath, String fileName) async {
    await _api.uploadAvatar(filePath, fileName);
    avatarVersion++;
    await refreshProfile();
  }

  Future<void> deleteAvatar() async {
    await _api.deleteAvatar();
    avatarVersion++;
    await refreshProfile();
  }

  Future<List<GroupMemberView>> groupMembers(String conversationId) =>
      _api.groupMembers(conversationId);

  Future<List<GroupInviteView>> listInvites(String conversationId) =>
      _api.listInvites(conversationId);

  Future<GroupInviteView> createInvite(String conversationId) =>
      _api.createInvite(conversationId);

  Future<void> leaveGroup(
    String conversationId, {
    bool dissolve = false,
  }) async {
    await _api.leaveGroup(conversationId, dissolve: dissolve);
    if (activeConversationId == conversationId) {
      activeConversationId = null;
    }
    await loadConversations();
  }

  Future<void> refreshPrivacy() async {
    try {
      privacy = await _api.privacy();
      notifyListeners();
    } catch (_) {}
  }

  Future<void> refreshAiStatus() async {
    try {
      aiStatus = await _api.aiStatus();
      notifyListeners();
    } catch (_) {}
  }

  Future<AiTranslation> translateMessage(
    String conversationId,
    String messageId,
    String targetLanguage,
  ) {
    return _api.aiTranslate(
      conversationId: conversationId,
      messageId: messageId,
      targetLanguage: targetLanguage,
    );
  }

  Future<AiSummary> summarizeConversation(
    String conversationId, {
    int messageLimit = 30,
    String? language,
  }) {
    return _api.aiSummarize(
      conversationId: conversationId,
      messageLimit: messageLimit,
      language: language,
    );
  }

  Future<String> askAssistant(List<AiAssistantTurn> turns) {
    return _api.aiAssist(turns);
  }

  Future<void> updatePrivacy(Map<String, dynamic> patch) async {
    final prev = privacy;
    if (prev != null) {
      privacy = prev.copyWith(
        discoverable: patch['discoverable'] as bool?,
        allowFriendRequests: patch['allowFriendRequests'] as bool?,
        showOnlineStatus: patch['showOnlineStatus'] as bool?,
        showReadReceipts: patch['showReadReceipts'] as bool?,
        showTypingIndicators: patch['showTypingIndicators'] as bool?,
        avatarVisibility: patch['avatarVisibility'] as String?,
        callPermission: patch['callPermission'] as String?,
        groupInvitePermission: patch['groupInvitePermission'] as String?,
        aiEnabled: patch['aiEnabled'] as bool?,
        aiTranslationEnabled: patch['aiTranslationEnabled'] as bool?,
        aiSummarizationEnabled: patch['aiSummarizationEnabled'] as bool?,
        aiAssistantEnabled: patch['aiAssistantEnabled'] as bool?,
      );
      notifyListeners();
    }
    try {
      privacy = await _api.updatePrivacy(patch);
      notifyListeners();
      unawaited(refreshAiStatus());
    } catch (_) {
      privacy = prev;
      notifyListeners();
      rethrow;
    }
  }

  Future<void> refreshNotificationPrefs() async {
    try {
      notificationPrefs = await _api.notificationPreferences();
      notifyListeners();
    } catch (_) {}
  }

  Future<void> updateNotificationPrefs(Map<String, dynamic> patch) async {
    final prev = notificationPrefs;
    notificationPrefs = prev.copyWith(
      messagesEnabled: patch['messagesEnabled'] as bool?,
      friendRequestsEnabled: patch['friendRequestsEnabled'] as bool?,
      callsEnabled: patch['callsEnabled'] as bool?,
      soundEnabled: patch['soundEnabled'] as bool?,
      showPreview: patch['showPreview'] as bool?,
    );
    notifyListeners();
    try {
      notificationPrefs = await _api.updateNotificationPreferences(patch);
      notifyListeners();
    } catch (_) {
      notificationPrefs = prev;
      notifyListeners();
      rethrow;
    }
  }

  Future<void> refreshSessions() async {
    try {
      sessions = await _api.sessions();
      notifyListeners();
    } catch (_) {}
  }

  Future<void> revokeSession(String sessionId) async {
    await _api.revokeSession(sessionId);
    await refreshSessions();
  }

  Future<int> revokeOtherSessions() async {
    final count = await _api.revokeOtherSessions();
    await refreshSessions();
    return count;
  }

  Future<void> changePassword(
    String currentPassword,
    String newPassword,
  ) async {
    await _api.changePassword(currentPassword, newPassword);
    await refreshSessions();
  }

  void clearRealtimeError() {
    if (lastRealtimeError != null) {
      lastRealtimeError = null;
      notifyListeners();
    }
  }

  Future<void> loadConversations() async {
    loadingConversations = true;
    notifyListeners();
    try {
      conversations = await _api.conversations();
    } catch (_) {
      // Keep existing list on transient failure.
    } finally {
      loadingConversations = false;
      notifyListeners();
    }
  }

  Future<ConversationView> openDirect(String peerUserId) async {
    final conv = await _api.openDirect(peerUserId);
    _upsertConversation(conv);
    return conv;
  }

  Future<ConversationView> createGroup(
    String title,
    List<String> memberIds,
  ) async {
    final conv = await _api.createGroup(title: title, memberIds: memberIds);
    _upsertConversation(conv);
    return conv;
  }

  Future<ConversationView> joinInvite(String code) async {
    final conv = await _api.joinInvite(code);
    _upsertConversation(conv);
    return conv;
  }

  Future<void> openConversation(String conversationId) async {
    activeConversationId = conversationId;
    unawaited(notifications.dismissConversation(conversationId));
    notifyListeners();
    if (!messagesByConversation.containsKey(conversationId)) {
      await loadLatestMessages(conversationId);
    } else {
      final conv = _findConversation(conversationId);
      if (conv != null && conv.unreadCount > 0) {
        markRead(conversationId, conv.lastSeq);
      }
    }
  }

  void closeConversation(String conversationId) {
    if (activeConversationId == conversationId) {
      activeConversationId = null;
      Future.microtask(() {
        if (!_disposed) {
          notifyListeners();
        }
      });
    }
  }

  Future<void> loadLatestMessages(String conversationId) async {
    loadingMessages = true;
    notifyListeners();
    try {
      final page = await _api.messages(conversationId, limit: 50);
      final decrypted = await _decryptBatch(conversationId, page.messages);
      _mergeMessages(conversationId, decrypted);
      hasMoreByConversation[conversationId] = page.hasMore;
      if (page.messages.isNotEmpty && page.messages.last.seq != null) {
        markRead(conversationId, page.messages.last.seq!);
      }
    } finally {
      loadingMessages = false;
      notifyListeners();
    }
  }

  Future<void> loadOlderMessages(String conversationId) async {
    final existing = messagesByConversation[conversationId] ?? [];
    int? firstSeq;
    for (final m in existing) {
      if (m.seq != null) {
        firstSeq = m.seq;
        break;
      }
    }
    if (firstSeq == null) return;
    loadingMessages = true;
    notifyListeners();
    try {
      final page = await _api.messages(
        conversationId,
        beforeSeq: firstSeq,
        limit: 50,
      );
      final decrypted = await _decryptBatch(conversationId, page.messages);
      _mergeMessages(conversationId, decrypted);
      hasMoreByConversation[conversationId] = page.hasMore;
    } finally {
      loadingMessages = false;
      notifyListeners();
    }
  }

  Future<AttachmentView> uploadAttachment(
    String conversationId,
    String filePath,
    String fileName,
  ) {
    return _api.uploadAttachment(conversationId, filePath, fileName);
  }

  void sendMessage(
    String conversationId,
    String rawBody, {
    List<AttachmentView> attachments = const [],
    ReplyPreviewView? replyTo,
  }) {
    final body = rawBody.trim();
    if (body.isEmpty && attachments.isEmpty) return;
    final clientMessageId = _uuid.v4();
    final optimistic = MessageView(
      id: clientMessageId,
      conversationId: conversationId,
      senderId: profile?.id ?? 'me',
      clientMessageId: clientMessageId,
      body: body,
      createdAt: DateTime.now().toUtc().toIso8601String(),
      attachments: attachments,
      replyTo: replyTo,
      status: 'sending',
    );
    _mergeMessages(conversationId, [optimistic]);
    notifyListeners();

    final conv = conversations.where((c) => c.id == conversationId).firstOrNull;
    final myId = profile?.id;
    if (conv != null &&
        conv.kind == 'direct' &&
        conv.e2eeEnabled &&
        conv.peer != null &&
        myId != null &&
        body.isNotEmpty) {
      unawaited(
        e2ee
            .encryptForDirect(
              userId: myId,
              conversationId: conversationId,
              peerUserId: conv.peer!.id,
              clientMessageId: clientMessageId,
              plaintext: body,
            )
            .then((envelope) {
              final sent = _ws.send('message.send', {
                'conversationId': conversationId,
                'clientMessageId': clientMessageId,
                'body': '',
                'attachmentIds': attachments.map((a) => a.id).toList(),
                'replyToMessageId': replyTo?.id,
                ...envelope.toJson(),
              });
              if (!sent) {
                _updateMessageStatus(conversationId, clientMessageId, 'failed');
              }
            })
            .catchError((_) {
              _updateMessageStatus(conversationId, clientMessageId, 'failed');
            }),
      );
      return;
    }

    final sent = _ws.send('message.send', {
      'conversationId': conversationId,
      'clientMessageId': clientMessageId,
      'body': body,
      'attachmentIds': attachments.map((a) => a.id).toList(),
      'replyToMessageId': replyTo?.id,
    });
    if (!sent) {
      _updateMessageStatus(conversationId, clientMessageId, 'failed');
    }
  }

  void notifyTyping(String conversationId) {
    _ws.send('typing.start', {'conversationId': conversationId});
  }

  Future<void> editMessage(
    String conversationId,
    String messageId,
    String body,
  ) async {
    final conv = conversations.where((c) => c.id == conversationId).firstOrNull;
    final existing = (messagesByConversation[conversationId] ?? [])
        .where((m) => m.id == messageId)
        .firstOrNull;
    final myId = profile?.id;
    if (conv != null &&
        conv.kind == 'direct' &&
        conv.e2eeEnabled &&
        conv.peer != null &&
        existing != null &&
        myId != null) {
      final envelope = await e2ee.encryptForDirect(
        userId: myId,
        conversationId: conversationId,
        peerUserId: conv.peer!.id,
        clientMessageId: existing.clientMessageId,
        plaintext: body,
      );
      final updated = await _api.editMessage(
        conversationId,
        messageId,
        '',
        envelope: envelope,
      );
      _reconcileMessage(
        updated.copyWith(body: body, decryptionFailed: false),
        bumpConversation: false,
      );
      notifyListeners();
      return;
    }
    final updated = await _api.editMessage(conversationId, messageId, body);
    _reconcileMessage(updated, bumpConversation: false);
    notifyListeners();
  }

  Future<bool> toggleConversationE2ee(String conversationId) async {
    final conv = conversations.where((c) => c.id == conversationId).firstOrNull;
    final next = !(conv?.e2eeEnabled ?? false);
    final myId = profile?.id;
    if (next && myId != null) {
      await e2ee.ensureRegistered(myId);
    }
    final enabled = await _api.setConversationE2ee(conversationId, next);
    conversations = conversations
        .map(
          (c) => c.id == conversationId ? c.copyWith(e2eeEnabled: enabled) : c,
        )
        .toList();
    notifyListeners();
    return enabled;
  }

  Future<String?> safetyNumberFor(String peerUserId) async {
    final myId = profile?.id;
    if (myId == null) return null;
    return e2ee.safetyNumberFor(myId, peerUserId);
  }

  Future<List<MessageView>> _decryptBatch(
    String conversationId,
    List<MessageView> items,
  ) async {
    final conv = conversations.where((c) => c.id == conversationId).firstOrNull;
    final peerId = conv?.peer?.id;
    if (peerId == null) return items;
    return Future.wait(
      items.map(
        (m) => m.encryptionVersion == 1
            ? _decryptView(m, peerId)
            : Future.value(m),
      ),
    );
  }

  Future<MessageView> _decryptView(MessageView msg, String peerUserId) async {
    final myId = profile?.id;
    if (myId == null ||
        msg.encryptionVersion != 1 ||
        msg.ciphertext == null ||
        msg.nonce == null ||
        msg.deletedAt != null) {
      return msg;
    }
    final plaintext = await e2ee.decryptEnvelope(
      userId: myId,
      conversationId: msg.conversationId,
      peerUserId: peerUserId,
      clientMessageId: msg.clientMessageId,
      ciphertext: msg.ciphertext!,
      nonce: msg.nonce!,
      senderKeyId: msg.senderKeyId,
      recipientKeyId: msg.recipientKeyId,
    );
    if (plaintext == null) {
      return msg.copyWith(body: '', decryptionFailed: true);
    }
    return msg.copyWith(body: plaintext, decryptionFailed: false);
  }

  Future<void> deleteMessage(String conversationId, String messageId) async {
    await _api.deleteMessage(conversationId, messageId);
    _applyMessageDeleted(
      conversationId,
      messageId,
      DateTime.now().toUtc().toIso8601String(),
    );
    notifyListeners();
  }

  void toggleReaction(String conversationId, String messageId, String emoji) {
    final me = profile?.id;
    if (me != null) {
      final list = messagesByConversation[conversationId];
      if (list != null) {
        messagesByConversation[conversationId] = list.map((m) {
          if (m.id != messageId) return m;
          final current = m.reactions;
          final idx = current.indexWhere((r) => r.emoji == emoji);
          List<ReactionSummaryView> next;
          if (idx == -1) {
            next = [
              ...current,
              ReactionSummaryView(emoji: emoji, userIds: [me]),
            ];
          } else {
            final target = current[idx];
            final nextUsers = target.userIds.contains(me)
                ? target.userIds.where((id) => id != me).toList()
                : [...target.userIds, me];
            next = nextUsers.isEmpty
                ? current.where((r) => r.emoji != emoji).toList()
                : current
                      .map(
                        (r) => r.emoji == emoji
                            ? ReactionSummaryView(
                                emoji: emoji,
                                userIds: nextUsers,
                              )
                            : r,
                      )
                      .toList();
          }
          return m.copyWith(reactions: next);
        }).toList();
        notifyListeners();
      }
    }
    if (!_ws.send('message.react', {
      'conversationId': conversationId,
      'messageId': messageId,
      'emoji': emoji,
    })) {
      unawaited(
        _api
            .toggleReaction(conversationId, messageId, emoji)
            .then((reactions) {
              _applyReactionsUpdated(conversationId, messageId, reactions);
              notifyListeners();
            })
            .catchError((_) {}),
      );
    }
  }

  Future<void> toggleMute(String conversationId) async {
    final conv = _findConversation(conversationId);
    if (conv == null) return;
    final nextMuted = !conv.muted;
    _applyMuted(conversationId, nextMuted);
    notifyListeners();
    try {
      final persisted = await _api.updateConversationNotifications(
        conversationId,
        nextMuted,
      );
      _applyMuted(conversationId, persisted);
      notifyListeners();
    } catch (_) {
      _applyMuted(conversationId, conv.muted);
      notifyListeners();
    }
  }

  void markRead(String conversationId, int seq) {
    if (seq <= 0) return;
    unawaited(notifications.dismissConversation(conversationId));
    conversations = conversations.map((c) {
      if (c.id != conversationId) return c;
      final nextRead = seq > c.lastSeq ? c.lastSeq : seq;
      final read = nextRead > c.myLastReadSeq ? nextRead : c.myLastReadSeq;
      return c.copyWith(
        myLastReadSeq: read,
        unreadCount: (c.lastSeq - read).clamp(0, c.lastSeq),
      );
    }).toList();
    notifyListeners();
    if (!_ws.send('receipt.read', {
      'conversationId': conversationId,
      'seq': seq,
    })) {
      unawaited(_api.markRead(conversationId, seq).catchError((_) {}));
    }
  }

  // Social
  Future<void> refreshSocial() async {
    try {
      final results = await Future.wait([
        _api.friends(),
        _api.friendRequests(),
        _api.blocks(),
      ]);
      friends = results[0] as List<FriendView>;
      final reqs =
          results[1]
              as ({
                List<FriendRequestView> incoming,
                List<FriendRequestView> outgoing,
              });
      incomingRequests = reqs.incoming;
      outgoingRequests = reqs.outgoing;
      blockedUsers = results[2] as List<BlockedUserView>;
      notifyListeners();
    } catch (_) {}
  }

  Future<List<UserSearchResult>> searchUsers(String query) =>
      _api.searchUsers(query);

  Future<void> sendFriendRequest(String userId) async {
    await _api.sendFriendRequest(userId);
    await refreshSocial();
  }

  Future<void> acceptRequest(String requestId) async {
    await _api.acceptRequest(requestId);
    await Future.wait([refreshSocial(), loadConversations()]);
  }

  Future<void> rejectRequest(String requestId) async {
    await _api.rejectRequest(requestId);
    await refreshSocial();
  }

  Future<void> cancelRequest(String requestId) async {
    await _api.cancelRequest(requestId);
    await refreshSocial();
  }

  Future<void> removeFriend(String userId) async {
    await _api.removeFriend(userId);
    await Future.wait([refreshSocial(), loadConversations()]);
  }

  Future<void> blockUser(String userId) async {
    await _api.blockUser(userId);
    await Future.wait([refreshSocial(), loadConversations()]);
  }

  Future<void> unblockUser(String userId) async {
    await _api.unblockUser(userId);
    await refreshSocial();
  }

  // WebSocket event routing
  void _handleWsEvent(WsEnvelope event) {
    call.handleWsEvent(event);
    final payload = event.payload;
    switch (event.type) {
      case 'hello':
        final helloTs = event.ts ?? DateTime.now().toUtc().toIso8601String();
        if (profile?.id != null) {
          unawaited(
            e2ee
                .ensureRegistered(profile!.id)
                .catchError(
                  (_) => const StoredE2eeKey(
                    seedB64: '',
                    publicKeyB64: '',
                    fingerprint: '',
                  ),
                ),
          );
        }
        if (_initialHelloSeen) {
          unawaited(_syncAfterReconnect(helloTs));
        } else {
          _lastSyncedAt = helloTs;
        }
        _initialHelloSeen = true;
      case 'message.ack':
        if (payload is Map<String, dynamic> && payload['message'] != null) {
          final msg = MessageView.fromJson(
            payload['message'] as Map<String, dynamic>,
          );
          _reconcileMessage(msg, bumpConversation: true);
          notifyListeners();
        }
      case 'message.new':
        if (payload is Map<String, dynamic> && payload['message'] != null) {
          final msg = MessageView.fromJson(
            payload['message'] as Map<String, dynamic>,
          );
          final conv = _findConversation(msg.conversationId);
          if (msg.encryptionVersion == 1 && conv?.peer != null) {
            unawaited(
              _decryptView(msg, conv!.peer!.id).then((decrypted) {
                _reconcileMessage(decrypted, bumpConversation: true);
                notifyListeners();
              }),
            );
          } else {
            _reconcileMessage(msg, bumpConversation: true);
          }
          if (msg.senderId != profile?.id && msg.seq != null) {
            _ws.send('receipt.delivered', {
              'conversationId': msg.conversationId,
              'seq': msg.seq,
            });
            if (activeConversationId == msg.conversationId) {
              markRead(msg.conversationId, msg.seq!);
            }
          }
          if (msg.kind != 'call') {
            unawaited(
              notifications.notifyMessage(
                message: msg,
                conversation: _findConversation(msg.conversationId),
                prefs: notificationPrefs,
                currentUserId: profile?.id,
                isActiveConversation:
                    activeConversationId == msg.conversationId,
                appInForeground: appInForeground,
                localeCode: localeCode,
                avatarUrl: avatarUrl(msg.senderId),
                accessToken: accessToken,
                currentUserName: profile?.displayName,
              ),
            );
          }
          notifyListeners();
        }
      case 'message.updated':
        if (payload is Map<String, dynamic> && payload['message'] != null) {
          final msg = MessageView.fromJson(
            payload['message'] as Map<String, dynamic>,
          );
          final conv = _findConversation(msg.conversationId);
          if (msg.encryptionVersion == 1 && conv?.peer != null) {
            unawaited(
              _decryptView(msg, conv!.peer!.id).then((decrypted) {
                _reconcileMessage(decrypted, bumpConversation: false);
                notifyListeners();
              }),
            );
          } else {
            _reconcileMessage(msg, bumpConversation: false);
            notifyListeners();
          }
        }
      case 'message.deleted':
        if (payload is Map<String, dynamic>) {
          final convId = payload['conversationId'] as String?;
          final msgId = payload['messageId'] as String?;
          final deletedAt = payload['deletedAt'] as String?;
          if (convId != null && msgId != null && deletedAt != null) {
            _applyMessageDeleted(convId, msgId, deletedAt);
            notifyListeners();
          }
        }
      case 'message.reactions.updated':
        if (payload is Map<String, dynamic>) {
          final convId = payload['conversationId'] as String?;
          final msgId = payload['messageId'] as String?;
          final list = payload['reactions'] as List<dynamic>?;
          if (convId != null && msgId != null && list != null) {
            final reactions = list
                .map(
                  (e) =>
                      ReactionSummaryView.fromJson(e as Map<String, dynamic>),
                )
                .toList();
            _applyReactionsUpdated(convId, msgId, reactions);
            notifyListeners();
          }
        }
      case 'typing.update':
        if (payload is Map<String, dynamic>) {
          final convId = payload['conversationId'] as String?;
          final userId = payload['userId'] as String?;
          final typing = payload['typing'] as bool? ?? false;
          if (convId != null && userId != null && userId != profile?.id) {
            final set = {...(typingByConversation[convId] ?? <String>{})};
            if (typing) {
              set.add(userId);
            } else {
              set.remove(userId);
            }
            typingByConversation[convId] = set;
            notifyListeners();
          }
        }
      case 'receipt.update':
        if (payload is Map<String, dynamic>) {
          final convId = payload['conversationId'] as String?;
          final userId = payload['userId'] as String?;
          final delivered = (payload['deliveredSeq'] as num?)?.toInt() ?? 0;
          final readSeq = (payload['readSeq'] as num?)?.toInt();
          if (convId != null && userId != null) {
            final isMe = userId == profile?.id;
            conversations = conversations.map((c) {
              if (c.id != convId) return c;
              if (isMe) {
                final nextRead = readSeq != null && readSeq > c.myLastReadSeq
                    ? readSeq
                    : c.myLastReadSeq;
                return c.copyWith(
                  myLastReadSeq: nextRead,
                  unreadCount: (c.lastSeq - nextRead).clamp(0, c.lastSeq),
                );
              }
              return c.copyWith(
                peerLastDeliveredSeq: delivered > c.peerLastDeliveredSeq
                    ? delivered
                    : c.peerLastDeliveredSeq,
                peerLastReadSeq: readSeq != null && readSeq > c.peerLastReadSeq
                    ? readSeq
                    : c.peerLastReadSeq,
              );
            }).toList();
            notifyListeners();
          }
        }
      case 'presence.update':
        if (payload is Map<String, dynamic>) {
          final userId = payload['userId'] as String?;
          final online = payload['online'] as bool? ?? false;
          final status =
              payload['status'] as String? ?? (online ? 'online' : 'offline');
          if (userId != null) {
            friends = friends
                .map(
                  (f) => f.id == userId
                      ? f.copyWith(online: online, presenceStatus: status)
                      : f,
                )
                .toList();
            conversations = conversations
                .map(
                  (c) => c.peer?.id == userId
                      ? c.copyWith(
                          peer: c.peer!.copyWith(
                            online: online,
                            presenceStatus: status,
                          ),
                        )
                      : c,
                )
                .toList();
            notifyListeners();
          }
        }
      case 'conversation.created':
      case 'group.updated':
      case 'group.member.joined':
      case 'group.member.removed':
      case 'group.member.role_updated':
      case 'group.dissolved':
        unawaited(loadConversations());
      case 'conversation.e2ee.updated':
        if (payload is Map<String, dynamic>) {
          final convId = payload['conversationId'] as String?;
          final enabled = payload['e2eeEnabled'] as bool?;
          if (convId != null && enabled != null) {
            conversations = conversations
                .map(
                  (c) => c.id == convId ? c.copyWith(e2eeEnabled: enabled) : c,
                )
                .toList();
            notifyListeners();
          }
        }
      case 'conversation.notification.updated':
        if (payload is Map<String, dynamic>) {
          final convId = payload['conversationId'] as String?;
          final muted = payload['muted'] as bool?;
          if (convId != null && muted != null) {
            _applyMuted(convId, muted);
            notifyListeners();
          }
        }
      case 'preferences.updated':
        if (payload is Map<String, dynamic>) {
          final scope = payload['scope'] as String?;
          if (scope == 'notifications') {
            unawaited(refreshNotificationPrefs());
          } else if (scope == 'privacy') {
            unawaited(refreshPrivacy());
          }
        }
      case 'profile.updated':
        avatarVersion++;
        unawaited(refreshProfile());
      case 'social.friend_request.received':
        if (payload is Map<String, dynamic>) {
          final peerMap = payload['peer'] ?? payload['from'];
          final senderName = peerMap is Map<String, dynamic>
              ? (peerMap['displayName'] as String? ??
                    peerMap['username'] as String? ??
                    'Veil')
              : 'Veil';
          final senderId = peerMap is Map<String, dynamic>
              ? peerMap['id'] as String?
              : null;
          unawaited(
            notifications.notifyFriendRequest(
              senderName: senderName,
              prefs: notificationPrefs,
              localeCode: localeCode,
              avatarUrl: senderId != null ? avatarUrl(senderId) : null,
              accessToken: accessToken,
            ),
          );
        }
        unawaited(refreshSocial());
        unawaited(loadConversations());
      case 'call.incoming':
        if (!appInForeground && payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          final caller = payload['caller'] as Map<String, dynamic>?;
          if (callId != null && caller != null) {
            final callerName =
                caller['displayName'] as String? ??
                caller['username'] as String? ??
                'Veil';
            final callerId = caller['id'] as String?;
            final mediaType = payload['mediaType'] == 'video'
                ? 'video'
                : 'audio';
            unawaited(
              notifications.notifyIncomingCall(
                callId: callId,
                callerName: callerName,
                mediaType: mediaType,
                prefs: notificationPrefs,
                localeCode: localeCode,
                avatarUrl: callerId != null ? avatarUrl(callerId) : null,
                accessToken: accessToken,
              ),
            );
          }
        }
      case 'call.accepted':
      case 'call.answered_elsewhere':
      case 'call.ended':
        if (payload is Map<String, dynamic>) {
          final callId = payload['callId'] as String?;
          if (callId != null) {
            unawaited(notifications.dismissCall(callId));
          }
        }
      case 'social.friend_request.sent':
      case 'social.friend_request.accepted':
      case 'social.friend_request.rejected':
      case 'social.friend_request.cancelled':
      case 'social.friend.removed':
        unawaited(refreshSocial());
        unawaited(loadConversations());
      case 'error':
        if (payload is Map<String, dynamic>) {
          final code = payload['code'] as String?;
          final detail = payload['detail'] as String?;
          if (code == 'rate_limited' || detail != null) {
            lastRealtimeError =
                detail ?? 'Too many requests. Please slow down.';
            notifyListeners();
          }
        }
      case 'social.relationship.updated':
        unawaited(refreshSocial());
        unawaited(loadConversations());
    }
  }

  Future<void> _syncAfterReconnect(String nextSyncAt) async {
    final prev = _lastSyncedAt;
    await Future.wait([
      loadConversations(),
      refreshSocial(),
      refreshPrivacy(),
      refreshAiStatus(),
      refreshNotificationPrefs(),
    ]);
    for (final convId in messagesByConversation.keys.toList()) {
      try {
        if (prev != null) {
          final parsed = DateTime.tryParse(prev);
          final cursor = parsed != null
              ? parsed
                    .toUtc()
                    .subtract(const Duration(seconds: 1))
                    .toIso8601String()
              : prev;
          final page = await _api.messages(
            convId,
            updatedSince: cursor,
            limit: 100,
          );
          if (page.messages.isNotEmpty) {
            _mergeMessages(convId, page.messages);
          }
        }
      } catch (_) {}
    }
    _lastSyncedAt = nextSyncAt;
    notifyListeners();
  }

  void _reconcileMessage(
    MessageView message, {
    required bool bumpConversation,
  }) {
    final convId = message.conversationId;
    if (messagesByConversation.containsKey(convId) ||
        activeConversationId == convId) {
      _mergeMessages(convId, [message]);
    }
    final exists = conversations.any((c) => c.id == convId);
    if (!exists) {
      unawaited(loadConversations());
      return;
    }
    conversations = conversations.map((c) {
      if (c.id != convId) return c;
      if (!bumpConversation) {
        return c.lastMessage?.id == message.id
            ? c.copyWith(lastMessage: message)
            : c;
      }
      final nextSeq = message.seq != null && message.seq! > c.lastSeq
          ? message.seq!
          : c.lastSeq;
      final isMine = message.senderId == profile?.id;
      final nextRead =
          isMine && message.seq != null && message.seq! > c.myLastReadSeq
          ? message.seq!
          : c.myLastReadSeq;
      return c.copyWith(
        lastMessage: message,
        lastSeq: nextSeq,
        myLastReadSeq: nextRead,
        unreadCount: (nextSeq - nextRead).clamp(0, nextSeq),
        updatedAt: message.createdAt,
      );
    }).toList();
    if (bumpConversation) {
      conversations.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
    }
  }

  void _mergeMessages(String conversationId, List<MessageView> incoming) {
    final byKey = <String, MessageView>{};
    for (final m in messagesByConversation[conversationId] ?? <MessageView>[]) {
      byKey['${m.senderId}:${m.clientMessageId}'] = m;
    }
    for (final m in incoming) {
      byKey['${m.senderId}:${m.clientMessageId}'] = m;
    }
    final sorted = byKey.values.toList()
      ..sort((a, b) {
        if (a.seq != null && b.seq != null) return a.seq!.compareTo(b.seq!);
        if (a.seq != null) return -1;
        if (b.seq != null) return 1;
        return a.createdAt.compareTo(b.createdAt);
      });
    messagesByConversation[conversationId] = sorted;
  }

  void _updateMessageStatus(
    String conversationId,
    String clientMessageId,
    String status,
  ) {
    final list = messagesByConversation[conversationId];
    if (list == null) return;
    messagesByConversation[conversationId] = list
        .map(
          (m) => m.clientMessageId == clientMessageId
              ? m.copyWith(status: status)
              : m,
        )
        .toList();
    notifyListeners();
  }

  void _applyMessageDeleted(
    String conversationId,
    String messageId,
    String deletedAt,
  ) {
    final list = messagesByConversation[conversationId];
    if (list != null) {
      messagesByConversation[conversationId] = list
          .map(
            (m) => m.id == messageId
                ? m.copyWith(
                    body: '',
                    deletedAt: deletedAt,
                    attachments: const [],
                    reactions: const [],
                  )
                : m,
          )
          .toList();
    }
    conversations = conversations
        .map(
          (c) => c.id == conversationId && c.lastMessage?.id == messageId
              ? c.copyWith(
                  lastMessage: c.lastMessage!.copyWith(
                    body: '',
                    deletedAt: deletedAt,
                    attachments: const [],
                    reactions: const [],
                  ),
                )
              : c,
        )
        .toList();
  }

  void _applyReactionsUpdated(
    String conversationId,
    String messageId,
    List<ReactionSummaryView> reactions,
  ) {
    final list = messagesByConversation[conversationId];
    if (list == null) return;
    messagesByConversation[conversationId] = list
        .map((m) => m.id == messageId ? m.copyWith(reactions: reactions) : m)
        .toList();
  }

  void _applyMuted(String conversationId, bool muted) {
    conversations = conversations
        .map((c) => c.id == conversationId ? c.copyWith(muted: muted) : c)
        .toList();
  }

  void _upsertConversation(ConversationView conv) {
    final rest = conversations.where((c) => c.id != conv.id).toList();
    conversations = [conv, ...rest]
      ..sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
    notifyListeners();
  }

  ConversationView? _findConversation(String id) {
    for (final c in conversations) {
      if (c.id == id) return c;
    }
    return null;
  }

  @override
  void dispose() {
    _disposed = true;
    call.dispose();
    _wsSub.cancel();
    _ws.dispose();
    _api.dispose();
    super.dispose();
  }
}
