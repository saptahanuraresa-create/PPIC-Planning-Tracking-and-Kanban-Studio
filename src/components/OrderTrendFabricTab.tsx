import React, { useMemo, useState } from 'react';
import {
  Layers,
  Calendar,
  Search,
  Download,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  ScrollText,
  ExternalLink,
} from 'lucide-react';
import { ProductionOrder, ModelCatalogueItem } from '../types';
import {
  ForecastLookbackWindow,
  ForecastHorizon,
  ForecastMethod,
  TargetSnapMode,
  ForecastEngineResult,
  ModelDemandForecast,
} from '../utils/forecastHelper';
import {
  AggregatedForecastMaterial,
  AggregatedMonthMaterial,
  calculateForecastMaterialRequirements,
  calculateMonthFabricUsage,
  exportCombinedFabricToExcel,
  exportForecastFabricToExcel,
  exportMonthFabricUsageToExcel,
  formatMaterialQty,
  getBOMCategoryMeta,
} from '../utils/bomHelper';

export type FabricViewMode = 'combined' | 'month_usage' | 'forecast_only';

export type FabricSortField =
  | 'name'
  | 'styleCount'
  | 'monthGarmentPcs'
  | 'monthUsedQty'
  | 'totalForecastPcs'
  | 'totalRequiredQty'
  | 'unitPrice'
  | 'activeCost';

export interface OrderTrendFabricTabProps {
  allOrders: ProductionOrder[];
  catalogue: ModelCatalogueItem[];
  forecastResult: ForecastEngineResult;
  lookbackWindow: ForecastLookbackWindow;
  horizon: ForecastHorizon;
  method: ForecastMethod;
  targetSnapMode: TargetSnapMode;
  adjustForWorkdays: boolean;
  selectedLineFilter: 'All' | 'Line 1' | 'Line 2' | 'Line 3';
  selectedQtyFilter: 'order_qty' | 'fg_delivered';
  onChangeLookbackWindow: (val: ForecastLookbackWindow) => void;
  onChangeHorizon: (val: ForecastHorizon) => void;
  onChangeMethod: (val: ForecastMethod) => void;
  onChangeTargetSnapMode: (val: TargetSnapMode) => void;
  onChangeAdjustForWorkdays: (val: boolean) => void;
  onChangeCustomAnchorMonthId: (val: string) => void;
  onChangeLineFilter: (line: 'All' | 'Line 1' | 'Line 2' | 'Line 3') => void;
  onChangeQtyFilter: (qty: 'order_qty' | 'fg_delivered') => void;
  onInspectModel: (forecastModel: ModelDemandForecast) => void;
  onOpenForecastSubmenu: () => void;
}

interface UnifiedFabricRow {
  key: string;
  category: string;
  itemCode?: string;
  name: string;
  specification?: string;
  supplier?: string;
  unit: string;
  unitPrice: number;
  monthMat?: AggregatedMonthMaterial;
  forecastMat?: AggregatedForecastMaterial;
  monthUsedQty: number;
  monthGarmentPcs: number;
  monthOrderCount: number;
  monthEstimatedCost: number;
  totalForecastPcs: number;
  totalRequiredQty: number;
  totalRequiredLowQty: number;
  totalRequiredHighQty: number;
  forecastEstimatedCost: number;
  activeCost: number;
  styleCount: number;
  previewStyles: string[];
}

function formatCompactIDR(value: number): string {
  if (!value || value <= 0) return '-';
  if (value >= 1_000_000_000) return `Rp ${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1)}M`;
  return `Rp ${value.toLocaleString()}`;
}

