// Voucher counter: scan the farmer's code or type it, check the items, then hand them over.
// Agro-dealers redeem; field agents can only look a voucher up.
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../api.dart';
import '../format.dart';
import '../session.dart';
import '../theme.dart';

/// Phones and browsers have a camera scanner; desktop builds use typed codes.
bool get canScan => kIsWeb || defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS;

final _codeRe = RegExp(r'SKY-?([A-Z0-9]{4})-?([A-Z0-9]{4})', caseSensitive: false);

class ScanScreen extends StatefulWidget {
  const ScanScreen({super.key});

  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  final _code = TextEditingController();
  Json? _voucher;
  Json? _redeemed;
  bool _busy = false;
  bool _scanning = canScan;
  String? _error;

  bool get _dealer => AppSession.instance.me?.isDealer ?? false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _lookup(String raw) async {
    final m = _codeRe.firstMatch(raw.toUpperCase());
    if (m == null) {
      setState(() => _error = "That isn't a SkyScore voucher code. Codes look like SKY-XXXX-XXXX.");
      return;
    }
    final code = 'SKY-${m.group(1)}-${m.group(2)}';
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
      _redeemed = null;
      _scanning = false;
      _code.text = code;
    });
    try {
      final v = await Api.getJson('/vouchers/$code');
      if (mounted) setState(() => _voucher = v);
    } catch (e) {
      if (mounted) {
        setState(() {
          _voucher = null;
          _error = friendlyError(e);
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _redeem() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await Api.post('/vouchers/${_voucher!['code']}/redeem');
      if (!mounted) return;
      setState(() {
        _redeemed = r;
        _voucher = (r['voucher'] as Json?) ?? _voucher;
      });
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _again() => setState(() {
        _voucher = null;
        _redeemed = null;
        _error = null;
        _code.clear();
        _scanning = canScan;
      });

  @override
  Widget build(BuildContext context) {
    final v = _voucher;
    final status = v?['status'] as String?;
    final Widget? action = _redeemed != null
        ? SkButton('Scan the next voucher', icon: Icons.qr_code_scanner_rounded, onPressed: _again)
        : v != null && status == 'ISSUED' && _dealer
            ? SkButton('Inputs handed over · ${naira(asNum(v['amount']))}', kind: SkButtonKind.accent, busy: _busy, onPressed: _redeem)
            : !_scanning && canScan
                ? SkButton('Scan another', kind: SkButtonKind.quiet, icon: Icons.qr_code_scanner_rounded, onPressed: _again)
                : null;
    return SkPage(
      title: _dealer ? 'Redeem a voucher' : 'Check a voucher',
      bottom: action,
      children: [
        if (_scanning) ...[
          _scanner(),
          const SizedBox(height: 14),
        ],
        if (_redeemed == null) ...[
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: SkField(
                label: _scanning ? 'Or type the code' : 'Voucher code',
                controller: _code,
                textCapitalization: TextCapitalization.characters,
                textInputAction: TextInputAction.search,
                hint: 'SKY-XXXX-XXXX',
                style: SkType.mono(18, color: Sk.navy),
                onSubmitted: _lookup,
              ),
            ),
            const SizedBox(width: 10),
            SkRoundButton(icon: Icons.arrow_forward_rounded, active: true, size: 54, tooltip: 'Look up', onTap: _busy ? null : () => _lookup(_code.text)),
          ]),
          const SizedBox(height: 12),
        ],
        if (_error != null) ...[
          SkNotice(text: _error!, color: Sk.stress),
          const SizedBox(height: Sk.gap),
        ],
        if (_busy && v == null) const SkLoading(text: 'Looking up the voucher…'),
        if (_redeemed != null) ...[
          _paid(_redeemed!),
          const SizedBox(height: Sk.gap),
        ],
        if (v != null) _details(v, status),
      ],
    );
  }

  Widget _scanner() => ClipRRect(
        borderRadius: BorderRadius.circular(Sk.radius),
        child: SizedBox(
          height: 300,
          child: Stack(fit: StackFit.expand, children: [
            MobileScanner(
              onDetect: (capture) {
                final raw = capture.barcodes.map((b) => b.rawValue ?? '').firstWhere((s) => _codeRe.hasMatch(s.toUpperCase()), orElse: () => '');
                if (raw.isNotEmpty && !_busy) _lookup(raw);
              },
              placeholderBuilder: (context) => const ColoredBox(color: Sk.navy),
              // Drawn only while the camera is running.
              overlayBuilder: (context, constraints) => const IgnorePointer(child: _Aim()),
              errorBuilder: (context, error) => ColoredBox(
                color: Sk.navy,
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(32, 48, 32, 24),
                    child: Text(
                      'The camera is not available here. Type the code below.',
                      textAlign: TextAlign.center,
                      style: SkType.body(color: Sk.paper.withValues(alpha: 0.85)),
                    ),
                  ),
                ),
              ),
            ),
            Align(
              alignment: Alignment.topCenter,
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
                    padding: const EdgeInsets.fromLTRB(20, 16, 20, 26),
                    child: Row(children: [
                      Expanded(child: Text('Scan the code', style: SkType.corner(color: Sk.paper))),
                      Text('SKY-XXXX-XXXX', style: SkType.meta(color: Sk.paper.withValues(alpha: 0.8))),
                    ]),
                  ),
                ),
              ),
            ),
          ]),
        ),
      );

  Widget _details(Json v, String? status) {
    final items = ((v['items'] as List?) ?? const []).cast<Json>();
    final note = _redeemed != null ? 'Handed over just now.' : switch (status) {
      'ISSUED' => _dealer ? 'Valid. Hand over exactly these items, then confirm below.' : 'Valid at any SkyScore agro-dealer.',
      'REDEEMED' => 'Already redeemed${v['dealerName'] != null ? ' at ${v['dealerName']}' : ''}${v['redeemedAt'] != null ? ' on ${shortDate(localDay(v['redeemedAt'] as String?))}' : ''}.',
      'HELD' => 'On hold until the satellites confirm the crop has come up.',
      'EXPIRED' => 'This voucher has expired.',
      _ => 'This voucher is ${SkStatus.label(status).toLowerCase()}.',
    };
    return SkCard(
      label: '${v['code'] ?? ''}',
      metaWidget: SkStatusChip(status),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('${v['farmerName'] ?? 'Farmer'}', style: SkType.title(28)),
        const SizedBox(height: 6),
        SkDotLabel(
          [v['farmerPhoneMasked'], v['crop'], 'tranche ${v['tranche']}'].whereType<String>().join(' · '),
          color: Sk.sky,
        ),
        const SizedBox(height: 16),
        for (final i in items)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
              SizedBox(width: 54, child: Text('${i['qty']}×', style: SkType.display(26))),
              Expanded(
                child: Text.rich(TextSpan(children: [
                  TextSpan(text: '${i['name']}', style: SkType.body()),
                  if (i['unit'] != null) TextSpan(text: '\n${i['unit']}', style: SkType.small(color: Sk.muted)),
                ])),
              ),
              Text(naira(asNum(i['amount'])), style: SkType.body()),
            ]),
          ),
        const Divider(),
        const SizedBox(height: 12),
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(child: Text('Voucher value', style: SkType.corner())),
          SkBigStat(value: naira(asNum(v['amount'])), size: 30),
        ]),
        const SizedBox(height: 14),
        SkDotLabel(note, color: SkStatus.color(status), maxLines: 4),
      ]),
    );
  }

  Widget _paid(Json r) {
    final payout = r['payout'] as Json?;
    return SkHighlightCard(
      label: 'Payment instruction sent to the bank',
      metaWidget: SkStatusChip(payout?['status'] as String? ?? 'PENDING', text: 'Pending'),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SkBigStat(value: naira(asNum(r['amount'])), size: 56, label: 'to ${r['dealer'] ?? 'your shop'}'),
        const SizedBox(height: 14),
        const SkDotLabel('The bank pays your account when it processes the instruction. The farmer gets an SMS receipt.', maxLines: 4),
        if (payout?['id'] != null) ...[
          const SizedBox(height: 10),
          Text('Payout ${payout!['id']}', style: SkType.mono(12, color: Sk.paper.withValues(alpha: 0.6))),
        ],
      ]),
    );
  }
}

/// Aim box with a thin lime guide line across the camera view.
class _Aim extends StatelessWidget {
  const _Aim();

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.only(top: 24),
          child: Stack(alignment: Alignment.center, children: [
            Container(
              width: 180,
              height: 180,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(Sk.radiusSmall),
                border: Border.all(color: Sk.paper.withValues(alpha: 0.7), width: 1.5),
              ),
            ),
            Container(width: 220, height: 1.2, color: Sk.lime),
          ]),
        ),
      );
}
