// A new password: required after an administrator sets a temporary one, or chosen from Profile.
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../api.dart';
import '../session.dart';
import '../theme.dart';
import 'sign_in.dart';

class ChangePasswordScreen extends StatefulWidget {
  const ChangePasswordScreen({super.key, this.forced = false});

  /// True when /me says the password must change before anything else.
  final bool forced;

  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  bool _authUpdated = false;
  String? _error;

  bool get _longEnough => _password.text.length >= 8;
  bool get _mixed => RegExp(r'[A-Za-z]').hasMatch(_password.text) && RegExp(r'\d').hasMatch(_password.text);
  bool get _matches => _password.text.isNotEmpty && _password.text == _confirm.text;

  @override
  void dispose() {
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_longEnough || !_mixed || !_matches) {
      setState(() => _error = 'The password needs 8 or more characters, letters and numbers, typed the same twice.');
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      // Supabase holds the password; the API only clears the "must change" flag. A retry after the
      // first step succeeded skips straight to the second.
      if (!_authUpdated) {
        await Supabase.instance.client.auth.updateUser(UserAttributes(password: _password.text));
        _authUpdated = true;
      }
      await Api.post('/me/password-changed');
      await AppSession.instance.loadMe(quiet: true);
      if (!mounted) return;
      if (!widget.forced) {
        Navigator.pop(context);
        showMessage(context, 'Password changed.');
      }
    } on AuthException catch (e) {
      if (mounted) setState(() => _error = signInError(e));
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _form() => SkCard(
        label: 'New password',
        meta: widget.forced ? 'Required' : null,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SkPasswordField(
            label: 'Password',
            controller: _password,
            onCard: true,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.newPassword],
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 14),
          SkPasswordField(
            label: 'Type it again',
            controller: _confirm,
            onCard: true,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.newPassword],
            onChanged: (_) => setState(() {}),
            onSubmitted: (_) => _save(),
          ),
          const SizedBox(height: 16),
          SkDotLabel('8 or more characters', color: _longEnough ? Sk.lime : Sk.noData),
          const SizedBox(height: 6),
          SkDotLabel('Letters and numbers', color: _mixed ? Sk.lime : Sk.noData),
          const SizedBox(height: 6),
          SkDotLabel('Both entries match', color: _matches ? Sk.lime : Sk.noData),
          if (_error != null) ...[
            const SizedBox(height: 14),
            SkDotLabel(_error!, color: Sk.stress, maxLines: 5),
          ],
          const SizedBox(height: 20),
          SkButton('Save password', onPressed: _save, busy: _busy),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    if (!widget.forced) {
      return SkPage(title: 'Change password', children: [_form()]);
    }
    final me = AppSession.instance.me;
    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(Sk.gutter, 14, Sk.gutter, 28), children: [
          Row(children: [
            Expanded(child: Text(me?.email ?? '', style: SkType.meta(color: Sk.muted), overflow: TextOverflow.ellipsis)),
            TextButton(onPressed: () => AppSession.instance.signOut(), child: const Text('Sign out')),
          ]),
          const SizedBox(height: 28),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text('Choose a\nnew password', style: SkType.title(40)),
          ),
          const SizedBox(height: 14),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text(
              'Your administrator gave you a temporary password. Pick one only you know before you continue.',
              style: SkType.body(color: Sk.muted),
            ),
          ),
          const SizedBox(height: 26),
          _form(),
        ]),
      ),
    );
  }
}
