class UserProfile {
  const UserProfile({
    required this.id,
    required this.username,
    required this.displayName,
    required this.hasAvatar,
    this.email,
    this.emailVerified = false,
    this.securityAlertsEnabled = true,
    this.bio,
    this.statusText,
    this.hasBanner = false,
    this.createdAt,
  });

  final String id;
  final String username;
  final String displayName;
  final bool hasAvatar;
  final String? email;
  final bool emailVerified;
  final bool securityAlertsEnabled;
  final String? bio;
  final String? statusText;
  final bool hasBanner;
  final String? createdAt;

  factory UserProfile.fromJson(Map<String, dynamic> json) => UserProfile(
    id: json['id'] as String,
    username: json['username'] as String,
    displayName: json['displayName'] as String? ?? json['username'] as String,
    hasAvatar: json['hasAvatar'] as bool? ?? false,
    email: json['email'] as String?,
    emailVerified: json['emailVerified'] as bool? ?? false,
    securityAlertsEnabled: json['securityAlertsEnabled'] as bool? ?? true,
    bio: json['bio'] as String?,
    statusText: json['statusText'] as String?,
    hasBanner: json['hasBanner'] as bool? ?? false,
    createdAt: json['createdAt'] as String?,
  );
}

class MutualGroupSummary {
  const MutualGroupSummary({
    required this.id,
    required this.title,
    required this.memberCount,
  });

  final String id;
  final String title;
  final int memberCount;

  factory MutualGroupSummary.fromJson(Map<String, dynamic> json) =>
      MutualGroupSummary(
        id: json['id'] as String,
        title: json['title'] as String? ?? 'Group',
        memberCount: (json['memberCount'] as num?)?.toInt() ?? 0,
      );
}

class PublicUserProfile {
  const PublicUserProfile({
    required this.id,
    required this.username,
    required this.displayName,
    this.bio,
    this.statusText,
    required this.hasAvatar,
    required this.hasBanner,
    this.createdAt,
    required this.self,
    required this.relationship,
    this.requestId,
    this.friendsSince,
    this.online = false,
    this.presenceStatus = 'offline',
    this.mutualFriends = const [],
    this.mutualFriendCount = 0,
    this.mutualGroups = const [],
    this.mutualGroupCount = 0,
  });

  final String id;
  final String username;
  final String displayName;
  final String? bio;
  final String? statusText;
  final bool hasAvatar;
  final bool hasBanner;
  final String? createdAt;
  final bool self;
  final String relationship;
  final String? requestId;
  final String? friendsSince;
  final bool online;
  final String presenceStatus;
  final List<UserSummary> mutualFriends;
  final int mutualFriendCount;
  final List<MutualGroupSummary> mutualGroups;
  final int mutualGroupCount;

  factory PublicUserProfile.fromJson(Map<String, dynamic> json) =>
      PublicUserProfile(
        id: json['id'] as String,
        username: json['username'] as String,
        displayName:
            json['displayName'] as String? ?? json['username'] as String,
        bio: json['bio'] as String?,
        statusText: json['statusText'] as String?,
        hasAvatar: json['hasAvatar'] as bool? ?? false,
        hasBanner: json['hasBanner'] as bool? ?? false,
        createdAt: json['createdAt'] as String?,
        self: json['self'] as bool? ?? false,
        relationship: json['relationship'] as String? ?? 'none',
        requestId: json['requestId'] as String?,
        friendsSince: json['friendsSince'] as String?,
        online: json['online'] as bool? ?? false,
        presenceStatus: json['presenceStatus'] as String? ?? 'offline',
        mutualFriends: (json['mutualFriends'] as List<dynamic>? ?? [])
            .map((e) => UserSummary.fromJson(e as Map<String, dynamic>))
            .toList(),
        mutualFriendCount: (json['mutualFriendCount'] as num?)?.toInt() ?? 0,
        mutualGroups: (json['mutualGroups'] as List<dynamic>? ?? [])
            .map((e) => MutualGroupSummary.fromJson(e as Map<String, dynamic>))
            .toList(),
        mutualGroupCount: (json['mutualGroupCount'] as num?)?.toInt() ?? 0,
      );
}

class UserSummary {
  const UserSummary({
    required this.id,
    required this.username,
    required this.displayName,
    required this.hasAvatar,
  });

  final String id;
  final String username;
  final String displayName;
  final bool hasAvatar;

