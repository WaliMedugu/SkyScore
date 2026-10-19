// New application in four steps: the farmer (found or registered), the field (a field already mapped for a
// returning farmer, or a new one), this season's crop with any legume between its rows, then a review.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';
import 'analysis.dart';
import 'farmers.dart';
import 'field_map.dart';

const _steps = ['Farmer', 'Field', 'Crop', 'Review'];

const _tenures = [
  ('family', 'Family land'),
  ('owned', 'Owned'),
  ('leased', 'Leased'),
  ('rented', 'Rented'),
  ('allocated', 'Allocated'),
];

class ApplyScreen extends StatefulWidget {
  const ApplyScreen({super.key, this.farmer});
  final Json? farmer;

  @override
  State<ApplyScreen> createState() => _ApplyScreenState();
}

class _ApplyScreenState extends State<ApplyScreen> {
  int _step = 0;
  Json? _farmer;
  FieldResult? _field;
  /// A field already mapped for this farmer: a returning farmer applies on it for another season.
  Json? _existingFarm;
  Future<List<Json>>? _farms;
  String? _crop;
  /// A legume sown between the rows of maize, sorghum or millet.
  String? _companion;
  String _tenure = 'family';
  late Future<Json> _meta = Api.getJson('/meta');
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _farmer = widget.farmer;
    if (_farmer != null) {
      _step = 1;
      _farms = _loadFarms(_farmer!);
    }
  }

  Future<List<Json>> _loadFarms(Json farmer) => Api.getList('/farms', {'farmerId': '${farmer['id']}'});

  /// Picks a field already mapped; this season's crop starts as the one it grew last.
  void _useFarm(Json farm) => setState(() {
        _existingFarm = farm;
        _field = null;
        _crop = '${farm['crop']}';
        _companion = null;
      });

  bool get _canNext => switch (_step) {
        0 => _farmer != null,
        1 => _field != null || _existingFarm != null,
        2 => _crop != null,
        _ => false,
      };

  void _back() {
    if (_step == 0 || (_step == 1 && widget.farmer != null)) {
      Navigator.pop(context);
    } else {
      setState(() {
        _step--;
        _error = null;
      });
    }
  }

  Future<void> _mapField() async {
    final r = await openPage<FieldResult>(context, FieldMapScreen(initial: _field));
    if (r != null && mounted) {
      setState(() {
        _field = r;
        _existingFarm = null;
      });
    }
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final farm = _existingFarm ??
          (await Api.post('/farms', {
            'farmerId': _farmer!['id'],
            'polygon': _field!.toGeoJson(),
            'crop': _crop,
            'tenure': _tenure,
            'mapMethod': _field!.method,
          }))['farm'] as Json;
      if (!mounted) return;
      await Navigator.pushReplacement(
        context,
        MaterialPageRoute<void>(
          builder: (_) => AnalysisScreen(farm: farm, farmerName: '${_farmer!['name'] ?? ''}', crop: _crop, companion: _companion),
        ),
      );
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottom = _step == 3
        ? SkButton('Read the field from space', kind: SkButtonKind.accent, icon: Icons.satellite_alt_rounded, busy: _busy, onPressed: _submit)
        : Row(children: [
            if (_step > 0 && !(_step == 1 && widget.farmer != null)) ...[
              Expanded(child: SkButton('Back', kind: SkButtonKind.quiet, onPressed: _back)),
              const SizedBox(width: 10),
            ],
            Expanded(child: SkButton('Next', onPressed: _canNext ? () => setState(() => _step++) : null)),
          ]);
    return PopScope(
      canPop: _step == 0 || (_step == 1 && widget.farmer != null),
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _back();
      },
      child: SkPage(
        title: 'New application',
        onBack: _back,
        trailing: Text('${_step + 1} of ${_steps.length}', style: SkType.meta(color: Sk.muted)),
        bottom: bottom,
        children: [
          _Stepper(step: _step),
          const SizedBox(height: 22),
          switch (_step) {
            0 => _FarmerStep(
                selected: _farmer,
                onSelected: (f) => setState(() {
                  _farmer = f;
                  _farms = _loadFarms(f);
                  _existingFarm = null;
                  _step = 1;
                }),
                onClear: () => setState(() => _farmer = null),
              ),
            1 => _fieldStep(),
            2 => _cropStep(),
            _ => _reviewStep(),
          },
        ],
      ),
    );
  }

  Widget _fieldStep() => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        FutureBuilder<List<Json>>(
          future: _farms,
          builder: (context, snap) {
            final farms = snap.data ?? const <Json>[];
            if (farms.isEmpty) return const SizedBox.shrink();
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const SkSectionLabel('Fields already mapped'),
              for (final farm in farms) ...[
                _existingFieldCard(farm),
                const SizedBox(height: Sk.gap),
              ],
              const SkSectionLabel('Or a new field'),
            ]);
          },
        ),
        _newFieldStep(),
      ]);

  /// A field the farmer already has. One with a loan still running can't back another until it's repaid.
  Widget _existingFieldCard(Json farm) {
    final loan = farm['loan'] as Json?;
    final open = loan != null && !const ['REPAID', 'DECLINED', 'EXPIRED'].contains(loan['state']);
    final selected = _existingFarm?['id'] == farm['id'];
    return SkCard(
      highlight: selected,
      label: '${farm['name'] ?? 'Field'}',
      meta: open ? 'loan running' : '${asNum(farm['areaHa'])?.toStringAsFixed(2) ?? '–'} ha',
      onTap: open ? null : () => _useFarm(farm),
      child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        Expanded(
          child: Text(
            open ? 'Can be financed again once the current loan is repaid.' : 'Last grown: ${farm['cropLabel'] ?? farm['crop'] ?? '–'}',
            style: SkType.small(color: selected ? Sk.paper.withValues(alpha: 0.7) : Sk.muted),
          ),
        ),
        Icon(selected ? Icons.check_circle_rounded : (open ? Icons.lock_clock_outlined : Icons.landscape_outlined), color: selected ? Sk.lime : null),
      ]),
    );
  }

  Widget _newFieldStep() {
    final f = _field;
    if (f == null) {
      return SkCard(
        label: 'Map the field',
        meta: 'GPS or tap',
        minHeight: 220,
        onTap: _mapField,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const SkDotLabel('Walk the boundary with GPS, or tap its corners on the satellite photo.'),
          const SizedBox(height: 18),
          Row(children: [
            const Icon(Icons.map_outlined, size: 44),
            const Spacer(),
            SkRoundButton(icon: Icons.arrow_forward_rounded, active: true, onTap: _mapField, tooltip: 'Map the field'),
          ]),
        ]),
      );
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SkHighlightCard(
        label: 'Field',
        meta: f.method == 'gps' ? 'walked with GPS' : 'tapped on the map',
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SkDotLabel('${f.points.length} corners'),
          const SizedBox(height: 10),
          SkBigStat(value: f.hectares.toStringAsFixed(2), unit: 'hectares', size: 76),
          const SizedBox(height: 16),
          FieldPreview(points: f.points),
        ]),
      ),
      const SizedBox(height: Sk.gap),
      SkButton('Map it again', kind: SkButtonKind.quiet, icon: Icons.edit_location_alt_outlined, onPressed: _mapField),
    ]);
  }

  Widget _cropStep() => SkFutureView<Json>(
        future: _meta,
        onRetry: () => setState(() => _meta = Api.getJson('/meta')),
        builder: (context, meta) {
          final crops = ((meta['crops'] as List?) ?? const []).cast<Json>();
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(padding: const EdgeInsets.fromLTRB(4, 0, 4, 12), child: Text('What will the farmer grow this season?', style: SkType.heading())),
            SkGrid(children: [
              for (final c in crops)
                SkCard(
                  highlight: c['key'] == _crop,
                  label: '${c['label']}',
                  minHeight: 112,
                  onTap: () => setState(() {
                    _crop = c['key'] as String;
                    _companion = null;
                  }),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                    Expanded(
                      child: Text(
                        '${c['hausa'] ?? ''}',
                        style: SkType.small(color: c['key'] == _crop ? Sk.paper.withValues(alpha: 0.64) : Sk.muted),
                      ),
                    ),
                    Icon(c['key'] == _crop ? Icons.check_circle_rounded : Icons.grass_rounded, color: c['key'] == _crop ? Sk.lime : null),
                  ]),
                ),
            ]),
            ..._companionChoice(crops),
            if (_existingFarm == null) ...[
              const SkSectionLabel('Land'),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final t in _tenures) _Choice(label: t.$2, selected: _tenure == t.$1, onTap: () => setState(() => _tenure = t.$1)),
              ]),
            ],
          ]);
        },
      );

  /// Cereals are often grown with a legume between the rows; the loan then adds the legume's seed.
  List<Widget> _companionChoice(List<Json> crops) {
    final crop = crops.where((c) => c['key'] == _crop).firstOrNull;
    final companions = ((crop?['companions'] as List?) ?? const []).cast<String>();
    if (companions.isEmpty) return const [];
    String label(String k) => '${crops.where((c) => c['key'] == k).firstOrNull?['label'] ?? k}'.toLowerCase();
    return [
      const SkSectionLabel('Grown with a legume between the rows?'),
      Wrap(spacing: 8, runSpacing: 8, children: [
        _Choice(label: 'No', selected: _companion == null, onTap: () => setState(() => _companion = null)),
        for (final k in companions) _Choice(label: 'With ${label(k)}', selected: _companion == k, onTap: () => setState(() => _companion = k)),
      ]),
    ];
  }

  Widget _reviewStep() {
    final f = _farmer!;
    final field = _field;
    final existing = _existingFarm;
    return FutureBuilder<Json>(
      future: _meta,
      builder: (context, snap) {
        final crops = ((snap.data?['crops'] as List?) ?? const []).cast<Json>();
        final crop = crops.where((c) => c['key'] == _crop).firstOrNull;
        final companion = crops.where((c) => c['key'] == _companion).firstOrNull;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 0, 4, 16),
            child: Text('Check the details, then read the field from space.', style: SkType.heading()),
          ),
          SkCard(
            label: '${f['name'] ?? ''}',
            meta: 'farmer',
            onTap: () => setState(() => _step = 0),
            child: SkDotLabel(
              '${f['phone'] ?? ''} · ${f['bvnVerified'] == true ? 'BVN verified' : 'BVN not verified'}',
              color: f['bvnVerified'] == true ? Sk.lime : Sk.watch,
            ),
          ),
          const SizedBox(height: Sk.gap),
          SkGridRow(children: [
            SkCard(
              label: 'Field',
              meta: existing != null ? 'mapped before' : (field!.method == 'gps' ? 'GPS' : 'map'),
              onTap: () => setState(() => _step = 1),
              child: SkBigStat(value: existing != null ? (asNum(existing['areaHa'])?.toStringAsFixed(2) ?? '–') : field!.hectares.toStringAsFixed(2), unit: 'ha', size: 40),
            ),
            SkCard(
              label: 'Crop',
              meta: existing != null ? 'this season' : _tenures.firstWhere((t) => t.$1 == _tenure).$2.toLowerCase(),
              onTap: () => setState(() => _step = 2),
              child: Text(
                '${crop?['label'] ?? _crop}${companion != null ? ' with ${'${companion['label']}'.toLowerCase()}' : ''}',
                style: SkType.title(companion != null ? 22 : 30),
              ),
            ),
          ]),
          const SizedBox(height: 18),
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 4),
            child: SkDotLabel(
              'SkyScore reads every satellite photo of this field since 2018, judges each rainy season and sizes an input loan. '
              'A boundary already registered to someone else is refused.',
              color: Sk.sky,
              maxLines: 6,
            ),
          ),
          if (_error != null) ...[
            const SizedBox(height: 16),
            SkNotice(text: _error!, color: Sk.stress),
          ],
        ]);
      },
    );
  }
}

