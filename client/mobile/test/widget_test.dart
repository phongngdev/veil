import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:veil/core/notification_service.dart';
import 'package:veil/core/secure_store.dart';
import 'package:veil/core/veil_api_client.dart';
import 'package:veil/core/ws_client.dart';
import 'package:veil/main.dart';
import 'package:veil/models/veil_models.dart';
import 'package:veil/state/call_controller.dart';
import 'package:veil/state/veil_controller.dart';
import 'package:veil/widgets/veil_logo.dart';

void main() {
  testWidgets('renders AuthScreen when signed out and toggles mode & server URL', (
    tester,
  ) async {
    final controller = VeilController(
      store: MemoryKeyValueStore(),
      autoRestore: false,
    );
    addTearDown(controller.dispose);

    await tester.pumpWidget(VeilApp(controller: controller));
    expect(find.text('Sign in to Veil'), findsOneWidget);

    await tester.tap(find.text('Server URL'));
    await tester.pump();
    expect(find.text('Backend Server URL'), findsOneWidget);

    await tester.ensureVisible(find.text('Create an account'));
    await tester.pump();
    await tester.tap(find.text('Create an account'));
    await tester.pump();
    expect(find.text('Create your account'), findsOneWidget);
    expect(find.text('Display name'), findsOneWidget);
  });

  test('parses M6 MessageView with replyTo, reactions, and ConversationView.muted', () {
    final conv = ConversationView.fromJson({
      'id': 'conv-1',
      'kind': 'direct',
      'canSend': true,
      'unreadCount': 2,
      'lastSeq': 5,
      'myLastReadSeq': 3,
      'peerLastDeliveredSeq': 4,
      'peerLastReadSeq': 2,
      'muted': true,
      'updatedAt': '2026-12-23T00:00:00Z',
    });
    expect(conv.muted, isTrue);

    final msg = MessageView.fromJson({
      'id': 'msg-2',
      'conversationId': 'conv-1',
      'seq': 2,
      'senderId': 'bob',
      'clientMessageId': 'c2',
      'body': 'Nice!',
      'createdAt': '2026-12-23T00:00:01Z',
      'replyTo': {
        'id': 'msg-1',
        'senderId': 'alice',
        'senderDisplayName': 'Alice',
        'body': 'Hello',
        'hasAttachments': false,
        'kind': 'text',
      },
      'reactions': [
        {
          'emoji': '👍',
          'userIds': ['alice', 'bob'],
        },
      ],
    });
    expect(msg.replyTo?.senderDisplayName, 'Alice');
    expect(msg.replyTo?.body, 'Hello');
    expect(msg.reactions.single.emoji, '👍');
    expect(msg.reactions.single.userIds.length, 2);

    final prefs = NotificationPreferences.fromJson({
      'messagesEnabled': true,
      'friendRequestsEnabled': false,
      'callsEnabled': true,
      'soundEnabled': false,
      'showPreview': false,
    });
    expect(prefs.friendRequestsEnabled, isFalse);
    expect(prefs.showPreview, isFalse);
  });

  testWidgets('renders VeilLogo and persists appearance settings', (tester) async {
    final store = MemoryKeyValueStore();
    final controller = VeilController(store: store, autoRestore: false);
    addTearDown(controller.dispose);

    await tester.pumpWidget(VeilApp(controller: controller));
    expect(find.byType(VeilLogo), findsOneWidget);

    await controller.setThemeMode(ThemeMode.dark);
    await controller.setAccent('ocean');
    await controller.setLocale('vi');
    await tester.pump();

    expect(await store.read(StoreKeys.themeMode), 'dark');
    expect(await store.read(StoreKeys.accent), 'ocean');
    expect(await store.read(StoreKeys.locale), 'vi');
    expect(find.text('Đăng nhập vào Veil'), findsOneWidget);
  });

  test('rewrites ICE localhost URLs and handles call signaling lifecycle', () {
    final rewritten = VeilApiClient.rewriteIceUrlsForHost(
      [
        'stun:localhost:3478',
        'turn:127.0.0.1:3478?transport=udp',
        'stun:stun.example.com:3478',
      ],
      '100.111.195.92',
    );
    expect(rewritten, [
      'stun:100.111.195.92:3478',
      'turn:100.111.195.92:3478?transport=udp',
      'stun:stun.example.com:3478',
    ]);

    final sent = <(String, Map<String, dynamic>)>[];
    final call = CallController(
      fetchIceServers: () async => const [],
      sendWs: (type, payload) {
        sent.add((type, payload));
        return true;
      },
    );
    addTearDown(call.dispose);

    expect(call.phase, CallPhase.idle);

    call.handleWsEvent(
      const WsEnvelope(
        type: 'call.incoming',
        payload: {
          'callId': 'call-1',
          'conversationId': 'conv-1',
          'mediaType': 'video',
          'caller': {
            'id': 'alice',
            'username': 'alice',
            'displayName': 'Alice',
            'hasAvatar': false,
          },
        },
      ),
    );
    expect(call.phase, CallPhase.incoming);
    expect(call.activeCall?.peer.displayName, 'Alice');
    expect(call.activeCall?.mediaType, 'video');

    call.rejectCall();
    expect(call.phase, CallPhase.idle);
    expect(sent.single.$1, 'call.reject');
    expect(sent.single.$2['callId'], 'call-1');
  });

  test('MobileNotificationService respects mute, foreground, and preview prefs', () {
    const prefs = NotificationPreferences.defaults;
    expect(
      MobileNotificationService.shouldNotifyMessage(
        prefs: prefs,
        conversationMuted: false,
        isOwnMessage: false,
        isActiveConversation: true,
        appInForeground: true,
      ),
      isFalse,
    );
    expect(
      MobileNotificationService.shouldNotifyMessage(
        prefs: prefs,
        conversationMuted: false,
        isOwnMessage: false,
        isActiveConversation: true,
        appInForeground: false,
      ),
      isTrue,
    );
    expect(
      MobileNotificationService.shouldNotifyMessage(
        prefs: prefs,
        conversationMuted: true,
        isOwnMessage: false,
        isActiveConversation: false,
        appInForeground: false,
      ),
      isFalse,
    );

    const msg = MessageView(
      id: 'm1',
      conversationId: 'c1',
      senderId: 'alice',
      clientMessageId: 'cm1',
      body: 'Secret text',
      createdAt: '2026-12-23T00:00:00Z',
    );
    expect(
      MobileNotificationService.formatMessageBody(
        message: msg,
        prefs: prefs,
        localeCode: 'en',
      ),
      'Secret text',
    );
    expect(
      MobileNotificationService.formatMessageBody(
        message: msg,
        prefs: prefs.copyWith(showPreview: false),
        localeCode: 'vi',
      ),
      'Tin nhắn mới',
    );
  });
}