export default function OrderTrendFabricTab({
  allOrders,
  catalogue,
  forecastResult,
  lookbackWindow,
  horizon,
  method,
  targetSnapMode,
  adjustForWorkdays,
  selectedLineFilter,
  selectedQtyFilter,
  onChangeLookbackWindow,
  onChangeHorizon,
  onChangeMethod,
  onChangeTargetSnapMode,
  onChangeAdjustForWorkdays,
  onChangeCustomAnchorMonthId,
  onChangeLineFilter,
  onChangeQtyFilter,
  onInspectModel,
  onOpenForecastSubmenu,
}: OrderTrendFabricTabProps) {
  const [viewMode, setViewMode] = useState<FabricViewMode>('combined');
  const [chosenMonthId, setChosenMonthId] = useState<string>('');
  const [categoryScope, setCategoryScope] = useState<'fabric' | 'all'>('fabric');
  const [searchQuery, setSearchQuery] = useState('');
  const [supplierFilter, setSupplierFilter] = useState<string>('ALL');
  const [sortField, setSortField] = useState<FabricSortField>('totalRequiredQty');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [showUncoveredList, setShowUncoveredList] = useState<boolean>(false);
  const [showTopFilters, setShowTopFilters] = useState<boolean>(true);

  const monthOptionsDescending = useMemo(
    () => [...forecastResult.availableAnchorMonths].reverse(),
    [forecastResult.availableAnchorMonths]
  );

  const resolvedChosenMonth = useMemo(() => {
    const matched = forecastResult.availableAnchorMonths.find(m => m.monthId === chosenMonthId);
    if (matched) return matched;
    const anchorMatch = forecastResult.availableAnchorMonths.find(
      m => m.monthId === forecastResult.anchorMonth.monthId
    );
    return (
      anchorMatch || {
        monthId: forecastResult.anchorMonth.monthId,
        year: forecastResult.anchorMonth.year,
        month: forecastResult.anchorMonth.month,
        label: forecastResult.anchorMonth.label,
        shortLabel: forecastResult.anchorMonth.shortLabel,
        totalVolume: 0,
        orderCount: 0,
      }
    );
  }, [chosenMonthId, forecastResult.availableAnchorMonths, forecastResult.anchorMonth]);

  const effectiveMonthId = resolvedChosenMonth.monthId;

  const forecastSummary = useMemo(
    () => calculateForecastMaterialRequirements(forecastResult.models, horizon, categoryScope),
    [forecastResult.models, horizon, categoryScope]
  );

  const monthUsageSummary = useMemo(
    () =>
      calculateMonthFabricUsage(allOrders, catalogue, effectiveMonthId, {
        lineFilter: selectedLineFilter,
        qtyBasis: selectedQtyFilter,
        categoryScope,
      }),
    [allOrders, catalogue, effectiveMonthId, selectedLineFilter, selectedQtyFilter, categoryScope]
  );

  const modelLookup = useMemo(() => {
    const map = new Map<string, ModelDemandForecast>();
    forecastResult.models.forEach(m => {
      map.set(m.modelName, m);
    });
    return map;
  }, [forecastResult.models]);

  const unifiedRows = useMemo<UnifiedFabricRow[]>(() => {
    const monthByKey = new Map<string, AggregatedMonthMaterial>();
    monthUsageSummary.materials.forEach(m => monthByKey.set(m.key, m));

    const forecastByKey = new Map<string, AggregatedForecastMaterial>();
    forecastSummary.materials.forEach(f => forecastByKey.set(f.key, f));

    let keys: string[];
    if (viewMode === 'month_usage') {
      keys = monthUsageSummary.materials.map(m => m.key);
    } else if (viewMode === 'forecast_only') {
      keys = forecastSummary.materials.map(f => f.key);
    } else {
      keys = Array.from(new Set([...monthByKey.keys(), ...forecastByKey.keys()]));
    }

    return keys.map(key => {
      const mMat = monthByKey.get(key);
      const fMat = forecastByKey.get(key);
      const ref = fMat || mMat!;

      const styleNamesSet = new Set<string>();
      if (viewMode !== 'forecast_only' && mMat) {
        mMat.styleBreakdown.forEach(s => styleNamesSet.add(s.modelName));
      }
      if (viewMode !== 'month_usage' && fMat) {
        fMat.styleBreakdown.forEach(s => styleNamesSet.add(s.modelName));
      }

      const monthEstimatedCost = mMat?.totalEstimatedCost || 0;
      const forecastEstimatedCost = fMat?.totalEstimatedCost || 0;
      const activeCost =
        viewMode === 'month_usage' ? monthEstimatedCost : forecastEstimatedCost;

      return {
        key,
        category: ref.category,
        itemCode: fMat?.itemCode || mMat?.itemCode,
        name: ref.name,
        specification: fMat?.specification || mMat?.specification,
        supplier: fMat?.supplier || mMat?.supplier,
        unit: ref.unit,
        unitPrice: fMat?.unitPrice || mMat?.unitPrice || 0,
        monthMat: mMat,
        forecastMat: fMat,
        monthUsedQty: mMat?.totalUsedQty || 0,
        monthGarmentPcs: mMat?.totalGarmentPcs || 0,
        monthOrderCount: mMat?.orderCount || 0,
        monthEstimatedCost,
        totalForecastPcs: fMat?.totalForecastPcs || 0,
        totalRequiredQty: fMat?.totalRequiredQty || 0,
        totalRequiredLowQty: fMat?.totalRequiredLowQty || 0,
        totalRequiredHighQty: fMat?.totalRequiredHighQty || 0,
        forecastEstimatedCost,
        activeCost,
        styleCount: styleNamesSet.size,
        previewStyles: Array.from(styleNamesSet),
      };
    });
  }, [monthUsageSummary.materials, forecastSummary.materials, viewMode]);

  const availableSuppliers = useMemo(() => {
    const set = new Set<string>();
    unifiedRows.forEach(row => {
      if (row.supplier && row.supplier.trim()) {
        set.add(row.supplier.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [unifiedRows]);

  const handleViewModeChange = (nextMode: FabricViewMode) => {
    setViewMode(nextMode);
    if (nextMode === 'month_usage' && (sortField === 'totalRequiredQty' || sortField === 'totalForecastPcs')) {
      setSortField('monthUsedQty');
      setSortDir('desc');
    } else if (nextMode !== 'month_usage' && (sortField === 'monthUsedQty' || sortField === 'monthGarmentPcs')) {
      setSortField('totalRequiredQty');
      setSortDir('desc');
    }
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedRows
      .filter(row => {
        if (supplierFilter !== 'ALL' && (row.supplier || '').trim() !== supplierFilter) {
          return false;
        }
        if (!q) return true;
        return (
          row.name.toLowerCase().includes(q) ||
          (row.itemCode || '').toLowerCase().includes(q) ||
          (row.specification || '').toLowerCase().includes(q) ||
          (row.supplier || '').toLowerCase().includes(q) ||
          getBOMCategoryMeta(row.category, row.name).label.toLowerCase().includes(q) ||
          row.previewStyles.some(s => s.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'name') {
          cmp = a.name.localeCompare(b.name);
        } else {
          cmp = (a[sortField] as number) - (b[sortField] as number);
        }
        if (cmp === 0) {
          const primaryA = viewMode === 'month_usage' ? a.monthUsedQty : a.totalRequiredQty;
          const primaryB = viewMode === 'month_usage' ? b.monthUsedQty : b.totalRequiredQty;
          cmp = primaryB - primaryA || a.name.localeCompare(b.name);
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [unifiedRows, searchQuery, supplierFilter, sortField, sortDir, viewMode]);

  const filteredTotals = useMemo(() => {
    const forecastUnitMap = new Map<string, number>();
    const monthUnitMap = new Map<string, number>();
    let forecastCost = 0;
    let monthCost = 0;

    filteredRows.forEach(row => {
      forecastCost += row.forecastEstimatedCost;
      monthCost += row.monthEstimatedCost;
      if (row.totalRequiredQty > 0) {
        forecastUnitMap.set(row.unit, (forecastUnitMap.get(row.unit) || 0) + row.totalRequiredQty);
      }
      if (row.monthUsedQty > 0) {
        monthUnitMap.set(row.unit, (monthUnitMap.get(row.unit) || 0) + row.monthUsedQty);
      }
    });

    return {
      forecastUnits: Array.from(forecastUnitMap.entries())
        .map(([unit, qty]) => ({ unit, qty }))
        .sort((a, b) => b.qty - a.qty),
      monthUnits: Array.from(monthUnitMap.entries())
        .map(([unit, qty]) => ({ unit, qty }))
        .sort((a, b) => b.qty - a.qty),
      forecastCost,
      monthCost,
    };
  }, [filteredRows]);

  const handleSort = (field: FabricSortField) => {
    if (sortField === field) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'name' ? 'asc' : 'desc');
    }
  };

  const toggleExpand = (key: string) => {
    setExpandedKeys(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const horizonLabel = horizon === '1m' ? 'Next Month' : 'Next 3 Months';
  const targetForecastLabel =
    horizon === '1m'
      ? forecastResult.futureMonthsList[0]?.label || 'Next Month'
      : `${forecastResult.futureMonthsList[0]?.shortLabel || ''} – ${
          forecastResult.futureMonthsList[forecastResult.futureMonthsList.length - 1]?.shortLabel || ''
        }`;

  const totalForecastPcsAll = forecastSummary.coveredForecastPcs + forecastSummary.uncoveredForecastPcs;
  const totalForecastStyles = forecastSummary.coveredStylesCount + forecastSummary.uncoveredStylesCount;
  const forecastCoveragePct =
    totalForecastPcsAll > 0
      ? Math.round((forecastSummary.coveredForecastPcs / totalForecastPcsAll) * 100)
      : 0;

  const totalMonthPcsAll = monthUsageSummary.coveredGarmentPcs + monthUsageSummary.uncoveredGarmentPcs;
  const totalMonthStyles = monthUsageSummary.coveredStylesCount + monthUsageSummary.uncoveredStylesCount;
  const monthCoveragePct =
    totalMonthPcsAll > 0
      ? Math.round((monthUsageSummary.coveredGarmentPcs / totalMonthPcsAll) * 100)
      : 0;

  const primaryForecastUnit = forecastSummary.totalsByUnit[0];
  const secondaryForecastUnits = forecastSummary.totalsByUnit.slice(1);

  const primaryMonthUnit = monthUsageSummary.totalsByUnit[0];
  const secondaryMonthUnits = monthUsageSummary.totalsByUnit.slice(1);

  const avgMonthCostPerPc =
    monthUsageSummary.coveredGarmentPcs > 0 && monthUsageSummary.totalEstimatedCost > 0
      ? Math.round(monthUsageSummary.totalEstimatedCost / monthUsageSummary.coveredGarmentPcs)
      : 0;

  const avgForecastCostPerPc =
    forecastSummary.coveredForecastPcs > 0 && forecastSummary.totalEstimatedCost > 0
      ? Math.round(forecastSummary.totalEstimatedCost / forecastSummary.coveredForecastPcs)
      : 0;

  const activeUncoveredCount =
    viewMode === 'month_usage'
      ? monthUsageSummary.uncoveredStylesCount
      : viewMode === 'forecast_only'
      ? forecastSummary.uncoveredStylesCount
      : Math.max(monthUsageSummary.uncoveredStylesCount, forecastSummary.uncoveredStylesCount);

  const nonDefaultTuningCount =
    (viewMode !== 'combined' ? 1 : 0) +
    (chosenMonthId !== '' && chosenMonthId !== forecastResult.anchorMonth.monthId ? 1 : 0) +
    (method !== 'adaptive' ? 1 : 0) +
    (targetSnapMode !== 'smart_half' ? 1 : 0) +
    (!adjustForWorkdays ? 1 : 0) +
    (selectedLineFilter !== 'All' ? 1 : 0) +
    (selectedQtyFilter !== 'order_qty' ? 1 : 0) +
    (categoryScope !== 'fabric' ? 1 : 0);

  const handleExport = () => {
    if (viewMode === 'month_usage') {
      exportMonthFabricUsageToExcel(monthUsageSummary, {
        monthLabel: resolvedChosenMonth.label,
        lineFilter: selectedLineFilter,
        qtyBasis: selectedQtyFilter,
        categoryScope,
      });
      return;
    }
    if (viewMode === 'forecast_only') {
      exportForecastFabricToExcel(forecastSummary, {
        anchorLabel: forecastResult.anchorMonth.label,
        horizonLabel,
        lookbackLabel: lookbackWindow.toUpperCase(),
        lineFilter: selectedLineFilter,
        categoryScope,
      });
      return;
    }
    exportCombinedFabricToExcel(monthUsageSummary, forecastSummary, {
      chosenMonthLabel: resolvedChosenMonth.label,
      anchorLabel: forecastResult.anchorMonth.label,
      horizonLabel,
      lookbackLabel: lookbackWindow.toUpperCase(),
      lineFilter: selectedLineFilter,
      qtyBasis: selectedQtyFilter,
      categoryScope,
    });
  };

  const hasExportableData =
    viewMode === 'month_usage'
      ? monthUsageSummary.materials.length > 0
      : viewMode === 'forecast_only'
      ? forecastSummary.materials.length > 0
      : unifiedRows.length > 0;

  // Compute colspan for expanded row cleanly
  const tableColSpan =
    viewMode === 'month_usage'
      ? 6
      : viewMode === 'forecast_only'
      ? horizon === '3m'
        ? 6 + forecastSummary.futureMonthLabels.length
        : 6
      : 6;

  return (
    <div className="space-y-4">
      {/* Compact Header & Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 px-3.5 py-2.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs min-w-0">
            <span className="inline-flex items-center gap-1.5 font-black text-slate-900">
              <ScrollText size={15} className="text-indigo-600 shrink-0 stroke-[2.3]" />
              <span>
                {categoryScope === 'fabric' ? 'Fabric Usage & Est.' : 'Material Usage & Est.'} ·{' '}
                {viewMode === 'month_usage'
                  ? resolvedChosenMonth.label
                  : viewMode === 'forecast_only'
                  ? `${lookbackWindow === 'all' ? 'All History' : lookbackWindow.toUpperCase()} → ${targetForecastLabel}`
                  : `${resolvedChosenMonth.shortLabel} Actual vs ${targetForecastLabel}`}
              </span>
            </span>
            <span className="text-slate-300">·</span>
            <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-600">
              {viewMode === 'month_usage'
                ? `${monthUsageSummary.coveredStylesCount}/${totalMonthStyles} styles (${resolvedChosenMonth.shortLabel})`
                : `${forecastSummary.coveredStylesCount}/${totalForecastStyles} forecast styles`}
            </span>
            <span className="text-slate-300 hidden sm:inline">·</span>
            <span className="text-[11px] text-slate-500 hidden sm:inline">
              {selectedLineFilter === 'All' ? 'All Lines' : selectedLineFilter} ·{' '}
              {selectedQtyFilter === 'fg_delivered' ? 'FG Delivered' : 'Order Qty'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenForecastSubmenu}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ExternalLink size={12} className="text-indigo-600" />
              <span>View Demand Forecast</span>
            </button>

            <button
              type="button"
              onClick={() => setShowTopFilters(prev => !prev)}
              aria-expanded={showTopFilters}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                showTopFilters
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <SlidersHorizontal size={12} />
              <span>{showTopFilters ? 'Hide Filters' : 'Show Filters'}</span>
              {!showTopFilters && nonDefaultTuningCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[10px] font-black font-mono">
                  {nonDefaultTuningCount}
                </span>
              )}
              {showTopFilters ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>

            <button
              type="button"
              onClick={handleExport}
              disabled={!hasExportableData}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Download size={12} />
              <span>Export</span>
            </button>
          </div>
        </div>

        {showTopFilters && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-start gap-1.5">
            {/* Mode Switcher: Combined / Chosen Month / Forecast Only */}
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200" title="Display mode">
              {(
                [
                  { id: 'combined', label: 'Month + Forecast' },
                  { id: 'month_usage', label: 'Chosen Month Only' },
                  { id: 'forecast_only', label: 'Forecast Only' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleViewModeChange(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === opt.id
                      ? 'bg-indigo-600 text-white shadow-3xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Chosen Usage Month Selector (visible in Combined & Chosen Month Only) */}
            {viewMode !== 'forecast_only' && (
              <div
                className="inline-flex items-center bg-emerald-50/70 border border-emerald-200 rounded-xl px-2 py-1 text-[11px]"
                title="Select month to compute actual fabric consumption"
              >
                <Calendar size={12} className="text-emerald-600 mr-1 shrink-0" />
                <span className="font-bold text-emerald-800 mr-1 whitespace-nowrap">Usage Month:</span>
                <select
                  value={effectiveMonthId}
                  onChange={e => setChosenMonthId(e.target.value)}
                  aria-label="Chosen usage month"
                  className="bg-transparent font-black text-slate-900 outline-hidden cursor-pointer"
                >
                  {monthOptionsDescending.map(m => (
                    <option key={m.monthId} value={m.monthId}>
                      {m.label} ({m.totalVolume.toLocaleString()} pcs · {m.orderCount} POs)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Material Scope */}
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200" title="Material category scope">
              <button
                type="button"
                onClick={() => setCategoryScope('fabric')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  categoryScope === 'fabric'
                    ? 'bg-white text-indigo-700 shadow-3xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Fabric Only
              </button>
              <button
                type="button"
                onClick={() => setCategoryScope('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  categoryScope === 'all'
                    ? 'bg-white text-slate-900 shadow-3xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All BOM Materials
              </button>
            </div>

            {/* Forecast-specific tuning controls */}
            {viewMode !== 'month_usage' && (
              <>
                <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-[11px]">
                  <Calendar size={12} className="text-slate-400 mr-1 shrink-0" />
                  <select
                    value={forecastResult.anchorMonth.monthId}
                    onChange={e => onChangeCustomAnchorMonthId(e.target.value)}
                    aria-label="Forecast through month"
                    className="bg-transparent font-bold text-slate-800 outline-hidden cursor-pointer"
                  >
                    {forecastResult.availableAnchorMonths.map(m => (
                      <option key={m.monthId} value={m.monthId}>
                        Through {m.label} ({m.totalVolume.toLocaleString()} pcs)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200" title="Historical lookback window">
                  {(
                    [
                      { id: '3m', label: '3M' },
                      { id: '6m', label: '6M' },
                      { id: '12m', label: '12M' },
                      { id: 'all', label: 'All' },
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeLookbackWindow(opt.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        lookbackWindow === opt.id
                          ? 'bg-white text-slate-900 shadow-3xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200" title="Forecast horizon">
                  {(
                    [
                      { id: '1m', label: '+1M' },
                      { id: '3m', label: '+3M' },
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeHorizon(opt.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        horizon === opt.id
                          ? 'bg-indigo-600 text-white shadow-3xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5">
                  <span className="text-[10px] font-bold text-slate-400 pl-1.5 pr-1">Method:</span>
                  {(
                    [
                      { id: 'adaptive', label: 'Adaptive' },
                      { id: 'weighted', label: 'Weighted' },
                      { id: 'simple', label: 'Simple' },
                    ] as const
                  ).map(m => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChangeMethod(m.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        method === m.id
                          ? 'bg-white text-indigo-700 border border-slate-200 shadow-3xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5">
                  <span className="text-[10px] font-bold text-slate-400 pl-1.5 pr-1">Target:</span>
                  {(
                    [
                      { id: 'smart_half', label: '1T±0.5T' },
                      { id: 'full_only', label: '1T Only' },
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeTargetSnapMode(opt.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        targetSnapMode === opt.id
                          ? 'bg-white text-indigo-700 border border-slate-200 shadow-3xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5">
                  <span className="text-[10px] font-bold text-slate-400 pl-1.5 pr-1">Workdays:</span>
                  {(
                    [
                      { id: true, label: 'Pace' },
                      { id: false, label: 'Fixed' },
                    ] as const
                  ).map(opt => (
                    <button
                      key={String(opt.id)}
                      type="button"
                      onClick={() => onChangeAdjustForWorkdays(opt.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        adjustForWorkdays === opt.id
                          ? 'bg-white text-indigo-700 border border-slate-200 shadow-3xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* Line Filter */}
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              {(['All', 'Line 1', 'Line 2', 'Line 3'] as const).map(lineOpt => (
                <button
                  key={lineOpt}
                  type="button"
                  onClick={() => onChangeLineFilter(lineOpt)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    selectedLineFilter === lineOpt
                      ? 'bg-white text-slate-900 shadow-3xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lineOpt === 'All' ? 'All' : lineOpt === 'Line 1' ? 'L1' : lineOpt === 'Line 2' ? 'L2' : 'L3'}
                </button>
              ))}
            </div>

            {/* Qty Basis */}
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => onChangeQtyFilter('order_qty')}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  selectedQtyFilter === 'order_qty'
                    ? 'bg-white text-slate-900 shadow-3xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Orders
              </button>
              <button
                type="button"
                onClick={() => onChangeQtyFilter('fg_delivered')}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  selectedQtyFilter === 'fg_delivered'
                    ? 'bg-white text-emerald-700 shadow-3xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                FG
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 4-Column Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* Card 1: Chosen Month Usage (in combined or month_usage) / Forecast Volume (in forecast_only) */}
        {viewMode !== 'forecast_only' ? (
          <div className="bg-white rounded-2xl border border-emerald-200/80 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-700">
                {categoryScope === 'fabric' ? 'Fabric Usage' : 'Material Usage'} · {resolvedChosenMonth.label}
              </span>
              <Calendar size={15} className="text-emerald-600 shrink-0" />
            </div>
            <div className="mt-2">
              {primaryMonthUnit ? (
                <>
                  <div className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                    {formatMaterialQty(primaryMonthUnit.qty)}
                    <span className="text-xs font-sans font-semibold text-slate-500 ml-1.5">
                      {primaryMonthUnit.unit}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    {monthUsageSummary.coveredGarmentPcs.toLocaleString()} pcs · {monthUsageSummary.totalOrderCount} POs
                    {secondaryMonthUnits.length > 0 && (
                      <span className="ml-1.5 text-slate-700 font-semibold">
                        · +{secondaryMonthUnits.map(u => `${formatMaterialQty(u.qty)} ${u.unit}`).join(', ')}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xl font-black text-slate-400 font-mono tabular-nums">0</div>
                  <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    {totalMonthPcsAll.toLocaleString()} pcs in {resolvedChosenMonth.shortLabel} (no BOM match)
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                {categoryScope === 'fabric' ? 'Est. Fabric Needed' : 'Est. Material Needed'} ({horizonLabel})
              </span>
              <ScrollText size={15} className="text-indigo-600 shrink-0" />
            </div>
            <div className="mt-2">
              {primaryForecastUnit ? (
                <>
                  <div className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                    {formatMaterialQty(primaryForecastUnit.qty)}
                    <span className="text-xs font-sans font-semibold text-slate-500 ml-1.5">
                      {primaryForecastUnit.unit}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    Range: {formatMaterialQty(primaryForecastUnit.lowQty)} – {formatMaterialQty(primaryForecastUnit.highQty)} {primaryForecastUnit.unit}
                    {secondaryForecastUnits.length > 0 && (
                      <span className="ml-2 text-slate-700 font-semibold">
                        · +{secondaryForecastUnits.map(u => `${formatMaterialQty(u.qty)} ${u.unit}`).join(', ')}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-xl font-black text-slate-400 font-mono tabular-nums">0</div>
              )}
            </div>
          </div>
        )}

        {/* Card 2: Forecast Est. (in combined) OR Month Spend (in month_usage) OR Forecast Spend (in forecast_only) */}
        {viewMode === 'combined' ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Forecast Est. ({horizonLabel})
              </span>
              <ScrollText size={15} className="text-indigo-600 shrink-0" />
            </div>
            <div className="mt-2">
              {primaryForecastUnit ? (
                <>
                  <div className="text-2xl font-black text-indigo-700 font-mono tabular-nums tracking-tight">
                    {formatMaterialQty(primaryForecastUnit.qty)}
                    <span className="text-xs font-sans font-semibold text-slate-500 ml-1.5">
                      {primaryForecastUnit.unit}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    {forecastSummary.coveredForecastPcs.toLocaleString()} pcs · Range {formatMaterialQty(primaryForecastUnit.lowQty)}–{formatMaterialQty(primaryForecastUnit.highQty)}
                  </div>
                </>
              ) : (
                <div className="text-xl font-black text-slate-400 font-mono tabular-nums">0</div>
              )}
            </div>
          </div>
        ) : viewMode === 'month_usage' ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Est. Usage Value ({resolvedChosenMonth.shortLabel})
              </span>
              <Layers size={15} className="text-emerald-600 shrink-0" />
            </div>
            <div className="mt-2">
              <div className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                {monthUsageSummary.totalEstimatedCost > 0
                  ? formatCompactIDR(monthUsageSummary.totalEstimatedCost)
                  : 'Rp 0'}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {avgMonthCostPerPc > 0
                  ? `Avg Rp ${avgMonthCostPerPc.toLocaleString()}/pc across ${monthUsageSummary.coveredGarmentPcs.toLocaleString()} pcs`
                  : 'Add unit prices in BOM to estimate spend'}
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                {categoryScope === 'fabric' ? 'Est. Fabric Spend' : 'Est. Material Spend'}
              </span>
              <Layers size={15} className="text-indigo-600 shrink-0" />
            </div>
            <div className="mt-2">
              <div className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                {forecastSummary.totalEstimatedCost > 0
                  ? formatCompactIDR(forecastSummary.totalEstimatedCost)
                  : 'Rp 0'}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {avgForecastCostPerPc > 0
                  ? `Avg Rp ${avgForecastCostPerPc.toLocaleString()}/pc across ${forecastSummary.coveredForecastPcs.toLocaleString()} pcs`
                  : 'Add unit prices in BOM to estimate spend'}
              </div>
            </div>
          </div>
        )}

        {/* Card 3: Spend Comparison (combined) OR Unique Items (month_usage / forecast_only) */}
        {viewMode === 'combined' ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Est. Spend ({resolvedChosenMonth.shortLabel} / Forecast)
              </span>
              <Layers size={15} className="text-slate-500 shrink-0" />
            </div>
            <div className="mt-2">
              <div className="text-xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                {monthUsageSummary.totalEstimatedCost > 0
                  ? formatCompactIDR(monthUsageSummary.totalEstimatedCost)
                  : 'Rp 0'}
                <span className="text-slate-300 mx-1.5 font-sans font-normal">/</span>
                <span className="text-indigo-700">
                  {forecastSummary.totalEstimatedCost > 0
                    ? formatCompactIDR(forecastSummary.totalEstimatedCost)
                    : 'Rp 0'}
                </span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {unifiedRows.length} unique {categoryScope === 'fabric' ? 'fabrics' : 'materials'}
                {avgMonthCostPerPc > 0 ? ` · Rp ${avgMonthCostPerPc.toLocaleString()}/pc actual` : ''}
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Unique {categoryScope === 'fabric' ? 'Fabrics' : 'Materials'}
              </span>
              <Layers size={15} className="text-slate-500 shrink-0" />
            </div>
            <div className="mt-2">
              <div className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                {viewMode === 'month_usage'
                  ? monthUsageSummary.materials.length
                  : forecastSummary.materials.length}
                <span className="text-xs font-sans font-semibold text-slate-400 ml-1.5">items</span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {viewMode === 'month_usage'
                  ? `Used in ${monthUsageSummary.coveredStylesCount} styles (${resolvedChosenMonth.shortLabel})`
                  : `For ${forecastSummary.coveredForecastPcs.toLocaleString()} forecasted garments`}
              </div>
            </div>
          </div>
        )}

        {/* Card 4: BOM Coverage */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              {viewMode === 'month_usage'
                ? `${resolvedChosenMonth.shortLabel} BOM Coverage`
                : 'BOM Coverage'}
            </span>
            {activeUncoveredCount === 0 ? (
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle size={15} className="text-amber-600 shrink-0" />
            )}
          </div>
          <div className="mt-2">
            {viewMode === 'month_usage' ? (
              <>
                <div className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                  {monthCoveragePct}%
                  <span className="text-xs font-sans font-semibold text-slate-500 ml-1.5">
                    ({monthUsageSummary.coveredStylesCount}/{totalMonthStyles} styles)
                  </span>
                </div>
                <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                  {monthUsageSummary.uncoveredStylesCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowUncoveredList(prev => !prev)}
                      className="text-amber-700 font-semibold hover:underline cursor-pointer text-left"
                    >
                      {monthUsageSummary.uncoveredStylesCount} styles ({monthUsageSummary.uncoveredGarmentPcs.toLocaleString()} pcs) missing BOM
                    </button>
                  ) : (
                    <span className="text-emerald-700 font-semibold">All {resolvedChosenMonth.shortLabel} styles covered</span>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                  {viewMode === 'combined' ? `${monthCoveragePct}% / ${forecastCoveragePct}%` : `${forecastCoveragePct}%`}
                  <span className="text-xs font-sans font-semibold text-slate-500 ml-1.5">
                    {viewMode === 'combined'
                      ? 'Month / Forecast'
                      : `(${forecastSummary.coveredStylesCount}/${totalForecastStyles} styles)`}
                  </span>
                </div>
                <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                  {activeUncoveredCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowUncoveredList(prev => !prev)}
                      className="text-amber-700 font-semibold hover:underline cursor-pointer text-left"
                    >
                      View styles missing {categoryScope === 'fabric' ? 'Fabric BOM' : 'BOM'}
                    </button>
                  ) : (
                    <span className="text-emerald-700 font-semibold">All active styles covered</span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Uncovered Styles Warning */}
      {showUncoveredList &&
        ((viewMode !== 'forecast_only' && monthUsageSummary.uncoveredStyles.length > 0) ||
          (viewMode !== 'month_usage' && forecastSummary.uncoveredStyles.length > 0)) && (
          <div className="bg-white rounded-2xl border border-amber-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-amber-900">
                  Styles Without {categoryScope === 'fabric' ? 'Fabric BOM' : 'BOM'}
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Configure consumption in Model Catalogue → Material BOM to include these volumes in usage and purchasing totals.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowUncoveredList(false)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hide
              </button>
            </div>

            {viewMode !== 'forecast_only' && monthUsageSummary.uncoveredStyles.length > 0 && (
              <div>
                <div className="text-[11px] font-bold text-slate-700 mb-1">
                  {resolvedChosenMonth.label} ({monthUsageSummary.uncoveredStyles.length} styles):
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  {monthUsageSummary.uncoveredStyles.map(u => {
                    const fm = modelLookup.get(u.modelName);
                    return fm ? (
                      <button
                        key={u.modelName}
                        type="button"
                        onClick={() => onInspectModel(fm)}
                        className="inline-flex items-center gap-1.5 py-0.5 text-left hover:text-indigo-700 cursor-pointer"
                      >
                        <span className="font-bold text-slate-800">{u.modelName}</span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">
                          ({u.garmentPcs.toLocaleString()} pcs)
                        </span>
                      </button>
                    ) : (
                      <span key={u.modelName} className="inline-flex items-center gap-1.5 py-0.5 text-slate-700">
                        <span className="font-bold">{u.modelName}</span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">
                          ({u.garmentPcs.toLocaleString()} pcs)
                        </span>
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {viewMode !== 'month_usage' && forecastSummary.uncoveredStyles.length > 0 && (
              <div>
                <div className="text-[11px] font-bold text-slate-700 mb-1">
                  Forecast ({forecastSummary.uncoveredStyles.length} styles):
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  {forecastSummary.uncoveredStyles.map(u => {
                    const fm = modelLookup.get(u.modelName);
                    return (
                      <button
                        key={u.modelName}
                        type="button"
                        onClick={() => fm && onInspectModel(fm)}
                        className="inline-flex items-center gap-1.5 py-0.5 text-left hover:text-indigo-700 cursor-pointer"
                      >
                        <span className="font-bold text-slate-800">{u.modelName}</span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">
                          ({u.forecastVolume.toLocaleString()} pcs)
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

      {/* Main Consolidated Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
              {viewMode === 'month_usage'
                ? `${resolvedChosenMonth.label} ${categoryScope === 'fabric' ? 'Fabric' : 'Material'} Usage (${filteredRows.length} of ${unifiedRows.length})`
                : viewMode === 'forecast_only'
                ? `Consolidated ${categoryScope === 'fabric' ? 'Fabric' : 'Material'} Purchasing Estimate (${filteredRows.length} of ${unifiedRows.length})`
                : `${resolvedChosenMonth.shortLabel} Usage vs Forecast ${categoryScope === 'fabric' ? 'Fabric' : 'Material'} (${filteredRows.length} of ${unifiedRows.length})`}
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {viewMode === 'month_usage'
                ? `Actual consumption calculated from ${selectedQtyFilter === 'fg_delivered' ? 'FG delivered' : 'order'} volumes in ${resolvedChosenMonth.label}. Click any row to expand style breakdown.`
                : viewMode === 'forecast_only'
                ? `Aggregated across forecasted styles for ${targetForecastLabel}. Click any row to expand style-by-style consumption.`
                : `Side-by-side comparison of ${resolvedChosenMonth.label} actual consumption and ${targetForecastLabel} forecast. Click any row to expand by style.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search fabric, spec, or style..."
                className="pl-8 pr-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl w-48 sm:w-60 outline-hidden focus:border-indigo-400 focus:bg-white"
              />
            </div>

            {availableSuppliers.length > 0 && (
              <select
                value={supplierFilter}
                onChange={e => setSupplierFilter(e.target.value)}
                aria-label="Filter by supplier"
                className="px-2.5 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-hidden cursor-pointer"
              >
                <option value="ALL">All Suppliers</option>
                {availableSuppliers.map(sup => (
                  <option key={sup} value={sup}>
                    {sup}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {filteredRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-bold text-slate-700">
              {unifiedRows.length === 0
                ? viewMode === 'month_usage'
                  ? `No ${categoryScope === 'fabric' ? 'fabric' : 'BOM material'} usage recorded in ${resolvedChosenMonth.label}`
                  : `No ${categoryScope === 'fabric' ? 'fabric' : 'BOM material'} data available for the active selection`
                : 'No materials match your active search or supplier filter'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {unifiedRows.length === 0
                ? 'Configure Material BOM items (with Fabric category and consumption per pc) on your models in Model Catalogue, or choose another month.'
                : 'Try clearing your search text or switching the supplier filter back to All Suppliers.'}
            </p>
            {(searchQuery || supplierFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSupplierFilter('ALL');
                }}
                className="mt-2 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer hover:bg-slate-800"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[920px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[11px] select-none">
                  <th className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => handleSort('name')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'name' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>{categoryScope === 'fabric' ? 'Fabric / Spec' : 'Material / Spec'}</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => handleSort('styleCount')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'styleCount' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Styles</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>

                  {viewMode === 'month_usage' && (
                    <>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSort('monthGarmentPcs')}
                          className={`inline-flex items-center gap-1 cursor-pointer hover:text-emerald-700 ${
                            sortField === 'monthGarmentPcs' ? 'text-emerald-700' : ''
                          }`}
                        >
                          <span>Garment Pcs ({resolvedChosenMonth.shortLabel})</span>
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right text-slate-900">
                        <button
                          type="button"
                          onClick={() => handleSort('monthUsedQty')}
                          className={`inline-flex items-center gap-1 cursor-pointer hover:text-emerald-700 ${
                            sortField === 'monthUsedQty' ? 'text-emerald-700' : ''
                          }`}
                        >
                          <span>Fabric Used ({resolvedChosenMonth.shortLabel})</span>
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                    </>
                  )}

                  {viewMode === 'combined' && (
                    <>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSort('monthUsedQty')}
                          className={`inline-flex items-center gap-1 cursor-pointer hover:text-emerald-700 ${
                            sortField === 'monthUsedQty' ? 'text-emerald-700' : ''
                          }`}
                        >
                          <span>Usage ({resolvedChosenMonth.shortLabel})</span>
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right text-slate-900">
                        <button
                          type="button"
                          onClick={() => handleSort('totalRequiredQty')}
                          className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                            sortField === 'totalRequiredQty' ? 'text-indigo-700' : ''
                          }`}
                        >
                          <span>Forecast ({horizon === '1m' ? '+1M' : '+3M'})</span>
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                    </>
                  )}

                  {viewMode === 'forecast_only' && (
                    <>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSort('totalForecastPcs')}
                          className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                            sortField === 'totalForecastPcs' ? 'text-indigo-700' : ''
                          }`}
                        >
                          <span>Forecast Pcs</span>
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                      {horizon === '3m' &&
                        forecastSummary.futureMonthLabels.map(mc => (
                          <th key={mc.monthId} className="py-2.5 px-3 text-right font-mono">
                            {mc.shortLabel}
                          </th>
                        ))}
                      <th className="py-2.5 px-3 text-right text-slate-900">
                        <button
                          type="button"
                          onClick={() => handleSort('totalRequiredQty')}
                          className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                            sortField === 'totalRequiredQty' ? 'text-indigo-700' : ''
                          }`}
                        >
                          <span>Est. Needed ({horizon === '1m' ? '+1M' : '+3M'})</span>
                          <ArrowUpDown size={11} />
                        </button>
                      </th>
                    </>
                  )}

                  <th className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('unitPrice')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'unitPrice' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Unit Price</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('activeCost')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'activeCost' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>
                        {viewMode === 'month_usage'
                          ? `Usage Cost (${resolvedChosenMonth.shortLabel})`
                          : viewMode === 'combined'
                          ? 'Est. Cost (Month / Forecast)'
                          : 'Est. Total Cost'}
                      </span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredRows.map(row => {
                  const isExpanded = Boolean(expandedKeys[row.key]);
                  const catMeta = getBOMCategoryMeta(row.category, row.name);

                  // For combined delta annotation
                  const forecastMonthlyPace =
                    horizon === '3m' ? row.totalRequiredQty / 3 : row.totalRequiredQty;
                  const pctVsMonth =
                    row.monthUsedQty > 0 && row.totalRequiredQty > 0
                      ? Math.round(((forecastMonthlyPace - row.monthUsedQty) / row.monthUsedQty) * 100)
                      : null;

                  // Merged style list for combined expanded breakdown
                  const mergedStyleRows = (() => {
                    if (viewMode === 'month_usage') {
                      return (row.monthMat?.styleBreakdown || []).map(sb => ({
                        modelName: sb.modelName,
                        monthPcs: sb.garmentPcs,
                        monthOrders: sb.orderCount,
                        monthUsed: sb.usedQty,
                        monthCost: sb.estimatedCost,
                        forecastPcs: 0,
                        forecastReq: 0,
                        forecastCost: 0,
                        consumptionPerPc: sb.consumptionPerPc,
                      }));
                    }
                    if (viewMode === 'forecast_only') {
                      return (row.forecastMat?.styleBreakdown || []).map(sb => ({
                        modelName: sb.modelName,
                        monthPcs: 0,
                        monthOrders: 0,
                        monthUsed: 0,
                        monthCost: 0,
                        forecastPcs: sb.forecastVolume,
                        forecastReq: sb.requiredQty,
                        forecastCost: sb.estimatedCost,
                        consumptionPerPc: sb.consumptionPerPc,
                      }));
                    }
                    const styleMap = new Map<
                      string,
                      {
                        modelName: string;
                        monthPcs: number;
                        monthOrders: number;
                        monthUsed: number;
                        monthCost: number;
                        forecastPcs: number;
                        forecastReq: number;
                        forecastCost: number;
                        consumptionPerPc: number;
                      }
                    >();
                    (row.monthMat?.styleBreakdown || []).forEach(ms => {
                      styleMap.set(ms.modelName, {
                        modelName: ms.modelName,
                        monthPcs: ms.garmentPcs,
                        monthOrders: ms.orderCount,
                        monthUsed: ms.usedQty,
                        monthCost: ms.estimatedCost,
                        forecastPcs: 0,
                        forecastReq: 0,
                        forecastCost: 0,
                        consumptionPerPc: ms.consumptionPerPc,
                      });
                    });
                    (row.forecastMat?.styleBreakdown || []).forEach(fs => {
                      const prev = styleMap.get(fs.modelName);
                      if (prev) {
                        prev.forecastPcs = fs.forecastVolume;
                        prev.forecastReq = fs.requiredQty;
                        prev.forecastCost = fs.estimatedCost;
                      } else {
                        styleMap.set(fs.modelName, {
                          modelName: fs.modelName,
                          monthPcs: 0,
                          monthOrders: 0,
                          monthUsed: 0,
                          monthCost: 0,
                          forecastPcs: fs.forecastVolume,
                          forecastReq: fs.requiredQty,
                          forecastCost: fs.estimatedCost,
                          consumptionPerPc: fs.consumptionPerPc,
                        });
                      }
                    });
                    return Array.from(styleMap.values()).sort(
                      (a, b) => b.forecastReq + b.monthUsed - (a.forecastReq + a.monthUsed)
                    );
                  })();

                  return (
                    <React.Fragment key={row.key}>
                      <tr
                        onClick={() => toggleExpand(row.key)}
                        className={`transition-colors cursor-pointer ${
                          isExpanded ? 'bg-indigo-50/40' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-2.5 px-4">
                          <div className="flex items-start gap-2">
                            <span className="mt-0.5 text-slate-400 shrink-0">
                              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900">{row.name}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                                {categoryScope === 'all' && (
                                  <span className="font-semibold text-slate-600">{catMeta.label}</span>
                                )}
                                {row.itemCode && (
                                  <>
                                    {categoryScope === 'all' && <span className="text-slate-300">·</span>}
                                    <span className="font-mono">{row.itemCode}</span>
                                  </>
                                )}
                                {row.specification && (
                                  <>
                                    {(categoryScope === 'all' || row.itemCode) && (
                                      <span className="text-slate-300">·</span>
                                    )}
                                    <span>{row.specification}</span>
                                  </>
                                )}
                                {row.supplier && (
                                  <>
                                    {(categoryScope === 'all' || row.itemCode || row.specification) && (
                                      <span className="text-slate-300">·</span>
                                    )}
                                    <span>{row.supplier}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                          <div className="font-bold text-slate-800">{row.styleCount}</div>
                          <div className="text-[10px] text-slate-400 truncate max-w-[140px] mx-auto font-sans">
                            {row.previewStyles.slice(0, 2).join(', ')}
                            {row.previewStyles.length > 2 ? ` +${row.previewStyles.length - 2}` : ''}
                          </div>
                        </td>

                        {viewMode === 'month_usage' && (
                          <>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="font-semibold text-slate-700">
                                {row.monthGarmentPcs.toLocaleString()} pcs
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {row.monthOrderCount} {row.monthOrderCount === 1 ? 'PO' : 'POs'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="font-black text-emerald-700 text-[13px]">
                                {formatMaterialQty(row.monthUsedQty)}{' '}
                                <span className="text-[11px] font-bold">{row.unit}</span>
                              </div>
                            </td>
                          </>
                        )}

                        {viewMode === 'combined' && (
                          <>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {row.monthUsedQty > 0 ? (
                                <>
                                  <div className="font-black text-emerald-700 text-[13px]">
                                    {formatMaterialQty(row.monthUsedQty)}{' '}
                                    <span className="text-[11px] font-bold">{row.unit}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {row.monthGarmentPcs.toLocaleString()} pcs · {row.monthOrderCount} POs
                                  </div>
                                </>
                              ) : (
                                <span className="text-slate-300 font-semibold">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {row.totalRequiredQty > 0 ? (
                                <>
                                  <div className="font-black text-indigo-700 text-[13px]">
                                    {formatMaterialQty(row.totalRequiredQty)}{' '}
                                    <span className="text-[11px] font-bold">{row.unit}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {row.totalForecastPcs.toLocaleString()} pcs
                                    {pctVsMonth !== null && (
                                      <span
                                        className={`ml-1.5 font-bold ${
                                          pctVsMonth > 0
                                            ? 'text-indigo-600'
                                            : pctVsMonth < 0
                                            ? 'text-amber-600'
                                            : 'text-slate-500'
                                        }`}
                                      >
                                        ({pctVsMonth > 0 ? `+${pctVsMonth}%` : `${pctVsMonth}%`}
                                        {horizon === '3m' ? '/mo' : ''})
                                      </span>
                                    )}
                                  </div>
                                </>
                              ) : (
                                <span className="text-slate-300 font-semibold">—</span>
                              )}
                            </td>
                          </>
                        )}

                        {viewMode === 'forecast_only' && (
                          <>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-700">
                              {row.totalForecastPcs.toLocaleString()} pcs
                            </td>

                            {horizon === '3m' &&
                              forecastSummary.futureMonthLabels.map(mc => {
                                const mt = row.forecastMat?.monthlyTotals.find(
                                  t => t.monthId === mc.monthId
                                );
                                return (
                                  <td
                                    key={mc.monthId}
                                    className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600"
                                  >
                                    {mt && mt.requiredQty > 0 ? `${formatMaterialQty(mt.requiredQty)}` : '0'}
                                  </td>
                                );
                              })}

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="font-black text-indigo-700 text-[13px]">
                                {formatMaterialQty(row.totalRequiredQty)}{' '}
                                <span className="text-[11px] font-bold">{row.unit}</span>
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {formatMaterialQty(row.totalRequiredLowQty)}–{formatMaterialQty(row.totalRequiredHighQty)} {row.unit}
                              </div>
                            </td>
                          </>
                        )}

                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {row.unitPrice > 0 ? `Rp ${row.unitPrice.toLocaleString()}` : '-'}
                        </td>

                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {viewMode === 'month_usage' ? (
                            <span className="font-bold text-slate-900">
                              {row.monthEstimatedCost > 0
                                ? `Rp ${row.monthEstimatedCost.toLocaleString()}`
                                : '-'}
                            </span>
                          ) : viewMode === 'forecast_only' ? (
                            <span className="font-bold text-slate-900">
                              {row.forecastEstimatedCost > 0
                                ? `Rp ${row.forecastEstimatedCost.toLocaleString()}`
                                : '-'}
                            </span>
                          ) : (
                            <div>
                              <div className="font-bold text-slate-900">
                                {row.forecastEstimatedCost > 0
                                  ? `Rp ${row.forecastEstimatedCost.toLocaleString()}`
                                  : '-'}
                              </div>
                              <div className="text-[10px] text-emerald-700 font-semibold">
                                {row.monthEstimatedCost > 0
                                  ? `${resolvedChosenMonth.shortLabel}: Rp ${row.monthEstimatedCost.toLocaleString()}`
                                  : `${resolvedChosenMonth.shortLabel}: -`}
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={tableColSpan} className="px-6 py-3">
                            <div className="border border-slate-200/80 rounded-xl bg-white overflow-hidden">
                              <table className="w-full text-left text-[11px] border-collapse">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                                    <th className="py-2 px-3">Style</th>
                                    <th className="py-2 px-3 text-right">Cons. / Pc</th>
                                    {viewMode !== 'forecast_only' && (
                                      <>
                                        <th className="py-2 px-3 text-right">
                                          {resolvedChosenMonth.shortLabel} Garments
                                        </th>
                                        <th className="py-2 px-3 text-right text-emerald-700">
                                          {resolvedChosenMonth.shortLabel} Used
                                        </th>
                                      </>
                                    )}
                                    {viewMode !== 'month_usage' && (
                                      <>
                                        <th className="py-2 px-3 text-right">Forecast Garments</th>
                                        {viewMode === 'forecast_only' &&
                                          horizon === '3m' &&
                                          forecastSummary.futureMonthLabels.map(mc => (
                                            <th key={mc.monthId} className="py-2 px-3 text-right font-mono">
                                              {mc.shortLabel}
                                            </th>
                                          ))}
                                        <th className="py-2 px-3 text-right text-indigo-700">
                                          Forecast {row.unit}
                                        </th>
                                      </>
                                    )}
                                    <th className="py-2 px-3 text-right">Est. Cost</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {mergedStyleRows.map(sb => {
                                    const fm = modelLookup.get(sb.modelName);
                                    const fBreakdown =
                                      row.forecastMat?.styleBreakdown.find(
                                        b => b.modelName === sb.modelName
                                      );
                                    return (
                                      <tr key={sb.modelName} className="hover:bg-slate-50/60">
                                        <td className="py-2 px-3 font-bold text-slate-800">
                                          {fm ? (
                                            <button
                                              type="button"
                                              onClick={e => {
                                                e.stopPropagation();
                                                onInspectModel(fm);
                                              }}
                                              className="hover:text-indigo-700 hover:underline cursor-pointer text-left"
                                            >
                                              {sb.modelName}
                                            </button>
                                          ) : (
                                            sb.modelName
                                          )}
                                        </td>
                                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                                          {sb.consumptionPerPc} {row.unit}/pc
                                        </td>

                                        {viewMode !== 'forecast_only' && (
                                          <>
                                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                              {sb.monthPcs > 0
                                                ? `${sb.monthPcs.toLocaleString()} pcs (${sb.monthOrders} PO)`
                                                : '—'}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                                              {sb.monthUsed > 0
                                                ? `${formatMaterialQty(sb.monthUsed)} ${row.unit}`
                                                : '—'}
                                            </td>
                                          </>
                                        )}

                                        {viewMode !== 'month_usage' && (
                                          <>
                                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                              {sb.forecastPcs > 0
                                                ? `${sb.forecastPcs.toLocaleString()} pcs`
                                                : '—'}
                                            </td>
                                            {viewMode === 'forecast_only' &&
                                              horizon === '3m' &&
                                              forecastSummary.futureMonthLabels.map(mc => {
                                                const mb = fBreakdown?.monthlyBreakdown.find(
                                                  b => b.monthId === mc.monthId
                                                );
                                                return (
                                                  <td
                                                    key={mc.monthId}
                                                    className="py-2 px-3 text-right font-mono tabular-nums text-slate-500"
                                                  >
                                                    {mb && mb.requiredQty > 0
                                                      ? formatMaterialQty(mb.requiredQty)
                                                      : '0'}
                                                  </td>
                                                );
                                              })}
                                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-indigo-700">
                                              {sb.forecastReq > 0
                                                ? `${formatMaterialQty(sb.forecastReq)} ${row.unit}`
                                                : '—'}
                                            </td>
                                          </>
                                        )}

                                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-700">
                                          {viewMode === 'month_usage'
                                            ? sb.monthCost > 0
                                              ? `Rp ${sb.monthCost.toLocaleString()}`
                                              : '-'
                                            : viewMode === 'forecast_only'
                                            ? sb.forecastCost > 0
                                              ? `Rp ${sb.forecastCost.toLocaleString()}`
                                              : '-'
                                            : sb.forecastCost > 0 || sb.monthCost > 0
                                            ? `${
                                                sb.monthCost > 0
                                                  ? `Rp ${sb.monthCost.toLocaleString()}`
                                                  : '-'
                                              } / ${
                                                sb.forecastCost > 0
                                                  ? `Rp ${sb.forecastCost.toLocaleString()}`
                                                  : '-'
                                              }`
                                            : '-'}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>

              <tfoot>
                <tr className="bg-slate-50 border-t-2 border-slate-200 font-mono tabular-nums text-xs">
                  <td className="py-3 px-4 font-sans font-black text-slate-900">
                    Total ({filteredRows.length} {filteredRows.length === 1 ? 'material' : 'materials'})
                  </td>
                  <td className="py-3 px-3 text-center text-slate-400">—</td>

                  {viewMode === 'month_usage' && (
                    <>
                      <td className="py-3 px-3 text-right font-bold text-slate-700">
                        {monthUsageSummary.coveredGarmentPcs.toLocaleString()} pcs
                      </td>
                      <td className="py-3 px-3 text-right font-black text-emerald-700">
                        {filteredTotals.monthUnits.length > 0
                          ? filteredTotals.monthUnits
                              .map(u => `${formatMaterialQty(u.qty)} ${u.unit}`)
                              .join(' + ')
                          : '0'}
                      </td>
                    </>
                  )}

                  {viewMode === 'combined' && (
                    <>
                      <td className="py-3 px-3 text-right font-black text-emerald-700">
                        {filteredTotals.monthUnits.length > 0
                          ? filteredTotals.monthUnits
                              .map(u => `${formatMaterialQty(u.qty)} ${u.unit}`)
                              .join(' + ')
                          : '0'}
                      </td>
                      <td className="py-3 px-3 text-right font-black text-indigo-700">
                        {filteredTotals.forecastUnits.length > 0
                          ? filteredTotals.forecastUnits
                              .map(u => `${formatMaterialQty(u.qty)} ${u.unit}`)
                              .join(' + ')
                          : '0'}
                      </td>
                    </>
                  )}

                  {viewMode === 'forecast_only' && (
                    <>
                      <td className="py-3 px-3 text-right text-slate-400">—</td>
                      {horizon === '3m' &&
                        forecastSummary.futureMonthLabels.map(mc => (
                          <td key={mc.monthId} className="py-3 px-3 text-right text-slate-400">
                            —
                          </td>
                        ))}
                      <td className="py-3 px-3 text-right font-black text-indigo-700">
                        {filteredTotals.forecastUnits.length > 0
                          ? filteredTotals.forecastUnits
                              .map(u => `${formatMaterialQty(u.qty)} ${u.unit}`)
                              .join(' + ')
                          : '0'}
                      </td>
                    </>
                  )}

                  <td className="py-3 px-3 text-right text-slate-400">—</td>
                  <td className="py-3 px-4 text-right font-black text-slate-900">
                    {viewMode === 'month_usage' ? (
                      filteredTotals.monthCost > 0
                        ? `Rp ${filteredTotals.monthCost.toLocaleString()}`
                        : '-'
                    ) : viewMode === 'forecast_only' ? (
                      filteredTotals.forecastCost > 0
                        ? `Rp ${filteredTotals.forecastCost.toLocaleString()}`
                        : '-'
                    ) : (
                      <div>
                        <div>
                          {filteredTotals.forecastCost > 0
                            ? `Rp ${filteredTotals.forecastCost.toLocaleString()}`
                            : '-'}
                        </div>
                        <div className="text-[10px] text-emerald-700 font-semibold">
                          {filteredTotals.monthCost > 0
                            ? `${resolvedChosenMonth.shortLabel}: Rp ${filteredTotals.monthCost.toLocaleString()}`
                            : `${resolvedChosenMonth.shortLabel}: -`}
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