  factory UserSummary.fromJson(Map<String, dynamic> json) => UserSummary(
    id: json['id'] as String,
    username: json['username'] as String,
    displayName: json['displayName'] as String? ?? json['username'] as String,
    hasAvatar: json['hasAvatar'] as bool? ?? false,
  );
}

class SessionInfo {
  const SessionInfo({
    required this.id,
    required this.clientType,
    required this.createdAt,
    required this.lastRefreshedAt,
    required this.expiresAt,
    required this.current,
    this.deviceName,
    this.platform = 'unknown',
    this.ipAddress,
    this.lastSeenAt,
  });

  final String id;
  final String clientType;
  final String createdAt;
  final String lastRefreshedAt;
  final String expiresAt;
  final bool current;
  final String? deviceName;
  final String platform;
  final String? ipAddress;
  final String? lastSeenAt;

  factory SessionInfo.fromJson(Map<String, dynamic> json) => SessionInfo(
    id: json['id'] as String,
    clientType: json['clientType'] as String? ?? 'native',
    createdAt: json['createdAt'] as String? ?? '',
    lastRefreshedAt: json['lastRefreshedAt'] as String? ?? '',
    expiresAt: json['expiresAt'] as String? ?? '',
    current: json['current'] as bool? ?? false,
    deviceName: json['deviceName'] as String?,
    platform: json['platform'] as String? ?? 'unknown',
    ipAddress: json['ipAddress'] as String?,
    lastSeenAt: json['lastSeenAt'] as String?,
  );
}

class PrivacyPreferences {
  const PrivacyPreferences({
    required this.discoverable,
    required this.allowFriendRequests,
    required this.showOnlineStatus,
    required this.showReadReceipts,
    this.showTypingIndicators = true,
    this.avatarVisibility = 'friends',
    this.callPermission = 'friends',
    this.groupInvitePermission = 'friends',
    this.aiEnabled = false,
    this.aiTranslationEnabled = false,
    this.aiSummarizationEnabled = false,
    this.aiAssistantEnabled = false,
    this.aiConsentUpdatedAt,
  });

  final bool discoverable;
  final bool allowFriendRequests;
  final bool showOnlineStatus;
  final bool showReadReceipts;
  final bool showTypingIndicators;
  final String avatarVisibility;
  final String callPermission;
  final String groupInvitePermission;
  final bool aiEnabled;
  final bool aiTranslationEnabled;
  final bool aiSummarizationEnabled;
  final bool aiAssistantEnabled;
  final String? aiConsentUpdatedAt;

  factory PrivacyPreferences.fromJson(Map<String, dynamic> json) =>
      PrivacyPreferences(
        discoverable: json['discoverable'] as bool? ?? true,
        allowFriendRequests: json['allowFriendRequests'] as bool? ?? true,
        showOnlineStatus: json['showOnlineStatus'] as bool? ?? true,
        showReadReceipts: json['showReadReceipts'] as bool? ?? true,
        showTypingIndicators: json['showTypingIndicators'] as bool? ?? true,
        avatarVisibility: json['avatarVisibility'] as String? ?? 'friends',
        callPermission: json['callPermission'] as String? ?? 'friends',
        groupInvitePermission:
            json['groupInvitePermission'] as String? ?? 'friends',
        aiEnabled: json['aiEnabled'] as bool? ?? false,
        aiTranslationEnabled: json['aiTranslationEnabled'] as bool? ?? false,
        aiSummarizationEnabled: json['aiSummarizationEnabled'] as bool? ?? false,
        aiAssistantEnabled: json['aiAssistantEnabled'] as bool? ?? false,
        aiConsentUpdatedAt: json['aiConsentUpdatedAt'] as String?,
      );