/// Four pills that fill navy as the steps are done.
class _Stepper extends StatelessWidget {
  const _Stepper({required this.step});
  final int step;

  @override
  Widget build(BuildContext context) => Row(children: [
        for (var i = 0; i < _steps.length; i++) ...[
          if (i > 0) const SizedBox(width: 6),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              AnimatedContainer(
                duration: const Duration(milliseconds: 220),
                height: 6,
                decoration: BoxDecoration(
                  color: i < step ? Sk.navy : (i == step ? Sk.lime : Sk.card),
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
              const SizedBox(height: 8),
              Text(
                _steps[i],
                style: SkType.meta(color: i <= step ? Sk.navy : Sk.muted).copyWith(fontWeight: i == step ? FontWeight.w600 : null),
              ),
            ]),
          ),
        ],
      ]);
}

class _Choice extends StatelessWidget {
  const _Choice({required this.label, required this.selected, required this.onTap});
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        selected: selected,
        child: GestureDetector(
          onTap: onTap,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 160),
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 11),
            decoration: BoxDecoration(color: selected ? Sk.navy : Sk.paper, borderRadius: BorderRadius.circular(999)),
            child: Text(label, style: SkType.meta(color: selected ? Sk.paper : Sk.navy).copyWith(fontSize: 14)),
          ),
        ),
      );
}

