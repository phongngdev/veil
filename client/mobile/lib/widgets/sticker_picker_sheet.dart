import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';
import '../core/veil_stickers.dart';

class StickerPickerSheet extends StatefulWidget {
  const StickerPickerSheet({super.key, required this.localeCode});

  final String localeCode;

  @override
  State<StickerPickerSheet> createState() => _StickerPickerSheetState();
}

class _StickerPickerSheetState extends State<StickerPickerSheet> {
  String _activePackId = veilStickerPacks.first.id;

  @override
  Widget build(BuildContext context) {
    final s = VeilStrings(widget.localeCode);
    final scheme = Theme.of(context).colorScheme;
    final pack = veilStickerPacks.firstWhere(
      (p) => p.id == _activePackId,
      orElse: () => veilStickerPacks.first,
    );

    return SafeArea(
      top: false,
      child: SizedBox(
        height: 360,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
              child: Row(
                children: [
                  Text(
                    s.stickers,
                    style: Theme.of(context).textTheme.titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const Spacer(),
                  IconButton(
                    tooltip: s.close,
                    icon: const Icon(Icons.close_rounded, size: 20),
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
            ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(
                children: [
                  for (final item in veilStickerPacks)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(item.label),
                        selected: item.id == _activePackId,
                        onSelected: (_) =>
                            setState(() => _activePackId = item.id),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            Divider(
              height: 1,
              color: scheme.outlineVariant.withValues(alpha: 0.5),
            ),
            Expanded(
              child: GridView.builder(
                padding: const EdgeInsets.all(12),
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 4,
                  crossAxisSpacing: 8,
                  mainAxisSpacing: 8,
                ),
                itemCount: pack.items.length,
                itemBuilder: (context, index) {
                  final sticker = pack.items[index];
                  return InkWell(
                    borderRadius: BorderRadius.circular(16),
                    onTap: () => Navigator.of(context).pop(sticker),
                    child: Padding(
                      padding: const EdgeInsets.all(6),
                      child: Tooltip(
                        message: sticker.label,
                        child: SvgPicture.asset(
                          sticker.assetPath,
                          width: 64,
                          height: 64,
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
