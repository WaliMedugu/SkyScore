// The satellite story on a phone: greenness charts, season cards, score factors and the field seen from space.
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';

/// Season label colours: lime farmed, amber unclear, grey not farmed or no data.
Color seasonColor(String? label) => switch (label) {
      'CULTIVATED' => Sk.lime,
      'UNCERTAIN' => Sk.watch,
      'NOT_CULTIVATED' => Sk.noData,
      _ => Sk.hairline,
    };

/// One rainy season styled like a city card: year and state at the top, verdict and peak greenness below.
class SeasonCard extends StatelessWidget {
  const SeasonCard({super.key, required this.season, this.highlight = false});
  final Json season;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    final peak = asNum(season['peak']);
    final label = season['label'] as String?;
    return SkCard(
      highlight: highlight,
      label: '${season['year']}',
      meta: season['complete'] == false ? 'in progress' : 'season',
      minHeight: 150,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SkDotLabel(SkStatus.label(label), color: seasonColor(label), maxLines: 1),
        const SizedBox(height: 8),
        SkBigStat(value: peak == null ? '—' : peak.toStringAsFixed(2), size: 44, tabular: true),
      ]),
    );
  }
}

/// All seasons on one line, for the result screen.
class SeasonStrip extends StatelessWidget {
  const SeasonStrip({super.key, required this.seasons});
  final List<Json> seasons;

  @override
  Widget build(BuildContext context) {
    if (seasons.isEmpty) return const SizedBox.shrink();
    return Row(children: [
      for (var i = 0; i < seasons.length; i++) ...[
        if (i > 0) const SizedBox(width: 4),
        Expanded(
          child: Tooltip(
            message: '${seasons[i]['year']}: ${SkStatus.label(seasons[i]['label'] as String?)}',
            child: Column(children: [
              Container(
                height: 30,
                decoration: BoxDecoration(
                  color: seasonColor(seasons[i]['label'] as String?).withValues(alpha: seasons[i]['complete'] == false ? 0.5 : 1),
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
              const SizedBox(height: 6),
              Text("'${'${seasons[i]['year']}'.substring(2)}", style: SkType.meta(color: Sk.muted).copyWith(fontSize: 11)),
            ]),
          ),
        ),
      ],
    ]);
  }
}

/// One of the six score factors: points out of the maximum, a thin lime bar and the reason.
class FactorCard extends StatelessWidget {
  const FactorCard({super.key, required this.factor});
  final Json factor;

  @override
  Widget build(BuildContext context) {
    final points = asNum(factor['points']) ?? 0;
    final max = asNum(factor['max']) ?? 0;
    final detail = (factor['detail'] as String?) ?? '';
    return SkCard(
      label: (factor['label'] as String?) ?? '',
      meta: 'of ${trimNum(max)}',
      minHeight: 168,
      onTap: detail.isEmpty
          ? null
          : () => showModalBottomSheet<void>(
                context: context,
                builder: (ctx) => SafeArea(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(24, 0, 24, 28),
                    child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text((factor['label'] as String?) ?? '', style: SkType.heading()),
                      const SizedBox(height: 6),
                      Text('${trimNum(points)} of ${trimNum(max)} points', style: SkType.small(color: Sk.muted)),
                      const SizedBox(height: 16),
                      Text(detail, style: SkType.body()),
                    ]),
                  ),
                ),
              ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SkBigStat(value: trimNum(points), size: 46),
        const SizedBox(height: 12),
        ClipRRect(
          borderRadius: BorderRadius.circular(4),
          child: LinearProgressIndicator(
            value: max > 0 ? (points / max).clamp(0, 1).toDouble() : 0,
            minHeight: 4,
            color: Sk.lime,
            backgroundColor: Sk.paper,
          ),
        ),
        const SizedBox(height: 10),
        Text(detail, maxLines: 3, overflow: TextOverflow.ellipsis, style: SkType.small(color: Sk.muted)),
      ]),
    );
  }
}

/// Greenness (NDVI) over the years. Rainy seasons are shaded by verdict; cloudy photos are hollow.
/// Static charts draw in once; [live] charts mark the newest photo with a thin lime guide line.
class NdviChart extends StatefulWidget {
  const NdviChart({super.key, required this.points, this.seasons = const [], this.live = false, this.height = 180});
  final List<Json> points;
  final List<Json> seasons;
  final bool live;
  final double height;

  @override
  State<NdviChart> createState() => _NdviChartState();
}

