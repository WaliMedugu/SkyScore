// SkyScore field design system: Ecobank colours on soft rounded cards, oversized Geist numerals,
// a pill toggle and a floating dock of round buttons. Every screen is built from these pieces.
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Colour, shape and spacing tokens.
abstract final class Sk {
  // Surfaces.
  static const bg = Color(0xFFF2F4F5);
  static const card = Color(0xFFE6EBEE);
  static const paper = Color(0xFFFFFFFF);

  // Brand. Navy stands in for black: primary text, the one highlight card per screen, active controls.
  static const navy = Color(0xFF023448);
  static const lime = Color(0xFFBED600);
  static const deep = Color(0xFF005B82);
  static const sky = Color(0xFF0082BB);

  // Greys.
  static const muted = Color(0xFF4E4E4E);
  static const hairline = Color(0xFFD8D8D8);

  // Crop and record status.
  static const watch = Color(0xFFF5B400);
  static const stress = Color(0xFFE4572E);
  static const flood = Color(0xFF0082BB);
  static const noData = Color(0xFF9AA5AB);

  static const radius = 28.0;
  static const radiusSmall = 20.0;
  static const gutter = 16.0;
  static const gap = 10.0;

  /// Space under scrolling content so the floating dock never covers the last card.
  static const dockClearance = 112.0;

  static const sans = 'Geist';
  static const mono = 'GeistMono';

  static const shadow = [BoxShadow(color: Color(0x1A023448), blurRadius: 18, offset: Offset(0, 6))];
}

/// Text styles. Geist is a variable font, so each style sets the weight axis as well as [FontWeight].
abstract final class SkType {
  static TextStyle _geist(
    double size,
    double weight, {
    double tracking = 0,
    double? height,
    Color? color,
    String family = Sk.sans,
    List<FontFeature>? features,
  }) =>
      TextStyle(
        fontFamily: family,
        fontSize: size,
        fontWeight: FontWeight.values[((weight / 100).round() - 1).clamp(0, 8)],
        fontVariations: [FontVariation('wght', weight)],
        letterSpacing: tracking * size,
        height: height,
        color: color,
        fontFeatures: features,
      );

  /// Oversized numerals. [tabular] keeps counting numbers from jittering.
  static TextStyle display(double size, {Color? color, bool tabular = false}) => _geist(
        size,
        470,
        tracking: -0.055,
        height: 0.95,
        color: color,
        features: tabular ? const [FontFeature.tabularFigures()] : null,
      );

  /// Large place-name title, e.g. an agent's area or a farmer's name.
  static TextStyle title(double size, {Color? color}) => _geist(size, 450, tracking: -0.035, height: 1.04, color: color);

  static TextStyle heading({Color? color}) => _geist(20, 500, tracking: -0.02, height: 1.2, color: color);
  static TextStyle body({Color? color}) => _geist(15, 400, height: 1.4, color: color);
  static TextStyle bodyStrong({Color? color}) => _geist(15, 540, height: 1.4, color: color);
  static TextStyle small({Color? color}) => _geist(13, 400, height: 1.35, color: color);

  /// The small label in a card's top-left corner.
  static TextStyle corner({Color? color}) => _geist(15, 450, tracking: -0.01, height: 1.2, color: color);

  /// The quieter label in a card's top-right corner.
  static TextStyle meta({Color? color}) => _geist(12.5, 430, tracking: 0.01, height: 1.25, color: color);

  static TextStyle button({Color? color}) => _geist(16, 520, tracking: -0.01, color: color);
  static TextStyle mono(double size, {Color? color}) => _geist(size, 500, tracking: 0.04, family: Sk.mono, color: color);
}