  PrivacyPreferences copyWith({
    bool? discoverable,
    bool? allowFriendRequests,
    bool? showOnlineStatus,
    bool? showReadReceipts,
    bool? showTypingIndicators,
    String? avatarVisibility,
    String? callPermission,
    String? groupInvitePermission,
    bool? aiEnabled,
    bool? aiTranslationEnabled,
    bool? aiSummarizationEnabled,
    bool? aiAssistantEnabled,
    String? aiConsentUpdatedAt,
  }) => PrivacyPreferences(
    discoverable: discoverable ?? this.discoverable,
    allowFriendRequests: allowFriendRequests ?? this.allowFriendRequests,
    showOnlineStatus: showOnlineStatus ?? this.showOnlineStatus,
    showReadReceipts: showReadReceipts ?? this.showReadReceipts,
    showTypingIndicators: showTypingIndicators ?? this.showTypingIndicators,
    avatarVisibility: avatarVisibility ?? this.avatarVisibility,
    callPermission: callPermission ?? this.callPermission,
    groupInvitePermission: groupInvitePermission ?? this.groupInvitePermission,
    aiEnabled: aiEnabled ?? this.aiEnabled,
    aiTranslationEnabled: aiTranslationEnabled ?? this.aiTranslationEnabled,
    aiSummarizationEnabled:
        aiSummarizationEnabled ?? this.aiSummarizationEnabled,
    aiAssistantEnabled: aiAssistantEnabled ?? this.aiAssistantEnabled,
    aiConsentUpdatedAt: aiConsentUpdatedAt ?? this.aiConsentUpdatedAt,
  );
}

class NotificationPreferences {
  const NotificationPreferences({
    required this.messagesEnabled,
    required this.friendRequestsEnabled,
    required this.callsEnabled,
    required this.soundEnabled,
    required this.showPreview,
  });

  final bool messagesEnabled;
  final bool friendRequestsEnabled;
  final bool callsEnabled;
  final bool soundEnabled;
  final bool showPreview;

  static const defaults = NotificationPreferences(
    messagesEnabled: true,
    friendRequestsEnabled: true,
    callsEnabled: true,
    soundEnabled: true,
    showPreview: true,
  );

  factory NotificationPreferences.fromJson(Map<String, dynamic> json) =>
      NotificationPreferences(
        messagesEnabled: json['messagesEnabled'] as bool? ?? true,
        friendRequestsEnabled: json['friendRequestsEnabled'] as bool? ?? true,
        callsEnabled: json['callsEnabled'] as bool? ?? true,
        soundEnabled: json['soundEnabled'] as bool? ?? true,
        showPreview: json['showPreview'] as bool? ?? true,
      );

  NotificationPreferences copyWith({
    bool? messagesEnabled,
    bool? friendRequestsEnabled,
    bool? callsEnabled,
    bool? soundEnabled,
    bool? showPreview,
  }) => NotificationPreferences(
    messagesEnabled: messagesEnabled ?? this.messagesEnabled,
    friendRequestsEnabled: friendRequestsEnabled ?? this.friendRequestsEnabled,
    callsEnabled: callsEnabled ?? this.callsEnabled,
    soundEnabled: soundEnabled ?? this.soundEnabled,
    showPreview: showPreview ?? this.showPreview,
  );
}

class FriendView {
  const FriendView({
    required this.id,
    required this.username,
    required this.displayName,
    required this.hasAvatar,
    required this.online,
    required this.presenceStatus,
  });

  final String id;
  final String username;
  final String displayName;
  final bool hasAvatar;
  final bool online;
  final String presenceStatus;

  factory FriendView.fromJson(Map<String, dynamic> json) => FriendView(
    id: json['id'] as String,
    username: json['username'] as String,
    displayName: json['displayName'] as String? ?? json['username'] as String,
    hasAvatar: json['hasAvatar'] as bool? ?? false,
    online: json['online'] as bool? ?? false,
    presenceStatus:
        json['presenceStatus'] as String? ??
        ((json['online'] as bool? ?? false) ? 'online' : 'offline'),
  );

  FriendView copyWith({bool? online, String? presenceStatus}) => FriendView(
    id: id,
    username: username,
    displayName: displayName,
    hasAvatar: hasAvatar,
    online: online ?? this.online,
    presenceStatus: presenceStatus ?? this.presenceStatus,
  );
}

class FriendRequestView {
  const FriendRequestView({
    required this.id,
    required this.peer,
    required this.createdAt,
  });

  final String id;
  final UserSummary peer;
  final String createdAt;

  factory FriendRequestView.fromJson(Map<String, dynamic> json) =>
      FriendRequestView(
        id: json['id'] as String,
        peer: UserSummary.fromJson(json['peer'] as Map<String, dynamic>),
        createdAt: json['createdAt'] as String? ?? '',
      );
}

class UserSearchResult {
  const UserSearchResult({
    required this.id,
    required this.username,
    required this.displayName,
    required this.hasAvatar,
    required this.relationship,
    this.requestId,
  });