class _NdviChartState extends State<NdviChart> with SingleTickerProviderStateMixin {
  late final AnimationController _draw = AnimationController(vsync: this, duration: const Duration(milliseconds: 1800));

  @override
  void initState() {
    super.initState();
    if (widget.live) {
      _draw.value = 1;
    } else {
      _draw.forward();
    }
  }

  @override
  void dispose() {
    _draw.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox(
        height: widget.height,
        width: double.infinity,
        child: AnimatedBuilder(
          animation: _draw,
          builder: (_, _) => CustomPaint(
            painter: _NdviPainter(widget.points, widget.seasons, Curves.easeOut.transform(_draw.value), widget.live),
          ),
        ),
      );
}

class _NdviPainter extends CustomPainter {
  _NdviPainter(List<Json> points, this.seasons, this.t, this.live)
      : pts = [
          for (final p in points)
            if (DateTime.tryParse('${p['date']}') case final d?)
              if (asNum(p['ndvi']) case final v?) (d, v.toDouble(), _isClear(p)),
        ]..sort((a, b) => a.$1.compareTo(b.$1));

  final List<(DateTime, double, bool)> pts;
  final List<Json> seasons;
  final double t;
  final bool live;

  static bool _isClear(Json p) => p['clear'] is bool ? p['clear'] as bool : (asNum(p['cloud']) ?? 1) <= 0.2;

  @override
  void paint(Canvas canvas, Size s) {
    const left = 30.0, right = 6.0, top = 8.0, bottom = 20.0;
    final now = DateTime.now();
    final firstYear = pts.isEmpty ? now.year - 7 : math.min(pts.first.$1.year, now.year - 1);
    final t0 = DateTime(firstYear).millisecondsSinceEpoch.toDouble();
    final t1 = (live ? now : (pts.isEmpty ? now : pts.last.$1)).millisecondsSinceEpoch.toDouble();
    final span = math.max(1.0, t1 - t0);
    double x(DateTime d) => left + (d.millisecondsSinceEpoch - t0) / span * (s.width - left - right);
    double y(double v) => top + (1 - ((v + 0.1) / 1.05).clamp(0.0, 1.0)) * (s.height - top - bottom);

    final grid = Paint()
      ..color = Sk.hairline
      ..strokeWidth = 1;
    final tp = TextPainter(textDirection: TextDirection.ltr);
    final axis = SkType.meta(color: Sk.muted).copyWith(fontSize: 9.5);
    for (final v in [0.0, 0.25, 0.5, 0.75]) {
      canvas.drawLine(Offset(left, y(v)), Offset(s.width - right, y(v)), grid);
      tp
        ..text = TextSpan(text: v.toStringAsFixed(2), style: axis)
        ..layout();
      tp.paint(canvas, Offset(0, y(v) - tp.height / 2));
    }

    final verdict = {for (final se in seasons) asInt(se['year']): se['label'] as String?};
    final lastYear = DateTime.fromMillisecondsSinceEpoch(t1.toInt()).year;
    final step = (lastYear - firstYear) > 6 ? 2 : 1;
    for (var yr = firstYear; yr <= lastYear; yr++) {
      final a = math.max(left, x(DateTime(yr, 6, 1)));
      final z = math.min(s.width - right, x(DateTime(yr, 10, 31)));
      final label = verdict[yr];
      if (z > a && (label == 'CULTIVATED' || label == 'UNCERTAIN')) {
        canvas.drawRRect(
          RRect.fromRectAndRadius(Rect.fromLTRB(a, top, z, s.height - bottom), const Radius.circular(4)),
          Paint()..color = seasonColor(label).withValues(alpha: label == 'CULTIVATED' ? 0.32 : 0.22),
        );
      }
      if ((yr - firstYear) % step == 0) {
        final cx = x(DateTime(yr, 7, 1));
        if (cx > left && cx < s.width - right) {
          tp
            ..text = TextSpan(text: "'${'$yr'.substring(2)}", style: axis)
            ..layout();
          tp.paint(canvas, Offset(cx - tp.width / 2, s.height - bottom + 6));
        }
      }
    }

    final shown = pts.take((pts.length * t).ceil()).toList();
    final clear = shown.where((p) => p.$3).toList();
    final path = Path();
    for (var i = 0; i < clear.length; i++) {
      final o = Offset(x(clear[i].$1), y(clear[i].$2));
      i == 0 ? path.moveTo(o.dx, o.dy) : path.lineTo(o.dx, o.dy);
    }
    canvas.drawPath(
      path,
      Paint()
        ..color = Sk.navy
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.3
        ..strokeJoin = StrokeJoin.round,
    );
    final dot = Paint()..color = Sk.navy;
    final hollow = Paint()
      ..color = Sk.noData
      ..style = PaintingStyle.stroke
      ..strokeWidth = 0.9;
    for (final p in shown) {
      final o = Offset(x(p.$1), y(math.max(-0.1, p.$2)));
      p.$3 ? canvas.drawCircle(o, 2.2, dot) : canvas.drawCircle(o, 1.6, hollow);
    }

    // The newest photo gets the guide line and marker.
    if (live && shown.isNotEmpty) {
      final p = shown.reduce((a, b) => a.$1.isAfter(b.$1) ? a : b);
      final o = Offset(x(p.$1), y(math.max(-0.1, p.$2)));
      canvas.drawLine(
        Offset(o.dx, top),
        Offset(o.dx, s.height - bottom),
        Paint()
          ..color = Sk.lime
          ..strokeWidth = 1.2,
      );
      canvas.drawCircle(o, 5, Paint()..color = Sk.paper);
      canvas.drawCircle(
        o,
        5,
        Paint()
          ..color = Sk.lime
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2,
      );
    }
  }

