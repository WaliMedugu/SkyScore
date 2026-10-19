// What the satellites flagged on live loans, newest first.
import 'package:flutter/material.dart';

import '../api.dart';
import '../format.dart';
import '../theme.dart';
import 'loan.dart';

class AlertsScreen extends StatefulWidget {
  const AlertsScreen({super.key});

  @override
  State<AlertsScreen> createState() => _AlertsScreenState();
}

class _AlertsScreenState extends State<AlertsScreen> {
  late Future<List<Json>> _alerts = Api.getList('/alerts', {'status': 'OPEN'});

  Future<void> _reload() async {
    setState(() => _alerts = Api.getList('/alerts', {'status': 'OPEN'}));
    try {
      await _alerts;
    } catch (_) {
      // Shown in the list.
    }
  }

  @override
  Widget build(BuildContext context) => SkPage(
        title: 'Open alerts',
        onRefresh: _reload,
        children: [
          SkFutureView<List<Json>>(
            future: _alerts,
            onRetry: _reload,
            builder: (context, alerts) {
              if (alerts.isEmpty) {
                return const SkNotice(title: 'Nothing open', text: 'Every crop on your book looks fine from space.', color: Sk.lime);
              }
              return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(4, 4, 4, 18),
                  child: SkBigLine(number: '${alerts.length}', aside: '${alerts.length == 1 ? 'alert' : 'alerts'}\nto look at', size: 96),
                ),
                for (final a in alerts)
                  Padding(
                    padding: const EdgeInsets.only(bottom: Sk.gap),
                    child: SkCard(
                      highlight: a == alerts.first,
                      label: '${a['title'] ?? ''}',
                      metaWidget: SkStatusChip(a['type'] as String?),
                      onTap: a['loanId'] == null ? null : () => openPage<void>(context, LoanScreen(id: '${a['loanId']}')),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        SkDotLabel(
                          [a['farmerName'], a['farmName']].whereType<String>().join(' · '),
                          color: SkStatus.color(a['type'] as String?),
                        ),
                        if ((a['detail'] as String?)?.isNotEmpty ?? false) ...[
                          const SizedBox(height: 10),
                          Text('${a['detail']}', style: SkType.small()),
                        ],
                        const SizedBox(height: 10),
                        Text(
                          shortDate(a['createdAt'] as String?),
                          style: SkType.meta(color: a == alerts.first ? Sk.paper.withValues(alpha: 0.64) : Sk.muted),
                        ),
                      ]),
                    ),
                  ),
              ]);
            },
          ),
        ],
      );
}
