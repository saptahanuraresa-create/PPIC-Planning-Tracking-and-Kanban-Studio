import React, { useMemo, useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronRight,
  Search,
  X,
  Calendar,
  Scissors,
  Layers,
  CheckCircle2,
  AlertTriangle,
  Crosshair,
  ArrowLeft,
  ArrowRight,
  Clock,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { ProductionOrder, ModelCatalogueItem, ModelLeadTimesMap } from '../types';
import {
  calculateStageDueDates,
  formatLocalDate,
  parseLocalDate,
  INDONESIAN_HOLIDAYS_SET,
  INDONESIAN_HOLIDAY_NAMES,
  getActualDateFromHistory,
  isDeliveredNextMonth,
} from '../utils/dateHelper';
import { isCmtOrder } from '../utils/modelHelper';
import { toUpperCase } from '../utils/textHelper';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { YearMonthPicker } from './YearMonthPicker';
import BuyerFilterSelect from './BuyerFilterSelect';

export interface TimelineDayCell {
  date: Date;
  dateStr: string;
  isCurrentMonth: boolean;
}

type StageType = 'cutting' | 'sewing' | 'fg';
type TimelineDisplayMode = 'pipeline' | 'stage';
type TimelineStatusFilter = 'all' | 'early_ontime' | 'late' | 'pending' | 'cant_deliver';
type TimelineDensity = 'compact' | 'comfortable' | 'wide';

interface ScheduleTimelineViewProps {
  orders: ProductionOrder[];
  days: TimelineDayCell[];
  selectedStage: StageType;
  monthFilter: string;
  availableMonths?: string[];
  offDays: string[];
  ovtDays: string[];
  showHolidays?: boolean;
  hasLine3?: boolean;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  isOrderCantDeliver: (o: ProductionOrder) => boolean;
  isOrderPlannedInMonth: (o: ProductionOrder, targetMonth: string) => boolean;
  onSelectOrder: (order: ProductionOrder) => void;
  onStageChange?: (stage: StageType) => void;
  onMonthChange?: (month: string) => void;
  buyerFilter?: string;
  availableBuyers?: string[];
  includeNoBuyer?: boolean;
  onBuyerChange?: (buyer: string) => void;
}

interface StageDates {
  planCut: string | null;
  actCut: string | null;
  planSew: string | null;
  actSew: string | null;
  planFG: string | null;
  actFG: string | null;
}

interface EnrichedTimelineOrder {
  order: ProductionOrder;
  label: string;
  lineKey: 'line1' | 'line2' | 'line3';
  isCmt: boolean;
  cantDeliver: boolean;
  isCrossMonth: boolean;
  isUnplanned: boolean;
  isNextMonthDelayed: boolean;
  dates: StageDates;
  primarySortDate: string;
  stageDeltaDays: number | null; // actual - plan for selectedStage
  fgDeltaDays: number | null; // actual - plan for FG
  cutDeltaDays: number | null;
  sewDeltaDays: number | null;
  summaryStatus: 'ontime' | 'early' | 'late' | 'next-month' | 'cant-deliver' | 'pending' | 'unplanned';
}

interface HoverTooltipState {
  item: EnrichedTimelineOrder;
  x: number;
  y: number;
}

const DENSITY_WIDTHS: Record<TimelineDensity, number> = {
  compact: 32,
  comfortable: 42,
  wide: 54,
};

const STICKY_LEFT_BASE_PX = 256;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const getLineKey = (line?: string | null): 'line1' | 'line2' | 'line3' => {
  const n = (line || '').replace(/\s+/g, '').toLowerCase();
  if (n === 'line1') return 'line1';
  if (n === 'line3') return 'line3';
  return 'line2';
};

const getDayLabelID = (date: Date): string => {
  switch (date.getDay()) {
    case 0: return 'Min';
    case 1: return 'Sen';
    case 2: return 'Sel';
    case 3: return 'Rab';
    case 4: return 'Kam';
    case 5: return 'Jum';
    case 6: return 'Sab';
    default: return '';
  }
};

const normalizeDateOnly = (raw?: string | null): string | null => {
  if (!raw) return null;
  const s = raw.split('T')[0];
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

const formatShortDate = (dateStr?: string | null): string => {
  if (!dateStr) return '—';
  try {
    const d = parseLocalDate(dateStr);
    return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
  } catch {
    return dateStr;
  }
};

const diffDays = (fromStr: string, toStr: string): number => {
  try {
    const a = parseLocalDate(fromStr).getTime();
    const b = parseLocalDate(toStr).getTime();
    return Math.round((b - a) / 86400000);
  } catch {
    return 0;
  }
};

const formatDelta = (delta: number | null): string => {
  if (delta === null) return '';
  if (delta === 0) return '0d';
  return delta > 0 ? `+${delta}d` : `${delta}d`;
};

const getStageLabel = (stage: StageType): string => {
  if (stage === 'cutting') return 'Cutting';
  if (stage === 'sewing') return 'Sewing';
  return 'FG';
};

const LINE_META: Record<'line1' | 'line2' | 'line3', { label: string; dotClass: string; headerBg: string; countClass: string }> = {
  line1: {
    label: 'Line 1',
    dotClass: 'bg-indigo-600',
    headerBg: 'bg-indigo-50/70',
    countClass: 'text-indigo-700',
  },
  line2: {
    label: 'Line 2',
    dotClass: 'bg-purple-600',
    headerBg: 'bg-purple-50/60',
    countClass: 'text-purple-700',
  },
  line3: {
    label: 'Line 3',
    dotClass: 'bg-amber-600',
    headerBg: 'bg-amber-50/70',
    countClass: 'text-amber-700',
  },
};

export default function ScheduleTimelineView({
  orders,
  days,
  selectedStage,
  monthFilter,
  availableMonths,
  offDays,
  ovtDays,
  showHolidays = true,
  hasLine3 = false,
  modelLeadTimes,
  modelCatalogue,
  isOrderCantDeliver,
  isOrderPlannedInMonth,
  onSelectOrder,
  onStageChange,
  onMonthChange,
  buyerFilter,
  availableBuyers,
  includeNoBuyer = false,
  onBuyerChange,
}: ScheduleTimelineViewProps) {
  const [displayMode, setDisplayMode] = useState<TimelineDisplayMode>('pipeline');
  const [statusFilter, setStatusFilter] = useState<TimelineStatusFilter>('all');
  const [density, setDensity] = useState<TimelineDensity>('comfortable');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedLines, setCollapsedLines] = useState<Record<string, boolean>>({});
  const [hoverTooltip, setHoverTooltip] = useState<HoverTooltipState | null>(null);
  const [hoveredRowKey, setHoveredRowKey] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Escape exits fullscreen cleanly (LIFO stack so OrderMiniDetailModal closes first if open)
  useEscapeKey(() => setIsFullscreen(false), isFullscreen);

  // Lock background scroll while fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  const dayColWidth = DENSITY_WIDTHS[density];
  const stickyWidthPx = displayMode === 'pipeline' ? STICKY_LEFT_BASE_PX : 234;

  const todayStr = useMemo(() => formatLocalDate(new Date()), []);

  const dayIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    days.forEach((d, idx) => map.set(d.dateStr, idx));
    return map;
  }, [days]);

  const firstDayStr = days.length > 0 ? days[0].dateStr : '';
  const lastDayStr = days.length > 0 ? days[days.length - 1].dateStr : '';
  const todayIndex = dayIndexMap.get(todayStr);

  const offDaysSet = useMemo(() => new Set(offDays), [offDays]);
  const ovtDaysSet = useMemo(() => new Set(ovtDays), [ovtDays]);

  const scrollToToday = () => {
    if (todayIndex === undefined || !scrollContainerRef.current) return;
    const container = scrollContainerRef.current;
    const targetLeft = todayIndex * dayColWidth - Math.max(120, (container.clientWidth - stickyWidthPx) / 2);
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  };

  useEffect(() => {
    setHoverTooltip(null);
  }, [displayMode, selectedStage, monthFilter, searchQuery, isFullscreen, statusFilter]);

  // Compute enriched orders before statusFilter so counts stay accurate
  const baseEnrichedOrders = useMemo<EnrichedTimelineOrder[]>(() => {
    const q = searchQuery.trim().toLowerCase();

    return orders
      .filter((o) => {
        if (!q) return true;
        const po = (o.orderNumber || o.id || '').toLowerCase();
        const style = (o.styleCode || '').toLowerCase();
        const color = (o.color || '').toLowerCase();
        const customer = (o.customer || '').toLowerCase();
        return po.includes(q) || style.includes(q) || color.includes(q) || customer.includes(q);
      })
      .map((order) => {
        const isCmt = isCmtOrder(order, modelLeadTimes, modelCatalogue);
        const stages = calculateStageDueDates(order.dueDate, offDays, ovtDays);

        const planCut = isCmt ? null : normalizeDateOnly(order.cuttingDueDate || stages.cuttingDueDate);
        const planSew = normalizeDateOnly(order.sewingDueDate || stages.sewingDueDate);
        const planFG = normalizeDateOnly(order.dueDate);

        const actCut = isCmt
          ? null
          : normalizeDateOnly(order.actualCuttingStart || getActualDateFromHistory(order, 'cutting'));
        const actSew = normalizeDateOnly(order.actualSewingStart || getActualDateFromHistory(order, 'sewing'));
        const actFG = normalizeDateOnly(order.actualFGFinishDate || getActualDateFromHistory(order, 'fg'));

        const cutDeltaDays = planCut && actCut ? diffDays(planCut, actCut) : null;
        const sewDeltaDays = planSew && actSew ? diffDays(planSew, actSew) : null;
        const fgDeltaDays = planFG && actFG ? diffDays(planFG, actFG) : null;

        const stagePlan = selectedStage === 'cutting' ? planCut : selectedStage === 'sewing' ? planSew : planFG;
        const stageAct = selectedStage === 'cutting' ? actCut : selectedStage === 'sewing' ? actSew : actFG;
        const stageDeltaDays =
          selectedStage === 'cutting' ? cutDeltaDays : selectedStage === 'sewing' ? sewDeltaDays : fgDeltaDays;

        // In pipeline mode, summarize based on FG status (the final delivery promise)
        const refPlan = displayMode === 'pipeline' ? planFG : stagePlan;
        const refAct = displayMode === 'pipeline' ? actFG : stageAct;
        const refDelta = displayMode === 'pipeline' ? fgDeltaDays : stageDeltaDays;

        const cantDeliver = isOrderCantDeliver(order);
        const isCrossMonth = monthFilter !== 'All' && !isOrderPlannedInMonth(order, monthFilter);
        const isUnplanned = Boolean(order.isUnplanned);

        const isNextMonthDelayed =
          monthFilter !== 'All' &&
          !cantDeliver &&
          ((displayMode === 'pipeline' || selectedStage === 'fg')
            ? isDeliveredNextMonth(order) ||
              (Boolean(refAct) && Boolean(refPlan) && refAct!.substring(0, 7) > monthFilter && refPlan!.substring(0, 7) === monthFilter)
            : Boolean(refAct) && Boolean(refPlan) && refAct!.substring(0, 7) > monthFilter && refPlan!.substring(0, 7) === monthFilter);

        let summaryStatus: EnrichedTimelineOrder['summaryStatus'] = 'pending';
        if (cantDeliver) {
          summaryStatus = 'cant-deliver';
        } else if (isNextMonthDelayed) {
          summaryStatus = 'next-month';
        } else if (refAct && refPlan) {
          if (refDelta === 0) summaryStatus = 'ontime';
          else if ((refDelta ?? 0) < 0) summaryStatus = 'early';
          else summaryStatus = 'late';
        } else if (refAct && !refPlan) {
          summaryStatus = 'unplanned';
        } else if (isUnplanned && !refPlan) {
          summaryStatus = 'unplanned';
        } else {
          summaryStatus = 'pending';
        }

        const primarySortDate =
          displayMode === 'stage'
            ? (stagePlan || stageAct || planFG || '9999-12-31')
            : (planCut || planSew || planFG || actCut || actSew || actFG || '9999-12-31');

        return {
          order,
          label: toUpperCase(order.orderNumber || order.id),
          lineKey: getLineKey(order.line),
          isCmt,
          cantDeliver,
          isCrossMonth,
          isUnplanned,
          isNextMonthDelayed,
          dates: { planCut, actCut, planSew, actSew, planFG, actFG },
          primarySortDate,
          stageDeltaDays,
          fgDeltaDays,
          cutDeltaDays,
          sewDeltaDays,
          summaryStatus,
        };
      });
  }, [
    orders,
    searchQuery,
    modelLeadTimes,
    modelCatalogue,
    offDays,
    ovtDays,
    selectedStage,
    monthFilter,
    displayMode,
    isOrderCantDeliver,
    isOrderPlannedInMonth,
  ]);

  const statusCounts = useMemo(() => {
    let early_ontime = 0;
    let late = 0;
    let pending = 0;
    let cant_deliver = 0;
    baseEnrichedOrders.forEach((it) => {
      if (it.summaryStatus === 'cant-deliver') cant_deliver++;
      else if (it.summaryStatus === 'late' || it.summaryStatus === 'next-month') late++;
      else if (it.summaryStatus === 'early' || it.summaryStatus === 'ontime') early_ontime++;
      else pending++;
    });
    return { all: baseEnrichedOrders.length, early_ontime, late, pending, cant_deliver };
  }, [baseEnrichedOrders]);

  const enrichedOrders = useMemo(() => {
    if (statusFilter === 'all') return baseEnrichedOrders;
    return baseEnrichedOrders.filter((it) => {
      if (statusFilter === 'cant_deliver') return it.summaryStatus === 'cant-deliver';
      if (statusFilter === 'late') return it.summaryStatus === 'late' || it.summaryStatus === 'next-month';
      if (statusFilter === 'early_ontime') return it.summaryStatus === 'early' || it.summaryStatus === 'ontime';
      return it.summaryStatus === 'pending' || it.summaryStatus === 'unplanned';
    });
  }, [baseEnrichedOrders, statusFilter]);

  const groupedLines = useMemo(() => {
    const groups: Record<'line1' | 'line2' | 'line3', EnrichedTimelineOrder[]> = {
      line1: [],
      line2: [],
      line3: [],
    };
    enrichedOrders.forEach((item) => groups[item.lineKey].push(item));

    (['line1', 'line2', 'line3'] as const).forEach((k) => {
      groups[k].sort((a, b) => {
        const cmp = a.primarySortDate.localeCompare(b.primarySortDate);
        if (cmp !== 0) return cmp;
        const fgCmp = (a.dates.planFG || '9999-12-31').localeCompare(b.dates.planFG || '9999-12-31');
        if (fgCmp !== 0) return fgCmp;
        return a.label.localeCompare(b.label);
      });
    });

    const showLine3 = hasLine3 || groups.line3.length > 0;
    const keys: Array<'line1' | 'line2' | 'line3'> = showLine3 ? ['line1', 'line2', 'line3'] : ['line1', 'line2'];
    return keys.map((key) => ({
      key,
      meta: LINE_META[key],
      items: groups[key],
      totalQty: groups[key].reduce((acc, it) => acc + (it.order.quantity || 0), 0),
    }));
  }, [enrichedOrders, hasLine3]);

  const totalWidth = days.length * dayColWidth;

  const toggleLineCollapse = (key: string) => {
    setCollapsedLines((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Clamped bar coordinates between any two date strings (handles start > end gracefully)
  const getClampedSegment = (rawA: string, rawB: string) => {
    if (!firstDayStr || !lastDayStr) return null;
    const startDate = rawA <= rawB ? rawA : rawB;
    const endDate = rawA <= rawB ? rawB : rawA;
    if (endDate < firstDayStr || startDate > lastDayStr) return null;

    const startIdx = startDate < firstDayStr ? 0 : (dayIndexMap.get(startDate) ?? 0);
    const endIdx = endDate > lastDayStr ? days.length - 1 : (dayIndexMap.get(endDate) ?? days.length - 1);

    const startCenter = startDate < firstDayStr ? 0 : startIdx * dayColWidth + dayColWidth / 2;
    const endCenter = endDate > lastDayStr ? totalWidth : endIdx * dayColWidth + dayColWidth / 2;

    return {
      left: startCenter,
      width: Math.max(4, endCenter - startCenter),
    };
  };

  const getMarkerCenter = (dateStr?: string | null): number | null => {
    if (!dateStr) return null;
    const idx = dayIndexMap.get(dateStr);
    if (idx === undefined) return null;
    return idx * dayColWidth + dayColWidth / 2;
  };

  const handleMouseMoveItem = (e: React.MouseEvent, item: EnrichedTimelineOrder) => {
    setHoverTooltip({ item, x: e.clientX, y: e.clientY });
  };

  const renderVarianceReadout = (item: EnrichedTimelineOrder) => {
    const delta = displayMode === 'pipeline' ? item.fgDeltaDays : item.stageDeltaDays;
    if (item.summaryStatus === 'cant-deliver') {
      return <span className="text-[9.5px] font-bold text-rose-700 whitespace-nowrap">Can't Del.</span>;
    }
    if (item.summaryStatus === 'next-month') {
      return <span className="text-[9.5px] font-bold text-amber-700 whitespace-nowrap">Next Mo</span>;
    }
    if (item.summaryStatus === 'early' && delta !== null) {
      return <span className="text-[9.5px] font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">{delta}d</span>;
    }
    if (item.summaryStatus === 'ontime') {
      return <span className="text-[9.5px] font-bold text-emerald-700 whitespace-nowrap">On time</span>;
    }
    if (item.summaryStatus === 'late' && delta !== null) {
      return <span className="text-[9.5px] font-mono tabular-nums font-bold text-rose-700 whitespace-nowrap">+{delta}d</span>;
    }
    if (item.summaryStatus === 'unplanned') {
      return <span className="text-[9.5px] font-semibold text-purple-700 whitespace-nowrap">Unplan</span>;
    }
    return <span className="text-[9.5px] font-medium text-slate-400 whitespace-nowrap">Pending</span>;
  };

  const renderRowSubTag = (item: EnrichedTimelineOrder) => {
    if (item.isCrossMonth && item.dates.planFG) {
      return (
        <span className="text-[9px] font-semibold text-indigo-700 whitespace-nowrap shrink-0">
          Plan {formatShortDate(item.dates.planFG)}
        </span>
      );
    }
    if (item.isCmt) {
      return <span className="text-[9px] font-semibold text-sky-700 whitespace-nowrap shrink-0">CMT</span>;
    }
    return null;
  };

  const renderPipelineTrack = (item: EnrichedTimelineOrder) => {
    const { planCut, actCut, planSew, actSew, planFG, actFG } = item.dates;

    // Clipped edges detection
    const allPlans = [planCut, planSew, planFG].filter((d): d is string => Boolean(d));
    const allActuals = [actCut, actSew, actFG].filter((d): d is string => Boolean(d));
    const earliestDate = [...allPlans, ...allActuals].reduce<string | null>((min, d) => (!min || d < min ? d : min), null);
    const latestDate = [...allPlans, ...allActuals].reduce<string | null>((max, d) => (!max || d > max ? d : max), null);

    const leftClipDate = earliestDate && firstDayStr && earliestDate < firstDayStr ? earliestDate : null;
    const rightClipDate = latestDate && lastDayStr && latestDate > lastDayStr ? latestDate : null;

    // Plan phase segments (top sub-track: y=9, height=16)
    const planCutSewSeg = planCut && planSew ? getClampedSegment(planCut, planSew) : null;
    const planSewFGSeg = planSew && planFG ? getClampedSegment(planSew, planFG) : null;

    // Actual phase segments (bottom sub-track: y=33, height=14)
    const actCutSewSeg = actCut && actSew ? getClampedSegment(actCut, actSew) : null;
    const actSewFGSeg = actSew && actFG ? getClampedSegment(actSew, actFG) : null;
    const actCutFGDirectSeg = !actSew && actCut && actFG ? getClampedSegment(actCut, actFG) : null;

    // Late slip bar from Plan FG -> Actual FG (only when finished after plan)
    const fgSlipSeg =
      !item.cantDeliver && planFG && actFG && actFG > planFG
        ? getClampedSegment(planFG, actFG)
        : null;

    // Milestone horizontal centers
    const planCutX = getMarkerCenter(planCut);
    const planSewX = getMarkerCenter(planSew);
    const planFGX = getMarkerCenter(planFG);

    const actCutX = getMarkerCenter(actCut);
    const actSewX = getMarkerCenter(actSew);
    const actFGX = getMarkerCenter(actFG);

    const capSize = density === 'compact' ? 18 : 20;
    const actCapSize = density === 'compact' ? 17 : 19;

    const fgIsLate = Boolean(planFG && actFG && actFG > planFG);
    const cutIsLate = Boolean(planCut && actCut && actCut > planCut);
    const sewIsLate = Boolean(planSew && actSew && actSew > planSew);

    return (
      <div className="relative h-full w-full">
        {/* Subtle horizontal divider between Plan and Actual sub-tracks */}
        <div className="absolute left-0 right-0 top-[29px] border-t border-dashed border-slate-200/70 pointer-events-none" />

        {/* Vertical Plan FG Deadline Guide Tick spanning into Actual row */}
        {planFGX !== null && (
          <div
            className={`absolute top-[19px] h-[30px] w-[1.5px] pointer-events-none z-[2] ${
              item.cantDeliver
                ? 'bg-rose-400/80'
                : fgIsLate
                  ? 'bg-rose-400/70'
                  : item.isNextMonthDelayed
                    ? 'bg-amber-500/70'
                    : 'bg-emerald-500/45'
            }`}
            style={{ left: planFGX - 0.75 }}
          />
        )}

        {/* ===== TOP SUB-TRACK: PLAN ===== */}
        {planCutSewSeg && (
          <div
            className="absolute top-[10px] h-[12px] bg-blue-100/90 border-y border-blue-300/90 z-[3]"
            style={{ left: planCutSewSeg.left, width: planCutSewSeg.width }}
          />
        )}
        {planSewFGSeg && (
          <div
            className={`absolute top-[10px] h-[12px] border-y z-[3] ${
              item.cantDeliver
                ? 'bg-rose-50/90 border-rose-300 border-dashed'
                : 'bg-amber-100/90 border-amber-300/90'
            }`}
            style={{ left: planSewFGSeg.left, width: planSewFGSeg.width }}
          />
        )}

        {/* Planned Milestones */}
        {planCutX !== null && (
          <div
            className="absolute top-[6px] rounded-[4px] bg-blue-50 border-[1.5px] border-blue-400 text-blue-900 flex items-center justify-center text-[9px] font-bold font-mono select-none z-[5]"
            style={{ width: capSize, height: capSize, left: planCutX - capSize / 2 }}
          >
            C
          </div>
        )}
        {planSewX !== null && (
          <div
            className="absolute top-[6px] rounded-[4px] bg-amber-50 border-[1.5px] border-amber-400 text-amber-900 flex items-center justify-center text-[9px] font-bold font-mono select-none z-[5]"
            style={{ width: capSize, height: capSize, left: planSewX - capSize / 2 }}
          >
            S
          </div>
        )}
        {planFGX !== null && (
          <div
            className={`absolute top-[6px] rounded-[4px] border-[1.5px] flex items-center justify-center text-[9px] font-bold font-mono select-none z-[6] ${
              item.cantDeliver
                ? 'bg-rose-600 border-rose-700 text-white'
                : 'bg-emerald-50 border-emerald-500 text-emerald-900'
            }`}
            style={{ width: capSize, height: capSize, left: planFGX - capSize / 2 }}
          >
            {item.cantDeliver ? '!' : 'F'}
          </div>
        )}

        {/* ===== BOTTOM SUB-TRACK: ACTUAL ===== */}
        {actCutSewSeg && (
          <div
            className="absolute top-[36px] h-[10px] bg-blue-500/80 rounded-l-[2px] z-[3]"
            style={{ left: actCutSewSeg.left, width: actCutSewSeg.width }}
          />
        )}
        {actSewFGSeg && (
          <div
            className={`absolute top-[36px] h-[10px] rounded-r-[2px] z-[3] ${
              item.isNextMonthDelayed
                ? 'bg-amber-400/90'
                : fgIsLate
                  ? 'bg-rose-400/85'
                  : 'bg-emerald-500/80'
            }`}
            style={{ left: actSewFGSeg.left, width: actSewFGSeg.width }}
          />
        )}
        {actCutFGDirectSeg && (
          <div
            className={`absolute top-[36px] h-[10px] rounded-[2px] z-[3] ${
              fgIsLate ? 'bg-rose-400/80' : 'bg-emerald-500/75'
            }`}
            style={{ left: actCutFGDirectSeg.left, width: actCutFGDirectSeg.width }}
          />
        )}

        {/* Late Slip Highlight Strip from Plan FG deadline to Actual FG */}
        {fgSlipSeg && (
          <div
            className={`absolute top-[39px] h-[4px] rounded-full z-[4] ${
              item.isNextMonthDelayed ? 'bg-amber-500' : 'bg-rose-600'
            }`}
            style={{ left: fgSlipSeg.left, width: fgSlipSeg.width }}
          />
        )}

        {/* Actual Milestones */}
        {actCutX !== null && (
          <div
            className={`absolute top-[32px] rounded-[4px] text-white flex items-center justify-center text-[8.5px] font-bold font-mono select-none z-[5] ${
              cutIsLate ? 'bg-rose-600 ring-1 ring-rose-200' : 'bg-blue-600'
            }`}
            style={{ width: actCapSize, height: actCapSize, left: actCutX - actCapSize / 2 }}
          >
            C
          </div>
        )}
        {actSewX !== null && (
          <div
            className={`absolute top-[32px] rounded-[4px] text-white flex items-center justify-center text-[8.5px] font-bold font-mono select-none z-[5] ${
              sewIsLate ? 'bg-rose-600 ring-1 ring-rose-200' : 'bg-amber-600'
            }`}
            style={{ width: actCapSize, height: actCapSize, left: actSewX - actCapSize / 2 }}
          >
            S
          </div>
        )}
        {actFGX !== null && (
          <div
            className={`absolute top-[32px] rounded-[4px] flex items-center justify-center text-[8.5px] font-bold font-mono select-none z-[6] ${
              item.isNextMonthDelayed
                ? 'bg-amber-500 text-amber-950'
                : fgIsLate
                  ? 'bg-rose-600 text-white'
                  : 'bg-emerald-600 text-white'
            }`}
            style={{ width: actCapSize, height: actCapSize, left: actFGX - actCapSize / 2 }}
          >
            F
          </div>
        )}

        {/* Edge overflow indicators */}
        {leftClipDate && (
          <span className="absolute left-1 top-[2px] inline-flex items-center gap-0.5 text-[8px] font-mono font-bold text-slate-600 bg-white/95 border border-slate-200 rounded px-1 leading-tight z-[8]">
            <ArrowLeft size={8} />
            {formatShortDate(leftClipDate)}
          </span>
        )}
        {rightClipDate && (
          <span
            className={`absolute right-1 top-[2px] inline-flex items-center gap-0.5 text-[8px] font-mono font-bold rounded px-1 leading-tight z-[8] border ${
              item.isNextMonthDelayed
                ? 'bg-amber-50 text-amber-900 border-amber-300'
                : 'bg-white/95 text-slate-600 border-slate-200'
            }`}
          >
            {formatShortDate(rightClipDate)}
            <ArrowRight size={8} />
          </span>
        )}
      </div>
    );
  };

  const renderSelectedStageTrack = (item: EnrichedTimelineOrder) => {
    const planDate =
      selectedStage === 'cutting'
        ? item.dates.planCut
        : selectedStage === 'sewing'
          ? item.dates.planSew
          : item.dates.planFG;
    const actDate =
      selectedStage === 'cutting'
        ? item.dates.actCut
        : selectedStage === 'sewing'
          ? item.dates.actSew
          : item.dates.actFG;

    const stageTheme =
      selectedStage === 'cutting'
        ? { planClass: 'bg-blue-50 border-blue-400 text-blue-900', barEarly: 'bg-blue-400/70', actEarly: 'bg-blue-600 text-white' }
        : selectedStage === 'sewing'
          ? { planClass: 'bg-amber-50 border-amber-400 text-amber-900', barEarly: 'bg-amber-400/80', actEarly: 'bg-amber-600 text-white' }
          : { planClass: 'bg-emerald-50 border-emerald-500 text-emerald-900', barEarly: 'bg-emerald-400/80', actEarly: 'bg-emerald-600 text-white' };

    const varianceSeg = planDate && actDate && planDate !== actDate ? getClampedSegment(planDate, actDate) : null;
    const planX = getMarkerCenter(planDate);
    const actX = getMarkerCenter(actDate);
    const sameDay = Boolean(planDate && actDate && planDate === actDate);

    const isLate = (item.stageDeltaDays ?? 0) > 0;
    const isEarly = (item.stageDeltaDays ?? 0) < 0;
    const deltaText = formatDelta(item.stageDeltaDays);

    return (
      <div className="relative h-full w-full flex items-center">
        {/* Horizontal connecting bar between Plan and Actual */}
        {varianceSeg && (
          <div
            className={`absolute top-1/2 -translate-y-1/2 h-[8px] rounded-full z-[3] ${
              item.isNextMonthDelayed
                ? 'bg-amber-300'
                : isLate
                  ? 'bg-rose-300'
                  : stageTheme.barEarly
            }`}
            style={{ left: varianceSeg.left, width: varianceSeg.width }}
          />
        )}

        {sameDay && planX !== null ? (
          <div
            className={`absolute top-1/2 -translate-y-1/2 h-[22px] px-1.5 min-w-[30px] rounded-[4px] flex items-center justify-center gap-0.5 text-[9px] font-bold font-mono select-none z-[5] ${
              item.cantDeliver ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
            }`}
            style={{ left: planX - 15 }}
          >
            <CheckCircle2 size={10} />
            <span>0d</span>
          </div>
        ) : (
          <>
            {planX !== null && (
              <div
                className={`absolute top-1/2 -translate-y-1/2 h-[22px] w-[22px] rounded-[4px] border-[1.5px] flex items-center justify-center text-[9px] font-bold font-mono select-none z-[5] ${
                  item.cantDeliver ? 'bg-rose-600 border-rose-700 text-white' : stageTheme.planClass
                }`}
                style={{ left: planX - 11 }}
              >
                {item.cantDeliver ? '!' : 'P'}
              </div>
            )}
            {actX !== null && (
              <div
                className={`absolute top-1/2 -translate-y-1/2 h-[22px] px-1.5 min-w-[26px] rounded-[4px] flex items-center justify-center text-[9px] font-bold font-mono select-none z-[6] ${
                  item.isNextMonthDelayed
                    ? 'bg-amber-500 text-amber-950'
                    : isLate
                      ? 'bg-rose-600 text-white'
                      : isEarly
                        ? stageTheme.actEarly
                        : 'bg-purple-600 text-white'
                }`}
                style={{ left: actX - 13 }}
              >
                {deltaText || 'A'}
              </div>
            )}
          </>
        )}

        {/* Clipped indicators */}
        {((planDate && planDate < firstDayStr) || (actDate && actDate < firstDayStr)) && (
          <span className="absolute left-1 top-1/2 -translate-y-1/2 inline-flex items-center gap-0.5 text-[8px] font-mono font-bold text-slate-600 bg-white/95 border border-slate-200 rounded px-1 leading-tight z-[8]">
            <ArrowLeft size={8} />
            {formatShortDate(planDate && planDate < firstDayStr ? planDate : actDate)}
          </span>
        )}
        {((planDate && planDate > lastDayStr) || (actDate && actDate > lastDayStr)) && (
          <span
            className={`absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center gap-0.5 text-[8px] font-mono font-bold rounded px-1 leading-tight z-[8] border ${
              item.isNextMonthDelayed
                ? 'bg-amber-50 text-amber-900 border-amber-300'
                : 'bg-white/95 text-slate-600 border-slate-200'
            }`}
          >
            {formatShortDate(actDate && actDate > lastDayStr ? actDate : planDate)}
            <ArrowRight size={8} />
          </span>
        )}
      </div>
    );
  };

  const timelineContent = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[90] bg-white flex flex-col w-screen h-screen overflow-hidden'
          : 'bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col'
      }
    >
      {/* Controls Toolbar */}
      <div className="px-3.5 sm:px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 bg-white shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-2">
            <Calendar size={15} className="text-indigo-600 shrink-0" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 whitespace-nowrap">
              Schedule Timeline
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
              {enrichedOrders.length} PO{enrichedOrders.length === 1 ? '' : 's'}
            </span>
          </div>

          {/* Fullscreen quick Month & Stage controls */}
          {isFullscreen && onMonthChange && availableMonths && availableMonths.length > 0 && (
            <YearMonthPicker
              value={monthFilter}
              onChange={onMonthChange}
              availableMonths={availableMonths}
              variant="dropdown"
              triggerClassName="py-1 px-2.5 text-[11px] rounded-lg font-bold h-[30px]"
            />
          )}

          {isFullscreen && onStageChange && (
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              {(['cutting', 'sewing', 'fg'] as StageType[]).map((stg) => {
                const active = selectedStage === stg;
                return (
                  <button
                    key={stg}
                    type="button"
                    onClick={() => onStageChange(stg)}
                    className={`px-2 py-1 rounded-md text-[10.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-white text-slate-900 border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    {getStageLabel(stg)}
                  </button>
                );
              })}
            </div>
          )}

          {isFullscreen && onBuyerChange && availableBuyers && (
            <BuyerFilterSelect
              value={buyerFilter || 'All'}
              onChange={onBuyerChange}
              buyers={availableBuyers}
              includeNoBuyer={includeNoBuyer}
              variant="inline"
              className="h-[30px] rounded-lg"
            />
          )}

          {/* Full Pipeline vs Selected Stage */}
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setDisplayMode('pipeline')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                displayMode === 'pipeline'
                  ? 'bg-white text-slate-900 border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              <Layers size={12} />
              <span>Full Pipeline</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('stage')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                displayMode === 'stage'
                  ? 'bg-white text-slate-900 border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              {selectedStage === 'cutting' ? (
                <Scissors size={12} />
              ) : selectedStage === 'sewing' ? (
                <Clock size={12} />
              ) : (
                <CheckCircle2 size={12} />
              )}
              <span>{getStageLabel(selectedStage)} Only</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Density Toggle */}
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200" title="Column width zoom">
            {([
              { id: 'compact', label: 'S' },
              { id: 'comfortable', label: 'M' },
              { id: 'wide', label: 'L' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDensity(opt.id)}
                className={`w-[24px] py-1 rounded-md text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                  density === opt.id
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-500 hover:text-slate-900 border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search PO, style, color..."
              className="pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-400 focus:bg-white w-[175px] sm:w-[205px]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {todayIndex !== undefined && (
            <button
              type="button"
              onClick={scrollToToday}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              title="Scroll to today's column"
            >
              <Crosshair size={12} className="text-indigo-600" />
              <span>Today</span>
            </button>
          )}

          {/* Full Screen Toggle (Timeline Only) */}
          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              isFullscreen
                ? 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title={isFullscreen ? 'Exit full screen (Esc)' : 'Expand timeline to full screen'}
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            <span>{isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
          </button>
        </div>
      </div>

      {/* Status Filter + Clear Legend Strip */}
      <div className="px-3.5 sm:px-4 py-2 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-[10.5px] shrink-0">
        {/* Interactive Status Quick-Filters */}
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            { id: 'all', label: 'All', count: statusCounts.all, activeClass: 'bg-slate-800 text-white border-slate-800' },
            { id: 'early_ontime', label: 'On Time / Early', count: statusCounts.early_ontime, activeClass: 'bg-emerald-600 text-white border-emerald-600' },
            { id: 'late', label: 'Late', count: statusCounts.late, activeClass: 'bg-rose-600 text-white border-rose-600' },
            { id: 'pending', label: 'Pending', count: statusCounts.pending, activeClass: 'bg-slate-600 text-white border-slate-600' },
            { id: 'cant_deliver', label: "Can't Del.", count: statusCounts.cant_deliver, activeClass: 'bg-rose-700 text-white border-rose-700' },
          ] as const).map((chip) => {
            const isActive = statusFilter === chip.id;
            if (chip.id === 'cant_deliver' && chip.count === 0 && !isActive) return null;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStatusFilter(chip.id)}
                className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  isActive
                    ? chip.activeClass
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{chip.label}</span>
                <span className={`font-mono tabular-nums text-[9.5px] ${isActive ? 'opacity-90' : 'text-slate-400'}`}>
                  {chip.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Unboxed Visual Key */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-600">
          {displayMode === 'pipeline' ? (
            <>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="font-mono font-bold text-slate-500">P</span>
                <span className="w-5 h-2 rounded-[2px] bg-blue-100 border border-blue-300" />
                <span className="w-5 h-2 rounded-[2px] bg-amber-100 border border-amber-300" />
                <span>Plan (C→S→F)</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="font-mono font-bold text-indigo-600">A</span>
                <span className="w-5 h-2 rounded-[2px] bg-blue-500" />
                <span className="w-5 h-2 rounded-[2px] bg-emerald-500" />
                <span>Actual</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="w-4 h-1.5 rounded-full bg-rose-600" />
                <span>Late slip</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="w-[2px] h-3 bg-emerald-500/70 inline-block" />
                <span>FG due</span>
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="w-3.5 h-3.5 rounded-[3px] border-[1.5px] border-slate-400 bg-slate-50 text-[8px] font-mono font-bold text-slate-700 flex items-center justify-center">P</span>
                <span>Plan</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="w-3.5 h-3.5 rounded-[3px] bg-emerald-600 text-[8px] font-mono font-bold text-white flex items-center justify-center">0</span>
                <span>On time / early</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="w-3.5 h-3.5 rounded-[3px] bg-rose-600 text-[8px] font-mono font-bold text-white flex items-center justify-center">+</span>
                <span>Late</span>
              </span>
            </>
          )}
          <span className="text-slate-400 hidden md:inline whitespace-nowrap">• Click row to inspect / delete</span>
        </div>
      </div>

      {/* Main Scrollable Gantt Grid */}
      {enrichedOrders.length === 0 ? (
        <div className="py-16 px-6 text-center flex flex-col items-center justify-center gap-2 flex-1">
          <AlertTriangle size={22} className="text-slate-400" />
          <p className="text-sm font-semibold text-slate-700">No orders match the current timeline filters</p>
          <p className="text-xs text-slate-500">
            {searchQuery || statusFilter !== 'all'
              ? 'Try clearing your search or switching the status filter back to All.'
              : 'Try switching months, stages, or tag filters to display scheduled orders.'}
          </p>
          {(searchQuery || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="mt-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Reset Timeline Filters
            </button>
          )}
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          className={`overflow-x-auto overflow-y-auto relative ${isFullscreen ? 'flex-1 min-h-0' : 'max-h-[72vh]'}`}
        >
          <div style={{ minWidth: `${stickyWidthPx + totalWidth}px` }} className="w-max">
            {/* Sticky Date Header Row */}
            <div className="flex sticky top-0 z-30 bg-slate-50 border-b border-slate-200">
              <div
                style={{ width: stickyWidthPx }}
                className="shrink-0 sticky left-0 z-40 bg-slate-50 border-r border-slate-200 flex items-stretch"
              >
                <div className="flex-1 min-w-0 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-600 truncate">
                    Order / Style
                  </span>
                  <span className="text-[10px] font-mono tabular-nums text-slate-500 uppercase shrink-0">
                    Qty / Δ
                  </span>
                </div>
                {displayMode === 'pipeline' && (
                  <div className="w-[22px] shrink-0 border-l border-slate-200/80 flex items-center justify-center text-[8.5px] font-mono font-bold text-slate-400">
                    TR
                  </div>
                )}
              </div>

              <div className="flex" style={{ width: totalWidth }}>
                {days.map(({ date, dateStr, isCurrentMonth }, idx) => {
                  const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                  const isHoliday = showHolidays && INDONESIAN_HOLIDAYS_SET.has(dateStr);
                  const isCustomOff = offDaysSet.has(dateStr);
                  const isOvt = ovtDaysSet.has(dateStr);
                  const isOffDay = (isWeekend || isHoliday || isCustomOff) && !isOvt;
                  const isToday = dateStr === todayStr;
                  const showMonthPrefix = !isCurrentMonth || idx === 0 || date.getDate() === 1;
                  const holidayName = isHoliday ? INDONESIAN_HOLIDAY_NAMES[dateStr] : undefined;

                  return (
                    <div
                      key={dateStr}
                      style={{ width: dayColWidth }}
                      title={
                        isOvt
                          ? `${dateStr} — Overtime Working Day`
                          : holidayName
                            ? `${dateStr} — ${holidayName}`
                            : isCustomOff
                              ? `${dateStr} — Custom Off Day`
                              : dateStr
                      }
                      className={`shrink-0 border-r border-slate-200/70 py-1.5 flex flex-col items-center justify-center select-none ${
                        isToday
                          ? 'bg-indigo-600 text-white'
                          : isOffDay
                            ? 'bg-rose-50/70 text-rose-700'
                            : isOvt
                              ? 'bg-amber-50 text-amber-800'
                              : !isCurrentMonth
                                ? 'bg-slate-100/70 text-slate-400'
                                : 'text-slate-700'
                      }`}
                    >
                      <span className={`text-[8px] font-semibold leading-tight uppercase ${isToday ? 'text-indigo-100' : ''}`}>
                        {getDayLabelID(date)}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums font-bold leading-tight">
                        {date.getDate()}
                      </span>
                      <span className={`text-[7.5px] font-mono uppercase leading-tight h-[10px] ${isToday ? 'text-indigo-100' : 'text-slate-400'}`}>
                        {showMonthPrefix ? SHORT_MONTHS[date.getMonth()] : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Line Groups & Rows */}
            {groupedLines.map(({ key, meta, items, totalQty }) => {
              const isCollapsed = Boolean(collapsedLines[key]);
              return (
                <div key={key}>
                  <button
                    type="button"
                    onClick={() => toggleLineCollapse(key)}
                    className={`w-full flex items-center border-b border-slate-200 ${meta.headerBg} hover:brightness-[0.98] transition-all cursor-pointer text-left`}
                  >
                    <div
                      style={{ width: stickyWidthPx }}
                      className={`shrink-0 sticky left-0 z-20 ${meta.headerBg} border-r border-slate-200 px-3 py-2 flex items-center justify-between gap-2`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isCollapsed ? (
                          <ChevronRight size={13} className="text-slate-500 shrink-0" />
                        ) : (
                          <ChevronDown size={13} className="text-slate-500 shrink-0" />
                        )}
                        <span className={`h-2 w-2 rounded-full shrink-0 ${meta.dotClass}`} />
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-800 whitespace-nowrap">
                          {meta.label}
                        </span>
                      </span>
                      <span className={`text-[10px] font-mono tabular-nums font-semibold whitespace-nowrap ${meta.countClass}`}>
                        {items.length} PO · {totalQty.toLocaleString()} pcs
                      </span>
                    </div>
                    <div className="flex-1 h-[32px]" />
                  </button>

                  {!isCollapsed &&
                    (items.length === 0 ? (
                      <div className="flex border-b border-slate-100 text-[11px] text-slate-400">
                        <div
                          style={{ width: stickyWidthPx }}
                          className="shrink-0 sticky left-0 z-20 bg-white border-r border-slate-200 px-3 py-2.5 italic"
                        >
                          No orders on {meta.label}
                        </div>
                        <div style={{ width: totalWidth }} className="h-[34px] bg-slate-50/30" />
                      </div>
                    ) : (
                      items.map((item) => {
                        const rowKey = `${item.order.id}-${item.label}`;
                        const isHovered = hoveredRowKey === rowKey;
                        const rowHeightClass = displayMode === 'pipeline' ? 'h-[58px]' : 'h-[40px]';

                        return (
                          <div
                            key={rowKey}
                            onClick={() => onSelectOrder(item.order)}
                            onMouseEnter={() => setHoveredRowKey(rowKey)}
                            onMouseMove={(e) => handleMouseMoveItem(e, item)}
                            onMouseLeave={() => {
                              setHoveredRowKey(null);
                              setHoverTooltip(null);
                            }}
                            className={`flex border-b border-slate-200/75 transition-colors cursor-pointer ${rowHeightClass} ${
                              isHovered ? 'bg-indigo-50/40' : 'bg-white'
                            }`}
                          >
                            {/* Sticky Left PO Cell */}
                            <div
                              style={{ width: stickyWidthPx }}
                              className={`shrink-0 sticky left-0 z-20 border-r border-slate-200 flex items-stretch transition-colors ${
                                isHovered ? 'bg-indigo-50/80' : 'bg-white'
                              }`}
                            >
                              <div className="flex-1 min-w-0 px-3 flex items-center justify-between gap-2">
                                <div className="min-w-0 flex flex-col justify-center">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[11.5px] font-bold font-mono text-slate-900 truncate">
                                      {item.label}
                                    </span>
                                    {renderRowSubTag(item)}
                                  </div>
                                  <span className="text-[10px] text-slate-500 truncate">
                                    {item.order.styleCode || '—'}
                                    {item.order.color ? ` · ${item.order.color}` : ''}
                                  </span>
                                </div>
                                <div className="flex flex-col items-end justify-center shrink-0">
                                  <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-800 leading-tight">
                                    {(item.order.quantity || 0).toLocaleString()}
                                  </span>
                                  {renderVarianceReadout(item)}
                                </div>
                              </div>

                              {/* Dedicated explicit P / A track label gutter */}
                              {displayMode === 'pipeline' && (
                                <div className="w-[22px] shrink-0 border-l border-slate-100 flex flex-col items-center justify-between py-2 select-none">
                                  <span className="text-[9px] font-mono font-bold text-slate-500 leading-none" title="Planned track">
                                    P
                                  </span>
                                  <span className="text-[9px] font-mono font-bold text-indigo-600 leading-none" title="Actual track">
                                    A
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Timeline Grid Cell Area */}
                            <div style={{ width: totalWidth }} className="relative shrink-0">
                              {/* Vertical Day Stripes */}
                              <div className="absolute inset-0 flex pointer-events-none">
                                {days.map(({ date, dateStr, isCurrentMonth }) => {
                                  const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                                  const isHoliday = showHolidays && INDONESIAN_HOLIDAYS_SET.has(dateStr);
                                  const isCustomOff = offDaysSet.has(dateStr);
                                  const isOvt = ovtDaysSet.has(dateStr);
                                  const isOffDay = (isWeekend || isHoliday || isCustomOff) && !isOvt;
                                  const isToday = dateStr === todayStr;

                                  return (
                                    <div
                                      key={dateStr}
                                      style={{ width: dayColWidth }}
                                      className={`shrink-0 h-full border-r border-slate-100 ${
                                        isToday
                                          ? 'bg-indigo-50/75'
                                          : isOffDay
                                            ? 'bg-rose-50/45'
                                            : isOvt
                                              ? 'bg-amber-50/40'
                                              : !isCurrentMonth
                                                ? 'bg-slate-50/70'
                                                : ''
                                      }`}
                                    />
                                  );
                                })}
                              </div>

                              {/* Today vertical line */}
                              {todayIndex !== undefined && (
                                <div
                                  className="absolute top-0 bottom-0 w-[1.5px] bg-indigo-500/75 pointer-events-none z-[1]"
                                  style={{ left: todayIndex * dayColWidth + dayColWidth / 2 }}
                                />
                              )}

                              <div className="relative z-[4] h-full w-full">
                                {displayMode === 'pipeline'
                                  ? renderPipelineTrack(item)
                                  : renderSelectedStageTrack(item)}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    ))}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Floating Hover Tooltip */}
      {hoverTooltip && (
        <div
          className="fixed z-[95] pointer-events-none bg-slate-900 text-white rounded-lg border border-slate-700 px-3 py-2 text-[11px] shadow-lg max-w-[290px]"
          style={{
            left: Math.min(window.innerWidth - 305, hoverTooltip.x + 16),
            top: Math.min(window.innerHeight - 175, Math.max(12, hoverTooltip.y + 14)),
          }}
        >
          <div className="flex items-center justify-between gap-3 pb-1 mb-1 border-b border-slate-700/80">
            <span className="font-mono font-bold text-white">{hoverTooltip.item.label}</span>
            <span className="font-mono tabular-nums text-slate-300">
              {(hoverTooltip.item.order.quantity || 0).toLocaleString()} pcs
            </span>
          </div>
          <div className="text-slate-300 text-[10px] mb-1.5 truncate">
            {hoverTooltip.item.order.styleCode || '—'}
            {hoverTooltip.item.order.color ? ` · ${hoverTooltip.item.order.color}` : ''}
          </div>
          <div className="grid grid-cols-[44px_1fr_1fr_38px] gap-x-2 gap-y-0.5 text-[10px] font-mono tabular-nums items-center">
            <span className="text-slate-400">Stage</span>
            <span className="text-slate-400">Plan</span>
            <span className="text-slate-400">Actual</span>
            <span className="text-slate-400 text-right">Δ</span>

            {!hoverTooltip.item.isCmt && (
              <>
                <span className="text-blue-300 font-semibold">Cut</span>
                <span>{formatShortDate(hoverTooltip.item.dates.planCut)}</span>
                <span className={hoverTooltip.item.dates.actCut ? 'text-white' : 'text-slate-500'}>
                  {formatShortDate(hoverTooltip.item.dates.actCut)}
                </span>
                <span
                  className={`text-right font-bold ${
                    hoverTooltip.item.cutDeltaDays === null
                      ? 'text-slate-500'
                      : hoverTooltip.item.cutDeltaDays > 0
                        ? 'text-rose-400'
                        : 'text-emerald-400'
                  }`}
                >
                  {formatDelta(hoverTooltip.item.cutDeltaDays) || '—'}
                </span>
              </>
            )}

            <span className="text-amber-300 font-semibold">Sew</span>
            <span>{formatShortDate(hoverTooltip.item.dates.planSew)}</span>
            <span className={hoverTooltip.item.dates.actSew ? 'text-white' : 'text-slate-500'}>
              {formatShortDate(hoverTooltip.item.dates.actSew)}
            </span>
            <span
              className={`text-right font-bold ${
                hoverTooltip.item.sewDeltaDays === null
                  ? 'text-slate-500'
                  : hoverTooltip.item.sewDeltaDays > 0
                    ? 'text-rose-400'
                    : 'text-emerald-400'
              }`}
            >
              {formatDelta(hoverTooltip.item.sewDeltaDays) || '—'}
            </span>

            <span className="text-emerald-300 font-semibold">FG</span>
            <span>{formatShortDate(hoverTooltip.item.dates.planFG)}</span>
            <span className={hoverTooltip.item.dates.actFG ? 'text-white' : 'text-slate-500'}>
              {formatShortDate(hoverTooltip.item.dates.actFG)}
            </span>
            <span
              className={`text-right font-bold ${
                hoverTooltip.item.fgDeltaDays === null
                  ? 'text-slate-500'
                  : hoverTooltip.item.fgDeltaDays > 0
                    ? 'text-rose-400'
                    : 'text-emerald-400'
              }`}
            >
              {formatDelta(hoverTooltip.item.fgDeltaDays) || '—'}
            </span>
          </div>
          <div className="mt-1.5 pt-1 border-t border-slate-700/80 text-[9.5px] text-slate-300 flex items-center justify-between">
            <span>{hoverTooltip.item.order.status || '—'}</span>
            <span className="text-indigo-300 font-semibold">Click to inspect / delete</span>
          </div>
        </div>
      )}
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(timelineContent, document.body);
  }

  return timelineContent;
}
