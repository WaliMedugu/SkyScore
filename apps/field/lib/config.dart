// Build-time settings, passed with --dart-define.
import 'package:flutter/foundation.dart';

const supabaseUrl = String.fromEnvironment('SUPABASE_URL', defaultValue: 'https://tmppxauhhxxvgvjzzowx.supabase.co');

/// Publishable (client-side) key of the Supabase project. It is public by design.
const supabasePublishableKey = String.fromEnvironment('SUPABASE_PUBLISHABLE_KEY', defaultValue: 'sb_publishable_C3LfkLpZTKI1k4gxOaG-ZA_bVuRJesD');

const _apiUrl = String.fromEnvironment('API_URL');

/// Origin of the SkyScore API. In the browser the app is served by the API itself, so it uses the page's origin.
String get apiUrl {
  final url = _apiUrl.isNotEmpty ? _apiUrl : (kIsWeb ? Uri.base.origin : 'https://skyscore-ten.vercel.app');
  return url.replaceAll(RegExp(r'/+$'), '');
}
