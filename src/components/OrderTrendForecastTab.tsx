import React, { useState, useMemo, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  BarChart3,
  Calendar,
  Search,
  Download,
  ArrowUpDown,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Plus,
  LineChart,
  X,
  PauseCircle,
  Sparkles,
  Layers,
  SlidersHorizontal,
  ChevronUp,
  ChevronDown,
  ScrollText,
} from 'lucide-react';
import { ModelCatalogueItem } from '../types';
import {
  formatTargetCount,
  ForecastLookbackWindow,
  ForecastHorizon,
  ForecastMethod,
  TargetSnapMode,
  ForecastSignal,
  ForecastConfidence,
  ForecastEngineResult,
  ModelDemandForecast,
} from '../utils/forecastHelper';
import {
  getModelFabricEstimate,
  formatMaterialQty,
  ModelFabricEstimate,
} from '../utils/bomHelper';

export type ForecastSortField =
  | 'modelName'
  | 'unitTargetQty'
  | 'simpleAvgMonthly'
  | 'slopePctPerMonth'
  | 'confidence'
  | 'forecastVolume'
  | 'fabricQty'
  | 'deltaVsAvgPct'
  | 'recommendedRuns'
  | 'lastMonthVolume';

export interface OrderTrendForecastTabProps {
  forecastResult: ForecastEngineResult;
  lookbackWindow: ForecastLookbackWindow;
  horizon: ForecastHorizon;
  method: ForecastMethod;
  targetSnapMode: TargetSnapMode;
  adjustForWorkdays: boolean;
  workdayOverrides: Record<string, number>;
  selectedLineFilter: 'All' | 'Line 1' | 'Line 2' | 'Line 3';
  selectedQtyFilter: 'order_qty' | 'fg_delivered';
  onChangeLookbackWindow: (val: ForecastLookbackWindow) => void;
  onChangeHorizon: (val: ForecastHorizon) => void;
  onChangeMethod: (val: ForecastMethod) => void;
  onChangeTargetSnapMode: (val: TargetSnapMode) => void;
  onChangeAdjustForWorkdays: (val: boolean) => void;
  onChangeWorkdayOverrides: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  onChangeCustomAnchorMonthId: (val: string) => void;
  onChangeLineFilter: (line: 'All' | 'Line 1' | 'Line 2' | 'Line 3') => void;
  onChangeQtyFilter: (qty: 'order_qty' | 'fg_delivered') => void;
  onInspectModel: (forecastModel: ModelDemandForecast) => void;
  onAddNewOrderWithModel?: (model: ModelCatalogueItem) => void;
  onOpenFabricSubmenu?: () => void;
  isReadOnly?: boolean;
}

const SIGNAL_META: Record<
  ForecastSignal,
  { label: string; cls: string; icon: React.ReactNode }
> = {
  rising: {
    label: 'Rising',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: <TrendingUp size={11} className="stroke-[2.4]" />,
  },
  steady: {
    label: 'Steady',
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: <Minus size={11} className="stroke-[2.4]" />,
  },
  cooling: {
    label: 'Cooling',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: <TrendingDown size={11} className="stroke-[2.4]" />,
  },
  dormant: {
    label: 'Dormant',
    cls: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: <PauseCircle size={11} className="stroke-[2.4]" />,
  },
  new_style: {
    label: 'New Style',
    cls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    icon: <Sparkles size={11} className="stroke-[2.4]" />,
  },
};

const CONFIDENCE_META: Record<
  ForecastConfidence,
  { label: string; rank: number; cls: string; icon: React.ReactNode }
> = {
  high: {
    label: 'High',
    rank: 3,
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: <CheckCircle2 size={11} className="stroke-[2.4]" />,
  },
  medium: {
    label: 'Medium',
    rank: 2,
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: <AlertTriangle size={11} className="stroke-[2.4]" />,
  },
  low: {
    label: 'Low',
    rank: 1,
    cls: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: <HelpCircle size={11} className="stroke-[2.4]" />,
  },
};

function formatCompactIDR(value: number): string {
  if (!value || value <= 0) return '-';
  if (value >= 1_000_000_000) return `Rp ${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1)}M`;
  return `Rp ${value.toLocaleString()}`;
}

