// The farmer's consent, one of two ways: a one-time code sent by SMS and read back to the agent, or the
// signed paper consent form, whose reference the agent captures for a loan officer to confirm.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';
import 'loan.dart';

enum _Way { sms, paper }

class ConsentScreen extends StatefulWidget {
  const ConsentScreen({super.key, required this.application});
  final Json application;

  @override
  State<ConsentScreen> createState() => _ConsentScreenState();
}

class _ConsentScreenState extends State<ConsentScreen> {
  final _code = TextEditingController();
  final _focus = FocusNode();
  final _formRef = TextEditingController();
  _Way _way = _Way.sms;
  bool _sending = false;
  bool _accepting = false;
  bool _checking = false;
  String? _to;
  String? _sendError;
  String? _error;
  int _wait = 0;
  Timer? _timer;

  /// The paper form waiting for an officer, once captured.
  String? _waitingRef;

  String get _id => '${widget.application['id']}';

  @override
  void initState() {
    super.initState();
    final form = widget.application['consentForm'] as Json?;
    if (form != null) {
      _way = _Way.paper;
      _waitingRef = '${form['ref']}';
    } else {
      _send();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _code.dispose();
    _focus.dispose();
    _formRef.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() {
      _sending = true;
      _sendError = null;
      _error = null;
    });
    try {
      final r = await Api.post('/applications/$_id/otp');
      if (!mounted) return;
      setState(() {
        _to = r['to'] as String?;
        _wait = 30;
      });
      _timer?.cancel();
      _timer = Timer.periodic(const Duration(seconds: 1), (t) {
        if (!mounted || _wait <= 1) t.cancel();
        if (mounted) setState(() => _wait = _wait > 0 ? _wait - 1 : 0);
      });
      _focus.requestFocus();
    } catch (e) {
      if (mounted) setState(() => _sendError = friendlyError(e));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _accept() async {
    if (_code.text.length != 6 || _accepting) return;
    setState(() {
      _accepting = true;
      _error = null;
    });
    try {
      final loan = await Api.post('/applications/$_id/accept', {'otp': _code.text});
      if (!mounted) return;
      await Navigator.pushReplacement(context, MaterialPageRoute<void>(builder: (_) => LoanScreen(id: '${loan['id']}', initial: loan)));
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = friendlyError(e);
          _code.clear();
        });
        _focus.requestFocus();
      }
    } finally {
      if (mounted) setState(() => _accepting = false);
    }
  }

  /// Hands the paper form's reference to a loan officer, who checks the form and opens the loan.
  Future<void> _submitForm() async {
    final ref = _formRef.text.trim();
    if (ref.length < 3 || _accepting) return;
    setState(() {
      _accepting = true;
      _error = null;
    });
    try {
      final r = await Api.post('/applications/$_id/consent-form', {'formRef': ref});
      if (!mounted) return;
      final loan = r['loan'] as Json?;
      if (loan != null) {
        await Navigator.pushReplacement(context, MaterialPageRoute<void>(builder: (_) => LoanScreen(id: '${loan['id']}', initial: loan)));
        return;
      }
      setState(() => _waitingRef = ref);
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _accepting = false);
    }
  }

  /// Has an officer confirmed the form? Opens the loan when they have.
  Future<void> _check() async {
    setState(() {
      _checking = true;
      _error = null;
    });
    try {
      final a = await Api.getJson('/applications/$_id');
      if (!mounted) return;
      final loanId = a['loanId'] as String?;
      if (loanId != null) {
        await Navigator.pushReplacement(context, MaterialPageRoute<void>(builder: (_) => LoanScreen(id: loanId)));
        return;
      }
      final form = a['consentForm'] as Json?;
      setState(() {
        _waitingRef = form == null ? null : '${form['ref']}';
        _error = form == null ? 'The officer sent the form back. Check it with the farmer and capture it again.' : 'Not confirmed yet. The loan opens as soon as an officer confirms the form.';
      });
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final offer = widget.application['offer'] as Json?;
    final farmer = widget.application['farmer'] as Json?;
    final name = farmer?['firstName'] ?? 'the farmer';
    final Widget? bottom = switch (_way) {
      _Way.sms => _sendError != null ? null : SkButton('Accept the offer', busy: _accepting, onPressed: _code.text.length == 6 ? _accept : null),
      _Way.paper => _waitingRef != null
          ? SkButton('Check again', kind: SkButtonKind.quiet, icon: Icons.refresh_rounded, busy: _checking, onPressed: _check)
          : SkButton('Send to a loan officer', busy: _accepting, onPressed: _formRef.text.trim().length >= 3 ? _submitForm : null),
    };
    return SkPage(
      title: 'Farmer consent',
      bottom: bottom,
      children: [
        if (_waitingRef == null) ...[
          SkPillToggle<_Way>(
            expand: true,
            options: const [(_Way.sms, 'SMS code'), (_Way.paper, 'Signed paper form')],
            value: _way,
            onChanged: (w) => setState(() {
              _way = w;
              _error = null;
              if (w == _Way.sms && _to == null && !_sending) _send();
            }),
          ),
          const SizedBox(height: 18),
        ],
        if (_way == _Way.sms) ..._smsWay(name) else ..._paperWay(name),
        if (offer != null) ...[
          const SizedBox(height: 14),
          SkCard(
            label: 'The farmer is accepting',
            meta: 'repay by ${shortDate(offer['dueDate'] as String?)}',
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SkBigStat(value: naira(asNum(offer['principal'])), size: 44, label: 'in farm inputs'),
              const SizedBox(height: 12),
              SkDotLabel('${naira(asNum(offer['totalRepayable']))} to repay after harvest'),
            ]),
          ),
        ],
      ],
    );
  }

  List<Widget> _smsWay(Object name) => [
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 6, 4, 0),
          child: Text(
            _sendError != null
                ? "The code couldn't be sent"
                : _to == null
                    ? 'Sending a code to the farmer…'
                    : 'Enter the code sent to $_to',
            style: SkType.title(34),
          ),
        ),
        const SizedBox(height: 12),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Text('Ask $name to read the 6-digit code from their SMS. Typing it here records their consent to this offer.', style: SkType.body(color: Sk.muted)),
        ),
        const SizedBox(height: 24),
        if (_sendError != null) ...[
          SkNotice(text: _sendError!, color: Sk.stress, action: _sending ? null : 'Try again', onAction: _send),
          const SizedBox(height: 12),
          SkNotice(
            text: 'If $name has signed the paper consent form, capture its reference instead. A loan officer confirms it and opens the loan.',
            color: Sk.sky,
            action: 'Use the paper form',
            onAction: () => setState(() {
              _way = _Way.paper;
              _error = null;
            }),
          ),
        ] else ...[
          _OtpBoxes(controller: _code, focus: _focus, onChanged: (_) => setState(() => _error = null), onComplete: _accept),
          if (_error != null) ...[
            const SizedBox(height: 14),
            SkDotLabel(_error!, color: Sk.stress, maxLines: 4),
          ],
          const SizedBox(height: 10),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: _wait > 0 || _sending ? null : _send,
              child: Text(_wait > 0 ? 'Send a new code in ${_wait}s' : 'Send a new code'),
            ),
          ),
        ],
      ];

  List<Widget> _paperWay(Object name) {
    final waiting = _waitingRef;
    if (waiting != null) {
      return [
        SkHighlightCard(
          label: 'Consent form',
          meta: 'with a loan officer',
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(waiting, style: SkType.title(34)),
            const SizedBox(height: 12),
            const SkDotLabel('An officer checks the signed form, then opens the loan. The vouchers appear here and are sent to the farmer.', maxLines: 4),
          ]),
        ),
        if (_error != null) ...[
          const SizedBox(height: 14),
          SkDotLabel(_error!, color: Sk.watch, maxLines: 4),
        ],
      ];
    }
    return [
      Padding(padding: const EdgeInsets.fromLTRB(4, 6, 4, 0), child: Text('The signed consent form', style: SkType.title(34))),
      const SizedBox(height: 12),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Text(
          'Check that $name has signed the loan consent form and that the name matches, then enter the reference printed on it. '
          'A loan officer confirms the form before the loan opens: whoever collects consent never opens the loan alone.',
          style: SkType.body(color: Sk.muted),
        ),
      ),
      const SizedBox(height: 20),
      SkField(
        label: 'Form reference',
        controller: _formRef,
        hint: 'e.g. CF-2026-0042',
        textCapitalization: TextCapitalization.characters,
        maxLength: 60,
        onChanged: (_) => setState(() => _error = null),
        onSubmitted: (_) => _submitForm(),
      ),
      if (_error != null) ...[
        const SizedBox(height: 14),
        SkDotLabel(_error!, color: Sk.stress, maxLines: 4),
      ],
    ];
  }
}

