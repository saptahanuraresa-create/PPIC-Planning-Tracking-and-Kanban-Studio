import React, { useState, useMemo } from 'react';
import { 
  X, 
  BookOpen, 
  Edit3, 
  Plus, 
  Scissors, 
  Layers, 
  Clock, 
  DollarSign, 
  Package, 
  Palette, 
  ScrollText, 
  CheckCircle2, 
  Tag, 
  BarChart3, 
  TrendingUp, 
  Info,
  Calendar,
  Sparkles,
  ArrowRight
} from 'lucide-react';
import { ProductionOrder, ModelCatalogueItem, ModelLeadTimesMap, OvertimeConfigsMap } from '../types';
import { getPantoneColor, isOfficialTCXCode } from '../utils/pantoneHelper';
import {
  calculateTotalBOMCost,
  getBOMCategoryMeta,
  getBOMItemSpec,
  getBOMItemSubtotal,
  getBOMItemUnitPrice,
} from '../utils/bomHelper';
import { calculateStageDueDates, isCantDeliver } from '../utils/dateHelper';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface ModelDetailModalProps {
  isOpen: boolean;
  model: ModelCatalogueItem | null;
  onClose: () => void;
  orders?: ProductionOrder[];
  modelLeadTimes?: ModelLeadTimesMap;
  onEditModel?: (model: ModelCatalogueItem) => void;
  onOpenBOM?: (model: ModelCatalogueItem) => void;
  onOpenPantoneSpec?: (model: ModelCatalogueItem) => void;
  onSelectColor?: (colorName: string, modelName: string) => void;
  onAddNewOrderWithModel?: (model: ModelCatalogueItem) => void;
  isReadOnly?: boolean;
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
}