/// Step one: find the farmer on the book, or register them with their consent.
class _FarmerStep extends StatefulWidget {
  const _FarmerStep({required this.selected, required this.onSelected, required this.onClear});
  final Json? selected;
  final ValueChanged<Json> onSelected;
  final VoidCallback onClear;

  @override
  State<_FarmerStep> createState() => _FarmerStepState();
}

class _FarmerStepState extends State<_FarmerStep> {
  bool _register = false;
  final _q = TextEditingController();
  late Future<Json> _results = _find();
  Timer? _debounce;

  final _first = TextEditingController();
  final _last = TextEditingController();
  final _phone = TextEditingController();
  final _bvn = TextEditingController();
  final _born = TextEditingController();
  final _hub = TextEditingController();
  String? _gender;
  bool _trained = false;
  bool _consent = false;
  bool _busy = false;
  String? _error;

  Future<Json> _find() => Api.getJson('/farmers', {'limit': '30', if (_q.text.trim().isNotEmpty) 'q': _q.text.trim()});

  @override
  void dispose() {
    _debounce?.cancel();
    for (final c in [_q, _first, _last, _phone, _bvn, _born, _hub]) {
      c.dispose();
    }
    super.dispose();
  }

  String? get _formProblem {
    if (_first.text.trim().length < 2 || _last.text.trim().length < 2) return 'Enter the first and last name.';
    if (_phone.text.replaceAll(RegExp(r'\D'), '').length < 10) return 'Enter the phone number.';
    if (_bvn.text.isNotEmpty && _bvn.text.length != 11) return 'A BVN has 11 digits.';
    final born = int.tryParse(_born.text);
    if (_born.text.isNotEmpty && (born == null || born < 1940 || born > DateTime.now().year - 14)) return 'Check the year of birth.';
    if (!_consent) return 'The farmer must agree before you register them.';
    return null;
  }

