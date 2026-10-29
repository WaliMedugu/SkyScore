// On-site check of a registered field: the agent walks the boundary with GPS, the app compares the walk with the
// boundary on file, and a matching walk unlocks the land evidence record (document, holder, attestation, witness).
import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';
import 'field_map.dart';

const _imagery = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

const _tenures = [
  ('CERTIFICATE_OF_OCCUPANCY', 'C of O'),
  ('CUSTOMARY_RIGHT', 'Customary right'),
  ('ALLOCATION_LETTER', 'Allocation letter'),
  ('FAMILY_LAND', 'Family land'),
  ('LEASE', 'Lease or rent'),
  ('COLLECTIVE_LAND', 'Collective land'),
];

bool _inside(LatLng p, List<LatLng> poly) {
  var c = false;
  for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    final a = poly[i], b = poly[j];
    if ((a.latitude > p.latitude) != (b.latitude > p.latitude) &&
        p.longitude < (b.longitude - a.longitude) * (p.latitude - a.latitude) / (b.latitude - a.latitude) + a.longitude) {
      c = !c;
    }
  }
  return c;
}

/// Share of the two shapes that coincide (intersection over union), sampled on a 60 × 60 grid.
double overlap(List<LatLng> a, List<LatLng> b) {
  if (a.length < 3 || b.length < 3) return 0;
  final all = [...a, ...b];
  final lat0 = all.map((p) => p.latitude).reduce(math.min), lat1 = all.map((p) => p.latitude).reduce(math.max);
  final lng0 = all.map((p) => p.longitude).reduce(math.min), lng1 = all.map((p) => p.longitude).reduce(math.max);
  var both = 0, either = 0;
  const n = 60;
  for (var i = 0; i < n; i++) {
    for (var j = 0; j < n; j++) {
      final p = LatLng(lat0 + (lat1 - lat0) * (i + 0.5) / n, lng0 + (lng1 - lng0) * (j + 0.5) / n);
      final ia = _inside(p, a), ib = _inside(p, b);
      if (ia && ib) both++;
      if (ia || ib) either++;
    }
  }
  return either == 0 ? 0 : both / either;
}

class SiteVisitScreen extends StatefulWidget {
  const SiteVisitScreen({super.key, required this.farm, this.farmerName});
  final Json farm;
  final String? farmerName;

  @override
  State<SiteVisitScreen> createState() => _SiteVisitScreenState();
}

class _SiteVisitScreenState extends State<SiteVisitScreen> {
  final _map = MapController();
  late final List<LatLng> _registered = [
    for (final c in (((widget.farm['polygon'] as Json?)?['coordinates'] as List?)?.firstOrNull as List? ?? const []))
      LatLng((asNum((c as List)[1]) ?? 0).toDouble(), (asNum(c[0]) ?? 0).toDouble()),
  ];
  final List<LatLng> _walk = [];
  StreamSubscription<Position>? _gps;
  Position? _here;
  bool _walking = false;
  String? _gpsError;

  String _tenure = 'FAMILY_LAND';
  final _holder = TextEditingController();
  final _issuedBy = TextEditingController();
  final _docRef = TextEditingController();
  final _attested = TextEditingController();
  final _witness = TextEditingController();
  bool _consent = false;
  bool _busy = false;
  String? _error;
  bool _saved = false;

  @override
  void dispose() {
    _gps?.cancel();
    for (final c in [_holder, _issuedBy, _docRef, _attested, _witness]) {
      c.dispose();
    }
    super.dispose();
  }

  List<LatLng> get _ring => _registered.length > 1 && _registered.first == _registered.last ? _registered.sublist(0, _registered.length - 1) : _registered;
  double get _match => overlap(_walk, _ring);
  bool get _onSite => _here != null && _inside(LatLng(_here!.latitude, _here!.longitude), _ring);
  double get _metres {
    var m = 0.0;
    for (var i = 1; i < _walk.length; i++) {
      m += const Distance().as(LengthUnit.Meter, _walk[i - 1], _walk[i]);
    }
    return m;
  }

  bool get _confirmed => _walk.length >= 3 && _match >= 0.7;