/// Colour and plain words for the status codes the API returns.
abstract final class SkStatus {
  static Color color(String? status) => switch (status) {
        'HEALTHY' || 'APPROVED' || 'APPROVE' || 'ACCEPTED' || 'ACTIVE' || 'T2_RELEASED' || 'ISSUED' || 'VERIFIED' || 'CULTIVATED' || 'REPAID' => Sk.lime,
        'WATCH' || 'REVIEW' || 'PENDING' || 'UNCERTAIN' || 'HELD' || 'T2_HELD' || 'ANALYZING' || 'OFFERED' || 'RESTRUCTURED' || 'WARN' || 'UNVERIFIED' => Sk.watch,
        'STRESS' || 'DECLINED' || 'DECLINE' || 'DEFAULTED' || 'ERROR' || 'NO_GREENUP' || 'NOT_DETECTED' || 'CRITICAL' || 'EXPIRED' => Sk.stress,
        'FLOOD' => Sk.flood,
        'REDEEMED' || 'SETTLED' || 'PAID' || 'HARVEST' || 'INFO' => Sk.deep,
        _ => Sk.noData,
      };

  static const _words = {
    'HEALTHY': 'Healthy',
    'WATCH': 'Watch',
    'STRESS': 'Stress',
    'FLOOD': 'Flood',
    'NO_DATA': 'No data',
    'APPROVED': 'Approved',
    'APPROVE': 'Approve',
    'REVIEW': 'In review',
    'DECLINED': 'Declined',
    'DECLINE': 'Decline',
    'ACCEPTED': 'Accepted',
    'ANALYZING': 'Analysing',
    'OFFERED': 'Offered',
    'ACTIVE': 'Active',
    'T2_RELEASED': 'Tranche 2 out',
    'T2_HELD': 'Tranche 2 held',
    'REPAID': 'Repaid',
    'DEFAULTED': 'Defaulted',
    'RESTRUCTURED': 'Restructured',
    'EXPIRED': 'Expired',
    'ISSUED': 'Ready to use',
    'HELD': 'On hold',
    'REDEEMED': 'Redeemed',
    'VERIFIED': 'Verified',
    'PENDING': 'Pending',
    'CULTIVATED': 'Farmed',
    'UNCERTAIN': 'Unclear',
    'NOT_CULTIVATED': 'Not farmed',
    'NO_GREENUP': 'No green-up',
    'NOT_DETECTED': 'Not detected',
    'UNVERIFIED': 'Unverified',
    'HARVEST': 'Harvest',
    'CRITICAL': 'Critical',
    'WARN': 'Warning',
    'INFO': 'Info',
  };

  static String label(String? status) {
    if (status == null || status.isEmpty) return 'No data';
    final known = _words[status];
    if (known != null) return known;
    final w = status.toLowerCase().replaceAll('_', ' ');
    return w[0].toUpperCase() + w.substring(1);
  }
}

