// The signed-in app: tabs behind a floating dock. Field agents and agro-dealers get different tabs.
import 'package:flutter/material.dart';

import '../session.dart';
import '../theme.dart';
import 'agent_home.dart';
import 'apply.dart';
import 'dealer_home.dart';
import 'farmers.dart';
import 'profile.dart';
import 'scan.dart';
import 'vouchers.dart';

class Shell extends StatefulWidget {
  const Shell({super.key, required this.me});
  final Me me;

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> with RouteAware {
  int _tab = 0;

  /// Bumped whenever the screens pushed over the tabs close, so the tabs reload their numbers.
  int _returns = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final route = ModalRoute.of(context);
    if (route != null) routeObserver.subscribe(this, route);
  }

  @override
  void dispose() {
    routeObserver.unsubscribe(this);
    super.dispose();
  }

  @override
  void didPopNext() => setState(() => _returns++);

  void _go(int i) => setState(() => _tab = i);

  Future<void> _open(Widget page) => openPage<void>(context, page);

  @override
  Widget build(BuildContext context) {
    final me = widget.me;
    final List<SkDockItem> items;
    final List<Widget> tabs;
    if (me.isDealer) {
      items = [
        const SkDockItem(Icons.grid_view_rounded, 'Home'),
        SkDockItem(Icons.qr_code_scanner_rounded, 'Scan a voucher', action: () => _open(const ScanScreen())),
        const SkDockItem(Icons.receipt_long_outlined, 'Redeemed vouchers'),
        const SkDockItem(Icons.person_outline_rounded, 'Profile'),
      ];
      tabs = [
        DealerHome(me: me, refresh: _returns, onScan: () => _open(const ScanScreen()), onHistory: () => _go(2)),
        const SizedBox.shrink(),
        VouchersTab(refresh: _returns),
        ProfileTab(me: me),
      ];
    } else {
      items = [
        const SkDockItem(Icons.grid_view_rounded, 'Home'),
        const SkDockItem(Icons.people_outline_rounded, 'Farmers'),
        SkDockItem(Icons.add_rounded, 'New application', action: () => _open(const ApplyScreen())),
        const SkDockItem(Icons.person_outline_rounded, 'Profile'),
      ];
      tabs = [
        AgentHome(me: me, refresh: _returns, onOpen: _open),
        FarmersTab(refresh: _returns, onOpen: _open),
        const SizedBox.shrink(),
        ProfileTab(me: me),
      ];
    }
    return PopScope(
      canPop: _tab == 0,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _go(0);
      },
      child: Scaffold(
        body: Stack(children: [
          SafeArea(bottom: false, child: IndexedStack(index: _tab, children: tabs)),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            height: 110,
            child: IgnorePointer(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [Sk.bg.withValues(alpha: 0), Sk.bg.withValues(alpha: 0.92)],
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: Center(child: SkDock(items: items, current: _tab, onSelect: _go)),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}
