import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';
import '../state/veil_controller.dart';
import 'chats_tab.dart';
import 'friends_tab.dart';
import 'settings_tab.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key, required this.controller});

  final VeilController controller;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final unread = widget.controller.totalUnreadCount;
    final pending = widget.controller.pendingRequestCount;
    final s = VeilStrings(widget.controller.localeCode);

    return Scaffold(
      body: IndexedStack(
        index: _tab,
        children: [
          ChatsTab(controller: widget.controller),
          FriendsTab(controller: widget.controller),
          SettingsTab(controller: widget.controller),
        ],
      ),
      bottomNavigationBar: Container(
        decoration: BoxDecoration(
          border: Border(
            top: BorderSide(
              color: Theme.of(
                context,
              ).colorScheme.outlineVariant.withValues(alpha: 0.6),
            ),
          ),
        ),
        child: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: (index) => setState(() => _tab = index),
          destinations: [
            NavigationDestination(
              icon: Badge(
                isLabelVisible: unread > 0,
                label: Text('$unread'),
                child: const Icon(Icons.chat_bubble_outline_rounded),
              ),
              selectedIcon: Badge(
                isLabelVisible: unread > 0,
                label: Text('$unread'),
                child: const Icon(Icons.chat_bubble_rounded),
              ),
              label: s.tabChats,
            ),
            NavigationDestination(
              icon: Badge(
                isLabelVisible: pending > 0,
                label: Text('$pending'),
                child: const Icon(Icons.people_outline_rounded),
              ),
              selectedIcon: Badge(
                isLabelVisible: pending > 0,
                label: Text('$pending'),
                child: const Icon(Icons.people_rounded),
              ),
              label: s.tabFriends,
            ),
            NavigationDestination(
              icon: const Icon(Icons.settings_outlined),
              selectedIcon: const Icon(Icons.settings_rounded),
              label: s.tabSettings,
            ),
          ],
        ),
      ),
    );
  }
}