  final String id;
  final String username;
  final String displayName;
  final bool hasAvatar;
  final String relationship;
  final String? requestId;

  factory UserSearchResult.fromJson(Map<String, dynamic> json) =>
      UserSearchResult(
        id: json['id'] as String,
        username: json['username'] as String,
        displayName:
            json['displayName'] as String? ?? json['username'] as String,
        hasAvatar: json['hasAvatar'] as bool? ?? false,
        relationship: json['relationship'] as String? ?? 'none',
        requestId: json['requestId'] as String?,
      );
}

class BlockedUserView {
  const BlockedUserView({
    required this.id,
    required this.username,
    required this.displayName,
    required this.hasAvatar,
    required this.blockedAt,
  });

  final String id;
  final String username;
  final String displayName;
  final bool hasAvatar;
  final String blockedAt;

  factory BlockedUserView.fromJson(Map<String, dynamic> json) =>
      BlockedUserView(
        id: json['id'] as String,
        username: json['username'] as String,
        displayName:
            json['displayName'] as String? ?? json['username'] as String,
        hasAvatar: json['hasAvatar'] as bool? ?? false,
        blockedAt: json['blockedAt'] as String? ?? '',
      );
}

class AttachmentView {
  const AttachmentView({
    required this.id,
    required this.filename,
    required this.contentType,
    required this.sizeBytes,
    required this.image,
    this.width,
    this.height,
  });

  final String id;
  final String filename;
  final String contentType;
  final int sizeBytes;
  final bool image;
  final int? width;
  final int? height;

  factory AttachmentView.fromJson(Map<String, dynamic> json) => AttachmentView(
    id: json['id'] as String,
    filename: json['filename'] as String? ?? 'file',
    contentType: json['contentType'] as String? ?? 'application/octet-stream',
    sizeBytes: (json['sizeBytes'] as num?)?.toInt() ?? 0,
    image: json['image'] as bool? ?? false,
    width: (json['width'] as num?)?.toInt(),
    height: (json['height'] as num?)?.toInt(),
  );
}

class CallSummaryView {
  const CallSummaryView({
    required this.id,
    required this.mediaType,
    required this.status,
    this.endReason,
    this.durationSeconds,
    required this.callerId,
    required this.createdAt,
    this.endedAt,
  });

  final String id;
  final String mediaType;
  final String status;
  final String? endReason;
  final int? durationSeconds;
  final String callerId;
  final String createdAt;
  final String? endedAt;

  factory CallSummaryView.fromJson(Map<String, dynamic> json) =>
      CallSummaryView(
        id: json['id'] as String,
        mediaType: json['mediaType'] as String? ?? 'audio',
        status: json['status'] as String? ?? 'ended',
        endReason: json['endReason'] as String?,
        durationSeconds: (json['durationSeconds'] as num?)?.toInt(),
        callerId: json['callerId'] as String? ?? '',
        createdAt: json['createdAt'] as String? ?? '',
        endedAt: json['endedAt'] as String?,
      );
}

class ReplyPreviewView {
  const ReplyPreviewView({
    required this.id,
    required this.senderId,
    this.senderUsername,
    this.senderDisplayName,
    required this.body,
    this.deletedAt,
    this.hasAttachments = false,
    this.kind = 'text',
    this.encryptionVersion = 0,
  });

  final String id;
  final String senderId;
  final String? senderUsername;
  final String? senderDisplayName;
  final String body;
  final String? deletedAt;
  final bool hasAttachments;
  final String kind;
  final int encryptionVersion;

  factory ReplyPreviewView.fromJson(Map<String, dynamic> json) =>
      ReplyPreviewView(
        id: json['id'] as String,
        senderId: json['senderId'] as String,
        senderUsername: json['senderUsername'] as String?,
        senderDisplayName: json['senderDisplayName'] as String?,
        body: json['body'] as String? ?? '',
        deletedAt: json['deletedAt'] as String?,
        hasAttachments: json['hasAttachments'] as bool? ?? false,
        kind: json['kind'] as String? ?? 'text',
        encryptionVersion: (json['encryptionVersion'] as num?)?.toInt() ?? 0,
      );
}

class ReactionSummaryView {
  const ReactionSummaryView({required this.emoji, required this.userIds});

  final String emoji;
  final List<String> userIds;

  factory ReactionSummaryView.fromJson(Map<String, dynamic> json) =>
      ReactionSummaryView(
        emoji: json['emoji'] as String,
        userIds: (json['userIds'] as List<dynamic>? ?? [])
            .map((e) => e as String)
            .toList(),
      );
}

