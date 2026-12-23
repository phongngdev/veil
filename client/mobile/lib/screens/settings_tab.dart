import 'package:material_ui/material_ui.dart';

import '../state/veil_controller.dart';

class SettingsTab extends StatefulWidget {
  const SettingsTab({super.key, required this.controller});

  final VeilController controller;

  @override
  State<SettingsTab> createState() => _SettingsTabState();
}

class _SettingsTabState extends State<SettingsTab> {
  Future<void> _editProfile() async {
    final profile = widget.controller.profile;
    if (profile == null) return;
    final nameCtrl = TextEditingController(text: profile.displayName);
    final userCtrl = TextEditingController(text: profile.username);
    final save = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Edit profile'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: const InputDecoration(
                labelText: 'Display name',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: userCtrl,
              decoration: const InputDecoration(
                labelText: 'Username',
                border: OutlineInputBorder(),
              ),
            ),
          ],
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
    if (save == true) {
      try {
        await widget.controller.updateProfile(
          displayName: nameCtrl.text.trim(),
          username: userCtrl.text.trim(),
        );
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    final profile = c.profile;
    final privacy = c.privacy;
    final notif = c.notificationPrefs;

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (profile != null)
            Card(
              child: ListTile(
                leading: CircleAvatar(
                  child: Text(
                    profile.displayName.isNotEmpty
                        ? profile.displayName[0].toUpperCase()
                        : '?',
                  ),
                ),
                title: Text(
                  profile.displayName,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                subtitle: Text('@${profile.username}\n${c.serverUrl}'),
                isThreeLine: true,
                trailing: IconButton(
                  icon: const Icon(Icons.edit_outlined),
                  onPressed: _editProfile,
                ),
              ),
            ),
          const SizedBox(height: 16),
          Text('Notifications', style: Theme.of(context).textTheme.titleSmall),
          SwitchListTile(
            title: const Text('Message notifications'),
            value: notif.messagesEnabled,
            onChanged: (v) => c.updateNotificationPrefs({'messagesEnabled': v}),
          ),
          SwitchListTile(
            title: const Text('Friend request notifications'),
            value: notif.friendRequestsEnabled,
            onChanged: (v) =>
                c.updateNotificationPrefs({'friendRequestsEnabled': v}),
          ),
          SwitchListTile(
            title: const Text('Call notifications'),
            value: notif.callsEnabled,
            onChanged: (v) => c.updateNotificationPrefs({'callsEnabled': v}),
          ),
          SwitchListTile(
            title: const Text('Notification sound'),
            value: notif.soundEnabled,
            onChanged: (v) => c.updateNotificationPrefs({'soundEnabled': v}),
          ),
          SwitchListTile(
            title: const Text('Show message previews'),
            value: notif.showPreview,
            onChanged: (v) => c.updateNotificationPrefs({'showPreview': v}),
          ),
          const Divider(height: 24),
          Text('Privacy', style: Theme.of(context).textTheme.titleSmall),
          if (privacy != null) ...[
            SwitchListTile(
              title: const Text('Discoverable in search'),
              value: privacy.discoverable,
              onChanged: (v) => c.updatePrivacy({'discoverable': v}),
            ),
            SwitchListTile(
              title: const Text('Allow friend requests'),
              value: privacy.allowFriendRequests,
              onChanged: (v) => c.updatePrivacy({'allowFriendRequests': v}),
            ),
            SwitchListTile(
              title: const Text('Show online status'),
              value: privacy.showOnlineStatus,
              onChanged: (v) => c.updatePrivacy({'showOnlineStatus': v}),
            ),
            SwitchListTile(
              title: const Text('Read receipts'),
              value: privacy.showReadReceipts,
              onChanged: (v) => c.updatePrivacy({'showReadReceipts': v}),
            ),
          ],
          const Divider(height: 24),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Active sessions (${c.sessions.length})',
                style: Theme.of(context).textTheme.titleSmall,
              ),
              IconButton(
                icon: const Icon(Icons.refresh, size: 20),
                onPressed: c.refreshSessions,
              ),
            ],
          ),
          for (final s in c.sessions)
            ListTile(
              dense: true,
              leading: Icon(
                s.clientType == 'web' ? Icons.public : Icons.devices,
              ),
              title: Text(
                '${s.clientType == 'web' ? 'Web session' : 'App session'}${s.current ? ' (This device)' : ''}',
              ),
              subtitle: Text('ID: ${s.id.substring(0, 8)}'),
              trailing: s.current
                  ? null
                  : TextButton(
                      onPressed: () => c.revokeSession(s.id),
                      child: const Text('Revoke'),
                    ),
            ),
          const SizedBox(height: 20),
          OutlinedButton.icon(
            onPressed: c.logout,
            icon: const Icon(Icons.logout),
            label: const Text('Sign out'),
          ),
        ],
      ),
    );
  }
}