ThemeData skTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Sk.navy,
    primary: Sk.navy,
    onPrimary: Sk.paper,
    secondary: Sk.lime,
    onSecondary: Sk.navy,
    surface: Sk.bg,
    onSurface: Sk.navy,
    error: Sk.stress,
  ).copyWith(surfaceContainerHighest: Sk.card, outline: Sk.hairline, outlineVariant: Sk.hairline);
  final text = TextTheme(
    displayLarge: SkType.display(57),
    displayMedium: SkType.display(45),
    displaySmall: SkType.display(36),
    headlineLarge: SkType.title(32),
    headlineMedium: SkType.title(28),
    headlineSmall: SkType.title(24),
    titleLarge: SkType.heading(),
    titleMedium: SkType.corner(),
    titleSmall: SkType.meta(),
    bodyLarge: SkType.body(),
    bodyMedium: SkType.body(),
    bodySmall: SkType.small(),
    labelLarge: SkType.button(),
    labelMedium: SkType.meta(),
    labelSmall: SkType.meta(),
  ).apply(bodyColor: Sk.navy, displayColor: Sk.navy);
  const pill = StadiumBorder();
  final soft = BorderRadius.circular(Sk.radiusSmall);
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    fontFamily: Sk.sans,
    textTheme: text,
    scaffoldBackgroundColor: Sk.bg,
    canvasColor: Sk.bg,
    splashFactory: InkRipple.splashFactory,
    appBarTheme: AppBarTheme(
      backgroundColor: Sk.bg,
      foregroundColor: Sk.navy,
      elevation: 0,
      scrolledUnderElevation: 0,
      titleTextStyle: SkType.corner(color: Sk.navy),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Sk.navy,
        foregroundColor: Sk.paper,
        disabledBackgroundColor: Sk.card,
        disabledForegroundColor: Sk.noData,
        minimumSize: const Size(64, 56),
        padding: const EdgeInsets.symmetric(horizontal: 24),
        shape: pill,
        textStyle: SkType.button(),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Sk.navy,
        minimumSize: const Size(64, 52),
        shape: pill,
        side: const BorderSide(color: Sk.hairline),
        textStyle: SkType.button(),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: Sk.deep, shape: pill, textStyle: SkType.button()),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Sk.card,
      contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 17),
      border: OutlineInputBorder(borderRadius: soft, borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(borderRadius: soft, borderSide: BorderSide.none),
      disabledBorder: OutlineInputBorder(borderRadius: soft, borderSide: BorderSide.none),
      focusedBorder: OutlineInputBorder(borderRadius: soft, borderSide: const BorderSide(color: Sk.navy, width: 1.5)),
      errorBorder: OutlineInputBorder(borderRadius: soft, borderSide: const BorderSide(color: Sk.stress, width: 1.2)),
      focusedErrorBorder: OutlineInputBorder(borderRadius: soft, borderSide: const BorderSide(color: Sk.stress, width: 1.5)),
      hintStyle: SkType.body(color: Sk.noData),
      errorStyle: SkType.small(color: Sk.stress),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: Sk.navy,
      contentTextStyle: SkType.body(color: Sk.paper),
      actionTextColor: Sk.lime,
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: soft),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Sk.bg,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Sk.radius)),
      titleTextStyle: SkType.heading(color: Sk.navy),
      contentTextStyle: SkType.body(color: Sk.navy),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Sk.bg,
      surfaceTintColor: Colors.transparent,
      showDragHandle: true,
      dragHandleColor: Sk.hairline,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(Sk.radius))),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: Sk.paper,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: soft),
      textStyle: SkType.body(color: Sk.navy),
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: Sk.navy, linearTrackColor: Sk.card),
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Sk.navy : Colors.transparent),
      checkColor: const WidgetStatePropertyAll(Sk.lime),
      side: const BorderSide(color: Sk.muted, width: 1.5),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Sk.lime : Sk.paper),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Sk.navy : Sk.hairline),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
    ),
    dividerTheme: const DividerThemeData(color: Sk.hairline, thickness: 1, space: 1),
    tooltipTheme: TooltipThemeData(
      decoration: BoxDecoration(color: Sk.navy, borderRadius: BorderRadius.circular(12)),
      textStyle: SkType.small(color: Sk.paper),
    ),
  );
}

/// Tells the widgets inside a card whether they sit on navy, so chips and dots can switch colours.
class SkSurface extends InheritedWidget {
  const SkSurface({super.key, required this.dark, required super.child});
  final bool dark;

  static bool isDark(BuildContext context) => context.dependOnInheritedWidgetOfExactType<SkSurface>()?.dark ?? false;

  @override
  bool updateShouldNotify(SkSurface oldWidget) => oldWidget.dark != dark;
}

/// The soft grey card: a small label top-left, a quieter one top-right, and content pushed to the bottom.
class SkCard extends StatelessWidget {
  const SkCard({
    super.key,
    this.label,
    this.meta,
    this.metaWidget,
    this.child,
    this.onTap,
    this.highlight = false,
    this.color,
    this.minHeight = 0,
    this.padding = const EdgeInsets.fromLTRB(20, 18, 20, 20),
    this.radius = Sk.radius,
  });