class MessageView {
  const MessageView({
    required this.id,
    required this.conversationId,
    this.seq,
    required this.senderId,
    this.senderUsername,
    this.senderDisplayName,
    required this.clientMessageId,
    required this.body,
    required this.createdAt,
    this.editedAt,
    this.deletedAt,
    this.attachments = const [],
    this.kind = 'text',
    this.call,
    this.replyTo,
    this.reactions = const [],
    this.encryptionVersion = 0,
    this.ciphertext,
    this.nonce,
    this.senderKeyId,
    this.recipientKeyId,
    this.decryptionFailed = false,
    this.status = 'sent',
  });

  final String id;
  final String conversationId;
  final int? seq;
  final String senderId;
  final String? senderUsername;
  final String? senderDisplayName;
  final String clientMessageId;
  final String body;
  final String createdAt;
  final String? editedAt;
  final String? deletedAt;
  final List<AttachmentView> attachments;
  final String kind;
  final CallSummaryView? call;
  final ReplyPreviewView? replyTo;
  final List<ReactionSummaryView> reactions;
  final int encryptionVersion;
  final String? ciphertext;
  final String? nonce;
  final String? senderKeyId;
  final String? recipientKeyId;
  final bool decryptionFailed;
  final String status;

  factory MessageView.fromJson(Map<String, dynamic> json) => MessageView(
    id: json['id'] as String,
    conversationId: json['conversationId'] as String,
    seq: (json['seq'] as num?)?.toInt(),
    senderId: json['senderId'] as String,
    senderUsername: json['senderUsername'] as String?,
    senderDisplayName: json['senderDisplayName'] as String?,
    clientMessageId: json['clientMessageId'] as String,
    body: json['body'] as String? ?? '',
    createdAt: json['createdAt'] as String? ?? '',
    editedAt: json['editedAt'] as String?,
    deletedAt: json['deletedAt'] as String?,
    attachments: (json['attachments'] as List<dynamic>? ?? [])
        .map((e) => AttachmentView.fromJson(e as Map<String, dynamic>))
        .toList(),
    kind: json['kind'] as String? ?? 'text',
    call: json['call'] != null
        ? CallSummaryView.fromJson(json['call'] as Map<String, dynamic>)
        : null,
    replyTo: json['replyTo'] != null
        ? ReplyPreviewView.fromJson(json['replyTo'] as Map<String, dynamic>)
        : null,
    reactions: (json['reactions'] as List<dynamic>? ?? [])
        .map((e) => ReactionSummaryView.fromJson(e as Map<String, dynamic>))
        .toList(),
    encryptionVersion: (json['encryptionVersion'] as num?)?.toInt() ?? 0,
    ciphertext: json['ciphertext'] as String?,
    nonce: json['nonce'] as String?,
    senderKeyId: json['senderKeyId'] as String?,
    recipientKeyId: json['recipientKeyId'] as String?,
    status: 'sent',
  );

  MessageView copyWith({
    String? body,
    String? editedAt,
    String? deletedAt,
    List<AttachmentView>? attachments,
    List<ReactionSummaryView>? reactions,
    bool? decryptionFailed,
    String? status,
  }) => MessageView(
    id: id,
    conversationId: conversationId,
    seq: seq,
    senderId: senderId,
    senderUsername: senderUsername,
    senderDisplayName: senderDisplayName,
    clientMessageId: clientMessageId,
    body: body ?? this.body,
    createdAt: createdAt,
    editedAt: editedAt ?? this.editedAt,
    deletedAt: deletedAt ?? this.deletedAt,
    attachments: attachments ?? this.attachments,
    kind: kind,
    call: call,
    replyTo: replyTo,
    reactions: reactions ?? this.reactions,
    encryptionVersion: encryptionVersion,
    ciphertext: ciphertext,
    nonce: nonce,
    senderKeyId: senderKeyId,
    recipientKeyId: recipientKeyId,
    decryptionFailed: decryptionFailed ?? this.decryptionFailed,
    status: status ?? this.status,
  );
}

