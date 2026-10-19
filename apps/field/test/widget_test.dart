import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:skyscore_field/api.dart';
import 'package:skyscore_field/format.dart';
import 'package:skyscore_field/screens/field_map.dart';
import 'package:skyscore_field/screens/sign_in.dart';
import 'package:skyscore_field/theme.dart';

Stream<List<int>> _chunks(List<String> parts) => Stream.fromIterable(parts.map(utf8.encode));

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('sign-in asks for email and password only', (tester) async {
    await tester.pumpWidget(MaterialApp(theme: skTheme(), home: const SignInScreen()));
    await tester.pump();
    expect(find.text('Sky'), findsOneWidget);
    expect(find.text('Work email'), findsOneWidget);
    expect(find.text('Password'), findsOneWidget);
    expect(find.text('Sign in'), findsWidgets);
  });

  testWidgets('sign-in shows why the app signed someone out', (tester) async {
    await tester.pumpWidget(MaterialApp(theme: skTheme(), home: const SignInScreen(notice: "This account isn't set up for SkyScore.")));
    await tester.pump();
    expect(find.text("This account isn't set up for SkyScore."), findsOneWidget);
  });

  testWidgets('the pill toggle reports the chosen segment', (tester) async {
    var value = 'a';
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: StatefulBuilder(
          builder: (context, setState) => SkPillToggle<String>(
            options: const [('a', 'Today'), ('b', 'All time')],
            value: value,
            onChanged: (v) => setState(() => value = v),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('All time'));
    await tester.pumpAndSettle();
    expect(value, 'b');
  });

  test('reads server-sent events split across chunks', () async {
    final events = await decodeSse(_chunks([
      ': keep-alive\n\nid: 1\nevent: progress\ndata: {"stage":"optical",',
      '"done":3,"total":9}\n\nevent: partial\r\ndata: {"photos":3}\r\n\r\n',
      'event: ping\ndata: {}\n\nevent: application\ndata: {"id":"app_1"}\n\n',
    ])).toList();
    expect(events.map((e) => e.event), ['progress', 'partial', 'ping', 'application']);
    expect(events.first.id, '1');
    expect(events.first.json['done'], 3);
    expect(events[1].json['photos'], 3);
    expect(events.last.json['id'], 'app_1');
  });

  test('joins multi-line event data', () async {
    final events = await decodeSse(_chunks(['data: one\ndata: two\n\n'])).toList();
    expect(events.single.event, 'message');
    expect(events.single.data, 'one\ntwo');
  });

  test('measures a field in hectares', () {
    // About 100 m by 100 m near Zaria, so about 1 ha.
    final pts = [const LatLng(11.0494, 7.6194), const LatLng(11.0494, 7.62032), const LatLng(11.05030, 7.62032), const LatLng(11.05030, 7.6194)];
    expect(areaHa(pts), closeTo(1.0, 0.05));
  });

  test('turns a mapped field into a closed GeoJSON polygon', () {
    final f = FieldResult([const LatLng(11, 7), const LatLng(11, 7.001), const LatLng(11.001, 7.001)], 'tap');
    final ring = (f.toGeoJson()['coordinates'] as List).first as List;
    expect(ring.first, ring.last);
    expect(ring.length, 4);
  });

  test('formats naira in full and short', () {
    expect(naira(1234567), '₦1,234,567');
    expect(naira(950), '₦950');
    expect(nairaShort(184500), '₦184.5k');
    expect(nairaShort(1250000), '₦1.25m');
    expect(nairaShort(asNum('92000')), '₦92k');
  });

  test('splits a staff title into role and area', () {
    expect(splitTitle('Field agent, Zaria and Kachia'), ('Field agent', 'Zaria and Kachia'));
    expect(splitTitle('Administrator'), ('', 'Administrator'));
  });

  test('statuses get colours and plain words', () {
    expect(SkStatus.color('STRESS'), Sk.stress);
    expect(SkStatus.color('HEALTHY'), Sk.lime);
    expect(SkStatus.color('FLOOD'), Sk.flood);
    expect(SkStatus.color('NO_DATA'), Sk.noData);
    expect(SkStatus.label('T2_HELD'), 'Tranche 2 held');
    expect(SkStatus.label('SOMETHING_NEW'), 'Something new');
  });
}
