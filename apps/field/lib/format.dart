// Money, dates and small text helpers shared by the screens.
import 'package:intl/intl.dart';

final _whole = NumberFormat('#,##0', 'en_US');

/// A number from JSON, which may arrive as a string for large Postgres integers.
num? asNum(Object? v) => v is num ? v : (v is String ? num.tryParse(v) : null);

int asInt(Object? v, [int fallback = 0]) => asNum(v)?.toInt() ?? fallback;

/// 24 for 24.0, 24.5 for 24.5.
String trimNum(num v, [int dp = 1]) => v == v.roundToDouble() ? '${v.round()}' : v.toStringAsFixed(dp);

String naira(num? v) => v == null ? '—' : '₦${_whole.format(v.round())}';

/// Short naira for oversized numerals: ₦950, ₦18.4k, ₦1.25m.
String nairaShort(num? v) {
  if (v == null) return '—';
  final a = v.abs();
  String trim(double x, int dp) => x.toStringAsFixed(dp).replaceFirst(RegExp(r'\.?0+$'), '');
  if (a >= 1e6) return '₦${trim(v / 1e6, 2)}m';
  if (a >= 1e4) return '₦${trim(v / 1e3, 1)}k';
  return naira(v);
}

DateTime? parseDay(String? iso) => iso == null || iso.length < 10 ? null : DateTime.tryParse(iso.substring(0, 10));

/// 19 Oct 2026
String shortDate(String? iso) {
  final d = parseDay(iso);
  return d == null ? '—' : DateFormat('d MMM y').format(d);
}

/// 19 Oct
String dayMonth(String? iso) {
  final d = parseDay(iso);
  return d == null ? '—' : DateFormat('d MMM').format(d);
}

/// The local calendar day of an ISO timestamp, as YYYY-MM-DD.
String? localDay(String? iso) {
  final t = iso == null ? null : DateTime.tryParse(iso);
  return t == null ? null : DateFormat('yyyy-MM-dd').format(t.toLocal());
}

String plural(num n, String one, [String? many]) => '$n ${n == 1 ? one : (many ?? '${one}s')}';

String firstName(String name) => name.trim().split(RegExp(r'\s+')).first;

/// Turns a staff title such as "Field agent, Zaria and Kachia" into its role part and its area part.
(String role, String area) splitTitle(String? title) {
  final t = (title ?? '').trim();
  final i = t.indexOf(',');
  if (i < 0) return ('', t);
  return (t.substring(0, i).trim(), t.substring(i + 1).trim());
}

String roleName(String role) => switch (role) {
      'agent' => 'Field agent',
      'dealer' => 'Agro-dealer',
      'officer' => 'Loan officer',
      'admin' => 'Administrator',
      _ => 'Staff',
    };
