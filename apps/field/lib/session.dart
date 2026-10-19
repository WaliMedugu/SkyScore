// Who is signed in: the Supabase Auth session plus the staff profile from GET /me.
import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'api.dart';

final navigatorKey = GlobalKey<NavigatorState>();

/// Lets the tabs know when the screens pushed over them have closed.
final routeObserver = RouteObserver<ModalRoute<void>>();

enum Phase { starting, signedOut, loading, failed, ready }

/// The signed-in staff member.
class Me {
  Me(this.json);
  final Json json;

  Json get user => (json['user'] as Json?) ?? const <String, dynamic>{};
  String get id => '${user['id'] ?? ''}';
  String get email => (user['email'] as String?) ?? '';
  String get name {
    final n = (user['name'] as String?)?.trim() ?? '';
    return n.isNotEmpty ? n : email;
  }

  String get role => (user['role'] as String?) ?? '';
  String? get title => user['title'] as String?;
  bool get isDealer => role == 'dealer';
  bool get mustChangePassword => user['mustChangePassword'] == true;
  Json? get dealer => json['dealer'] as Json?;

  /// Today's date for the business (YYYY-MM-DD).
  String get businessDate => (json['businessDate'] as String?) ?? DateTime.now().toIso8601String().substring(0, 10);
}

class AppSession extends ChangeNotifier {
  AppSession._();
  static final AppSession instance = AppSession._();

  GoTrueClient get _auth => Supabase.instance.client.auth;
  StreamSubscription<AuthState>? _sub;
  int _ticket = 0;
  bool _expiring = false;

  Phase phase = Phase.starting;
  Me? me;

  /// Shown on the sign-in screen after the app signed someone out.
  String? notice;
  ApiException? failure;

  void start() {
    _sub ??= _auth.onAuthStateChange.listen(_onAuth, onError: (Object _) {});
  }

  void _onAuth(AuthState state) {
    switch (state.event) {
      case AuthChangeEvent.initialSession:
      case AuthChangeEvent.signedIn:
        if (state.session == null) {
          _toSignedOut();
        } else if (me == null && phase != Phase.loading) {
          unawaited(loadMe());
        }
      case AuthChangeEvent.signedOut:
        _toSignedOut();
      default:
        break;
    }
  }

  Future<void> signIn(String email, String password) async {
    notice = null;
    final address = email.trim().toLowerCase();
    await _auth.signInWithPassword(email: address, password: password);
    try {
      await (await SharedPreferences.getInstance()).setString('lastEmail', address);
    } catch (_) {
      // Remembering the address is a convenience only.
    }
  }

  static Future<String?> lastEmail() async {
    try {
      return (await SharedPreferences.getInstance()).getString('lastEmail');
    } catch (_) {
      return null;
    }
  }

  /// Loads the staff profile. [quiet] refreshes it in place without the loading screen.
  Future<void> loadMe({bool quiet = false}) async {
    final ticket = ++_ticket;
    if (!quiet) {
      phase = Phase.loading;
      failure = null;
      notifyListeners();
    }
    try {
      final r = await Api.getJson('/me');
      if (ticket != _ticket) return;
      me = Me(r);
      phase = Phase.ready;
      notice = null;
      failure = null;
    } on ApiException catch (e) {
      if (ticket != _ticket) return;
      if (e.status == 403) {
        await signOut(notice: "This account isn't set up for SkyScore. Ask your administrator.");
        return;
      }
      if (e.status == 401) return;
      if (quiet && me != null) rethrow;
      failure = e;
      phase = Phase.failed;
    }
    notifyListeners();
  }

  /// Sets a new password, then tells the API so the forced change is cleared.
  Future<void> changePassword(String password) async {
    await _auth.updateUser(UserAttributes(password: password));
    await Api.post('/me/password-changed');
    await loadMe(quiet: true);
  }

  Future<void> signOut({String? notice}) async {
    this.notice = notice;
    try {
      await _auth.signOut();
    } catch (_) {
      // The local session is cleared even when the server can't be told.
    }
    _toSignedOut();
  }

  /// The API rejected the token: sign out and say why.
  Future<void> expire() async {
    if (_expiring || phase == Phase.signedOut) return;
    _expiring = true;
    try {
      await signOut(notice: 'Your session has expired. Sign in again.');
    } finally {
      _expiring = false;
    }
  }

  void _toSignedOut() {
    _ticket++;
    me = null;
    failure = null;
    if (phase == Phase.signedOut) return;
    phase = Phase.signedOut;
    navigatorKey.currentState?.popUntil((r) => r.isFirst);
    notifyListeners();
  }
}
