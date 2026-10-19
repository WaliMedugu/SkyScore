// Staff sign-in with the email and password their administrator set up. There is no self sign-up.
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../session.dart';
import '../theme.dart';

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key, this.notice});

  /// Why the app signed the user out, if it did.
  final String? notice;

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    AppSession.lastEmail().then((e) {
      if (mounted && e != null && _email.text.isEmpty) _email.text = e;
    });
  }

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final email = _email.text.trim();
    if (!email.contains('@') || _password.text.isEmpty) {
      setState(() => _error = 'Enter your work email and password.');
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await AppSession.instance.signIn(email, _password.text);
    } on AuthException catch (e) {
      if (mounted) setState(() => _error = signInError(e));
    } catch (_) {
      if (mounted) setState(() => _error = "Can't reach the sign-in service. Check the connection and try again.");
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: AutofillGroup(
          child: ListView(padding: const EdgeInsets.fromLTRB(Sk.gutter, 20, Sk.gutter, 28), children: [
            Row(children: [
              Text('Ecobank agri-finance', style: SkType.meta(color: Sk.muted)),
              const Spacer(),
              const SkStatusChip('HEALTHY', text: 'Field app'),
            ]),
            const SizedBox(height: 48),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4),
              child: SkWordmark(
                size: 96,
                aside: Text('Credit\nread from\nspace', style: SkType.title(19, color: Sk.navy)),
              ),
            ),
            const SizedBox(height: 40),
            if (widget.notice != null) ...[
              SkNotice(text: widget.notice!, color: Sk.watch),
              const SizedBox(height: Sk.gap),
            ],
            SkCard(
              label: 'Sign in',
              meta: 'Staff only',
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                SkField(
                  label: 'Work email',
                  controller: _email,
                  onCard: true,
                  keyboardType: TextInputType.emailAddress,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.email, AutofillHints.username],
                  hint: 'name@ecobank.com',
                ),
                const SizedBox(height: 14),
                SkPasswordField(
                  label: 'Password',
                  controller: _password,
                  onCard: true,
                  textInputAction: TextInputAction.done,
                  autofillHints: const [AutofillHints.password],
                  onSubmitted: (_) => _submit(),
                ),
                if (_error != null) ...[
                  const SizedBox(height: 14),
                  SkDotLabel(_error!, color: Sk.stress, maxLines: 4),
                ],
                const SizedBox(height: 20),
                SkButton('Sign in', onPressed: _submit, busy: _busy),
              ]),
            ),
            const SizedBox(height: 18),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Text(
                'Accounts are created by your SkyScore administrator. Ask them if you need access or a password reset.',
                style: SkType.small(color: Sk.muted),
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

/// Plain words for Supabase Auth errors.
String signInError(AuthException e) {
  if (e is AuthRetryableFetchException) return "Can't reach the sign-in service. Check the connection and try again.";
  return switch (e.code) {
    'invalid_credentials' => "That email and password don't match. Check them and try again.",
    'email_not_confirmed' => "This account hasn't been activated yet. Ask your administrator.",
    'user_banned' => 'This account is suspended. Ask your administrator.',
    'over_request_rate_limit' || 'over_email_send_rate_limit' => 'Too many attempts. Wait a minute and try again.',
    'weak_password' => 'Choose a longer password with letters and numbers.',
    'same_password' => 'Choose a password different from the current one.',
    'reauthentication_needed' => 'Sign out and sign in again, then change your password.',
    _ => e.message,
  };
}