  Future<void> _submit() async {
    final problem = _formProblem;
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await Api.post('/farmers', {
        'firstName': _first.text.trim(),
        'lastName': _last.text.trim(),
        'phone': _phone.text.trim(),
        'gender': ?_gender,
        'birthYear': ?int.tryParse(_born.text),
        if (_bvn.text.trim().isNotEmpty) 'bvn': _bvn.text.trim(),
        if (_hub.text.trim().isNotEmpty) 'hub': _hub.text.trim(),
        'trained': _trained,
        'consent': true,
      });
      if (!mounted) return;
      final bvn = r['bvn'] as Json?;
      if (bvn?['message'] is String) showMessage(context, bvn!['message'] as String);
      widget.onSelected(r['farmer'] as Json);
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final picked = widget.selected;
    if (picked != null) {
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SkHighlightCard(
          label: '${picked['name'] ?? ''}',
          meta: 'farmer',
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SkDotLabel(
              '${picked['phone'] ?? ''} · ${picked['bvnVerified'] == true ? 'BVN verified' : 'BVN not verified'}',
              color: picked['bvnVerified'] == true ? Sk.lime : Sk.watch,
            ),
            if (picked['hub'] != null) ...[
              const SizedBox(height: 6),
              SkDotLabel('${picked['hub']}', color: Sk.sky),
            ],
          ]),
        ),
        const SizedBox(height: Sk.gap),
        SkButton('Choose someone else', kind: SkButtonKind.quiet, onPressed: widget.onClear),
      ]);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SkPillToggle<bool>(
        expand: true,
        options: const [(false, 'Find a farmer'), (true, 'Register new')],
        value: _register,
        onChanged: (v) => setState(() => _register = v),
      ),
      const SizedBox(height: 16),
      if (_register) _form() else _search(),
    ]);
  }

  Widget _search() => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        TextField(
          controller: _q,
          textInputAction: TextInputAction.search,
          style: SkType.body(color: Sk.navy).copyWith(fontSize: 16),
          onChanged: (_) {
            _debounce?.cancel();
            _debounce = Timer(const Duration(milliseconds: 350), () {
              if (mounted) setState(() => _results = _find());
            });
          },
          decoration: InputDecoration(
            hintText: 'Name or phone',
            fillColor: Sk.paper,
            prefixIcon: const Icon(Icons.search_rounded, color: Sk.muted),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: BorderSide.none),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: BorderSide.none),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: const BorderSide(color: Sk.navy, width: 1.5)),
          ),
        ),
        const SizedBox(height: 14),
        SkFutureView<Json>(
          future: _results,
          onRetry: () => setState(() => _results = _find()),
          builder: (context, r) {
            final items = ((r['items'] as List?) ?? const []).cast<Json>();
            if (items.isEmpty) {
              return SkNotice(
                text: _q.text.trim().isEmpty ? 'No farmers on the book yet.' : 'No farmer matches.',
                action: 'Register a new farmer',
                onAction: () => setState(() => _register = true),
              );
            }
            return Column(children: [
              for (final f in items)
                Padding(
                  padding: const EdgeInsets.only(bottom: Sk.gap),
                  child: FarmerTile(
                    farmer: f,
                    onTap: () => widget.onSelected(f),
                    trailing: const Icon(Icons.arrow_forward_rounded, size: 20),
                  ),
                ),
            ]);
          },
        ),
      ]);

  Widget _form() => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SkCard(
          label: 'Who',
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Expanded(child: SkField(label: 'First name', controller: _first, onCard: true, textCapitalization: TextCapitalization.words)),
              const SizedBox(width: 10),
              Expanded(child: SkField(label: 'Last name', controller: _last, onCard: true, textCapitalization: TextCapitalization.words)),
            ]),
            const SizedBox(height: 14),
            SkField(label: 'Phone', controller: _phone, onCard: true, keyboardType: TextInputType.phone),
            const SizedBox(height: 14),
            SkField(
              label: 'BVN (needed to borrow)',
              controller: _bvn,
              onCard: true,
              keyboardType: TextInputType.number,
              maxLength: 11,
              hint: '11 digits',
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            ),
            const SizedBox(height: 14),
            Text('Gender', style: SkType.meta(color: Sk.muted)),
            const SizedBox(height: 8),
            Row(children: [
              _Choice(label: 'Female', selected: _gender == 'female', onTap: () => setState(() => _gender = 'female')),
              const SizedBox(width: 8),
              _Choice(label: 'Male', selected: _gender == 'male', onTap: () => setState(() => _gender = 'male')),
            ]),
            const SizedBox(height: 14),
            Row(children: [
              Expanded(
                child: SkField(
                  label: 'Year of birth',
                  controller: _born,
                  onCard: true,
                  keyboardType: TextInputType.number,
                  maxLength: 4,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                ),
              ),
              const SizedBox(width: 10),
              Expanded(child: SkField(label: 'Training hub', controller: _hub, onCard: true, textCapitalization: TextCapitalization.words)),
            ]),
            const SizedBox(height: 6),
            SwitchListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 4),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Sk.radiusSmall)),
              value: _trained,
              onChanged: (v) => setState(() => _trained = v),
              title: Text('Finished agripreneur training', style: SkType.body()),
            ),
          ]),
        ),
        const SizedBox(height: Sk.gap),
        SkCard(
          label: 'Consent',
          meta: 'NDPA 2023',
          onTap: () => setState(() => _consent = !_consent),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Checkbox(value: _consent, onChanged: (v) => setState(() => _consent = v ?? false)),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                'The farmer agrees that Ecobank may check their BVN, keep their details and read satellite photos of the field '
                'they register, to assess and monitor an input loan.',
                style: SkType.small(),
              ),
            ),
          ]),
        ),
        if (_error != null) ...[
          const SizedBox(height: 14),
          SkDotLabel(_error!, color: Sk.stress, maxLines: 4),
        ],
        const SizedBox(height: 16),
        SkButton('Register farmer', onPressed: _submit, busy: _busy),
        const SizedBox(height: 4),
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 8, 4, 0),
          child: Text('The farmer gets a welcome SMS with your name.', style: SkType.small(color: Sk.muted)),
        ),
      ]);
}
