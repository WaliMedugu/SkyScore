// The screens shown while the app opens a session, or when it can't.
import 'package:flutter/material.dart';

import '../api.dart';
import '../session.dart';
import '../theme.dart';

class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key, this.message});
  final String? message;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 24),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Spacer(),
              const SkWordmark(size: 84),
              const SizedBox(height: 22),
              if (message != null) SkDotLabel(message!),
              const Spacer(flex: 2),
            ]),
          ),
        ),
      );
}

class StartFailedScreen extends StatelessWidget {
  const StartFailedScreen({super.key, this.error});
  final ApiException? error;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: ListView(padding: const EdgeInsets.fromLTRB(Sk.gutter, 48, Sk.gutter, 24), children: [
            const Padding(padding: EdgeInsets.symmetric(horizontal: 8), child: SkWordmark(size: 64)),
            const SizedBox(height: 36),
            SkCard(
              label: "Couldn't open SkyScore",
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                SkDotLabel(error?.toString() ?? "Can't reach SkyScore. Check the connection and try again.", color: Sk.stress, maxLines: 6),
                const SizedBox(height: 18),
                SkButton('Try again', onPressed: () => AppSession.instance.loadMe()),
                const SizedBox(height: 10),
                SkButton('Sign out', kind: SkButtonKind.quiet, onPressed: () => AppSession.instance.signOut()),
              ]),
            ),
          ]),
        ),
      );
}
