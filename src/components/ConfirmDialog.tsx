import React from 'react';
import { AlertTriangle, Trash2, RotateCcw, Info, X } from 'lucide-react';
import { useEscapeKey } from '../hooks/useEscapeKey';

export type ConfirmDialogVariant = 'danger' | 'warning' | 'info';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmDialogVariant;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  onConfirm,
  onCancel
}: ConfirmDialogProps) {
  useEscapeKey(onCancel, isOpen);

  if (!isOpen) return null;

  const styleMap: Record<
    ConfirmDialogVariant,
    {
      iconBg: string;
      icon: React.ReactNode;
      confirmBtn: string;
    }
  > = {
    danger: {
      iconBg: 'bg-rose-50 border-rose-200 text-rose-600',
      icon: <Trash2 size={18} className="stroke-[2.2]" />,
      confirmBtn: 'bg-rose-600 hover:bg-rose-700 border-rose-700 text-white'
    },
    warning: {
      iconBg: 'bg-amber-50 border-amber-200 text-amber-600',
      icon: <AlertTriangle size={18} className="stroke-[2.2]" />,
      confirmBtn: 'bg-amber-600 hover:bg-amber-700 border-amber-700 text-white'
    },
    info: {
      iconBg: 'bg-indigo-50 border-indigo-200 text-indigo-600',
      icon: variant === 'info' ? <RotateCcw size={18} className="stroke-[2.2]" /> : <Info size={18} className="stroke-[2.2]" />,
      confirmBtn: 'bg-indigo-600 hover:bg-indigo-700 border-indigo-700 text-white'
    }
  };

  const styles = styleMap[variant];

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
    >
      <div
        className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 sm:p-6 flex items-start gap-4">
          <div className={`p-3 rounded-2xl border shrink-0 ${styles.iconBg}`}>
            {styles.icon}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-black text-slate-900 leading-snug">
                {title}
              </h3>
              <button
                type="button"
                onClick={onCancel}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 -mt-1 -mr-1"
                aria-label="Close confirmation dialog"
              >
                <X size={15} />
              </button>
            </div>
            <p className="text-xs font-semibold text-slate-600 leading-relaxed mt-1.5 whitespace-pre-line">
              {message}
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-extrabold transition-all cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-xl border text-xs font-extrabold transition-all cursor-pointer shadow-xs ${styles.confirmBtn}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
