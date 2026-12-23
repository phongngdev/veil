import 'package:material_ui/material_ui.dart';

import '../models/veil_models.dart';
import '../state/veil_controller.dart';
import 'chat_thread_screen.dart';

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
    return Scaffold(
      appBar: AppBar(title: const Text('Friends')),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            child: SegmentedButton<int>(
              showSelectedIcon: false,
              segments: [
                ButtonSegment(
                  value: 0,
                  label: Text('Friends (${c.friends.length})'),
                ),
                ButtonSegment(
                  value: 1,
                  label: Text('Requests (${c.pendingRequestCount})'),
                ),
                const ButtonSegment(value: 2, label: Text('Find')),
                const ButtonSegment(value: 3, label: Text('Blocked')),
              ],
              selected: {_segment},
              onSelectionChanged: (s) => setState(() => _segment = s.first),
            ),
          ),
          Expanded(
            child: switch (_segment) {
              0 => _buildFriends(c),
              1 => _buildRequests(c),
              2 => _buildSearch(c),
              _ => _buildBlocked(c),
            },
          ),
        ],
      ),
    );
  }

  Widget _buildFriends(VeilController c) {
    if (c.friends.isEmpty) {
      return const Center(child: Text('No friends yet.'));
    }
    return RefreshIndicator(
      onRefresh: c.refreshSocial,
      child: ListView.builder(
        itemCount: c.friends.length,
        itemBuilder: (context, index) {
          final f = c.friends[index];
          return ListTile(
            leading: CircleAvatar(
              child: Text(
                f.displayName.isNotEmpty ? f.displayName[0].toUpperCase() : '?',
              ),
            ),
            title: Text(f.displayName),
            subtitle: Text('@${f.username} · ${f.online ? 'Online' : 'Offline'}'),
            trailing: PopupMenuButton<String>(
              onSelected: (value) async {
                if (value == 'message') {
                  await _openDirect(f.id);
                } else if (value == 'remove') {
                  await c.removeFriend(f.id);
                } else if (value == 'block') {
                  await c.blockUser(f.id);
                }
              },
              itemBuilder: (_) => const [
                PopupMenuItem(value: 'message', child: Text('Message')),
                PopupMenuItem(value: 'remove', child: Text('Remove friend')),
                PopupMenuItem(value: 'block', child: Text('Block')),
              ],
            ),
            onTap: () => _openDirect(f.id),
          );
        },
      ),
    );
  }

  Widget _buildRequests(VeilController c) {
    return RefreshIndicator(
      onRefresh: c.refreshSocial,
      child: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          Text(
            'Incoming (${c.incomingRequests.length})',
            style: Theme.of(context).textTheme.titleSmall,
          ),
          const SizedBox(height: 6),
          if (c.incomingRequests.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Text('No incoming requests.'),
            )
          else
            for (final req in c.incomingRequests)
              ListTile(
                title: Text(req.peer.displayName),
                subtitle: Text('@${req.peer.username}'),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: () => c.rejectRequest(req.id),
                    ),
                    IconButton(
                      icon: const Icon(Icons.check),
                      onPressed: () => c.acceptRequest(req.id),
                    ),
                  ],
                ),
              ),
          const SizedBox(height: 16),
          Text(
            'Sent (${c.outgoingRequests.length})',
            style: Theme.of(context).textTheme.titleSmall,
          ),
          const SizedBox(height: 6),
          if (c.outgoingRequests.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Text('No sent requests.'),
            )
          else
            for (final req in c.outgoingRequests)
              ListTile(
                title: Text(req.peer.displayName),
                subtitle: Text('@${req.peer.username}'),
                trailing: TextButton(
                  onPressed: () => c.cancelRequest(req.id),
                  child: const Text('Cancel'),
                ),
              ),
        ],
      ),
    );
  }

  Widget _buildSearch(VeilController c) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _searchCtrl,
                  onSubmitted: (_) => _search(),
                  decoration: const InputDecoration(
                    hintText: 'Search username or display name…',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: _searching ? null : _search,
                child: const Text('Search'),
              ),
            ],
          ),
        ),
        Expanded(
          child: ListView.builder(
            itemCount: _results.length,
            itemBuilder: (context, index) {
              final user = _results[index];
              return ListTile(
                title: Text(user.displayName),
                subtitle: Text('@${user.username}'),
                trailing: switch (user.relationship) {
                  'friends' => const Chip(label: Text('Friends')),
                  'outgoing_request' => const Chip(label: Text('Pending')),
                  'incoming_request' => FilledButton.tonal(
                    onPressed: user.requestId == null
                        ? null
                        : () async {
                            await c.acceptRequest(user.requestId!);
                            await _search();
                          },
                    child: const Text('Accept'),
                  ),
                  _ => FilledButton.tonal(
                    onPressed: () async {
                      await c.sendFriendRequest(user.id);
                      await _search();
                    },
                    child: const Text('Add'),
                  ),
                },
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _buildBlocked(VeilController c) {
    if (c.blockedUsers.isEmpty) {
      return const Center(child: Text('No blocked users.'));
    }
    return ListView.builder(
      itemCount: c.blockedUsers.length,
      itemBuilder: (context, index) {
        final b = c.blockedUsers[index];
        return ListTile(
          title: Text(b.displayName),
          subtitle: Text('@${b.username}'),
          trailing: TextButton(
            onPressed: () => c.unblockUser(b.id),
            child: const Text('Unblock'),
          ),
        );
      },
    );
  }
}
