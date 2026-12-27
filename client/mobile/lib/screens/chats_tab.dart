import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';
import '../core/veil_stickers.dart';
import '../models/veil_models.dart';
import '../state/veil_controller.dart';
import '../widgets/veil_avatar.dart';
import '../widgets/veil_logo.dart';
import 'ai_assistant_screen.dart';
import 'chat_thread_screen.dart';
import 'qr_scanner_screen.dart';

class ChatsTab extends StatefulWidget {
  const ChatsTab({super.key, required this.controller});

  final VeilController controller;

  @override
  State<ChatsTab> createState() => _ChatsTabState();
}

class _ChatsTabState extends State<ChatsTab> {
  String _filter = '';

  String _preview(ConversationView conv, VeilStrings s) {
    final last = conv.lastMessage;
    if (last == null) return s.noMessagesYet;
    if (last.deletedAt != null) return s.messageDeleted;
    if (last.kind == 'call') {
      return last.call?.mediaType == 'video' ? s.videoCall : s.voiceCall;
    }
    if (last.body.trim().isNotEmpty) {
      final mine = last.senderId == widget.controller.profile?.id;
      final text = parseStickerToken(last.body) != null
          ? s.sentSticker
          : last.body;
      return mine ? '${s.youPrefix}: $text' : text;
    }
    return last.attachments.length > 1 ? s.sentAttachments : s.sentAttachment;
  }

  String _formatTimestamp(String raw, VeilStrings s) {
    final parsed = DateTime.tryParse(raw)?.toLocal();
    if (parsed == null) return '';
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final date = DateTime(parsed.year, parsed.month, parsed.day);
    final diffDays = today.difference(date).inDays;
    if (diffDays == 0) {
      final hh = parsed.hour.toString().padLeft(2, '0');
      final mm = parsed.minute.toString().padLeft(2, '0');
      return '$hh:$mm';
    }
    if (diffDays == 1) return s.yesterday;
    final dd = parsed.day.toString().padLeft(2, '0');
    final mo = parsed.month.toString().padLeft(2, '0');
    return '$dd/$mo';
  }

