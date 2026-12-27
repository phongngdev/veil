import 'dart:async';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';
import '../core/veil_stickers.dart';
import '../models/veil_models.dart';
import '../state/veil_controller.dart';
import '../widgets/image_viewer_screen.dart';
import '../widgets/sticker_picker_sheet.dart';
import '../widgets/veil_avatar.dart';
import 'group_details_sheet.dart';
import 'user_profile_screen.dart';

const _quickReactions = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

class ChatThreadScreen extends StatefulWidget {
  const ChatThreadScreen({
    super.key,
    required this.controller,
    required this.conversationId,
  });

  final VeilController controller;
  final String conversationId;

  @override
  State<ChatThreadScreen> createState() => _ChatThreadScreenState();
}

class _ChatThreadScreenState extends State<ChatThreadScreen> {
  final _composerCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  final List<AttachmentView> _staged = [];
  final Map<String, GlobalKey> _messageKeys = {};
  final Map<String, AiTranslation> _translations = {};
  final Set<String> _translatingIds = {};
  bool _summarizing = false;
  MessageView? _replyingTo;
  String? _highlightedMessageId;
  Timer? _highlightTimer;
  bool _uploading = false;
  int _lastTypingMs = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        widget.controller.openConversation(widget.conversationId);
        widget.controller.refreshAiStatus();
      }
    });
  }

  @override
  void dispose() {
    _highlightTimer?.cancel();
    widget.controller.closeConversation(widget.conversationId);
    _composerCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  ConversationView? get _conversation {
    for (final c in widget.controller.conversations) {
      if (c.id == widget.conversationId) return c;
    }
    return null;
  }

  String _formatTime(String raw) {
    final dt = DateTime.tryParse(raw)?.toLocal();
    if (dt == null) return '';
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    return '$hh:$mm';
  }

  bool _canTranslate(MessageView msg, ConversationView conv, VeilStrings s) {
    if (conv.e2eeEnabled || msg.encryptionVersion > 0) return false;
    if (msg.kind == 'call' || msg.deletedAt != null) return false;
    if (msg.body.trim().isEmpty || parseStickerToken(msg.body) != null) {
      return false;
    }
    final st = widget.controller.aiStatus;
    return st != null &&
        st.available &&
        st.consentEnabled &&
        st.translationEnabled;
  }

  Future<void> _translateMessage(MessageView msg, VeilStrings s) async {
    if (_translatingIds.contains(msg.id)) return;
    final targetLanguage = s.isVi ? 'Vietnamese' : 'English';
    setState(() => _translatingIds.add(msg.id));
    try {
      final result = await widget.controller.translateMessage(
        widget.conversationId,
        msg.id,
        targetLanguage,
      );
      if (!mounted) return;
      setState(() => _translations[msg.id] = result);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) {
        setState(() => _translatingIds.remove(msg.id));
      }
    }
  }

  Future<void> _summarize(ConversationView conv, VeilStrings s) async {
    if (conv.e2eeEnabled) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(s.aiSummaryE2eeDisabled)));
      return;
    }
    final st = widget.controller.aiStatus;
    if (st == null || !st.available) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(s.aiServerDisabled)));
      return;
    }
    if (!st.consentEnabled || !st.summarizationEnabled) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(s.aiSummaryConsentDisabled)));
      return;
    }
    setState(() => _summarizing = true);
    try {
      final result = await widget.controller.summarizeConversation(
        conv.id,
        messageLimit: 30,
        language: s.isVi ? 'Vietnamese' : 'English',
      );
      if (!mounted) return;
      await showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        builder: (ctx) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  s.aiSummaryTitle,
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  '${result.messageCount} messages · ${result.model}',
                  style: TextStyle(
                    fontSize: 11.5,
                    color: Theme.of(ctx).colorScheme.onSurfaceVariant,
                  ),
                ),
                const SizedBox(height: 12),
                Flexible(
                  child: SingleChildScrollView(
                    child: Text(
                      result.summary,
                      style: const TextStyle(fontSize: 14, height: 1.45),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) {
        setState(() => _summarizing = false);
      }
    }
  }

  String _formatFileSize(int bytes) {
    if (bytes < 1024) return '$bytes B';
    if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }

  DateTime? _localDay(String raw) {
    final dt = DateTime.tryParse(raw)?.toLocal();
    if (dt == null) return null;
    return DateTime(dt.year, dt.month, dt.day);
  }

  String _dateLabel(DateTime day, VeilStrings s) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final diff = today.difference(day).inDays;
    if (diff == 0) return s.today;
    if (diff == 1) return s.yesterday;
    final dd = day.day.toString().padLeft(2, '0');
    final mm = day.month.toString().padLeft(2, '0');
    return '$dd/$mm/${day.year}';
  }

  bool _sameCluster(MessageView a, MessageView b) {
    if (a.kind == 'call' || b.kind == 'call') return false;
    if (a.senderId != b.senderId) return false;
    final da = DateTime.tryParse(a.createdAt)?.toLocal();
    final db = DateTime.tryParse(b.createdAt)?.toLocal();
    if (da == null || db == null) return false;
    if (da.year != db.year || da.month != db.month || da.day != db.day) {
      return false;
    }
    return db.difference(da).inMinutes.abs() <= 5;
  }

  Future<void> _openStickerPicker() async {
    final sticker = await showModalBottomSheet<VeilSticker>(
      context: context,
      showDragHandle: true,
      builder: (_) =>
          StickerPickerSheet(localeCode: widget.controller.localeCode),
    );
    if (sticker == null || !mounted) return;
    final reply = _replyingTo;
    final replyPreview = reply == null
        ? null
        : ReplyPreviewView(
            id: reply.id,
            senderId: reply.senderId,
            senderUsername: reply.senderUsername,
            senderDisplayName: reply.senderDisplayName,
            body: reply.body,
            deletedAt: reply.deletedAt,
            hasAttachments: reply.attachments.isNotEmpty,
            kind: reply.kind,
          );
    setState(() => _replyingTo = null);
    widget.controller.sendMessage(
      widget.conversationId,
      formatStickerToken(sticker.id),
      replyTo: replyPreview,
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(
          _scrollCtrl.position.maxScrollExtent,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _send() {
    final text = _composerCtrl.text;
    if (_uploading || (text.trim().isEmpty && _staged.isEmpty)) return;
    final reply = _replyingTo;
    final replyPreview = reply == null
        ? null
        : ReplyPreviewView(
            id: reply.id,
            senderId: reply.senderId,
            senderUsername: reply.senderUsername,
            senderDisplayName: reply.senderDisplayName,
            body: reply.body,
            deletedAt: reply.deletedAt,
            hasAttachments: reply.attachments.isNotEmpty,
            kind: reply.kind,
          );
    _composerCtrl.clear();
    final attachments = List<AttachmentView>.from(_staged);
    setState(() {
      _replyingTo = null;
      _staged.clear();
    });
    widget.controller.sendMessage(
      widget.conversationId,
      text,
      attachments: attachments,
      replyTo: replyPreview,
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(
          _scrollCtrl.position.maxScrollExtent,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _jumpToMessage(String messageId) {
    final key = _messageKeys[messageId];
    final ctx = key?.currentContext;
    if (ctx != null) {
      Scrollable.ensureVisible(
        ctx,
        duration: const Duration(milliseconds: 280),
        curve: Curves.easeOutCubic,
        alignment: 0.45,
      );
    }
    _highlightTimer?.cancel();
    setState(() => _highlightedMessageId = messageId);
    _highlightTimer = Timer(const Duration(milliseconds: 1300), () {
      if (mounted && _highlightedMessageId == messageId) {
        setState(() => _highlightedMessageId = null);
      }
    });
  }

  Future<void> _pickAttachment() async {
    final result = await FilePicker.platform.pickFiles(allowMultiple: false);
    final file = result?.files.singleOrNull;
    if (file?.path == null) return;
    setState(() => _uploading = true);
    try {
      final uploaded = await widget.controller.uploadAttachment(
        widget.conversationId,
        file!.path!,
        file.name,
      );
      if (!mounted) return;
      setState(() => _staged.add(uploaded));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _openE2eeDialog(ConversationView conv, VeilStrings s) async {
    String? safety;
    if (conv.peer != null) {
      safety = await widget.controller.safetyNumberFor(conv.peer!.id);
    }
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Row(
          children: [
            Icon(
              conv.e2eeEnabled ? Icons.lock_rounded : Icons.lock_open_rounded,
              size: 20,
            ),
            const SizedBox(width: 8),
            Expanded(child: Text(s.e2eeTitle)),
          ],
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(conv.e2eeEnabled ? s.e2eeEnabled : s.e2eeDisabled),
            const SizedBox(height: 8),
            Text(
              s.e2eeSafetyNumber,
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            SelectableText(
              safety ?? s.e2eeSafetyUnavailable,
              style: const TextStyle(fontFamily: 'monospace', fontSize: 13),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(s.cancel),
          ),
          FilledButton(
            onPressed: () async {
              Navigator.pop(ctx);
              try {
                await widget.controller.toggleConversationE2ee(conv.id);
              } catch (e) {
                if (mounted) {
                  ScaffoldMessenger.of(context)
                      .showSnackBar(SnackBar(content: Text('$e')));
                }
              }
            },
            child: Text(conv.e2eeEnabled ? s.e2eeDisable : s.e2eeEnable),
          ),
        ],
      ),
    );
  }

  void _openGroupDetails(ConversationView conv) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => GroupDetailsSheet(
        controller: widget.controller,
        conversation: conv,
        onLeft: () {
          if (mounted) Navigator.of(context).pop();
        },
      ),
    );
  }

  void _showMessageActions(MessageView msg, ConversationView conv) {
    if (msg.deletedAt != null || msg.kind == 'call') return;
    final s = VeilStrings(widget.controller.localeCode);
    final mine = msg.senderId == widget.controller.profile?.id;
    showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (conv.canSend)
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 8,
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                  children: _quickReactions
                      .map(
                        (emoji) => InkWell(
                          borderRadius: BorderRadius.circular(24),
                          onTap: () {
                            Navigator.pop(ctx);
                            widget.controller.toggleReaction(
                              widget.conversationId,
                              msg.id,
                              emoji,
                            );
                          },
                          child: Padding(
                            padding: const EdgeInsets.all(8),
                            child: Text(
                              emoji,
                              style: const TextStyle(fontSize: 28),
                            ),
                          ),
                        ),
                      )
                      .toList(),
                ),
              ),
            if (conv.canSend)
              ListTile(
                leading: const Icon(Icons.reply_rounded),
                title: Text(s.reply),
                onTap: () {
                  Navigator.pop(ctx);
                  setState(() => _replyingTo = msg);
                },
              ),
            if (_canTranslate(msg, conv, s))
              ListTile(
                leading: const Icon(Icons.translate_rounded),
                title: Text(s.aiTranslate),
                onTap: () {
                  Navigator.pop(ctx);
                  _translateMessage(msg, s);
                },
              ),
            if (mine &&
                conv.canSend &&
                !(parseStickerToken(msg.body) != null &&
                    msg.attachments.isEmpty))
              ListTile(
                leading: const Icon(Icons.edit_outlined),
                title: Text(s.edit),
                onTap: () {
                  Navigator.pop(ctx);
                  _showEditDialog(msg);
                },
              ),
            if (mine || conv.myRole == 'owner' || conv.myRole == 'admin')
              ListTile(
                leading: Icon(
                  Icons.delete_outline_rounded,
                  color: Theme.of(context).colorScheme.error,
                ),
                title: Text(
                  s.delete,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
                onTap: () async {
                  Navigator.pop(ctx);
                  try {
                    await widget.controller.deleteMessage(
                      widget.conversationId,
                      msg.id,
                    );
                  } catch (e) {
                    if (!mounted) return;
                    ScaffoldMessenger.of(context)
                        .showSnackBar(SnackBar(content: Text(e.toString())));
                  }
                },
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _showEditDialog(MessageView msg) async {
    final s = VeilStrings(widget.controller.localeCode);
    final editCtrl = TextEditingController(text: msg.body);
    final save = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.editMessage),
        content: TextField(controller: editCtrl, maxLines: 4),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(s.cancel),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(s.save),
          ),
        ],
      ),
    );
    if (save == true && editCtrl.text.trim().isNotEmpty) {
      try {
        await widget.controller.editMessage(
          widget.conversationId,
          msg.id,
          editCtrl.text,
        );
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  String _receiptText(MessageView msg, ConversationView conv, VeilStrings s) {
    if (msg.status == 'sending') return s.sending;
    if (msg.status == 'failed') return s.failed;
    if (conv.kind == 'direct' && msg.seq != null) {
      if (conv.peerLastReadSeq >= msg.seq!) return s.read;
      if (conv.peerLastDeliveredSeq >= msg.seq!) return s.delivered;
    }
    return s.sent;
  }

  BorderRadius _bubbleRadius({
    required bool mine,
    required bool isFirst,
    required bool isLast,
  }) {
    const big = Radius.circular(20);
    const small = Radius.circular(6);
    if (mine) {
      return BorderRadius.only(
        topLeft: big,
        bottomLeft: big,
        topRight: isFirst ? big : small,
        bottomRight: isLast ? small : small,
      );
    }
    return BorderRadius.only(
      topRight: big,
      bottomRight: big,
      topLeft: isFirst ? big : small,
      bottomLeft: isLast ? small : small,
    );
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.controller,
      builder: (context, _) {
        final conv = _conversation;
        final s = VeilStrings(widget.controller.localeCode);
        if (conv == null) {
          return Scaffold(
            appBar: AppBar(),
            body: const Center(child: Text('Conversation not found.')),
          );
        }
        final scheme = Theme.of(context).colorScheme;
        final isDark = Theme.of(context).brightness == Brightness.dark;
        final messages =
            widget.controller.messagesByConversation[widget.conversationId] ??
            const [];
        final hasMore =
            widget.controller.hasMoreByConversation[widget.conversationId] ??
            false;
        final typing =
            widget.controller.typingByConversation[widget.conversationId] ??
            const {};
        final me = widget.controller.profile?.id;
        final isGroup = conv.kind == 'group';

        final subtitle = typing.isNotEmpty
            ? s.typing
            : isGroup
            ? '${conv.memberCount} ${s.membersLabel}'
            : switch (conv.peer?.presenceStatus) {
                'online' => s.online,
                'away' => s.away,
                _ => s.offline,
              };

        return Scaffold(
          appBar: AppBar(
            titleSpacing: 0,
            title: InkWell(
              borderRadius: BorderRadius.circular(12),
              onTap: isGroup
                  ? () => _openGroupDetails(conv)
                  : conv.peer != null
                  ? () => Navigator.push(
                      context,
                      MaterialPageRoute<void>(
                        builder: (_) => UserProfileScreen(
                          controller: widget.controller,
                          username: conv.peer!.username,
                        ),
                      ),
                    )
                  : null,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                child: Row(
                  children: [
                    VeilAvatar(
                      controller: widget.controller,
                      userId: conv.peer?.id,
                      displayName: conv.displayTitle,
                      hasAvatar: conv.peer?.hasAvatar ?? false,
                      isGroup: isGroup,
                      radius: 19,
                      presenceStatus: conv.peer?.presenceStatus,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            conv.displayTitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          Text(
                            subtitle,
                            style: TextStyle(
                              fontSize: 12,
                              color:
                                  typing.isNotEmpty ||
                                      (!isGroup &&
                                          conv.peer?.presenceStatus == 'online')
                                  ? scheme.primary
                                  : scheme.onSurfaceVariant,
                              fontWeight: typing.isNotEmpty
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              IconButton(
                tooltip: s.aiSummarize,
                icon: _summarizing
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.summarize_outlined),
                onPressed: _summarizing ? null : () => _summarize(conv, s),
              ),
              if (!isGroup && conv.canSend && conv.peer != null) ...[
                IconButton(
                  tooltip: s.e2eeTitle,
                  icon: Icon(
                    conv.e2eeEnabled
                        ? Icons.lock_rounded
                        : Icons.lock_open_rounded,
                    color: conv.e2eeEnabled ? scheme.primary : null,
                  ),
                  onPressed: () => _openE2eeDialog(conv, s),
                ),
                IconButton(
                  tooltip: s.voiceCall,
                  icon: const Icon(Icons.call_outlined),
                  onPressed: () =>
                      widget.controller.call.startCall(conv, 'audio'),
                ),
                IconButton(
                  tooltip: s.videoCall,
                  icon: const Icon(Icons.videocam_outlined),
                  onPressed: () =>
                      widget.controller.call.startCall(conv, 'video'),
                ),
              ],
              IconButton(
                tooltip: conv.muted ? s.unmute : s.mute,
                icon: Icon(
                  conv.muted
                      ? Icons.notifications_off_outlined
                      : Icons.notifications_outlined,
                ),
                onPressed: () =>
                    widget.controller.toggleMute(widget.conversationId),
              ),
              if (isGroup)
                IconButton(
                  tooltip: s.groupDetails,
                  icon: const Icon(Icons.info_outline_rounded),
                  onPressed: () => _openGroupDetails(conv),
                ),
            ],
          ),
          body: Column(
            children: [
              if (!widget.controller.wsConnected)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(
                    vertical: 5,
                    horizontal: 16,
                  ),
                  color: scheme.secondaryContainer.withValues(alpha: 0.75),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      SizedBox(
                        width: 11,
                        height: 11,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: scheme.onSecondaryContainer,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        s.reconnecting,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: scheme.onSecondaryContainer,
                        ),
                      ),
                    ],
                  ),
                ),
              Expanded(
                child: ListView.builder(
                  controller: _scrollCtrl,
                  padding: const EdgeInsets.fromLTRB(12, 12, 12, 10),
                  itemCount: messages.length + (hasMore ? 1 : 0),
                  itemBuilder: (context, idx) {
                    if (hasMore && idx == 0) {
                      return Center(
                        child: TextButton.icon(
                          onPressed: () => widget.controller.loadOlderMessages(
                            widget.conversationId,
                          ),
                          icon: const Icon(Icons.history_rounded, size: 16),
                          label: Text(s.loadOlderMessages),
                        ),
                      );
                    }
                    final msgIdx = hasMore ? idx - 1 : idx;
                    final msg = messages[msgIdx];
                    final prev = msgIdx > 0 ? messages[msgIdx - 1] : null;
                    final next = msgIdx < messages.length - 1
                        ? messages[msgIdx + 1]
                        : null;

                    final msgDay = _localDay(msg.createdAt);
                    final prevDay = prev != null
                        ? _localDay(prev.createdAt)
                        : null;
                    final showDateDivider =
                        msgDay != null &&
                        (prevDay == null || msgDay != prevDay);

                    final widgetBody = msg.kind == 'call'
                        ? _buildCallChip(msg, scheme, s)
                        : _buildMessageRow(
                            msg: msg,
                            conv: conv,
                            me: me,
                            isFirst: prev == null || !_sameCluster(prev, msg),
                            isLast: next == null || !_sameCluster(msg, next),
                            scheme: scheme,
                            isDark: isDark,
                            s: s,
                          );

                    if (!showDateDivider) return widgetBody;
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Center(
                          child: Container(
                            margin: const EdgeInsets.symmetric(vertical: 12),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: scheme.surfaceContainerHigh.withValues(
                                alpha: 0.75,
                              ),
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Text(
                              _dateLabel(msgDay, s),
                              style: TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w600,
                                color: scheme.onSurfaceVariant,
                              ),
                            ),
                          ),
                        ),
                        widgetBody,
                      ],
                    );
                  },
                ),
              ),
              _buildComposer(conv, scheme, isDark, s),
            ],
          ),
        );
      },
    );
  }

  Widget _buildCallChip(MessageView msg, ColorScheme scheme, VeilStrings s) {
    final isVideo = msg.call?.mediaType == 'video';
    return Center(
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 8),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: scheme.surfaceContainerHigh.withValues(alpha: 0.8),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: scheme.outlineVariant.withValues(alpha: 0.5),
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              isVideo ? Icons.videocam_rounded : Icons.call_rounded,
              size: 16,
              color: scheme.primary,
            ),
            const SizedBox(width: 8),
            Text(
              '${isVideo ? s.videoCall : s.voiceCall} · ${msg.call?.status ?? 'ended'}',
              style: const TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMessageRow({
    required MessageView msg,
    required ConversationView conv,
    required String? me,
    required bool isFirst,
    required bool isLast,
    required ColorScheme scheme,
    required bool isDark,
    required VeilStrings s,
  }) {
    final mine = msg.senderId == me;
    final deleted = msg.deletedAt != null;
    final sticker = !deleted && !msg.decryptionFailed && msg.attachments.isEmpty
        ? parseStickerToken(msg.body)
        : null;
    final highlighted = _highlightedMessageId == msg.id;
    final msgKey = _messageKeys.putIfAbsent(msg.id, () => GlobalKey());
    final canReply = conv.canSend && !deleted;

    final receivedBg = isDark
        ? scheme.surfaceContainerHigh
        : scheme.surfaceContainerLowest;
    final bubbleColor = sticker != null && msg.replyTo == null
        ? Colors.transparent
        : deleted
        ? scheme.surfaceContainerLow
        : mine
        ? scheme.primary
        : receivedBg;

    final bubble = Container(
      key: msgKey,
      constraints: BoxConstraints(
        maxWidth: MediaQuery.sizeOf(context).width * 0.76,
      ),
      margin: EdgeInsets.only(top: isFirst ? 6 : 2, bottom: isLast ? 2 : 0),
      child: Column(
        crossAxisAlignment: mine
            ? CrossAxisAlignment.end
            : CrossAxisAlignment.start,
        children: [
          if (conv.kind == 'group' && !mine && isFirst)
            Padding(
              padding: const EdgeInsets.only(left: 10, bottom: 2),
              child: Text(
                msg.senderDisplayName ?? msg.senderUsername ?? 'Member',
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                  color: scheme.onSurfaceVariant,
                ),
              ),
            ),
          AnimatedContainer(
            duration: const Duration(milliseconds: 220),
            padding: sticker != null && msg.replyTo == null
                ? const EdgeInsets.all(2)
                : msg.attachments.isNotEmpty &&
                      msg.attachments.every((a) => a.image) &&
                      msg.body.isEmpty &&
                      msg.replyTo == null &&
                      !deleted
                ? const EdgeInsets.all(4)
                : const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
            decoration: BoxDecoration(
              color: bubbleColor,
              borderRadius: _bubbleRadius(
                mine: mine,
                isFirst: isFirst,
                isLast: isLast,
              ),
              border: highlighted
                  ? Border.all(color: scheme.primary, width: 2.2)
                  : (sticker == null && !mine && !isDark && !deleted)
                  ? Border.all(
                      color: scheme.outlineVariant.withValues(alpha: 0.55),
                    )
                  : null,
            ),
            child: deleted
                ? Text(
                    s.messageDeleted,
                    style: TextStyle(
                      fontStyle: FontStyle.italic,
                      color: scheme.onSurfaceVariant,
                    ),
                  )
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (msg.replyTo != null)
                        GestureDetector(
                          onTap: () => _jumpToMessage(msg.replyTo!.id),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 6,
                            ),
                            margin: const EdgeInsets.only(bottom: 6),
                            decoration: BoxDecoration(
                              color: mine
                                  ? scheme.onPrimary.withValues(alpha: 0.14)
                                  : scheme.surfaceContainerLow,
                              border: Border(
                                left: BorderSide(
                                  width: 3,
                                  color: mine
                                      ? scheme.onPrimary
                                      : scheme.primary,
                                ),
                              ),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  msg.replyTo!.senderDisplayName ??
                                      msg.replyTo!.senderUsername ??
                                      'Message',
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w700,
                                    color: mine
                                        ? scheme.onPrimary
                                        : scheme.primary,
                                  ),
                                ),
                                Text(
                                  msg.replyTo!.deletedAt != null
                                      ? s.messageDeleted
                                      : msg.replyTo!.body.trim().isNotEmpty
                                      ? (parseStickerToken(msg.replyTo!.body) !=
                                                null
                                            ? s.sentSticker
                                            : msg.replyTo!.body)
                                      : s.sentAttachment,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: mine
                                        ? scheme.onPrimary.withValues(
                                            alpha: 0.85,
                                          )
                                        : scheme.onSurfaceVariant,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      for (final att in msg.attachments)
                        _buildAttachment(att, mine, scheme),
                      if (msg.decryptionFailed)
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.lock_outline_rounded,
                              size: 14,
                              color: mine
                                  ? scheme.onPrimary
                                  : scheme.onSurfaceVariant,
                            ),
                            const SizedBox(width: 4),
                            Flexible(
                              child: Text(
                                s.decryptionFailed,
                                style: TextStyle(
                                  fontSize: 14,
                                  fontStyle: FontStyle.italic,
                                  color: mine
                                      ? scheme.onPrimary.withValues(alpha: 0.85)
                                      : scheme.onSurfaceVariant,
                                ),
                              ),
                            ),
                          ],
                        )
                      else if (sticker != null)
                        Tooltip(
                          message: sticker.label,
                          child: SvgPicture.asset(
                            sticker.assetPath,
                            width: 140,
                            height: 140,
                          ),
                        )
                      else if (msg.body.isNotEmpty)
                        Text(
                          msg.body,
                          style: TextStyle(
                            fontSize: 15,
                            height: 1.32,
                            color: mine ? scheme.onPrimary : scheme.onSurface,
                          ),
                        ),
                    ],
                  ),
          ),
          if (!deleted && msg.reactions.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 3),
              child: Wrap(
                spacing: 4,
                runSpacing: 4,
                children: msg.reactions.map((r) {
                  final active = me != null && r.userIds.contains(me);
                  return InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: conv.canSend
                        ? () => widget.controller.toggleReaction(
                            widget.conversationId,
                            msg.id,
                            r.emoji,
                          )
                        : null,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 2.5,
                      ),
                      decoration: BoxDecoration(
                        color: active
                            ? scheme.primaryContainer
                            : scheme.surfaceContainerLowest,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: active
                              ? scheme.primary
                              : scheme.outlineVariant,
                        ),
                      ),
                      child: Text(
                        '${r.emoji} ${r.userIds.length}',
                        style: const TextStyle(fontSize: 12),
                      ),
                    ),
                  );
                }).toList(),
              ),
            ),
          if (_translatingIds.contains(msg.id))
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              child: Text(
                s.aiTranslating,
                style: TextStyle(
                  fontSize: 11,
                  color: scheme.onSurfaceVariant,
                ),
              ),
            )
          else if (_translations[msg.id] != null)
            Container(
              margin: const EdgeInsets.only(top: 4),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: scheme.secondaryContainer.withValues(alpha: 0.7),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(
                  color: scheme.primary.withValues(alpha: 0.25),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        _translations[msg.id]!.targetLanguage,
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: scheme.primary,
                        ),
                      ),
                      const SizedBox(width: 8),
                      GestureDetector(
                        onTap: () =>
                            setState(() => _translations.remove(msg.id)),
                        child: Text(
                          s.aiHideTranslation,
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w600,
                            color: scheme.onSurfaceVariant,
                            decoration: TextDecoration.underline,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    _translations[msg.id]!.translatedText,
                    style: TextStyle(
                      fontSize: 12.5,
                      color: scheme.onSurface,
                    ),
                  ),
                ],
              ),
            ),
          if (isLast || msg.editedAt != null || msg.status == 'failed')
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              child: Text(
                [
                  if (msg.editedAt != null && !deleted) s.edited,
                  _formatTime(msg.createdAt),
                  if (mine && isLast) _receiptText(msg, conv, s),
                ].where((p) => p.isNotEmpty).join(' · '),
                style: TextStyle(
                  fontSize: 10.5,
                  color: msg.status == 'failed'
                      ? scheme.error
                      : scheme.onSurfaceVariant,
                ),
              ),
            ),
        ],
      ),
    );

    final rowContent = Row(
      mainAxisAlignment: mine ? MainAxisAlignment.end : MainAxisAlignment.start,
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        if (conv.kind == 'group' && !mine) ...[
          if (isLast)
            Padding(
              padding: const EdgeInsets.only(right: 6, bottom: 18),
              child: VeilAvatar(
                controller: widget.controller,
                userId: msg.senderId,
                displayName:
                    msg.senderDisplayName ?? msg.senderUsername ?? 'Member',
                hasAvatar: false,
                radius: 13,
              ),
            )
          else
            const SizedBox(width: 32),
        ],
        Flexible(
          child: GestureDetector(
            onLongPress: () => _showMessageActions(msg, conv),
            child: bubble,
          ),
        ),
      ],
    );

    if (!canReply) return rowContent;

    return Dismissible(
      key: ValueKey('swipe_${msg.clientMessageId}'),
      direction: DismissDirection.startToEnd,
      dismissThresholds: const {DismissDirection.startToEnd: 0.22},
      confirmDismiss: (_) async {
        unawaited(HapticFeedback.lightImpact());
        setState(() => _replyingTo = msg);
        return false;
      },
      background: Align(
        alignment: Alignment.centerLeft,
        child: Padding(
          padding: const EdgeInsets.only(left: 16),
          child: CircleAvatar(
            radius: 16,
            backgroundColor: scheme.primaryContainer,
            child: Icon(
              Icons.reply_rounded,
              size: 18,
              color: scheme.onPrimaryContainer,
            ),
          ),
        ),
      ),
      child: rowContent,
    );
  }

  Widget _buildAttachment(AttachmentView att, bool mine, ColorScheme scheme) {
    if (att.image) {
      final url = widget.controller.attachmentUrl(att.id);
      final token = widget.controller.accessToken;
      return Padding(
        padding: const EdgeInsets.only(bottom: 4),
        child: GestureDetector(
          onTap: () {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => ImageViewerScreen(
                  url: url,
                  filename: att.filename,
                  accessToken: token,
                ),
              ),
            );
          },
          child: ClipRRect(
            borderRadius: BorderRadius.circular(14),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 230, maxHeight: 200),
              child: Image.network(
                url,
                fit: BoxFit.cover,
                headers: token != null
                    ? {'Authorization': 'Bearer $token'}
                    : null,
                loadingBuilder: (context, child, progress) {
                  if (progress == null) return child;
                  return Container(
                    width: 180,
                    height: 130,
                    color: scheme.surfaceContainerHigh,
                    alignment: Alignment.center,
                    child: const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                  );
                },
                errorBuilder: (_, _, _) => Container(
                  width: 180,
                  height: 90,
                  color: scheme.surfaceContainerHigh,
                  alignment: Alignment.center,
                  child: Icon(
                    Icons.broken_image_outlined,
                    color: scheme.onSurfaceVariant,
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    }

    return Container(
      margin: const EdgeInsets.only(bottom: 4),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: mine
            ? scheme.onPrimary.withValues(alpha: 0.14)
            : scheme.surfaceContainerLow,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            Icons.insert_drive_file_outlined,
            size: 20,
            color: mine ? scheme.onPrimary : scheme.primary,
          ),
          const SizedBox(width: 8),
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  att.filename,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: mine ? scheme.onPrimary : scheme.onSurface,
                  ),
                ),
                Text(
                  _formatFileSize(att.sizeBytes),
                  style: TextStyle(
                    fontSize: 11,
                    color: mine
                        ? scheme.onPrimary.withValues(alpha: 0.78)
                        : scheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildComposer(
    ConversationView conv,
    ColorScheme scheme,
    bool isDark,
    VeilStrings s,
  ) {
    if (!conv.canSend) {
      return SafeArea(
        top: false,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          color: scheme.surfaceContainerHigh,
          child: Text(
            s.readOnlyConversation,
            textAlign: TextAlign.center,
            style: TextStyle(color: scheme.onSurfaceVariant),
          ),
        ),
      );
    }

    return SafeArea(
      top: false,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_replyingTo != null)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.fromLTRB(12, 0, 12, 4),
              padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
              decoration: BoxDecoration(
                color: scheme.surfaceContainerHigh.withValues(alpha: 0.85),
                borderRadius: BorderRadius.circular(16),
                border: Border(
                  left: BorderSide(color: scheme.primary, width: 3.5),
                ),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '${s.replyingTo} ${_replyingTo!.senderDisplayName ?? _replyingTo!.senderUsername ?? 'Message'}',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: scheme.primary,
                          ),
                        ),
                        Text(
                          _replyingTo!.body.trim().isNotEmpty
                              ? (parseStickerToken(_replyingTo!.body) != null
                                    ? s.sentSticker
                                    : _replyingTo!.body)
                              : s.sentAttachment,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12.5,
                            color: scheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close_rounded, size: 18),
                    onPressed: () => setState(() => _replyingTo = null),
                  ),
                ],
              ),
            ),
          if (_staged.isNotEmpty || _uploading)
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 2, 12, 4),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (final att in _staged)
                      Chip(
                        avatar: Icon(
                          att.image
                              ? Icons.image_outlined
                              : Icons.description_outlined,
                          size: 16,
                        ),
                        label: Text(att.filename),
                        onDeleted: () => setState(() => _staged.remove(att)),
                      ),
                    if (_uploading)
                      Padding(
                        padding: const EdgeInsets.all(8),
                        child: Text(
                          s.uploading,
                          style: TextStyle(color: scheme.onSurfaceVariant),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 4, 10, 10),
            child: Container(
              padding: const EdgeInsets.fromLTRB(4, 4, 6, 4),
              decoration: BoxDecoration(
                color: isDark
                    ? scheme.surfaceContainer
                    : scheme.surfaceContainerLowest,
                borderRadius: BorderRadius.circular(28),
                border: Border.all(
                  color: scheme.outlineVariant.withValues(alpha: 0.8),
                ),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  IconButton(
                    tooltip: 'Attach file',
                    icon: const Icon(Icons.add_circle_outline_rounded),
                    onPressed: _uploading ? null : _pickAttachment,
                  ),
                  IconButton(
                    tooltip: s.stickers,
                    icon: const Icon(Icons.emoji_emotions_outlined),
                    onPressed: _uploading ? null : _openStickerPicker,
                  ),
                  Expanded(
                    child: TextField(
                      controller: _composerCtrl,
                      minLines: 1,
                      maxLines: 5,
                      textInputAction: TextInputAction.send,
                      onSubmitted: (_) => _send(),
                      onChanged: (value) {
                        final now = DateTime.now().millisecondsSinceEpoch;
                        if (value.trim().isNotEmpty &&
                            now - _lastTypingMs >= 2000) {
                          _lastTypingMs = now;
                          widget.controller.notifyTyping(widget.conversationId);
                        }
                      },
                      decoration: InputDecoration(
                        hintText: s.writeMessage,
                        filled: false,
                        isDense: true,
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 12,
                        ),
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                  IconButton.filled(
                    tooltip: 'Send',
                    icon: const Icon(Icons.arrow_upward_rounded),
                    onPressed: _send,
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
