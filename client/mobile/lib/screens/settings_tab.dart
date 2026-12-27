import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';
import '../core/veil_theme.dart';
import '../state/veil_controller.dart';
import '../widgets/veil_avatar.dart';
import 'user_profile_screen.dart';

class SettingsTab extends StatefulWidget {
  const SettingsTab({super.key, required this.controller});

  final VeilController controller;

  @override
  State<SettingsTab> createState() => _SettingsTabState();
}

class _SettingsTabState extends State<SettingsTab> {
  Future<void> _changePassword(VeilStrings s) async {
    final currentCtrl = TextEditingController();
    final nextCtrl = TextEditingController();
    final save = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.changePassword),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: currentCtrl,
              obscureText: true,
              decoration: InputDecoration(labelText: s.currentPassword),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: nextCtrl,
              obscureText: true,
              decoration: InputDecoration(
                labelText: s.newPassword,
                helperText: s.passwordHint,
              ),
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
            child: Text(s.save),
          ),
        ],
      ),
    );
    if (save == true && mounted) {
      final messenger = ScaffoldMessenger.of(context);
      try {
        await widget.controller.changePassword(currentCtrl.text, nextCtrl.text);
        messenger.showSnackBar(SnackBar(content: Text(s.passwordUpdated)));
      } catch (e) {
        messenger.showSnackBar(SnackBar(content: Text('$e')));
      }
    }
    currentCtrl.dispose();
    nextCtrl.dispose();
  }

  Future<void> _manageEmail(VeilStrings s) async {
    final profile = widget.controller.profile;
    if (profile == null) return;
    final emailCtrl = TextEditingController(text: profile.email ?? '');
    final action = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.emailAndAlerts),
        content: TextField(
          controller: emailCtrl,
          keyboardType: TextInputType.emailAddress,
          autocorrect: false,
          decoration: InputDecoration(
            labelText: s.email,
            helperText: s.emailHelper,
          ),
        ),
        actions: [
          if (profile.email != null)
            TextButton(
              onPressed: () => Navigator.pop(ctx, 'remove'),
              child: Text(
                s.removeEmail,
                style: TextStyle(color: Theme.of(ctx).colorScheme.error),
              ),
            ),
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(s.cancel),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, 'save'),
            child: Text(s.save),
          ),
        ],
      ),
    );
    if (mounted && action != null) {
      final messenger = ScaffoldMessenger.of(context);
      try {
        if (action == 'remove') {
          await widget.controller.removeEmail();
          messenger.showSnackBar(SnackBar(content: Text(s.emailRemoved)));
        } else if (action == 'save' && emailCtrl.text.trim().isNotEmpty) {
          await widget.controller.setEmail(emailCtrl.text.trim());
          messenger.showSnackBar(SnackBar(content: Text(s.emailUpdated)));
        }
      } catch (e) {
        messenger.showSnackBar(SnackBar(content: Text('$e')));
      }
    }
    emailCtrl.dispose();
  }

  Future<void> _verifyEmail(VeilStrings s) async {
    final codeCtrl = TextEditingController();
    bool resending = false;
    String? statusMessage;
    bool isError = false;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          final scheme = Theme.of(ctx).colorScheme;
          return AlertDialog(
            title: Text(s.verify),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(
                  controller: codeCtrl,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  decoration: InputDecoration(labelText: s.otpCode),
                ),
                if (statusMessage != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    statusMessage!,
                    style: TextStyle(
                      fontSize: 12.5,
                      color: isError ? scheme.error : scheme.primary,
                    ),
                  ),
                ],
              ],
            ),
            actions: [
              TextButton(
                onPressed: resending
                    ? null
                    : () async {
                        setDialogState(() {
                          resending = true;
                          statusMessage = null;
                        });
                        try {
                          await widget.controller.resendEmailCode();
                          if (!ctx.mounted) return;
                          setDialogState(() {
                            statusMessage = s.codeResent;
                            isError = false;
                          });
                        } catch (e) {
                          if (!ctx.mounted) return;
                          setDialogState(() {
                            statusMessage = '$e';
                            isError = true;
                          });
                        } finally {
                          if (ctx.mounted) {
                            setDialogState(() => resending = false);
                          }
                        }
                      },
                child: Text(s.resendCode),
              ),
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: Text(s.cancel),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: Text(s.verify),
              ),
            ],
          );
        },
      ),
    );
    if (mounted && confirmed == true) {
      final messenger = ScaffoldMessenger.of(context);
      try {
        await widget.controller.verifyEmail(codeCtrl.text.trim());
        messenger.showSnackBar(SnackBar(content: Text(s.emailVerifiedMsg)));
      } catch (e) {
        messenger.showSnackBar(SnackBar(content: Text('$e')));
      }
    }
    codeCtrl.dispose();
  }

  Future<void> _editProfile(VeilStrings s) async {
    final profile = widget.controller.profile;
    if (profile == null) return;
    final nameCtrl = TextEditingController(text: profile.displayName);
    final userCtrl = TextEditingController(text: profile.username);
    final statusCtrl = TextEditingController(text: profile.statusText ?? '');
    final bioCtrl = TextEditingController(text: profile.bio ?? '');
    final save = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.editProfile),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: nameCtrl,
                decoration: InputDecoration(labelText: s.displayName),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: userCtrl,
                decoration: InputDecoration(labelText: s.username),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: statusCtrl,
                maxLength: 80,
                decoration: InputDecoration(labelText: s.customStatus),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: bioCtrl,
                maxLength: 240,
                maxLines: 3,
                decoration: InputDecoration(labelText: s.bio),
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
            child: Text(s.save),
          ),
        ],
      ),
    );
    if (save == true) {
      try {
        await widget.controller.updateProfile(
          displayName: nameCtrl.text.trim(),
          username: userCtrl.text.trim(),
          statusText: statusCtrl.text,
          bio: bioCtrl.text,
        );
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
    nameCtrl.dispose();
    userCtrl.dispose();
    statusCtrl.dispose();
    bioCtrl.dispose();
  }

  Future<void> _uploadBanner() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.image,
      allowMultiple: false,
    );
    final file = result?.files.singleOrNull;
    if (file?.path == null) return;
    try {
      await widget.controller.uploadBanner(file!.path!, file.name);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  void _showAvatarOptions(VeilStrings s, bool hasAvatar) {
    showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: Text(s.uploadPhoto),
              onTap: () async {
                Navigator.pop(ctx);
                await _uploadAvatar();
              },
            ),
            ListTile(
              leading: const Icon(Icons.wallpaper_outlined),
              title: Text(s.uploadBanner),
              onTap: () async {
                Navigator.pop(ctx);
                await _uploadBanner();
              },
            ),
            if (widget.controller.profile?.hasBanner == true)
              ListTile(
                leading: Icon(
                  Icons.hide_image_outlined,
                  color: Theme.of(context).colorScheme.error,
                ),
                title: Text(
                  s.removeBanner,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
                onTap: () async {
                  Navigator.pop(ctx);
                  try {
                    await widget.controller.deleteBanner();
                  } catch (e) {
                    if (!mounted) return;
                    ScaffoldMessenger.of(context)
                        .showSnackBar(SnackBar(content: Text(e.toString())));
                  }
                },
              ),
            if (hasAvatar)
              ListTile(
                leading: Icon(
                  Icons.delete_outline_rounded,
                  color: Theme.of(context).colorScheme.error,
                ),
                title: Text(
                  s.removePhoto,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
                onTap: () async {
                  Navigator.pop(ctx);
                  try {
                    await widget.controller.deleteAvatar();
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

  Future<void> _uploadAvatar() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.image,
      allowMultiple: false,
    );
    final file = result?.files.singleOrNull;
    if (file?.path == null) return;
    try {
      await widget.controller.uploadAvatar(file!.path!, file.name);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Widget _sectionLabel(String text, ColorScheme scheme) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 18, 4, 8),
      child: Text(
        text.toUpperCase(),
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.7,
          color: scheme.onSurfaceVariant,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    final scheme = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final s = VeilStrings(c.localeCode);
    final profile = c.profile;
    final privacy = c.privacy;
    final notif = c.notificationPrefs;

    return Scaffold(
      appBar: AppBar(title: Text(s.tabSettings)),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
        children: [
          if (profile != null)
            Card(
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(
                    builder: (_) => UserProfileScreen(
                      controller: c,
                      username: profile.username,
                      onEditSelf: () => _editProfile(s),
                    ),
                  ),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => _showAvatarOptions(s, profile.hasAvatar),
                        child: Stack(
                          clipBehavior: Clip.none,
                          children: [
                            VeilAvatar(
                              controller: c,
                              displayName: profile.displayName,
                              hasAvatar: profile.hasAvatar,
                              isMe: true,
                              radius: 30,
                            ),
                            Positioned(
                              right: -2,
                              bottom: -2,
                              child: Container(
                                padding: const EdgeInsets.all(5),
                                decoration: BoxDecoration(
                                  color: scheme.primary,
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: scheme.surfaceContainerLowest,
                                    width: 2,
                                  ),
                                ),
                                child: Icon(
                                  Icons.camera_alt_rounded,
                                  size: 12,
                                  color: scheme.onPrimary,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              profile.displayName,
                              style: const TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            Text(
                              '@${profile.username}',
                              style: TextStyle(color: scheme.onSurfaceVariant),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              c.serverUrl,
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
                      IconButton.filledTonal(
                        tooltip: s.editProfile,
                        icon: const Icon(Icons.edit_outlined, size: 20),
                        onPressed: () => _editProfile(s),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          if (profile != null) ...[
            _sectionLabel(s.emailAndAlerts, scheme),
            Card(
              child: Column(
                children: [
                  ListTile(
                    leading: const Icon(Icons.mail_outline_rounded),
                    title: Text(profile.email ?? s.notSet),
                    subtitle: Text(
                      profile.email == null
                          ? s.emailHelper
                          : (profile.emailVerified ? s.verified : s.unverified),
                    ),
                    trailing: TextButton(
                      onPressed: () => _manageEmail(s),
                      child: Text(profile.email == null ? s.setEmail : s.edit),
                    ),
                  ),
                  if (profile.email != null && !profile.emailVerified) ...[
                    const Divider(indent: 16, endIndent: 16),
                    ListTile(
                      leading: const Icon(Icons.verified_user_outlined),
                      title: Text(s.verify),
                      subtitle: Text(s.otpCode),
                      trailing: FilledButton.tonal(
                        onPressed: () => _verifyEmail(s),
                        child: Text(s.verify),
                      ),
                    ),
                  ],
                  const Divider(indent: 16, endIndent: 16),
                  SwitchListTile(
                    title: Text(s.securityAlerts),
                    subtitle: Text(s.securityAlertsHint),
                    value: profile.securityAlertsEnabled,
                    onChanged: (val) async {
                      final messenger = ScaffoldMessenger.of(context);
                      try {
                        await c.setSecurityAlerts(val);
                      } catch (e) {
                        messenger.showSnackBar(SnackBar(content: Text('$e')));
                      }
                    },
                  ),
                ],
              ),
            ),
          ],
          _sectionLabel(s.appearance, scheme),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    s.theme,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 8),
                  SegmentedButton<ThemeMode>(
                    showSelectedIcon: false,
                    segments: [
                      ButtonSegment(
                        value: ThemeMode.system,
                        icon: const Icon(
                          Icons.brightness_auto_rounded,
                          size: 18,
                        ),
                        label: Text(s.themeSystem),
                      ),
                      ButtonSegment(
                        value: ThemeMode.light,
                        icon: const Icon(Icons.light_mode_rounded, size: 18),
                        label: Text(s.themeLight),
                      ),
                      ButtonSegment(
                        value: ThemeMode.dark,
                        icon: const Icon(Icons.dark_mode_rounded, size: 18),
                        label: Text(s.themeDark),
                      ),
                    ],
                    selected: {c.themeMode},
                    onSelectionChanged: (sel) => c.setThemeMode(sel.first),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    s.accentColor,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      for (final accent in VeilAccent.values)
                        GestureDetector(
                          onTap: () => c.setAccent(accent.id),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 180),
                            width: 38,
                            height: 38,
                            decoration: BoxDecoration(
                              color: isDark
                                  ? accent.darkPrimary
                                  : accent.lightPrimary,
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: c.accentName == accent.id
                                    ? scheme.onSurface
                                    : Colors.transparent,
                                width: 2.5,
                              ),
                            ),
                            child: c.accentName == accent.id
                                ? Icon(
                                    Icons.check_rounded,
                                    size: 18,
                                    color: isDark
                                        ? const Color(0xFF0E0F12)
                                        : Colors.white,
                                  )
                                : null,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        s.language,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      SegmentedButton<String>(
                        showSelectedIcon: false,
                        segments: const [
                          ButtonSegment(value: 'en', label: Text('EN')),
                          ButtonSegment(value: 'vi', label: Text('VI')),
                        ],
                        selected: {c.localeCode},
                        onSelectionChanged: (sel) => c.setLocale(sel.first),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          _sectionLabel(s.notifications, scheme),
          Card(
            child: Column(
              children: [
                SwitchListTile(
                  title: Text(s.notifMessages),
                  value: notif.messagesEnabled,
                  onChanged: (v) =>
                      c.updateNotificationPrefs({'messagesEnabled': v}),
                ),
                const Divider(indent: 16, endIndent: 16),
                SwitchListTile(
                  title: Text(s.notifRequests),
                  value: notif.friendRequestsEnabled,
                  onChanged: (v) =>
                      c.updateNotificationPrefs({'friendRequestsEnabled': v}),
                ),
                const Divider(indent: 16, endIndent: 16),
                SwitchListTile(
                  title: Text(s.notifCalls),
                  value: notif.callsEnabled,
                  onChanged: (v) =>
                      c.updateNotificationPrefs({'callsEnabled': v}),
                ),
                const Divider(indent: 16, endIndent: 16),
                SwitchListTile(
                  title: Text(s.notifSound),
                  value: notif.soundEnabled,
                  onChanged: (v) =>
                      c.updateNotificationPrefs({'soundEnabled': v}),
                ),
                const Divider(indent: 16, endIndent: 16),
                SwitchListTile(
                  title: Text(s.notifPreview),
                  value: notif.showPreview,
                  onChanged: (v) =>
                      c.updateNotificationPrefs({'showPreview': v}),
                ),
              ],
            ),
          ),
          if (privacy != null) ...[
            _sectionLabel(s.privacy, scheme),
            Card(
              child: Column(
                children: [
                  SwitchListTile(
                    title: Text(s.privDiscoverable),
                    value: privacy.discoverable,
                    onChanged: (v) => c.updatePrivacy({'discoverable': v}),
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  SwitchListTile(
                    title: Text(s.privRequests),
                    value: privacy.allowFriendRequests,
                    onChanged: (v) =>
                        c.updatePrivacy({'allowFriendRequests': v}),
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  SwitchListTile(
                    title: Text(s.privOnline),
                    value: privacy.showOnlineStatus,
                    onChanged: (v) => c.updatePrivacy({'showOnlineStatus': v}),
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  SwitchListTile(
                    title: Text(s.privReceipts),
                    value: privacy.showReadReceipts,
                    onChanged: (v) => c.updatePrivacy({'showReadReceipts': v}),
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  SwitchListTile(
                    title: Text(s.privTyping),
                    value: privacy.showTypingIndicators,
                    onChanged: (v) =>
                        c.updatePrivacy({'showTypingIndicators': v}),
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  ListTile(
                    title: Text(s.privAvatar),
                    trailing: DropdownButton<String>(
                      value: privacy.avatarVisibility,
                      underline: const SizedBox.shrink(),
                      items: [
                        DropdownMenuItem(
                          value: 'everyone',
                          child: Text(s.optionEveryone),
                        ),
                        DropdownMenuItem(
                          value: 'friends',
                          child: Text(s.optionFriends),
                        ),
                        DropdownMenuItem(
                          value: 'nobody',
                          child: Text(s.optionNobody),
                        ),
                      ],
                      onChanged: (v) {
                        if (v != null) {
                          c.updatePrivacy({'avatarVisibility': v});
                        }
                      },
                    ),
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  ListTile(
                    title: Text(s.privCalls),
                    trailing: DropdownButton<String>(
                      value: privacy.callPermission,
                      underline: const SizedBox.shrink(),
                      items: [
                        DropdownMenuItem(
                          value: 'friends',
                          child: Text(s.optionFriends),
                        ),
                        DropdownMenuItem(
                          value: 'nobody',
                          child: Text(s.optionNobody),
                        ),
                      ],
                      onChanged: (v) {
                        if (v != null) {
                          c.updatePrivacy({'callPermission': v});
                        }
                      },
                    ),
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  ListTile(
                    title: Text(s.privGroupInvites),
                    trailing: DropdownButton<String>(
                      value: privacy.groupInvitePermission,
                      underline: const SizedBox.shrink(),
                      items: [
                        DropdownMenuItem(
                          value: 'friends',
                          child: Text(s.optionFriends),
                        ),
                        DropdownMenuItem(
                          value: 'nobody',
                          child: Text(s.optionNobody),
                        ),
                      ],
                      onChanged: (v) {
                        if (v != null) {
                          c.updatePrivacy({'groupInvitePermission': v});
                        }
                      },
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 18, 0, 6),
              child: Text(
                s.aiSettingsTitle.toUpperCase(),
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.7,
                  color: scheme.onSurfaceVariant,
                ),
              ),
            ),
            Card(
              child: Column(
                children: [
                  if (c.aiStatus != null)
                    ListTile(
                      dense: true,
                      leading: Icon(
                        c.aiStatus!.available
                            ? (c.aiStatus!.providerMode == 'local'
                                  ? Icons.memory_rounded
                                  : Icons.cloud_outlined)
                            : Icons.block_rounded,
                        size: 20,
                      ),
                      title: Text(
                        c.aiStatus!.available
                            ? '${c.aiStatus!.providerMode == 'local' ? s.aiProviderLocal : s.aiProviderExternal} · ${c.aiStatus!.model}'
                            : s.aiServerDisabled,
                        style: const TextStyle(fontSize: 12.5),
                      ),
                    ),
                  if (c.aiStatus != null)
                    const Divider(indent: 16, endIndent: 16),
                  SwitchListTile(
                    title: Text(s.aiConsentMaster),
                    subtitle: Text(s.aiConsentMasterHint),
                    value: privacy.aiEnabled,
                    onChanged: (v) => c.updatePrivacy({'aiEnabled': v}),
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  SwitchListTile(
                    title: Text(s.aiConsentTranslation),
                    value: privacy.aiTranslationEnabled,
                    onChanged: privacy.aiEnabled
                        ? (v) => c.updatePrivacy({'aiTranslationEnabled': v})
                        : null,
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  SwitchListTile(
                    title: Text(s.aiConsentSummarization),
                    value: privacy.aiSummarizationEnabled,
                    onChanged: privacy.aiEnabled
                        ? (v) => c.updatePrivacy({'aiSummarizationEnabled': v})
                        : null,
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  SwitchListTile(
                    title: Text(s.aiConsentAssistant),
                    value: privacy.aiAssistantEnabled,
                    onChanged: privacy.aiEnabled
                        ? (v) => c.updatePrivacy({'aiAssistantEnabled': v})
                        : null,
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                    child: Text(
                      s.aiE2eeNote,
                      style: TextStyle(
                        fontSize: 11.5,
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 18, 0, 4),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${s.activeSessions.toUpperCase()} (${c.sessions.length})',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 0.7,
                    color: scheme.onSurfaceVariant,
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.refresh_rounded, size: 18),
                  onPressed: c.refreshSessions,
                ),
              ],
            ),
          ),
          Card(
            child: Column(
              children: [
                for (var i = 0; i < c.sessions.length; i++) ...[
                  if (i > 0) const Divider(indent: 16, endIndent: 16),
                  Builder(
                    builder: (context) {
                      final session = c.sessions[i];
                      return ListTile(
                        dense: true,
                        leading: Icon(
                          session.clientType == 'web'
                              ? Icons.public_rounded
                              : Icons.devices_rounded,
                        ),
                        title: Text(
                          '${session.deviceName ?? (session.clientType == 'web' ? 'Web session' : 'App session')}${session.current ? ' (This device)' : ''}',
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text(
                          [
                            if (session.platform != 'unknown')
                              session.platform.toUpperCase(),
                            if (session.ipAddress != null &&
                                session.ipAddress!.isNotEmpty)
                              session.ipAddress!,
                            'ID: ${session.id.substring(0, 8)}',
                          ].join(' · '),
                        ),
                        trailing: session.current
                            ? null
                            : TextButton(
                                onPressed: () => c.revokeSession(session.id),
                                child: Text(s.revoke),
                              ),
                      );
                    },
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 12),
          if (c.sessions.length > 1)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(44),
                ),
                onPressed: () async {
                  final messenger = ScaffoldMessenger.of(context);
                  try {
                    await c.revokeOtherSessions();
                    messenger.showSnackBar(
                      SnackBar(content: Text(s.revokedOthers)),
                    );
                  } catch (e) {
                    messenger.showSnackBar(SnackBar(content: Text('$e')));
                  }
                },
                icon: const Icon(Icons.devices_other_rounded),
                label: Text(s.revokeOthers),
              ),
            ),
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                minimumSize: const Size.fromHeight(44),
              ),
              onPressed: () => _changePassword(s),
              icon: const Icon(Icons.lock_reset_rounded),
              label: Text(s.changePassword),
            ),
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: scheme.error,
              side: BorderSide(color: scheme.error.withValues(alpha: 0.55)),
              minimumSize: const Size.fromHeight(48),
            ),
            onPressed: c.logout,
            icon: const Icon(Icons.logout_rounded),
            label: Text(
              s.signOut,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}
