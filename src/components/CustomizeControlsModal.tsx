import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { CONTROL_DEFS } from '../types';

interface CustomizeControlsModalProps {
  open: boolean;
  controlMap: Record<string, boolean>;
  onSave: (nextMap: Record<string, boolean>) => void;
  onClose: () => void;
}

export const CustomizeControlsModal: React.FC<CustomizeControlsModalProps> = ({
  open,
  controlMap,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const def of CONTROL_DEFS) {
      init[def.key] = controlMap[def.key] !== false;
    }
    return init;
  });

  useEffect(() => {
    if (open) {
      const next: Record<string, boolean> = {};
      for (const def of CONTROL_DEFS) {
        next[def.key] = controlMap[def.key] !== false;
      }
      setDraft(next);
    }
  }, [open, controlMap]);

  if (!open) return null;

  const groups: Array<'Top Bar' | 'Player' | 'Frame' | 'Extractor'> = [
    'Top Bar',
    'Player',
    'Frame',
    'Extractor',
  ];

  const handleToggle = (key: string) => {
    setDraft((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] max-h-[85vh] rounded-2xl bg-[#12171F] border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="text-[16px] font-bold text-white">Customize Controls</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-4">
          {groups.map((group) => (
            <div key={group}>
              <h3 className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase mb-2">
                {group}
              </h3>
              <div className="space-y-1">
                {CONTROL_DEFS.filter((d) => d.group === group).map((def) => {
                  const checked = draft[def.key] !== false;
                  return (
                    <label
                      key={def.key}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] cursor-pointer transition-colors"
                    >
                      <span className="text-[13px] text-white/90">{def.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggle(def.key)}
                        className="w-4 h-4 accent-[#31A8FF] cursor-pointer"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-white/10 bg-[#0D1219]">
          <button
            type="button"
            onClick={onClose}
            className="glass-btn px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(draft)}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#0076D6] hover:bg-[#31A8FF] transition-colors cursor-pointer"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};
