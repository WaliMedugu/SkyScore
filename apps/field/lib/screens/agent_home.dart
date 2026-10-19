// The field agent's day: the date and the book in oversized numerals, their area, and what the satellites flagged.
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../api.dart';
import '../format.dart';
import '../session.dart';
import '../theme.dart';
import 'alerts.dart';
import 'apply.dart';
import 'scan.dart';

const _liveStates = {'ACTIVE', 'T2_RELEASED', 'T2_HELD', 'RESTRUCTURED'};
const _lookStates = {'WATCH', 'STRESS', 'FLOOD'};

class AgentHome extends StatefulWidget {
  const AgentHome({super.key, required this.me, required this.refresh, required this.onOpen});
  final Me me;
  final int refresh;
  final Future<void> Function(Widget page) onOpen;

  @override
  State<AgentHome> createState() => _AgentHomeState();
}

class _AgentHomeState extends State<AgentHome> {
  late Future<Json> _farmers;
  late Future<List<Json>> _alerts;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(AgentHome old) {
    super.didUpdateWidget(old);
    if (old.refresh != widget.refresh) setState(_load);
  }

  void _load() {
    _farmers = Api.getJson('/farmers', {'limit': '200'});
    _alerts = Api.getList('/alerts', {'status': 'OPEN'});
  }

  Future<void> _reload() async {
    setState(_load);
    try {
      await Future.wait<Object?>([_farmers, _alerts, AppSession.instance.loadMe(quiet: true)]);
    } catch (_) {
      // Each card shows its own error.
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = widget.me;
    final (role, area) = splitTitle(me.title);
    final day = parseDay(me.businessDate) ?? DateTime.now();
    return RefreshIndicator(
      onRefresh: _reload,
      color: Sk.navy,
      backgroundColor: Sk.paper,
      child: ListView(padding: const EdgeInsets.fromLTRB(Sk.gutter, 12, Sk.gutter, Sk.dockClearance), children: [
        Row(children: [
          const SkRoundButton(icon: Icons.satellite_alt_rounded, active: true, onTap: null, tooltip: 'SkyScore'),
          const Spacer(),
          SkStatusChip('HEALTHY', text: roleName(me.role)),
        ]),
        const SizedBox(height: 26),
        SkBigLine(number: DateFormat('dd').format(day), aside: '${DateFormat('EEE').format(day)},\n${DateFormat('d MMM').format(day)}'),
        FutureBuilder<Json>(
          future: _farmers,
          builder: (context, snap) => SkBigLine(
            number: snap.hasData ? '${asInt(snap.data!['total'])}' : '··',
            aside: 'farmers\non the book',
            tabular: true,
          ),
        ),
        const SizedBox(height: 28),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(area.isEmpty ? 'Hello, ${firstName(me.name)}' : area, style: SkType.title(44))),
          const SizedBox(width: 12),
          Padding(
            padding: const EdgeInsets.only(top: 9),
            child: Text(
              '${role.isEmpty ? roleName(me.role) : role}\n${firstName(me.name)}',
              textAlign: TextAlign.right,
              style: SkType.small(color: Sk.muted),
            ),
          ),
        ]),
        const SizedBox(height: 24),
        FutureBuilder<Json>(
          future: _farmers,
          builder: (context, snap) {
            if (snap.hasError) {
              return SkNotice(text: friendlyError(snap.error!), color: Sk.stress, action: 'Try again', onAction: _reload);
            }
            final items = ((snap.data?['items'] as List?) ?? const []).cast<Json>();
            final loans = [for (final f in items) if (f['latestLoan'] case final Json l) l];
            final live = loans.where((l) => _liveStates.contains(l['state'])).length;
            final look = loans.where((l) => _liveStates.contains(l['state']) && _lookStates.contains(l['health'])).length;
            final fields = items.fold<int>(0, (a, f) => a + asInt(f['farms']));
            final ha = items.fold<num>(0, (a, f) => a + (asNum(f['hectares']) ?? 0));
            final ready = snap.hasData;
            return SkGridRow(children: [
              SkCard(
                label: 'Loans live',
                meta: 'active',
                minHeight: 160,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SkDotLabel(look > 0 ? '${plural(look, 'field')} to check' : 'All on track', color: look > 0 ? Sk.watch : Sk.lime, maxLines: 1),
                  const SizedBox(height: 8),
                  SkBigStat(value: ready ? '$live' : '··', size: 58, tabular: true),
                ]),
              ),
              SkCard(
                label: 'Hectares',
                meta: 'mapped',
                minHeight: 160,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SkDotLabel(plural(fields, 'field'), color: Sk.sky, maxLines: 1),
                  const SizedBox(height: 8),
                  SkBigStat(value: ready ? trimNum(ha) : '··', size: 58),
                ]),
              ),
            ]);
          },
        ),
        const SizedBox(height: Sk.gap),
        SkGridRow(children: [
          SkCard(
            label: 'New application',
            minHeight: 150,
            onTap: () => widget.onOpen(const ApplyScreen()),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const SkDotLabel('Map, score, offer', maxLines: 1),
              const SizedBox(height: 14),
              const Icon(Icons.add_location_alt_outlined, size: 40),
            ]),
          ),
          SkCard(
            label: 'Check a voucher',
            minHeight: 150,
            onTap: () => widget.onOpen(const ScanScreen()),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const SkDotLabel('Any SKY code', color: Sk.sky, maxLines: 1),
              const SizedBox(height: 14),
              const Icon(Icons.qr_code_2_rounded, size: 40),
            ]),
          ),
        ]),
        const SizedBox(height: Sk.gap),
        FutureBuilder<List<Json>>(
          future: _alerts,
          builder: (context, snap) {
            final alerts = snap.data ?? const <Json>[];
            final counts = <String, int>{};
            for (final a in alerts) {
              final t = (a['type'] as String?) ?? 'NO_DATA';
              counts[t] = (counts[t] ?? 0) + 1;
            }
            final summary = snap.hasError
                ? friendlyError(snap.error!)
                : !snap.hasData
                    ? 'Checking…'
                    : alerts.isEmpty
                        ? 'Every crop looks fine from space'
                        : counts.entries.map((e) => '${e.value} ${SkStatus.label(e.key).toLowerCase()}').join(' · ');
            final worst = alerts.isEmpty ? null : (alerts.first['type'] as String?);
            return SkHighlightCard(
              label: 'Open alerts',
              meta: 'from the satellites',
              minHeight: 200,
              onTap: () => widget.onOpen(const AlertsScreen()),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                SkDotLabel(summary, color: snap.hasError ? Sk.stress : (worst == null ? Sk.lime : SkStatus.color(worst))),
                const SizedBox(height: 10),
                Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Expanded(child: SkBigStat(value: snap.hasData ? '${alerts.length}' : '··', size: 88, tabular: true)),
                  const Padding(padding: EdgeInsets.only(bottom: 10), child: Icon(Icons.arrow_forward_rounded)),
                ]),
                if (alerts.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Text(
                    '${alerts.first['title']}${alerts.first['farmerName'] != null ? ' · ${alerts.first['farmerName']}' : ''}',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: SkType.small(color: Sk.paper.withValues(alpha: 0.8)),
                  ),
                ],
              ]),
            );
          },
        ),
      ]),
    );
  }
}
