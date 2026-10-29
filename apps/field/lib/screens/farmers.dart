// Farmers on the book, and one farmer's fields, applications and loans.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';
import 'analysis.dart';
import 'apply.dart';
import 'loan.dart';
import 'result.dart';
import 'site_visit.dart';

const _attention = {'WATCH', 'STRESS', 'FLOOD'};

/// One farmer in a list: name, hub, fields and the latest loan's state.
class FarmerTile extends StatelessWidget {
  const FarmerTile({super.key, required this.farmer, required this.onTap, this.trailing});
  final Json farmer;
  final VoidCallback onTap;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final f = farmer;
    final loan = f['latestLoan'] as Json?;
    final farms = asInt(f['farms']);
    final ha = asNum(f['hectares']);
    final status = loan == null ? null : (loan['state'] == 'REPAID' ? 'REPAID' : (loan['health'] as String?) ?? loan['state'] as String?);
    return SkCard(
      label: '${f['name'] ?? ''}',
      meta: (f['hub'] as String?) ?? (f['phone'] as String?),
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 18),
      onTap: onTap,
      child: Row(children: [
        Expanded(
          child: SkDotLabel(
            [
              '${f['phone'] ?? ''}',
              if (farms > 0) '${plural(farms, 'field')}${ha != null && ha > 0 ? ' · ${trimNum(ha, 2)} ha' : ''}',
            ].where((s) => s.isNotEmpty).join(' · '),
            color: f['bvnVerified'] == true ? Sk.lime : Sk.noData,
            maxLines: 1,
          ),
        ),
        if (trailing != null) trailing! else if (status != null) Padding(padding: const EdgeInsets.only(left: 8), child: SkStatusChip(status)),
      ]),
    );
  }
}

class FarmersTab extends StatefulWidget {
  const FarmersTab({super.key, required this.refresh, required this.onOpen});
  final int refresh;
  final Future<void> Function(Widget page) onOpen;

  @override
  State<FarmersTab> createState() => _FarmersTabState();
}

class _FarmersTabState extends State<FarmersTab> {
  final _q = TextEditingController();
  late Future<Json> _list = _fetch();
  String _filter = 'all';
  Timer? _debounce;

  Future<Json> _fetch() => Api.getJson('/farmers', {'limit': '200', if (_q.text.trim().isNotEmpty) 'q': _q.text.trim()});

  @override
  void didUpdateWidget(FarmersTab old) {
    super.didUpdateWidget(old);
    if (old.refresh != widget.refresh) setState(() => _list = _fetch());
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  void _search(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (mounted) setState(() => _list = _fetch());
    });
  }

  Future<void> _reload() async {
    setState(() => _list = _fetch());
    try {
      await _list;
    } catch (_) {
      // Shown in the list.
    }
  }

  bool _keep(Json f) {
    final loan = f['latestLoan'] as Json?;
    return switch (_filter) {
      'loans' => loan != null,
      'look' => loan != null && _attention.contains(loan['health']),
      _ => true,
    };
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: _reload,
      color: Sk.navy,
      backgroundColor: Sk.paper,
      child: FutureBuilder<Json>(
        future: _list,
        builder: (context, snap) {
          final items = ((snap.data?['items'] as List?) ?? const []).cast<Json>().where(_keep).toList();
          final header = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Expanded(child: Text('Farmers', style: SkType.title(44))),
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text(snap.hasData ? '${asInt(snap.data!['total'])} on the book' : '', style: SkType.meta(color: Sk.muted)),
              ),
            ]),
            const SizedBox(height: 18),
            TextField(
              controller: _q,
              onChanged: _search,
              textInputAction: TextInputAction.search,
              onSubmitted: (_) => setState(() => _list = _fetch()),
              style: SkType.body(color: Sk.navy).copyWith(fontSize: 16),
              decoration: InputDecoration(
                hintText: 'Name, phone or hub',
                fillColor: Sk.paper,
                prefixIcon: const Icon(Icons.search_rounded, color: Sk.muted),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: BorderSide.none),
                enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: BorderSide.none),
                focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: const BorderSide(color: Sk.navy, width: 1.5)),
              ),
            ),
            const SizedBox(height: 12),
            SkPillToggle<String>(
              expand: true,
              options: const [('all', 'All'), ('loans', 'With loans'), ('look', 'To check')],
              value: _filter,
              onChanged: (v) => setState(() => _filter = v),
            ),
            const SizedBox(height: 16),
            if (snap.hasError)
              SkNotice(text: friendlyError(snap.error!), color: Sk.stress, action: 'Try again', onAction: _reload)
            else if (snap.connectionState != ConnectionState.done)
              const SkLoading()
            else if (items.isEmpty)
              SkNotice(
                text: _q.text.trim().isNotEmpty || _filter != 'all' ? 'No farmers match.' : 'No farmers yet. Start a new application to register the first one.',
              ),
          ]);
          return ListView.builder(
            padding: const EdgeInsets.fromLTRB(Sk.gutter, 20, Sk.gutter, Sk.dockClearance),
            itemCount: 1 + (snap.connectionState == ConnectionState.done && !snap.hasError ? items.length : 0),
            itemBuilder: (context, i) {
              if (i == 0) return header;
              final f = items[i - 1];
              return Padding(
                padding: const EdgeInsets.only(bottom: Sk.gap),
                child: FarmerTile(farmer: f, onTap: () => widget.onOpen(FarmerScreen(id: '${f['id']}'))),
              );
            },
          );
        },
      ),
    );
  }
}

