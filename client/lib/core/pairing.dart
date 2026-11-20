/// 配对协议（docs/contracts.md §4）：farhand://pair URI 解析 + 本机自扫检测（S7，第三层）。
library;

class PairingInfo {
  final int version;
  final String deviceId; // 24 hex
  final String fingerprint; // 32 hex
  final String room;
  final String nonce;
  final int tsUnix;
  const PairingInfo({
    required this.version,
    required this.deviceId,
    required this.fingerprint,
    required this.room,
    required this.nonce,
    required this.tsUnix,
  });
}

class PairingParseException implements Exception {
  final String reason;
  PairingParseException(this.reason);
  @override
  String toString() => 'PairingParseException: $reason';
}

PairingInfo parsePairingUri(String uri) {
  final parsed = Uri.tryParse(uri);
  if (parsed == null || parsed.scheme != 'farhand' || parsed.host != 'pair') {
    throw PairingParseException('not a farhand://pair uri');
  }
  final v = (int.tryParse(parsed.queryParameters['v'] ?? '') ?? 0);
  if (v != 1) throw PairingParseException('unsupported version');
  final did = parsed.queryParameters['did'] ?? '';
  final fp = parsed.queryParameters['fp'] ?? '';
  final room = parsed.queryParameters['room'] ?? '';
  final nonce = parsed.queryParameters['nonce'] ?? '';
  final ts = int.tryParse(parsed.queryParameters['ts'] ?? '');
  if (did.length != 24 || !RegExp(r'^[0-9a-f]{24}$').hasMatch(did)) {
    throw PairingParseException('bad did');
  }
  if (fp.length != 32 || !RegExp(r'^[0-9a-f]{32}$').hasMatch(fp)) {
    throw PairingParseException('bad fingerprint');
  }
  if (room.isEmpty || nonce.isEmpty || ts == null) {
    throw PairingParseException('missing room/nonce/ts');
  }
  return PairingInfo(version: v, deviceId: did, fingerprint: fp, room: room, nonce: nonce, tsUnix: ts!);
}

/// 自扫检测结果：本机配对码 → 提示"这是本机"，不发起信令（spec 第三层 S7）。
enum ScanOutcome { accepted, selfScan, expired }

ScanOutcome classifyScan(PairingInfo info, {required String myDeviceId, required String myFingerprint, required int nowUnix, int nonceTtlSec = 300}) {
  if (info.deviceId == myDeviceId || info.fingerprint == myFingerprint) {
    return ScanOutcome.selfScan;
  }
  if (nowUnix - info.tsUnix > nonceTtlSec) {
    return ScanOutcome.expired;
  }
  return ScanOutcome.accepted;
}