  final String? label;
  final String? meta;
  final Widget? metaWidget;
  final Widget? child;
  final VoidCallback? onTap;
  final bool highlight;
  final Color? color;
  final double minHeight;
  final EdgeInsets padding;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final fg = highlight ? Sk.paper : Sk.navy;
    final quiet = highlight ? Sk.paper.withValues(alpha: 0.64) : Sk.muted;
    final hasHeader = label != null || meta != null || metaWidget != null;
    final content = Column(
      mainAxisSize: MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (hasHeader)
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Text(label ?? '', style: SkType.corner(color: fg), maxLines: 2, overflow: TextOverflow.ellipsis)),
            if (metaWidget != null)
              Padding(padding: const EdgeInsets.only(left: 10), child: metaWidget)
            else if (meta != null)
              Padding(padding: const EdgeInsets.only(left: 10, top: 2), child: Text(meta!, style: SkType.meta(color: quiet))),
          ]),
        if (child != null)
          Padding(padding: EdgeInsets.only(top: hasHeader ? 16 : 0), child: child),
      ],
    );
    return Material(
      color: color ?? (highlight ? Sk.navy : Sk.card),
      borderRadius: BorderRadius.circular(radius),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        splashColor: highlight ? Sk.paper.withValues(alpha: 0.12) : null,
        highlightColor: highlight ? Sk.paper.withValues(alpha: 0.06) : null,
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: minHeight),
          child: Padding(
            padding: padding,
            child: SkSurface(
              dark: highlight,
              child: DefaultTextStyle.merge(
                style: TextStyle(color: fg),
                child: IconTheme.merge(data: IconThemeData(color: fg), child: content),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The single navy card on a screen, for the thing that matters most there.
class SkHighlightCard extends StatelessWidget {
  const SkHighlightCard({
    super.key,
    this.label,
    this.meta,
    this.metaWidget,
    this.child,
    this.onTap,
    this.minHeight = 0,
    this.padding = const EdgeInsets.fromLTRB(20, 18, 20, 20),
  });

  final String? label;
  final String? meta;
  final Widget? metaWidget;
  final Widget? child;
  final VoidCallback? onTap;
  final double minHeight;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => SkCard(
        label: label,
        meta: meta,
        metaWidget: metaWidget,
        onTap: onTap,
        minHeight: minHeight,
        padding: padding,
        highlight: true,
        child: child,
      );
}

/// Cards side by side at equal height, with the standard gap between them.
class SkGridRow extends StatelessWidget {
  const SkGridRow({super.key, required this.children, this.gap = Sk.gap});
  final List<Widget> children;
  final double gap;

  @override
  Widget build(BuildContext context) => IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) SizedBox(width: gap),
            Expanded(child: children[i]),
          ],
        ]),
      );
}

/// Cards in rows of two at equal height.
class SkGrid extends StatelessWidget {
  const SkGrid({super.key, required this.children, this.gap = Sk.gap});
  final List<Widget> children;
  final double gap;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        for (var i = 0; i < children.length; i += 2) ...[
          if (i > 0) SizedBox(height: gap),
          SkGridRow(gap: gap, children: [children[i], if (i + 1 < children.length) children[i + 1] else const SizedBox()]),
        ],
      ]);
}

/// Segmented pill toggle: a white track with the chosen segment filled navy.
class SkPillToggle<T> extends StatelessWidget {
  const SkPillToggle({super.key, required this.options, required this.value, required this.onChanged, this.expand = false});

  final List<(T, String)> options;
  final T value;
  final ValueChanged<T> onChanged;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    Widget segment((T, String) o) {
      final on = o.$1 == value;
      final pill = Semantics(
        button: true,
        selected: on,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () => onChanged(o.$1),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            curve: Curves.easeOut,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
            alignment: Alignment.center,
            decoration: BoxDecoration(color: on ? Sk.navy : Colors.transparent, borderRadius: BorderRadius.circular(999)),
            child: Text(o.$2, maxLines: 1, overflow: TextOverflow.ellipsis, style: SkType.meta(color: on ? Sk.paper : Sk.navy).copyWith(fontSize: 14)),
          ),
        ),
      );
      return expand ? Expanded(child: pill) : pill;
    }

    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: Sk.paper, borderRadius: BorderRadius.circular(999)),
      child: Row(mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min, children: [for (final o in options) segment(o)]),
    );
  }
}

