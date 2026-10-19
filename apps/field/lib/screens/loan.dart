// A loan: what is owed, how the crop looks from space, and the input vouchers with their QR codes.
import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';

class LoanScreen extends StatefulWidget {
  const LoanScreen({super.key, required this.id, this.initial});
  final String id;
  final Json? initial;

  @override
  State<LoanScreen> createState() => _LoanScreenState();
}

class _LoanScreenState extends State<LoanScreen> {
  late Future<Json> _loan = widget.initial != null ? Future.value(widget.initial!) : _fetch();

  Future<Json> _fetch() => Api.getJson('/loans/${widget.id}');

  Future<void> _reload() async {
    setState(() => _loan = _fetch());
    try {
      await _loan;
    } catch (_) {
      // Shown on the page.
    }
  }

  @override
  Widget build(BuildContext context) => SkPage(
        title: 'Loan',
        onRefresh: _reload,
        children: [
          SkFutureView<Json>(
            future: _loan,
            onRetry: _reload,
            builder: (context, l) {
              final monitor = l['monitor'] as Json?;
              final vouchers = ((l['vouchers'] as List?) ?? const []).cast<Json>()
                ..sort((a, b) => asInt(a['tranche']).compareTo(asInt(b['tranche'])));
              final highlight = vouchers.indexWhere((v) => v['status'] == 'ISSUED');
              return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [
                  Expanded(child: Text('${l['cropLabel'] ?? ''} · ${l['seasonYear'] ?? ''} season', style: SkType.corner())),
                  SkStatusChip(l['state'] as String?),
                ]),
                const SizedBox(height: 10),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: Text('${(l['farmer'] as Json?)?['name'] ?? ''}', style: SkType.title(42)),
                ),
                const SizedBox(height: 12),
                SkDotLabel(
                  (monitor?['summary'] as String?) ?? 'Not checked from space yet.',
                  color: SkStatus.color(l['health'] as String?),
                  maxLines: 4,
                ),
                const SizedBox(height: 22),
                SkGridRow(children: [
                  SkCard(
                    label: 'Owed',
                    meta: 'due ${dayMonth(l['dueDate'] as String?)}',
                    minHeight: 132,
                    child: SkBigStat(value: nairaShort(asNum(l['outstanding'])), size: 40),
                  ),
                  SkCard(
                    label: 'Inputs',
                    meta: 'approved',
                    minHeight: 132,
                    child: SkBigStat(value: nairaShort(asNum(l['principal'])), size: 40),
                  ),
                ]),
                SkSectionLabel(vouchers.isEmpty ? 'No vouchers on this loan' : 'Vouchers'),
                for (var i = 0; i < vouchers.length; i++) ...[
                  VoucherCard(voucher: vouchers[i], highlight: i == highlight),
                  const SizedBox(height: Sk.gap),
                ],
              ]);
            },
          ),
        ],
      );
}

/// An input voucher: its QR code on a white panel, the value and the items it buys.
class VoucherCard extends StatelessWidget {
  const VoucherCard({super.key, required this.voucher, this.highlight = false});
  final Json voucher;
  final bool highlight;

  String _note(String? status) => switch (status) {
        'ISSUED' => 'Show this code at any SkyScore agro-dealer.',
        'HELD' => 'Released when the satellites see the crop come up.',
        'REDEEMED' => 'Handed over${voucher['dealerName'] != null ? ' at ${voucher['dealerName']}' : ''}.',
        'EXPIRED' => 'This voucher has expired.',
        _ => SkStatus.label(status),
      };

  void _enlarge(BuildContext context, String code) => showModalBottomSheet<void>(
        context: context,
        builder: (ctx) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 28),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              _QrPanel(code: code, size: 240),
              const SizedBox(height: 16),
              Text(code, style: SkType.mono(20, color: Sk.navy)),
            ]),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final status = voucher['status'] as String?;
    final code = '${voucher['code'] ?? ''}';
    final usable = status == 'ISSUED';
    final items = ((voucher['items'] as List?) ?? const []).cast<Json>();
    return SkCard(
      highlight: highlight,
      label: 'Tranche ${voucher['tranche'] ?? ''}',
      metaWidget: SkStatusChip(status),
      onTap: usable ? () => _enlarge(context, code) : null,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Opacity(opacity: usable ? 1 : 0.3, child: _QrPanel(code: code, size: 116)),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SkBigStat(value: naira(asNum(voucher['amount'])), size: 30),
              const SizedBox(height: 10),
              for (final i in items)
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Text('${i['qty']} × ${i['name']}', style: SkType.small()),
                ),
            ]),
          ),
        ]),
        const SizedBox(height: 14),
        Text(code, style: SkType.mono(15)),
        const SizedBox(height: 8),
        SkDotLabel(_note(status), color: SkStatus.color(status), maxLines: 3),
      ]),
    );
  }
}

/// Dark modules on white, whatever card it sits on, so phone cameras can read it.
class _QrPanel extends StatelessWidget {
  const _QrPanel({required this.code, required this.size});
  final String code;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: Sk.paper, borderRadius: BorderRadius.circular(16)),
        child: QrImageView(
          data: code,
          size: size,
          padding: EdgeInsets.zero,
          backgroundColor: Sk.paper,
          eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: Sk.navy),
          dataModuleStyle: const QrDataModuleStyle(dataModuleShape: QrDataModuleShape.square, color: Sk.navy),
          semanticsLabel: 'Voucher code $code',
        ),
      );
}
