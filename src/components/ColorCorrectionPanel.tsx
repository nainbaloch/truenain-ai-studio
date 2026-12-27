import React from 'react';
import { CustomColorCorrection } from '../types';
import { DEFAULT_CUSTOM, fmtCorrection } from '../engine/colorGrade';

interface ColorCorrectionPanelProps {
  custom: CustomColorCorrection | null;
  onChange: (next: CustomColorCorrection) => void;
  onReset: () => void;
  onClose?: () => void;
  floating?: boolean;
}

const SLIDERS: Array<{
  key: keyof CustomColorCorrection;
  label: string;
  idx: number;
  min: number;
  max: number;
  step: number;
}> = [
  { key: 'bright', label: 'Brightness', idx: 0, min: -1, max: 1, step: 0.01 },
  { key: 'contrast', label: 'Contrast', idx: 1, min: 0, max: 2, step: 0.01 },
  { key: 'sat', label: 'Saturation', idx: 2, min: 0, max: 2, step: 0.01 },
  { key: 'warm', label: 'Temperature', idx: 3, min: -1, max: 1, step: 0.01 },
  { key: 'shadow', label: 'Shadows', idx: 4, min: -1, max: 1, step: 0.01 },
  { key: 'high', label: 'Highlights', idx: 5, min: -1, max: 1, step: 0.01 },
];

export const ColorCorrectionPanel: React.FC<ColorCorrectionPanelProps> = ({
  custom,
  onChange,
  onReset,
  onClose,
  floating = false,
}) => {
  const current = custom ?? DEFAULT_CUSTOM;

  const content = (
    <div className="space-y-2.5">
      {floating && (
        <div className="flex items-center justify-between mb-1">
          <span className="text-[14px] font-bold text-white">
            Color Correction {custom ? '(ON)' : ''}
          </span>
        </div>
      )}
      {SLIDERS.map((s) => (
        <div key={s.key} className="space-y-1">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-semibold text-white/90">{s.label}</span>
            <span className="font-mono-tabular text-[#31A8FF]">
              {fmtCorrection(s.idx, current[s.key])}
            </span>
          </div>
          <input
            type="range"
            min={s.min}
            max={s.max}
            step={s.step}
            value={current[s.key]}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              onChange({ ...current, [s.key]: val });
            }}
            className="tn-seek w-full"
            style={{ ['--seek-color' as string]: '#31A8FF' }}
          />
        </div>
      ))}

      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onReset}
          className="glass-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
        >
          Reset
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0076D6] hover:bg-[#31A8FF] transition-colors cursor-pointer"
          >
            Close
          </button>
        )}
      </div>
    </div>
  );

  if (!floating) {
    return content;
  }

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[min(94vw,440px)] rounded-2xl bg-[#12141A]/95 border border-white/15 px-4 py-3.5 shadow-2xl backdrop-blur-md">
      {content}
    </div>
  );
};
