/// FarHand 控制端（Flutter，Android/iOS）。卡2 最小骨架：
/// 设备列表（本机灰化）+ 画质面板（四档/手动/非保证值声明）。
/// WebRTC 渲染/扫码/信令接入为集成项（RUNLOG 卡2 BLOCKED 清单）。
library;

import 'package:flutter/material.dart';

import 'core/models.dart';
import 'ui/device_list_page.dart';
import 'ui/quality_panel.dart';

void main() => runApp(const FarHandApp());

class FarHandApp extends StatelessWidget {
  const FarHandApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'FarHand 远手',
      theme: ThemeData(useMaterial3: true, colorSchemeSeed: Colors.blue),
      home: const HomePage(),
    );
  }
}

class HomePage extends StatelessWidget {
  const HomePage({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('FarHand 远手')),
      body: ListView(
        children: const [
          DeviceListSection(),
          Divider(),
          Padding(
            padding: EdgeInsets.all(12),
            child: Text('画质预设（连接后生效）', style: TextStyle(fontWeight: FontWeight.bold)),
          ),
          Padding(padding: EdgeInsets.all(12), child: QualityPanel()),
        ],
      ),
    );
  }
}

class DeviceListSection extends StatelessWidget {
  const DeviceListSection({super.key});

  @override
  Widget build(BuildContext context) {
    // 骨架数据：接入信令后由信任库/在线状态填充（RUNLOG 卡2）。
    const myDeviceId = '000000000000000000000000';
    const myFingerprint = '00000000000000000000000000000000';
    final devices = <DeviceEntry>[
      const DeviceEntry(deviceId: myDeviceId, fingerprint: myFingerprint, name: '本机'),
    ];
    return SizedBox(
      height: 200,
      child: DeviceListPage(myDeviceId: myDeviceId, myFingerprint: myFingerprint, devices: devices),
    );
  }
}
