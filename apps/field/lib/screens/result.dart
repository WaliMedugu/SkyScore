// The verdict: a giant score with its band, the six factors, the seasons seen from space, and the offer.
import 'package:flutter/material.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';
import '../widgets/science.dart';
import 'consent.dart';
import 'loan.dart';

const _bandStatus = {'A': 'APPROVE', 'B': 'APPROVE', 'C': 'REVIEW', 'D': 'DECLINE', 'E': 'DECLINE'};

class ResultScreen extends StatefulWidget {
  const ResultScreen({super.key, required this.id, this.initial});
  final String id;

  /// The application as the stream delivered it, shown straight away.
  final Json? initial;

  @override
  State<ResultScreen> createState() => _ResultScreenState();
}

class _ResultScreenState extends State<ResultScreen> {
  late Future<Json> _app = widget.initial != null ? Future.value(widget.initial!) : _fetch();
  Future<Json>? _analysis;
  String _photo = 'rgb';

  Future<Json> _fetch() => Api.getJson('/applications/${widget.id}');

  Future<void> _reload() async {
    setState(() {
      _app = _fetch();
      _analysis = null;
    });
    try {
      await _app;
    } catch (_) {
      // Shown on the page.
    }
  }

  Future<void> _open(Widget page) async {
    await openPage<void>(context, page);
    if (mounted) await _reload();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Json>(
        future: _app,
        builder: (context, snap) {
          final app = snap.connectionState == ConnectionState.done ? snap.data : null;
          final status = app?['status'] as String?;
          final Widget? action = switch (status) {
            'APPROVED' => SkButton(
                "Get the farmer's consent",
                kind: SkButtonKind.accent,
                icon: Icons.sms_outlined,
                onPressed: () => _open(ConsentScreen(application: app!)),
              ),
            'ACCEPTED' when app?['loanId'] != null => SkButton('Open the loan', onPressed: () => _open(LoanScreen(id: '${app!['loanId']}'))),
            _ => null,
          };
          return SkPage(
            title: 'Result',
            onRefresh: _reload,
            trailing: status == null ? null : SkStatusChip(status),
            bottom: action,
            children: [
              if (snap.hasError)
                SkNotice(text: friendlyError(snap.error!), color: Sk.stress, action: 'Try again', onAction: _reload)
              else if (app == null)
                const SkLoading()
              else
                _body(app),
            ],
          );
        },
      );

  Widget _body(Json app) {
    final farm = app['farm'] as Json?;
    final farmer = app['farmer'] as Json?;
    final assessment = app['assessment'] as Json?;
    final score = assessment?['score'] as Json?;
    final offer = (app['offer'] as Json?) ?? (assessment?['offer'] as Json?);
    final status = (app['status'] as String?) ?? '';
    final seasons = ((assessment?['seasons'] as List?) ?? const []).cast<Json>();
    final factors = ((score?['factors'] as List?) ?? const []).cast<Json>();
    final ghost = app['ghost'] == true || score?['ghost'] == true;
    if (farm != null) _analysis ??= Api.getJson('/farms/${farm['id']}/analysis');

    final header = [
      Padding(padding: const EdgeInsets.fromLTRB(4, 4, 4, 0), child: Text('${farmer?['name'] ?? ''}', style: SkType.corner())),
      const SizedBox(height: 4),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Text(
          [
            farm?['name'],
            if (asNum(farm?['areaHa']) case final ha?) '${trimNum(ha, 2)} ha',
            if (app['seasonYear'] != null) '${app['seasonYear']} season',
          ].whereType<String>().join(' · '),
          style: SkType.small(color: Sk.muted),
        ),
      ),
    ];

    if (score == null) {
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        ...header,
        const SizedBox(height: 22),
        SkNotice(
          title: status == 'ANALYZING' ? 'Still reading the field' : 'No score yet',
          text: 'The satellite read is still running. Pull down to refresh in a minute.',
          color: Sk.watch,
          action: 'Refresh',
          onAction: _reload,
        ),
      ]);
    }

    final band = (score['band'] as String?) ?? '';
    final decision = score['decision'] as String?;
    final total = factors.fold<num>(0, (a, f) => a + (asNum(f['points']) ?? 0));
    final strengths = ((score['strengths'] as List?) ?? const []).cast<String>();
    final concerns = ((score['concerns'] as List?) ?? const []).cast<String>();
    final cultivated = seasons.where((s) => s['label'] == 'CULTIVATED').length;

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      ...header,
      const SizedBox(height: 8),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Flexible(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: ScoreNumeral(score: asInt(score['score']), size: 176, color: ghost ? Sk.noData : null),
          ),
        ),
        const SizedBox(width: 14),
        Padding(
          padding: const EdgeInsets.only(top: 26),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('SkyScore\nout of 100', style: SkType.title(20)),
            const SizedBox(height: 14),
            SkStatusChip(ghost ? 'DECLINE' : _bandStatus[band], text: ghost ? 'No farm found' : 'Band $band'),
          ]),
        ),
      ]),
      const SizedBox(height: 10),
      Wrap(spacing: 8, runSpacing: 8, children: [
        SkStatusChip(decision),
        if (score['confidence'] != null) SkStatusChip('INFO', text: '${'${score['confidence']}'.toLowerCase()} confidence'),
        SkStatusChip('CULTIVATED', text: '$cultivated of ${seasons.length} seasons farmed'),
      ]),
      const SizedBox(height: 18),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Text('${score['headline'] ?? ''}', style: SkType.title(26)),
      ),
      if (factors.isNotEmpty) ...[
        SkSectionLabel('Six factors', trailing: Text('${trimNum(total)} points', style: SkType.meta(color: Sk.muted))),
        SkGrid(children: [for (final f in factors) FactorCard(factor: f)]),
      ],
      const SkSectionLabel('Season by season'),
      SkCard(
        label: '$cultivated of ${seasons.length} rainy seasons farmed',
        meta: seasons.isEmpty ? null : 'since ${seasons.first['year']}',
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SeasonStrip(seasons: seasons),
          const SizedBox(height: 18),
          FutureBuilder<Json>(
            future: _analysis,
            builder: (context, a) {
              final data = a.data;
              if (data == null || data['ready'] != true) return const SizedBox(height: 8);
              final optical = (((data['series'] as Json?)?['optical'] as List?) ?? const []).cast<Json>();
              return NdviChart(points: optical, seasons: seasons);
            },
          ),
        ]),
      ),
      FutureBuilder<Json>(
        future: _analysis,
        builder: (context, a) {
          final data = a.data;
          final frames = ((data?['frames'] as List?) ?? const []).cast<Json>();
          final ring = (((data?['polygon'] as Json?)?['coordinates'] as List?)?.firstOrNull as List?) ?? const [];
          if (data == null || data['ready'] != true || frames.isEmpty) return const SizedBox.shrink();
          final frame = frames.last;
          return Padding(
            padding: const EdgeInsets.only(top: Sk.gap),
            child: SkCard(
              label: 'From space',
              meta: shortDate(frame['date'] as String?),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                SkPillToggle<String>(
                  expand: true,
                  options: const [('rgb', 'Photo'), ('ndvi', 'Greenness')],
                  value: _photo,
                  onChanged: (v) => setState(() => _photo = v),
                ),
                const SizedBox(height: 12),
                FieldPhoto(frame: frame, ring: ring, kind: _photo),
              ]),
            ),
          );
        },
      ),
      if (strengths.isNotEmpty) ...[
        const SizedBox(height: Sk.gap),
        SkCard(
          label: "In the farmer's favour",
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            for (final s in strengths) Padding(padding: const EdgeInsets.only(bottom: 8), child: SkDotLabel(s, maxLines: 4)),
          ]),
        ),
      ],
      if (concerns.isNotEmpty) ...[
        const SizedBox(height: Sk.gap),
        SkCard(
          label: 'To watch',
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            for (final c in concerns) Padding(padding: const EdgeInsets.only(bottom: 8), child: SkDotLabel(c, color: Sk.watch, maxLines: 4)),
          ]),
        ),
      ],
      const SkSectionLabel('The offer'),
      if (offer != null && offer['eligible'] == true)
        _OfferCard(offer: offer)
      else
        SkNotice(text: (offer?['reason'] as String?) ?? 'No loan offer for this field this season.', color: Sk.noData),
      if (_statusNote(app, ghost) case final note?) ...[
        const SizedBox(height: Sk.gap),
        SkNotice(text: note.$1, color: note.$2),
      ],
    ]);
  }

  (String, Color)? _statusNote(Json app, bool ghost) => switch (app['status']) {
        'REVIEW' => ('A loan officer is reviewing this application. The farmer gets an SMS when it is decided.', Sk.watch),
        'DECLINED' => (
            ghost
                ? 'No farming history was found on this land. Map the field the farmer actually farms.'
                : 'Not approved this season. ${app['officerNote'] ?? 'The farmer can apply again next season with more history.'}',
            Sk.stress,
          ),
        'ACCEPTED' => ('The farmer accepted this offer. The vouchers are on the loan.', Sk.lime),
        _ => null,
      };
}

