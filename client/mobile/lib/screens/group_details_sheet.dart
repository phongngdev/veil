import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../core/veil_l10n.dart';
import '../models/veil_models.dart';
import '../state/veil_controller.dart';
import '../widgets/veil_avatar.dart';

class GroupDetailsSheet extends StatefulWidget {
  const GroupDetailsSheet({
    super.key,
    required this.controller,
    required this.conversation,
    required this.onLeft,
  });

  final VeilController controller;
  final ConversationView conversation;
  final VoidCallback onLeft;

  @override
  State<GroupDetailsSheet> createState() => _GroupDetailsSheetState();
}

class _GroupDetailsSheetState extends State<GroupDetailsSheet> {
  List<GroupMemberView> _members = [];
  List<GroupInviteView> _invites = [];
  bool _loading = true;
  bool _creatingInvite = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final members = await widget.controller.groupMembers(
        widget.conversation.id,
      );
      List<GroupInviteView> invites = [];
      try {
        invites = await widget.controller.listInvites(widget.conversation.id);
      } catch (_) {
        // Members without invite permission simply won't see links.
      }
      if (!mounted) return;
      setState(() {
        _members = members;
        _invites = invites;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  Future<void> _createInvite() async {
    setState(() => _creatingInvite = true);
    try {
      final inv = await widget.controller.createInvite(widget.conversation.id);
      if (!mounted) return;
      setState(() => _invites = [inv, ..._invites]);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _creatingInvite = false);
    }
  }

  Future<void> _copyCode(String code, VeilStrings s) async {
    await Clipboard.setData(ClipboardData(text: code));
    if (!mounted) return;
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(s.copied)));
  }

  Future<void> _showInviteQr(String code, VeilStrings s) async {
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.groupQrCode),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
              ),
              child: SizedBox(
                width: 220,
                height: 220,
                child: QrImageView(
                  data: code,
                  version: QrVersions.auto,
                  size: 220,
                ),
              ),
            ),
            const SizedBox(height: 12),
            SelectableText(
              code,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontFamily: 'monospace',
                fontWeight: FontWeight.w600,
                letterSpacing: 0.4,
              ),
            ),
          ],
        ),
        actions: [
          TextButton.icon(
            onPressed: () => _copyCode(code, s),
            icon: const Icon(Icons.copy_rounded, size: 18),
            label: Text(s.copy),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(s.close),
          ),
        ],
      ),
    );
  }

  Future<void> _leaveOrDissolve(VeilStrings s) async {
    final isOwner = widget.conversation.myRole == 'owner';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isOwner ? s.dissolveGroup : s.leaveGroup),
        content: Text(isOwner ? s.dissolveConfirm : s.leaveConfirm),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(s.cancel),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
              foregroundColor: Theme.of(context).colorScheme.onError,
            ),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(isOwner ? s.dissolveGroup : s.leaveGroup),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await widget.controller.leaveGroup(
        widget.conversation.id,
        dissolve: isOwner,
      );
      if (!mounted) return;
      Navigator.pop(context);
      widget.onLeft();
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
    final conv = widget.conversation;
    final isOwner = conv.myRole == 'owner';

    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.78,
        ),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  VeilAvatar(
                    controller: widget.controller,
                    displayName: conv.displayTitle,
                    isGroup: true,
                    radius: 28,
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          conv.displayTitle,
                          style: Theme.of(context).textTheme.titleLarge
                              ?.copyWith(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${conv.memberCount} ${s.membersLabel}${conv.myRole != null ? ' · ${conv.myRole}' : ''}',
                          style: TextStyle(color: scheme.onSurfaceVariant),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 20),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    s.inviteLinks,
                    style: Theme.of(context).textTheme.titleSmall
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  TextButton.icon(
                    onPressed: _creatingInvite ? null : _createInvite,
                    icon: const Icon(Icons.add_link_rounded, size: 18),
                    label: Text(s.newInvite),
                  ),
                ],
              ),
              if (_invites.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(
                    s.noInvites,
                    style: TextStyle(
                      fontSize: 13,
                      color: scheme.onSurfaceVariant,
                    ),
                  ),
                )
              else
                Card(
                  margin: const EdgeInsets.only(bottom: 16),
                  child: Column(
                    children: [
                      for (final inv in _invites.take(3))
                        ListTile(
                          dense: true,
                          onTap: () => _showInviteQr(inv.code, s),
                          leading: const Icon(Icons.qr_code_2_rounded),
                          title: Text(
                            inv.code,
                            style: const TextStyle(
                              fontWeight: FontWeight.w600,
                              letterSpacing: 0.4,
                            ),
                          ),
                          subtitle: Text('Uses: ${inv.useCount}'),
                          trailing: IconButton(
                            tooltip: s.copy,
                            icon: const Icon(Icons.copy_rounded, size: 18),
                            onPressed: () => _copyCode(inv.code, s),
                          ),
                        ),
                    ],
                  ),
                ),
              Text(
                '${s.membersLabel.toUpperCase()} (${_members.isEmpty ? conv.memberCount : _members.length})',
                style: Theme.of(context).textTheme.labelMedium?.copyWith(
                  color: scheme.onSurfaceVariant,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.6,
                ),
              ),
              const SizedBox(height: 8),
              if (_loading)
                const Padding(
                  padding: EdgeInsets.all(20),
                  child: Center(child: CircularProgressIndicator()),
                )
              else
                Card(
                  child: Column(
                    children: [
                      for (final m in _members)
                        ListTile(
                          leading: VeilAvatar(
                            controller: widget.controller,
                            userId: m.userId,
                            displayName: m.displayName,
                            hasAvatar: m.hasAvatar,
                            radius: 18,
                            presenceStatus: m.presenceStatus,
                          ),
                          title: Text(
                            m.displayName,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          subtitle: Text('@${m.username}'),
                          trailing: m.role != 'member'
                              ? Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 3,
                                  ),
                                  decoration: BoxDecoration(
                                    color: scheme.primaryContainer,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Text(
                                    m.role,
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: scheme.onPrimaryContainer,
                                    ),
                                  ),
                                )
                              : null,
                        ),
                    ],
                  ),
                ),
              const SizedBox(height: 20),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: scheme.error,
                  side: BorderSide(color: scheme.error.withValues(alpha: 0.6)),
                  minimumSize: const Size.fromHeight(46),
                ),
                onPressed: () => _leaveOrDissolve(s),
                icon: Icon(
                  isOwner
                      ? Icons.delete_forever_outlined
                      : Icons.exit_to_app_rounded,
                ),
                label: Text(isOwner ? s.dissolveGroup : s.leaveGroup),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