/// Six rounded boxes over one hidden field, so typing, pasting and SMS autofill all work.
class _OtpBoxes extends StatelessWidget {
  const _OtpBoxes({required this.controller, required this.focus, required this.onChanged, required this.onComplete});
  final TextEditingController controller;
  final FocusNode focus;
  final ValueChanged<String> onChanged;
  final VoidCallback onComplete;

  @override
  Widget build(BuildContext context) => GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: focus.requestFocus,
        child: Stack(children: [
          Opacity(
            opacity: 0,
            child: SizedBox(
              height: 76,
              child: TextField(
                controller: controller,
                focusNode: focus,
                keyboardType: TextInputType.number,
                maxLength: 6,
                showCursor: false,
                enableInteractiveSelection: false,
                autofillHints: const [AutofillHints.oneTimeCode],
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: const InputDecoration(counterText: '', filled: false, border: InputBorder.none),
                onChanged: (v) {
                  onChanged(v);
                  if (v.length == 6) onComplete();
                },
              ),
            ),
          ),
          ListenableBuilder(
            listenable: Listenable.merge([controller, focus]),
            builder: (context, _) {
              final text = controller.text;
              return Row(children: [
                for (var i = 0; i < 6; i++) ...[
                  if (i > 0) const SizedBox(width: 6),
                  Expanded(
                    child: Container(
                      height: 76,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: i < text.length ? Sk.paper : Sk.card,
                        borderRadius: BorderRadius.circular(Sk.radiusSmall),
                        border: focus.hasFocus && i == text.length.clamp(0, 5) ? Border.all(color: Sk.navy, width: 1.5) : null,
                      ),
                      child: Text(i < text.length ? text[i] : '', style: SkType.display(38, tabular: true)),
                    ),
                  ),
                ],
              ]);
            },
          ),
        ]),
      );
}