/// A round icon button: white at rest, navy when active.
class SkRoundButton extends StatelessWidget {
  const SkRoundButton({
    super.key,
    required this.icon,
    required this.onTap,
    this.active = false,
    this.tooltip,
    this.size = 48,
    this.raised = false,
    this.color,
    this.iconColor,
  });

  final IconData icon;
  final VoidCallback? onTap;
  final bool active;
  final String? tooltip;
  final double size;
  final bool raised;
  final Color? color;
  final Color? iconColor;

  @override
  Widget build(BuildContext context) {
    final button = DecoratedBox(
      decoration: BoxDecoration(shape: BoxShape.circle, boxShadow: raised ? Sk.shadow : null),
      child: Material(
        color: color ?? (active ? Sk.navy : Sk.paper),
        shape: const CircleBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox.square(
            dimension: size,
            child: Icon(icon, size: size * 0.42, color: iconColor ?? (active ? Sk.paper : Sk.navy)),
          ),
        ),
      ),
    );
    return Semantics(
      button: true,
      selected: active,
      label: tooltip,
      child: tooltip == null ? button : Tooltip(message: tooltip!, child: button),
    );
  }
}

class SkDockItem {
  const SkDockItem(this.icon, this.label, {this.action});
  final IconData icon;
  final String label;

  /// Set for buttons that open a screen instead of switching tab.
  final VoidCallback? action;
}

/// Floating dock of round buttons; the current tab is the navy one.
class SkDock extends StatelessWidget {
  const SkDock({super.key, required this.items, required this.current, required this.onSelect});
  final List<SkDockItem> items;
  final int current;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        for (var i = 0; i < items.length; i++)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: SkRoundButton(
              icon: items[i].icon,
              tooltip: items[i].label,
              active: i == current,
              size: 56,
              raised: true,
              onTap: items[i].action ?? () => onSelect(i),
            ),
          ),
      ]);
}

/// An oversized number with an optional unit and caption.
class SkBigStat extends StatelessWidget {
  const SkBigStat({super.key, required this.value, this.unit, this.label, this.size = 64, this.tabular = false});
  final String value;
  final String? unit;
  final String? label;
  final double size;
  final bool tabular;

  @override
  Widget build(BuildContext context) {
    final dark = SkSurface.isDark(context);
    final quiet = dark ? Sk.paper.withValues(alpha: 0.64) : Sk.muted;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
      FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.centerLeft,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Text(value, style: SkType.display(size, tabular: tabular)),
            if (unit != null) Padding(padding: const EdgeInsets.only(left: 6), child: Text(unit!, style: SkType.corner(color: quiet))),
          ],
        ),
      ),
      if (label != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(label!, style: SkType.meta(color: quiet))),
    ]);
  }
}

/// A huge numeral with a short caption beside it, like the hour and date on a clock face.
class SkBigLine extends StatelessWidget {
  const SkBigLine({super.key, required this.number, required this.aside, this.size = 116, this.tabular = false});
  final String number;
  final String aside;
  final double size;
  final bool tabular;

  @override
  Widget build(BuildContext context) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Flexible(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(number, style: SkType.display(size, tabular: tabular)),
          ),
        ),
        SizedBox(width: size * 0.13),
        Padding(padding: EdgeInsets.only(top: size * 0.13), child: Text(aside, style: SkType.title(size * 0.215))),
      ]);
}

class SkDot extends StatelessWidget {
  const SkDot(this.color, {super.key, this.size = 8});
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => Container(width: size, height: size, decoration: BoxDecoration(color: color, shape: BoxShape.circle));
}

