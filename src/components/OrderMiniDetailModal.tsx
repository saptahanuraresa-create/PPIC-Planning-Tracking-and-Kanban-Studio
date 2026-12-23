import React from 'react';
import { Info, X, Palette, Scissors, Activity, PackageCheck, Check, Clock, Calendar, LayoutGrid, Pencil, Layers, ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { ProductionOrder, OvertimeConfigsMap, ModelCatalogueItem } from '../types';
import { calculateStageDueDates, getActualDateFromHistory } from '../utils/dateHelper';
import { toUpperCase } from '../utils/textHelper';
import { getPantoneColor } from '../utils/pantoneHelper';
import {
  matchModelForOrder,
  calculateTotalBOMCost,
  normalizeBOMItem,
  getBOMCategoryMeta,
} from '../utils/bomHelper';
import { isCmtOrder } from '../utils/modelHelper';
import ColorDetailModal from './ColorDetailModal';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface OrderMiniDetailModalProps {
  order: ProductionOrder | null;
  onClose: () => void;
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
  modelLeadTimes?: Record<string, any>;
  modelCatalogue?: ModelCatalogueItem[];
  onJumpToKanban?: (order: ProductionOrder) => void;
  onEditOrder?: (order: ProductionOrder) => void;
  onDeleteOrder?: (orderId: string) => void;
}

// Format YYYY-MM-DD or ISO date string to "30 Jul 2026"
function formatDateDisplay(dateStr?: string | null): string {
  if (!dateStr) return '-';
  try {
    const cleanStr = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr.trim();
    const parts = cleanStr.split('-');
    if (parts.length === 3) {
      const year = Number(parts[0]);
      const month = Number(parts[1]);
      const day = Number(parts[2]);
      if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
        const date = new Date(year, month - 1, day);
        return date.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        });
      }
    }
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    }
  } catch (e) {
    console.error(e);
  }
  return dateStr;
}

// Standard string date normalizer YYYY-MM-DD
function normalizeDateStr(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  if (dateStr.includes('T')) return dateStr.split('T')[0];
  return dateStr.trim();
}

