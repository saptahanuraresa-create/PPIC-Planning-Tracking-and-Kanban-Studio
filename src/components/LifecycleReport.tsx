import React, { useState, useMemo, useEffect } from 'react';
import { ProductionOrder, SyncLog, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import ModelAvgLeadTimeView from './ModelAvgLeadTimeView';
import OrderMiniDetailModal from './OrderMiniDetailModal';
import { 
  Clock, 
  Calendar, 
  Scissors, 
  Layers, 
  CheckCircle2, 
  Search, 
  TrendingUp, 
  AlertCircle, 
  Timer,
  ChevronDown,
  Info,
  SlidersHorizontal,
  ChevronRight,
  TrendingDown,
  CornerDownRight,
  ChevronLeft,
  ArrowRight,
  Sparkles,
  AlertTriangle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Palette,
  X
} from 'lucide-react';
import { parseLocalDate, formatLocalDate, calculateStageDueDates, calculateWorkingMs } from '../utils/dateHelper';
import StylizedStayReportModal from './StylizedStayReportModal';
import { YearMonthPicker } from './YearMonthPicker';
import { ALL_BUYERS_VALUE, NO_BUYER_VALUE, getUniqueBuyers, hasOrdersWithoutBuyer, matchesBuyerFilter } from './BuyerFilterSelect';
import { toUpperCase } from '../utils/textHelper';
import { getPantoneColor } from '../utils/pantoneHelper';
import ColorDetailModal from './ColorDetailModal';
import ConfirmDialog from './ConfirmDialog';
import { isCmtOrder } from '../utils/modelHelper';

// Help helper functions for calculating durations and dates in local memory representation
export interface OrderLifecycle {
  orderId: string;
  orderNumber: string;
  styleCode: string;
  customer: string;
  quantity: number;
  status: string;
  priority: string;
  line: string;
  
  createdDate: string | null;
  cuttingDate: string | null;
  sewingDate: string | null;
  finishGoodDate: string | null;
  
  cuttingDurationMs: number;
  sewingDurationMs: number;
  totalLeadTimeMs: number;

  cuttingDueDate: string;
  sewingDueDate: string;
  dueDate: string;
  cuttingPVA: 'Early' | 'On Time' | 'Late' | 'Pending';
  sewingPVA: 'Early' | 'On Time' | 'Late' | 'Pending';
  totalPVA: 'Early' | 'On Time' | 'Late' | 'Pending';
}

const SIMULATED_TODAY = new Date();

export function calculateOrderLifecycle(
  order: ProductionOrder,
  offDays: string[] = [],
  ovtDays: string[] = [],
  modelLeadTimes?: ModelLeadTimesMap,
  modelCatalogue?: ModelCatalogueItem[]
): OrderLifecycle {
  // Sort history ascendingly to process sequence correctly
  const sortedHistory = [...order.history].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  
  let createdDate: string | null = order.startDate ? new Date(order.startDate).toISOString() : null;
  let cuttingDate: string | null = null;
  let sewingDate: string | null = null;
  let finishGoodDate: string | null = null;
  
  const isCmt = isCmtOrder(order, modelLeadTimes, modelCatalogue);

  if (!isCmt) {
    sortedHistory.forEach(h => {
      const ts = h.timestamp;
      const toStatusNorm = h.toStatus.toLowerCase();
      
      if (toStatusNorm.includes('cut') && !cuttingDate) {
        cuttingDate = ts;
      }
      if (toStatusNorm.includes('sew') && !sewingDate) {
        sewingDate = ts;
      }
      if ((toStatusNorm.includes('finish') || toStatusNorm.includes('good') || toStatusNorm.includes('done') || toStatusNorm.includes('complete')) && !finishGoodDate) {
        finishGoodDate = ts;
      }
    });

    // Fallback fall-throughs for missing records
    if (!cuttingDate && (order.status === 'Cutting' || order.status === 'Sewing' || order.status === 'Finish Good')) {
      cuttingDate = order.startDate ? new Date(order.startDate + 'T08:00:00.000Z').toISOString() : null;
    }
    if (cuttingDate && !sewingDate && (order.status === 'Sewing' || order.status === 'Finish Good')) {
      // If sewing but no history record, let's default to halfway or start date
      sewingDate = order.startDate ? new Date(new Date(order.startDate).getTime() + 2 * 24 * 60 * 60 * 1000).toISOString() : null;
    }
    if (sewingDate && !finishGoodDate && order.status === 'Finish Good') {
      finishGoodDate = order.dueDate ? new Date(order.dueDate + 'T17:00:00.000Z').toISOString() : new Date().toISOString();
    }

    // Explicit manual overrides
    if (order.actualCuttingStart) {
      cuttingDate = order.actualCuttingStart.includes('T')
        ? order.actualCuttingStart
        : new Date(order.actualCuttingStart + 'T08:00:00.000Z').toISOString();
    }
  } else {
    sortedHistory.forEach(h => {
      const ts = h.timestamp;
      const toStatusNorm = h.toStatus.toLowerCase();
      if (toStatusNorm.includes('sew') && !sewingDate) {
        sewingDate = ts;
      }
      if ((toStatusNorm.includes('finish') || toStatusNorm.includes('good') || toStatusNorm.includes('done') || toStatusNorm.includes('complete')) && !finishGoodDate) {
        finishGoodDate = ts;
      }
    });
    if (!sewingDate && (order.status === 'Sewing' || order.status === 'Finish Good')) {
      sewingDate = order.startDate ? new Date(order.startDate + 'T08:00:00.000Z').toISOString() : null;
    }
    if (sewingDate && !finishGoodDate && order.status === 'Finish Good') {
      finishGoodDate = order.dueDate ? new Date(order.dueDate + 'T17:00:00.000Z').toISOString() : new Date().toISOString();
    }
  }
  if (order.actualSewingStart) {
    sewingDate = order.actualSewingStart.includes('T')
      ? order.actualSewingStart
      : new Date(order.actualSewingStart + 'T08:00:00.000Z').toISOString();
  }
  if (order.actualFGFinishDate) {
    finishGoodDate = order.actualFGFinishDate.includes('T')
      ? order.actualFGFinishDate
      : new Date(order.actualFGFinishDate + 'T17:00:00.000Z').toISOString();
  }

  // Enforce stage boundaries based on current status
  const normStatus = order.status.toLowerCase();
  const isCutting = !isCmt && (normStatus.includes('cut') || (!normStatus.includes('sew') && !normStatus.includes('finish') && !normStatus.includes('good') && !normStatus.includes('done') && !normStatus.includes('complete')));
  const isSewing = normStatus.includes('sew');

  if (isCutting) {
    sewingDate = null;
    finishGoodDate = null;
  } else if (isSewing) {
    finishGoodDate = null;
  } else if (isCmt && !normStatus.includes('finish') && !normStatus.includes('good') && !normStatus.includes('done') && !normStatus.includes('complete')) {
    // Pure CMT in Start hasn't entered Sewing or FG yet
    sewingDate = null;
    finishGoodDate = null;
  }

  if (!createdDate && cuttingDate) {
    createdDate = cuttingDate;
  }

  const nowTime = SIMULATED_TODAY.getTime();

  // Cutting Station Duration
  let cuttingDurationMs = 0;
  if (!isCmt && cuttingDate) {
    const start = new Date(cuttingDate).getTime();
    const end = sewingDate ? new Date(sewingDate).getTime() : nowTime;
    cuttingDurationMs = calculateWorkingMs(start, end, offDays, ovtDays);
  }

  // Sewing Station Duration
  let sewingDurationMs = 0;
  if (sewingDate) {
    const start = new Date(sewingDate).getTime();
    const end = finishGoodDate ? new Date(finishGoodDate).getTime() : nowTime;
    sewingDurationMs = calculateWorkingMs(start, end, offDays, ovtDays);
  }

  // Total lead time from start of cutting (or sewing/createdDate for CMT) to finish (or now)
  let totalLeadTimeMs = 0;
  const totalStartStr = isCmt ? (sewingDate || createdDate) : cuttingDate;
  if (totalStartStr) {
    const start = new Date(totalStartStr).getTime();
    const end = finishGoodDate ? new Date(finishGoodDate).getTime() : nowTime;
    totalLeadTimeMs = calculateWorkingMs(start, end, offDays, ovtDays);
  }

  // Calculate milestone due dates
  let { cuttingDueDate, sewingDueDate } = calculateStageDueDates(order.dueDate, offDays, ovtDays, order.styleCode, modelLeadTimes);
  if (isCmt) {
    cuttingDueDate = '';
  } else if (order.cuttingDueDate) {
    cuttingDueDate = order.cuttingDueDate;
  }
  if (order.sewingDueDate) sewingDueDate = order.sewingDueDate;
  const dueDate = order.dueDate;

  const simulatedTodayStr = formatLocalDate(new Date());

  const getDateStatus = (inputStr: string | null, targetStr: string | null): 'Early' | 'On Time' | 'Late' | 'Pending' => {
    if (!inputStr) return 'Pending';
    const inputDate = inputStr.substring(0, 10);
    const targetDate = targetStr ? targetStr.substring(0, 10) : '';
    if (!targetDate) return 'On Time';
    if (inputDate < targetDate) return 'Early';
    if (inputDate > targetDate) return 'Late';
    return 'On Time';
  };

  // 1. Cutting PVA Status
  const cuttingPVA = isCmt ? 'Pending' : getDateStatus(cuttingDate, cuttingDueDate);

  // 2. Sewing PVA Status
  const sewingPVA = getDateStatus(sewingDate, sewingDueDate);

  // 3. Finished Good PVA Status
  const fgPVA = getDateStatus(finishGoodDate, dueDate);

  // 4. Total/Overall PVA Status
  let totalPVA: 'Early' | 'On Time' | 'Late' | 'Pending';
  if (fgPVA !== 'Pending') {
    totalPVA = fgPVA;
  } else if (sewingPVA !== 'Pending') {
    if (simulatedTodayStr > dueDate) {
      totalPVA = 'Late';
    } else {
      totalPVA = sewingPVA;
    }
  } else if (!isCmt && cuttingPVA !== 'Pending') {
    if (simulatedTodayStr > sewingDueDate) {
      totalPVA = 'Late';
    } else {
      totalPVA = cuttingPVA;
    }
  } else if (isCmt) {
    if (sewingDueDate && simulatedTodayStr > sewingDueDate) {
      totalPVA = 'Late';
    } else {
      totalPVA = 'On Time';
    }
  } else {
    if (simulatedTodayStr > cuttingDueDate) {
      totalPVA = 'Late';
    } else {
      totalPVA = 'On Time';
    }
  }

  return {
    orderId: order.id,
    orderNumber: toUpperCase(order.orderNumber),
    styleCode: order.styleCode,
    customer: order.customer,
    quantity: order.quantity,
    status: order.status,
    priority: order.priority,
    line: order.line || 'Line 2',
    createdDate,
    cuttingDate,
    sewingDate,
    finishGoodDate,
    cuttingDurationMs,
    sewingDurationMs,
    totalLeadTimeMs,
    cuttingDueDate,
    sewingDueDate,
    dueDate,
    cuttingPVA,
    sewingPVA,
    totalPVA
  };
}

export function formatDurationHuman(ms: number): string {
  if (ms <= 0) return '0 hrs';
  const totalHours = Math.round(ms / (1000 * 60 * 60));
  if (totalHours < 24) {
    return `${totalHours} hrs`;
  }
  const days = Math.floor(totalHours / 24);
  const remainingHours = totalHours % 24;
  return remainingHours > 0 ? `${days}d ${remainingHours}h` : `${days}d`;
}

export function formatDateTimeNice(isoString: string | null): string {
  if (!isoString) return '--';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return '--';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

export function formatDateTimeParts(isoString: string | null): { date: string, time: string } {
  if (!isoString) return { date: '--', time: '' };
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return { date: '--', time: '' };

  const dateStr = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: '2-digit'
  });

  const timeStr = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });

  return {
    date: dateStr,
    time: timeStr
  };
}