/// The quiet status line under a card label: a coloured dot and a few words.
class SkDotLabel extends StatelessWidget {
  const SkDotLabel(this.text, {super.key, this.color = Sk.lime, this.maxLines = 2});
  final String text;
  final Color color;
  final int maxLines;

  @override
  Widget build(BuildContext context) {
    final dark = SkSurface.isDark(context);
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(padding: const EdgeInsets.only(top: 5), child: SkDot(color)),
      const SizedBox(width: 8),
      Flexible(
        child: Text(text, maxLines: maxLines, overflow: TextOverflow.ellipsis, style: SkType.small(color: dark ? Sk.paper.withValues(alpha: 0.72) : Sk.muted)),
      ),
    ]);
  }
}

/// A status pill: coloured dot and the status in words.
class SkStatusChip extends StatelessWidget {
  const SkStatusChip(this.status, {super.key, this.text});
  final String? status;
  final String? text;

  @override
  Widget build(BuildContext context) {
    final dark = SkSurface.isDark(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(9, 5, 11, 5),
      decoration: BoxDecoration(color: dark ? Sk.paper.withValues(alpha: 0.12) : Sk.paper, borderRadius: BorderRadius.circular(999)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        SkDot(SkStatus.color(status), size: 7),
        const SizedBox(width: 6),
        Text(text ?? SkStatus.label(status), style: SkType.meta(color: dark ? Sk.paper : Sk.navy).copyWith(fontWeight: FontWeight.w500)),
      ]),
    );
  }
}

/// Top bar of a pushed screen: round back button, a small title and an optional trailing control.
class SkTopBar extends StatelessWidget {
  const SkTopBar({super.key, this.title, this.trailing, this.onBack});
  final String? title;
  final Widget? trailing;
  final VoidCallback? onBack;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(Sk.gutter, 10, Sk.gutter, 10),
        child: Row(children: [
          SkRoundButton(icon: Icons.arrow_back_rounded, tooltip: 'Back', onTap: onBack ?? () => Navigator.maybePop(context)),
          const SizedBox(width: 14),
          Expanded(child: Text(title ?? '', style: SkType.corner(), maxLines: 1, overflow: TextOverflow.ellipsis)),
          ?trailing,
        ]),
      );
}

/// Scaffold for screens pushed over the tabs: top bar, scrolling content, optional pinned action.
class SkPage extends StatelessWidget {
  const SkPage({
    super.key,
    this.title,
    this.trailing,
    this.children,
    this.body,
    this.bottom,
    this.onRefresh,
    this.onBack,
    this.padding = const EdgeInsets.fromLTRB(Sk.gutter, 4, Sk.gutter, 28),
  });

  final String? title;
  final Widget? trailing;
  final List<Widget>? children;
  final Widget? body;
  final Widget? bottom;
  final Future<void> Function()? onRefresh;
  final VoidCallback? onBack;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    Widget content = body ?? ListView(padding: padding, children: children ?? const []);
    if (onRefresh != null && body == null) {
      content = RefreshIndicator(onRefresh: onRefresh!, color: Sk.navy, backgroundColor: Sk.paper, child: content);
    }
    return Scaffold(
      body: SafeArea(
        bottom: bottom == null,
        child: Column(children: [
          SkTopBar(title: title, trailing: trailing, onBack: onBack),
          Expanded(child: content),
          if (bottom != null)
            SafeArea(
              top: false,
              child: Padding(padding: const EdgeInsets.fromLTRB(Sk.gutter, 8, Sk.gutter, 14), child: bottom),
            ),
        ]),
      ),
    );
  }
}

enum SkButtonKind { primary, accent, quiet }

