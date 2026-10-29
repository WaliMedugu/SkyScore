// SkyScore Field: agents register farmers, map fields and open input loans; agro-dealers redeem vouchers.
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'config.dart';
import 'screens/change_password.dart';
import 'screens/shell.dart';
import 'screens/sign_in.dart';
import 'screens/start.dart';
import 'session.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Supabase.initialize(
    url: supabaseUrl,
    publishableKey: supabasePublishableKey,
    authOptions: const FlutterAuthClientOptions(detectSessionInUri: false),
  );
  AppSession.instance.start();
  runApp(const SkyScoreApp());
}

class SkyScoreApp extends StatelessWidget {
  const SkyScoreApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'SkyScore Field',
        debugShowCheckedModeBanner: false,
        theme: skTheme(),
        navigatorKey: navigatorKey,
        navigatorObservers: [routeObserver],
        home: ListenableBuilder(listenable: AppSession.instance, builder: (context, _) => _firstScreen(AppSession.instance)),
      );
}

/// The first screen for the session: sign-in, the forced password change, or the app itself.
Widget _firstScreen(AppSession s) {
  final me = s.me;
  if (s.phase == Phase.ready && me != null) {
    // Built-in accounts keep their set password, so the forced change is skipped for them.
    return me.mustChangePassword && !quickStart ? const ChangePasswordScreen(forced: true) : Shell(key: ValueKey(me.id), me: me);
  }
  return switch (s.phase) {
    Phase.loading => const SplashScreen(message: 'Opening your workspace…'),
    Phase.signedOut => SignInScreen(notice: s.notice),
    Phase.failed => StartFailedScreen(error: s.failure),
    Phase.starting || Phase.ready => const SplashScreen(),
  };
}