  Future<void> _showCreateGroupDialog() async {
    final s = VeilStrings(widget.controller.localeCode);
    final titleCtrl = TextEditingController();
    final selected = <String>{};
    final friends = widget.controller.friends;

    final created = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: Text(s.createGroup),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(
                  controller: titleCtrl,
                  decoration: InputDecoration(labelText: s.groupName),
                ),
                const SizedBox(height: 12),
                if (friends.isEmpty)
                  Text(s.noFriendsHint)
                else
                  ...friends.map(
                    (f) => CheckboxListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      secondary: VeilAvatar(
                        controller: widget.controller,
                        userId: f.id,
                        displayName: f.displayName,
                        hasAvatar: f.hasAvatar,
                        radius: 16,
                      ),
                      title: Text(f.displayName),
                      subtitle: Text('@${f.username}'),
                      value: selected.contains(f.id),
                      onChanged: (v) => setState(() {
                        if (v == true) {
                          selected.add(f.id);
                        } else {
                          selected.remove(f.id);
                        }
                      }),
                    ),
                  ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(s.cancel),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(s.create),
            ),
          ],
        ),
      ),
    );

    if (created != true) return;
    final title = titleCtrl.text.trim();
    if (title.isEmpty) return;
    try {
      final conv = await widget.controller.createGroup(
        title,
        selected.toList(),
      );
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => ChatThreadScreen(
            controller: widget.controller,
            conversationId: conv.id,
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _showJoinInviteDialog() async {
    final s = VeilStrings(widget.controller.localeCode);
    final codeCtrl = TextEditingController();
    bool? ok;
    String rawCode = '';
    try {
      ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(s.joinGroup),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: codeCtrl,
                decoration: InputDecoration(labelText: s.inviteCodeOrLink),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                icon: const Icon(Icons.qr_code_scanner_rounded),
                label: Text(s.scanQrCode),
                onPressed: () async {
                  final scanned = await Navigator.of(ctx).push<String>(
                    MaterialPageRoute(
                      builder: (_) => QrScannerScreen(
                        localeCode: widget.controller.localeCode,
                      ),
                    ),
                  );
                  if (scanned == null ||
                      scanned.trim().isEmpty ||
                      !ctx.mounted) {
                    return;
                  }
                  codeCtrl.text = scanned.trim();
                  Navigator.pop(ctx, true);
                },
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(s.cancel),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(s.join),
            ),
          ],
        ),
      );
      rawCode = codeCtrl.text.trim();
    } finally {
      codeCtrl.dispose();
    }
    if (ok != true || rawCode.isEmpty) return;
    try {
      final conv = await widget.controller.joinInvite(rawCode);
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => ChatThreadScreen(
            controller: widget.controller,
            conversationId: conv.id,
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final s = VeilStrings(widget.controller.localeCode);
    final query = _filter.trim().toLowerCase();
    final list = widget.controller.conversations.where((c) {
      if (query.isEmpty) return true;
      return c.displayTitle.toLowerCase().contains(query);
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            VeilLogo(size: 22, color: scheme.primary),
            const SizedBox(width: 10),
            Text(s.tabChats),
          ],
        ),
        actions: [
          IconButton(
            tooltip: s.aiAssistantTitle,
            icon: const Icon(Icons.auto_awesome_outlined),
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) =>
                      AiAssistantScreen(controller: widget.controller),
                ),
              );
            },
          ),
          IconButton(
            tooltip: s.joinGroup,
            icon: const Icon(Icons.link_rounded),
            onPressed: _showJoinInviteDialog,
          ),
          IconButton(
            tooltip: s.createGroup,
            icon: const Icon(Icons.group_add_outlined),
            onPressed: _showCreateGroupDialog,
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: Column(
        children: [
          if (!widget.controller.wsConnected)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 16),
              color: scheme.secondaryContainer.withValues(alpha: 0.7),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  SizedBox(
                    width: 12,
                    height: 12,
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
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 10),
            child: TextField(
              onChanged: (v) => setState(() => _filter = v),
              decoration: InputDecoration(
                hintText: s.filterConversations,
                prefixIcon: const Icon(Icons.search_rounded),
                isDense: true,
                filled: true,
                fillColor: scheme.surfaceContainerHigh.withValues(alpha: 0.55),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(24),
                  borderSide: BorderSide.none,
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(24),
                  borderSide: BorderSide.none,
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(24),
                  borderSide: BorderSide(color: scheme.primary, width: 1.2),
                ),
              ),
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: widget.controller.loadConversations,
              child: list.isEmpty
                  ? ListView(
                      padding: const EdgeInsets.symmetric(horizontal: 32),
                      children: [
                        const SizedBox(height: 96),
                        Center(
                          child: Container(
                            width: 72,
                            height: 72,
                            decoration: BoxDecoration(
                              color: scheme.primaryContainer.withValues(
                                alpha: 0.65,
                              ),
                              shape: BoxShape.circle,
                            ),
                            child: Icon(
                              Icons.chat_bubble_outline_rounded,
                              size: 32,
                              color: scheme.onPrimaryContainer,
                            ),
                          ),
                        ),
                        const SizedBox(height: 16),
                        Text(
                          widget.controller.loadingConversations
                              ? 'Loading…'
                              : s.noConversations,
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          s.noConversationsHint,
                          textAlign: TextAlign.center,
                          style: TextStyle(color: scheme.onSurfaceVariant),
                        ),
                      ],
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 4,
                      ),
                      itemCount: list.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 4),
                      itemBuilder: (context, index) {
                        final conv = list[index];
                        final isGroup = conv.kind == 'group';
                        final hasUnread = conv.unreadCount > 0;
                        final ts = _formatTimestamp(
                          conv.lastMessage?.createdAt ?? conv.updatedAt,
                          s,
                        );
                        return Material(
                          color: hasUnread
                              ? scheme.primaryContainer.withValues(alpha: 0.22)
                              : Colors.transparent,
                          borderRadius: BorderRadius.circular(18),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(18),
                            onTap: () {
                              Navigator.of(context).push(
                                MaterialPageRoute(
                                  builder: (_) => ChatThreadScreen(
                                    controller: widget.controller,
                                    conversationId: conv.id,
                                  ),
                                ),
                              );
                            },
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 10,
                              ),
                              child: Row(
                                children: [
                                  VeilAvatar(
                                    controller: widget.controller,
                                    userId: conv.peer?.id,
                                    displayName: conv.displayTitle,
                                    hasAvatar: conv.peer?.hasAvatar ?? false,
                                    isGroup: isGroup,
                                    radius: 25,
                                    presenceStatus: conv.peer?.presenceStatus,
                                  ),
                                  const SizedBox(width: 14),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Expanded(
                                              child: Text(
                                                conv.displayTitle,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: TextStyle(
                                                  fontSize: 15.5,
                                                  fontWeight: hasUnread
                                                      ? FontWeight.w800
                                                      : FontWeight.w600,
                                                ),
                                              ),
                                            ),
                                            if (conv.muted) ...[
                                              const SizedBox(width: 4),
                                              Icon(
                                                Icons
                                                    .notifications_off_outlined,
                                                size: 15,
                                                color: scheme.onSurfaceVariant,
                                              ),
                                            ],
                                            if (ts.isNotEmpty) ...[
                                              const SizedBox(width: 6),
                                              Text(
                                                ts,
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: hasUnread
                                                      ? FontWeight.w700
                                                      : FontWeight.w400,
                                                  color: hasUnread
                                                      ? scheme.primary
                                                      : scheme.onSurfaceVariant,
                                                ),
                                              ),
                                            ],
                                          ],
                                        ),
                                        const SizedBox(height: 3),
                                        Row(
                                          children: [
                                            Expanded(
                                              child: Text(
                                                _preview(conv, s),
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: TextStyle(
                                                  fontSize: 13.5,
                                                  fontWeight: hasUnread
                                                      ? FontWeight.w600
                                                      : FontWeight.w400,
                                                  color: hasUnread
                                                      ? scheme.onSurface
                                                      : scheme.onSurfaceVariant,
                                                ),
                                              ),
                                            ),
                                            if (hasUnread) ...[
                                              const SizedBox(width: 8),
                                              Container(
                                                constraints:
                                                    const BoxConstraints(
                                                      minWidth: 22,
                                                    ),
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                      horizontal: 7,
                                                      vertical: 2,
                                                    ),
                                                decoration: BoxDecoration(
                                                  color: conv.muted
                                                      ? scheme.outlineVariant
                                                      : scheme.primary,
                                                  borderRadius:
                                                      BorderRadius.circular(12),
                                                ),
                                                alignment: Alignment.center,
                                                child: Text(
                                                  conv.unreadCount > 99
                                                      ? '99+'
                                                      : '${conv.unreadCount}',
                                                  style: TextStyle(
                                                    fontSize: 11.5,
                                                    color: conv.muted
                                                        ? scheme.onSurface
                                                        : scheme.onPrimary,
                                                    fontWeight: FontWeight.w700,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ],
                                        ),
                                      ],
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
          ),
        ],
      ),
    );
  }
}
