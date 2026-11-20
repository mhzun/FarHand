# DataChannel 自我校验协议文档

> 字段级权威：`docs/contracts.md` §3（16 字节帧头/帧类型/自我校验帧/画质/文件/会话）。

## 帧头（16 字节定长）

```text
magic "FH"(2) | version 0x01(1) | type(1) | flags(1) | reserved(3) | len u32 LE(4) | seq u32 LE(4)
```

type：0x01 VIDEO / 0x02 AUDIO / 0x03 INPUT / 0x04 FILE_CHUNK / 0x05 CONTROL / 0x06 SELF_CHECK。

## 自我校验帧（防自连接端到端兜底）

- `selfcheck.hello`：`{t, seq, ts, device_id, fingerprint, ufrag}`——双端建立后互发；
  对端 device_id/fingerprint 与自身相同 → 立即断开 + `SELF_CONNECTION`（第一层 1-1/1-2 的最后防线）；ufrag 相同 → `ICE_LOOPBACK`。
- `selfcheck.ping` / `selfcheck.pong`：RTT 测量。

## 实现与测试锚点

- 编解码：`src/protocol/src/frame.rs`（encode/decode + 校验拒绝路径）。
- 测试：`frame::roundtrip`、`bad_magic_and_len_rejected`、`selfcheck_hello_roundtrip_and_self_detect`（卡3 报告）。
