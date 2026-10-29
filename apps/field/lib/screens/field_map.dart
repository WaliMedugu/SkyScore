// Map the field: tap its corners on the satellite photo, or walk the boundary with GPS.
import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../api.dart';
import '../theme.dart';

const _imagery = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const _imageryCredit = 'Esri, Maxar, Earthstar Geographics';
const _nigeria = LatLng(9.6, 8.1);

class FieldResult {
  FieldResult(this.points, this.method);
  final List<LatLng> points;

  /// How the boundary was captured: gps or tap.
  final String method;

  double get hectares => areaHa(points);

  Json toGeoJson() {
    final ring = [
      for (final p in points) [_round(p.longitude), _round(p.latitude)],
    ];
    ring.add(ring.first);
    return {
      'type': 'Polygon',
      'coordinates': [ring],
    };
  }

  static double _round(double v) => (v * 1e7).round() / 1e7;
}

/// Field area in hectares (local equirectangular projection; accurate for farm-sized shapes).
double areaHa(List<LatLng> pts) {
  if (pts.length < 3) return 0;
  final lat0 = pts.map((p) => p.latitude).reduce((a, b) => a + b) / pts.length;
  final kx = 111320 * math.cos(lat0 * math.pi / 180);
  const ky = 110540.0;
  var sum = 0.0;
  for (var i = 0; i < pts.length; i++) {
    final a = pts[i], b = pts[(i + 1) % pts.length];
    sum += (a.longitude * kx) * (b.latitude * ky) - (b.longitude * kx) * (a.latitude * ky);
  }
  return sum.abs() / 2 / 10000;
}

enum MapMode { tap, gps }

class FieldMapScreen extends StatefulWidget {
  const FieldMapScreen({super.key, this.initial});
  final FieldResult? initial;

  @override
  State<FieldMapScreen> createState() => _FieldMapScreenState();
}

class _FieldMapScreenState extends State<FieldMapScreen> {
  final _map = MapController();
  final List<LatLng> _pts = [];
  MapMode _mode = MapMode.tap;
  StreamSubscription<Position>? _gps;
  Position? _here;
  String? _gpsError;
  bool _walking = false;

  @override
  void initState() {
    super.initState();
    final initial = widget.initial;
    if (initial != null) {
      _pts.addAll(initial.points);
      _mode = initial.method == 'gps' ? MapMode.gps : MapMode.tap;
    }
  }

  @override
  void dispose() {
    _gps?.cancel();
    super.dispose();
  }

  double get _ha => areaHa(_pts);

  String? get _problem {
    if (_pts.length < 3) return null;
    if (_ha < 0.05) return 'Too small: a field needs at least 0.05 ha.';
    if (_ha > 50) return 'Too big: SkyScore lends on fields up to 50 ha.';
    return null;
  }

