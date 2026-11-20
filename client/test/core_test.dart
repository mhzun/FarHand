// 卡3 可复用核心用例（卡2 先行落地）：配对自扫 S7 / 本机灰化 S6-UI / 画质与降档。
import 'package:flutter_test/flutter_test.dart';
import 'package:farhand_client/core/models.dart';
import 'package:farhand_client/core/pairing.dart';

void main() {
  group('配对 URI 解析与自扫检测（S7）', () {
    const myDid = '111111111111111111111111';
    const myFp = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    test('合法 URI 解析', () {
      final info = parsePairingUri(
          'farhand://pair?v=1&did=${'2' * 24}&fp=${'b' * 32}&room=abcd1234&nonce=deadbeef&ts=1700000000');
      expect(info.deviceId, '2' * 24);
      expect(info.room, 'abcd1234');
    });
    test('本机二维码 → selfScan（不发起信令）', () {
      final info = parsePairingUri(
          'farhand://pair?v=1&did=$myDid&fp=$myFp&room=abcd1234&nonce=deadbeef&ts=1700000000');
      final outcome = classifyScan(info, myDeviceId: myDid, myFingerprint: myFp, nowUnix: 1700000100);
      expect(outcome, ScanOutcome.selfScan);
    });
    test('过期 nonce → expired', () {
      final info = parsePairingUri(
          'farhand://pair?v=1&did=${'2' * 24}&fp=${'b' * 32}&room=abcd1234&nonce=deadbeef&ts=1700000000');
      final outcome = classifyScan(info, myDeviceId: myDid, myFingerprint: myFp, nowUnix: 1700001000);
      expect(outcome, ScanOutcome.expired);
    });
    test('非法格式 → 抛异常', () {
      expect(() => parsePairingUri('https://example.com/pair'), throwsA(isA<PairingParseException>()));
      expect(() => parsePairingUri('farhand://pair?v=1&did=short&fp=${'b' * 32}&room=r&nonce=n&ts=1'),
          throwsA(isA<PairingParseException>()));
    });
  });

  group('设备条目本机判定（S6 UI 灰化的数据基础）', () {
    test('deviceId 或 fingerprint 命中即本机', () {
      final self = DeviceEntry(deviceId: '1' * 24, fingerprint: 'f' * 32, name: '本机');
      final other = DeviceEntry(deviceId: '2' * 24, fingerprint: 'e' * 32, name: 'mom-pc');
      expect(self.isSelf('1' * 24, 'f' * 32), isTrue);
      expect(other.isSelf('1' * 24, 'f' * 32), isFalse);
    });
  });

  group('画质预设与降档策略', () {
    test('四档预设数值与契约一致', () {
      expect(kPresetRequests[QualityPreset.balanced], const QualityRequest(24, 1080, 2500));
      expect(kPresetRequests[QualityPreset.original], const QualityRequest(60, 0, 8000));
    });
    test('降档顺序 fps→resolution→bitrate→null', () {
      DowngradeStage? s;
      expect(nextDowngrade(s), DowngradeStage.fps);
      s = DowngradeStage.fps;
      expect(nextDowngrade(s), DowngradeStage.resolution);
      s = DowngradeStage.resolution;
      expect(nextDowngrade(s), DowngradeStage.bitrate);
      s = DowngradeStage.bitrate;
      expect(nextDowngrade(s), isNull);
    });
    test('弱网阈值触发降档（A-21）', () {
      const t = NetworkThresholds();
      expect(t.evaluate(rttMs: 100, lossPct: 1, currentStage: null), isNull);
      expect(t.evaluate(rttMs: 300, lossPct: 1, currentStage: null), DowngradeStage.fps);
      expect(t.evaluate(rttMs: 100, lossPct: 6, currentStage: DowngradeStage.fps), DowngradeStage.resolution);
    });
  });
}
