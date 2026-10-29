// Staff sign-in with the email and password their administrator set up. There is no self sign-up.
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../config.dart';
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
  final _email = TextEditingController(text: agentEmail);
  final _password = TextEditingController(text: agentPassword);
  bool _busy = false;
  String? _error;
  bool _form = true;
  String? _opening;

  /// Signs in with one of the accounts compiled into the build.
  Future<void> _open(String role, String email, String password) async {
    setState(() {
      _opening = role;
      _error = null;
    });
    try {
      await AppSession.instance.signIn(email, password);
    } on AuthException catch (e) {
      if (mounted) setState(() => _error = signInError(e));
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = "Can't reach the sign-in service. Check the connection and try again.",
        );
      }
    } finally {
      if (mounted) setState(() => _opening = null);
    }
  }

  Widget _roles() => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (hasAgentAccount)
        SkHighlightCard(
          label: 'Field agent',
          meta: 'register, map, score',
          minHeight: 150,
          onTap: _opening == null
              ? () => _open('agent', agentEmail, agentPassword)
              : null,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              const Expanded(
                child: SkDotLabel('Farmers, fields, applications and loans'),
              ),
              _opening == 'agent'
                  ? const SizedBox.square(
                      dimension: 24,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Sk.lime,
                      ),
                    )
                  : const Icon(Icons.arrow_forward_rounded, color: Sk.lime),
            ],
          ),
        ),
      if (hasAgentAccount && hasDealerAccount) const SizedBox(height: Sk.gap),
      if (hasDealerAccount)
        SkCard(
          label: 'Agro-dealer',
          meta: 'scan and redeem',
          minHeight: 150,
          onTap: _opening == null
              ? () => _open('dealer', dealerEmail, dealerPassword)
              : null,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              const Expanded(
                child: SkDotLabel(
                  'Input vouchers and bank payouts',
                  color: Sk.sky,
                ),
              ),
              _opening == 'dealer'
                  ? const SizedBox.square(
                      dimension: 24,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.arrow_forward_rounded),
            ],
          ),
        ),
      if (_error != null) ...[
        const SizedBox(height: 14),
        SkDotLabel(_error!, color: Sk.stress, maxLines: 4),
      ],
      const SizedBox(height: 8),
      Align(
        alignment: Alignment.centerLeft,
        child: TextButton(
          onPressed: () => setState(() => _form = true),
          child: const Text('Use another account'),
        ),
      ),
    ],
  );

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
      if (mounted) {
        setState(
          () => _error = "Can't reach the sign-in service. Check the connection and try again.",
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: AutofillGroup(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(Sk.gutter, 20, Sk.gutter, 28),
            children: [
              Row(
                children: [
                  Text(
                    'Ecobank agri-finance',
                    style: SkType.meta(color: Sk.muted),
                  ),
                  const Spacer(),
                  const SkStatusChip('HEALTHY', text: 'Field app'),
                ],
              ),
              const SizedBox(height: 48),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: SkWordmark(
                  size: 96,
                  aside: Text(
                    'Credit\nread from\nspace',
                    style: SkType.title(19, color: Sk.navy),
                  ),
                ),
              ),
              const SizedBox(height: 40),
              if (widget.notice != null) ...[
                SkNotice(text: widget.notice!, color: Sk.watch),
                const SizedBox(height: Sk.gap),
              ],
              if (!_form)
                _roles()
              else
                SkCard(
                  label: 'Sign in',
                  meta: 'Staff only',
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SkField(
                        label: 'Work email',
                        controller: _email,
                        onCard: true,
                        keyboardType: TextInputType.emailAddress,
                        textInputAction: TextInputAction.next,
                        autofillHints: const [
                          AutofillHints.email,
                          AutofillHints.username,
                        ],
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
                    ],
                  ),
                ),
              const SizedBox(height: 18),
              if (_form)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  child: Text(
                    'Accounts are created by your SkyScore administrator. Ask them if you need access or a password reset.',
                    style: SkType.small(color: Sk.muted),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Plain words for Supabase Auth errors.
String signInError(AuthException e) {
  if (e is AuthRetryableFetchException) {
    return "Can't reach the sign-in service. Check the connection and try again.";
  }
  return switch (e.code) {
    'invalid_credentials' =>
      "That email and password don't match. Check them and try again.",
    'email_not_confirmed' =>
      "This account hasn't been activated yet. Ask your administrator.",
    'user_banned' => 'This account is suspended. Ask your administrator.',
    'over_request_rate_limit' || 'over_email_send_rate_limit' =>
      'Too many attempts. Wait a minute and try again.',
    'weak_password' => 'Choose a longer password with letters and numbers.',
    'same_password' => 'Choose a password different from the current one.',
    'reauthentication_needed' =>
      'Sign out and sign in again, then change your password.',
    _ => e.message,
  };
}