class FarmerScreen extends StatefulWidget {
  const FarmerScreen({super.key, required this.id});
  final String id;

  @override
  State<FarmerScreen> createState() => _FarmerScreenState();
}

class _FarmerScreenState extends State<FarmerScreen> {
  late Future<Json> _farmer = Api.getJson('/farmers/${widget.id}');

  Future<void> _reload() async {
    setState(() => _farmer = Api.getJson('/farmers/${widget.id}'));
    try {
      await _farmer;
    } catch (_) {
      // Shown on the page.
    }
  }

  Future<void> _open(Widget page) async {
    await openPage<void>(context, page);
    if (mounted) unawaited(_reload());
  }

  Future<String?> _ask({required String title, required String text, required int digits, bool secret = false}) {
    final c = TextEditingController();
    return showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(text, style: SkType.body(color: Sk.muted)),
          const SizedBox(height: 16),
          TextField(
            controller: c,
            autofocus: true,
            obscureText: secret,
            keyboardType: TextInputType.number,
            maxLength: digits,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            style: SkType.mono(22, color: Sk.navy),
            decoration: InputDecoration(counterText: '', hintText: '$digits digits', fillColor: Sk.paper),
            onSubmitted: (v) => Navigator.pop(ctx, v.trim()),
          ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, c.text.trim()), child: const Text('Save')),
        ],
      ),
    );
  }

  Future<void> _verifyBvn() async {
    final bvn = await _ask(title: 'Verify BVN', text: "Type the farmer's 11-digit Bank Verification Number.", digits: 11);
    if (bvn == null || bvn.isEmpty || !mounted) return;
    if (bvn.length != 11) {
      showMessage(context, 'A BVN has 11 digits.');
      return;
    }
    try {
      final r = await Api.post('/farmers/${widget.id}/verify-bvn', {'bvn': bvn});
      if (!mounted) return;
      showMessage(context, (r['message'] as String?) ?? (r['verified'] == true ? 'BVN verified.' : "The BVN didn't match this farmer."));
      unawaited(_reload());
    } catch (e) {
      if (mounted) showMessage(context, friendlyError(e));
    }
  }

  Future<void> _setPin() async {
    final pin = await _ask(
      title: 'USSD PIN',
      text: 'Hand the phone to the farmer to type a 4-digit PIN. It protects repayments made by USSD.',
      digits: 4,
      secret: true,
    );
    if (pin == null || pin.isEmpty || !mounted) return;
    if (pin.length != 4) {
      showMessage(context, 'The PIN has 4 digits.');
      return;
    }
    try {
      await Api.post('/farmers/${widget.id}/ussd-pin', {'pin': pin});
      if (mounted) showMessage(context, 'USSD PIN saved.');
      unawaited(_reload());
    } catch (e) {
      if (mounted) showMessage(context, friendlyError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    return SkPage(
      title: 'Farmer',
      onRefresh: _reload,
      trailing: PopupMenuButton<String>(
        tooltip: 'More',
        icon: const Icon(Icons.more_horiz_rounded, color: Sk.navy),
        onSelected: (v) => v == 'pin' ? _setPin() : _verifyBvn(),
        itemBuilder: (_) => const [
          PopupMenuItem(value: 'bvn', child: Text('Verify BVN')),
          PopupMenuItem(value: 'pin', child: Text('Set USSD PIN')),
        ],
      ),
      children: [
        SkFutureView<Json>(
          future: _farmer,
          onRetry: _reload,
          builder: (context, f) {
            final farms = ((f['farms'] as List?) ?? const []).cast<Json>();
            final loans = ((f['loans'] as List?) ?? const []).cast<Json>();
            final facts = [
              '${f['phone'] ?? ''}',
              if (f['age'] != null) '${f['age']} years',
              ?const {'female': 'Female', 'male': 'Male'}[f['gender']],
            ].where((s) => s.isNotEmpty).join(' · ');
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Padding(padding: const EdgeInsets.fromLTRB(4, 10, 4, 0), child: Text('${f['name'] ?? ''}', style: SkType.title(42))),
              const SizedBox(height: 8),
              Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Text(facts, style: SkType.body(color: Sk.muted))),
              const SizedBox(height: 14),
              Wrap(spacing: 8, runSpacing: 8, children: [
                SkStatusChip(f['bvnVerified'] == true ? 'VERIFIED' : 'PENDING', text: f['bvnVerified'] == true ? 'BVN ${f['bvnMasked'] ?? 'verified'}' : 'BVN not verified'),
                if (f['hub'] != null) SkStatusChip('INFO', text: '${f['hub']}'),
                if (f['trained'] == true) const SkStatusChip('HEALTHY', text: 'Trained'),
                if (asInt(f['priorOnTimeLoans']) > 0) SkStatusChip('REPAID', text: '${plural(asInt(f['priorOnTimeLoans']), 'loan')} repaid'),
                if (f['ussdPinSet'] == true) const SkStatusChip('HEALTHY', text: 'USSD PIN set'),
              ]),
              if (f['bvnVerified'] != true) ...[
                const SizedBox(height: 18),
                SkCard(
                  label: 'BVN',
                  meta: 'needed to borrow',
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const SkDotLabel('Check the BVN before the farmer applies for a loan.', color: Sk.watch),
                    const SizedBox(height: 14),
                    SkButton('Verify BVN', kind: SkButtonKind.quiet, onPressed: _verifyBvn),
                  ]),
                ),
              ],
              SkSectionLabel(farms.isEmpty ? 'No fields yet' : 'Fields'),
              for (final farm in farms) ...[
                _FarmCard(farm: farm, farmer: f, onOpen: _open),
                const SizedBox(height: Sk.gap),
              ],
              if (loans.isNotEmpty) const SkSectionLabel('Loans'),
              for (final l in loans) ...[
                SkCard(
                  highlight: l == loans.first,
                  label: '${l['seasonYear']} · ${l['cropLabel'] ?? ''}',
                  metaWidget: SkStatusChip(l['state'] as String?),
                  onTap: () => _open(LoanScreen(id: '${l['id']}')),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    SkDotLabel(
                      ((l['monitor'] as Json?)?['summary'] as String?) ?? 'Not checked from space yet.',
                      color: SkStatus.color(l['health'] as String?),
                    ),
                    const SizedBox(height: 10),
                    SkBigStat(value: naira(asNum(l['principal'])), size: 40, label: 'inputs approved'),
                  ]),
                ),
                const SizedBox(height: Sk.gap),
              ],
              const SizedBox(height: 18),
              SkButton('Map a field and apply', icon: Icons.add_location_alt_outlined, onPressed: () => _open(ApplyScreen(farmer: f))),
            ]);
          },
        ),
      ],
    );
  }
}

