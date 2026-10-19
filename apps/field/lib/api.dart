// SkyScore API client: the Supabase access token on every call, readable errors, and server-sent event streams.
import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';

import 'config.dart';
import 'session.dart';

typedef Json = Map<String, dynamic>;

class ApiException implements Exception {
  ApiException(this.status, this.message, [this.details = const []]);
  final int status;
  final String message;
  final List<String> details;

  /// True when no answer came back at all (no network, timeout).
  bool get unreachable => status == 0;

  @override
  String toString() => details.isEmpty ? message : '$message ${details.join(' ')}';
}

const _unreachable = "Can't reach SkyScore. Check the connection and try again.";
const _slow = 'SkyScore took too long to answer. Try again.';

/// One server-sent event.
class SseEvent {
  const SseEvent(this.event, this.data, [this.id]);
  final String event;
  final String data;
  final String? id;

  Json get json {
    try {
      final v = jsonDecode(data);
      return v is Map<String, dynamic> ? v : <String, dynamic>{};
    } on FormatException {
      return <String, dynamic>{};
    }
  }
}

/// Splits a text/event-stream body into events: one field per line, a blank line ends the event.
Stream<SseEvent> decodeSse(Stream<List<int>> body) async* {
  var event = '';
  String? id;
  final data = <String>[];
  await for (final line in body.transform(utf8.decoder).transform(const LineSplitter())) {
    if (line.isEmpty) {
      if (data.isNotEmpty) yield SseEvent(event.isEmpty ? 'message' : event, data.join('\n'), id);
      event = '';
      data.clear();
      continue;
    }
    if (line.startsWith(':')) continue;
    final colon = line.indexOf(':');
    final field = colon < 0 ? line : line.substring(0, colon);
    var value = colon < 0 ? '' : line.substring(colon + 1);
    if (value.startsWith(' ')) value = value.substring(1);
    switch (field) {
      case 'event':
        event = value;
      case 'data':
        data.add(value);
      case 'id':
        id = value;
    }
  }
  if (data.isNotEmpty) yield SseEvent(event.isEmpty ? 'message' : event, data.join('\n'), id);
}

abstract final class Api {
  static final http.Client _http = http.Client();

  static Uri uri(String path, [Map<String, String>? query]) =>
      Uri.parse('$apiUrl/api/v1$path').replace(queryParameters: query == null || query.isEmpty ? null : query);

  /// The current access token, refreshed first when it is about to expire.
  static Future<String?> accessToken() async {
    final auth = Supabase.instance.client.auth;
    var session = auth.currentSession;
    if (session == null) return null;
    if (session.isExpired) {
      try {
        session = (await auth.refreshSession()).session;
      } on AuthRetryableFetchException {
        throw ApiException(0, _unreachable);
      } on AuthException {
        await AppSession.instance.expire();
        throw ApiException(401, 'Your session has expired. Sign in again.');
      }
    }
    return session?.accessToken;
  }

  static Future<Map<String, String>> headers() async {
    final token = await accessToken();
    return {'content-type': 'application/json', if (token != null) 'authorization': 'Bearer $token'};
  }

  static Future<dynamic> _send(String method, String path, {Map<String, String>? query, Object? body}) async {
    final req = http.Request(method, uri(path, query))..headers.addAll(await headers());
    if (body != null) req.body = jsonEncode(body);
    final http.Response res;
    try {
      res = await _http.send(req).then(http.Response.fromStream).timeout(const Duration(seconds: 30));
    } on TimeoutException {
      throw ApiException(0, _slow);
    } on http.ClientException {
      throw ApiException(0, _unreachable);
    }
    final text = utf8.decode(res.bodyBytes, allowMalformed: true);
    final decoded = text.isEmpty ? null : _tryJson(text);
    if (res.statusCode >= 400) throw _failure(res.statusCode, decoded);
    return decoded;
  }

  static Object? _tryJson(String s) {
    try {
      return jsonDecode(s);
    } on FormatException {
      return s;
    }
  }

  /// Turns an error response ({error: {message, details?}}) into an exception. A 401 signs the user out.
  static ApiException _failure(int status, Object? body) {
    final err = body is Map ? body['error'] : null;
    final message = err is Map ? err['message']?.toString() : null;
    final details = <String>[];
    if (err is Map && err['details'] is List) {
      for (final d in err['details'] as List) {
        final s = (d is Map ? d['message'] : d)?.toString() ?? '';
        if (s.isNotEmpty && s != message) details.add(s);
      }
    }
    if (status == 401) unawaited(AppSession.instance.expire());
    return ApiException(status, message ?? _statusText(status), details);
  }

  static String _statusText(int status) => switch (status) {
        401 => 'Your session has expired. Sign in again.',
        403 => "Your account can't do this.",
        404 => "That record wasn't found.",
        429 => 'Too many requests. Wait a moment and try again.',
        >= 500 => 'SkyScore hit a problem. Try again in a moment.',
        _ => 'The request failed ($status).',
      };

  static Future<dynamic> get(String path, [Map<String, String>? query]) => _send('GET', path, query: query);
  static Future<Json> getJson(String path, [Map<String, String>? query]) async => (await get(path, query)) as Json;
  static Future<List<Json>> getList(String path, [Map<String, String>? query]) async => ((await get(path, query)) as List).cast<Json>();
  static Future<Json> post(String path, [Object? body]) async =>
      ((await _send('POST', path, body: body ?? const <String, dynamic>{})) as Json?) ?? <String, dynamic>{};

  /// A POST answered with server-sent events. Validation and conflict errors come back as JSON before the stream starts.
  static Stream<SseEvent> stream(String path, Object body, {Duration idle = const Duration(seconds: 75)}) async* {
    final client = http.Client();
    try {
      final req = http.Request('POST', uri(path))
        ..headers.addAll(await headers())
        ..headers['accept'] = 'text/event-stream'
        ..body = jsonEncode(body);
      final http.StreamedResponse res;
      try {
        res = await client.send(req).timeout(const Duration(seconds: 45));
      } on TimeoutException {
        throw ApiException(0, _slow);
      } on http.ClientException {
        throw ApiException(0, _unreachable);
      }
      if (res.statusCode >= 400) {
        throw _failure(res.statusCode, _tryJson(await res.stream.bytesToString()));
      }
      try {
        yield* decodeSse(res.stream.timeout(idle));
      } on TimeoutException {
        throw ApiException(0, 'The connection went quiet while the field was being read. Try again.');
      } on http.ClientException {
        throw ApiException(0, 'The connection dropped while the field was being read. Try again.');
      }
    } finally {
      client.close();
    }
  }

  /// A satellite photo of a field: true colour (rgb) or greenness (ndvi), cropped to [bbox].
  static String sceneImage(String sceneId, List<dynamic> bbox, {String kind = 'rgb', int size = 512}) =>
      uri('/scenes/${Uri.encodeComponent(sceneId)}/image', {'bbox': bbox.join(','), 'kind': kind, 'size': '$size'}).toString();
}