export default function OrderMiniDetailModal({
  order,
  onClose,
  offDays = [],
  ovtDays = [],
  ovtConfigs,
  modelLeadTimes,
  modelCatalogue = [],
  onJumpToKanban,
  onEditOrder,
  onDeleteOrder
}: OrderMiniDetailModalProps) {
  const [hoveredColor, setHoveredColor] = React.useState<string | null>(null);
  const [selectedDetailColor, setSelectedDetailColor] = React.useState<string | null>(null);
  const [showPOBom, setShowPOBom] = React.useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = React.useState<boolean>(false);

  React.useEffect(() => {
    setConfirmDelete(false);
  }, [order?.id]);

  if (!order) return null;

  const isCmt = isCmtOrder(order, modelLeadTimes, modelCatalogue);

  const matchedModel = matchModelForOrder(order, modelCatalogue);
  const matchedBomItems = !isCmt && Array.isArray(matchedModel?.bom) && matchedModel.bom.length > 0
    ? matchedModel.bom.map(normalizeBOMItem)
    : [];
  const unitBomCost = matchedBomItems.length > 0 ? calculateTotalBOMCost(matchedBomItems) : 0;
  const poQty = Math.max(0, Number(order.quantity) || 0);
  const totalOrderBomCost = Math.round(unitBomCost * poQty);

  // Resolve garment colors:
  // RULE: Each PO even when same model often has different production run colors.
  // Color info on mini information is strictly sourced from Kanban (order.color), NOT from model catalogue.
  const rawColorStr = (order.color && order.color.trim())
    ? order.color.trim()
    : '';

  const colorList = rawColorStr
    ? rawColorStr.split(',').map(s => s.trim()).filter(Boolean)
    : [];

  // Calculate planned schedule dates
  const stageDates = calculateStageDueDates(
    order.dueDate,
    offDays,
    ovtDays,
    order.styleCode,
    modelLeadTimes,
    ovtConfigs
  );

  const planCut = isCmt ? null : normalizeDateStr(order.cuttingDueDate || stageDates.cuttingDueDate);
  const planSew = normalizeDateStr(order.sewingDueDate || stageDates.sewingDueDate);
  const planFG = normalizeDateStr(order.dueDate);

  // Get actual dates (never resolve cutting dates for pure CMT buyer-cut orders)
  const rawActualCut = isCmt ? null : (order.actualCuttingStart || getActualDateFromHistory(order, 'cutting'));
  const rawActualSew = order.actualSewingStart || getActualDateFromHistory(order, 'sewing');
  const rawActualFG = order.actualFGFinishDate || getActualDateFromHistory(order, 'fg');

  const actualCut = normalizeDateStr(rawActualCut);
  const actualSew = normalizeDateStr(rawActualSew);
  const actualFG = normalizeDateStr(rawActualFG);

  // Determine stage progress states: completed, active, or scheduled
  const lowerStatus = (order.status || '').toLowerCase();
  const isDeliveredOrComplete = lowerStatus.includes('deliver') || lowerStatus.includes('complete');

  // Cutting stage state (skipped for pure CMT orders)
  let cutState: 'completed' | 'active' | 'scheduled' = 'scheduled';
  if (!isCmt) {
    if (actualCut || actualSew || actualFG || isDeliveredOrComplete || lowerStatus.includes('sew') || lowerStatus.includes('fg')) {
      cutState = (actualSew || actualFG || isDeliveredOrComplete || lowerStatus.includes('sew') || lowerStatus.includes('fg'))
        ? 'completed'
        : 'active';
    } else if (lowerStatus.includes('cut')) {
      cutState = 'active';
    }
  }

  // Sewing stage state
  let sewState: 'completed' | 'active' | 'scheduled' = 'scheduled';
  if (actualSew || actualFG || isDeliveredOrComplete || lowerStatus.includes('fg')) {
    sewState = (actualFG || isDeliveredOrComplete || lowerStatus.includes('fg'))
      ? 'completed'
      : 'active';
  } else if (lowerStatus.includes('sew')) {
    sewState = 'active';
  }

  // Finished Goods stage state
  let fgState: 'completed' | 'active' | 'scheduled' = 'scheduled';
  if (actualFG || isDeliveredOrComplete) {
    fgState = 'completed';
  } else if (sewState === 'completed' || lowerStatus.includes('fg')) {
    fgState = 'active';
  }

  const getPerformanceBadge = (planDate?: string | null, actDate?: string | null) => {
    if (!planDate) return null;
    if (!actDate) {
      const todayStr = new Date().toISOString().split('T')[0];
      if (planDate < todayStr) {
        const p = new Date(planDate).getTime();
        const t = new Date(todayStr).getTime();
        const diffDays = Math.max(1, Math.round((t - p) / (1000 * 60 * 60 * 24)));
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
            {diffDays}D OVERDUE
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider bg-slate-50 text-slate-500 border border-slate-200">
          <Clock size={10} className="text-slate-400" />
          ON TRACK
        </span>
      );
    }

    const p = new Date(planDate).getTime();
    const a = new Date(actDate).getTime();
    const diffDays = Math.round((a - p) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-200">
          <span>⚡</span>
          EARLY ({Math.abs(diffDays)}D)
        </span>
      );
    }
    if (diffDays > 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
          <span>⚠️</span>
          +{diffDays}D DELAY
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
        <Check size={10} className="text-emerald-600 stroke-[3]" />
        ON TIME
      </span>
    );
  };

  useEscapeKey(onClose, true);

  return (
    <div 
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[92vh] overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-6 pb-4 flex items-start justify-between border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0 shadow-2xs">
              <Info size={22} className="stroke-[2.2]" />
            </div>
            <div>
              <span className="block text-[9.5px] font-black uppercase tracking-widest text-indigo-600">
                PRODUCTION ORDER INFO
              </span>
              <h2 className="text-xl font-black text-slate-850 tracking-tight">
                PO #{toUpperCase(order.orderNumber)}
              </h2>
              <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                <p className="text-xs font-semibold text-slate-500">
                  {order.styleCode || 'Unknown Style'} {order.customer ? `• ${order.customer}` : ''}
                </p>
                {isCmt && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-sky-50 text-sky-700 border border-sky-200">
                    CMT · Buyer Cut (Sew &amp; FG)
                  </span>
                )}
                {colorList.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap mt-1">
                    {colorList.map((c, i) => {
                      const p = getPantoneColor(c);
                      const swatchHex = p?.hex || '#94A3B8';
                      return (
                        <button
                          key={i} 
                          type="button"
                          onClick={() => setSelectedDetailColor(c)}
                          className="inline-flex items-center space-x-1.5 px-2 py-0.5 rounded-lg text-[9.5px] font-extrabold uppercase font-mono bg-purple-50 hover:bg-purple-100 hover:scale-102 text-purple-900 border border-purple-200 shadow-3xs transition-all cursor-pointer"
                          title={`Click to open full color details for "${c}"`}
                        >
                          <span 
                            className="h-2 w-2 rounded-full border border-black/15 shrink-0 shadow-2xs" 
                            style={{ backgroundColor: swatchHex }}
                          />
                          <span>{c}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-slate-200 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1 min-h-0">
          {/* Top Summary Card */}
          <div className="p-4 rounded-2xl border border-slate-200/90 bg-slate-50/50 grid grid-cols-2 gap-y-3 gap-x-4">
            <div>
              <span className="block text-[9px] font-black uppercase text-slate-400 tracking-wider">TARGET QTY</span>
              <span className="text-base font-black text-slate-850 font-mono">
                {(order.quantity || 0).toLocaleString()} <span className="text-xs font-bold text-slate-500">pcs</span>
              </span>
            </div>
            <div>
              <span className="block text-[9px] font-black uppercase text-slate-400 tracking-wider">COMPLETED QTY</span>
              <span className="text-base font-black text-emerald-600 font-mono">
                {(order.completedQty || 0).toLocaleString()} <span className="text-xs font-bold text-slate-500">pcs</span>
              </span>
            </div>
            <div>
              <span className="block text-[9px] font-black uppercase text-slate-400 tracking-wider">STATUS</span>
              <span className="text-sm font-bold text-slate-850">
                {order.status || 'Active'}
              </span>
            </div>
            <div>
              <span className="block text-[9px] font-black uppercase text-slate-400 tracking-wider">PRODUCTION LINE</span>
              <span className="text-sm font-bold text-slate-850">
                {order.line || 'Line 1'}
              </span>
            </div>
            {colorList.length > 0 ? (
              <div className="col-span-2 pt-2.5 border-t border-slate-200/80">
                <div className="flex items-center justify-between mb-2">
                  <button
                    type="button"
                    onClick={() => colorList.length > 0 && setSelectedDetailColor(hoveredColor || colorList[0])}
                    className="flex items-center gap-1.5 text-[9.5px] font-black uppercase text-purple-800 tracking-wider cursor-pointer hover:text-purple-950 transition-colors"
                    title="Click to open color details"
                  >
                    <Palette size={11} className="text-purple-600" />
                    <span>COLOR ({colorList.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => colorList.length > 0 && setSelectedDetailColor(hoveredColor || colorList[0])}
                    className="text-[10px] font-bold text-slate-600 bg-purple-50 hover:bg-purple-100 px-2 py-0.5 rounded-md border border-purple-200/80 cursor-pointer transition-colors"
                    title="Click to open color details"
                  >
                    {hoveredColor ? (
                      <span className="text-purple-900 font-black">{hoveredColor} (Click to inspect)</span>
                    ) : (
                      <span className="text-slate-500 font-semibold italic">Click or hover cell to inspect</span>
                    )}
                  </button>
                </div>

                {/* Color Table Grid with exact column count matching color count */}
                <div className="rounded-xl border border-slate-300 shadow-2xs relative">
                  <div 
                    className="grid gap-px bg-slate-300 rounded-xl overflow-visible"
                    style={{ 
                      gridTemplateColumns: `repeat(${colorList.length}, minmax(0, 1fr))` 
                    }}
                  >
                    {colorList.map((c, i) => {
                      const pantone = getPantoneColor(c);
                      const swatchHex = pantone?.hex || '#94A3B8';
                      const isFirst = i === 0;
                      const isLast = i === colorList.length - 1;

                      const isHovered = hoveredColor === c;

                      return (
                        <div
                          key={i}
                          onClick={() => setSelectedDetailColor(c)}
                          onMouseEnter={() => setHoveredColor(c)}
                          onMouseLeave={() => setHoveredColor(null)}
                          className={`group relative h-12 transition-all flex items-center justify-center cursor-pointer select-none hover:brightness-105 hover:z-30 active:scale-95 ${
                            isFirst ? 'rounded-l-xl' : ''
                          } ${
                            isLast ? 'rounded-r-xl' : ''
                          }`}
                          style={{ backgroundColor: swatchHex }}
                          title={`Click to open full color details for "${c}"`}
                        >
                          {/* Floating Tooltip: Full Color Name ONLY */}
                          <div 
                            className={`pointer-events-none absolute bottom-full mb-2 z-50 transition-all duration-150 flex flex-col items-center whitespace-nowrap ${
                              isHovered 
                                ? 'opacity-100 scale-100' 
                                : 'opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100'
                            } ${
                              isLast 
                                ? 'right-0 items-end' 
                                : isFirst 
                                  ? 'left-0 items-start' 
                                  : 'left-1/2 -translate-x-1/2 items-center'
                            }`}
                          >
                            <div className="px-3 py-1.5 rounded-xl bg-slate-900/95 text-white text-xs font-black tracking-tight shadow-2xl border border-white/20 drop-shadow-md flex items-center gap-1.5">
                              <span 
                                className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0" 
                                style={{ backgroundColor: swatchHex }}
                              />
                              <span>{c}</span>
                            </div>
                            <div 
                              className={`w-2 h-2 bg-slate-900 rotate-45 -mt-1 border-r border-b border-white/20 ${
                                isLast ? 'mr-4' : isFirst ? 'ml-4' : ''
                              }`} 
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <span className="block text-[9px] font-black uppercase text-slate-400 tracking-wider">COLOR</span>
                <span className="text-sm font-semibold text-slate-400 italic">
                  -
                </span>
              </div>
            )}
          </div>

          {/* VISUAL STAGE TIMELINE & STEPPER */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">
                STAGE SCHEDULE & PIPELINE
              </span>
              <span className={`text-[9.5px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider border ${
                fgState === 'completed'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : sewState === 'active'
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : !isCmt && cutState === 'active'
                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}>
                {fgState === 'completed' 
                  ? 'All Stages Complete' 
                  : sewState === 'active' 
                    ? 'Sewing In Progress' 
                    : !isCmt && cutState === 'active' 
                      ? 'Cutting In Progress' 
                      : isCmt
                        ? 'Waiting Panels (CMT)'
                        : 'Scheduled'}
              </span>
            </div>

            {/* Visual Horizontal Stepper Track */}
            <div className="p-4 rounded-2xl bg-gradient-to-b from-slate-50/80 via-white to-slate-50/40 border border-slate-200 shadow-2xs">
              {isCmt && (
                <div className="mb-3 px-2.5 py-1.5 rounded-xl bg-sky-50/80 border border-sky-200/80 text-[10px] font-bold text-sky-800 flex items-center justify-between gap-2">
                  <span>Pure CMT Workflow: Buyer-supplied pre-cut panels</span>
                  <span className="text-[9px] font-black uppercase tracking-wider text-sky-600 shrink-0">Cutting Skipped</span>
                </div>
              )}
              <div className="relative">
                {/* Connecting Track behind circles */}
                <div className={`absolute top-4 ${isCmt ? 'left-14 right-14' : 'left-7 right-7'} h-1 bg-slate-200 z-0 -translate-y-1/2 rounded-full overflow-hidden`}>
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{
                      width: isCmt
                        ? (fgState === 'completed' ? '100%' : sewState === 'completed' ? '50%' : '0%')
                        : (fgState === 'completed'
                            ? '100%'
                            : sewState === 'completed'
                              ? '66%'
                              : cutState === 'completed'
                                ? '33%'
                                : '0%')
                    }}
                  />
                </div>

                {/* Step Nodes (2 nodes for CMT, 3 nodes for Standard) */}
                <div className={`relative z-10 grid ${isCmt ? 'grid-cols-2' : 'grid-cols-3'} gap-2`}>
                  {/* Step 1: Cutting (hidden for pure CMT) */}
                  {!isCmt && (
                    <div className="flex flex-col items-center text-center">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                        cutState === 'completed'
                          ? 'bg-emerald-500 text-white shadow-xs ring-4 ring-emerald-50'
                          : cutState === 'active'
                            ? 'bg-indigo-600 text-white ring-4 ring-indigo-100 shadow-xs animate-pulse'
                            : 'bg-white border-2 border-slate-300 text-slate-400'
                      }`}>
                        {cutState === 'completed' ? (
                          <Check size={16} className="stroke-[3]" />
                        ) : (
                          <Scissors size={14} className={cutState === 'active' ? 'stroke-[2.5]' : ''} />
                        )}
                      </div>
                      <span className="mt-1.5 text-[11px] font-black text-slate-850 tracking-tight">
                        Cutting
                      </span>
                      <span className={`text-[8.5px] font-extrabold uppercase tracking-wider ${
                        cutState === 'completed'
                          ? 'text-emerald-600'
                          : cutState === 'active'
                            ? 'text-indigo-600'
                            : 'text-slate-400'
                      }`}>
                        {cutState === 'completed' ? 'Done' : cutState === 'active' ? 'Active' : 'Pending'}
                      </span>
                      <span className="text-[10px] font-bold text-slate-500 mt-0.5 tabular-nums">
                        {actualCut ? formatDateDisplay(actualCut) : formatDateDisplay(planCut)}
                      </span>
                    </div>
                  )}

                  {/* Step 2: Sewing */}
                  <div className="flex flex-col items-center text-center">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                      sewState === 'completed'
                        ? 'bg-emerald-500 text-white shadow-xs ring-4 ring-emerald-50'
                        : sewState === 'active'
                          ? 'bg-indigo-600 text-white ring-4 ring-indigo-100 shadow-xs animate-pulse'
                          : 'bg-white border-2 border-slate-300 text-slate-400'
                    }`}>
                      {sewState === 'completed' ? (
                        <Check size={16} className="stroke-[3]" />
                      ) : (
                        <Activity size={14} className={sewState === 'active' ? 'stroke-[2.5]' : ''} />
                      )}
                    </div>
                    <span className="mt-1.5 text-[11px] font-black text-slate-850 tracking-tight">
                      Sewing
                    </span>
                    <span className={`text-[8.5px] font-extrabold uppercase tracking-wider ${
                      sewState === 'completed'
                        ? 'text-emerald-600'
                        : sewState === 'active'
                          ? 'text-indigo-600'
                          : 'text-slate-400'
                    }`}>
                      {sewState === 'completed' ? 'Done' : sewState === 'active' ? 'Active' : 'Pending'}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 mt-0.5 tabular-nums">
                      {actualSew ? formatDateDisplay(actualSew) : formatDateDisplay(planSew)}
                    </span>
                  </div>

                  {/* Step 3: Finished Goods */}
                  <div className="flex flex-col items-center text-center">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                      fgState === 'completed'
                        ? 'bg-emerald-500 text-white shadow-xs ring-4 ring-emerald-50'
                        : fgState === 'active'
                          ? 'bg-indigo-600 text-white ring-4 ring-indigo-100 shadow-xs animate-pulse'
                          : 'bg-white border-2 border-slate-300 text-slate-400'
                    }`}>
                      {fgState === 'completed' ? (
                        <Check size={16} className="stroke-[3]" />
                      ) : (
                        <PackageCheck size={14} className={fgState === 'active' ? 'stroke-[2.5]' : ''} />
                      )}
                    </div>
                    <span className="mt-1.5 text-[11px] font-black text-slate-850 tracking-tight">
                      Finished Goods
                    </span>
                    <span className={`text-[8.5px] font-extrabold uppercase tracking-wider ${
                      fgState === 'completed'
                        ? 'text-emerald-600'
                        : fgState === 'active'
                          ? 'text-indigo-600'
                          : 'text-slate-400'
                    }`}>
                      {fgState === 'completed' ? 'Done' : fgState === 'active' ? 'Active' : 'Pending'}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 mt-0.5 tabular-nums">
                      {actualFG ? formatDateDisplay(actualFG) : (order.fgEtaDate ? formatDateDisplay(order.fgEtaDate) : formatDateDisplay(planFG))}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* DETAILED STAGE COMPARISON CARDS */}
            <div className="space-y-2.5">
              {/* CUTTING STAGE CARD (Skipped for Pure CMT buyer-cut orders) */}
              {!isCmt && (
                <div className={`p-3.5 rounded-2xl border bg-white shadow-2xs space-y-2 transition-all ${
                  cutState === 'completed'
                    ? 'border-slate-200 border-l-4 border-l-emerald-500'
                    : cutState === 'active'
                      ? 'border-indigo-200 border-l-4 border-l-indigo-600 bg-indigo-50/20'
                      : 'border-slate-200 border-l-4 border-l-slate-300'
                }`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs ${
                        cutState === 'completed' ? 'bg-emerald-50 text-emerald-700' : cutState === 'active' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'
                      }`}>
                        ✂️
                      </div>
                      <span className="text-xs font-black text-slate-850 uppercase tracking-tight">
                        CUTTING STAGE
                      </span>
                      <span className={`text-[8.5px] font-black uppercase px-1.5 py-0.5 rounded tracking-wider ${
                        cutState === 'completed'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : cutState === 'active'
                            ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}>
                        {cutState === 'completed' ? 'COMPLETED' : cutState === 'active' ? 'IN PROGRESS' : 'SCHEDULED'}
                      </span>
                    </div>
                    {getPerformanceBadge(planCut, actualCut)}
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                    <div className="flex items-start gap-1.5">
                      <Calendar size={13} className="text-slate-400 mt-0.5 shrink-0" />
                      <div>
                        <span className="block text-[8.5px] font-black uppercase text-slate-400 tracking-wider">PLANNED START</span>
                        <span className="text-xs font-black text-slate-850 tabular-nums">
                          {formatDateDisplay(planCut)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-start gap-1.5">
                      <Clock size={13} className="text-slate-400 mt-0.5 shrink-0" />
                      <div>
                        <span className="block text-[8.5px] font-black uppercase text-slate-400 tracking-wider">ACTUAL START</span>
                        <span className={`text-xs font-black tabular-nums ${actualCut ? 'text-slate-850' : 'text-slate-400 font-normal italic'}`}>
                          {actualCut ? formatDateDisplay(actualCut) : 'Pending'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* SEWING STAGE CARD */}
              <div className={`p-3.5 rounded-2xl border bg-white shadow-2xs space-y-2 transition-all ${
                sewState === 'completed'
                  ? 'border-slate-200 border-l-4 border-l-emerald-500'
                  : sewState === 'active'
                    ? 'border-indigo-200 border-l-4 border-l-indigo-600 bg-indigo-50/20'
                    : 'border-slate-200 border-l-4 border-l-slate-300'
              }`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs ${
                      sewState === 'completed' ? 'bg-emerald-50 text-emerald-700' : sewState === 'active' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'
                    }`}>
                      🪡
                    </div>
                    <span className="text-xs font-black text-slate-850 uppercase tracking-tight">
                      SEWING STAGE
                    </span>
                    <span className={`text-[8.5px] font-black uppercase px-1.5 py-0.5 rounded tracking-wider ${
                      sewState === 'completed'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : sewState === 'active'
                          ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                    }`}>
                      {sewState === 'completed' ? 'COMPLETED' : sewState === 'active' ? 'IN PROGRESS' : 'SCHEDULED'}
                    </span>
                  </div>
                  {getPerformanceBadge(planSew, actualSew)}
                </div>
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div className="flex items-start gap-1.5">
                    <Calendar size={13} className="text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <span className="block text-[8.5px] font-black uppercase text-slate-400 tracking-wider">PLANNED START</span>
                      <span className="text-xs font-black text-slate-850 tabular-nums">
                        {formatDateDisplay(planSew)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <Clock size={13} className="text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <span className="block text-[8.5px] font-black uppercase text-slate-400 tracking-wider">ACTUAL START</span>
                      <span className={`text-xs font-black tabular-nums ${actualSew ? 'text-slate-850' : 'text-slate-400 font-normal italic'}`}>
                        {actualSew ? formatDateDisplay(actualSew) : 'Pending'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* FINISH GOOD STAGE CARD */}
              <div className={`p-3.5 rounded-2xl border bg-white shadow-2xs space-y-2 transition-all ${
                fgState === 'completed'
                  ? 'border-slate-200 border-l-4 border-l-emerald-500'
                  : fgState === 'active'
                    ? 'border-indigo-200 border-l-4 border-l-indigo-600 bg-indigo-50/20'
                    : 'border-slate-200 border-l-4 border-l-slate-300'
              }`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs ${
                      fgState === 'completed' ? 'bg-emerald-50 text-emerald-700' : fgState === 'active' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'
                    }`}>
                      📦
                    </div>
                    <span className="text-xs font-black text-slate-850 uppercase tracking-tight">
                      FINISH GOOD STAGE
                    </span>
                    <span className={`text-[8.5px] font-black uppercase px-1.5 py-0.5 rounded tracking-wider ${
                      fgState === 'completed'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : fgState === 'active'
                          ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                    }`}>
                      {fgState === 'completed' ? 'COMPLETED' : fgState === 'active' ? 'READY / IN FG' : 'SCHEDULED'}
                    </span>
                  </div>
                  {getPerformanceBadge(planFG, actualFG)}
                </div>
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div className="flex items-start gap-1.5">
                    <Calendar size={13} className="text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <span className="block text-[8.5px] font-black uppercase text-slate-400 tracking-wider">PLANNED TARGET</span>
                      <span className="text-xs font-black text-slate-850 tabular-nums">
                        {formatDateDisplay(planFG)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <Clock size={13} className="text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <span className="block text-[8.5px] font-black uppercase text-slate-400 tracking-wider">ACTUAL FINISH</span>
                      <span className={`text-xs font-black tabular-nums ${actualFG ? 'text-slate-850' : 'text-slate-400 font-normal italic'}`}>
                        {actualFG ? formatDateDisplay(actualFG) : 'Pending'}
                      </span>
                    </div>
                  </div>
                  {order.fgEtaDate && (
                    <div className="col-span-2 pt-2.5 mt-1 border-t border-amber-200/80 bg-amber-50/70 -mx-3.5 -mb-3.5 p-3 rounded-b-2xl flex items-center justify-between">
                      <span className="text-[9px] font-black uppercase text-amber-800 tracking-wider flex items-center gap-1.5">
                        <span className="text-xs">✏️</span> FG ETA (ADMIN OVERRIDE)
                      </span>
                      <span className="font-mono font-black text-xs text-amber-900 bg-white px-2.5 py-0.5 rounded-lg border border-amber-300 shadow-2xs tabular-nums">
                        {formatDateDisplay(order.fgEtaDate)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* PO MATERIAL REQUIREMENT (BOM) SUMMARY */}
            {matchedBomItems.length > 0 && (
              <div className="rounded-2xl border border-purple-200/80 bg-purple-50/40 overflow-hidden shadow-2xs">
                <button
                  type="button"
                  onClick={() => setShowPOBom(prev => !prev)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-purple-50/80 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0">
                      <Layers size={14} className="stroke-[2.3]" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase tracking-wider text-purple-900 block">
                        Material BOM ({matchedBomItems.length} {matchedBomItems.length === 1 ? 'item' : 'items'})
                      </span>
                      <span className="text-[10.5px] font-semibold text-slate-600 block truncate">
                        Rp {unitBomCost.toLocaleString()}/pc • Total PO:{' '}
                        <strong className="font-mono text-purple-950">Rp {totalOrderBomCost.toLocaleString()}</strong>
                      </span>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[10px] font-black text-purple-700 shrink-0">
                    <span>{showPOBom ? 'Hide' : 'Breakdown'}</span>
                    {showPOBom ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </span>
                </button>

                {showPOBom && (
                  <div className="border-t border-purple-200/70 bg-white divide-y divide-slate-100 max-h-60 overflow-y-auto">
                    {matchedBomItems.map((item) => {
                      const reqQty = Number((item.consumption * poQty).toFixed(2));
                      const reqCost = Math.round((item.subtotalCost || 0) * poQty);
                      const catMeta = getBOMCategoryMeta(item.category, item.name);
                      return (
                        <div key={item.id} className="px-4 py-2 flex items-center justify-between gap-2 text-[11px]">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-bold text-slate-800 truncate">{item.name}</span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border shrink-0 ${catMeta.badgeBg} ${catMeta.badgeBorder} ${catMeta.badgeText}`}>
                                {catMeta.label}
                              </span>
                            </div>
                            <span className="text-[9.5px] text-slate-400 block mt-0.5">
                              {item.supplier ? `${item.supplier} • ` : ''}{item.consumption} {item.unit}/pc
                            </span>
                          </div>
                          <div className="text-right font-mono shrink-0">
                            <span className="font-black text-slate-900 block">
                              {reqQty.toLocaleString()} {item.unit}
                            </span>
                            <span className="text-[9.5px] text-purple-800 font-bold">
                              Rp {reqCost.toLocaleString()}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 px-6 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {onJumpToKanban && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onJumpToKanban(order);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-xs transition-colors cursor-pointer"
              >
                <LayoutGrid size={13} className="stroke-[2.5]" />
                <span>Locate on Kanban</span>
              </button>
            )}
            {onEditOrder && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditOrder(order);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold text-xs transition-colors cursor-pointer"
              >
                <Pencil size={13} className="stroke-[2.5]" />
                <span>Edit Order</span>
              </button>
            )}
            {onDeleteOrder && !order.isArchived && (
              confirmDelete ? (
                <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1.5">
                  <span className="text-[11px] font-black text-rose-700">Delete PO?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteOrder(order.id);
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] transition-colors cursor-pointer"
                  >
                    Yes, Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 font-bold text-[11px] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs transition-colors cursor-pointer"
                  title="Delete this order from production board"
                >
                  <Trash2 size={13} className="stroke-[2.5]" />
                  <span>Delete Order</span>
                </button>
              )
            )}
          </div>
          <button
            onClick={onClose}
            className="ml-auto px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs tracking-wide shadow-xs transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {/* Large Color Display and Detailed Inspection Window */}
      {selectedDetailColor && (
        <ColorDetailModal
          colorName={selectedDetailColor}
          order={order}
          onClose={() => setSelectedDetailColor(null)}
        />
      )}
    </div>
  );
}