  Future<void> _ensureLocation() async {
    if (!await Geolocator.isLocationServiceEnabled()) throw 'Turn on location (GPS) on this phone.';
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
      throw 'SkyScore needs location permission to use GPS.';
    }
  }

  Future<void> _locate() async {
    setState(() => _gpsError = null);
    try {
      await _ensureLocation();
      final p = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high));
      if (!mounted) return;
      setState(() => _here = p);
      _map.move(LatLng(p.latitude, p.longitude), 17);
    } catch (e) {
      if (mounted) setState(() => _gpsError = '$e');
    }
  }

  Future<void> _startWalk() async {
    setState(() {
      _gpsError = null;
      _pts.clear();
      _walking = true;
    });
    try {
      await _ensureLocation();
      _gps = Geolocator.getPositionStream(locationSettings: liveGpsSettings()).listen(
        (p) {
          final ll = LatLng(p.latitude, p.longitude);
          setState(() {
            _here = p;
            if (p.accuracy <= 50 && (_pts.isEmpty || const Distance().as(LengthUnit.Meter, _pts.last, ll) >= 1)) _pts.add(ll);
          });
          _map.move(ll, math.max(_map.camera.zoom, 17));
        },
        onError: (Object e) => setState(() {
          _gpsError = '$e';
          _walking = false;
        }),
      );
    } catch (e) {
      if (mounted) {
        setState(() {
          _gpsError = '$e';
          _walking = false;
        });
      }
    }
  }

  void _stopWalk() {
    _gps?.cancel();
    _gps = null;
    if (mounted) setState(() => _walking = false);
  }

  void _setMode(MapMode m) {
    if (m == _mode) return;
    _stopWalk();
    setState(() {
      _mode = m;
      _gpsError = null;
    });
  }

  void _done() {
    _stopWalk();
    Navigator.pop(context, FieldResult(List.of(_pts), _mode == MapMode.gps ? 'gps' : 'tap'));
  }

  String get _status {
    if (_gpsError != null) return _gpsError!;
    if (_problem != null) return _problem!;
    if (_pts.length >= 3) return '${_pts.length} corners · ready to use';
    if (_mode == MapMode.tap) return 'Zoom in on the field, then tap each corner.';
    if (_walking) return 'Walk slowly along the edge. GPS ±${_here?.accuracy.round() ?? '–'} m.';
    return 'Stand at a corner of the field, then start the walk.';
  }

  @override
  Widget build(BuildContext context) {
    final ok = _pts.length >= 3 && _problem == null;
    final bad = _gpsError != null || _problem != null;
    return SkPage(
      title: 'Map the field',
      body: Padding(
        padding: const EdgeInsets.fromLTRB(Sk.gutter, 2, Sk.gutter, 0),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SkPillToggle<MapMode>(
            expand: true,
            options: const [(MapMode.tap, 'Tap corners'), (MapMode.gps, 'Walk with GPS')],
            value: _mode,
            onChanged: _setMode,
          ),
          const SizedBox(height: 12),
          Expanded(child: _mapCard()),
          const SizedBox(height: 14),
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                SkBigStat(value: _ha.toStringAsFixed(2), unit: 'ha', size: 54, tabular: true),
                const SizedBox(height: 6),
                SkDotLabel(_status, color: bad ? Sk.stress : (ok ? Sk.lime : Sk.noData)),
              ]),
            ),
            const SizedBox(width: 8),
            SkRoundButton(
              icon: Icons.undo_rounded,
              tooltip: 'Undo last corner',
              onTap: _pts.isEmpty || _walking ? null : () => setState(() => _pts.removeLast()),
            ),
            const SizedBox(width: 8),
            SkRoundButton(
              icon: Icons.delete_outline_rounded,
              tooltip: 'Clear the boundary',
              onTap: _pts.isEmpty || _walking ? null : () => setState(_pts.clear),
            ),
          ]),
        ]),
      ),
      bottom: Row(children: [
        if (_mode == MapMode.gps) ...[
          Expanded(
            child: SkButton(
              _walking ? 'Stop' : 'Start walk',
              kind: SkButtonKind.quiet,
              icon: _walking ? Icons.stop_rounded : Icons.directions_walk_rounded,
              onPressed: _walking ? _stopWalk : _startWalk,
            ),
          ),
          const SizedBox(width: 10),
        ],
        Expanded(child: SkButton('Use this field', onPressed: ok && !_walking ? _done : null)),
      ]),
    );
  }

  Widget _mapCard() {
    final here = _here == null ? null : LatLng(_here!.latitude, _here!.longitude);
    return ClipRRect(
      borderRadius: BorderRadius.circular(Sk.radius),
      child: Stack(children: [
        FlutterMap(
          mapController: _map,
          options: MapOptions(
            initialCenter: _nigeria,
            initialZoom: 6,
            initialCameraFit: _pts.length >= 3 ? CameraFit.coordinates(coordinates: _pts, padding: const EdgeInsets.all(48), maxZoom: 18) : null,
            backgroundColor: Sk.card,
            interactionOptions: const InteractionOptions(flags: InteractiveFlag.all & ~InteractiveFlag.rotate),
            onTap: (_, ll) {
              if (_mode == MapMode.tap) setState(() => _pts.add(ll));
            },
          ),
          children: [
            TileLayer(urlTemplate: _imagery, userAgentPackageName: 'ng.skyscore.field', maxNativeZoom: 18),
            if (_pts.length >= 3)
              PolygonLayer(polygons: [
                Polygon(points: _pts, color: Sk.lime.withValues(alpha: 0.16), borderColor: Sk.lime, borderStrokeWidth: 2),
              ]),
            PolylineLayer(polylines: [
              if (_pts.length == 2) Polyline(points: _pts, color: Sk.lime, strokeWidth: 2),
              // Thin guide from the last corner: back to the first while tapping, to the phone while walking.
              if (_pts.length >= 3 && !_walking)
                Polyline(points: [_pts.last, _pts.first], color: Sk.paper, strokeWidth: 1.2, pattern: StrokePattern.dashed(segments: const [6, 6])),
              if (_walking && here != null && _pts.isNotEmpty) Polyline(points: [_pts.last, here], color: Sk.lime, strokeWidth: 1.2),
            ]),
            MarkerLayer(markers: [
              for (var i = 0; i < _pts.length; i++) Marker(point: _pts[i], width: 16, height: 16, child: _Corner(first: i == 0)),
              if (here != null) Marker(point: here, width: 24, height: 24, child: const _Here()),
            ]),
            const _Credit(),
          ],
        ),
        Positioned(
          left: 0,
          right: 0,
          top: 0,
          child: IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [Sk.navy.withValues(alpha: 0.6), Sk.navy.withValues(alpha: 0)],
                ),
              ),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 30),
                child: Row(children: [
                  Expanded(
                    child: Text(
                      _mode == MapMode.tap ? 'Tap each corner' : (_walking ? 'Walking the edge' : 'Walk the edge'),
                      style: SkType.corner(color: Sk.paper),
                    ),
                  ),
                  Text(
                    _mode == MapMode.gps && _here != null ? 'GPS ±${_here!.accuracy.round()} m' : '${_pts.length} corners',
                    style: SkType.meta(color: Sk.paper.withValues(alpha: 0.8)),
                  ),
                ]),
              ),
            ),
          ),
        ),
        Positioned(
          right: 12,
          bottom: 40,
          child: SkRoundButton(icon: Icons.my_location_rounded, tooltip: 'Show where I am', raised: true, onTap: _locate),
        ),
      ]),
    );
  }
}

