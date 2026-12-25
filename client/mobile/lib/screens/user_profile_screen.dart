import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';
import '../models/veil_models.dart';
import '../state/veil_controller.dart';
import '../widgets/veil_avatar.dart';
import 'chat_thread_screen.dart';

class UserProfileScreen extends StatefulWidget {
  const UserProfileScreen({
    super.key,
    required this.controller,
    this.username,
    this.userId,
    this.onEditSelf,
  });

  final VeilController controller;
  final String? username;
  final String? userId;
  final VoidCallback? onEditSelf;

  @override
  State<UserProfileScreen> createState() => _UserProfileScreenState();
}

class _UserProfileScreenState extends State<UserProfileScreen> {
  PublicUserProfile? _profile;
  bool _loading = true;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final profile = widget.username != null && widget.username!.isNotEmpty
          ? await widget.controller.getUserProfileByUsername(widget.username!)
          : await widget.controller.getUserProfile(widget.userId ?? '');
      if (!mounted) return;
      setState(() => _profile = profile);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _run(Future<void> Function() action) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await action();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _shortDate(String? iso) {
    if (iso == null || iso.length < 10) return '';
    return iso.substring(0, 10);
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    final s = VeilStrings(c.localeCode);
    final scheme = Theme.of(context).colorScheme;
    final p = _profile;

    return Scaffold(
      appBar: AppBar(title: Text(p != null ? '@${p.username}' : '')),
      body: _loading && p == null
          ? const Center(child: CircularProgressIndicator())
          : _error != null || p == null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      Icons.person_off_outlined,
                      size: 48,
                      color: scheme.onSurfaceVariant,
                    ),
                    const SizedBox(height: 12),
                    Text(_error ?? s.profileUnavailable),
                  ],
                ),
              ),
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
                children: [
                  Card(
                    clipBehavior: Clip.antiAlias,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Container(
                          height: 136,
                          decoration: BoxDecoration(
                            gradient: LinearGradient(
                              colors: [
                                scheme.primaryContainer,
                                scheme.secondaryContainer,
                              ],
                              begin: Alignment.topLeft,
                              end: Alignment.bottomRight,
                            ),
                          ),
                          child: p.hasBanner
                              ? Image.network(
                                  p.self
                                      ? c.myBannerUrl()
                                      : c.userBannerUrl(p.id),
                                  headers: c.accessToken != null
                                      ? {
                                          'Authorization':
                                              'Bearer ${c.accessToken}',
                                        }
                                      : null,
                                  fit: BoxFit.cover,
                                  errorBuilder: (_, _, _) =>
                                      const SizedBox.shrink(),
                                )
                              : null,
                        ),
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Transform.translate(
                                offset: const Offset(0, -30),
                                child: Row(
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.all(4),
                                      decoration: BoxDecoration(
                                        color: scheme.surfaceContainerLowest,
                                        shape: BoxShape.circle,
                                      ),
                                      child: VeilAvatar(
                                        controller: c,
                                        userId: p.self ? null : p.id,
                                        isMe: p.self,
                                        displayName: p.displayName,
                                        hasAvatar: p.hasAvatar,
                                        radius: 36,
                                        presenceStatus:
                                            p.self || p.relationship == 'friends'
                                            ? p.presenceStatus
                                            : null,
                                      ),
                                    ),
                                    const Spacer(),
                                    if (p.self && widget.onEditSelf != null)
                                      FilledButton.tonalIcon(
                                        onPressed: () {
                                          Navigator.pop(context);
                                          widget.onEditSelf!();
                                        },
                                        icon: const Icon(
                                          Icons.edit_outlined,
                                          size: 18,
                                        ),
                                        label: Text(s.editProfile),
                                      ),
                                  ],
                                ),
                              ),
                              Transform.translate(
                                offset: const Offset(0, -16),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      p.displayName,
                                      style: const TextStyle(
                                        fontSize: 22,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      '@${p.username}',
                                      style: TextStyle(
                                        color: scheme.onSurfaceVariant,
                                      ),
                                    ),
                                    if (p.statusText != null &&
                                        p.statusText!.isNotEmpty) ...[
                                      const SizedBox(height: 8),
                                      Chip(
                                        label: Text(p.statusText!),
                                        visualDensity: VisualDensity.compact,
                                      ),
                                    ],
                                    if (p.bio != null && p.bio!.isNotEmpty) ...[
                                      const SizedBox(height: 12),
                                      Text(
                                        s.about.toUpperCase(),
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w700,
                                          color: scheme.onSurfaceVariant,
                                        ),
                                      ),
                                      const SizedBox(height: 4),
                                      Text(p.bio!),
                                    ],
                                    if (p.createdAt != null) ...[
                                      const SizedBox(height: 10),
                                      Text(
                                        '${s.memberSince}: ${_shortDate(p.createdAt)}',
                                        style: TextStyle(
                                          fontSize: 12,
                                          color: scheme.onSurfaceVariant,
                                        ),
                                      ),
                                    ],
                                    if (p.friendsSince != null) ...[
                                      const SizedBox(height: 2),
                                      Text(
                                        '${s.friendsSince}: ${_shortDate(p.friendsSince)}',
                                        style: TextStyle(
                                          fontSize: 12,
                                          color: scheme.onSurfaceVariant,
                                        ),
                                      ),
                                    ],
                                    if (!p.self) ...[
                                      const SizedBox(height: 14),
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 8,
                                        children: [
                                          if (p.relationship == 'friends') ...[
                                            FilledButton.icon(
                                              onPressed: _busy
                                                  ? null
                                                  : () => _run(() async {
                                                      final conv = await c
                                                          .openDirect(p.id);
                                                      if (!context.mounted) {
                                                        return;
                                                      }
                                                      Navigator.push(
                                                        context,
                                                        MaterialPageRoute<void>(
                                                          builder: (_) =>
                                                              ChatThreadScreen(
                                                                controller: c,
                                                                conversationId:
                                                                    conv.id,
                                                              ),
                                                        ),
                                                      );
                                                    }),
                                              icon: const Icon(
                                                Icons.chat_bubble_outline,
                                                size: 18,
                                              ),
                                              label: Text(s.messageAction),
                                            ),
                                            OutlinedButton(
                                              onPressed: _busy
                                                  ? null
                                                  : () => _run(() async {
                                                      await c.removeFriend(
                                                        p.id,
                                                      );
                                                      await _load();
                                                    }),
                                              child: Text(s.removeFriend),
                                            ),
                                          ] else if (p.relationship ==
                                              'incoming_request') ...[
                                            FilledButton(
                                              onPressed:
                                                  _busy || p.requestId == null
                                                  ? null
                                                  : () => _run(() async {
                                                      await c.acceptRequest(
                                                        p.requestId!,
                                                      );
                                                      await _load();
                                                    }),
                                              child: Text(s.accept),
                                            ),
                                            OutlinedButton(
                                              onPressed:
                                                  _busy || p.requestId == null
                                                  ? null
                                                  : () => _run(() async {
                                                      await c.rejectRequest(
                                                        p.requestId!,
                                                      );
                                                      await _load();
                                                    }),
                                              child: Text(s.decline),
                                            ),
                                          ] else if (p.relationship ==
                                              'outgoing_request') ...[
                                            OutlinedButton(
                                              onPressed:
                                                  _busy || p.requestId == null
                                                  ? null
                                                  : () => _run(() async {
                                                      await c.cancelRequest(
                                                        p.requestId!,
                                                      );
                                                      await _load();
                                                    }),
                                              child: Text(s.cancelRequest),
                                            ),
                                          ] else ...[
                                            FilledButton.icon(
                                              onPressed: _busy
                                                  ? null
                                                  : () => _run(() async {
                                                      await c.sendFriendRequest(
                                                        p.id,
                                                      );
                                                      await _load();
                                                    }),
                                              icon: const Icon(
                                                Icons.person_add_outlined,
                                                size: 18,
                                              ),
                                              label: Text(s.addFriend),
                                            ),
                                          ],
                                          TextButton(
                                            style: TextButton.styleFrom(
                                              foregroundColor: scheme.error,
                                            ),
                                            onPressed: _busy
                                                ? null
                                                : () => _run(() async {
                                                    await c.blockUser(p.id);
                                                    if (context.mounted) {
                                                      Navigator.pop(context);
                                                    }
                                                  }),
                                            child: Text(s.block),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (!p.self) ...[
                    const SizedBox(height: 16),
                    Text(
                      '${s.mutualFriends.toUpperCase()} (${p.mutualFriendCount})',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.6,
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Card(
                      child: p.mutualFriends.isEmpty
                          ? Padding(
                              padding: const EdgeInsets.all(14),
                              child: Text(
                                s.noMutualFriends,
                                style: TextStyle(color: scheme.onSurfaceVariant),
                              ),
                            )
                          : Column(
                              children: [
                                for (final f in p.mutualFriends)
                                  ListTile(
                                    leading: VeilAvatar(
                                      controller: c,
                                      userId: f.id,
                                      displayName: f.displayName,
                                      hasAvatar: f.hasAvatar,
                                      radius: 18,
                                    ),
                                    title: Text(f.displayName),
                                    subtitle: Text('@${f.username}'),
                                    onTap: () => Navigator.push(
                                      context,
                                      MaterialPageRoute<void>(
                                        builder: (_) => UserProfileScreen(
                                          controller: c,
                                          username: f.username,
                                        ),
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                    ),
                    const SizedBox(height: 16),
                    Text(
                      '${s.mutualGroups.toUpperCase()} (${p.mutualGroupCount})',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.6,
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Card(
                      child: p.mutualGroups.isEmpty
                          ? Padding(
                              padding: const EdgeInsets.all(14),
                              child: Text(
                                s.noMutualGroups,
                                style: TextStyle(color: scheme.onSurfaceVariant),
                              ),
                            )
                          : Column(
                              children: [
                                for (final g in p.mutualGroups)
                                  ListTile(
                                    leading: CircleAvatar(
                                      backgroundColor: scheme.primaryContainer,
                                      child: Icon(
                                        Icons.groups_rounded,
                                        color: scheme.onPrimaryContainer,
                                        size: 20,
                                      ),
                                    ),
                                    title: Text(g.title),
                                    subtitle: Text(
                                      '${g.memberCount} ${s.membersLabel}',
                                    ),
                                    onTap: () => Navigator.push(
                                      context,
                                      MaterialPageRoute<void>(
                                        builder: (_) => ChatThreadScreen(
                                          controller: c,
                                          conversationId: g.id,
                                        ),
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                    ),
                  ],
                ],
              ),
            ),
    );
  }
}