export default function ModelDetailModal({
  isOpen,
  model,
  onClose,
  orders = [],
  modelLeadTimes = {},
  onEditModel,
  onOpenBOM,
  onOpenPantoneSpec,
  onSelectColor,
  onAddNewOrderWithModel,
  isReadOnly = false,
  offDays = [],
  ovtDays = [],
  ovtConfigs
}: ModelDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'orders' | 'bom' | 'colors'>('overview');
  const [hoveredColor, setHoveredColor] = useState<string | null>(null);

  useEscapeKey(onClose, Boolean(isOpen && model));

  const modelUpper = (model?.name || '').toUpperCase().trim();

  // Find all associated production orders matching this model
  const matchingOrders = useMemo(() => {
    if (!modelUpper) return [];
    return orders.filter(o => {
      const styleUpper = (o.styleCode || '').toUpperCase().trim();
      return styleUpper === modelUpper || styleUpper.includes(modelUpper);
    });
  }, [orders, modelUpper]);

  // Production statistics for this model
  const stats = useMemo(() => {
    let totalPlannedQty = 0;
    let totalCompletedQty = 0;
    let totalActiveOrders = 0;
    let totalCompletedOrders = 0;
    let totalValue = 0;
    const modelPrice = model?.price || 0;

    matchingOrders.forEach(o => {
      totalPlannedQty += (o.quantity || 0);
      totalCompletedQty += (o.completedQty || 0);

      const statusLower = (o.status || '').toLowerCase();
      const isFinished = statusLower === 'finish good' || statusLower.includes('finish') || statusLower.includes('complete');

      if (isFinished) {
        totalCompletedOrders++;
      } else if (!o.isMissed && !isCantDeliver(o) && !o.isArchived) {
        totalActiveOrders++;
      }

      const unitPrice = o.price || modelPrice || 0;
      totalValue += (o.completedQty || 0) * unitPrice;
    });

    const completionRate = totalPlannedQty > 0 
      ? Math.round((totalCompletedQty / totalPlannedQty) * 100) 
      : 0;

    return {
      totalOrders: matchingOrders.length,
      totalActiveOrders,
      totalCompletedOrders,
      totalPlannedQty,
      totalCompletedQty,
      completionRate,
      totalValue
    };
  }, [matchingOrders, model?.price]);

  // Colors list (from catalogue + order colors)
  const combinedColors = useMemo(() => {
    const set = new Set<string>();
    if (model?.colors) {
      model.colors.forEach(c => {
        if (c && c.trim()) set.add(c.trim());
      });
    }
    matchingOrders.forEach(o => {
      if (o.color && o.color.trim()) {
        o.color.split(',').forEach(c => {
          if (c && c.trim()) set.add(c.trim());
        });
      }
    });
    return Array.from(set);
  }, [model?.colors, matchingOrders]);

  // BOM cost
  const bomCost = useMemo(() => {
    return calculateTotalBOMCost(model?.bom || []);
  }, [model?.bom]);

  if (!isOpen || !model) return null;

  // Effective tags
  const leadTimeTags = modelLeadTimes[modelUpper]?.tags;
  const effectiveTags = (model.tags && model.tags.length > 0 ? model.tags : (leadTimeTags || []))
    .filter(t => (t || '').trim().toLowerCase() !== '50%');

  const cuttingLead = model.standardCuttingLeadDays ?? 3;
  const sewingLead = model.standardSewingLeadDays ?? 2;
  const totalLead = cuttingLead + sewingLead;

  // Margin calculation if price and BOM cost are present
  const unitPrice = model.price || 0;
  const unitMargin = unitPrice > 0 && bomCost > 0 ? unitPrice - bomCost : null;
  const marginPercent = unitMargin !== null && unitPrice > 0 ? Math.round((unitMargin / unitPrice) * 100) : null;

  return (
    <div 
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        className="bg-white w-full max-w-4xl max-h-[92vh] rounded-3xl shadow-2xl border border-slate-200/90 flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="bg-gradient-to-r from-purple-900 via-indigo-900 to-slate-900 p-5 sm:p-6 text-white relative shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start space-x-3.5 min-w-0">
              <div className="w-13 h-13 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-white font-mono font-black text-2xl shrink-0 shadow-inner">
                {model.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white truncate">
                    {model.name}
                  </h2>
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-white/15 text-purple-200 border border-white/10">
                    ID: {model.id}
                  </span>
                </div>

                {/* Subtitle & Model Tags */}
                <div className="flex items-center gap-2 flex-wrap text-xs text-purple-200/80">
                  <span>Master Model Specification</span>
                  {effectiveTags.length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-white/30">•</span>
                      {effectiveTags.map(t => {
                        const tLower = t.toLowerCase();
                        let badgeStyle = 'bg-white/10 text-white border-white/20';
                        if (tLower.includes('bordir')) badgeStyle = 'bg-violet-400/20 text-violet-200 border-violet-400/30';
                        else if (tLower.includes('payet')) badgeStyle = 'bg-amber-400/20 text-amber-200 border-amber-400/30';
                        return (
                          <span key={t} className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider border ${badgeStyle}`}>
                            {t}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Top Right Action & Close */}
            <div className="flex items-center space-x-2 shrink-0">
              {onEditModel && !isReadOnly && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditModel(model);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-all flex items-center space-x-1.5 border border-white/20 cursor-pointer shadow-3xs"
                  title="Edit this model's catalogue specifications"
                >
                  <Edit3 size={13} className="stroke-[2.5]" />
                  <span className="hidden sm:inline">Edit Model</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center transition-all cursor-pointer"
                title="Close (Esc)"
              >
                <X size={18} className="stroke-[2.5]" />
              </button>
            </div>
          </div>

          {/* Sub Navigation Tabs */}
          <div className="flex items-center space-x-1.5 mt-5 -mb-2 overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`px-3.5 py-1.5 rounded-t-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
                activeTab === 'overview'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-purple-200 hover:text-white hover:bg-white/10'
              }`}
            >
              <Info size={13} className="stroke-[2.5]" />
              <span>Overview</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`px-3.5 py-1.5 rounded-t-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
                activeTab === 'orders'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-purple-200 hover:text-white hover:bg-white/10'
              }`}
            >
              <BarChart3 size={13} className="stroke-[2.5]" />
              <span>Orders ({matchingOrders.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bom')}
              className={`px-3.5 py-1.5 rounded-t-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
                activeTab === 'bom'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-purple-200 hover:text-white hover:bg-white/10'
              }`}
            >
              <ScrollText size={13} className="stroke-[2.5]" />
              <span>Bill of Materials ({model.bom?.length || 0})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('colors')}
              className={`px-3.5 py-1.5 rounded-t-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
                activeTab === 'colors'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-purple-200 hover:text-white hover:bg-white/10'
              }`}
            >
              <Palette size={13} className="stroke-[2.5]" />
              <span>Pantone Colors ({combinedColors.length})</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-6">
          {activeTab === 'overview' && (
            <>
              {/* Primary Metric KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
                {/* Target Qty */}
                <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700">Target Qty</span>
                    <Package size={14} className="text-emerald-600" />
                  </div>
                  <div className="flex items-baseline space-x-1">
                    <span className="text-xl sm:text-2xl font-black text-emerald-950 font-mono tabular-nums">
                      {model.targetQty.toLocaleString()}
                    </span>
                    <span className="text-xs font-bold text-emerald-700">pcs</span>
                  </div>
                  <span className="text-[10px] text-emerald-600 block mt-1">Standard batch quota</span>
                </div>

                {/* Unit Price */}
                <div className="bg-amber-50/60 border border-amber-200/80 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-700">Unit Price</span>
                    <DollarSign size={14} className="text-amber-600" />
                  </div>
                  <div className="flex items-baseline space-x-1">
                    <span className="text-lg sm:text-xl font-black text-amber-950 font-mono tabular-nums">
                      {model.price && model.price > 0 ? `Rp ${model.price.toLocaleString()}` : '—'}
                    </span>
                  </div>
                  <span className="text-[10px] text-amber-600 block mt-1">Base selling price</span>
                </div>

                {/* Manufacturing Lead Time */}
                <div className="bg-blue-50/60 border border-blue-200/80 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-blue-700">Total Lead</span>
                    <Clock size={14} className="text-blue-600" />
                  </div>
                  <div className="flex items-baseline space-x-1">
                    <span className="text-xl sm:text-2xl font-black text-blue-950 font-mono tabular-nums">
                      {totalLead}
                    </span>
                    <span className="text-xs font-bold text-blue-700">working days</span>
                  </div>
                  <span className="text-[10px] text-blue-600 block mt-1">
                    Cut {cuttingLead}d + Sew {sewingLead}d
                  </span>
                </div>

                {/* BOM Cost & Margin */}
                <div className="bg-purple-50/60 border border-purple-200/80 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-purple-700">BOM Cost</span>
                    <ScrollText size={14} className="text-purple-600" />
                  </div>
                  <div className="flex items-baseline space-x-1">
                    <span className="text-lg sm:text-xl font-black text-purple-950 font-mono tabular-nums">
                      {bomCost > 0 ? `Rp ${bomCost.toLocaleString()}` : '—'}
                    </span>
                  </div>
                  <span className="text-[10px] text-purple-700 block mt-1 font-semibold">
                    {unitMargin !== null && marginPercent !== null
                      ? `Margin: Rp ${unitMargin.toLocaleString()} (${marginPercent}%)`
                      : `${model.bom?.length || 0} materials`}
                  </span>
                </div>
              </div>

              {/* Manufacturing Standards & Lead Times Breakdown */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4.5 space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center space-x-2">
                  <Layers size={14} className="text-purple-600" />
                  <span>Production Lead Time Standards</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-white p-3 rounded-xl border border-slate-200/80 flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700 font-bold">
                        <Scissors size={14} />
                      </div>
                      <div>
                        <span className="font-bold text-slate-800 block">Cutting Stage</span>
                        <span className="text-[10.5px] text-slate-500">Fabric spreading & pattern cut</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-black text-sm text-blue-900">{cuttingLead} days</span>
                      <span className="block text-[9.5px] text-slate-400">before sewing</span>
                    </div>
                  </div>

                  <div className="bg-white p-3 rounded-xl border border-slate-200/80 flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <div className="w-8 h-8 rounded-lg bg-orange-50 border border-orange-100 flex items-center justify-center text-orange-700 font-bold">
                        <Layers size={14} />
                      </div>
                      <div>
                        <span className="font-bold text-slate-800 block">Sewing Stage</span>
                        <span className="text-[10.5px] text-slate-500">Assembly, stitching & quality check</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-black text-sm text-orange-900">{sewingLead} days</span>
                      <span className="block text-[9.5px] text-slate-400">before finish good</span>
                    </div>
                  </div>
                </div>

                {modelLeadTimes[modelUpper]?.notes && (
                  <div className="bg-amber-50/80 border border-amber-200/70 p-3 rounded-xl text-xs text-amber-900 flex items-start space-x-2">
                    <Info size={14} className="text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">Production Note:</span> {modelLeadTimes[modelUpper]?.notes}
                    </div>
                  </div>
                )}
              </div>

              {/* Order Pipeline & Realization Progress */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-3xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center space-x-2">
                    <TrendingUp size={16} className="text-indigo-600" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Production Pipeline & Realization
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('orders')}
                    className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center space-x-1 cursor-pointer transition-colors"
                  >
                    <span>View all {matchingOrders.length} orders</span>
                    <ArrowRight size={12} />
                  </button>
                </div>

                {/* Progress bar */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5 font-bold">
                    <span className="text-slate-600">Completion Status</span>
                    <span className="text-indigo-900 font-mono font-black">
                      {stats.totalCompletedQty.toLocaleString()} / {stats.totalPlannedQty.toLocaleString()} pcs ({stats.completionRate}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden border border-slate-200/80">
                    <div 
                      className="h-full bg-gradient-to-r from-indigo-500 to-purple-600 rounded-full transition-all duration-500"
                      style={{ width: `${Math.min(100, stats.completionRate)}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-center">
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/60">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Total Orders</span>
                    <span className="text-sm font-black text-slate-900 font-mono">{stats.totalOrders}</span>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/60">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Active in Line</span>
                    <span className="text-sm font-black text-indigo-700 font-mono">{stats.totalActiveOrders}</span>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/60">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Completed POs</span>
                    <span className="text-sm font-black text-emerald-700 font-mono">{stats.totalCompletedOrders}</span>
                  </div>
                </div>
              </div>

              {/* Garment Colors & Pantone Quick View */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5 shadow-3xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center space-x-2">
                    <Palette size={16} className="text-purple-600" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-purple-900">
                      COLOR ({combinedColors.length})
                    </h3>
                  </div>
                  <div className="flex items-center space-x-2">
                    {combinedColors.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = hoveredColor || combinedColors[0];
                          if (onSelectColor && target) onSelectColor(target, model.name);
                        }}
                        className="text-[10px] font-bold text-slate-600 bg-purple-50 hover:bg-purple-100 px-2.5 py-1 rounded-lg border border-purple-200/80 cursor-pointer transition-colors"
                        title="Click to open color details"
                      >
                        {hoveredColor ? (
                          <span className="text-purple-900 font-black">{hoveredColor} (Click to inspect)</span>
                        ) : (
                          <span className="text-slate-500 font-semibold italic">Click or hover cell to inspect</span>
                        )}
                      </button>
                    )}
                    {onOpenPantoneSpec && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPantoneSpec(model);
                        }}
                        className="text-xs font-bold text-pink-600 hover:text-pink-800 flex items-center space-x-1 cursor-pointer transition-colors"
                      >
                        <span>Full Spec Modal</span>
                        <ArrowRight size={12} />
                      </button>
                    )}
                  </div>
                </div>

                {combinedColors.length > 0 ? (
                  <div className="space-y-3">
                    {/* Big Continuous Swatch Bar matching Order Detail */}
                    <div className="rounded-xl border border-slate-300 shadow-2xs relative">
                      <div 
                        className="grid gap-px bg-slate-300 rounded-xl overflow-visible"
                        style={{ 
                          gridTemplateColumns: `repeat(${combinedColors.length}, minmax(0, 1fr))` 
                        }}
                      >
                        {combinedColors.map((c, i) => {
                          const pantone = getPantoneColor(c);
                          const swatchHex = pantone?.hex || '#94A3B8';
                          const isFirst = i === 0;
                          const isLast = i === combinedColors.length - 1;
                          const isHovered = hoveredColor === c;

                          return (
                            <div
                              key={c}
                              onClick={() => {
                                if (onSelectColor) onSelectColor(c, model.name);
                              }}
                              onMouseEnter={() => setHoveredColor(c)}
                              onMouseLeave={() => setHoveredColor(null)}
                              className={`group relative h-14 transition-all flex items-center justify-center cursor-pointer select-none hover:brightness-105 hover:z-30 active:scale-95 ${
                                isFirst ? 'rounded-l-xl' : ''
                              } ${
                                isLast ? 'rounded-r-xl' : ''
                              }`}
                              style={{ backgroundColor: swatchHex }}
                              title={`Click to open full color details for "${c}"`}
                            >
                              {/* Floating Tooltip */}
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
                                  {pantone && (
                                    <span className="text-[10px] text-slate-300 font-mono font-medium">
                                      ({pantone.code})
                                    </span>
                                  )}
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

                    {/* Enlarged Color Badges with prominent swatches & Pantone codes */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {combinedColors.map(col => {
                        const pantone = getPantoneColor(col);
                        const hasOfficial = isOfficialTCXCode(pantone?.code);
                        return (
                          <button
                            key={col}
                            type="button"
                            onClick={() => {
                              if (onSelectColor) {
                                onSelectColor(col, model.name);
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-50 hover:bg-purple-50 text-slate-800 hover:text-purple-900 border border-slate-200 hover:border-purple-200 transition-all flex items-center space-x-2.5 cursor-pointer shadow-3xs hover:scale-[1.02]"
                            title={hasOfficial ? `Pantone: ${pantone!.code} (${pantone!.name}) • Click for deep color view` : `Color: ${col} • Click for details`}
                          >
                            <span 
                              className="w-5 h-5 rounded-lg border border-black/15 shadow-3xs shrink-0"
                              style={{ backgroundColor: pantone ? pantone.hex : '#94a3b8' }}
                            />
                            <span className="font-semibold">{col}</span>
                            {pantone && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white text-slate-600 border border-slate-200/80 font-bold">
                                {pantone.code}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">No colors assigned yet to this model.</p>
                )}
              </div>
            </>
          )}

          {activeTab === 'orders' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    Production Orders for {model.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Showing all {matchingOrders.length} production orders matching this style
                  </p>
                </div>
                {onAddNewOrderWithModel && !isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onAddNewOrderWithModel(model);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black transition-all flex items-center space-x-1.5 cursor-pointer shadow-3xs"
                  >
                    <Plus size={13} className="stroke-[3]" />
                    <span>Create New PO</span>
                  </button>
                )}
              </div>

              {matchingOrders.length > 0 ? (
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-3xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                          <th className="py-2.5 px-3">PO Number</th>
                          <th className="py-2.5 px-3">Customer</th>
                          <th className="py-2.5 px-3">Color</th>
                          <th className="py-2.5 px-3 text-center">Line</th>
                          <th className="py-2.5 px-3 text-right">Quantity</th>
                          <th className="py-2.5 px-3 text-center">Stage Status</th>
                          <th className="py-2.5 px-3 text-right">Due Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium">
                        {matchingOrders.map((o) => {
                          const statusLower = (o.status || '').toLowerCase();
                          const isFinished = statusLower === 'finish good' || statusLower.includes('finish') || statusLower.includes('complete');
                          const isSewing = statusLower.includes('sew');
                          const isCutting = statusLower.includes('cut');

                          let statusBadge = 'bg-slate-100 text-slate-700 border-slate-200';
                          if (isFinished) statusBadge = 'bg-emerald-50 text-emerald-800 border-emerald-200';
                          else if (isSewing) statusBadge = 'bg-orange-50 text-orange-800 border-orange-200';
                          else if (isCutting) statusBadge = 'bg-blue-50 text-blue-800 border-blue-200';

                          return (
                            <tr key={o.id} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-2.5 px-3 font-mono font-black text-slate-900">
                                {o.orderNumber || o.id}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700">
                                {o.customer || '—'}
                              </td>
                              <td className="py-2.5 px-3">
                                {o.color ? (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200/70">
                                    {o.color}
                                  </span>
                                ) : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span className="font-mono font-bold text-[11px] text-slate-700">
                                  {o.line || 'Line 1'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                <span className="font-black text-slate-900">{o.completedQty || 0}</span>
                                <span className="text-slate-400 mx-1">/</span>
                                <span className="text-slate-600">{o.quantity} pcs</span>
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase border ${statusBadge}`}>
                                  {o.status}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-600">
                                {o.dueDate ? o.dueDate.split('T')[0] : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="p-10 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
                  <Package size={28} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-xs text-slate-500 font-medium">No production orders have been created for this model yet.</p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'bom' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    Bill of Materials (BOM) Breakdown
                  </h3>
                  <p className="text-xs text-slate-500">
                    Total Estimated BOM Cost: <strong className="text-purple-900 font-mono">Rp {bomCost.toLocaleString()}</strong> per garment unit
                  </p>
                </div>
                {onOpenBOM && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenBOM(model);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black transition-all flex items-center space-x-1.5 cursor-pointer shadow-3xs"
                  >
                    <ScrollText size={13} className="stroke-[2.5]" />
                    <span>Manage Full BOM</span>
                  </button>
                )}
              </div>

              {model.bom && model.bom.length > 0 ? (
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-3xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                          <th className="py-2.5 px-3">Item Name</th>
                          <th className="py-2.5 px-3">Category</th>
                          <th className="py-2.5 px-3 text-right">Consumption</th>
                          <th className="py-2.5 px-3 text-right">Unit Price</th>
                          <th className="py-2.5 px-3 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium">
                        {model.bom.map((b) => {
                          const catMeta = getBOMCategoryMeta(b.category, b.name);
                          const specText = getBOMItemSpec(b);
                          const uPrice = getBOMItemUnitPrice(b);
                          const subtotal = getBOMItemSubtotal(b);
                          return (
                            <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-2.5 px-3 font-bold text-slate-900">
                                {b.name}
                                {specText && (
                                  <span className="block text-[10px] text-slate-400 font-normal">{specText}</span>
                                )}
                                {b.supplier && (
                                  <span className="block text-[9.5px] text-slate-400 font-normal">Supplier: {b.supplier}</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className={`px-2 py-0.5 rounded-md text-[9.5px] font-bold uppercase border ${catMeta.badgeBg} ${catMeta.badgeBorder} ${catMeta.badgeText}`}>
                                  {catMeta.label.split(' / ')[0]}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                {b.consumption} <span className="text-[10px] text-slate-500">{b.unit}</span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                                Rp {uPrice.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-purple-950">
                                Rp {subtotal.toLocaleString()}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="p-10 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
                  <ScrollText size={28} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-xs text-slate-500 font-medium mb-3">No Bill of Materials configured for this model yet.</p>
                  {onOpenBOM && !isReadOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenBOM(model);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-purple-600 text-white text-xs font-bold hover:bg-purple-700 transition-colors cursor-pointer"
                    >
                      Add First Material Item
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'colors' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    Garment Colors & Pantone TCX Standards
                  </h3>
                  <p className="text-xs text-slate-500">
                    Official textile color standards mapped to {model.name}
                  </p>
                </div>
                {onOpenPantoneSpec && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPantoneSpec(model);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-black transition-all flex items-center space-x-1.5 cursor-pointer shadow-3xs"
                  >
                    <Palette size={13} className="stroke-[2.5]" />
                    <span>Open Pantone Spec Sheet</span>
                  </button>
                )}
              </div>

              {combinedColors.length > 0 ? (
                <div className="space-y-4">
                  {/* Big Swatch Ribbon */}
                  <div className="rounded-xl border border-slate-300 shadow-2xs relative">
                    <div 
                      className="grid gap-px bg-slate-300 rounded-xl overflow-visible"
                      style={{ 
                        gridTemplateColumns: `repeat(${combinedColors.length}, minmax(0, 1fr))` 
                      }}
                    >
                      {combinedColors.map((c, i) => {
                        const pantone = getPantoneColor(c);
                        const swatchHex = pantone?.hex || '#94A3B8';
                        const isFirst = i === 0;
                        const isLast = i === combinedColors.length - 1;
                        const isHovered = hoveredColor === c;

                        return (
                          <div
                            key={c}
                            onClick={() => {
                              if (onSelectColor) onSelectColor(c, model.name);
                            }}
                            onMouseEnter={() => setHoveredColor(c)}
                            onMouseLeave={() => setHoveredColor(null)}
                            className={`group relative h-14 transition-all flex items-center justify-center cursor-pointer select-none hover:brightness-105 hover:z-30 active:scale-95 ${
                              isFirst ? 'rounded-l-xl' : ''
                            } ${
                              isLast ? 'rounded-r-xl' : ''
                            }`}
                            style={{ backgroundColor: swatchHex }}
                            title={`Click to open full color details for "${c}"`}
                          >
                            {/* Floating Tooltip */}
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
                                {pantone && (
                                  <span className="text-[10px] text-slate-300 font-mono font-medium">
                                    ({pantone.code})
                                  </span>
                                )}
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

                  {/* Color cards with enlarged swatches */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {combinedColors.map(col => {
                      const pantone = getPantoneColor(col);
                      const hasOfficial = isOfficialTCXCode(pantone?.code);

                      return (
                        <div 
                          key={col}
                          onClick={() => {
                            if (onSelectColor) onSelectColor(col, model.name);
                          }}
                          className="p-3.5 rounded-2xl bg-white border border-slate-200 hover:border-purple-300 hover:shadow-2xs transition-all cursor-pointer flex items-center space-x-3.5 group"
                        >
                          <div 
                            className="w-12 h-12 rounded-xl border border-black/15 shadow-inner shrink-0 group-hover:scale-105 transition-transform"
                            style={{ backgroundColor: pantone ? pantone.hex : '#94a3b8' }}
                          />
                          <div className="min-w-0 flex-1">
                            <h4 className="text-xs font-bold text-slate-900 truncate group-hover:text-purple-800 transition-colors">
                              {col}
                            </h4>
                            {pantone ? (
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="font-mono text-[10px] font-black text-slate-600">
                                  {pantone.code}
                                </span>
                                {hasOfficial && (
                                  <span className="px-1.5 py-0.2 rounded text-[8.5px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    TCX
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400 italic">No Pantone code</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-10 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
                  <Palette size={28} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-xs text-slate-500 font-medium">No garment colors identified yet for this model.</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer Controls */}
        <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 hidden sm:block">
            {stats.totalOrders} associated production orders • {combinedColors.length} colors
          </div>

          <div className="flex items-center space-x-2.5 ml-auto">
            {onAddNewOrderWithModel && !isReadOnly && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAddNewOrderWithModel(model);
                }}
                className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black transition-all flex items-center space-x-1.5 cursor-pointer shadow-3xs"
              >
                <Plus size={13} className="stroke-[3]" />
                <span>New PO with Model</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold transition-all cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
