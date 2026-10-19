// The agro-dealer's redeemed vouchers and their bank payouts.
import 'package:flutter/material.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';

/// One redeemed voucher: code, farmer, value and where its payout stands.
class RedemptionCard extends StatelessWidget {
  const RedemptionCard({super.key, required this.voucher});
  final Json voucher;

  @override
  Widget build(BuildContext context) {
    final v = voucher;
    final paid = v['settledAt'] != null;
    final when = v['redeemedAt'] as String?;
    return SkCard(
      label: '${v['farmerName'] ?? 'Farmer'}',
      meta: when == null ? null : dayMonth(localDay(when)),
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 18),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(child: SkBigStat(value: naira(asNum(v['amount'])), size: 34)),
          SkStatusChip(paid ? 'SETTLED' : 'PENDING', text: paid ? 'Paid' : 'Sent to bank'),
        ]),
        const SizedBox(height: 10),
        Text('${v['code']} · ${v['crop'] ?? ''} · tranche ${v['tranche']}', style: SkType.mono(12, color: Sk.muted)),
      ]),
    );
  }
}

class VouchersTab extends StatefulWidget {
  const VouchersTab({super.key, required this.refresh});
  final int refresh;

  @override
  State<VouchersTab> createState() => _VouchersTabState();
}

class _VouchersTabState extends State<VouchersTab> {
  late Future<List<Json>> _vouchers = Api.getList('/vouchers');

  @override
  void didUpdateWidget(VouchersTab old) {
    super.didUpdateWidget(old);
    if (old.refresh != widget.refresh) setState(() => _vouchers = Api.getList('/vouchers'));
  }

  Future<void> _reload() async {
    setState(() => _vouchers = Api.getList('/vouchers'));
    try {
      await _vouchers;
    } catch (_) {
      // Shown in the list.
    }
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
        onRefresh: _reload,
        color: Sk.navy,
        backgroundColor: Sk.paper,
        child: ListView(padding: const EdgeInsets.fromLTRB(Sk.gutter, 20, Sk.gutter, Sk.dockClearance), children: [
          Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Text('Redeemed', style: SkType.title(44))),
          const SizedBox(height: 6),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text('Vouchers handed over at your shop, newest first.', style: SkType.small(color: Sk.muted)),
          ),
          const SizedBox(height: 22),
          SkFutureView<List<Json>>(
            future: _vouchers,
            onRetry: _reload,
            builder: (context, all) {
              final redeemed = all.where((v) => v['status'] == 'REDEEMED').toList()
                ..sort((a, b) => '${b['redeemedAt']}'.compareTo('${a['redeemedAt']}'));
              if (redeemed.isEmpty) {
                return const SkNotice(text: 'No vouchers redeemed yet. Scan a farmer\'s voucher to start.', color: Sk.lime);
              }
              return Column(children: [
                for (final v in redeemed) Padding(padding: const EdgeInsets.only(bottom: Sk.gap), child: RedemptionCard(voucher: v)),
              ]);
            },
          ),
        ]),
      );
}