class ConversationView {
  const ConversationView({
    required this.id,
    required this.kind,
    this.peer,
    this.title,
    this.myRole,
    this.memberCount = 0,
    required this.canSend,
    this.lastMessage,
    required this.unreadCount,
    required this.lastSeq,
    required this.myLastReadSeq,
    required this.peerLastDeliveredSeq,
    required this.peerLastReadSeq,
    required this.muted,
    this.e2eeEnabled = false,
    required this.updatedAt,
  });

  final String id;
  final String kind;
  final FriendView? peer;
  final String? title;
  final String? myRole;
  final int memberCount;
  final bool canSend;
  final MessageView? lastMessage;
  final int unreadCount;
  final int lastSeq;
  final int myLastReadSeq;
  final int peerLastDeliveredSeq;
  final int peerLastReadSeq;
  final bool muted;
  final bool e2eeEnabled;
  final String updatedAt;

  String get displayTitle =>
      kind == 'group' ? (title ?? 'Group') : (peer?.displayName ?? 'Direct');

  factory ConversationView.fromJson(Map<String, dynamic> json) =>
      ConversationView(
        id: json['id'] as String,
        kind: json['kind'] as String? ?? 'direct',
        peer: json['peer'] != null
            ? FriendView.fromJson(json['peer'] as Map<String, dynamic>)
            : null,
        title: json['title'] as String?,
        myRole: json['myRole'] as String?,
        memberCount: (json['memberCount'] as num?)?.toInt() ?? 0,
        canSend: json['canSend'] as bool? ?? true,
        lastMessage: json['lastMessage'] != null
            ? MessageView.fromJson(json['lastMessage'] as Map<String, dynamic>)
            : null,
        unreadCount: (json['unreadCount'] as num?)?.toInt() ?? 0,
        lastSeq: (json['lastSeq'] as num?)?.toInt() ?? 0,
        myLastReadSeq: (json['myLastReadSeq'] as num?)?.toInt() ?? 0,
        peerLastDeliveredSeq:
            (json['peerLastDeliveredSeq'] as num?)?.toInt() ?? 0,
        peerLastReadSeq: (json['peerLastReadSeq'] as num?)?.toInt() ?? 0,
        muted: json['muted'] as bool? ?? false,
        e2eeEnabled: json['e2eeEnabled'] as bool? ?? false,
        updatedAt: json['updatedAt'] as String? ?? '',
      );

  ConversationView copyWith({
    FriendView? peer,
    MessageView? lastMessage,
    int? unreadCount,
    int? lastSeq,
    int? myLastReadSeq,
    int? peerLastDeliveredSeq,
    int? peerLastReadSeq,
    bool? muted,
    bool? e2eeEnabled,
    String? updatedAt,
  }) => ConversationView(
    id: id,
    kind: kind,
    peer: peer ?? this.peer,
    title: title,
    myRole: myRole,
    memberCount: memberCount,
    canSend: canSend,
    lastMessage: lastMessage ?? this.lastMessage,
    unreadCount: unreadCount ?? this.unreadCount,
    lastSeq: lastSeq ?? this.lastSeq,
    myLastReadSeq: myLastReadSeq ?? this.myLastReadSeq,
    peerLastDeliveredSeq: peerLastDeliveredSeq ?? this.peerLastDeliveredSeq,
    peerLastReadSeq: peerLastReadSeq ?? this.peerLastReadSeq,
    muted: muted ?? this.muted,
    e2eeEnabled: e2eeEnabled ?? this.e2eeEnabled,
    updatedAt: updatedAt ?? this.updatedAt,
  );
}

class MessagePage {
  const MessagePage({required this.messages, required this.hasMore});

  final List<MessageView> messages;
  final bool hasMore;

  factory MessagePage.fromJson(Map<String, dynamic> json) => MessagePage(
    messages: (json['messages'] as List<dynamic>? ?? [])
        .map((e) => MessageView.fromJson(e as Map<String, dynamic>))
        .toList(),
    hasMore: json['hasMore'] as bool? ?? false,
  );
}

class GroupMemberView {
  const GroupMemberView({
    required this.userId,
    required this.username,
    required this.displayName,
    required this.hasAvatar,
    required this.role,
    required this.joinedAt,
    required this.lastReadSeq,
    required this.online,
    required this.presenceStatus,
  });

  final String userId;
  final String username;
  final String displayName;
  final bool hasAvatar;
  final String role;
  final String joinedAt;
  final int lastReadSeq;
  final bool online;
  final String presenceStatus;