interface LifecycleReportProps {
  orders: ProductionOrder[];
  isReadOnly?: boolean;
  onCleanProcess?: (orderId: string, field: 'actualCuttingStart' | 'actualSewingStart' | 'actualFGFinishDate') => void;
  offDays?: string[];
  ovtDays?: string[];
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  selectedMonthFilter?: string;
}

export default function LifecycleReport({ 
  orders: rawOrders, 
  isReadOnly = false, 
  onCleanProcess,
  offDays,
  ovtDays,
  modelLeadTimes,
  modelCatalogue,
  selectedMonthFilter
}: LifecycleReportProps) {
  const [activeSubmenu, setActiveSubmenu] = useState<'stay_times' | 'model_avg'>('stay_times');
  const [searchTerm, setSearchTerm] = useState('');
  const [minQty, setMinQty] = useState<string>('');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [lineFilter, setLineFilter] = useState('All');
  const [buyerFilter, setBuyerFilter] = useState<string>(ALL_BUYERS_VALUE);
  const [monthFilter, setMonthFilter] = useState(selectedMonthFilter || 'All');

  const buyerOptions = useMemo(() => ({
    buyers: getUniqueBuyers(rawOrders),
    includeNoBuyer: hasOrdersWithoutBuyer(rawOrders),
  }), [rawOrders]);

  const orders = useMemo(() => {
    if (buyerFilter === ALL_BUYERS_VALUE) return rawOrders;
    return rawOrders.filter(o => matchesBuyerFilter(o, buyerFilter));
  }, [rawOrders, buyerFilter]);
  const [selectedPOForInfo, setSelectedPOForInfo] = useState<ProductionOrder | null>(null);
  const [hoveredPOColor, setHoveredPOColor] = useState<string | null>(null);
  const [selectedDetailColor, setSelectedDetailColor] = useState<string | null>(null);
  const [isStylizedStayReportOpen, setIsStylizedStayReportOpen] = useState(false);
  const [pendingCleanConfirm, setPendingCleanConfirm] = useState<{
    orderId: string;
    orderNumber: string;
  } | null>(null);

  // Total unique models count for tab badge
  const uniqueModelsCount = useMemo(() => {
    const set = new Set<string>();
    orders.forEach(o => {
      if (o.styleCode && o.styleCode.trim()) {
        set.add(o.styleCode.trim().toUpperCase());
      }
    });
    return set.size;
  }, [orders]);

  const handleOpenPOInfo = (orderNumberOrId: string) => {
    const found = orders.find(
      o => o.orderNumber === orderNumberOrId || o.id === orderNumberOrId || String(o.orderNumber) === String(orderNumberOrId)
    );
    if (found) {
      setSelectedPOForInfo(found);
    } else {
      const basicOrder = orders.find(o => o.orderNumber?.toLowerCase() === orderNumberOrId?.toLowerCase());
      if (basicOrder) setSelectedPOForInfo(basicOrder);
    }
  };

  useEffect(() => {
    if (selectedMonthFilter) {
      setMonthFilter(selectedMonthFilter);
    }
  }, [selectedMonthFilter]);

  // Dynamically extract all available Months from orders' FG dueDates, actual cutting, sewing, or finish dates
  const availableMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    orders.forEach(o => {
      [o.dueDate, o.actualCuttingStart, o.actualSewingStart, o.actualFGFinishDate].forEach(dateStr => {
        if (dateStr && dateStr.length >= 7) {
          monthsSet.add(dateStr.substring(0, 7));
        }
      });
    });
    return ['All', ...Array.from(monthsSet).sort()];
  }, [orders]);

  const formatMonthYearLocal = (yearMonthStr: string): string => {
    if (yearMonthStr === 'All') return 'All Months';
    const parts = yearMonthStr.split('-');
    const year = parts[0];
    const month = parts[1];
    if (!year || !month) return yearMonthStr;
    const date = new Date(Number(year), Number(month) - 1, 1);
    return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  };
  const [calendarDate, setCalendarDate] = useState<Date>(new Date()); // System today
  const [selectedDateStr, setSelectedDateStr] = useState<string>(formatLocalDate(new Date()));

  // Compute lifecycles for all orders
  const lifecycles = useMemo(() => {
    return orders.map(order => calculateOrderLifecycle(order, offDays || [], ovtDays || [], modelLeadTimes, modelCatalogue));
  }, [orders, offDays, ovtDays, modelLeadTimes, modelCatalogue]);

  // Filters calculation
  const filteredLifecycles = useMemo(() => {
    return lifecycles.filter(item => {
      const matchesSearch = 
        item.orderNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.styleCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.customer.toLowerCase().includes(searchTerm.toLowerCase());
      
      const matchesQty = minQty === '' ? true : item.quantity >= parseInt(minQty, 10);
      const matchesPriority = priorityFilter === 'All' ? true : item.priority === priorityFilter;
      const matchesStatus = statusFilter === 'All' ? true : item.status === statusFilter;
      const matchesLine = lineFilter === 'All' ? true : item.line === lineFilter;
      
      const matchesMonth = monthFilter === 'All' || (item.dueDate || '').substring(0, 7) === monthFilter;

      return matchesSearch && matchesQty && matchesPriority && matchesStatus && matchesLine && matchesMonth;
    });
  }, [lifecycles, searchTerm, minQty, priorityFilter, statusFilter, lineFilter, monthFilter]);

  // Sorting Table State
  const [sortConfig, setSortConfig] = useState<{
    key: 'orderNumber' | 'cuttingDate' | 'sewingDate' | 'finishGoodDate' | 'cuttingDurationMs' | 'sewingDurationMs' | 'totalLeadTimeMs';
    direction: 'asc' | 'desc';
  } | null>({ key: 'totalLeadTimeMs', direction: 'desc' });

  const sortedLifecycles = useMemo(() => {
    if (!sortConfig) return filteredLifecycles;
    
    return [...filteredLifecycles].sort((a, b) => {
      let aVal = a[sortConfig.key];
      let bVal = b[sortConfig.key];
      
      if (aVal === bVal) return 0;
      if (aVal === null || aVal === undefined) return 1;
      if (bVal === null || bVal === undefined) return -1;
      
      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortConfig.direction === 'asc' 
          ? aVal.localeCompare(bVal, undefined, { numeric: true, sensitivity: 'base' })
          : bVal.localeCompare(aVal, undefined, { numeric: true, sensitivity: 'base' });
      }
      
      if (sortConfig.direction === 'asc') {
        return aVal < bVal ? -1 : 1;
      } else {
        return aVal > bVal ? -1 : 1;
      }
    });
  }, [filteredLifecycles, sortConfig]);

  const requestSort = (key: typeof sortConfig.key) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const handleSelectSubmenu = (nextSubmenu: 'stay_times' | 'model_avg') => {
    if (nextSubmenu === activeSubmenu) return;
    setActiveSubmenu(nextSubmenu);
    setSearchTerm('');
    setMinQty('');
    setPriorityFilter('All');
    setStatusFilter('All');
    setLineFilter('All');
    setBuyerFilter(ALL_BUYERS_VALUE);
    setMonthFilter(selectedMonthFilter || 'All');
    setSortConfig({ key: 'totalLeadTimeMs', direction: 'desc' });
  };

  const renderSortIndicator = (key: typeof sortConfig.key) => {
    if (!sortConfig || sortConfig.key !== key) {
      return <ArrowUpDown size={10} className="ml-1 text-slate-350 group-hover:text-slate-450 transition-colors inline-block" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp size={10} className="ml-1 text-indigo-600 inline-block" />
    ) : (
      <ArrowDown size={10} className="ml-1 text-indigo-600 inline-block" />
    );
  };

  // Aggregated Statistical Metrics
  const stats = useMemo(() => {
    const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

    // Helper: only count completed orders or orders that are already in Finish Good
    const isCompletedOrFG = (l: OrderLifecycle) =>
      l.finishGoodDate !== null ||
      l.status === 'Finish Good' ||
      l.status === 'Completed' ||
      l.status === 'Complete' ||
      l.status === 'Done' ||
      Boolean((l as any).actualFGFinishDate);

    const completedOrFGLifecycles = filteredLifecycles.filter(isCompletedOrFG);

    // Only compile stats for items that fit criteria (cutting: in sewing or > 2 days; sewing: in FG or > 2 days)
    const cuttingTimes = filteredLifecycles
      .filter(l => l.cuttingDate !== null && l.cuttingDurationMs > 0 && (l.sewingDate !== null || l.cuttingDurationMs > TWO_DAYS_MS))
      .map(l => l.cuttingDurationMs);

    const sewingTimes = filteredLifecycles
      .filter(l => l.sewingDate !== null && l.sewingDurationMs > 0 && (l.finishGoodDate !== null || l.sewingDurationMs > TWO_DAYS_MS))
      .map(l => l.sewingDurationMs);

    // Strictly count total lead time only from completed orders or orders already in Finish Good
    const completedLeadTimes = completedOrFGLifecycles
      .filter(l => l.totalLeadTimeMs > 0)
      .map(l => l.totalLeadTimeMs);

    const avgCutting = cuttingTimes.length ? cuttingTimes.reduce((a, b) => a + b, 0) / cuttingTimes.length : 0;
    const avgSewing = sewingTimes.length ? sewingTimes.reduce((a, b) => a + b, 0) / sewingTimes.length : 0;
    const avgTotalLeadTime = completedLeadTimes.length ? completedLeadTimes.reduce((a, b) => a + b, 0) / completedLeadTimes.length : 0;

    // Find the current longest stay in Cutting (stuck orders that are not sewing or finished yet, whose finish good due date has passed)
    let longestCuttingOrder = filteredLifecycles
      .filter(l => l.status === 'Cutting' && l.cuttingDate !== null)
      .filter(l => {
        const orderObj = orders.find(o => o.id === l.orderId);
        if (!orderObj || !orderObj.dueDate) return false;
        return new Date(orderObj.dueDate) < SIMULATED_TODAY;
      })
      .sort((a, b) => b.cuttingDurationMs - a.cuttingDurationMs)[0] || null;

    // Find the current longest stay in Sewing (whose finish good due date has passed)
    let longestSewingOrder = filteredLifecycles
      .filter(l => l.status === 'Sewing' && l.sewingDate !== null)
      .filter(l => {
        const orderObj = orders.find(o => o.id === l.orderId);
        if (!orderObj || !orderObj.dueDate) return false;
        return new Date(orderObj.dueDate) < SIMULATED_TODAY;
      })
      .sort((a, b) => b.sewingDurationMs - a.sewingDurationMs)[0] || null;

    // Highest finished throughput efficiency style code - strictly completed or in FG
    const uniqueStyles = Array.from(new Set(filteredLifecycles.map(l => l.styleCode)));
    let fastestStyle = '--';
    let minStyleLeadTime = Infinity;

    uniqueStyles.forEach(style => {
      const styleFinished = filteredLifecycles.filter(l => l.styleCode === style && isCompletedOrFG(l) && l.totalLeadTimeMs > 0);
      if (styleFinished.length > 0) {
        const avgStyleTime = styleFinished.reduce((sum, item) => sum + item.totalLeadTimeMs, 0) / styleFinished.length;
        if (avgStyleTime < minStyleLeadTime) {
          minStyleLeadTime = avgStyleTime;
          fastestStyle = style;
        }
      }
    });

    return {
      avgCutting,
      avgSewing,
      avgTotalLeadTime,
      longestCuttingOrder,
      longestSewingOrder,
      fastestStyle: fastestStyle === '--' ? 'N/A' : `${fastestStyle} (${formatDurationHuman(minStyleLeadTime)})`,
      totalTracked: filteredLifecycles.length,
      finishedCount: completedOrFGLifecycles.length
    };
  }, [filteredLifecycles, orders]);

  return (
    <div id="lifecycle-report-container" className="space-y-6 animate-fade-in">
      
      {/* Lead Time Submenu Navigation Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center space-x-1.5 p-1 bg-slate-100 rounded-xl w-full sm:w-auto">
          <button
            id="leadtime-subtab-stay-times"
            type="button"
            onClick={() => handleSelectSubmenu('stay_times')}
            className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[10.5px] xl:text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer select-none ${
              activeSubmenu === 'stay_times'
                ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                : 'text-slate-500 hover:text-slate-800 hover:bg-white/40'
            }`}
          >
            <Timer size={13} className="stroke-[2.5]" />
            <span>Stay Times Table</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[8.5px] font-mono font-bold ${
              activeSubmenu === 'stay_times' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-200/70 text-slate-600'
            }`}>
              {filteredLifecycles.length}
            </span>
          </button>

          <button
            id="leadtime-subtab-avg-per-model"
            type="button"
            onClick={() => handleSelectSubmenu('model_avg')}
            className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[10.5px] xl:text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer select-none ${
              activeSubmenu === 'model_avg'
                ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                : 'text-slate-500 hover:text-slate-800 hover:bg-white/40'
            }`}
          >
            <Layers size={13} className="stroke-[2.5]" />
            <span>Avg Lead Time per Model</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[8.5px] font-mono font-bold ${
              activeSubmenu === 'model_avg' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-200/70 text-slate-600'
            }`}>
              {uniqueModelsCount}
            </span>
          </button>
        </div>
      </div>

      {activeSubmenu === 'model_avg' ? (
        <ModelAvgLeadTimeView
          orders={orders}
          lifecycles={lifecycles}
          modelLeadTimes={modelLeadTimes}
          modelCatalogue={modelCatalogue}
          onSelectPO={handleOpenPOInfo}
        />
      ) : (
        <>
          {/* Dynamic Summary Stats cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4.5">
        
        {/* Card 1: Cutting Phase Average Stay */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Avg Cutting Stay</span>
            <div className="flex items-baseline space-x-1">
              <span className="text-xl font-extrabold text-slate-900">{formatDurationHuman(stats.avgCutting)}</span>
              <span className="text-[10px] text-sky-600 font-extrabold">Active Limit</span>
            </div>
            <p className="text-[9px] text-slate-400 font-bold block">Across {orders.filter(o => o.status === 'Cutting' || o.history.length > 1).length} processed batches</p>
          </div>
          <span className="p-3 bg-sky-50 text-sky-600 rounded-2xl border border-sky-100">
            <Scissors size={20} className="stroke-[2.2]" />
          </span>
        </div>

        {/* Card 2: Sewing Phase Average Stay */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Avg Sewing Stay</span>
            <div className="flex items-baseline space-x-1">
              <span className="text-xl font-extrabold text-slate-900">{formatDurationHuman(stats.avgSewing)}</span>
              <span className="text-[10px] text-amber-600 font-extrabold">Stitch Rate</span>
            </div>
            <p className="text-[9px] text-slate-400 font-bold block">Based on garment assembly histories</p>
          </div>
          <span className="p-3 bg-amber-50 text-amber-600 rounded-2xl border border-amber-100">
            <Layers size={20} className="stroke-[2.2]" />
          </span>
        </div>

        {/* Card 3: Complete Cycle Lead Time */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Avg Total Lead Time</span>
            <div className="flex items-baseline space-x-1">
              <span className="text-xl font-extrabold text-indigo-650">
                {stats.avgTotalLeadTime > 0 ? formatDurationHuman(stats.avgTotalLeadTime) : 'N/A'}
              </span>
              <span className="text-[10px] text-emerald-600 font-extrabold">End-to-End</span>
            </div>
            <p className="text-[9px] text-slate-400 font-bold block">For {stats.finishedCount} fully finished production lots</p>
          </div>
          <span className="p-3 bg-indigo-50 text-indigo-650 rounded-2xl border border-indigo-100">
            <Timer size={20} className="stroke-[2.2]" />
          </span>
        </div>

        {/* Card 4: Factory Efficiency Champion */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Fastest Turnaround Style</span>
            <div className="text-xs font-black text-slate-950 truncate max-w-[155px]" title={stats.fastestStyle}>
              {stats.fastestStyle}
            </div>
            <p className="text-[9px] text-slate-400 font-bold block">Minimum transit latency schedule</p>
          </div>
          <span className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl border border-emerald-100">
            <TrendingUp size={20} className="stroke-[2.2]" />
          </span>
        </div>

      </div>

      {/* Stuck Batches alerts & bottlenecks */}
      {(stats.longestCuttingOrder || stats.longestSewingOrder) && (
        <div className="bg-slate-900 rounded-2xl border border-slate-700 p-4.5 text-white flex flex-col md:flex-row gap-4 items-start md:items-center justify-between">
          <div className="flex items-start space-x-3">
            <span className="p-2 bg-amber-500/15 text-amber-400 border border-amber-500/20 rounded-xl mt-1 md:mt-0">
              <AlertCircle size={18} className="stroke-[2.2]" />
            </span>
            <div>
              <h4 className="font-extrabold text-xs tracking-wide uppercase text-slate-100">Factory Production Bottleneck Detection</h4>
              <p className="text-[10px] text-slate-400 font-bold mt-0.5">The system recognized the following purchase orders with the highest station residence latency times:</p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
            {stats.longestCuttingOrder && (
              <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-2.5 flex-1 md:w-[220px]">
                <div className="flex justify-between items-center text-[9px] text-slate-400 uppercase font-black">
                  <span>Cutting Latency</span>
                  <span className="text-rose-450">Stuck</span>
                </div>
                <div className="flex justify-between items-baseline mt-1">
                  <button
                    type="button"
                    onClick={() => handleOpenPOInfo(stats.longestCuttingOrder.orderNumber)}
                    className="font-extrabold text-xs text-white hover:text-amber-300 hover:underline cursor-pointer text-left"
                    title="Click to view Production Order Info"
                  >
                    #{toUpperCase(stats.longestCuttingOrder.orderNumber)}
                  </button>
                  <span className="font-bold text-[10px] text-rose-300 font-mono">{formatDurationHuman(stats.longestCuttingOrder.cuttingDurationMs)}</span>
                </div>
                <p className="text-[9px] text-slate-450 mt-0.5 truncate font-medium">{stats.longestCuttingOrder.customer}</p>
              </div>
            )}
            {stats.longestSewingOrder && (
              <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-2.5 flex-1 md:w-[220px]">
                <div className="flex justify-between items-center text-[9px] text-slate-400 uppercase font-black">
                  <span>Sewing Latency</span>
                  <span className="text-amber-405">Delayed</span>
                </div>
                <div className="flex justify-between items-baseline mt-1">
                  <button
                    type="button"
                    onClick={() => handleOpenPOInfo(stats.longestSewingOrder.orderNumber)}
                    className="font-extrabold text-xs text-white hover:text-amber-300 hover:underline cursor-pointer text-left"
                    title="Click to view Production Order Info"
                  >
                    #{toUpperCase(stats.longestSewingOrder.orderNumber)}
                  </button>
                  <span className="font-bold text-[10px] text-amber-300 font-mono">{formatDurationHuman(stats.longestSewingOrder.sewingDurationMs)}</span>
                </div>
                <p className="text-[9px] text-slate-450 mt-0.5 truncate font-medium">{stats.longestSewingOrder.customer}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Header Bar & Stylized Report Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-2">
          <div className="p-2 bg-indigo-50 border border-indigo-100 rounded-xl text-indigo-600">
            <Timer size={18} className="stroke-[2.2]" />
          </div>
          <div>
            <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">Stay Times Table</h4>
            <p className="text-[10px] text-slate-450 font-semibold">Stage-by-stage cycle duration and bottleneck analysis</p>
          </div>
        </div>

        <button
          id="btn-open-stylized-stay-report"
          onClick={() => setIsStylizedStayReportOpen(true)}
          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-amber-300 font-extrabold text-xs rounded-2xl border border-slate-700 shadow-xs flex items-center space-x-2 transition-all cursor-pointer self-start sm:self-auto"
        >
          <Sparkles size={14} className="text-amber-400" />
          <span>Stylized Stay Report</span>
        </button>
      </div>

      {/* Filters and Controls container */}
      <div id="report-controls" className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col lg:flex-row items-center justify-between gap-4">
        <div className="relative flex-1 w-full max-w-md">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            className="w-full pl-10 pr-4 py-2.5 text-xs bg-slate-50 border border-slate-200 hover:border-slate-350 focus:bg-white focus:border-indigo-500 focus:outline-hidden rounded-xl text-slate-805 placeholder-slate-450 font-bold transition-all"
            placeholder="Search report by PO#, Style Code, or Customer name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="flex items-center flex-wrap gap-3.5 w-full lg:w-auto">
          {/* Priority filter */}
          <div className="bg-slate-50 p-1 rounded-xl flex items-center border border-slate-200">
            {(['All', 'High', 'Medium', 'Low'] as const).map((lvl) => (
              <button
                key={lvl}
                onClick={() => setPriorityFilter(lvl)}
                className={`px-3 py-1.5 rounded-lg text-[9px] font-extrabold uppercase tracking-wide transition-all cursor-pointer ${
                  priorityFilter === lvl
                    ? 'bg-white text-slate-900 shadow-3xs'
                    : 'text-slate-505 hover:text-slate-800'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          {/* Current Status filter */}
          <div className="flex items-center space-x-1.5">
            <span className="text-[10px] font-extrabold text-slate-450 uppercase whitespace-nowrap">Current Stage:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 text-slate-800 text-[10px] font-extrabold uppercase px-3 py-2 rounded-xl outline-hidden cursor-pointer"
            >
              <option value="All">All Stages</option>
              <option value="Cutting">Cutting</option>
              <option value="Sewing">Sewing</option>
              <option value="Finish Good">Finish Good</option>
            </select>
          </div>

          {/* Month filter */}
          <div className="flex items-center space-x-1.5">
            <span className="text-[10px] font-extrabold text-slate-450 uppercase whitespace-nowrap">Month:</span>
            <YearMonthPicker
              value={monthFilter}
              onChange={setMonthFilter}
              availableMonths={availableMonths}
              variant="split"
              className="w-48"
            />
          </div>

          {/* Production Line filter */}
          <div className="flex items-center space-x-1.5">
            <span className="text-[10px] font-extrabold text-slate-450 uppercase whitespace-nowrap">Line:</span>
            <select
              value={lineFilter}
              onChange={(e) => setLineFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 text-slate-800 text-[10px] font-extrabold uppercase px-3 py-2 rounded-xl outline-hidden cursor-pointer"
            >
              <option value="All">All Lines</option>
              <option value="Line 1">Line 1</option>
              <option value="Line 2">Line 2</option>
              <option value="Line 3">Line 3</option>
              <option value="Line 4">Line 4</option>
              <option value="Line 5">Line 5</option>
            </select>
          </div>

          {/* Buyer filter */}
          <div className="flex items-center space-x-1.5">
            <span className="text-[10px] font-extrabold text-slate-450 uppercase whitespace-nowrap">Buyer:</span>
            <select
              value={buyerFilter}
              onChange={(e) => setBuyerFilter(e.target.value)}
              title="Filter by buyer"
              className={`border text-[10px] font-extrabold uppercase px-3 py-2 rounded-xl outline-hidden cursor-pointer max-w-[155px] ${
                buyerFilter !== ALL_BUYERS_VALUE
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              <option value={ALL_BUYERS_VALUE}>All Buyers</option>
              {buyerOptions.buyers.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
              {buyerOptions.includeNoBuyer && <option value={NO_BUYER_VALUE}>(No Buyer)</option>}
            </select>
          </div>

          {/* Min Quantity filter constraint */}
          <div className="flex items-center space-x-1.5">
            <span className="text-[10px] font-extrabold text-slate-450 uppercase whitespace-nowrap">Min Qty:</span>
            <input
              type="number"
              placeholder="0"
              className="w-20 px-2.5 py-1.5 text-[10px] font-bold bg-slate-50 border border-slate-200 focus:bg-white focus:border-indigo-505 outline-hidden rounded-xl"
              value={minQty}
              onChange={(e) => setMinQty(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Main Lifecycle report details grid */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-3xs overflow-hidden">
        <div className="px-5 py-4.5 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-black uppercase text-slate-805 tracking-wider">Purchase Order Process Lifecycle Times</h3>
            <p className="text-[10px] text-slate-450 font-medium">Tracking precisely when each batch entered stages and historical retention times</p>
          </div>
          <span className="px-3 py-1 bg-indigo-50 text-indigo-700 font-extrabold text-[10px] rounded-full border border-indigo-150 font-mono self-start sm:self-auto uppercase tracking-wide">
            {filteredLifecycles.length} Active Records
          </span>
        </div>

        {filteredLifecycles.length === 0 ? (
          <div className="py-24 text-center text-slate-400 flex flex-col items-center justify-center space-y-3">
            <Clock size={32} className="text-slate-300 stroke-[1.5]" />
            <div>
              <p className="font-extrabold text-xs text-slate-600 uppercase tracking-wider">No Matching Records Found</p>
              <p className="text-[10px] text-slate-450 mt-1 max-w-sm mx-auto">Try adjusting the filter keywords, priority status, or minimum quantity constraint variables.</p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse table-auto min-w-[800px]">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-100/30">
                  <th 
                    onClick={() => requestSort('orderNumber')}
                    className="px-5 py-3 text-[10px] font-extrabold text-slate-450 uppercase tracking-wider cursor-pointer hover:bg-slate-100/80 hover:text-slate-700 select-none group transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Order & Demographics</span>
                      {renderSortIndicator('orderNumber')}
                    </div>
                  </th>
                  <th 
                    onClick={() => requestSort('cuttingDate')}
                    className="px-5 py-3 text-[10px] font-extrabold text-slate-450 uppercase tracking-wider cursor-pointer hover:bg-slate-100/80 hover:text-slate-700 select-none group transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Cutting Entering Date</span>
                      {renderSortIndicator('cuttingDate')}
                    </div>
                  </th>
                  <th 
                    onClick={() => requestSort('sewingDate')}
                    className="px-5 py-3 text-[10px] font-extrabold text-slate-450 uppercase tracking-wider cursor-pointer hover:bg-slate-100/80 hover:text-slate-700 select-none group transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Sewing Entering Date</span>
                      {renderSortIndicator('sewingDate')}
                    </div>
                  </th>
                  <th 
                    onClick={() => requestSort('finishGoodDate')}
                    className="px-5 py-3 text-[10px] font-extrabold text-slate-450 uppercase tracking-wider cursor-pointer hover:bg-slate-100/80 hover:text-slate-700 select-none group transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Finish Good Date</span>
                      {renderSortIndicator('finishGoodDate')}
                    </div>
                  </th>
                  <th 
                    onClick={() => requestSort('cuttingDurationMs')}
                    className="px-5 py-3 text-[10px] font-extrabold text-slate-450 uppercase tracking-wider cursor-pointer hover:bg-slate-100/80 hover:text-slate-700 select-none group transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Cutting Residence</span>
                      {renderSortIndicator('cuttingDurationMs')}
                    </div>
                  </th>
                  <th 
                    onClick={() => requestSort('sewingDurationMs')}
                    className="px-5 py-3 text-[10px] font-extrabold text-slate-450 uppercase tracking-wider cursor-pointer hover:bg-slate-100/80 hover:text-slate-700 select-none group transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Sewing Residence</span>
                      {renderSortIndicator('sewingDurationMs')}
                    </div>
                  </th>
                  <th 
                    onClick={() => requestSort('totalLeadTimeMs')}
                    className="px-5 py-3 text-[10px] font-extrabold text-slate-450 uppercase tracking-wider cursor-pointer hover:bg-slate-100/80 hover:text-slate-700 select-none group transition-colors"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Total Cycle Time</span>
                      {renderSortIndicator('totalLeadTimeMs')}
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedLifecycles.map((item) => {
                  const isCuttingActive = item.status === 'Cutting';
                  const isSewingActive = item.status === 'Sewing';
                  const isFinished = item.status === 'Finish Good';

                  return (
                    <tr key={item.orderId} className="hover:bg-slate-50/70 transition-colors duration-150">
                      {/* Customer / Order Details */}
                      <td className="px-5 py-4">
                        <div>
                          <div className="flex items-center space-x-1.5">
                            {(() => {
                              const norm = (item.status || '').toLowerCase().trim();
                              let badgeStyle = 'bg-slate-100 text-slate-700 border-slate-200';
                              let dotStyle = 'bg-slate-400';
                              if (norm.includes('cut')) {
                                badgeStyle = 'bg-blue-50 text-blue-700 border-blue-150';
                                dotStyle = 'bg-blue-500';
                              } else if (norm.includes('sew')) {
                                badgeStyle = 'bg-orange-50 text-orange-700 border-orange-150';
                                dotStyle = 'bg-orange-500';
                              } else if (norm.includes('fg') || norm.includes('finish') || norm.includes('complete') || norm.includes('good') || norm.includes('done')) {
                                badgeStyle = 'bg-emerald-50 text-emerald-700 border-emerald-150';
                                dotStyle = 'bg-emerald-500';
                              }
                              return (
                                <button
                                  type="button"
                                  onClick={() => handleOpenPOInfo(item.orderNumber)}
                                  className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-md text-[10px] font-black border shadow-3xs cursor-pointer hover:scale-105 hover:ring-2 hover:ring-indigo-400/60 transition-all ${badgeStyle}`}
                                  title="Click to view Production Order Info"
                                >
                                  <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} />
                                  <span>#{toUpperCase(item.orderNumber)}</span>
                                </button>
                              );
                            })()}
                            
                            {/* Priority Badge */}
                            <span className={`px-1.5 py-0.5 rounded-md text-[8px] font-extrabold ${
                              item.priority === 'High' 
                                ? 'bg-rose-50 text-rose-600 border border-rose-100/55'
                                : item.priority === 'Medium'
                                ? 'bg-amber-50 text-amber-600 border border-amber-100/55'
                                : 'bg-slate-50 text-slate-500 border border-slate-100'
                            }`}>
                              {item.priority}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenPOInfo(item.orderNumber)}
                            className="text-[10px] text-slate-650 hover:text-indigo-600 block font-bold mt-0.5 cursor-pointer text-left hover:underline"
                            title="Click to view Production Order Info"
                          >
                            {item.styleCode}
                          </button>
                          <span className="text-[9px] text-slate-400 block font-medium uppercase mt-0.5">{item.customer} • {item.quantity} Qty</span>
                        </div>
                      </td>

                      {/* Cutting Phase Entering Date */}
                      <td className="px-5 py-4 font-mono text-[10px] font-semibold text-slate-700">
                        {item.cuttingDate ? (
                          <div className="space-y-0.5">
                            <span className={`flex items-center space-x-1 font-extrabold ${
                              item.cuttingPVA === 'Early' ? 'text-indigo-700' :
                              item.cuttingPVA === 'Late' ? 'text-rose-700' :
                              'text-emerald-700'
                            }`}>
                              <Calendar size={11} className={
                                item.cuttingPVA === 'Early' ? 'text-indigo-500' :
                                item.cuttingPVA === 'Late' ? 'text-rose-500' :
                                'text-emerald-500'
                              } />
                              <span>{formatDateTimeParts(item.cuttingDate).date}</span>
                            </span>
                            {formatDateTimeParts(item.cuttingDate).time && (
                              <span className={`text-[9px] font-bold block ${
                                item.cuttingPVA === 'Early' ? 'text-indigo-600/85' :
                                item.cuttingPVA === 'Late' ? 'text-rose-600/85' :
                                'text-emerald-600/85'
                              }`}>{formatDateTimeParts(item.cuttingDate).time}</span>
                            )}
                          </div>
                        ) : item.cuttingDueDate === '' ? (
                          <span className="text-[9px] font-bold text-sky-600 bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded uppercase">CMT (Buyer Cut)</span>
                        ) : (
                          <span className="text-slate-350 italic">Not started</span>
                        )}
                      </td>

                      {/* Sewing Phase Entering Date */}
                      <td className="px-5 py-4 font-mono text-[10px] font-semibold text-slate-700">
                        {item.sewingDate ? (
                          <div className="space-y-0.5">
                            <span className={`flex items-center space-x-1 font-extrabold ${
                              item.sewingPVA === 'Early' ? 'text-indigo-700' :
                              item.sewingPVA === 'Late' ? 'text-rose-700' :
                              'text-emerald-700'
                            }`}>
                              <Calendar size={11} className={
                                item.sewingPVA === 'Early' ? 'text-indigo-500' :
                                item.sewingPVA === 'Late' ? 'text-rose-500' :
                                'text-emerald-500'
                              } />
                              <span>{formatDateTimeParts(item.sewingDate).date}</span>
                            </span>
                            {formatDateTimeParts(item.sewingDate).time && (
                              <span className={`text-[9px] font-bold block ${
                                item.sewingPVA === 'Early' ? 'text-indigo-600/85' :
                                item.sewingPVA === 'Late' ? 'text-rose-600/85' :
                                'text-emerald-600/85'
                              }`}>{formatDateTimeParts(item.sewingDate).time}</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-350 italic">
                            {item.cuttingDueDate === '' ? 'Waiting panels / sewing' : 'Pending cutting'}
                          </span>
                        )}
                      </td>

                      {/* Finish Good Date */}
                      <td className="px-5 py-4 font-mono text-[10px] font-semibold text-slate-700">
                        {item.finishGoodDate ? (
                          <div className="space-y-0.5">
                            <span className={`flex items-center space-x-1 font-extrabold ${
                              item.totalPVA === 'Early' ? 'text-indigo-700' :
                              item.totalPVA === 'Late' ? 'text-rose-700' :
                              'text-emerald-700'
                            }`}>
                              <CheckCircle2 size={11} className={
                                item.totalPVA === 'Early' ? 'text-indigo-500' :
                                item.totalPVA === 'Late' ? 'text-rose-500' :
                                'text-emerald-500'
                              } />
                              <span>{formatDateTimeParts(item.finishGoodDate).date}</span>
                            </span>
                            {formatDateTimeParts(item.finishGoodDate).time && (
                              <span className={`text-[9px] font-bold block ${
                                item.totalPVA === 'Early' ? 'text-indigo-600/85' :
                                item.totalPVA === 'Late' ? 'text-rose-600/85' :
                                'text-emerald-600/85'
                              }`}>{formatDateTimeParts(item.finishGoodDate).time}</span>
                            )}
                            {!isReadOnly && onCleanProcess && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPendingCleanConfirm({
                                    orderId: item.orderId,
                                    orderNumber: item.orderNumber
                                  });
                                }}
                                className="mt-1 text-[8.5px] font-extrabold text-rose-500 hover:text-rose-700 hover:underline flex items-center space-x-0.5 cursor-pointer"
                                title="Clean FG Actual Finish"
                              >
                                <span>Clean & Revert</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className={`inline-flex items-center space-x-1 px-2 py-0.5 text-[8px] font-black uppercase rounded border ${
                            item.totalPVA === 'Late'
                              ? 'bg-rose-50 text-rose-600 border-rose-100'
                              : 'bg-amber-50 text-amber-600 border border-amber-100'
                          }`}>
                            {item.totalPVA === 'Late' ? 'Late / In Prod' : 'In Production'}
                          </span>
                        )}
                      </td>

                      {/* Cutting duration (Time stayed in Cutting) */}
                      <td className="px-5 py-4">
                        {item.cuttingDueDate === '' ? (
                          <span className="text-[9.5px] font-bold text-sky-600 italic">Skipped (CMT)</span>
                        ) : (
                        <div className="space-y-1 max-w-[130px]">
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[10.5px] font-bold text-slate-800">
                              {formatDurationHuman(item.cuttingDurationMs)}
                            </span>
                            {isCuttingActive && (
                              <span className="px-1 py-0.2 text-[7px] bg-sky-100 text-sky-700 font-black rounded uppercase animate-pulse">
                                Active
                              </span>
                            )}
                          </div>
                          {/* visual timeline indicator */}
                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div 
                              className={`h-full rounded-full ${isCuttingActive ? 'bg-sky-500 animate-pulse' : 'bg-slate-400'}`}
                              style={{ width: `${Math.min(100, (item.cuttingDurationMs / (4 * 24 * 60 * 60 * 1000)) * 100)}%` }}
                              title={`Visual benchmark vs 4-day cutting target`}
                            />
                          </div>
                        </div>
                        )}
                      </td>

                      {/* Sewing duration (Time stayed in Sewing) */}
                      <td className="px-5 py-4">
                        <div className="space-y-1 max-w-[130px]">
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[10.5px] font-bold text-slate-800">
                              {item.sewingDate ? formatDurationHuman(item.sewingDurationMs) : '--'}
                            </span>
                            {isSewingActive && (
                              <span className="px-1 py-0.2 text-[7px] bg-amber-100 text-amber-700 font-black rounded uppercase animate-pulse">
                                Active
                              </span>
                            )}
                          </div>
                          {/* visual timeline indicator */}
                          {item.sewingDate && (
                            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div 
                                className={`h-full rounded-full ${isSewingActive ? 'bg-amber-500 animate-pulse' : 'bg-slate-400'}`}
                                style={{ width: `${Math.min(100, (item.sewingDurationMs / (8 * 24 * 60 * 60 * 1000)) * 100)}%` }}
                                title={`Visual benchmark vs 8-day sewing target`}
                              />
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Total Cycle Latency */}
                      <td className="px-5 py-4 font-mono text-xs font-bold text-slate-800">
                        <div className="flex items-center space-x-1.5">
                          <span>
                            {formatDurationHuman(item.totalLeadTimeMs)}
                          </span>
                          {!isFinished && (
                            <span className="text-[9px] text-slate-400 font-bold uppercase">(ongoing)</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inline user guidance helpful tips */}
      <div className="bg-indigo-50/50 border border-indigo-100 rounded-2xl p-4 flex items-start space-x-3.5">
        <span className="p-1.5 bg-indigo-50 text-indigo-600 border border-indigo-100 rounded-xl mt-0.5">
          <Info size={14} className="stroke-[2.5]" />
        </span>
        <div className="space-y-1">
          <h5 className="font-extrabold text-[10px] uppercase text-indigo-950 tracking-wider">How stay times are calculated</h5>
          <p className="text-[9.5px] text-slate-650 leading-relaxed font-semibold">
            The stay durations trace the history of status transitions. For finished items, stay time in **Cutting** is calculated as the time elapsed between entering Cutting and entering Sewing. Time in **Sewing** is the time between entering Sewing and completing production to **Finish Good**. Ongoing cards evaluate live stay times compared to the current simulated benchmark date.
          </p>
        </div>
      </div>
        </>
      )}

      {/* Production Order Info Mini Detail Modal */}
      {selectedPOForInfo && (
        <OrderMiniDetailModal
          order={selectedPOForInfo}
          onClose={() => {
            setSelectedPOForInfo(null);
            setHoveredPOColor(null);
            setSelectedDetailColor(null);
          }}
          offDays={offDays}
          ovtDays={ovtDays}
          modelLeadTimes={modelLeadTimes}
          modelCatalogue={modelCatalogue}
        />
      )}

      {/* Stylized Stay & Bottleneck Analysis Report Modal */}
      <StylizedStayReportModal 
        isOpen={isStylizedStayReportOpen}
        onClose={() => setIsStylizedStayReportOpen(false)}
        orders={orders}
        selectedMonthFilter={monthFilter}
        selectedLineFilter={lineFilter}
        offDays={offDays}
        ovtDays={ovtDays}
        modelLeadTimes={modelLeadTimes}
        modelCatalogue={modelCatalogue}
        onOrderClick={(orderNum) => {
          setIsStylizedStayReportOpen(false);
          handleOpenPOInfo(orderNum);
        }}
      />

      {pendingCleanConfirm && onCleanProcess && (
        <ConfirmDialog
          isOpen={true}
          title={`Revert Finish Good for #${pendingCleanConfirm.orderNumber}`}
          message={`Clean Finish Good lead time for #${pendingCleanConfirm.orderNumber}? This will revert its status back to Sewing.`}
          confirmLabel="Clean & Revert"
          variant="warning"
          onConfirm={() => {
            const targetId = pendingCleanConfirm.orderId;
            setPendingCleanConfirm(null);
            onCleanProcess(targetId, 'actualFGFinishDate');
          }}
          onCancel={() => setPendingCleanConfirm(null)}
        />
      )}
    </div>
  );
}
