/// 画质面板：四档预设 + 手动滑杆 + "请求值非保证值"声明（总纲体验目标）。
library;

import 'package:flutter/material.dart';

import '../core/models.dart';

class QualityPanel extends StatefulWidget {
  final void Function(QualityRequest request)? onQualityChanged;
  const QualityPanel({super.key, this.onQualityChanged});

  @override
  State<QualityPanel> createState() => _QualityPanelState();
}

class _QualityPanelState extends State<QualityPanel> {
  QualityPreset _preset = QualityPreset.balanced;
  int _manualFps = 24;
  int _manualHeight = 1080;
  int _manualBitrate = 2500;
  bool _manual = false;

  QualityRequest get currentRequest => _manual
      ? QualityRequest(_manualFps, _manualHeight, _manualBitrate)
      : kPresetRequests[_preset]!;

  @override
  Widget build(BuildContext context) {
    final req = currentRequest;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            for (final p in QualityPreset.values)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: ChoiceChip(
                  key: ValueKey('preset-${p.name}'),
                  label: Text(p.displayName),
                  selected: !_manual && _preset == p,
                  onSelected: (_) {
                    setState(() {
                      _manual = false;
                      _preset = p;
                    });
                    widget.onQualityChanged?.call(currentRequest);
                  },
                ),
              ),
            ChoiceChip(
              key: const ValueKey('preset-manual'),
              label: const Text('手动'),
              selected: _manual,
              onSelected: (_) {
                setState(() => _manual = true);
                widget.onQualityChanged?.call(currentRequest);
              },
            ),
          ],
        ),
        if (_manual) ...[
          Slider(
            key: const ValueKey('slider-fps'),
            min: 5, max: 60, divisions: 55,
            label: '$_manualFps fps',
            value: _manualFps.toDouble(),
            onChanged: (v) { setState(() => _manualFps = v.round()); widget.onQualityChanged?.call(currentRequest); },
          ),
          Slider(
            key: const ValueKey('slider-height'),
            min: 360, max: 2160, divisions: 15,
            label: '${_manualHeight}p',
            value: _manualHeight.toDouble(),
            onChanged: (v) { setState(() => _manualHeight = v.round()); widget.onQualityChanged?.call(currentRequest); },
          ),
          Slider(
            key: const ValueKey('slider-bitrate'),
            min: 500, max: 8000, divisions: 30,
            label: '$_manualBitrate kbps',
            value: _manualBitrate.toDouble(),
            onChanged: (v) { setState(() => _manualBitrate = v.round()); widget.onQualityChanged?.call(currentRequest); },
          ),
        ],
        // 总纲要求：被控端按系统采集约束请求并用 getSettings 回读真实值展示；请求值非保证值。
        Text(
          '请求值非保证值（实际以被控端回读为准）：${req.fps} fps / ${req.resHeight == 0 ? "原生" : "${req.resHeight}p"} / ${req.bitrateKbps} kbps',
          key: const ValueKey('not-guaranteed'),
          style: Theme.of(context).textTheme.bodySmall,
        ),
      ],
    );
  }
}

extension PresetName on QualityPreset {
  String get displayName => switch (this) {
        QualityPreset.smooth => '流畅',
        QualityPreset.balanced => '均衡',
        QualityPreset.sharp => '清晰',
        QualityPreset.original => '原画',
      };
}
