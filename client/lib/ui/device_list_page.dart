/// 设备列表页（spec-防自连接 第三层）：本机条目灰化不可点。
library;

import 'package:flutter/material.dart';

import '../core/models.dart';

class DeviceListPage extends StatelessWidget {
  final String myDeviceId;
  final String myFingerprint;
  final List<DeviceEntry> devices;
  final void Function(DeviceEntry)? onDeviceTap;

  const DeviceListPage({
    super.key,
    required this.myDeviceId,
    required this.myFingerprint,
    required this.devices,
    this.onDeviceTap,
  });

  @override
  Widget build(BuildContext context) {
    return ListView.builder(
      itemCount: devices.length,
      itemBuilder: (context, index) {
        final d = devices[index];
        final self = d.isSelf(myDeviceId, myFingerprint);
        return ListTile(
          key: ValueKey('device-${d.deviceId}'),
          leading: Icon(self ? Icons.computer : Icons.devices, color: self ? Colors.grey : Colors.blue),
          title: Text(d.name),
          subtitle: Text(self ? '这是本机（不可连接自己）' : d.deviceId),
          enabled: !self, // 灰化不可点：任何路径下不发起对本机的连接
          onTap: self ? null : () => onDeviceTap?.call(d),
          trailing: self
              ? const Icon(Icons.block, color: Colors.grey)
              : (d.online ? const Icon(Icons.circle, color: Colors.green, size: 12) : const Icon(Icons.circle, color: Colors.grey, size: 12)),
        );
      },
    );
  }
}