class _FarmCard extends StatelessWidget {
  const _FarmCard({required this.farm, required this.farmer, required this.onOpen});
  final Json farm;
  final Json farmer;
  final Future<void> Function(Widget page) onOpen;

  @override
  Widget build(BuildContext context) {
    final app = farm['application'] as Json?;
    return SkCard(
      label: '${farm['name'] ?? 'Field'}',
      meta: '${trimNum(asNum(farm['areaHa']) ?? 0, 2)} ha',
      onTap: () => onOpen(app != null ? ResultScreen(id: '${app['id']}') : AnalysisScreen(farm: farm, farmerName: '${farmer['name'] ?? ''}')),
      child: Row(children: [
        Expanded(
          child: SkDotLabel(
            [farm['cropLabel'], farm['place'] ?? farm['state']].whereType<String>().join(' · '),
            color: app == null ? Sk.noData : SkStatus.color(app['status'] as String?),
            maxLines: 1,
          ),
        ),
        const SizedBox(width: 8),
        if (app != null) SkStatusChip(app['status'] as String?) else const SkStatusChip(null, text: 'Not scored'),
        const SizedBox(width: 8),
        SkRoundButton(
          icon: Icons.where_to_vote_outlined,
          tooltip: 'Confirm on site',
          size: 40,
          onTap: () => onOpen(SiteVisitScreen(farm: farm, farmerName: '${farmer['name'] ?? ''}')),
        ),
      ]),
    );
  }
}
