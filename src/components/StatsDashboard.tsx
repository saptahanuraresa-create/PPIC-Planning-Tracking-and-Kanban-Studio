import React from 'react';
import { ProductionOrder } from '../types';
import { isCantDeliver } from '../utils/dateHelper';
import { translate, LanguageMode } from '../utils/codex';
import { Layers, Scissors, CheckCircle2, TrendingUp, Sparkles } from 'lucide-react';

interface StatsDashboardProps {
  orders: ProductionOrder[];
  processes: string[];
  selectedMonthName?: string;
  selectedLineFilter?: string;
  langMode?: LanguageMode;
}

export default function StatsDashboard({ 
  orders, 
  processes, 
  selectedMonthName, 
  selectedLineFilter,
  langMode = 'en',
}: StatsDashboardProps) {
  const t = (key: string, defaultText?: string) => {
    const res = translate(key, langMode);
    return res !== key ? res : (defaultText || key);
  };

  // Calculations
  const activeOrders = orders.filter(o => !isCantDeliver(o));
  const totalQty = activeOrders.reduce((sum, o) => sum + o.quantity, 0);
  const totalCompleted = activeOrders.reduce((sum, o) => sum + o.completedQty, 0);
  const completionPercentage = totalQty > 0 ? Math.round((totalCompleted / totalQty) * 100) : 0;

  // Style helper for stages
  const getProcessStyle = (p: string, idx: number) => {
    const norm = p.toLowerCase();
    if (norm.includes('start')) {
      return {
        label: t('start_stage', p),
        statLabel: t('in_progress_stat', 'Sedang Diproses'),
        textColor: 'text-slate-700',
        bgBadge: 'bg-slate-100 border-slate-200/80',
        icon: <Sparkles size={18} className="stroke-[2.2]" />
      };
    } else if (norm.includes('cut')) {
      return {
        label: t('cutting', p),
        statLabel: t('active_capacity', 'Kapasitas Aktif'),
        textColor: 'text-blue-600',
        bgBadge: 'bg-blue-50 border-blue-200/80',
        icon: <Scissors size={18} className="stroke-[2.2]" />
      };
    } else if (norm.includes('sew')) {
      return {
        label: t('sewing', p),
        statLabel: t('in_sewing_loop', 'Proses Jahit'),
        textColor: 'text-orange-600',
        bgBadge: 'bg-orange-50 border-orange-200/80',
        icon: <Layers size={18} className="stroke-[2.2]" />
      };
    } else if (norm.includes('finish') || norm.includes('good') || norm.includes('complete') || norm.includes('fg')) {
      return {
        label: t('fg', p),
        statLabel: t('ready_stock', 'Stok Siap'),
        textColor: 'text-emerald-600',
        bgBadge: 'bg-emerald-50 border-emerald-200/80',
        icon: <CheckCircle2 size={18} className="stroke-[2.2]" />
      };
    } else {
      const colors = [
        { textColor: 'text-slate-600', bgBadge: 'bg-slate-50 border-slate-200' },
        { textColor: 'text-blue-600', bgBadge: 'bg-blue-50 border-blue-200' },
        { textColor: 'text-orange-600', bgBadge: 'bg-orange-50 border-orange-200' },
        { textColor: 'text-emerald-600', bgBadge: 'bg-emerald-50 border-emerald-200' }
      ];
      const style = colors[idx % colors.length];
      return {
        label: p,
        statLabel: t('in_progress_stat', 'Sedang Diproses'),
        textColor: style.textColor,
        bgBadge: style.bgBadge,
        icon: <Sparkles size={18} className="stroke-[2.2]" />
      };
    }
  };

  return (
    <div id="stats-dashboard" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6 animate-fade-in">
      {/* Target Progress Card (Global) */}
      <div id="metric-target-progress" className="bg-white rounded-2xl border border-slate-200/80 p-4 xl:p-5 shadow-xs flex flex-col justify-between transition-all hover:shadow-2xs hover:border-slate-300">
        <div className="flex items-center justify-between">
          <div className="flex-1 min-w-0 pr-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1 truncate">
              {selectedMonthName ? `${selectedMonthName} ${t('month_completion', 'Penyelesaian')}` : t('global_completion', 'Penyelesaian Global')}
              {selectedLineFilter && selectedLineFilter !== 'All' && (
                <span className="ml-2 px-1.5 py-0.5 bg-indigo-50 text-indigo-600 rounded text-[9px] font-black uppercase tracking-wider border border-indigo-150 inline-block align-middle">
                  {selectedLineFilter}
                </span>
              )}
            </span>
            <span className="text-2xl font-extrabold text-slate-900 tracking-tight block truncate">
              {totalCompleted.toLocaleString()} <span className="text-xs font-medium text-slate-400">/ {totalQty.toLocaleString()} units</span>
            </span>
          </div>
          <div className="h-10 w-10 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600 border border-indigo-100 shrink-0">
            <TrendingUp size={18} className="stroke-[2.2]" />
          </div>
        </div>
        
        <div className="mt-4">
          <div className="flex justify-between text-[11px] text-slate-500 font-bold mb-1.5">
            <span>{t('overall_progress', 'Progres Keseluruhan')}</span>
            <span className="text-indigo-600 font-extrabold">{completionPercentage}%</span>
          </div>
          <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden p-0.5">
            <div 
              className="bg-indigo-600 h-full rounded-full transition-all duration-500 ease-out" 
              style={{ width: `${completionPercentage}%` }}
            />
          </div>
        </div>
      </div>

      {/* Dynamic Process Stages Cards */}
      {processes.map((proc, index) => {
        const stageOrders = orders.filter(o => o.status === proc && !isCantDeliver(o));
        const count = stageOrders.length;
        const totalStageQty = stageOrders.reduce((sum, o) => sum + o.quantity, 0);
        const style = getProcessStyle(proc, index);

        return (
          <div 
            key={proc} 
            id={`metric-stage-${proc.toLowerCase().replace(/\s+/g, '-')}`}
            className="bg-white rounded-2xl border border-slate-200/80 p-4 xl:p-5 shadow-xs flex flex-col justify-between transition-all hover:shadow-2xs hover:border-slate-300"
          >
            <div className="flex items-start justify-between">
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate max-w-[180px]">{style.label}</span>
                <span className="text-2xl font-extrabold text-slate-900 tracking-tight">
                  {count} <span className="text-xs font-semibold text-slate-400">{count === 1 ? 'Batch' : 'Batches'}</span>
                </span>
              </div>
              <div className={`h-10 w-10 rounded-xl ${style.bgBadge} flex items-center justify-center ${style.textColor}`}>
                {style.icon}
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
              <span className="text-slate-500 font-medium">{style.statLabel}</span>
              <span className={`${style.textColor} font-bold ${style.bgBadge.split(' ')[0]} px-2 py-0.5 rounded-md border border-slate-150`}>
                {totalStageQty.toLocaleString()} units
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
