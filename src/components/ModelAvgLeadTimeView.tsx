import React, { useState, useMemo } from 'react';
import { ProductionOrder, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import { OrderLifecycle, formatDurationHuman, formatDateTimeParts } from './LifecycleReport';
import { 
  Layers, 
  Search, 
  Clock, 
  Scissors, 
  Timer, 
  TrendingUp, 
  TrendingDown, 
  ChevronDown, 
  ChevronUp, 
  CheckCircle2, 
  Download, 
  ArrowUpDown, 
  ArrowUp, 
  ArrowDown, 
  Tag, 
  Sparkles, 
  ExternalLink,
  Calendar,
  RotateCcw,
  Check,
  AlertCircle
} from 'lucide-react';
import { getModelTags, getModelTagBadgeStyle, normalizeModelName, findMatchingCatalogueModel } from '../utils/modelHelper';
import { toUpperCase } from '../utils/textHelper';

export interface ModelLeadTimeSummary {
  styleCode: string;
  normalizedCode: string;
  catalogueItem?: ModelCatalogueItem;
  tags: string[];
  customers: string[];
  lines: string[];
  
  // "how many time it run"
  timesRun: number;
  finishedRuns: number;
  inProgressRuns: number;
  
  // Volume metrics
  totalQuantity: number;
  avgBatchQty: number;
  
  // "how much cut, sew, total lead time average, across all the time this model run here"
  avgCuttingMs: number;
  cuttingRunsCount: number;
  avgSewingMs: number;
  sewingRunsCount: number;
  avgTotalLeadTimeMs: number;
  finishedRunsCount: number;
  
  // Standard planned target
  plannedCuttingDays: number;
  plannedSewingDays: number;
  plannedTotalDays: number;
  varianceMs: number;
  
  // Extremes
  minLeadTimeMs: number;
  maxLeadTimeMs: number;
  fastestOrderNum?: string;
  slowestOrderNum?: string;
  
  // On-time performance
  onTimeCount: number;
  onTimeRate: number;
  
  // Historical span across all months
  monthsCount: number;
  monthSpanText: string;
  
  // All historical lifecycles for this model across all months
  orderLifecycles: OrderLifecycle[];
}

interface ModelAvgLeadTimeViewProps {
  orders: ProductionOrder[];
  lifecycles: OrderLifecycle[];
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  lineFilter?: string;
  onLineFilterChange?: (line: string) => void;
  onSelectPO: (orderNumberOrId: string) => void;
}

// Helper to format the historical month span for a style across all time
function getModelMonthSpan(items: OrderLifecycle[]): { monthsCount: number; spanText: string } {
  const months = new Set<string>();
  items.forEach(item => {
    const rawDate = item.dueDate || (item.finishGoodDate ? new Date(item.finishGoodDate).toISOString() : '') || (item.cuttingDate ? new Date(item.cuttingDate).toISOString() : '');
    if (rawDate && rawDate.length >= 7) {
      months.add(rawDate.substring(0, 7));
    }
  });

  const sorted = Array.from(months).sort();
  if (sorted.length === 0) {
    return { monthsCount: 0, spanText: 'All-Time' };
  }

  const formatYM = (ym: string) => {
    const [y, m] = ym.split('-');
    if (!y || !m) return ym;
    const dt = new Date(Number(y), Number(m) - 1, 1);
    return dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  };

  const earliestMonth = sorted[0];
  const latestMonth = sorted[sorted.length - 1];

  let spanText = '';
  if (sorted.length === 1) {
    spanText = formatYM(sorted[0]);
  } else {
    spanText = `${formatYM(earliestMonth)} – ${formatYM(latestMonth)} (${sorted.length} mos)`;
  }

  return {
    monthsCount: sorted.length,
    spanText,
  };
}

export default function ModelAvgLeadTimeView({
  orders,
  lifecycles,
  modelLeadTimes = {},
  modelCatalogue = [],
  lineFilter = 'All',
  onLineFilterChange,
  onSelectPO,
}: ModelAvgLeadTimeViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedTagFilter, setSelectedTagFilter] = useState('All');
  const [localLineFilter, setLocalLineFilter] = useState<string>(lineFilter);
  const [expandedStyles, setExpandedStyles] = useState<Record<string, boolean>>({});
  
  // Sort field: default to 'timesRun' descending so the most produced models are at the top!
  const [sortField, setSortField] = useState<
    'timesRun' | 'avgTotalLeadTimeMs' | 'avgCuttingMs' | 'avgSewingMs' | 'totalQuantity' | 'styleCode' | 'varianceMs'
  >('timesRun');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  // Keep lineFilter prop and local state in sync if provided
  const activeLineFilter = onLineFilterChange ? lineFilter : localLineFilter;
  const handleLineFilterChange = (newLine: string) => {
    setLocalLineFilter(newLine);
    if (onLineFilterChange) {
      onLineFilterChange(newLine);
    }
  };

  // Available tags across models
  const availableTags = useMemo(() => {
    const set = new Set<string>();
    lifecycles.forEach(l => {
      const tags = getModelTags(l.styleCode, modelLeadTimes, modelCatalogue);
      tags.forEach(t => set.add(t));
    });
    return ['All', ...Array.from(set).sort()];
  }, [lifecycles, modelLeadTimes, modelCatalogue]);

  // Aggregate stats per model/style across ALL historical months!
  const modelSummaries = useMemo<ModelLeadTimeSummary[]>(() => {
    const groups: Record<string, OrderLifecycle[]> = {};

    // Group EVERY lifecycle item regardless of month!
    lifecycles.forEach(item => {
      // Optional Line filter
      const matchesLine = activeLineFilter === 'All' || item.line === activeLineFilter;
      if (!matchesLine) return;

      const rawStyle = (item.styleCode || 'UNKNOWN').trim();
      const key = rawStyle.toUpperCase();
      if (!groups[key]) groups[key] = [];
      groups[key].push(item);
    });

    const result: ModelLeadTimeSummary[] = [];

    Object.entries(groups).forEach(([key, groupItems]) => {
      const displayStyle = groupItems[0]?.styleCode || key;
      const normCode = normalizeModelName(key);
      const catItem = findMatchingCatalogueModel({ styleCode: displayStyle, orderNumber: displayStyle }, modelCatalogue);
      const tags = getModelTags(displayStyle, modelLeadTimes, modelCatalogue);

      // Extract unique customers and lines
      const customers = Array.from(new Set(groupItems.map(i => i.customer).filter(Boolean)));
      const lines = Array.from(new Set(groupItems.map(i => i.line).filter(Boolean)));
      
      // Filter completed orders or orders already in Finish Good
      const isCompletedOrFG = (i: OrderLifecycle) => 
        i.finishGoodDate !== null || 
        i.status === 'Finish Good' || 
        i.status === 'Completed' ||
        i.status === 'Complete' ||
        i.status === 'Done' ||
        Boolean((i as any).actualFGFinishDate);

      const completedItems = groupItems.filter(isCompletedOrFG);

      // Times Run (total times this model was scheduled/produced across all history)
      const timesRun = groupItems.length;
      const finishedRuns = completedItems.length;
      const inProgressRuns = timesRun - finishedRuns;
      const totalQuantity = groupItems.reduce((acc, i) => acc + (i.quantity || 0), 0);
      const avgBatchQty = timesRun > 0 ? Math.round(totalQuantity / timesRun) : 0;

      // Cutting Stay times: strictly from completed orders or orders that are already in FG
      const cuttingList = completedItems
        .filter(i => i.cuttingDate !== null && i.cuttingDurationMs > 0)
        .map(i => i.cuttingDurationMs);
      const avgCuttingMs = cuttingList.length > 0 
        ? Math.round(cuttingList.reduce((a, b) => a + b, 0) / cuttingList.length) 
        : 0;

      // Sewing Stay times: strictly from completed orders or orders that are already in FG
      const sewingList = completedItems
        .filter(i => i.sewingDate !== null && i.sewingDurationMs > 0)
        .map(i => i.sewingDurationMs);
      const avgSewingMs = sewingList.length > 0 
        ? Math.round(sewingList.reduce((a, b) => a + b, 0) / sewingList.length) 
        : 0;

      // Total Lead Time: strictly from completed orders or orders that are already in FG
      const finishedLeadTimes = completedItems
        .filter(i => i.totalLeadTimeMs > 0)
        .map(i => ({ ms: i.totalLeadTimeMs, po: i.orderNumber, pva: i.totalPVA }));

      let avgTotalLeadTimeMs = 0;
      let minLeadTimeMs = 0;
      let maxLeadTimeMs = 0;
      let fastestOrderNum: string | undefined = undefined;
      let slowestOrderNum: string | undefined = undefined;

      if (finishedLeadTimes.length > 0) {
        avgTotalLeadTimeMs = Math.round(
          finishedLeadTimes.reduce((acc, curr) => acc + curr.ms, 0) / finishedLeadTimes.length
        );

        const sortedByTime = [...finishedLeadTimes].sort((a, b) => a.ms - b.ms);
        minLeadTimeMs = sortedByTime[0].ms;
        fastestOrderNum = sortedByTime[0].po;
        maxLeadTimeMs = sortedByTime[sortedByTime.length - 1].ms;
        slowestOrderNum = sortedByTime[sortedByTime.length - 1].po;
      }

      // Planned standard days
      const customSetting = modelLeadTimes[key] || modelLeadTimes[normCode];
      const plannedCuttingDays = customSetting?.cuttingLeadDays ?? catItem?.standardCuttingLeadDays ?? 3;
      const plannedSewingDays = customSetting?.sewingLeadDays ?? catItem?.standardSewingLeadDays ?? 2;
      const plannedTotalDays = plannedCuttingDays + plannedSewingDays;
      const plannedMs = plannedTotalDays * 24 * 60 * 60 * 1000;
      const varianceMs = avgTotalLeadTimeMs > 0 ? avgTotalLeadTimeMs - plannedMs : 0;

      // On-time performance across all runs
      const onTimeCount = groupItems.filter(i => i.totalPVA === 'On Time' || i.totalPVA === 'Early').length;
      const onTimeRate = timesRun > 0 ? Math.round((onTimeCount / timesRun) * 100) : 100;

      // Historical month span
      const { monthsCount, spanText } = getModelMonthSpan(groupItems);

      result.push({
        styleCode: displayStyle,
        normalizedCode: normCode,
        catalogueItem: catItem,
        tags,
        customers,
        lines,
        timesRun,
        finishedRuns,
        inProgressRuns,
        totalQuantity,
        avgBatchQty,
        avgCuttingMs,
        cuttingRunsCount: cuttingList.length,
        avgSewingMs,
        sewingRunsCount: sewingList.length,
        avgTotalLeadTimeMs,
        finishedRunsCount: finishedLeadTimes.length,
        plannedCuttingDays,
        plannedSewingDays,
        plannedTotalDays,
        varianceMs,
        minLeadTimeMs,
        maxLeadTimeMs,
        fastestOrderNum,
        slowestOrderNum,
        onTimeCount,
        onTimeRate,
        monthsCount,
        monthSpanText: spanText,
        orderLifecycles: groupItems,
      });
    });

    return result;
  }, [lifecycles, activeLineFilter, modelLeadTimes, modelCatalogue]);

  // Filtered and Sorted summaries
  const filteredSummaries = useMemo(() => {
    return modelSummaries.filter(m => {
      const matchesSearch = 
        m.styleCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
        m.customers.some(c => c.toLowerCase().includes(searchTerm.toLowerCase())) ||
        m.tags.some(t => t.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesTag = selectedTagFilter === 'All' || m.tags.includes(selectedTagFilter);

      return matchesSearch && matchesTag;
    }).sort((a, b) => {
      let aVal: any = a[sortField];
      let bVal: any = b[sortField];

      if (typeof aVal === 'string') {
        return sortDirection === 'asc' 
          ? aVal.localeCompare(bVal) 
          : bVal.localeCompare(aVal);
      }

      return sortDirection === 'asc' ? aVal - bVal : bVal - aVal;
    });
  }, [modelSummaries, searchTerm, selectedTagFilter, sortField, sortDirection]);

  // Top KPI aggregate calculations across all models across all historical runs
  const topStats = useMemo(() => {
    const totalModels = filteredSummaries.length;
    const totalRuns = filteredSummaries.reduce((acc, m) => acc + m.timesRun, 0);
    const totalPcs = filteredSummaries.reduce((acc, m) => acc + m.totalQuantity, 0);

    // Factory-wide All-Time Cutting Stay Average across all runs
    let totalCutTime = 0;
    let totalCutRuns = 0;
    filteredSummaries.forEach(m => {
      totalCutTime += m.avgCuttingMs * m.cuttingRunsCount;
      totalCutRuns += m.cuttingRunsCount;
    });
    const overallAvgCuttingMs = totalCutRuns > 0 ? Math.round(totalCutTime / totalCutRuns) : 0;

    // Factory-wide All-Time Sewing Stay Average across all runs
    let totalSewTime = 0;
    let totalSewRuns = 0;
    filteredSummaries.forEach(m => {
      totalSewTime += m.avgSewingMs * m.sewingRunsCount;
      totalSewRuns += m.sewingRunsCount;
    });
    const overallAvgSewingMs = totalSewRuns > 0 ? Math.round(totalSewTime / totalSewRuns) : 0;

    // Factory-wide All-Time Total Lead Time Average across all completed/FG runs
    let totalLeadTime = 0;
    let totalFinishedRuns = 0;
    filteredSummaries.forEach(m => {
      totalLeadTime += m.avgTotalLeadTimeMs * m.finishedRunsCount;
      totalFinishedRuns += m.finishedRunsCount;
    });
    const overallAvgLeadMs = totalFinishedRuns > 0 
      ? Math.round(totalLeadTime / totalFinishedRuns) 
      : 0;

    // Most frequently run model
    const sortedByRuns = [...filteredSummaries].sort((a, b) => b.timesRun - a.timesRun);
    const mostRunModel = sortedByRuns[0] || null;

    return {
      totalModels,
      totalRuns,
      totalPcs,
      overallAvgCuttingMs,
      overallAvgSewingMs,
      overallAvgLeadMs,
      mostRunModel,
    };
  }, [filteredSummaries]);

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      // Default numeric metrics to desc, text to asc
      setSortDirection(field === 'styleCode' ? 'asc' : 'desc');
    }
  };

  const toggleExpand = (styleCode: string) => {
    setExpandedStyles(prev => ({
      ...prev,
      [styleCode]: !prev[styleCode],
    }));
  };

  // Export to CSV
  const handleExportCSV = () => {
    if (filteredSummaries.length === 0) return;
    const headers = [
      'Model / Style Code',
      'Tags',
      'Customers',
      'Times Run (All-Time)',
      'Finished Runs',
      'Active Runs',
      'Active Months Span',
      'Total Quantity (Pcs)',
      'Avg Batch Size (Pcs)',
      'Avg Cutting Stay (All-Time)',
      'Avg Sewing Stay (All-Time)',
      'Avg Total Lead Time (All-Time)',
      'Standard Target (Days)',
      'Variance',
      'Fastest Run PO',
      'Slowest Run PO',
    ];

    const rows = filteredSummaries.map(m => [
      `"${m.styleCode}"`,
      `"${m.tags.join(', ')}"`,
      `"${m.customers.join(', ')}"`,
      m.timesRun,
      m.finishedRuns,
      m.inProgressRuns,
      `"${m.monthSpanText}"`,
      m.totalQuantity,
      m.avgBatchQty,
      `"${formatDurationHuman(m.avgCuttingMs)}"`,
      `"${formatDurationHuman(m.avgSewingMs)}"`,
      `"${formatDurationHuman(m.avgTotalLeadTimeMs)}"`,
      `${m.plannedTotalDays} days`,
      `"${m.varianceMs > 0 ? '+' : ''}${formatDurationHuman(Math.abs(m.varianceMs))}"`,
      `"${m.fastestOrderNum || '--'}"`,
      `"${m.slowestOrderNum || '--'}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Model_Avg_Lead_Time_All_Time_Runs_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div id="model-lead-time-view-container" className="space-y-6 animate-fade-in">
      
      {/* All-Time Historical Scope Banner */}
      <div className="bg-gradient-to-r from-indigo-900 via-slate-900 to-slate-900 text-white rounded-2xl p-4 sm:p-5 shadow-sm border border-indigo-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center space-x-3">
          <div className="p-2.5 bg-indigo-500/20 text-indigo-300 rounded-xl border border-indigo-500/30 shrink-0">
            <RotateCcw size={20} className="stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center space-x-2 flex-wrap">
              <h2 className="text-sm font-black uppercase tracking-wider text-white">All-Time Model Lead Time & Run History</h2>
              <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 font-black text-[9px] rounded-full border border-emerald-500/30 uppercase tracking-wider font-mono">
                Across All Months
              </span>
            </div>
            <p className="text-xs text-indigo-200/80 font-medium mt-0.5">
              Calculates lifetime runs, average cutting stay, sewing stay, and end-to-end turnaround across all time every garment model has run.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 self-end sm:self-auto shrink-0">
          <span className="text-[11px] font-bold text-slate-300 bg-white/10 px-3 py-1.5 rounded-xl border border-white/10 font-mono">
            {topStats.totalRuns} Total Runs Logged
          </span>
        </div>
      </div>

      {/* Top Aggregate KPI Metrics Cards (All-Time Across All Models) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4.5">
        
        {/* Card 1: Models & Lifetime Runs */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Models & Lifetime Runs</span>
            <div className="flex items-baseline space-x-1.5">
              <span className="text-2xl font-black text-slate-900 font-mono">{topStats.totalModels}</span>
              <span className="text-[10px] text-indigo-600 font-extrabold uppercase">Styles</span>
            </div>
            <p className="text-[10px] text-slate-500 font-bold block">
              <span className="text-indigo-600 font-black font-mono">{topStats.totalRuns}</span> runs across all time • {topStats.totalPcs.toLocaleString()} pcs
            </p>
          </div>
          <span className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl border border-indigo-100">
            <Layers size={20} className="stroke-[2.2]" />
          </span>
        </div>

        {/* Card 2: All-Time Avg Cutting Stay */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Cutting Stay (All-Time Avg)</span>
            <div className="flex items-baseline space-x-1.5">
              <span className="text-2xl font-black text-sky-700 font-mono">
                {topStats.overallAvgCuttingMs > 0 ? formatDurationHuman(topStats.overallAvgCuttingMs) : '0 hrs'}
              </span>
            </div>
            <p className="text-[9px] text-slate-400 font-semibold block">
              Average cutting duration across completed / FG runs
            </p>
          </div>
          <span className="p-3 bg-sky-50 text-sky-600 rounded-2xl border border-sky-100">
            <Scissors size={20} className="stroke-[2.2]" />
          </span>
        </div>

        {/* Card 3: All-Time Avg Sewing Stay */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Sewing Stay (All-Time Avg)</span>
            <div className="flex items-baseline space-x-1.5">
              <span className="text-2xl font-black text-amber-700 font-mono">
                {topStats.overallAvgSewingMs > 0 ? formatDurationHuman(topStats.overallAvgSewingMs) : '0 hrs'}
              </span>
            </div>
            <p className="text-[9px] text-slate-400 font-semibold block">
              Average sewing duration across completed / FG runs
            </p>
          </div>
          <span className="p-3 bg-amber-50 text-amber-600 rounded-2xl border border-amber-100">
            <Clock size={20} className="stroke-[2.2]" />
          </span>
        </div>

        {/* Card 4: All-Time Total Lead Time Average */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Lead Time (All-Time Avg)</span>
            <div className="flex items-baseline space-x-1.5">
              <span className="text-2xl font-black text-indigo-700 font-mono">
                {topStats.overallAvgLeadMs > 0 ? formatDurationHuman(topStats.overallAvgLeadMs) : '0 hrs'}
              </span>
              <span className="text-[10px] text-emerald-600 font-extrabold uppercase">Turnaround</span>
            </div>
            <p className="text-[9px] text-slate-400 font-semibold block">
              End-to-End cycle across completed / FG runs
            </p>
          </div>
          <span className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl border border-indigo-100">
            <Timer size={20} className="stroke-[2.2]" />
          </span>
        </div>

      </div>

      {/* Control Bar & Filter Container */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col lg:flex-row items-center justify-between gap-4">
        
        {/* Search Input */}
        <div className="relative flex-1 w-full max-w-md">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            className="w-full pl-10 pr-4 py-2.5 text-xs bg-slate-50 border border-slate-200 hover:border-slate-350 focus:bg-white focus:border-indigo-500 focus:outline-hidden rounded-xl text-slate-800 placeholder-slate-400 font-bold transition-all"
            placeholder="Search by Model / Style Code, Customer, or Tag..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        {/* Filter controls */}
        <div className="flex items-center flex-wrap gap-3 w-full lg:w-auto justify-end">
          
          {/* Scope Badge: All Historical Months */}
          <div className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-100 rounded-xl text-slate-600 text-[10px] font-black uppercase tracking-wider border border-slate-200/80 select-none">
            <Calendar size={13} className="text-slate-500" />
            <span>Scope: All Months (Lifetime)</span>
          </div>

          {/* Tag Filter */}
          {availableTags.length > 1 && (
            <div className="flex items-center space-x-1.5">
              <span className="text-[10px] font-extrabold text-slate-400 uppercase whitespace-nowrap">Tag:</span>
              <select
                value={selectedTagFilter}
                onChange={(e) => setSelectedTagFilter(e.target.value)}
                className="bg-slate-50 border border-slate-200 text-slate-800 text-[10px] font-extrabold uppercase px-3 py-2 rounded-xl outline-hidden cursor-pointer hover:bg-slate-100/70 transition-colors"
              >
                {availableTags.map(t => (
                  <option key={t} value={t}>{t === 'All' ? 'All Tags' : t}</option>
                ))}
              </select>
            </div>
          )}

          {/* Line Filter */}
          <div className="flex items-center space-x-1.5">
            <span className="text-[10px] font-extrabold text-slate-400 uppercase whitespace-nowrap">Line:</span>
            <select
              value={activeLineFilter}
              onChange={(e) => handleLineFilterChange(e.target.value)}
              className="bg-slate-50 border border-slate-200 text-slate-800 text-[10px] font-extrabold uppercase px-3 py-2 rounded-xl outline-hidden cursor-pointer hover:bg-slate-100/70 transition-colors"
            >
              <option value="All">All Lines</option>
              <option value="Line 1">Line 1</option>
              <option value="Line 2">Line 2</option>
              <option value="Line 3">Line 3</option>
              <option value="Line 4">Line 4</option>
              <option value="Line 5">Line 5</option>
            </select>
          </div>

          {/* Export CSV Button */}
          <button
            onClick={handleExportCSV}
            title="Export model lifetime lead times summary as CSV"
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-amber-300 font-extrabold text-[11px] rounded-xl border border-slate-700 shadow-xs flex items-center space-x-1.5 transition-all cursor-pointer"
          >
            <Download size={13} className="stroke-[2.5]" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Main Table Container */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-3xs overflow-hidden">
        
        {/* Table Subheader */}
        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="text-xs font-black uppercase text-slate-800 tracking-wider">Model Lead Time & Lifetime Run Frequency</h3>
              <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-700 font-black text-[9px] rounded-full border border-indigo-150 uppercase tracking-wider font-mono">
                {filteredSummaries.length} Models • {topStats.totalRuns} Total Runs
              </span>
            </div>
            <p className="text-[10px] text-slate-400 font-medium mt-0.5">
              Aggregated across all historical months: total times run, average cutting stay, average sewing stay, and end-to-end turnaround
            </p>
          </div>

          {/* Sort Info */}
          <div className="text-[10px] text-slate-400 font-bold flex items-center space-x-1">
            <span>Sorted by:</span>
            <span className="text-indigo-600 uppercase font-black">
              {sortField === 'timesRun' ? 'Times Run' :
               sortField === 'avgTotalLeadTimeMs' ? 'Avg Total Lead Time' :
               sortField === 'avgCuttingMs' ? 'Avg Cutting Stay' :
               sortField === 'avgSewingMs' ? 'Avg Sewing Stay' :
               sortField === 'totalQuantity' ? 'Total Volume' :
               sortField === 'varianceMs' ? 'Variance' : 'Model Name'} ({sortDirection.toUpperCase()})
            </span>
          </div>
        </div>

        {filteredSummaries.length === 0 ? (
          <div className="py-24 text-center text-slate-400 flex flex-col items-center justify-center space-y-3">
            <Clock size={36} className="text-slate-300 stroke-[1.5]" />
            <span className="text-xs font-bold text-slate-500">No model lead time records found.</span>
            <p className="text-[10px] text-slate-400 max-w-sm">Try clearing your search query or adjusting the line filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs min-w-[750px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/75 text-[9px] font-black uppercase text-slate-500 tracking-wider select-none">
                  <th className="py-3 px-3 text-center w-10">#</th>
                  
                  {/* Model / Style Header */}
                  <th 
                    onClick={() => handleSort('styleCode')}
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Model / Style Code</span>
                      {sortField === 'styleCode' ? (
                        sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 stroke-[2.5]" />
                      ) : <ArrowUpDown size={11} className="text-slate-300" />}
                    </div>
                  </th>

                  {/* Times Run Header */}
                  <th 
                    onClick={() => handleSort('timesRun')}
                    className="py-3 px-4 cursor-pointer hover:text-slate-900 transition-colors bg-indigo-50/30 whitespace-nowrap min-w-[125px]"
                  >
                    <div className="flex items-center space-x-1 text-indigo-900">
                      <span>Times Run</span>
                      {sortField === 'timesRun' ? (
                        sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 stroke-[2.5]" />
                      ) : <ArrowUpDown size={11} className="text-indigo-300" />}
                    </div>
                  </th>

                  {/* Production Volume Header */}
                  <th 
                    onClick={() => handleSort('totalQuantity')}
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Total Volume</span>
                      {sortField === 'totalQuantity' ? (
                        sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 stroke-[2.5]" />
                      ) : <ArrowUpDown size={11} className="text-slate-300" />}
                    </div>
                  </th>

                  {/* All-Time Avg Cutting Stay */}
                  <th 
                    onClick={() => handleSort('avgCuttingMs')}
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Avg Cutting Stay</span>
                      {sortField === 'avgCuttingMs' ? (
                        sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 stroke-[2.5]" />
                      ) : <ArrowUpDown size={11} className="text-slate-300" />}
                    </div>
                  </th>

                  {/* All-Time Avg Sewing Stay */}
                  <th 
                    onClick={() => handleSort('avgSewingMs')}
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Avg Sewing Stay</span>
                      {sortField === 'avgSewingMs' ? (
                        sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 stroke-[2.5]" />
                      ) : <ArrowUpDown size={11} className="text-slate-300" />}
                    </div>
                  </th>

                  {/* All-Time Avg Total Lead Time */}
                  <th 
                    onClick={() => handleSort('avgTotalLeadTimeMs')}
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Avg Total Lead Time</span>
                      {sortField === 'avgTotalLeadTimeMs' ? (
                        sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 stroke-[2.5]" />
                      ) : <ArrowUpDown size={11} className="text-slate-300" />}
                    </div>
                  </th>

                  {/* Target vs Actual */}
                  <th 
                    onClick={() => handleSort('varianceMs')}
                    className="py-3 px-3.5 cursor-pointer hover:text-slate-900 transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Target vs Actual</span>
                      {sortField === 'varianceMs' ? (
                        sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 stroke-[2.5]" />
                      ) : <ArrowUpDown size={11} className="text-slate-300" />}
                    </div>
                  </th>

                  {/* Fastest / Slowest Run */}
                  <th className="py-3 px-3.5">Fastest / Slowest Run</th>

                  {/* Details Toggle */}
                  <th className="py-3 px-2 text-center w-12">Runs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {filteredSummaries.map((summary, idx) => {
                  const isExpanded = !!expandedStyles[summary.styleCode];
                  const isDelayed = summary.varianceMs > 12 * 60 * 60 * 1000;
                  const isEarly = summary.varianceMs < -12 * 60 * 60 * 1000;

                  // Station split ratio
                  const totalStationMs = summary.avgCuttingMs + summary.avgSewingMs;
                  const cutRatio = totalStationMs > 0 ? Math.round((summary.avgCuttingMs / totalStationMs) * 100) : 50;
                  const sewRatio = 100 - cutRatio;

                  return (
                    <React.Fragment key={summary.styleCode}>
                      <tr className={`group transition-colors ${
                        isExpanded ? 'bg-indigo-50/40' : idx % 2 === 0 ? 'bg-white hover:bg-slate-50/80' : 'bg-slate-50/30 hover:bg-slate-50/80'
                      }`}>
                        
                        {/* Rank */}
                        <td className="py-3 px-3 text-center text-[10px] font-mono font-bold text-slate-400">
                          {idx + 1}
                        </td>

                        {/* Model / Style Code */}
                        <td className="py-3 px-3.5">
                          <div className="flex flex-col">
                            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                              <span className="font-black text-xs sm:text-[13px] text-slate-900 tracking-tight">
                                {summary.styleCode}
                              </span>
                              {summary.tags.map((tag, tIdx) => {
                                const style = getModelTagBadgeStyle(tag);
                                return (
                                  <span
                                    key={tIdx}
                                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-extrabold border uppercase tracking-wider ${style.idle}`}
                                  >
                                    {tag}
                                  </span>
                                );
                              })}
                            </div>
                            
                            {summary.customers.length > 0 && (
                              <div className="mt-0.5">
                                <span className="text-[10px] text-slate-400 font-semibold truncate max-w-[200px] block" title={summary.customers.join(', ')}>
                                  {summary.customers.join(', ')}
                                </span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Times Run (Production Runs Across All Months) */}
                        <td className="py-3 px-4 bg-indigo-50/20 whitespace-nowrap min-w-[125px]">
                          <span className="inline-flex items-center justify-center whitespace-nowrap px-3 py-1 bg-indigo-100/80 border border-indigo-200 text-indigo-800 rounded-lg text-xs font-black font-mono">
                            {summary.timesRun} {summary.timesRun === 1 ? 'Run' : 'Runs'}
                          </span>
                        </td>

                        {/* Production Volume */}
                        <td className="py-3 px-3.5">
                          <div className="flex items-baseline space-x-1">
                            <span className="font-extrabold text-xs text-slate-900 font-mono">
                              {summary.totalQuantity.toLocaleString()}
                            </span>
                            <span className="text-[10px] text-slate-400 font-semibold">pcs</span>
                          </div>
                        </td>

                        {/* Avg Cutting Stay */}
                        <td className="py-3 px-3.5">
                          <div className="flex items-center space-x-1.5">
                            <Scissors size={11} className="text-sky-500 stroke-[2.2]" />
                            <span className="font-bold text-xs text-slate-900 font-mono">
                              {summary.avgCuttingMs > 0 ? formatDurationHuman(summary.avgCuttingMs) : '--'}
                            </span>
                          </div>
                        </td>

                        {/* Avg Sewing Stay */}
                        <td className="py-3 px-3.5">
                          <div className="flex items-center space-x-1.5">
                            <Clock size={11} className="text-amber-500 stroke-[2.2]" />
                            <span className="font-bold text-xs text-slate-900 font-mono">
                              {summary.avgSewingMs > 0 ? formatDurationHuman(summary.avgSewingMs) : '--'}
                            </span>
                          </div>
                        </td>

                        {/* Avg Total Lead Time */}
                        <td className="py-3 px-3.5">
                          <div className="flex items-center space-x-1.5">
                            <Timer size={12} className="text-indigo-600 stroke-[2.2]" />
                            <span className="font-black text-xs sm:text-[13px] text-indigo-700 font-mono">
                              {summary.avgTotalLeadTimeMs > 0 ? formatDurationHuman(summary.avgTotalLeadTimeMs) : '--'}
                            </span>
                          </div>
                        </td>

                        {/* Target vs Actual */}
                        <td className="py-3 px-3.5">
                          <div className="flex items-center space-x-1.5">
                            {summary.avgTotalLeadTimeMs === 0 ? (
                              <span className="text-slate-400 text-xs">--</span>
                            ) : isDelayed ? (
                              <span className="inline-flex items-center space-x-1 text-rose-600 font-black text-xs font-mono">
                                <TrendingDown size={12} className="stroke-[2.5]" />
                                <span>+{formatDurationHuman(summary.varianceMs)}</span>
                              </span>
                            ) : isEarly ? (
                              <span className="inline-flex items-center space-x-1 text-emerald-600 font-black text-xs font-mono">
                                <TrendingUp size={12} className="stroke-[2.5]" />
                                <span>-{formatDurationHuman(Math.abs(summary.varianceMs))}</span>
                              </span>
                            ) : (
                              <span className="text-slate-700 font-bold text-xs font-mono">
                                On Target (±0h)
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Fastest / Slowest Run */}
                        <td className="py-3 px-3.5">
                          <div className="flex flex-col text-[10px] space-y-0.5 font-mono">
                            {summary.fastestOrderNum ? (
                              <div className="flex items-center space-x-1 text-emerald-700">
                                <span className="text-[8.5px] font-black uppercase text-emerald-500">Min:</span>
                                <span className="font-extrabold">{formatDurationHuman(summary.minLeadTimeMs)}</span>
                                <button
                                  type="button"
                                  onClick={() => onSelectPO(summary.fastestOrderNum!)}
                                  className="text-[9px] text-slate-500 hover:text-indigo-600 underline cursor-pointer"
                                  title="View order info"
                                >
                                  (#{toUpperCase(summary.fastestOrderNum)})
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-300">--</span>
                            )}

                            {summary.slowestOrderNum && summary.slowestOrderNum !== summary.fastestOrderNum && (
                              <div className="flex items-center space-x-1 text-slate-500">
                                <span className="text-[8.5px] font-black uppercase text-slate-400">Max:</span>
                                <span className="font-bold">{formatDurationHuman(summary.maxLeadTimeMs)}</span>
                                <button
                                  type="button"
                                  onClick={() => onSelectPO(summary.slowestOrderNum!)}
                                  className="text-[9px] text-slate-400 hover:text-indigo-600 underline cursor-pointer"
                                  title="View order info"
                                >
                                  (#{toUpperCase(summary.slowestOrderNum)})
                                </button>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Expand / Collapse Button */}
                        <td className="py-3 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => toggleExpand(summary.styleCode)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                            title={isExpanded ? 'Collapse all runs' : 'View all historical runs across months'}
                          >
                            {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                          </button>
                        </td>
                      </tr>

                      {/* Expanded Accordion: Complete Log of Runs Across All Months */}
                      {isExpanded && (
                        <tr className="bg-slate-50/90 border-b border-indigo-100">
                          <td colSpan={10} className="p-4 sm:p-5">
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-3xs space-y-3">
                              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 flex-wrap gap-2">
                                <div className="flex items-center space-x-2">
                                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                                    All-Time Production Runs Log for {summary.styleCode}
                                  </span>
                                  <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[9px] font-bold font-mono">
                                    {summary.orderLifecycles.length} Total Runs
                                  </span>
                                </div>
                                <span className="text-[10px] text-slate-400 font-semibold">
                                  Click any PO# to view schedule and process log
                                </span>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-[11px] min-w-[720px]">
                                  <thead>
                                    <tr className="text-[8.5px] font-black uppercase text-slate-400 border-b border-slate-100 pb-1">
                                      <th className="py-1.5 px-2">PO #</th>
                                      <th className="py-1.5 px-2">Due Month / Date</th>
                                      <th className="py-1.5 px-2">Customer</th>
                                      <th className="py-1.5 px-2">Qty</th>
                                      <th className="py-1.5 px-2">Line</th>
                                      <th className="py-1.5 px-2">Stage</th>
                                      <th className="py-1.5 px-2">Cutting Stay</th>
                                      <th className="py-1.5 px-2">Sewing Stay</th>
                                      <th className="py-1.5 px-2">Total Lead Time</th>
                                      <th className="py-1.5 px-2 text-center">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {summary.orderLifecycles.map(po => {
                                      const isPoFinished = po.finishGoodDate !== null;
                                      const poMonth = po.dueDate ? po.dueDate.substring(0, 7) : '--';
                                      return (
                                        <tr key={po.orderId} className="hover:bg-slate-50/60 transition-colors">
                                          <td className="py-2 px-2">
                                            <button
                                              type="button"
                                              onClick={() => onSelectPO(po.orderNumber)}
                                              className="font-extrabold text-indigo-600 hover:underline hover:text-indigo-800 flex items-center space-x-1 cursor-pointer"
                                            >
                                              <span>#{toUpperCase(po.orderNumber)}</span>
                                              <ExternalLink size={10} />
                                            </button>
                                          </td>
                                          <td className="py-2 px-2 font-mono text-[10px] text-slate-600">
                                            {po.dueDate || poMonth}
                                          </td>
                                          <td className="py-2 px-2 text-slate-600 font-medium truncate max-w-[120px]">
                                            {po.customer}
                                          </td>
                                          <td className="py-2 px-2 font-mono font-bold text-slate-800">
                                            {po.quantity.toLocaleString()}
                                          </td>
                                          <td className="py-2 px-2 font-mono text-slate-500 font-bold">
                                            {po.line || '--'}
                                          </td>
                                          <td className="py-2 px-2">
                                            <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                              po.status === 'Finish Good'
                                                ? 'bg-emerald-50 text-emerald-700'
                                                : po.status === 'Sewing'
                                                ? 'bg-amber-50 text-amber-700'
                                                : 'bg-sky-50 text-sky-700'
                                            }`}>
                                              {po.status}
                                            </span>
                                          </td>
                                          <td className="py-2 px-2 font-mono text-slate-700">
                                            {po.cuttingDurationMs > 0 ? formatDurationHuman(po.cuttingDurationMs) : '--'}
                                          </td>
                                          <td className="py-2 px-2 font-mono text-slate-700">
                                            {po.sewingDurationMs > 0 ? formatDurationHuman(po.sewingDurationMs) : '--'}
                                          </td>
                                          <td className="py-2 px-2 font-mono font-bold text-indigo-700">
                                            {(po.finishGoodDate !== null || po.status === 'Finish Good' || po.status === 'Completed') && po.totalLeadTimeMs > 0 ? (
                                              <span>{formatDurationHuman(po.totalLeadTimeMs)}</span>
                                            ) : (
                                              <span className="text-slate-400 font-normal">Ongoing (In Prod)</span>
                                            )}
                                          </td>
                                          <td className="py-2 px-2 text-center">
                                            {po.totalPVA === 'Early' ? (
                                              <span className="px-1.5 py-0.5 bg-purple-50 text-purple-700 rounded text-[9px] font-black">Early</span>
                                            ) : po.totalPVA === 'Late' ? (
                                              <span className="px-1.5 py-0.5 bg-rose-50 text-rose-700 rounded text-[9px] font-black">Late</span>
                                            ) : po.totalPVA === 'On Time' ? (
                                              <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded text-[9px] font-black">On Time</span>
                                            ) : (
                                              <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 rounded text-[9px] font-medium">In Progress</span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}

                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Table Footer with Summary Count */}
        <div className="p-4 bg-slate-50/70 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between text-[11px] text-slate-400 font-bold gap-2">
          <div className="flex items-center space-x-2">
            <span>Showing {filteredSummaries.length} distinct garment models</span>
            <span>•</span>
            <span className="text-indigo-600">{topStats.totalRuns} total historical production runs across all months</span>
          </div>
          <div>
            Click column headers to sort by Times Run, Average Cutting, Sewing, or Total Lead Time
          </div>
        </div>

      </div>

    </div>
  );
}
