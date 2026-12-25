import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';
import '../models/veil_models.dart';
import '../state/veil_controller.dart';
import '../widgets/veil_avatar.dart';
import 'chat_thread_screen.dart';
import 'user_profile_screen.dart';

class FriendsTab extends StatefulWidget {
  const FriendsTab({super.key, required this.controller});

  final VeilController controller;

  @override
  State<FriendsTab> createState() => _FriendsTabState();
}

class _FriendsTabState extends State<FriendsTab> {
  final _searchCtrl = TextEditingController();
  int _segment = 0;
  List<UserSearchResult> _results = [];
  bool _searching = false;

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _search() async {
    final q = _searchCtrl.text.trim();
    if (q.length < 2) return;
    setState(() => _searching = true);
    try {
      final res = await widget.controller.searchUsers(q);
      if (!mounted) return;
      setState(() => _results = res);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  Future<void> _openDirect(String peerId) async {
    try {
      final conv = await widget.controller.openDirect(peerId);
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
    final c = widget.controller;
    final s = VeilStrings(c.localeCode);
    return Scaffold(
      appBar: AppBar(title: Text(s.tabFriends)),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: SegmentedButton<int>(
                showSelectedIcon: false,
                segments: [
                  ButtonSegment(
                    value: 0,
                    label: Text('${s.segFriends} (${c.friends.length})'),
                  ),
                  ButtonSegment(
                    value: 1,
                    label: Text('${s.segRequests} (${c.pendingRequestCount})'),
                  ),
                  ButtonSegment(value: 2, label: Text(s.segFind)),
                  ButtonSegment(value: 3, label: Text(s.segBlocked)),
                ],
                selected: {_segment},
                onSelectionChanged: (sel) =>
                    setState(() => _segment = sel.first),
              ),
            ),
          ),
          Expanded(
            child: switch (_segment) {
              0 => _buildFriends(c, s),
              1 => _buildRequests(c, s),
              2 => _buildSearch(c, s),
              _ => _buildBlocked(c, s),
            },
          ),
        ],
      ),
    );
  }

  Widget _emptyState(IconData icon, String title, {String? hint}) {
    final scheme = Theme.of(context).colorScheme;
    return ListView(
      padding: const EdgeInsets.symmetric(horizontal: 32),
      children: [
        const SizedBox(height: 88),
        Center(
          child: Container(
            width: 68,
            height: 68,
            decoration: BoxDecoration(
              color: scheme.surfaceContainerHigh,
              shape: BoxShape.circle,
            ),
            child: Icon(icon, size: 30, color: scheme.onSurfaceVariant),
          ),
        ),
        const SizedBox(height: 14),
        Text(
          title,
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.titleMedium?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        if (hint != null) ...[
          const SizedBox(height: 6),
          Text(
            hint,
            textAlign: TextAlign.center,
            style: TextStyle(color: scheme.onSurfaceVariant),
          ),
        ],
      ],
    );
  }

  Widget _buildFriends(VeilController c, VeilStrings s) {
    final scheme = Theme.of(context).colorScheme;
    if (c.friends.isEmpty) {
      return RefreshIndicator(
        onRefresh: c.refreshSocial,
        child: _emptyState(
          Icons.people_outline_rounded,
          s.noFriends,
          hint: s.noFriendsHint,
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: c.refreshSocial,
      child: ListView.builder(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        itemCount: c.friends.length,
        itemBuilder: (context, index) {
          final f = c.friends[index];
          final statusText = switch (f.presenceStatus) {
            'online' => s.online,
            'away' => s.away,
            _ => s.offline,
          };
          return Card(
            margin: const EdgeInsets.only(bottom: 8),
            child: ListTile(
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 14,
                vertical: 4,
              ),
              leading: VeilAvatar(
                controller: c,
                userId: f.id,
                displayName: f.displayName,
                hasAvatar: f.hasAvatar,
                radius: 22,
                presenceStatus: f.presenceStatus,
              ),
              title: Text(
                f.displayName,
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              subtitle: Text(
                '@${f.username} · $statusText',
                style: TextStyle(
                  color: f.presenceStatus == 'online'
                      ? scheme.primary
                      : scheme.onSurfaceVariant,
                ),
              ),
              trailing: PopupMenuButton<String>(
                onSelected: (value) async {
                  if (value == 'profile') {
                    Navigator.push(
                      context,
                      MaterialPageRoute<void>(
                        builder: (_) => UserProfileScreen(
                          controller: c,
                          username: f.username,
                        ),
                      ),
                    );
                  } else if (value == 'message') {
                    await _openDirect(f.id);
                  } else if (value == 'remove') {
                    await c.removeFriend(f.id);
                  } else if (value == 'block') {
                    await c.blockUser(f.id);
                  }
                },
                itemBuilder: (_) => [
                  PopupMenuItem(
                    value: 'profile',
                    child: Text(s.viewProfile),
                  ),
                  PopupMenuItem(value: 'message', child: Text(s.messageAction)),
                  PopupMenuItem(value: 'remove', child: Text(s.removeFriend)),
                  PopupMenuItem(value: 'block', child: Text(s.block)),
                ],
              ),
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) =>
                      UserProfileScreen(controller: c, username: f.username),
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildRequests(VeilController c, VeilStrings s) {
    final scheme = Theme.of(context).colorScheme;
    return RefreshIndicator(
      onRefresh: c.refreshSocial,
      child: ListView(
        padding: const EdgeInsets.all(14),
        children: [
          Text(
            '${s.incoming} (${c.incomingRequests.length})',
            style: Theme.of(context).textTheme.titleSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 8),
          if (c.incomingRequests.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Text(
                s.noIncoming,
                style: TextStyle(color: scheme.onSurfaceVariant),
              ),
            )
          else
            Card(
              child: Column(
                children: [
                  for (final req in c.incomingRequests)
                    ListTile(
                      leading: VeilAvatar(
                        controller: c,
                        userId: req.peer.id,
                        displayName: req.peer.displayName,
                        hasAvatar: req.peer.hasAvatar,
                        radius: 20,
                      ),
                      title: Text(
                        req.peer.displayName,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      subtitle: Text('@${req.peer.username}'),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          IconButton(
                            icon: const Icon(Icons.close_rounded),
                            onPressed: () => c.rejectRequest(req.id),
                          ),
                          IconButton.filledTonal(
                            icon: const Icon(Icons.check_rounded),
                            onPressed: () => c.acceptRequest(req.id),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          const SizedBox(height: 20),
          Text(
            '${s.outgoing} (${c.outgoingRequests.length})',
            style: Theme.of(context).textTheme.titleSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 8),
          if (c.outgoingRequests.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Text(
                s.noOutgoing,
                style: TextStyle(color: scheme.onSurfaceVariant),
              ),
            )
          else
            Card(
              child: Column(
                children: [
                  for (final req in c.outgoingRequests)
                    ListTile(
                      leading: VeilAvatar(
                        controller: c,
                        userId: req.peer.id,
                        displayName: req.peer.displayName,
                        hasAvatar: req.peer.hasAvatar,
                        radius: 20,
                      ),
                      title: Text(
                        req.peer.displayName,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      subtitle: Text('@${req.peer.username}'),
                      trailing: TextButton(
                        onPressed: () => c.cancelRequest(req.id),
                        child: Text(s.cancel),
                      ),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildSearch(VeilController c, VeilStrings s) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 4, 14, 12),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _searchCtrl,
                  onSubmitted: (_) => _search(),
                  decoration: InputDecoration(
                    hintText: s.searchUsersHint,
                    prefixIcon: const Icon(Icons.search_rounded),
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: _searching ? null : _search,
                child: Text(s.search),
              ),
            ],
          ),
        ),
        Expanded(
          child: _results.isEmpty
              ? _emptyState(Icons.person_search_rounded, s.noFriendsHint)
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  itemCount: _results.length,
                  itemBuilder: (context, index) {
                    final user = _results[index];
                    return Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        onTap: () => Navigator.push(
                          context,
                          MaterialPageRoute<void>(
                            builder: (_) => UserProfileScreen(
                              controller: c,
                              username: user.username,
                            ),
                          ),
                        ),
                        leading: VeilAvatar(
                          controller: c,
                          userId: user.id,
                          displayName: user.displayName,
                          hasAvatar: user.hasAvatar,
                          radius: 20,
                        ),
                        title: Text(
                          user.displayName,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text('@${user.username}'),
                        trailing: switch (user.relationship) {
                          'friends' => Chip(label: Text(s.segFriends)),
                          'outgoing_request' => Chip(label: Text(s.pending)),
                          'incoming_request' => FilledButton.tonal(
                            onPressed: user.requestId == null
                                ? null
                                : () async {
                                    await c.acceptRequest(user.requestId!);
                                    await _search();
                                  },
                            child: Text(s.accept),
                          ),
                          _ => FilledButton.tonal(
                            onPressed: () async {
                              await c.sendFriendRequest(user.id);
                              await _search();
                            },
                            child: Text(s.add),
                          ),
                        },
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildBlocked(VeilController c, VeilStrings s) {
    if (c.blockedUsers.isEmpty) {
      return _emptyState(Icons.block_rounded, s.noBlocked);
    }
    return ListView.builder(
      padding: const EdgeInsets.symmetric(horizontal: 14),
      itemCount: c.blockedUsers.length,
      itemBuilder: (context, index) {
        final b = c.blockedUsers[index];
        return Card(
          margin: const EdgeInsets.only(bottom: 8),
          child: ListTile(
            leading: VeilAvatar(
              controller: c,
              userId: b.id,
              displayName: b.displayName,
              hasAvatar: b.hasAvatar,
              radius: 20,
            ),
            title: Text(
              b.displayName,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            subtitle: Text('@${b.username}'),
            trailing: TextButton(
              onPressed: () => c.unblockUser(b.id),
              child: Text(s.unblock),
            ),
          ),
        );
      },
    );
  }
}