class _OfferCard extends StatelessWidget {
  const _OfferCard({required this.offer});
  final Json offer;

  static const _months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /// The harvest at the prices when the farmer sells to repay, and what storing it until the best month would add.
  static String _harvestLine(Json offer) {
    final sale = asInt(offer['saleMonth']);
    final best = asInt(offer['bestMonth']);
    final value = asNum(offer['expectedRevenue']) ?? 0;
    final bestValue = asNum(offer['bestRevenue']) ?? 0;
    final share = ((asNum(offer['repaymentToRevenue']) ?? 0) * 100).round();
    final gain = value > 0 && bestValue > value ? ((bestValue / value - 1) * 100).round() : 0;
    final line = 'The harvest is worth about ${naira(value)} at ${_months[sale - 1]} prices; repayment is $share% of it.';
    return gain > 0 ? '$line Stored until ${_months[best - 1]}, it would fetch ${naira(bestValue)} (+$gain%).' : line;
  }

  @override
  Widget build(BuildContext context) {
    final items = ((offer['items'] as List?) ?? const []).cast<Json>();
    final soft = Sk.paper.withValues(alpha: 0.72);
    return SkHighlightCard(
      label: 'Inputs on credit',
      meta: 'repay by ${shortDate(offer['dueDate'] as String?)}',
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SkBigStat(value: naira(asNum(offer['principal'])), size: 56, label: '${trimNum(asNum(offer['financedHa']) ?? asNum(offer['areaHa']) ?? 0, 2)} ha financed'),
        const SizedBox(height: 18),
        for (final i in items)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                child: Text.rich(
                  TextSpan(children: [
                    TextSpan(text: '${i['qty']} × ${i['name']}', style: SkType.body(color: Sk.paper)),
                    TextSpan(text: '\n${i['unit'] ?? ''} · tranche ${i['tranche']}', style: SkType.small(color: soft)),
                  ]),
                ),
              ),
              const SizedBox(width: 12),
              Text(naira(asNum(i['amount'])), style: SkType.body(color: Sk.paper)),
            ]),
          ),
        Divider(color: Sk.paper.withValues(alpha: 0.18)),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: Text('To repay after harvest', style: SkType.body(color: soft))),
          Text(naira(asNum(offer['totalRepayable'])), style: SkType.bodyStrong(color: Sk.paper)),
        ]),
        if (asNum(offer['saleMonth']) != null) ...[
          const SizedBox(height: 10),
          Text(_harvestLine(offer), style: SkType.small(color: soft)),
        ],
        const SizedBox(height: 14),
        const SkDotLabel('Tranche 2 is released when the satellites see the crop come up.', maxLines: 3),
      ]),
    );
  }
}
