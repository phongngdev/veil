import 'package:material_ui/material_ui.dart';

import '../state/veil_controller.dart';

const _palette = [
  Color(0xFF4F46E5),
  Color(0xFF0E7490),
  Color(0xFF2F6F5E),
  Color(0xFF9A5B25),
  Color(0xFFBE3455),
  Color(0xFF6D28D9),
  Color(0xFF0369A1),
  Color(0xFF475569),
];

class VeilAvatar extends StatelessWidget {
  const VeilAvatar({
    super.key,
    required this.controller,
    this.userId,
    required this.displayName,
    this.hasAvatar = false,
    this.isGroup = false,
    this.isMe = false,
    this.radius = 22,
    this.presenceStatus,
  });

  final VeilController controller;
  final String? userId;
  final String displayName;
  final bool hasAvatar;
  final bool isGroup;
  final bool isMe;
  final double radius;
  final String? presenceStatus;

  Color _toneFor(String seed) {
    var hash = 0;
    for (final code in seed.codeUnits) {
      hash = (hash * 31 + code) & 0x7FFFFFFF;
    }
    return _palette[hash % _palette.length];
  }

  Widget _initialsFallback(ColorScheme scheme) {
    if (isGroup) {
      return Container(
        width: radius * 2,
        height: radius * 2,
        decoration: BoxDecoration(
          color: scheme.primaryContainer,
          shape: BoxShape.circle,
        ),
        alignment: Alignment.center,
        child: Icon(
          Icons.groups_rounded,
          size: radius * 1.05,
          color: scheme.onPrimaryContainer,
        ),
      );
    }
    final letter = displayName.trim().isNotEmpty
        ? displayName.trim()[0].toUpperCase()
        : '?';
    final bg = _toneFor(userId ?? displayName);
    return Container(
      width: radius * 2,
      height: radius * 2,
      decoration: BoxDecoration(color: bg, shape: BoxShape.circle),
      alignment: Alignment.center,
      child: Text(
        letter,
        style: TextStyle(
          color: Colors.white,
          fontSize: radius * 0.85,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final token = controller.accessToken;
    final showNetwork =
        !isGroup && hasAvatar && token != null && (isMe || userId != null);
    final url = showNetwork
        ? (isMe ? controller.myAvatarUrl() : controller.avatarUrl(userId!))
        : null;

    final avatar = url != null
        ? ClipOval(
            child: Image.network(
              url,
              width: radius * 2,
              height: radius * 2,
              fit: BoxFit.cover,
              headers: {'Authorization': 'Bearer $token'},
              errorBuilder: (_, _, _) => _initialsFallback(scheme),
              loadingBuilder: (context, child, progress) {
                if (progress == null) return child;
                return _initialsFallback(scheme);
              },
            ),
          )
        : _initialsFallback(scheme);

    final showDot =
        !isGroup && (presenceStatus == 'online' || presenceStatus == 'away');
    if (!showDot) return avatar;

    final dotSize = (radius * 0.52).clamp(9.0, 15.0);
    final dotColor = presenceStatus == 'away'
        ? const Color(0xFFF59E0B)
        : const Color(0xFF22C55E);

    return SizedBox(
      width: radius * 2,
      height: radius * 2,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          avatar,
          Positioned(
            right: -1,
            bottom: -1,
            child: Container(
              width: dotSize,
              height: dotSize,
              decoration: BoxDecoration(
                color: dotColor,
                shape: BoxShape.circle,
                border: Border.all(color: scheme.surface, width: 2),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