  Future<void> _ensureLocation() async {
    if (!await Geolocator.isLocationServiceEnabled()) throw 'Turn on location (GPS) on this phone.';
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) throw 'SkyScore needs location permission to check the field.';
  }

  Future<void> _start() async {
    setState(() {
      _gpsError = null;
      _walk.clear();
      _walking = true;
    });
    try {
      await _ensureLocation();
      _gps = Geolocator.getPositionStream(locationSettings: liveGpsSettings()).listen(
        (p) {
          setState(() {
            _here = p;
            if (p.accuracy <= 50) _walk.add(LatLng(p.latitude, p.longitude));
          });
          _map.move(LatLng(p.latitude, p.longitude), math.max(_map.camera.zoom, 19));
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

  void _stop() {
    _gps?.cancel();
    _gps = null;
    setState(() => _walking = false);
  }

  Future<void> _save() async {
    if ([_holder, _issuedBy, _attested, _witness].any((c) => c.text.trim().length < 2)) {
      setState(() => _error = 'Fill in the holder, who issued it, who attests and the boundary witness.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await Api.post('/farms/${widget.farm['id']}/land', {
        'tenure': _tenure,
        if (_docRef.text.trim().isNotEmpty) 'documentRef': _docRef.text.trim(),
        'issuedBy': _issuedBy.text.trim(),
        'holderName': _holder.text.trim(),
        'holderConsent': _consent,
        'attestedBy': _attested.text.trim(),
        'boundaryWitness': _witness.text.trim(),
      });
      if (mounted) setState(() => _saved = true);
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final land = widget.farm['land'] as Json?;
    final match = _match;
    final here = _here == null ? null : LatLng(_here!.latitude, _here!.longitude);
    final verdict = _walk.length < 3
        ? (_walking ? 'Walk slowly along the edge of the field.' : 'Stand at a corner of the field, then start the walk.')
        : _confirmed
            ? 'Boundary confirmed on site.'
            : match >= 0.4
                ? 'Partly matches. Keep walking the full edge.'
                : "Doesn't match the field on file.";
    return SkPage(
      title: 'Confirm on site',
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 4, 4, 14),
          child: Text('${widget.farm['name'] ?? 'Field'}', style: SkType.title(34)),
        ),
        ClipRRect(
          borderRadius: BorderRadius.circular(Sk.radius),
          child: SizedBox(
            height: 320,
            child: FlutterMap(
              mapController: _map,
              options: MapOptions(
                initialCenter: _ring.isEmpty ? const LatLng(9.6, 8.1) : _ring.first,
                initialZoom: 16,
                initialCameraFit: _ring.length >= 3 ? CameraFit.coordinates(coordinates: _ring, padding: const EdgeInsets.all(40), maxZoom: 18) : null,
                backgroundColor: Sk.card,
                interactionOptions: const InteractionOptions(flags: InteractiveFlag.all & ~InteractiveFlag.rotate),
              ),
              children: [
                TileLayer(urlTemplate: _imagery, userAgentPackageName: 'ng.skyscore.field', maxNativeZoom: 18),
                if (_ring.length >= 3)
                  PolygonLayer(polygons: [
                    Polygon(points: _ring, color: Sk.paper.withValues(alpha: 0.12), borderColor: Sk.paper, borderStrokeWidth: 2, pattern: StrokePattern.dashed(segments: const [8, 6])),
                  ]),
                if (_walk.length >= 2) PolylineLayer(polylines: [Polyline(points: _walk, color: Sk.lime, strokeWidth: 3)]),
                if (here != null)
                  CircleLayer(circles: [
                    CircleMarker(point: here, radius: _here!.accuracy, useRadiusInMeter: true, color: Sk.sky.withValues(alpha: 0.18), borderColor: Sk.sky, borderStrokeWidth: 1),
                  ]),
                if (here != null)
                  MarkerLayer(markers: [
                    Marker(
                      point: here,
                      width: 22,
                      height: 22,
                      child: Container(decoration: BoxDecoration(color: Sk.sky, shape: BoxShape.circle, border: Border.all(color: Sk.paper, width: 3))),
                    ),
                  ]),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        const SkDotLabel('Dashed white: the boundary on file. Lime: your walk.', color: Sk.noData),
        const SizedBox(height: 16),
        SkGridRow(children: [
          SkCard(
            label: 'Walked',
            meta: _walk.length < 3 ? 'live' : '${(match * 100).round()}% match',
            child: SkBigStat(value: _metres.toStringAsFixed(0), unit: 'm', size: 46, tabular: true),
          ),
          SkCard(
            label: 'Phone',
            meta: _here == null ? 'no fix' : '±${_here!.accuracy.round()} m',
            child: _here != null && _ring.length < 3 ? SkDotLabel('${_here!.latitude.toStringAsFixed(6)}, ${_here!.longitude.toStringAsFixed(6)}', color: Sk.sky) : SkDotLabel(_here == null ? 'Start the walk' : (_onSite ? 'Inside the field' : 'Outside the field'), color: _onSite ? Sk.lime : Sk.watch),
          ),
        ]),
        const SizedBox(height: 12),
        SkDotLabel(_gpsError ?? verdict, color: _gpsError != null ? Sk.stress : (_confirmed ? Sk.lime : Sk.watch), maxLines: 3),
        const SizedBox(height: 14),
        SkButton(
          _walking ? 'Stop the walk' : (_walk.isEmpty ? 'Start the GPS walk' : 'Walk again'),
          kind: _walking ? SkButtonKind.quiet : SkButtonKind.primary,
          icon: _walking ? Icons.stop_rounded : Icons.directions_walk_rounded,
          onPressed: _walking ? _stop : _start,
        ),
        if (_walk.length >= 3 && !_walking) ...[
          const SizedBox(height: 8),
          Text('Walked ${trimNum(areaHa(_walk), 2)} ha · on file ${trimNum(areaHa(_ring), 2)} ha', style: SkType.small(color: Sk.muted)),
        ],
        const SkSectionLabel('Land evidence'),
        if (_saved)
          const SkHighlightCard(
            label: 'Recorded',
            meta: 'awaiting officer',
            child: SkDotLabel('Boundary walked and land evidence recorded. A loan officer checks it next.'),
          )
        else if (land != null && !_confirmed)
          SkCard(
            label: '${land['tenureLabel'] ?? 'On file'}',
            metaWidget: SkStatusChip(land['status'] as String?),
            child: SkDotLabel('Holder ${land['holderName'] ?? '—'} · witness ${land['boundaryWitness'] ?? '—'}', color: Sk.sky),
          )
        else if (!_confirmed)
          const SkNotice(text: 'Walk the boundary first. The record unlocks once the walk matches the field on file.')
        else
          SkCard(
            label: 'Who may farm this field',
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final t in _tenures)
                  ChoiceChip(
                    label: Text(t.$2),
                    selected: _tenure == t.$1,
                    onSelected: (_) => setState(() => _tenure = t.$1),
                    selectedColor: Sk.navy,
                    labelStyle: SkType.meta(color: _tenure == t.$1 ? Sk.paper : Sk.navy).copyWith(fontSize: 13),
                    showCheckmark: false,
                    shape: const StadiumBorder(),
                    side: BorderSide.none,
                    backgroundColor: Sk.paper,
                  ),
              ]),
              const SizedBox(height: 14),
              SkField(label: 'Name on the document', controller: _holder, onCard: true, textCapitalization: TextCapitalization.words),
              const SizedBox(height: 12),
              SkField(label: 'Issued or allocated by', controller: _issuedBy, onCard: true),
              const SizedBox(height: 12),
              SkField(label: 'Document number (C of O, customary right)', controller: _docRef, onCard: true),
              const SizedBox(height: 12),
              SkField(label: "Collective's chair or secretary", controller: _attested, onCard: true, textCapitalization: TextCapitalization.words),
              const SizedBox(height: 12),
              SkField(label: 'Boundary witness who walked with you', controller: _witness, onCard: true, textCapitalization: TextCapitalization.words),
              SwitchListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 4),
                value: _consent,
                onChanged: (v) => setState(() => _consent = v),
                title: Text('The holder agreed in writing', style: SkType.body()),
              ),
              if (_error != null) ...[
                const SizedBox(height: 8),
                SkDotLabel(_error!, color: Sk.stress, maxLines: 4),
              ],
              const SizedBox(height: 12),
              SkButton('Record land evidence', kind: SkButtonKind.accent, busy: _busy, onPressed: _save),
            ]),
          ),
      ],
    );
  }
}
