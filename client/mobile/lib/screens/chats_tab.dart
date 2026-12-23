import 'package:material_ui/material_ui.dart';

import '../models/veil_models.dart';
import '../state/veil_controller.dart';
import 'chat_thread_screen.dart';

class ChatsTab extends StatefulWidget {
  const ChatsTab({super.key, required this.controller});

  final VeilController controller;

  @override
  State<ChatsTab> createState() => _ChatsTabState();
}

class _ChatsTabState extends State<ChatsTab> {
  String _filter = '';

  String _preview(ConversationView conv) {
    final last = conv.lastMessage;
    if (last == null) return 'No messages yet';
    if (last.deletedAt != null) return 'Message deleted';
    if (last.kind == 'call') {
      return last.call?.mediaType == 'video' ? 'Video call' : 'Voice call';
    }
    if (last.body.trim().isNotEmpty) {
      final mine = last.senderId == widget.controller.profile?.id;
      return mine ? 'You: ${last.body}' : last.body;
    }
    return last.attachments.length > 1 ? 'Sent attachments' : 'Sent an attachment';
  }

  Future<void> _showCreateGroupDialog() async {
    final titleCtrl = TextEditingController();
    final selected = <String>{};
    final friends = widget.controller.friends;

    final created = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Create group'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(
                  controller: titleCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Group name',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                if (friends.isEmpty)
                  const Text('You can create a group and share an invite link later.')
                else
                  ...friends.map(
                    (f) => CheckboxListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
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
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Create'),
            ),
          ],
        ),
      ),
    );

    if (created != true) return;
    final title = titleCtrl.text.trim();
    if (title.isEmpty) return;
    try {
      final conv = await widget.controller.createGroup(title, selected.toList());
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
    final codeCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Join group'),
        content: TextField(
          controller: codeCtrl,
          decoration: const InputDecoration(
            labelText: 'Invite code or link',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Join'),
          ),
        ],
      ),
    );
    if (ok != true || codeCtrl.text.trim().isEmpty) return;
    try {
      final conv = await widget.controller.joinInvite(codeCtrl.text);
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
    final query = _filter.trim().toLowerCase();
    final list = widget.controller.conversations.where((c) {
      if (query.isEmpty) return true;
      return c.displayTitle.toLowerCase().contains(query);
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Chats'),
        actions: [
          IconButton(
            tooltip: 'Join group',
            icon: const Icon(Icons.link),
            onPressed: _showJoinInviteDialog,
          ),
          IconButton(
            tooltip: 'New group',
            icon: const Icon(Icons.group_add_outlined),
            onPressed: _showCreateGroupDialog,
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: TextField(
              onChanged: (v) => setState(() => _filter = v),
              decoration: InputDecoration(
                hintText: 'Filter conversations…',
                prefixIcon: const Icon(Icons.search),
                isDense: true,
                filled: true,
                fillColor: scheme.surfaceContainerHighest.withValues(alpha: 0.5),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(24),
                  borderSide: BorderSide.none,
                ),
              ),
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: widget.controller.loadConversations,
              child: list.isEmpty
                  ? ListView(
                      children: [
                        const SizedBox(height: 120),
                        Center(
                          child: Text(
                            widget.controller.loadingConversations
                                ? 'Loading…'
                                : 'No conversations yet.',
                            style: TextStyle(color: scheme.onSurfaceVariant),
                          ),
                        ),
                      ],
                    )
                  : ListView.builder(
                      itemCount: list.length,
                      itemBuilder: (context, index) {
                        final conv = list[index];
                        final isGroup = conv.kind == 'group';
                        final online = !isGroup && (conv.peer?.online ?? false);
                        return ListTile(
                          leading: Stack(
                            children: [
                              CircleAvatar(
                                child: isGroup
                                    ? const Icon(Icons.groups_outlined)
                                    : Text(
                                        conv.displayTitle.isNotEmpty
                                            ? conv.displayTitle[0].toUpperCase()
                                            : '?',
                                      ),
                              ),
                              if (online)
                                Positioned(
                                  right: 0,
                                  bottom: 0,
                                  child: Container(
                                    width: 11,
                                    height: 11,
                                    decoration: BoxDecoration(
                                      color: Colors.green,
                                      shape: BoxShape.circle,
                                      border: Border.all(
                                        color: scheme.surface,
                                        width: 2,
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          title: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  conv.displayTitle,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              if (conv.muted)
                                Icon(
                                  Icons.notifications_off_outlined,
                                  size: 16,
                                  color: scheme.onSurfaceVariant,
                                ),
                            ],
                          ),
                          subtitle: Text(
                            _preview(conv),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          trailing: conv.unreadCount > 0
                              ? Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 3,
                                  ),
                                  decoration: BoxDecoration(
                                    color: scheme.primary,
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Text(
                                    '${conv.unreadCount}',
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: scheme.onPrimary,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                )
                              : null,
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
