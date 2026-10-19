// Live satellite read of a mapped field over one streamed request: photos counted as they arrive,
// seasons judged as they firm up, then the scored application.
import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';
import '../widgets/science.dart';
import 'farmers.dart';
import 'result.dart';

class AnalysisScreen extends StatefulWidget {
  const AnalysisScreen({super.key, required this.farm, this.farmerName, this.crop, this.companion});
  final Json farm;
  final String? farmerName;

  /// This season's crop, when it differs from the field's last one, and a legume sown between its rows.
  final String? crop;
  final String? companion;

  @override
  State<AnalysisScreen> createState() => _AnalysisScreenState();
}

class _AnalysisScreenState extends State<AnalysisScreen> {
  StreamSubscription<SseEvent>? _sub;
  final List<Json> _photos = [];
  List<Json> _seasons = const [];
  int _count = 0;
  String _message = 'Searching the Sentinel-2 archive…';
  double? _fraction;
  bool _scoring = false;
  bool _finished = false;
  ApiException? _error;
  Timer? _repaint;

  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void dispose() {
    _sub?.cancel();
    _repaint?.cancel();
    super.dispose();
  }

  void _start() {
    _sub?.cancel();
    setState(() {
      _photos.clear();
      _seasons = const [];
      _count = 0;
      _message = 'Searching the Sentinel-2 archive…';
      _fraction = null;
      _scoring = false;
      _finished = false;
      _error = null;
    });
    _sub = Api.stream('/applications/stream', {
      'farmId': widget.farm['id'],
      if (widget.crop != null) 'crop': widget.crop,
      if (widget.companion != null) 'companionCrop': widget.companion,
    }).listen(_onEvent, onError: _onError, onDone: _onDone);
  }

  /// Photos can arrive hundreds a second, so the screen repaints at most every 80 ms.
  void _changed() {
    _repaint ??= Timer(const Duration(milliseconds: 80), () {
      _repaint = null;
      if (mounted) setState(() {});
    });
  }

  void _onEvent(SseEvent e) {
    final d = e.json;
    switch (e.event) {
      case 'progress':
        _message = (d['message'] as String?) ?? _message;
        final total = asNum(d['total']);
        final done = asNum(d['done']);
        _fraction = total != null && total > 0 && done != null ? (done / total).clamp(0, 1).toDouble() : null;
        if (d['stage'] == 'optical' && done != null) _count = math.max(_count, done.toInt());
        _changed();
      case 'observation':
        if (d['obs'] case final Json o) _photos.add(o);
        _count = math.max(_count, _photos.length);
        _changed();
      case 'partial':
        _seasons = ((d['seasons'] as List?) ?? const []).cast<Json>();
        _count = math.max(_count, asInt(d['photos']));
        _changed();
      case 'done':
        _scoring = true;
        _message = 'Every photo read. Scoring the field…';
        _changed();
      case 'error':
        setState(() => _error = ApiException(0, (d['message'] as String?) ?? 'The satellite read failed.'));
      case 'application':
        _finished = true;
        _sub?.cancel();
        Navigator.pushReplacement(context, MaterialPageRoute<void>(builder: (_) => ResultScreen(id: '${d['id']}', initial: d)));
    }
  }

  void _onError(Object e) {
    if (mounted) setState(() => _error = e is ApiException ? e : ApiException(0, friendlyError(e)));
  }

  void _onDone() {
    if (!mounted || _finished || _error != null) return;
    setState(() => _error = ApiException(0, "The read ended without a result. Open the farmer's page to see the application."));
  }

  Future<void> _leave() async {
    if (_error != null) {
      Navigator.pop(context);
      return;
    }
    final leave = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Leave this screen?'),
        content: const Text("The field is still being read. The result will be on the farmer's page."),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Stay')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Leave')),
        ],
      ),
    );
    if (leave == true && mounted) {
      await _sub?.cancel();
      if (mounted) Navigator.pop(context);
    }
  }

  void _openFarmer() {
    final id = widget.farm['farmerId'];
    if (id == null) return;
    Navigator.pushReplacement(context, MaterialPageRoute<void>(builder: (_) => FarmerScreen(id: '$id')));
  }

  @override
  Widget build(BuildContext context) {
    final farm = widget.farm;
    final error = _error;
    final retryable = error != null && (error.unreachable || error.status >= 500);
    return PopScope(
      canPop: error != null,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _leave();
      },
      child: SkPage(
        title: 'Reading from space',
        onBack: _leave,
        trailing: error == null ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)) : null,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 4, 4, 0),
            child: Text(
              [widget.farmerName, '${trimNum(asNum(farm['areaHa']) ?? 0, 2)} ha', farm['cropLabel']].whereType<String>().where((s) => s.isNotEmpty).join(' · '),
              style: SkType.corner(),
            ),
          ),
          const SizedBox(height: 10),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: SkBigLine(number: '$_count', aside: 'satellite\nphotos read', size: 132, tabular: true),
          ),
          const SizedBox(height: 16),
          SkDotLabel(error?.toString() ?? _message, color: error != null ? Sk.stress : Sk.lime, maxLines: 4),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: error != null ? 0 : (_scoring ? null : _fraction),
              minHeight: 4,
              color: Sk.lime,
              backgroundColor: Sk.card,
            ),
          ),
          if (error != null) ...[
            const SizedBox(height: 18),
            if (retryable) ...[
              SkButton('Try again', onPressed: _start),
              const SizedBox(height: Sk.gap),
            ],
            if (farm['farmerId'] != null) SkButton("Open the farmer's page", kind: SkButtonKind.quiet, onPressed: _openFarmer),
          ],
          const SizedBox(height: 22),
          SkCard(
            label: 'Greenness',
            meta: 'NDVI, one dot per photo',
            child: NdviChart(points: _photos, seasons: _seasons, live: true, height: 170),
          ),
          SkSectionLabel(_seasons.isEmpty ? 'Seasons appear as the photos come in' : 'Season by season, so far'),
          if (_seasons.isNotEmpty)
            SkGrid(children: [
              for (var i = _seasons.length - 1; i >= 0; i--) SeasonCard(season: _seasons[i], highlight: i == _seasons.length - 1),
            ]),
          const SizedBox(height: 20),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text(
              'Sentinel-2 photographs every field in Nigeria every five days. SkyScore reads each photo of this field since 2018, '
              'adds Sentinel-1 radar through the clouds, land-cover maps and rainfall, and judges every rainy season.',
              style: SkType.small(color: Sk.muted),
            ),
          ),
        ],
      ),
    );
  }
}
