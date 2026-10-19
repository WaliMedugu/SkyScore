// Who is signed in, their shop if they are an agro-dealer, the password and sign-out.
import 'package:flutter/material.dart';

import '../format.dart';
import '../session.dart';
import '../theme.dart';
import 'change_password.dart';

class ProfileTab extends StatelessWidget {
  const ProfileTab({super.key, required this.me});
  final Me me;

  Future<void> _signOut(BuildContext context) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Sign out?'),
        content: const Text('You will need your email and password to sign in again.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Stay')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Sign out')),
        ],
      ),
    );
    if (ok == true) await AppSession.instance.signOut();
  }

  @override
  Widget build(BuildContext context) {
    final dealer = me.dealer;
    final (_, area) = splitTitle(me.title);
    return ListView(padding: const EdgeInsets.fromLTRB(Sk.gutter, 20, Sk.gutter, Sk.dockClearance), children: [
      Row(children: [
        SkAvatar(me.name, size: 64),
        const Spacer(),
        SkStatusChip('HEALTHY', text: roleName(me.role)),
      ]),
      const SizedBox(height: 26),
      Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Text(me.name, style: SkType.title(44))),
      if (area.isNotEmpty || (me.title ?? '').isNotEmpty) ...[
        const SizedBox(height: 8),
        Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Text(me.title ?? '', style: SkType.body(color: Sk.muted))),
      ],
      const SizedBox(height: 26),
      SkCard(
        label: 'Account',
        meta: roleName(me.role).toLowerCase(),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _Line('Email', me.email),
          if (dealer != null) _Line('Shop', '${dealer['name'] ?? ''}'),
        ]),
      ),
      if (dealer != null) ...[
        const SizedBox(height: Sk.gap),
        SkCard(
          label: 'Payouts go to',
          meta: '${dealer['state'] ?? ''}',
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            _Line('Bank', '${dealer['bankName'] ?? '—'}'),
            _Line('Account', '${dealer['accountNoMasked'] ?? '—'}'),
            if (dealer['address'] != null) _Line('Address', '${dealer['address']}'),
            if (dealer['phone'] != null) _Line('Phone', '${dealer['phone']}'),
          ]),
        ),
      ],
      const SizedBox(height: Sk.gap),
      SkCard(
        label: 'Password',
        meta: 'change',
        onTap: () => openPage<void>(context, const ChangePasswordScreen()),
        child: const Row(children: [
          Expanded(child: SkDotLabel('Change the password you sign in with', color: Sk.sky)),
          Icon(Icons.arrow_forward_rounded, size: 20),
        ]),
      ),
      const SizedBox(height: 26),
      SkButton('Sign out', icon: Icons.logout_rounded, onPressed: () => _signOut(context)),
      const SizedBox(height: 18),
      Center(child: Text('SkyScore Field · Ecobank agri-finance', style: SkType.meta(color: Sk.muted))),
    ]);
  }
}

class _Line extends StatelessWidget {
  const _Line(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 84, child: Text(label, style: SkType.small(color: Sk.muted))),
          Expanded(child: Text(value, style: SkType.body())),
        ]),
      );
}
