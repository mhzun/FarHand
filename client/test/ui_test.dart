// UI widget 测试：本机条目灰化不可点（S6 第三层）+ 非保证值声明存在。
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:farhand_client/ui/device_list_page.dart';
import 'package:farhand_client/ui/quality_panel.dart';
import 'package:farhand_client/core/models.dart';

void main() {
  testWidgets('本机条目灰化且不可点（S6 第三层）', (tester) async {
    var tapped = false;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: DeviceListPage(
          myDeviceId: '1' * 24,
          myFingerprint: 'f' * 32,
          devices: [
            DeviceEntry(deviceId: '1' * 24, fingerprint: 'f' * 32, name: '本机'),
            DeviceEntry(deviceId: '2' * 24, fingerprint: 'e' * 32, name: 'mom-pc'),
          ],
          onDeviceTap: (_) => tapped = true,
        ),
      ),
    ));
    final selfTile = find.byKey(ValueKey('device-${'1' * 24}'));
    expect(selfTile, findsOneWidget);
    expect(tester.widget<ListTile>(selfTile).enabled, isFalse);
    expect(find.text('这是本机（不可连接自己）'), findsOneWidget);
    await tester.tap(selfTile, warnIfMissed: false);
    await tester.pump();
    expect(tapped, isFalse, reason: '本机条目任何路径都不得发起连接');
    // 非本机条目可点
    await tester.tap(find.byKey(ValueKey('device-${'2' * 24}')));
    await tester.pump();
    expect(tapped, isTrue);
  });

  testWidgets('画质面板含四档 + 手动 + 非保证值声明', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: QualityPanel())));
    for (final name in ['流畅', '均衡', '清晰', '原画', '手动']) {
      expect(find.text(name), findsOneWidget);
    }
    expect(find.byKey(const ValueKey('not-guaranteed')), findsOneWidget);
    // 切手动 → 滑杆出现
    await tester.tap(find.byKey(const ValueKey('preset-manual')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('slider-fps')), findsOneWidget);
    expect(find.byKey(const ValueKey('slider-bitrate')), findsOneWidget);
  });
}
