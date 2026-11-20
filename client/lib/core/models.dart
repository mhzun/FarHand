/// FarHand 控制端核心模型（卡2 骨架）。
/// 画质四档/弱网降档策略与 Rust/Worker 侧同构（参数以 docs/contracts.md 为基准）。
library;

enum QualityPreset { smooth, balanced, sharp, original }

/// 画质请求（请求值 ≠ 保证值：实际值由被控端按系统采集约束回读）。
class QualityRequest {
  final int fps;
  final int resHeight;
  final int bitrateKbps;
  const QualityRequest(this.fps, this.resHeight, this.bitrateKbps);

  @override
  bool operator ==(Object other) =>
      other is QualityRequest &&
      other.fps == fps &&
      other.resHeight == resHeight &&
      other.bitrateKbps == bitrateKbps;
  @override
  int get hashCode => Object.hash(fps, resHeight, bitrateKbps);
  @override
  String toString() => 'QualityRequest($fps fps, ${resHeight}p, $bitrateKbps kbps)';
}

const Map<QualityPreset, QualityRequest> kPresetRequests = {
  QualityPreset.smooth: QualityRequest(15, 720, 1000),
  QualityPreset.balanced: QualityRequest(24, 1080, 2500),
  QualityPreset.sharp: QualityRequest(30, 1080, 4000),
  QualityPreset.original: QualityRequest(60, 0, 8000), // 0 = 原生分辨率
};

/// 弱网降档阶段（总纲顺序：降帧率 → 降分辨率 → 降码率）。
enum DowngradeStage { fps, resolution, bitrate }

DowngradeStage? nextDowngrade(DowngradeStage? current) {
  switch (current) {
    case null:
      return DowngradeStage.fps;
    case DowngradeStage.fps:
      return DowngradeStage.resolution;
    case DowngradeStage.resolution:
      return DowngradeStage.bitrate;
    case DowngradeStage.bitrate:
      return null;
  }
}

/// 弱网降档判定阈值（A-21，保守经验值；控制端策略）。
class NetworkThresholds {
  final int rttDowngradeMs;
  final double lossDowngradePct;
  const NetworkThresholds({this.rttDowngradeMs = 150, this.lossDowngradePct = 2.0});

  /// 是否需要触发下一档降档（返回 null = 维持）。
  DowngradeStage? evaluate({required int rttMs, required double lossPct, DowngradeStage? currentStage}) {
    if (rttMs > rttDowngradeMs || lossPct > lossDowngradePct) {
      return nextDowngrade(currentStage);
    }
    return null;
  }
}

/// 设备列表条目；本机条目灰化不可点（spec-防自连接 第三层）。
class DeviceEntry {
  final String deviceId;
  final String fingerprint;
  final String name;
  final bool online;
  const DeviceEntry({
    required this.deviceId,
    required this.fingerprint,
    required this.name,
    this.online = true,
  });

  bool isSelf(String myDeviceId, String myFingerprint) =>
      deviceId == myDeviceId || fingerprint == myFingerprint;
}