/// The imagery credit, always visible in the bottom-left corner of the map.
class _Credit extends StatelessWidget {
  const _Credit();

  @override
  Widget build(BuildContext context) => Align(
        alignment: Alignment.bottomLeft,
        child: Container(
          margin: const EdgeInsets.all(10),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
          decoration: BoxDecoration(color: Sk.navy.withValues(alpha: 0.55), borderRadius: BorderRadius.circular(999)),
          child: Text(_imageryCredit, maxLines: 1, overflow: TextOverflow.ellipsis, style: SkType.meta(color: Sk.paper).copyWith(fontSize: 10)),
        ),
      );
}

class _Corner extends StatelessWidget {
  const _Corner({required this.first});
  final bool first;

  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(
          color: first ? Sk.lime : Sk.paper,
          shape: BoxShape.circle,
          border: Border.all(color: Sk.navy, width: 2),
        ),
      );
}

class _Here extends StatelessWidget {
  const _Here();

  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(
          color: Sk.sky,
          shape: BoxShape.circle,
          border: Border.all(color: Sk.paper, width: 3),
          boxShadow: Sk.shadow,
        ),
      );
}

/// A still, rounded view of a mapped field on the satellite imagery.
class FieldPreview extends StatelessWidget {
  const FieldPreview({super.key, required this.points, this.height = 190});
  final List<LatLng> points;
  final double height;

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(Sk.radiusSmall),
        child: SizedBox(
          height: height,
          child: IgnorePointer(
            child: FlutterMap(
              options: MapOptions(
                initialCenter: points.isEmpty ? _nigeria : points.first,
                initialZoom: 16,
                initialCameraFit: points.length >= 3 ? CameraFit.coordinates(coordinates: points, padding: const EdgeInsets.all(28), maxZoom: 18) : null,
                backgroundColor: Sk.card,
                interactionOptions: const InteractionOptions(flags: InteractiveFlag.none),
              ),
              children: [
                TileLayer(urlTemplate: _imagery, userAgentPackageName: 'ng.skyscore.field', maxNativeZoom: 18),
                if (points.length >= 3)
                  PolygonLayer(polygons: [
                    Polygon(points: points, color: Sk.lime.withValues(alpha: 0.16), borderColor: Sk.lime, borderStrokeWidth: 2),
                  ]),
                const _Credit(),
              ],
            ),
          ),
        ),
      );
}

/// Fastest GPS the phone allows: every fix, about twice a second, so a walk draws as it happens.
LocationSettings liveGpsSettings() {
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
    return AndroidSettings(accuracy: LocationAccuracy.bestForNavigation, distanceFilter: 0, intervalDuration: const Duration(milliseconds: 500));
  }
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.iOS) {
    return AppleSettings(accuracy: LocationAccuracy.bestForNavigation, distanceFilter: 0, activityType: ActivityType.fitness, pauseLocationUpdatesAutomatically: false);
  }
  return const LocationSettings(accuracy: LocationAccuracy.best, distanceFilter: 0);
}
