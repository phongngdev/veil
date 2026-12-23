import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../models/veil_models.dart';
import '../state/veil_controller.dart';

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
  MessageView? _replyingTo;
  bool _uploading = false;
  int _lastTypingMs = 0;

  @override
  void initState() {
    super.initState();
    widget.controller.openConversation(widget.conversationId);
  }

  @override
  void dispose() {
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
    setState(() {
      _replyingTo = null;
    });
    final attachments = List<AttachmentView>.from(_staged);
    setState(() => _staged.clear());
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
          duration: const Duration(milliseconds: 200),
          curve: Curves.easeOut,
        );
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

  void _showMessageActions(MessageView msg, ConversationView conv) {
    if (msg.deletedAt != null || msg.kind == 'call') return;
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
                  vertical: 12,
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
                              style: const TextStyle(fontSize: 26),
                            ),
                          ),
                        ),
                      )
                      .toList(),
                ),
              ),
            if (conv.canSend)
              ListTile(
                leading: const Icon(Icons.reply),
                title: const Text('Reply'),
                onTap: () {
                  Navigator.pop(ctx);
                  setState(() => _replyingTo = msg);
                },
              ),
            if (mine && conv.canSend)
              ListTile(
                leading: const Icon(Icons.edit_outlined),
                title: const Text('Edit'),
                onTap: () {
                  Navigator.pop(ctx);
                  _showEditDialog(msg);
                },
              ),
            if (mine || conv.myRole == 'owner' || conv.myRole == 'admin')
              ListTile(
                leading: Icon(
                  Icons.delete_outline,
                  color: Theme.of(context).colorScheme.error,
                ),
                title: Text(
                  'Delete',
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
    final editCtrl = TextEditingController(text: msg.body);
    final save = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Edit message'),
        content: TextField(
          controller: editCtrl,
          maxLines: 3,
          decoration: const InputDecoration(border: OutlineInputBorder()),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Save'),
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

  String _receiptText(MessageView msg, ConversationView conv) {
    if (msg.status == 'sending') return 'Sending…';
    if (msg.status == 'failed') return 'Failed';
    if (conv.kind == 'direct' && msg.seq != null) {
      if (conv.peerLastReadSeq >= msg.seq!) return 'Read';
      if (conv.peerLastDeliveredSeq >= msg.seq!) return 'Delivered';
    }
    return 'Sent';
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.controller,
      builder: (context, _) {
        final conv = _conversation;
        if (conv == null) {
          return Scaffold(
            appBar: AppBar(),
            body: const Center(child: Text('Conversation not found.')),
          );
        }
        final scheme = Theme.of(context).colorScheme;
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

        return Scaffold(
          appBar: AppBar(
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  conv.displayTitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                Text(
                  typing.isNotEmpty
                      ? 'Typing…'
                      : conv.kind == 'group'
                      ? '${conv.memberCount} members'
                      : (conv.peer?.online ?? false)
                      ? 'Online'
                      : 'Offline',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: scheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
            actions: [
              IconButton(
                tooltip: conv.muted ? 'Unmute' : 'Mute',
                icon: Icon(
                  conv.muted
                      ? Icons.notifications_off_outlined
                      : Icons.notifications_outlined,
                ),
                onPressed: () =>
                    widget.controller.toggleMute(widget.conversationId),
              ),
            ],
          ),
          body: Column(
            children: [
              Expanded(
                child: ListView.builder(
                  controller: _scrollCtrl,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  itemCount: messages.length + (hasMore ? 1 : 0),
                  itemBuilder: (context, idx) {
                    if (hasMore && idx == 0) {
                      return Center(
                        child: TextButton(
                          onPressed: () => widget.controller.loadOlderMessages(
                            widget.conversationId,
                          ),
                          child: const Text('Load older messages'),
                        ),
                      );
                    }
                    final msg = messages[hasMore ? idx - 1 : idx];
                    if (msg.kind == 'call') {
                      final isVideo = msg.call?.mediaType == 'video';
                      return Center(
                        child: Container(
                          margin: const EdgeInsets.symmetric(vertical: 6),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 8,
                          ),
                          decoration: BoxDecoration(
                            color: scheme.surfaceContainerHighest,
                            borderRadius: BorderRadius.circular(18),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                isVideo ? Icons.videocam : Icons.call,
                                size: 16,
                              ),
                              const SizedBox(width: 6),
                              Text(
                                '${isVideo ? 'Video' : 'Voice'} call · ${msg.call?.status ?? 'ended'}',
                                style: const TextStyle(fontSize: 12),
                              ),
                            ],
                          ),
                        ),
                      );
                    }

                    final mine = msg.senderId == me;
                    final deleted = msg.deletedAt != null;
                    return Align(
                      alignment: mine
                          ? Alignment.centerRight
                          : Alignment.centerLeft,
                      child: GestureDetector(
                        onLongPress: () => _showMessageActions(msg, conv),
                        child: Container(
                          constraints: BoxConstraints(
                            maxWidth: MediaQuery.sizeOf(context).width * 0.78,
                          ),
                          margin: const EdgeInsets.symmetric(vertical: 3),
                          child: Column(
                            crossAxisAlignment: mine
                                ? CrossAxisAlignment.end
                                : CrossAxisAlignment.start,
                            children: [
                              if (conv.kind == 'group' && !mine)
                                Padding(
                                  padding: const EdgeInsets.only(
                                    left: 4,
                                    bottom: 2,
                                  ),
                                  child: Text(
                                    msg.senderDisplayName ??
                                        msg.senderUsername ??
                                        'Member',
                                    style: TextStyle(
                                      fontSize: 11,
                                      color: scheme.onSurfaceVariant,
                                    ),
                                  ),
                                ),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 14,
                                  vertical: 9,
                                ),
                                decoration: BoxDecoration(
                                  color: deleted
                                      ? scheme.surfaceContainerLow
                                      : mine
                                      ? scheme.primary
                                      : scheme.surfaceContainerHighest,
                                  borderRadius: BorderRadius.circular(18),
                                ),
                                child: deleted
                                    ? Text(
                                        'Message deleted',
                                        style: TextStyle(
                                          fontStyle: FontStyle.italic,
                                          color: scheme.onSurfaceVariant,
                                        ),
                                      )
                                    : Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          if (msg.replyTo != null) ...[
                                            Container(
                                              padding: const EdgeInsets.only(
                                                left: 8,
                                                top: 4,
                                                bottom: 4,
                                                right: 8,
                                              ),
                                              margin: const EdgeInsets.only(
                                                bottom: 6,
                                              ),
                                              decoration: BoxDecoration(
                                                color: mine
                                                    ? scheme.onPrimary
                                                          .withValues(alpha: 0.14)
                                                    : scheme.surface,
                                                border: Border(
                                                  left: BorderSide(
                                                    width: 2.5,
                                                    color: mine
                                                        ? scheme.onPrimary
                                                        : scheme.primary,
                                                  ),
                                                ),
                                                borderRadius:
                                                    BorderRadius.circular(6),
                                              ),
                                              child: Column(
                                                crossAxisAlignment:
                                                    CrossAxisAlignment.start,
                                                children: [
                                                  Text(
                                                    msg
                                                            .replyTo!
                                                            .senderDisplayName ??
                                                        msg
                                                            .replyTo!
                                                            .senderUsername ??
                                                        'Message',
                                                    style: TextStyle(
                                                      fontSize: 11,
                                                      fontWeight:
                                                          FontWeight.w700,
                                                      color: mine
                                                          ? scheme.onPrimary
                                                          : scheme.primary,
                                                    ),
                                                  ),
                                                  Text(
                                                    msg.replyTo!.deletedAt !=
                                                            null
                                                        ? 'Message deleted'
                                                        : msg.replyTo!.body
                                                              .trim()
                                                              .isNotEmpty
                                                        ? msg.replyTo!.body
                                                        : 'Attachment',
                                                    maxLines: 1,
                                                    overflow:
                                                        TextOverflow.ellipsis,
                                                    style: TextStyle(
                                                      fontSize: 11,
                                                      color: mine
                                                          ? scheme.onPrimary
                                                                .withValues(
                                                                  alpha: 0.85,
                                                                )
                                                          : scheme
                                                                .onSurfaceVariant,
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                          ],
                                          if (msg.attachments.isNotEmpty)
                                            for (final att in msg.attachments)
                                              Padding(
                                                padding: const EdgeInsets.only(
                                                  bottom: 4,
                                                ),
                                                child: Row(
                                                  mainAxisSize:
                                                      MainAxisSize.min,
                                                  children: [
                                                    Icon(
                                                      att.image
                                                          ? Icons.image_outlined
                                                          : Icons
                                                                .description_outlined,
                                                      size: 16,
                                                      color: mine
                                                          ? scheme.onPrimary
                                                          : scheme.onSurface,
                                                    ),
                                                    const SizedBox(width: 6),
                                                    Flexible(
                                                      child: Text(
                                                        att.filename,
                                                        overflow: TextOverflow
                                                            .ellipsis,
                                                        style: TextStyle(
                                                          fontSize: 12,
                                                          color: mine
                                                              ? scheme.onPrimary
                                                              : scheme
                                                                    .onSurface,
                                                        ),
                                                      ),
                                                    ),
                                                  ],
                                                ),
                                              ),
                                          if (msg.body.isNotEmpty)
                                            Text(
                                              msg.body,
                                              style: TextStyle(
                                                color: mine
                                                    ? scheme.onPrimary
                                                    : scheme.onSurface,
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
                                    children: msg.reactions.map((r) {
                                      final active =
                                          me != null && r.userIds.contains(me);
                                      return InkWell(
                                        borderRadius: BorderRadius.circular(12),
                                        onTap: conv.canSend
                                            ? () => widget.controller
                                                  .toggleReaction(
                                                    widget.conversationId,
                                                    msg.id,
                                                    r.emoji,
                                                  )
                                            : null,
                                        child: Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 7,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: active
                                                ? scheme.primaryContainer
                                                : scheme.surfaceContainerLow,
                                            borderRadius: BorderRadius.circular(
                                              12,
                                            ),
                                            border: Border.all(
                                              color: active
                                                  ? scheme.primary
                                                  : scheme.outlineVariant,
                                            ),
                                          ),
                                          child: Text(
                                            '${r.emoji} ${r.userIds.length}',
                                            style: const TextStyle(
                                              fontSize: 12,
                                            ),
                                          ),
                                        ),
                                      );
                                    }).toList(),
                                  ),
                                ),
                              Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 4,
                                  vertical: 1,
                                ),
                                child: Text(
                                  [
                                    if (msg.editedAt != null && !deleted)
                                      '(edited)',
                                    if (mine) _receiptText(msg, conv),
                                  ].join(' · '),
                                  style: TextStyle(
                                    fontSize: 10,
                                    color: scheme.onSurfaceVariant,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
              if (conv.canSend)
                SafeArea(
                  top: false,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (_replyingTo != null)
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 8,
                          ),
                          color: scheme.surfaceContainerHighest,
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Replying to ${_replyingTo!.senderDisplayName ?? _replyingTo!.senderUsername ?? 'Message'}',
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w600,
                                        color: scheme.primary,
                                      ),
                                    ),
                                    Text(
                                      _replyingTo!.body.trim().isNotEmpty
                                          ? _replyingTo!.body
                                          : 'Attachment',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: scheme.onSurfaceVariant,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              IconButton(
                                icon: const Icon(Icons.close, size: 18),
                                onPressed: () =>
                                    setState(() => _replyingTo = null),
                              ),
                            ],
                          ),
                        ),
                      if (_staged.isNotEmpty || _uploading)
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 6,
                          ),
                          child: Wrap(
                            spacing: 6,
                            children: [
                              for (final att in _staged)
                                Chip(
                                  label: Text(att.filename),
                                  onDeleted: () =>
                                      setState(() => _staged.remove(att)),
                                ),
                              if (_uploading)
                                const Padding(
                                  padding: EdgeInsets.all(8),
                                  child: Text('Uploading…'),
                                ),
                            ],
                          ),
                        ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
                        child: Row(
                          children: [
                            IconButton(
                              tooltip: 'Attach file',
                              icon: const Icon(Icons.attach_file),
                              onPressed: _uploading ? null : _pickAttachment,
                            ),
                            Expanded(
                              child: TextField(
                                controller: _composerCtrl,
                                minLines: 1,
                                maxLines: 4,
                                textInputAction: TextInputAction.send,
                                onSubmitted: (_) => _send(),
                                onChanged: (value) {
                                  final now =
                                      DateTime.now().millisecondsSinceEpoch;
                                  if (value.trim().isNotEmpty &&
                                      now - _lastTypingMs >= 2000) {
                                    _lastTypingMs = now;
                                    widget.controller.notifyTyping(
                                      widget.conversationId,
                                    );
                                  }
                                },
                                decoration: InputDecoration(
                                  hintText: 'Write a message…',
                                  isDense: true,
                                  border: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(24),
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                            IconButton.filled(
                              tooltip: 'Send',
                              icon: const Icon(Icons.send),
                              onPressed: _send,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                )
              else
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  color: scheme.surfaceContainerHighest,
                  child: const Text(
                    'This conversation is read-only.',
                    textAlign: TextAlign.center,
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}
