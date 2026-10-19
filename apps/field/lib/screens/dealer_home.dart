// The agro-dealer's counter: scan first, then today's redemptions and payouts in oversized numerals.
import 'package:flutter/material.dart';

import '../api.dart';
import '../format.dart';
import '../session.dart';
import '../theme.dart';
import 'vouchers.dart';

class DealerHome extends StatefulWidget {
  const DealerHome({super.key, required this.me, required this.refresh, required this.onScan, required this.onHistory});
  final Me me;
  final int refresh;
  final VoidCallback onScan;
  final VoidCallback onHistory;

  @override
  State<DealerHome> createState() => _DealerHomeState();
}

class _DealerHomeState extends State<DealerHome> {
  late Future<List<Json>> _vouchers = Api.getList('/vouchers');
  bool _today = true;

  @override
  void didUpdateWidget(DealerHome old) {
    super.didUpdateWidget(old);
    if (old.refresh != widget.refresh) setState(() => _vouchers = Api.getList('/vouchers'));
  }

  Future<void> _reload() async {
    setState(() => _vouchers = Api.getList('/vouchers'));
    try {
      await Future.wait<Object?>([_vouchers, AppSession.instance.loadMe(quiet: true)]);
    } catch (_) {
      // Shown in the cards.
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = widget.me;
    final dealer = me.dealer ?? const <String, dynamic>{};
    final pending = asNum(dealer['payoutsPending']) ?? 0;
    return RefreshIndicator(
      onRefresh: _reload,
      color: Sk.navy,
      backgroundColor: Sk.paper,
      child: ListView(padding: const EdgeInsets.fromLTRB(Sk.gutter, 12, Sk.gutter, Sk.dockClearance), children: [
        Row(children: [
          const SkRoundButton(icon: Icons.storefront_outlined, active: true, onTap: null, tooltip: 'Your shop'),
          const Spacer(),
          SkPillToggle<bool>(options: const [(true, 'Today'), (false, 'All time')], value: _today, onChanged: (v) => setState(() => _today = v)),
        ]),
        const SizedBox(height: 22),
        SkHighlightCard(
          label: 'Scan a voucher',
          meta: 'camera',
          minHeight: 206,
          onTap: widget.onScan,
          child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Icon(Icons.qr_code_scanner_rounded, size: 64, color: Sk.lime),
                const SizedBox(height: 16),
                Text("Point the camera at the farmer's code, check the items, then hand them over.", style: SkType.small(color: Sk.paper.withValues(alpha: 0.8))),
              ]),
            ),
            const SizedBox(width: 12),
            SkRoundButton(icon: Icons.arrow_forward_rounded, color: Sk.lime, iconColor: Sk.navy, size: 52, onTap: widget.onScan, tooltip: 'Scan'),
          ]),
        ),
        const SizedBox(height: 28),
        FutureBuilder<List<Json>>(
          future: _vouchers,
          builder: (context, snap) {
            final all = snap.data ?? const <Json>[];
            final redeemed = all.where((v) => v['status'] == 'REDEEMED').toList()
              ..sort((a, b) => '${b['redeemedAt']}'.compareTo('${a['redeemedAt']}'));
            final today = redeemed.where((v) => localDay(v['redeemedAt'] as String?) == me.businessDate).toList();
            final valueToday = today.fold<num>(0, (a, v) => a + (asNum(v['amount']) ?? 0));
            final count = _today ? (snap.hasData ? today.length : null) : asInt(dealer['vouchersRedeemed']);
            final value = _today ? (snap.hasData ? valueToday : null) : asNum(dealer['valueRedeemed']);
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              SkBigLine(number: count == null ? '··' : '$count', aside: _today ? 'redeemed\ntoday' : 'redeemed\nso far', tabular: true),
              const SizedBox(height: 18),
              SkGridRow(children: [
                SkCard(
                  label: 'Value',
                  meta: _today ? 'today' : 'all time',
                  minHeight: 150,
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    SkDotLabel(_today ? 'Handed over' : 'Since you joined', maxLines: 1),
                    const SizedBox(height: 8),
                    SkBigStat(value: value == null ? '··' : nairaShort(value), size: 42),
                  ]),
                ),
                SkCard(
                  label: 'Payouts',
                  meta: 'pending',
                  minHeight: 150,
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    SkDotLabel(pending > 0 ? 'With the bank' : 'Nothing waiting', color: pending > 0 ? Sk.watch : Sk.lime, maxLines: 1),
                    const SizedBox(height: 8),
                    SkBigStat(value: nairaShort(pending), size: 42),
                  ]),
                ),
              ]),
              const SizedBox(height: 30),
              Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Text('${dealer['name'] ?? me.name}', style: SkType.title(36))),
              const SizedBox(height: 8),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Text(
                  [
                    [dealer['address'], dealer['state']].whereType<String>().where((s) => s.isNotEmpty).join(', '),
                    if (dealer['bankName'] != null) '${dealer['bankName']} ${dealer['accountNoMasked'] ?? ''}'.trim(),
                  ].where((s) => s.isNotEmpty).join('\n'),
                  style: SkType.small(color: Sk.muted),
                ),
              ),
              SkSectionLabel('Recent redemptions', trailing: redeemed.isEmpty ? null : TextButton(onPressed: widget.onHistory, child: const Text('See all'))),
              if (snap.hasError)
                SkNotice(text: friendlyError(snap.error!), color: Sk.stress, action: 'Try again', onAction: _reload)
              else if (!snap.hasData)
                const SkLoading()
              else if (redeemed.isEmpty)
                const SkNotice(text: 'Nothing redeemed yet. Vouchers you scan and hand over show up here.', color: Sk.lime)
              else
                for (final v in redeemed.take(4)) Padding(padding: const EdgeInsets.only(bottom: Sk.gap), child: RedemptionCard(voucher: v)),
            ]);
          },
        ),
      ]),
    );
  }
}
