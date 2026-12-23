import 'package:material_ui/material_ui.dart';

class VeilLogo extends StatelessWidget {
  const VeilLogo({super.key, this.size = 24, this.color});

  final double size;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final resolved = color ?? Theme.of(context).colorScheme.onSurface;
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _VeilLogoPainter(resolved)),
    );
  }
}

class VeilLogoBadge extends StatelessWidget {
  const VeilLogoBadge({super.key, this.size = 64, this.logoSize = 36});

  final double size;
  final double logoSize;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFFF4F4F5) : const Color(0xFF18181B),
        borderRadius: BorderRadius.circular(size * 0.28),
        boxShadow: [
          BoxShadow(
            color: (isDark ? Colors.black : scheme.primary).withValues(
              alpha: isDark ? 0.45 : 0.18,
            ),
            blurRadius: 20,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      alignment: Alignment.center,
      child: VeilLogo(
        size: logoSize,
        color: isDark ? const Color(0xFF18181B) : Colors.white,
      ),
    );
  }
}

class _VeilLogoPainter extends CustomPainter {
  const _VeilLogoPainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final sx = size.width / 32.0;
    final sy = size.height / 32.0;

    final leftWing = Path()
      ..moveTo(5 * sx, 7 * sy)
      ..lineTo(16 * sx, 26 * sy)
      ..lineTo(21.5 * sx, 16.5 * sy)
      ..lineTo(13.5 * sx, 7 * sy)
      ..close();

    final rightWing = Path()
      ..moveTo(27 * sx, 7 * sy)
      ..lineTo(16 * sx, 26 * sy)
      ..lineTo(10.5 * sx, 16.5 * sy)
      ..lineTo(18.5 * sx, 7 * sy)
      ..close();

    canvas.drawPath(
      leftWing,
      Paint()
        ..color = color.withValues(alpha: 0.45)
        ..style = PaintingStyle.fill,
    );
    canvas.drawPath(
      rightWing,
      Paint()
        ..color = color
        ..style = PaintingStyle.fill,
    );
  }

  @override
  bool shouldRepaint(_VeilLogoPainter oldDelegate) => oldDelegate.color != color;
}