function MiniHistoryForecastSparkline({
  model,
  horizon,
}: {
  model: ModelDemandForecast;
  horizon: ForecastHorizon;
}) {
  const histSlice = model.windowMonths.slice(-12);
  const futureSlice = model.projectedMonths.slice(0, horizon === '1m' ? 1 : 3);
  const allVals = [
    ...histSlice.map(h => h.volume),
    ...futureSlice.map(f => f.expected),
  ];
  const maxVal = Math.max(...allVals, 1);

  const totalBars = histSlice.length + futureSlice.length;
  const barW = totalBars > 10 ? 5 : 7;
  const gap = 2;
  const width = Math.max(56, totalBars * (barW + gap) + 4);
  const height = 24;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible shrink-0"
      aria-label={`${model.modelName} history and forecast bars`}
    >
      {histSlice.map((pt, i) => {
        const barH = pt.volume > 0 ? Math.max(2, Math.round((pt.volume / maxVal) * (height - 4))) : 1.5;
        const x = i * (barW + gap);
        const y = height - barH - 1;
        return (
          <rect
            key={pt.monthId}
            x={x}
            y={y}
            width={barW}
            height={barH}
            rx={1.5}
            fill={pt.volume > 0 ? '#475569' : '#e2e8f0'}
          >
            <title>{`${pt.label}: ${pt.volume.toLocaleString()} pcs`}</title>
          </rect>
        );
      })}
      {/* Subtle separator */}
      {histSlice.length > 0 && futureSlice.length > 0 && (
        <line
          x1={histSlice.length * (barW + gap) - gap / 2}
          y1={1}
          x2={histSlice.length * (barW + gap) - gap / 2}
          y2={height - 1}
          stroke="#cbd5e1"
          strokeWidth={1}
          strokeDasharray="2 2"
        />
      )}
      {futureSlice.map((pt, j) => {
        const barH = pt.expected > 0 ? Math.max(2, Math.round((pt.expected / maxVal) * (height - 4))) : 1.5;
        const x = (histSlice.length + j) * (barW + gap) + 1;
        const y = height - barH - 1;
        return (
          <rect
            key={pt.monthId}
            x={x}
            y={y}
            width={barW}
            height={barH}
            rx={1.5}
            fill={pt.expected > 0 ? '#4f46e5' : '#e0e7ff'}
            fillOpacity={0.9}
          >
            <title>{`Forecast ${pt.label}: ${pt.expected.toLocaleString()} pcs (${pt.low.toLocaleString()}–${pt.high.toLocaleString()})`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

export default function OrderTrendForecastTab({
  forecastResult,
  lookbackWindow,
  horizon,
  method,
  targetSnapMode,
  adjustForWorkdays,
  workdayOverrides,
  selectedLineFilter,
  selectedQtyFilter,
  onChangeLookbackWindow,
  onChangeHorizon,
  onChangeMethod,
  onChangeTargetSnapMode,
  onChangeAdjustForWorkdays,
  onChangeWorkdayOverrides,
  onChangeCustomAnchorMonthId,
  onChangeLineFilter,
  onChangeQtyFilter,
  onInspectModel,
  onAddNewOrderWithModel,
  onOpenFabricSubmenu,
  isReadOnly = false,
}: OrderTrendForecastTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [signalFilter, setSignalFilter] = useState<'all' | ForecastSignal>('all');
  const [confidenceFilter, setConfidenceFilter] = useState<'all' | ForecastConfidence>('all');
  const [sortField, setSortField] = useState<ForecastSortField>('forecastVolume');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [focusedModelName, setFocusedModelName] = useState<string | null>(null);
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const [showTopFilters, setShowTopFilters] = useState<boolean>(true);

  const focusedModel = useMemo(() => {
    if (!focusedModelName) return null;
    return forecastResult.models.find(m => m.modelName === focusedModelName) || null;
  }, [focusedModelName, forecastResult.models]);

  // Clear focused model if no longer in current window dataset
  useEffect(() => {
    if (focusedModelName && !focusedModel) {
      setFocusedModelName(null);
    }
  }, [focusedModelName, focusedModel]);

  const fabricEstimateMap = useMemo(() => {
    const map = new Map<string, ModelFabricEstimate>();
    forecastResult.models.forEach(m => {
      map.set(m.modelName, getModelFabricEstimate(m, 'fabric'));
    });
    return map;
  }, [forecastResult.models]);

  // Filter & sort table rows
  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return forecastResult.models
      .filter(m => {
        if (signalFilter !== 'all' && m.signal !== signalFilter) return false;
        if (confidenceFilter !== 'all' && m.confidence !== confidenceFilter) return false;
        if (q) {
          const matchName = m.modelName.toLowerCase().includes(q);
          const matchCustomer = m.customers.some(c => c.toLowerCase().includes(q));
          const matchTag = m.tags.some(t => t.toLowerCase().includes(q));
          const matchFabric = (fabricEstimateMap.get(m.modelName)?.items || []).some(it =>
            it.name.toLowerCase().includes(q)
          );
          if (!matchName && !matchCustomer && !matchTag && !matchFabric) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'modelName') {
          cmp = a.modelName.localeCompare(b.modelName);
        } else if (sortField === 'confidence') {
          cmp = CONFIDENCE_META[a.confidence].rank - CONFIDENCE_META[b.confidence].rank;
          if (cmp === 0) cmp = b.consistencyPct - a.consistencyPct;
        } else if (sortField === 'fabricQty') {
          const fabA = fabricEstimateMap.get(a.modelName)?.primaryQty || 0;
          const fabB = fabricEstimateMap.get(b.modelName)?.primaryQty || 0;
          cmp = fabA - fabB;
        } else {
          cmp = (a[sortField] as number) - (b[sortField] as number);
        }
        if (cmp === 0) {
          cmp = b.forecastVolume - a.forecastVolume || a.modelName.localeCompare(b.modelName);
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [forecastResult.models, fabricEstimateMap, searchQuery, signalFilter, confidenceFilter, sortField, sortDir]);

  const filteredTotals = useMemo(() => {
    let avgMoVol = 0;
    let lastMoVol = 0;
    let forecastVol = 0;
    let forecastTargets = 0;
    let predictedPOs = 0;
    let l1POsRaw = 0;
    let l2POsRaw = 0;
    let totalFabricCost = 0;
    const fabricUnitMap = new Map<string, number>();

    filteredModels.forEach(m => {
      avgMoVol += m.simpleAvgMonthly;
      lastMoVol += m.lastMonthVolume;
      forecastVol += m.forecastVolume;
      forecastTargets += m.forecastTargets;
      predictedPOs += m.recommendedRuns;
      l1POsRaw += (m.recommendedRuns * m.line1SharePct) / 100;
      l2POsRaw += (m.recommendedRuns * m.line2SharePct) / 100;

      const fab = fabricEstimateMap.get(m.modelName);
      if (fab && fab.hasFabric) {
        totalFabricCost += fab.totalEstimatedCost;
        fab.totalsByUnit.forEach(u => {
          fabricUnitMap.set(u.unit, (fabricUnitMap.get(u.unit) || 0) + u.qty);
        });
      }
    });

    const l1POs = Math.min(Math.round(l1POsRaw), predictedPOs);
    const l2POs = Math.min(Math.round(l2POsRaw), Math.max(0, predictedPOs - l1POs));
    const l3POs = Math.max(0, predictedPOs - l1POs - l2POs);
    const deltaAvg = forecastVol - Math.round(avgMoVol * (horizon === '1m' ? 1 : 3));
    const fabricTotalsByUnit = Array.from(fabricUnitMap.entries())
      .map(([unit, qty]) => ({ unit, qty: Math.round(qty * 100) / 100 }))
      .sort((a, b) => b.qty - a.qty);

    return {
      avgMoVol,
      lastMoVol,
      forecastVol,
      forecastTargets: Math.round(forecastTargets * 10) / 10,
      predictedPOs,
      l1POs,
      l2POs,
      l3POs,
      deltaAvg,
      fabricTotalsByUnit,
      totalFabricCost,
    };
  }, [filteredModels, fabricEstimateMap, horizon]);

  const handleSort = (field: ForecastSortField) => {
    if (sortField === field) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'modelName' ? 'asc' : 'desc');
    }
  };

  const handleExportForecastExcel = () => {
    const horizonLabel = horizon === '1m' ? 'Next Month' : 'Next 3 Months';
    const windowLabel =
      lookbackWindow === '3m'
        ? '3 Months'
        : lookbackWindow === '6m'
          ? '6 Months'
          : lookbackWindow === '12m'
            ? '12 Months'
            : 'All History';

    const rows = filteredModels.map(m => {
      const fab = fabricEstimateMap.get(m.modelName);
      const fabricNames = fab && fab.items.length > 0 ? fab.items.map(it => it.name).join(', ') : '-';
      const fabricQtySummary =
        fab && fab.totalsByUnit.length > 0
          ? fab.totalsByUnit.map(u => `${u.qty} ${u.unit}`).join(' + ')
          : '-';

      const row: Record<string, string | number> = {
        'Model Style': m.modelName,
        'Tags': m.tags.join(', ') || '-',
        'Customers': m.customers.join(', ') || '-',
        '1 Target (pcs)': m.unitTargetQty,
        'Target Source': m.hasCatalogueTarget ? 'Catalogue' : 'Est. Avg Batch',
        'Lookback Window': windowLabel,
        'Active Months': `${m.activeMonthsCount}/${m.effectiveMonthsCount}`,
        'Consistency (%)': `${m.consistencyPct}%`,
        'Trailing Monthly Avg (pcs)': m.simpleAvgMonthly,
        'Trailing Monthly Avg (Targets)': m.simpleAvgTargetsMonthly,
        [`Last Month (${forecastResult.anchorMonth.label}) pcs`]: m.lastMonthVolume,
        [`Last Month (${forecastResult.anchorMonth.label}) Targets`]: m.lastMonthTargets,
        'Monthly Trend Slope (%/mo)': `${m.slopePctPerMonth > 0 ? '+' : ''}${m.slopePctPerMonth}%`,
        'Signal': SIGNAL_META[m.signal].label,
        'Confidence': CONFIDENCE_META[m.confidence].label,
        'Confidence Detail': m.confidenceReason,
        [`Forecast ${horizonLabel} (Targets)`]: m.forecastTargets,
        [`Forecast ${horizonLabel} (pcs)`]: m.forecastVolume,
        'Forecast Low (pcs)': m.forecastLow,
        'Forecast High (pcs)': m.forecastHigh,
        [`Est. Fabric (${horizonLabel})`]: fabricQtySummary,
        'Fabric Name(s)': fabricNames,
        'Est. Fabric Cost (IDR)': fab?.totalEstimatedCost || 0,
        'Delta vs Avg (pcs)': m.deltaVsAvg,
        'Delta vs Avg (%)': `${m.deltaVsAvgPct > 0 ? '+' : ''}${m.deltaVsAvgPct}%`,
        'Est. PO Runs': m.recommendedRuns,
        'Line Split':
          m.lines.length > 0
            ? `L1 ${m.line1SharePct}% / L2 ${m.line2SharePct}% / L3 ${m.line3SharePct}%`
            : '-',
      };
      // Include individual future months
      m.projectedMonths.slice(0, horizon === '1m' ? 1 : 3).forEach(pm => {
        row[`Proj ${pm.label} (Targets)`] = pm.expectedTargets;
        row[`Proj ${pm.label} (pcs)`] = pm.expected;
      });
      return row;
    });

    const capacityRows = forecastResult.futureMonthsCapacity.map(c => ({
      'Month': c.label,
      'Workdays': c.workdays,
      'Active Lines': c.activeLinesCount,
      'Full Capacity (POs Needed)': c.fullCapacityPOs,
      'Predicted POs': c.predictedPOs,
      'Utilization (%)': `${c.utilizationPct}%`,
      'PO Gap (+Over / -Open)': c.gapPOs,
      'Predicted Line 1 POs': c.predictedLine1POs,
      'Line 1 Capacity POs': c.line1CapacityPOs,
      'Predicted Line 2 POs': c.predictedLine2POs,
      'Line 2 Capacity POs': c.line2CapacityPOs,
      'Predicted Line 3 POs': c.predictedLine3POs,
      'Line 3 Capacity POs': c.line3CapacityPOs,
      'Predicted Qty (pcs)': c.forecastVolume,
      'Predicted Targets': c.forecastTargets,
    }));
    if (capacityRows.length > 0) {
      capacityRows.push({
        'Month': 'Horizon Total',
        'Workdays': forecastResult.summary.forecastWorkdays,
        'Active Lines': forecastResult.summary.activeLinesCount,
        'Full Capacity (POs Needed)': forecastResult.summary.fullCapacityPOs,
        'Predicted POs': forecastResult.summary.totalRecommendedRuns,
        'Utilization (%)': `${forecastResult.summary.capacityUtilizationPct}%`,
        'PO Gap (+Over / -Open)': forecastResult.summary.capacityGapPOs,
        'Predicted Line 1 POs': forecastResult.summary.projectedLine1Runs,
        'Line 1 Capacity POs': forecastResult.summary.line1CapacityPOs,
        'Predicted Line 2 POs': forecastResult.summary.projectedLine2Runs,
        'Line 2 Capacity POs': forecastResult.summary.line2CapacityPOs,
        'Predicted Line 3 POs': forecastResult.summary.projectedLine3Runs,
        'Line 3 Capacity POs': forecastResult.summary.line3CapacityPOs,
        'Predicted Qty (pcs)': forecastResult.summary.totalForecastVolume,
        'Predicted Targets': forecastResult.summary.totalForecastTargets,
      });
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wsCap = XLSX.utils.json_to_sheet(capacityRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Forecast ${lookbackWindow.toUpperCase()}`);
    if (capacityRows.length > 0) {
      XLSX.utils.book_append_sheet(wb, wsCap, 'Workday Capacity');
    }
    XLSX.writeFile(
      wb,
      `ISA_Order_Forecast_${lookbackWindow}_${horizon}_thru_${forecastResult.anchorMonth.monthId}.xlsx`
    );
  };

  // Build chart data points (either Factory Aggregate or Focused Single Style)
  const chartSeries = useMemo(() => {
    const timelineWorkdaysMap = new Map<string, { workdays: number; capacityPOs: number }>();
    forecastResult.aggregateTimeline.forEach(tp => {
      timelineWorkdaysMap.set(tp.monthId, {
        workdays: tp.workdays,
        capacityPOs: tp.capacityPOs,
      });
    });

    if (focusedModel) {
      const hist = focusedModel.windowMonths.map(m => {
        const meta = timelineWorkdaysMap.get(m.monthId);
        return {
          monthId: m.monthId,
          label: m.label,
          shortLabel: m.shortLabel,
          isForecast: false,
          workdays: meta?.workdays ?? 20,
          capacityPOs: meta?.capacityPOs ?? 40,
          poUtilizationPct: 0,
          poGap: 0,
          actualVolume: m.volume,
          forecastVolume: 0,
          forecastTargets: m.targets,
          lowVolume: 0,
          highVolume: 0,
          runs: m.runs,
        };
      });
      const proj = focusedModel.projectedMonths
        .slice(0, horizon === '1m' ? 1 : 3)
        .map(p => {
          const meta = timelineWorkdaysMap.get(p.monthId);
          return {
            monthId: p.monthId,
            label: p.label,
            shortLabel: p.shortLabel,
            isForecast: true,
            workdays: p.workdays,
            capacityPOs: meta?.capacityPOs ?? p.workdays * (selectedLineFilter === 'All' ? 3 : 1),
            poUtilizationPct: 0,
            poGap: 0,
            actualVolume: 0,
            forecastVolume: p.expected,
            forecastTargets: p.expectedTargets,
            lowVolume: p.low,
            highVolume: p.high,
            runs: p.expectedTargets > 0 ? Math.max(1, Math.ceil(p.expectedTargets)) : 0,
          };
        });
      return {
        title: focusedModel.modelName,
        subtitle: `Style-level projection from ${focusedModel.effectiveMonthsCount}-month active history`,
        trailingAvg: focusedModel.simpleAvgMonthly,
        points: [...hist, ...proj],
      };
    }

    return {
      title: 'Factory Total Order Demand',
      subtitle: `Aggregated from ${forecastResult.summary.totalModelsCount} styles across ${forecastResult.windowStartMonth.label} – ${forecastResult.anchorMonth.label}`,
      trailingAvg: forecastResult.summary.trailingMonthlyAvg,
      points: forecastResult.aggregateTimeline,
    };
  }, [focusedModel, forecastResult, horizon, selectedLineFilter]);

  const { summary } = forecastResult;
  const horizonLabel = horizon === '1m' ? 'Next Month' : 'Next 3 Months';
  const targetForecastLabel =
    horizon === '1m'
      ? forecastResult.futureMonthsList[0]?.label || 'Next Month'
      : `${forecastResult.futureMonthsList[0]?.shortLabel || ''} – ${
          forecastResult.futureMonthsList[forecastResult.futureMonthsList.length - 1]?.shortLabel || ''
        }`;

  // SVG Chart Geometry
  const chartW = 920;
  const chartH = 270;
  const padL = 58;
  const padR = 24;
  const padT = 26;
  const padB = 38;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const chartMaxVal = useMemo(() => {
    const vals = chartSeries.points.map(p =>
      p.isForecast ? Math.max(p.forecastVolume, p.highVolume) : p.actualVolume
    );
    const rawMax = Math.max(...vals, chartSeries.trailingAvg, 100);
    return Math.ceil((rawMax * 1.24) / 100) * 100;
  }, [chartSeries]);

  const countPts = Math.max(1, chartSeries.points.length);
  const slotW = innerW / countPts;
  const barW = Math.min(44, Math.max(12, slotW * 0.54));
  const firstForecastIdx = chartSeries.points.findIndex(p => p.isForecast);

  const getY = (val: number) =>
    padT + innerH - (chartMaxVal > 0 ? Math.min(1, Math.max(0, val) / chartMaxVal) * innerH : 0);

  const hoveredPoint =
    hoveredBarIdx !== null && chartSeries.points[hoveredBarIdx]
      ? chartSeries.points[hoveredBarIdx]
      : null;

  const nonDefaultTuningCount =
    (method !== 'adaptive' ? 1 : 0) +
    (targetSnapMode !== 'smart_half' ? 1 : 0) +
    (!adjustForWorkdays ? 1 : 0) +
    (selectedLineFilter !== 'All' ? 1 : 0) +
    (selectedQtyFilter !== 'order_qty' ? 1 : 0);

  return (
    <div className="space-y-4">
      {/* Compact Forecast Summary & Collapsible Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 px-3.5 py-2.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs min-w-0">
            <span className="inline-flex items-center gap-1.5 font-black text-slate-900">
              <LineChart size={15} className="text-indigo-600 shrink-0 stroke-[2.3]" />
              <span>{lookbackWindow === 'all' ? 'All History' : lookbackWindow.toUpperCase()} → {targetForecastLabel}</span>
            </span>
            <span className="text-slate-300">·</span>
            <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-600">
              {summary.totalModelsCount} styles ({summary.catalogueTargetBackedCount} Target)
            </span>
            <span className="text-slate-300 hidden sm:inline">·</span>
            <span className="text-[11px] text-slate-500 hidden sm:inline">
              {method === 'adaptive' ? 'Adaptive' : method === 'weighted' ? 'Weighted' : 'Simple'} ·{' '}
              {targetSnapMode === 'smart_half' ? '1T±0.5T' : '1T Only'} ·{' '}
              {adjustForWorkdays ? 'Pace Adj' : 'Fixed'} ·{' '}
              {selectedLineFilter === 'All' ? 'All Lines' : selectedLineFilter}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenFabricSubmenu && (
              <button
                type="button"
                onClick={onOpenFabricSubmenu}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ScrollText size={12} className="text-indigo-600" />
                <span>Fabric Summary</span>
              </button>
            )}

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
              onClick={handleExportForecastExcel}
              disabled={filteredModels.length === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Download size={12} />
              <span>Export</span>
            </button>
          </div>
        </div>

        {/* Concise Left-Aligned Filters */}
        {showTopFilters && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-start gap-1.5">
            {/* Anchor Month Selector */}
            <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-[11px]">
              <Calendar size={12} className="text-slate-400 mr-1 shrink-0" />
              <select
                value={forecastResult.anchorMonth.monthId}
                onChange={e => {
                  onChangeCustomAnchorMonthId(e.target.value);
                  setHoveredBarIdx(null);
                }}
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

            {/* Lookback Window */}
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
                  onClick={() => {
                    onChangeLookbackWindow(opt.id);
                    setHoveredBarIdx(null);
                  }}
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

            {/* Horizon Toggle */}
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
                  onClick={() => {
                    onChangeHorizon(opt.id);
                    setHoveredBarIdx(null);
                  }}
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

            {/* Forecast Method */}
            <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5">
              <span className="text-[10px] font-bold text-slate-400 pl-1.5 pr-1">Method:</span>
              {(
                [
                  { id: 'adaptive', label: 'Adaptive', title: 'Recency-weighted average + damped linear trend slope' },
                  { id: 'weighted', label: 'Weighted', title: 'More recent months carry higher weight' },
                  { id: 'simple', label: 'Simple', title: 'Equal weight across observed months in window' },
                ] as const
              ).map(m => (
                <button
                  key={m.id}
                  type="button"
                  title={m.title}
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

            {/* Target Alignment Rule */}
            <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5">
              <span className="text-[10px] font-bold text-slate-400 pl-1.5 pr-1">Target:</span>
              {(
                [
                  { id: 'smart_half', label: '1T±0.5T', title: 'Quantizes forecast to full 1 Target steps; preserves 0.5T (50%) where historically used' },
                  { id: 'full_only', label: '1T Only', title: 'Strictly snaps every monthly forecast to full integer Targets (1T, 2T, 3T...)' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.title}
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

            {/* Workday Pace Adjustment */}
            <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5">
              <span className="text-[10px] font-bold text-slate-400 pl-1.5 pr-1">Workdays:</span>
              {(
                [
                  {
                    id: true,
                    label: 'Pace',
                    title: 'Scales demand forecast proportionally to each future month’s working days vs historical average',
                  },
                  {
                    id: false,
                    label: 'Fixed',
                    title: 'Uses raw monthly average/slope without scaling for month workday length',
                  },
                ] as const
              ).map(opt => (
                <button
                  key={String(opt.id)}
                  type="button"
                  title={opt.title}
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

      {/* 4-Column Executive Forecast KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              Projected Demand ({horizonLabel})
            </span>
            <BarChart3 size={15} className="text-indigo-600 shrink-0" />
          </div>
          <div className="mt-2">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                {summary.totalForecastVolume.toLocaleString()}
                <span className="text-xs font-sans font-semibold text-slate-400 ml-1">pcs</span>
              </span>
              <span className="text-xs font-bold font-mono tabular-nums text-indigo-700">
                ({formatTargetCount(summary.totalForecastTargets)})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
              <span>
                Range: {summary.totalForecastLow.toLocaleString()} – {summary.totalForecastHigh.toLocaleString()}
              </span>
              {summary.totalEstimatedRevenue > 0 && (
                <span className="font-semibold text-slate-700">
                  {formatCompactIDR(summary.totalEstimatedRevenue)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              vs {lookbackWindow === 'all' ? 'Historical' : `${lookbackWindow.toUpperCase()} Trailing`} Baseline
            </span>
            {summary.totalDeltaVsAvg >= 0 ? (
              <TrendingUp size={15} className="text-emerald-600 shrink-0" />
            ) : (
              <TrendingDown size={15} className="text-rose-600 shrink-0" />
            )}
          </div>
          <div className="mt-2">
            <div
              className={`text-2xl font-black font-mono tabular-nums tracking-tight ${
                summary.totalDeltaVsAvg > 0
                  ? 'text-emerald-700'
                  : summary.totalDeltaVsAvg < 0
                    ? 'text-rose-700'
                    : 'text-slate-800'
              }`}
            >
              {summary.totalDeltaVsAvgPct > 0 ? '+' : ''}
              {summary.totalDeltaVsAvgPct}%
              <span className="text-xs font-semibold ml-1.5">
                ({summary.totalDeltaVsAvg >= 0 ? '+' : ''}
                {summary.totalDeltaVsAvg.toLocaleString()})
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
              Avg/Mo: {summary.trailingMonthlyAvg.toLocaleString()} pcs · Last Mo:{' '}
              {summary.lastMonthActualTotal.toLocaleString()}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              Predicted POs vs Workday Cap
            </span>
            <Layers size={15} className="text-indigo-600 shrink-0" />
          </div>
          <div className="mt-2">
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                  {summary.totalRecommendedRuns.toLocaleString()}
                </span>
                <span className="text-xs font-mono tabular-nums font-bold text-slate-400">
                  / {summary.fullCapacityPOs} POs
                </span>
              </div>
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono tabular-nums border ${
                  summary.capacityGapPOs < -2
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : summary.capacityGapPOs > 2
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
              >
                {summary.capacityUtilizationPct}% ·{' '}
                {summary.capacityGapPOs < 0
                  ? `Need +${Math.abs(summary.capacityGapPOs)}`
                  : summary.capacityGapPOs > 0
                    ? `+${summary.capacityGapPOs} Over`
                    : 'Full Fit'}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
              {summary.forecastWorkdays} workdays × {summary.activeLinesCount}{' '}
              {summary.activeLinesCount === 1 ? 'line' : 'lines'} = {summary.fullCapacityPOs} POs
              <span className="mx-1.5 text-slate-300">·</span>
              <span>
                Range {summary.totalRecommendedRunsLow}–{summary.totalRecommendedRunsHigh}
              </span>
            </div>
            <div className="mt-2 space-y-1">
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    summary.capacityUtilizationPct > 105
                      ? 'bg-rose-500'
                      : summary.capacityUtilizationPct >= 88
                        ? 'bg-emerald-500'
                        : 'bg-indigo-600'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, summary.capacityUtilizationPct))}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] font-mono tabular-nums text-slate-600">
                {selectedLineFilter === 'All' ? (
                  <>
                    <span>
                      L1: ~{summary.projectedLine1Runs}/{summary.line1CapacityPOs}
                    </span>
                    <span>
                      L2: ~{summary.projectedLine2Runs}/{summary.line2CapacityPOs}
                    </span>
                    <span>
                      L3: ~{summary.projectedLine3Runs}/{summary.line3CapacityPOs}
                    </span>
                  </>
                ) : selectedLineFilter === 'Line 1' ? (
                  <>
                    <span>
                      Line 1: {summary.projectedLine1Runs}/{summary.line1CapacityPOs} POs
                    </span>
                    <span>Avg/Mo: {summary.trailingMonthlyAvgRuns} POs</span>
                  </>
                ) : selectedLineFilter === 'Line 2' ? (
                  <>
                    <span>
                      Line 2: {summary.projectedLine2Runs}/{summary.line2CapacityPOs} POs
                    </span>
                    <span>Avg/Mo: {summary.trailingMonthlyAvgRuns} POs</span>
                  </>
                ) : (
                  <>
                    <span>
                      Line 3: {summary.projectedLine3Runs}/{summary.line3CapacityPOs} POs
                    </span>
                    <span>Avg/Mo: {summary.trailingMonthlyAvgRuns} POs</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              Forecast Confidence Coverage
            </span>
            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
              {summary.highMediumVolumeSharePct}%
              <span className="text-xs font-sans font-semibold text-slate-400 ml-1.5">
                High/Med vol
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1.5 text-[11px] text-slate-600 font-mono tabular-nums">
              <span className="text-emerald-700 font-semibold">{summary.highConfidenceCount} High</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-amber-700 font-semibold">{summary.mediumConfidenceCount} Med</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-slate-500">{summary.lowConfidenceCount} Low</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Forecast Timeline Chart (Actual History -> Projected Horizon + Confidence Band) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-black text-slate-900">
                  {chartSeries.title}
                </h4>
                {focusedModel && (
                  <button
                    type="button"
                    onClick={() => setFocusedModelName(null)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 cursor-pointer"
                  >
                    <X size={11} />
                    <span>Reset to Factory Total</span>
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">{chartSeries.subtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-slate-700 inline-block" />
              Actual History
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-indigo-600 inline-block" />
              Predicted Demand
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-0.5 border-t-2 border-dashed border-slate-400 inline-block" />
              Trailing Avg ({chartSeries.trailingAvg.toLocaleString()} pcs/mo)
            </span>
          </div>
        </div>

        {/* Workday Capacity Requirement Strip across Forecast Months */}
        {!focusedModel && forecastResult.futureMonthsCapacity.length > 0 && (
          <div
            className={`grid gap-2 ${
              forecastResult.futureMonthsCapacity.length === 1
                ? 'grid-cols-1'
                : 'grid-cols-1 md:grid-cols-3'
            }`}
          >
            {forecastResult.futureMonthsCapacity.map(mc => {
              const isUnder = mc.gapPOs < -2;
              const isOver = mc.gapPOs > 2;
              const statusCls = isUnder
                ? 'text-amber-800 bg-amber-50 border-amber-200'
                : isOver
                  ? 'text-rose-700 bg-rose-50 border-rose-200'
                  : 'text-emerald-700 bg-emerald-50 border-emerald-200';
              const barCls = isOver
                ? 'bg-rose-500'
                : !isUnder
                  ? 'bg-emerald-500'
                  : 'bg-indigo-600';

              const isOverridden = workdayOverrides[mc.monthId] !== undefined;

              return (
                <div
                  key={mc.monthId}
                  className="px-3 py-2.5 rounded-xl bg-slate-50/80 border border-slate-200 flex flex-col justify-between gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="text-xs font-black text-slate-900">{mc.label}</span>
                      <div className="inline-flex items-center bg-white border border-slate-200 rounded-md overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeWorkdayOverrides(prev => ({
                              ...prev,
                              [mc.monthId]: Math.max(1, mc.workdays - 1),
                            }))
                          }
                          title="Decrease workdays for this month"
                          className="px-1.5 py-0.5 text-[11px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                        >
                          −
                        </button>
                        <span className="px-1.5 py-0.5 text-[11px] font-mono tabular-nums font-bold text-slate-800 border-x border-slate-100">
                          {mc.workdays}d
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeWorkdayOverrides(prev => ({
                              ...prev,
                              [mc.monthId]: Math.min(31, mc.workdays + 1),
                            }))
                          }
                          title="Increase workdays for this month"
                          className="px-1.5 py-0.5 text-[11px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                      {isOverridden && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeWorkdayOverrides(prev => {
                              const next = { ...prev };
                              delete next[mc.monthId];
                              return next;
                            })
                          }
                          className="text-[10px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono tabular-nums border whitespace-nowrap ${statusCls}`}
                    >
                      {mc.gapPOs < 0
                        ? `Need +${Math.abs(mc.gapPOs)} POs`
                        : mc.gapPOs > 0
                          ? `+${mc.gapPOs} POs Over`
                          : 'On Capacity'}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <span className="text-slate-600">
                      Full Cap ({mc.workdays}×{mc.activeLinesCount}L):{' '}
                      <strong className="text-slate-900">{mc.fullCapacityPOs} POs</strong>
                    </span>
                    <span className="text-indigo-700 font-bold">
                      Pred: {mc.predictedPOs} POs ({mc.utilizationPct}%)
                    </span>
                  </div>

                  <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                    <div
                      className={`h-full transition-all ${barCls}`}
                      style={{ width: `${Math.min(100, Math.max(0, mc.utilizationPct))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Interactive Hover Info Bar */}
        <div className="min-h-[28px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          {hoveredPoint ? (
            <>
              <div className="flex items-center gap-2 font-bold text-slate-800">
                <span>{hoveredPoint.label}</span>
                <span className="text-slate-300">·</span>
                <span className={hoveredPoint.isForecast ? 'text-indigo-700' : 'text-slate-600'}>
                  {hoveredPoint.isForecast ? 'Forecast Projection' : 'Actual Historical Orders'}
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-mono tabular-nums text-slate-600">
                  {hoveredPoint.workdays} workdays
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-slate-700">
                <span>
                  Volume:{' '}
                  <strong className="text-slate-900">
                    {(hoveredPoint.isForecast
                      ? hoveredPoint.forecastVolume
                      : hoveredPoint.actualVolume
                    ).toLocaleString()}{' '}
                    pcs
                  </strong>
                  {hoveredPoint.isForecast && hoveredPoint.forecastTargets > 0 && (
                    <span className="text-indigo-700 ml-1">
                      ({formatTargetCount(hoveredPoint.forecastTargets)})
                    </span>
                  )}
                </span>
                {hoveredPoint.isForecast && (
                  <span className="text-indigo-700">
                    Range: {hoveredPoint.lowVolume.toLocaleString()} –{' '}
                    {hoveredPoint.highVolume.toLocaleString()}
                  </span>
                )}
                <span>
                  {hoveredPoint.isForecast ? 'Predicted POs' : 'Actual POs'}:{' '}
                  <strong className="text-slate-900">{hoveredPoint.runs}</strong>
                  {!focusedModel && (
                    <span className="text-slate-500">
                      {' '}
                      / {hoveredPoint.capacityPOs} cap ({hoveredPoint.poUtilizationPct}%)
                    </span>
                  )}
                </span>
              </div>
            </>
          ) : (
            <span className="text-slate-500">
              Hover over any month bar to inspect volume, workdays, full line PO target, and PO count. Click any table row’s chart icon to preview that style alone.
            </span>
          )}
        </div>

        {/* SVG Chart */}
        {chartSeries.points.length > 0 ? (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full min-w-[620px] h-auto select-none"
              onMouseLeave={() => setHoveredBarIdx(null)}
            >
              {/* Y-Axis Gridlines */}
              {[0, 0.25, 0.5, 0.75, 1].map(frac => {
                const y = padT + innerH * (1 - frac);
                const labelVal = Math.round(chartMaxVal * frac);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeWidth={1}
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono"
                    >
                      {labelVal >= 1000 ? `${(labelVal / 1000).toFixed(labelVal % 1000 === 0 ? 0 : 1)}k` : labelVal}
                    </text>
                  </g>
                );
              })}

              {/* Shaded Forecast Zone */}
              {firstForecastIdx >= 0 && (
                <g>
                  <rect
                    x={padL + firstForecastIdx * slotW}
                    y={padT}
                    width={(chartSeries.points.length - firstForecastIdx) * slotW}
                    height={innerH}
                    fill="#eef2ff"
                    fillOpacity={0.55}
                    rx={6}
                  />
                  <line
                    x1={padL + firstForecastIdx * slotW}
                    y1={padT}
                    x2={padL + firstForecastIdx * slotW}
                    y2={padT + innerH}
                    stroke="#818cf8"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                  />
                  <text
                    x={padL + firstForecastIdx * slotW + 8}
                    y={padT + 14}
                    className="fill-indigo-700 text-[10px] font-bold uppercase tracking-wider"
                  >
                    Forecast Horizon
                  </text>
                </g>
              )}

              {/* Trailing Window Average Dashed Line */}
              {chartSeries.trailingAvg > 0 && (
                <line
                  x1={padL}
                  y1={getY(chartSeries.trailingAvg)}
                  x2={chartW - padR}
                  y2={getY(chartSeries.trailingAvg)}
                  stroke="#94a3b8"
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                />
              )}

              {/* Bars & Prediction Whiskers */}
              {chartSeries.points.map((pt, idx) => {
                const cx = padL + idx * slotW + slotW / 2;
                const val = pt.isForecast ? pt.forecastVolume : pt.actualVolume;
                const barY = getY(val);
                const barHeight = Math.max(val > 0 ? 3 : 0, padT + innerH - barY);
                const isHovered = hoveredBarIdx === idx;

                return (
                  <g
                    key={pt.monthId}
                    onMouseEnter={() => setHoveredBarIdx(idx)}
                    className="cursor-pointer"
                  >
                    {/* Invisible hover hit area */}
                    <rect
                      x={padL + idx * slotW}
                      y={padT}
                      width={slotW}
                      height={innerH + padB}
                      fill={isHovered ? '#f8fafc' : 'transparent'}
                      fillOpacity={isHovered ? 0.5 : 0}
                    />

                    {/* Forecast Min–Max Confidence Whisker */}
                    {pt.isForecast && pt.highVolume > 0 && (
                      <g>
                        <line
                          x1={cx}
                          y1={getY(pt.highVolume)}
                          x2={cx}
                          y2={getY(pt.lowVolume)}
                          stroke="#4f46e5"
                          strokeWidth={1.75}
                          strokeOpacity={0.6}
                        />
                        <line
                          x1={cx - 6}
                          y1={getY(pt.highVolume)}
                          x2={cx + 6}
                          y2={getY(pt.highVolume)}
                          stroke="#4f46e5"
                          strokeWidth={1.75}
                          strokeOpacity={0.75}
                        />
                        <line
                          x1={cx - 6}
                          y1={getY(pt.lowVolume)}
                          x2={cx + 6}
                          y2={getY(pt.lowVolume)}
                          stroke="#4f46e5"
                          strokeWidth={1.75}
                          strokeOpacity={0.75}
                        />
                      </g>
                    )}

                    {/* Main Bar */}
                    <rect
                      x={cx - barW / 2}
                      y={barY}
                      width={barW}
                      height={barHeight}
                      rx={4}
                      fill={
                        pt.isForecast
                          ? isHovered
                            ? '#4338ca'
                            : '#4f46e5'
                          : isHovered
                            ? '#1e293b'
                            : '#334155'
                      }
                      fillOpacity={pt.isForecast ? 0.88 : 0.92}
                    />

                    {/* Value Label Above Bar (shown if few points or hovered) */}
                    {(isHovered || chartSeries.points.length <= 10 || pt.isForecast) && val > 0 && (
                      <text
                        x={cx}
                        y={(pt.isForecast ? getY(Math.max(val, pt.highVolume)) : barY) - 6}
                        textAnchor="middle"
                        className={`text-[10px] font-mono font-bold ${
                          pt.isForecast ? 'fill-indigo-700' : 'fill-slate-700'
                        }`}
                      >
                        {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
                      </text>
                    )}

                    {/* X-Axis Month Label */}
                    <text
                      x={cx}
                      y={padT + innerH + 18}
                      textAnchor="middle"
                      className={`text-[10px] font-semibold ${
                        pt.isForecast ? 'fill-indigo-700 font-bold' : 'fill-slate-500'
                      }`}
                    >
                      {pt.shortLabel}
                    </text>
                  </g>
                );
              })}

              {/* Dashed Trend Connector from Last Actual Month through Forecast Months */}
              {firstForecastIdx > 0 && (
                <polyline
                  fill="none"
                  stroke="#4f46e5"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  points={chartSeries.points
                    .slice(firstForecastIdx - 1)
                    .map((pt, offset) => {
                      const actualIdx = firstForecastIdx - 1 + offset;
                      const cx = padL + actualIdx * slotW + slotW / 2;
                      const val = pt.isForecast ? pt.forecastVolume : pt.actualVolume;
                      return `${cx},${getY(val)}`;
                    })
                    .join(' ')}
                />
              )}
            </svg>
          </div>
        ) : (
          <div className="py-12 text-center text-sm text-slate-500">
            No historical orders match the active line or quantity filter.
          </div>
        )}
      </div>

      {/* Per-Model Forecast Table & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                Style-Level Demand Predictions ({filteredModels.length} of {forecastResult.models.length})
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Click any row to inspect past purchase orders, or click the chart icon to isolate that style above.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search style or buyer..."
                  className="pl-8 pr-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl w-44 sm:w-56 outline-hidden focus:border-indigo-400 focus:bg-white"
                />
              </div>

              <select
                value={confidenceFilter}
                onChange={e => setConfidenceFilter(e.target.value as 'all' | ForecastConfidence)}
                aria-label="Filter by forecast confidence"
                className="px-2.5 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-hidden cursor-pointer"
              >
                <option value="all">All Confidence</option>
                <option value="high">High Confidence ({summary.highConfidenceCount})</option>
                <option value="medium">Medium Confidence ({summary.mediumConfidenceCount})</option>
                <option value="low">Low Confidence ({summary.lowConfidenceCount})</option>
              </select>
            </div>
          </div>

          {/* Signal Filter Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All Signals', count: forecastResult.models.length },
                { id: 'rising', label: 'Rising', count: summary.signalCounts.rising },
                { id: 'steady', label: 'Steady', count: summary.signalCounts.steady },
                { id: 'cooling', label: 'Cooling', count: summary.signalCounts.cooling },
                { id: 'dormant', label: 'Dormant', count: summary.signalCounts.dormant },
                { id: 'new_style', label: 'New Style', count: summary.signalCounts.new_style },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSignalFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  signalFilter === tab.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab.label} <span className="font-mono opacity-80 ml-0.5">({tab.count})</span>
              </button>
            ))}
          </div>
        </div>

        {filteredModels.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-bold text-slate-700">No styles match your active forecast filters</p>
            <p className="text-xs text-slate-500">
              Try widening the lookback window to 6 or 12 months, or clear your search/signal filters.
            </p>
            {(searchQuery || signalFilter !== 'all' || confidenceFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSignalFilter('all');
                  setConfidenceFilter('all');
                }}
                className="mt-2 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer hover:bg-slate-800"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[960px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[11px] select-none">
                  <th className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => handleSort('modelName')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'modelName' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Model Style</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('unitTargetQty')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'unitTargetQty' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>1 Target</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">History &amp; Forecast</th>
                  <th className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('simpleAvgMonthly')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'simpleAvgMonthly' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Avg / Mo</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('lastMonthVolume')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'lastMonthVolume' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Last Mo ({forecastResult.anchorMonth.shortLabel})</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => handleSort('slopePctPerMonth')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'slopePctPerMonth' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Trend Signal</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => handleSort('confidence')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'confidence' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Confidence</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right text-slate-900">
                    <button
                      type="button"
                      onClick={() => handleSort('forecastVolume')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'forecastVolume' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Forecast ({horizon === '1m' ? '+1M' : '+3M'})</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('fabricQty')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'fabricQty' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Fabric Est.</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('deltaVsAvgPct')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'deltaVsAvgPct' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>vs Baseline</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => handleSort('recommendedRuns')}
                      className={`inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700 ${
                        sortField === 'recommendedRuns' ? 'text-indigo-700' : ''
                      }`}
                    >
                      <span>Predicted POs</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredModels.map(m => {
                  const sig = SIGNAL_META[m.signal];
                  const conf = CONFIDENCE_META[m.confidence];
                  const isFocused = focusedModelName === m.modelName;
                  const fabEst = fabricEstimateMap.get(m.modelName);

                  return (
                    <tr
                      key={m.modelName}
                      onClick={() => onInspectModel(m)}
                      className={`transition-colors cursor-pointer ${
                        isFocused ? 'bg-indigo-50/50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-slate-900">{m.modelName}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[200px]">
                          {m.customers.length > 0 ? m.customers.slice(0, 2).join(', ') : 'No buyer tag'}
                          {m.tags.length > 0 && (
                            <>
                              <span className="mx-1 text-slate-300">·</span>
                              <span className="text-slate-600">{m.tags.join(' / ')}</span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="font-bold text-slate-800">
                          {m.unitTargetQty.toLocaleString()}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {m.hasCatalogueTarget ? 'catalogue' : 'est. batch'}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <div className="inline-flex justify-center">
                          <MiniHistoryForecastSparkline model={m} horizon={horizon} />
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="font-semibold text-slate-800">
                          {m.simpleAvgMonthly.toLocaleString()}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatTargetCount(m.simpleAvgTargetsMonthly)}/mo · {m.activeMonthsCount}/{m.effectiveMonthsCount} mo
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="text-slate-700 font-semibold">
                          {m.lastMonthVolume.toLocaleString()}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatTargetCount(m.lastMonthTargets)}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <div className="inline-flex flex-col items-center gap-0.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${sig.cls}`}
                          >
                            {sig.icon}
                            <span>{sig.label}</span>
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-slate-500">
                            {m.slopePctPerMonth > 0 ? '+' : ''}
                            {m.slopePctPerMonth}%/mo
                          </span>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <div className="inline-flex flex-col items-center gap-0.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${conf.cls}`}
                          >
                            {conf.icon}
                            <span>{conf.label}</span>
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-slate-400">
                            {m.confidenceReason}
                          </span>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="flex items-baseline justify-end gap-1.5">
                          <span className="font-black text-indigo-700 text-[13px]">
                            {m.forecastVolume.toLocaleString()}
                          </span>
                          <span className="text-[11px] font-bold text-indigo-600">
                            ({formatTargetCount(m.forecastTargets)})
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatTargetCount(m.forecastLowTargets)}–{formatTargetCount(m.forecastHighTargets)}
                          {m.hasHalfTargetForecast && (
                            <span className="ml-1 text-teal-700 font-semibold">· 50% step</span>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {fabEst && fabEst.hasFabric && fabEst.totalsByUnit.length > 0 ? (
                          <div>
                            <div className="font-bold text-slate-900">
                              {fabEst.totalsByUnit
                                .map(u => `${formatMaterialQty(u.qty)} ${u.unit}`)
                                .join(' + ')}
                            </div>
                            <div className="text-[10px] font-sans text-slate-500 truncate max-w-[165px] ml-auto">
                              {fabEst.items[0]?.name}
                              {fabEst.items.length > 1 ? ` +${fabEst.items.length - 1}` : ''}
                              {fabEst.totalEstimatedCost > 0 && (
                                <span className="font-mono text-slate-600">
                                  {' '}· {formatCompactIDR(fabEst.totalEstimatedCost)}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] font-sans text-slate-400">
                            {fabEst?.hasBom ? 'No fabric in BOM' : 'No BOM'}
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div
                          className={`font-bold ${
                            m.deltaVsAvg > 0
                              ? 'text-emerald-700'
                              : m.deltaVsAvg < 0
                                ? 'text-rose-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {m.deltaVsAvgPct > 0 ? '+' : ''}
                          {m.deltaVsAvgPct}%
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {m.deltaVsAvg >= 0 ? '+' : ''}
                          {m.deltaVsAvg.toLocaleString()} pcs
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                        <div className="font-bold text-slate-700">{m.recommendedRuns} POs</div>
                        <div className="text-[10px] text-slate-400">
                          {m.lines.length > 0
                            ? `L1 ${m.line1SharePct}% · L2 ${m.line2SharePct}% · L3 ${m.line3SharePct}%`
                            : 'No line tag'}
                        </div>
                      </td>

                      <td
                        className="py-2.5 px-3 text-right"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setFocusedModelName(isFocused ? null : m.modelName)
                            }
                            title={
                              isFocused
                                ? 'Show Factory Total in Chart'
                                : `Preview ${m.modelName} Forecast Chart`
                            }
                            className={`p-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                              isFocused
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <LineChart size={13} />
                          </button>
                          {!isReadOnly && onAddNewOrderWithModel && m.catalogueItem && (
                            <button
                              type="button"
                              onClick={() => onAddNewOrderWithModel(m.catalogueItem!)}
                              title={`Create New PO for ${m.modelName}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Plus size={11} />
                              <span>Plan PO</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t-2 border-slate-200 font-mono tabular-nums text-xs">
                  <td className="py-3 px-4 font-sans font-black text-slate-900">
                    Total ({filteredModels.length} {filteredModels.length === 1 ? 'style' : 'styles'})
                  </td>
                  <td className="py-3 px-3 text-right text-slate-400">—</td>
                  <td className="py-3 px-3 text-center text-slate-400">—</td>
                  <td className="py-3 px-3 text-right font-bold text-slate-800">
                    {filteredTotals.avgMoVol.toLocaleString()}
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-slate-800">
                    {filteredTotals.lastMoVol.toLocaleString()}
                  </td>
                  <td className="py-3 px-3 text-center text-slate-400">—</td>
                  <td className="py-3 px-3 text-center text-slate-400">—</td>
                  <td className="py-3 px-3 text-right">
                    <div className="font-black text-indigo-700">
                      {filteredTotals.forecastVol.toLocaleString()} pcs
                    </div>
                    <div className="text-[10px] font-bold text-indigo-600">
                      ({formatTargetCount(filteredTotals.forecastTargets)})
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right">
                    {filteredTotals.fabricTotalsByUnit.length > 0 ? (
                      <>
                        <div className="font-black text-slate-900">
                          {filteredTotals.fabricTotalsByUnit
                            .map(u => `${formatMaterialQty(u.qty)} ${u.unit}`)
                            .join(' + ')}
                        </div>
                        {filteredTotals.totalFabricCost > 0 && (
                          <div className="text-[10px] font-bold text-slate-600">
                            {formatCompactIDR(filteredTotals.totalFabricCost)}
                          </div>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-bold ${
                      filteredTotals.deltaAvg > 0
                        ? 'text-emerald-700'
                        : filteredTotals.deltaAvg < 0
                          ? 'text-rose-700'
                          : 'text-slate-600'
                    }`}
                  >
                    {filteredTotals.deltaAvg >= 0 ? '+' : ''}
                    {filteredTotals.deltaAvg.toLocaleString()} pcs
                  </td>
                  <td className="py-3 px-3 text-center">
                    <div className="font-black text-slate-900">
                      {filteredTotals.predictedPOs.toLocaleString()} POs
                    </div>
                    <div className="text-[10px] text-slate-500">
                      L1 ~{filteredTotals.l1POs} · L2 ~{filteredTotals.l2POs} · L3 ~{filteredTotals.l3POs}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right text-slate-400">—</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