  factory GroupMemberView.fromJson(Map<String, dynamic> json) =>
      GroupMemberView(
        userId: json['userId'] as String,
        username: json['username'] as String? ?? '',
        displayName:
            json['displayName'] as String? ?? json['username'] as String? ?? '',
        hasAvatar: json['hasAvatar'] as bool? ?? false,
        role: json['role'] as String? ?? 'member',
        joinedAt: json['joinedAt'] as String? ?? '',
        lastReadSeq: (json['lastReadSeq'] as num?)?.toInt() ?? 0,
        online: json['online'] as bool? ?? false,
        presenceStatus:
            json['presenceStatus'] as String? ??
            ((json['online'] as bool? ?? false) ? 'online' : 'offline'),
      );
}

class GroupInviteView {
  const GroupInviteView({
    required this.id,
    required this.code,
    required this.createdBy,
    required this.expiresAt,
    this.maxUses,
    required this.useCount,
    required this.createdAt,
  });

  final String id;
  final String code;
  final String createdBy;
  final String expiresAt;
  final int? maxUses;
  final int useCount;
  final String createdAt;

  factory GroupInviteView.fromJson(Map<String, dynamic> json) =>
      GroupInviteView(
        id: json['id'] as String,
        code: json['code'] as String,
        createdBy: json['createdBy'] as String? ?? '',
        expiresAt: json['expiresAt'] as String? ?? '',
        maxUses: (json['maxUses'] as num?)?.toInt(),
        useCount: (json['useCount'] as num?)?.toInt() ?? 0,
        createdAt: json['createdAt'] as String? ?? '',
      );
}

class IceServerEntry {
  const IceServerEntry({
    required this.urls,
    this.username,
    this.credential,
  });

  final List<String> urls;
  final String? username;
  final String? credential;

  factory IceServerEntry.fromJson(Map<String, dynamic> json) => IceServerEntry(
    urls: (json['urls'] as List<dynamic>? ?? [])
        .map((e) => e as String)
        .toList(),
    username: json['username'] as String?,
    credential: json['credential'] as String?,
  );

  Map<String, dynamic> toRtcMap() => {
    'urls': urls,
    'username': ?username,
    'credential': ?credential,
  };
}

class AiStatus {
  const AiStatus({
    required this.available,
    required this.providerMode,
    required this.model,
    required this.consentEnabled,
    required this.translationEnabled,
    required this.summarizationEnabled,
    required this.assistantEnabled,
  });

  final bool available;
  final String providerMode;
  final String model;
  final bool consentEnabled;
  final bool translationEnabled;
  final bool summarizationEnabled;
  final bool assistantEnabled;

  factory AiStatus.fromJson(Map<String, dynamic> json) => AiStatus(
    available: json['available'] as bool? ?? false,
    providerMode: json['providerMode'] as String? ?? 'local',
    model: json['model'] as String? ?? '',
    consentEnabled: json['consentEnabled'] as bool? ?? false,
    translationEnabled: json['translationEnabled'] as bool? ?? false,
    summarizationEnabled: json['summarizationEnabled'] as bool? ?? false,
    assistantEnabled: json['assistantEnabled'] as bool? ?? false,
  );
}

class AiTranslation {
  const AiTranslation({
    required this.messageId,
    required this.targetLanguage,
    required this.translatedText,
    required this.model,
  });

  final String messageId;
  final String targetLanguage;
  final String translatedText;
  final String model;

  factory AiTranslation.fromJson(Map<String, dynamic> json) => AiTranslation(
    messageId: json['messageId'] as String? ?? '',
    targetLanguage: json['targetLanguage'] as String? ?? '',
    translatedText: json['translatedText'] as String? ?? '',
    model: json['model'] as String? ?? '',
  );
}

class AiSummary {
  const AiSummary({
    required this.conversationId,
    required this.messageCount,
    required this.summary,
    required this.model,
  });

  final String conversationId;
  final int messageCount;
  final String summary;
  final String model;

  factory AiSummary.fromJson(Map<String, dynamic> json) => AiSummary(
    conversationId: json['conversationId'] as String? ?? '',
    messageCount: (json['messageCount'] as num?)?.toInt() ?? 0,
    summary: json['summary'] as String? ?? '',
    model: json['model'] as String? ?? '',
  );
}

class AiAssistantTurn {
  const AiAssistantTurn({required this.role, required this.content});

  final String role;
  final String content;

  Map<String, dynamic> toJson() => {'role': role, 'content': content};
}
