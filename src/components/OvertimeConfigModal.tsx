import React, { useState, useEffect } from 'react';
import { Sparkles, X, Check, Clock, Calendar, Scissors, AlertCircle, Trash2 } from 'lucide-react';
import { OvertimeDayConfig, OvertimeStage } from '../types';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface OvertimeConfigModalProps {
  isOpen: boolean;
  dateStr: string;
  currentConfig?: OvertimeDayConfig | null;
  existingConfig?: OvertimeDayConfig | null;
  isCurrentlyOvt?: boolean;
  isAlreadyOvertime?: boolean;
  onSave: (config: OvertimeDayConfig) => void;
  onRemove: (dateStr: string) => void;
  onClose: () => void;
  isReadOnly?: boolean;
}

export default function OvertimeConfigModal({
  isOpen,
  dateStr,
  currentConfig,
  existingConfig,
  isCurrentlyOvt,
  isAlreadyOvertime,
  onSave,
  onRemove,
  onClose,
  isReadOnly = false
}: OvertimeConfigModalProps) {
  const activeConfig = currentConfig || existingConfig;
  const isOvt = isCurrentlyOvt !== undefined ? isCurrentlyOvt : Boolean(isAlreadyOvertime);
  useEscapeKey(onClose, isOpen);

  const [stage, setStage] = useState<OvertimeStage>('cutting');
  const [adjustSchedule, setAdjustSchedule] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>('');

  useEffect(() => {
    if (activeConfig) {
      setStage(activeConfig.stage || 'cutting');
      setAdjustSchedule(Boolean(activeConfig.adjustSchedule));
      setNotes(activeConfig.notes || '');
    } else {
      // Default: Cutting only, unplanned improvement time (no plan adjustment)
      setStage('cutting');
      setAdjustSchedule(false);
      setNotes('');
    }
  }, [activeConfig, dateStr, isOpen]);

  if (!isOpen) return null;

  // Format date display (e.g. Saturday, Aug 29, 2026)
  const formattedDateTitle = () => {
    try {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        return d.toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        });
      }
    } catch (e) {
      console.error(e);
    }
    return dateStr;
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    onSave({
      date: dateStr,
      stage,
      adjustSchedule,
      notes: notes.trim()
    });
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div 
        className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-6 pb-4 flex items-start justify-between border-b border-slate-150 bg-gradient-to-r from-amber-50/50 to-orange-50/30 shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-600 shrink-0 shadow-2xs">
              <Sparkles size={22} className="stroke-[2.2]" />
            </div>
            <div>
              <span className="block text-[9.5px] font-black uppercase tracking-widest text-amber-600">
                OVERTIME (OVT) CONFIGURATION
              </span>
              <h2 className="text-xl font-black text-slate-850 tracking-tight">
                {formattedDateTitle()}
              </h2>
              <p className="text-xs font-semibold text-slate-500 mt-0.5">
                Configure stage coverage and schedule adjustment preferences
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body + Sticky Footer */}
        <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-6 space-y-6 overflow-y-auto flex-1 min-h-0">
          
          {/* Section 1: Overtime Coverage (Stage / Division) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700">
                1. Overtime Stage Coverage
              </label>
              <span className="text-[11px] font-semibold text-slate-400">Which division operates?</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Cutting Only */}
              <button
                type="button"
                onClick={() => setStage('cutting')}
                className={`p-3 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  stage === 'cutting'
                    ? 'bg-amber-50/80 border-amber-500 ring-2 ring-amber-400/30 text-amber-950 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700 hover:bg-slate-50/50'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-lg">✂️</span>
                  {stage === 'cutting' && (
                    <div className="w-4 h-4 rounded-full bg-amber-500 text-white flex items-center justify-center">
                      <Check size={10} strokeWidth={3.5} />
                    </div>
                  )}
                </div>
                <div>
                  <span className="block text-xs font-black">Cutting Only</span>
                  <span className="text-[10px] text-slate-500 font-medium leading-tight block mt-0.5">
                    Fabric cutting division only
                  </span>
                </div>
              </button>

              {/* Sewing Only */}
              <button
                type="button"
                onClick={() => setStage('sewing')}
                className={`p-3 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  stage === 'sewing'
                    ? 'bg-amber-50/80 border-amber-500 ring-2 ring-amber-400/30 text-amber-950 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700 hover:bg-slate-50/50'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-lg">🪡</span>
                  {stage === 'sewing' && (
                    <div className="w-4 h-4 rounded-full bg-amber-500 text-white flex items-center justify-center">
                      <Check size={10} strokeWidth={3.5} />
                    </div>
                  )}
                </div>
                <div>
                  <span className="block text-xs font-black">Sewing Only</span>
                  <span className="text-[10px] text-slate-500 font-medium leading-tight block mt-0.5">
                    Assembly & sewing lines
                  </span>
                </div>
              </button>

              {/* All Stages */}
              <button
                type="button"
                onClick={() => setStage('all')}
                className={`p-3 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  stage === 'all'
                    ? 'bg-amber-50/80 border-amber-500 ring-2 ring-amber-400/30 text-amber-950 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700 hover:bg-slate-50/50'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-lg">🏭</span>
                  {stage === 'all' && (
                    <div className="w-4 h-4 rounded-full bg-amber-500 text-white flex items-center justify-center">
                      <Check size={10} strokeWidth={3.5} />
                    </div>
                  )}
                </div>
                <div>
                  <span className="block text-xs font-black">All Stages</span>
                  <span className="text-[10px] text-slate-500 font-medium leading-tight block mt-0.5">
                    Cutting, Sewing & FG
                  </span>
                </div>
              </button>
            </div>
          </div>

          {/* Section 2: Planning & Schedule Adjustment */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700">
                2. Schedule Planning Impact
              </label>
              <span className="text-[11px] font-semibold text-slate-400">Will it change planned dates?</span>
            </div>

            <div className="space-y-2.5">
              {/* Option A: Improvement Buffer (Unplanned / No schedule adjustment) */}
              <div
                onClick={() => setAdjustSchedule(false)}
                className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 ${
                  !adjustSchedule
                    ? 'bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-400/30 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className={`w-5 h-5 rounded-full mt-0.5 shrink-0 flex items-center justify-center border ${
                  !adjustSchedule 
                    ? 'border-emerald-600 bg-emerald-600 text-white' 
                    : 'border-slate-300 bg-white'
                }`}>
                  {!adjustSchedule && <Check size={12} strokeWidth={3.5} />}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-slate-850">
                      Unplanned Improvement Time (Do NOT adjust planned schedule)
                    </span>
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                      Recommended
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed font-normal">
                    Planned due dates stay strictly on standard Mon–Fri working days. Overtime on this day acts as <strong>bonus improvement buffer</strong> to catch up or complete WIP early without setting a planned quota.
                  </p>
                </div>
              </div>

              {/* Option B: Adjust Schedule (Counts as active planned working day) */}
              <div
                onClick={() => setAdjustSchedule(true)}
                className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 ${
                  adjustSchedule
                    ? 'bg-blue-50/70 border-blue-500 ring-2 ring-blue-400/30 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className={`w-5 h-5 rounded-full mt-0.5 shrink-0 flex items-center justify-center border ${
                  adjustSchedule 
                    ? 'border-blue-600 bg-blue-600 text-white' 
                    : 'border-slate-300 bg-white'
                }`}>
                  {adjustSchedule && <Check size={12} strokeWidth={3.5} />}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-slate-850">
                      Active Planning Workday (Recalculate & pull forward schedules)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed font-normal">
                    Counts this overtime date as an official planning day for the selected stage(s), recalculating stage due dates and shifting planned production milestones.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Optional Notes */}
          <div className="space-y-1.5">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-700">
              3. Overtime Reason / Remarks (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Unplanned cutting buffer, Saturday overtime for jacket batch..."
              className="w-full px-3.5 py-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 text-slate-800 placeholder-slate-400 transition-all"
            />
          </div>

          </div>

          {/* Sticky Footer Actions */}
          <div className="px-6 py-4 border-t border-slate-150 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
            {isOvt ? (
              <button
                type="button"
                onClick={() => onRemove(dateStr)}
                disabled={isReadOnly}
                className="px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 size={14} />
                <span>Reset to Standard Day</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isReadOnly}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black tracking-wide shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Sparkles size={14} className="stroke-[2.5]" />
                <span>{isAlreadyOvertime ? 'Update Overtime' : 'Authorize Overtime'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