/// Full-width pill button. Navy for the main action, lime for the one key moment, grey for the rest.
class SkButton extends StatelessWidget {
  const SkButton(this.label, {super.key, required this.onPressed, this.kind = SkButtonKind.primary, this.icon, this.busy = false, this.expand = true});
  final String label;
  final VoidCallback? onPressed;
  final SkButtonKind kind;
  final IconData? icon;
  final bool busy;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (kind) {
      SkButtonKind.primary => (Sk.navy, Sk.paper),
      SkButtonKind.accent => (Sk.lime, Sk.navy),
      SkButtonKind.quiet => (Sk.paper, Sk.navy),
    };
    return FilledButton(
      style: FilledButton.styleFrom(
        backgroundColor: bg,
        foregroundColor: fg,
        minimumSize: Size(expand ? double.infinity : 64, 56),
      ),
      onPressed: busy ? null : onPressed,
      child: busy
          ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Sk.navy))
          : Row(mainAxisSize: MainAxisSize.min, children: [
              if (icon != null) ...[Icon(icon, size: 20), const SizedBox(width: 8)],
              Flexible(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis)),
            ]),
    );
  }
}

/// A labelled text field in the rounded style.
class SkField extends StatelessWidget {
  const SkField({
    super.key,
    required this.label,
    required this.controller,
    this.hint,
    this.keyboardType,
    this.textInputAction,
    this.onSubmitted,
    this.onChanged,
    this.obscure = false,
    this.suffix,
    this.maxLength,
    this.autofillHints,
    this.autofocus = false,
    this.onCard = false,
    this.style,
    this.textCapitalization = TextCapitalization.none,
    this.errorText,
    this.inputFormatters,
  });

  final String label;
  final TextEditingController controller;
  final String? hint;
  final TextInputType? keyboardType;
  final TextInputAction? textInputAction;
  final ValueChanged<String>? onSubmitted;
  final ValueChanged<String>? onChanged;
  final bool obscure;
  final Widget? suffix;
  final int? maxLength;
  final Iterable<String>? autofillHints;
  final bool autofocus;
  final bool onCard;
  final TextStyle? style;
  final TextCapitalization textCapitalization;
  final String? errorText;
  final List<TextInputFormatter>? inputFormatters;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Padding(padding: const EdgeInsets.fromLTRB(4, 0, 4, 7), child: Text(label, style: SkType.meta(color: Sk.muted))),
        TextField(
          controller: controller,
          keyboardType: keyboardType,
          textInputAction: textInputAction,
          onSubmitted: onSubmitted,
          onChanged: onChanged,
          obscureText: obscure,
          maxLength: maxLength,
          autofillHints: autofillHints,
          autofocus: autofocus,
          autocorrect: !obscure && keyboardType != TextInputType.emailAddress,
          enableSuggestions: !obscure,
          textCapitalization: textCapitalization,
          inputFormatters: inputFormatters,
          style: style ?? SkType.body(color: Sk.navy).copyWith(fontSize: 16),
          decoration: InputDecoration(
            hintText: hint,
            suffixIcon: suffix,
            counterText: '',
            errorText: errorText,
            fillColor: onCard ? Sk.paper : Sk.card,
          ),
        ),
      ]);
}

/// Password field with a show/hide control.
class SkPasswordField extends StatefulWidget {
  const SkPasswordField({
    super.key,
    required this.label,
    required this.controller,
    this.onSubmitted,
    this.textInputAction,
    this.autofillHints,
    this.onChanged,
    this.onCard = false,
  });
  final String label;
  final TextEditingController controller;
  final ValueChanged<String>? onSubmitted;
  final ValueChanged<String>? onChanged;
  final TextInputAction? textInputAction;
  final Iterable<String>? autofillHints;
  final bool onCard;

  @override
  State<SkPasswordField> createState() => _SkPasswordFieldState();
}

class _SkPasswordFieldState extends State<SkPasswordField> {
  bool _hidden = true;