  @override
  bool shouldRepaint(_NdviPainter o) => o.t != t || o.pts.length != pts.length || o.seasons.length != seasons.length;
}

/// A Sentinel-2 photo of the field with its boundary drawn as a thin lime line.
class FieldPhoto extends StatelessWidget {
  const FieldPhoto({super.key, required this.frame, required this.ring, this.kind = 'rgb'});

  /// {sceneId, date, bbox}
  final Json frame;

  /// Boundary as [lng, lat] pairs.
  final List<dynamic> ring;
  final String kind;

  @override
  Widget build(BuildContext context) {
    final bbox = [for (final v in (frame['bbox'] as List? ?? const [])) (asNum(v) ?? 0).toDouble()];
    return AspectRatio(
      aspectRatio: 1,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(Sk.radiusSmall),
        child: Stack(fit: StackFit.expand, children: [
          const ColoredBox(color: Sk.navy),
          if (bbox.length == 4)
            Image.network(
              Api.sceneImage('${frame['sceneId']}', bbox, kind: kind),
              fit: BoxFit.fill,
              gaplessPlayback: true,
              loadingBuilder: (context, child, progress) => progress == null
                  ? child
                  : const Center(child: SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Sk.lime))),
              errorBuilder: (context, _, _) => Center(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Text("This photo couldn't be loaded.", textAlign: TextAlign.center, style: SkType.small(color: Sk.paper)),
                ),
              ),
            ),
          if (bbox.length == 4) CustomPaint(painter: _OutlinePainter(ring, bbox)),
        ]),
      ),
    );
  }
}

class _OutlinePainter extends CustomPainter {
  _OutlinePainter(this.ring, this.bbox);
  final List<dynamic> ring;
  final List<double> bbox;

  @override
  void paint(Canvas canvas, Size s) {
    if (ring.length < 3) return;
    final path = Path();
    for (var i = 0; i < ring.length; i++) {
      final c = ring[i] as List;
      final px = ((asNum(c[0]) ?? 0) - bbox[0]) / (bbox[2] - bbox[0]) * s.width;
      final py = (bbox[3] - (asNum(c[1]) ?? 0)) / (bbox[3] - bbox[1]) * s.height;
      i == 0 ? path.moveTo(px, py) : path.lineTo(px, py);
    }
    path.close();
    canvas.drawPath(
      path,
      Paint()
        ..color = Sk.lime
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.6
        ..strokeJoin = StrokeJoin.round,
    );
  }

  @override
  bool shouldRepaint(_OutlinePainter o) => o.ring != ring || o.bbox != bbox;
}

/// The score, counted up once as an oversized numeral.
class ScoreNumeral extends StatelessWidget {
  const ScoreNumeral({super.key, required this.score, this.size = 168, this.color});
  final int score;
  final double size;
  final Color? color;

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: score.toDouble()),
        duration: const Duration(milliseconds: 1100),
        curve: Curves.easeOutCubic,
        builder: (context, v, _) => Text('${v.round()}', style: SkType.display(size, tabular: true, color: color)),
      );
}