  @override
  Widget build(BuildContext context) => SkField(
        label: widget.label,
        controller: widget.controller,
        obscure: _hidden,
        onSubmitted: widget.onSubmitted,
        onChanged: widget.onChanged,
        textInputAction: widget.textInputAction,
        autofillHints: widget.autofillHints,
        onCard: widget.onCard,
        keyboardType: TextInputType.visiblePassword,
        suffix: IconButton(
          tooltip: _hidden ? 'Show password' : 'Hide password',
          onPressed: () => setState(() => _hidden = !_hidden),
          icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined, color: Sk.muted, size: 20),
        ),
      );
}

/// Small grey heading above a group of cards.
class SkSectionLabel extends StatelessWidget {
  const SkSectionLabel(this.text, {super.key, this.trailing});
  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 26, 4, 10),
        child: Row(children: [
          Expanded(child: Text(text, style: SkType.meta(color: Sk.muted).copyWith(fontSize: 13.5))),
          ?trailing,
        ]),
      );
}

/// A calm card for loading, empty and error states.
class SkNotice extends StatelessWidget {
  const SkNotice({super.key, required this.text, this.title, this.color = Sk.noData, this.action, this.onAction});
  final String text;
  final String? title;
  final Color color;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => SkCard(
        label: title,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SkDotLabel(text, color: color, maxLines: 6),
          if (action != null && onAction != null) ...[
            const SizedBox(height: 16),
            SkButton(action!, onPressed: onAction, kind: SkButtonKind.quiet),
          ],
        ]),
      );
}

class SkLoading extends StatelessWidget {
  const SkLoading({super.key, this.text = 'Loading…'});
  final String text;

  @override
  Widget build(BuildContext context) => SkCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: const LinearProgressIndicator(minHeight: 3, color: Sk.navy, backgroundColor: Sk.paper),
          ),
          const SizedBox(height: 14),
          Text(text, style: SkType.small(color: Sk.muted)),
        ]),
      );
}

/// FutureBuilder with the standard loading and error cards.
class SkFutureView<T> extends StatelessWidget {
  const SkFutureView({super.key, required this.future, required this.builder, this.onRetry, this.loadingText = 'Loading…'});
  final Future<T>? future;
  final Widget Function(BuildContext context, T data) builder;
  final VoidCallback? onRetry;
  final String loadingText;

  @override
  Widget build(BuildContext context) => FutureBuilder<T>(
        future: future,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return SkLoading(text: loadingText);
          if (snap.hasError) {
            return SkNotice(text: friendlyError(snap.error!), color: Sk.stress, action: onRetry == null ? null : 'Try again', onAction: onRetry);
          }
          return builder(context, snap.data as T);
        },
      );
}

/// A navy circle with the person's initials in lime.
class SkAvatar extends StatelessWidget {
  const SkAvatar(this.name, {super.key, this.size = 48});
  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    final initials = parts.isEmpty ? '·' : (parts.first[0] + (parts.length > 1 ? parts.last[0] : '')).toUpperCase();
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: const BoxDecoration(color: Sk.navy, shape: BoxShape.circle),
      child: Text(initials, style: SkType.corner(color: Sk.lime).copyWith(fontSize: size * 0.36)),
    );
  }
}

/// The SkyScore wordmark set on two lines, like the reference's stacked clock numerals.
class SkWordmark extends StatelessWidget {
  const SkWordmark({super.key, this.size = 92, this.aside});
  final double size;
  final Widget? aside;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Sky', style: SkType.display(size)),
          if (aside != null) Padding(padding: EdgeInsets.only(left: size * 0.16, top: size * 0.08), child: aside),
        ]),
        Text('Score', style: SkType.display(size)),
      ]);
}

/// Plain-language text for any error a screen might show.
String friendlyError(Object e) {
  final s = e.toString();
  return s.startsWith('Exception: ') ? s.substring(11) : s;
}

Future<T?> openPage<T>(BuildContext context, Widget page) => Navigator.of(context).push<T>(MaterialPageRoute(builder: (_) => page));

void showMessage(BuildContext context, String text) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text)));
}
