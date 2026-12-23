import React, { useState, useEffect } from 'react';
import { ProductionOrder, OvertimeDayConfig, OvertimeConfigsMap, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import { calculateOrderLifecycle } from './LifecycleReport';
import OvertimeConfigModal from './OvertimeConfigModal';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { 
  parseLocalDate, 
  formatLocalDate, 
  isIndonesianBusinessDay, 
  INDONESIAN_HOLIDAY_NAMES, 
  INDONESIAN_HOLIDAYS_SET,
  calculateStageDueDates,
  isCantDeliver
} from '../utils/dateHelper';
import { toSentenceCase, toUpperCase } from '../utils/textHelper';
import { isCmtOrder } from '../utils/modelHelper';
import { 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown,
  ChevronUp,
  Calendar, 
  Search, 
  Plus, 
  Scissors, 
  Layers, 
  CheckCircle2, 
  Info, 
  AlertTriangle, 
  Clock, 
  Sparkles,
  Filter,
  Settings
} from 'lucide-react';

interface ProductionCalendarProps {
  orders: ProductionOrder[];
  onAddOrderWithStartDate?: (dateStr: string) => void;
  onEditOrder?: (order: ProductionOrder) => void;
  isReadOnly?: boolean;
  selectedMonthFilter?: string;
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
  onToggleOffDay?: (dateStr: string) => void;
  onToggleOvtDay?: (dateStr: string) => void;
  onSaveOvtConfig?: (config: OvertimeDayConfig) => void;
  onRemoveOvtDay?: (dateStr: string) => void;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
}

export default function ProductionCalendar({ 
  orders, 
  onAddOrderWithStartDate, 
  onEditOrder, 
  isReadOnly = false,
  selectedMonthFilter = 'All',
  offDays = [],
  ovtDays = [],
  ovtConfigs = {},
  onToggleOffDay,
  onToggleOvtDay,
  onSaveOvtConfig,
  onRemoveOvtDay,
  modelLeadTimes,
  modelCatalogue
}: ProductionCalendarProps) {
  // Use real current system date
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string>(formatLocalDate(new Date()));
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [ovtModalDate, setOvtModalDate] = useState<string | null>(null);

  useEscapeKey(() => setIsFullScreen(false), isFullScreen);

  // Automatically jump to selected month level if specified
  useEffect(() => {
    if (selectedMonthFilter && selectedMonthFilter !== 'All') {
      const parts = selectedMonthFilter.split('-');
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      if (!isNaN(y) && !isNaN(m)) {
        setCurrentDate(new Date(y, m - 1, 15)); // Jump to middle of the selected month
      }
    }
  }, [selectedMonthFilter]);
  const [calendarMode, setCalendarMode] = useState<'plan' | 'actual'>('plan');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterCutting, setFilterCutting] = useState<boolean>(true);
  const [filterSewing, setFilterSewing] = useState<boolean>(true);
  const [filterFG, setFilterFG] = useState<boolean>(true);
  const [selectedLine, setSelectedLine] = useState<string>('All');
  const [viewRange, setViewRange] = useState<'month' | 'currentWeek'>('month');
  const [showWorkdayFilters, setShowWorkdayFilters] = useState<boolean>(false);
  const [showMonthlySummary, setShowMonthlySummary] = useState<boolean>(false);

  const weekRangeCells = React.useMemo(() => {
    const rangeCells: { date: Date; dateStr: string; isCurrentMonth: boolean }[] = [];
    const baseDate = new Date(); // Real system date
    
    for (let i = 0; i <= 7; i++) {
      const d = new Date(baseDate.getTime());
      d.setDate(baseDate.getDate() - i);
      const dayOfWeek = d.getDay();
      if (dayOfWeek !== 0 && dayOfWeek !== 6) {
        rangeCells.push({
          date: d,
          dateStr: formatLocalDate(d),
          isCurrentMonth: true
        });
      }
    }
    return rangeCells.sort((a, b) => a.date.getTime() - b.date.getTime());
  }, []);

  const availableLines = React.useMemo(() => {
    const lines = new Set<string>(['Line 1', 'Line 2', 'Line 3', 'Line 4', 'Line 5']);
    orders.forEach(o => {
      if (o.line) {
        lines.add(o.line);
      }
    });
    return Array.from(lines).sort();
  }, [orders]);

  // Calendar calculations
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const firstDayOfMonth = new Date(year, month, 1);
  // Shift so that Monday is 0, Sunday is 6
  const startDayOfWeek = (firstDayOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };

  const handleGoToSimulatedToday = () => {
    setCurrentDate(new Date());
    setSelectedDateStr(formatLocalDate(new Date()));
  };

  // Generate calendar cells (grid of full weeks, including preceding/following months padding)
  const cells: { date: Date; dateStr: string; isCurrentMonth: boolean }[] = [];

  // Padding from previous month
  const prevMonthDate = new Date(year, month, 0);
  const prevMonthDays = prevMonthDate.getDate();
  for (let i = startDayOfWeek - 1; i >= 0; i--) {
    const d = new Date(year, month - 1, prevMonthDays - i);
    cells.push({
      date: d,
      dateStr: formatLocalDate(d),
      isCurrentMonth: false
    });
  }

  // Active month days
  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, month, d);
    cells.push({
      date: dateObj,
      dateStr: formatLocalDate(dateObj),
      isCurrentMonth: true
    });
  }

  // Padding from next month to complete the row factor of 7
  const totalCellsCount = Math.ceil(cells.length / 7) * 7;
  const nextMonthPadding = totalCellsCount - cells.length;
  for (let d = 1; d <= nextMonthPadding; d++) {
    const dateObj = new Date(year, month + 1, d);
    cells.push({
      date: dateObj,
      dateStr: formatLocalDate(dateObj),
      isCurrentMonth: false
    });
  }

  // Split cells into rows of weeks
  const weeks: typeof cells[] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  // Helper values for holiday lookup
  const getDayHolidayName = (dateStr: string): string | null => {
    return INDONESIAN_HOLIDAY_NAMES[dateStr] || null;
  };

  const isWeekend = (date: Date): boolean => {
    const day = date.getDay();
    return day === 0 || day === 6; // Sunday or Saturday
  };

  // Filter orders based on quick search, selected line, and exclude Can't Deliver from schedule load
  const filteredOrders = React.useMemo(() => orders.filter(o => {
    if (isCantDeliver(o)) return false;

    // Check line match
    const orderLine = o.line || 'Line 2';
    if (selectedLine !== 'All' && orderLine !== selectedLine) return false;

    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      o.orderNumber.toLowerCase().includes(q) ||
      o.styleCode.toLowerCase().includes(q) ||
      o.customer.toLowerCase().includes(q) ||
      (o.notes && o.notes.toLowerCase().includes(q))
    );
  }), [orders, selectedLine, searchQuery]);

  const displayedOrders = filteredOrders;

  type DayMilestoneEvent = {
    type: 'cutting' | 'sewing' | 'fg';
    order: ProductionOrder;
    label: string;
  };

  type DayLoadStats = {
    totalPcs: number;
    uniqueLots: number;
    cuttingPcs: number;
    cuttingLots: number;
    sewingPcs: number;
    sewingLots: number;
    fgPcs: number;
    fgLots: number;
    lineBreakdown: { line: string; pcs: number; lots: number }[];
  };

  const buildMilestonesAndLoad = React.useCallback((forceMode?: 'plan' | 'actual') => {
    const mode = forceMode || calendarMode;
    const eventsMap = new Map<string, DayMilestoneEvent[]>();
    const loadMap = new Map<string, DayLoadStats>();
    const uniqueOrdersPerDay = new Map<string, Map<string, ProductionOrder>>();

    const pushEvent = (dateStr: string | null, ev: DayMilestoneEvent) => {
      if (!dateStr) return;
      const list = eventsMap.get(dateStr) || [];
      list.push(ev);
      eventsMap.set(dateStr, list);

      let orderMap = uniqueOrdersPerDay.get(dateStr);
      if (!orderMap) {
        orderMap = new Map<string, ProductionOrder>();
        uniqueOrdersPerDay.set(dateStr, orderMap);
      }
      orderMap.set(ev.order.id, ev.order);
    };

    displayedOrders.forEach(o => {
      const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);
      if (mode === 'plan') {
        const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays, o.styleCode, modelLeadTimes);
        const cutting = isCmt ? null : (o.cuttingDueDate || stages.cuttingDueDate);
        const sewing = o.sewingDueDate || stages.sewingDueDate;
        const fg = o.dueDate;

        if (!isCmt && filterCutting && cutting) {
          pushEvent(cutting, { type: 'cutting', order: o, label: `✂️ Cutting Due: ${toUpperCase(o.orderNumber)}` });
        }
        if (filterSewing && sewing) {
          pushEvent(sewing, { type: 'sewing', order: o, label: `🧵 Sewing Due: ${toUpperCase(o.orderNumber)}` });
        }
        if (filterFG && fg) {
          pushEvent(fg, { type: 'fg', order: o, label: `🏁 FG Due: ${toUpperCase(o.orderNumber)}` });
        }
      } else {
        const lifecycle = calculateOrderLifecycle(o, offDays, ovtDays, modelLeadTimes);
        const toDateStr = (isoStr: string | null) => isoStr ? isoStr.split('T')[0] : null;

        const actCutting = isCmt ? null : toDateStr(lifecycle.cuttingDate);
        const actSewing = toDateStr(lifecycle.sewingDate);
        const actFG = toDateStr(lifecycle.finishGoodDate);

        if (!isCmt && filterCutting && actCutting) {
          pushEvent(actCutting, { type: 'cutting', order: o, label: `✂️ Actual Cut: ${toUpperCase(o.orderNumber)}` });
        }
        if (filterSewing && actSewing) {
          pushEvent(actSewing, { type: 'sewing', order: o, label: `🧵 Actual Sew: ${toUpperCase(o.orderNumber)}` });
        }
        if (filterFG && actFG) {
          pushEvent(actFG, { type: 'fg', order: o, label: `🏁 Actual FG Done: ${toUpperCase(o.orderNumber)}` });
        }
      }
    });

    eventsMap.forEach((events, dateStr) => {
      const uniqueMap = uniqueOrdersPerDay.get(dateStr) || new Map<string, ProductionOrder>();
      let totalPcs = 0;
      const lineTotals: Record<string, { pcs: number; lots: number }> = {};

      uniqueMap.forEach(o => {
        const qty = Number(o.quantity) || 0;
        totalPcs += qty;
        const lineName = o.line || 'Line 2';
        if (!lineTotals[lineName]) lineTotals[lineName] = { pcs: 0, lots: 0 };
        lineTotals[lineName].pcs += qty;
        lineTotals[lineName].lots += 1;
      });

      let cuttingPcs = 0;
      let cuttingLots = 0;
      let sewingPcs = 0;
      let sewingLots = 0;
      let fgPcs = 0;
      let fgLots = 0;

      events.forEach(ev => {
        const qty = Number(ev.order.quantity) || 0;
        if (ev.type === 'cutting') {
          cuttingPcs += qty;
          cuttingLots += 1;
        } else if (ev.type === 'sewing') {
          sewingPcs += qty;
          sewingLots += 1;
        } else if (ev.type === 'fg') {
          fgPcs += qty;
          fgLots += 1;
        }
      });

      const lineBreakdown = Object.entries(lineTotals)
        .map(([line, data]) => ({ line, pcs: data.pcs, lots: data.lots }))
        .sort((a, b) => a.line.localeCompare(b.line));

      loadMap.set(dateStr, {
        totalPcs,
        uniqueLots: uniqueMap.size,
        cuttingPcs,
        cuttingLots,
        sewingPcs,
        sewingLots,
        fgPcs,
        fgLots,
        lineBreakdown
      });
    });

    return { eventsMap, loadMap };
  }, [displayedOrders, calendarMode, filterCutting, filterSewing, filterFG, offDays, ovtDays, modelLeadTimes, modelCatalogue]);

  const activeCalendarData = React.useMemo(() => buildMilestonesAndLoad(), [buildMilestonesAndLoad]);
  const planCalendarData = React.useMemo(() => buildMilestonesAndLoad('plan'), [buildMilestonesAndLoad]);
  const actualCalendarData = React.useMemo(() => buildMilestonesAndLoad('actual'), [buildMilestonesAndLoad]);

  const emptyDayLoad: DayLoadStats = {
    totalPcs: 0,
    uniqueLots: 0,
    cuttingPcs: 0,
    cuttingLots: 0,
    sewingPcs: 0,
    sewingLots: 0,
    fgPcs: 0,
    fgLots: 0,
    lineBreakdown: []
  };

  // Organize milestones and load for each day
  const getMilestonesForDay = (dateStr: string, forceMode?: 'plan' | 'actual') => {
    if (forceMode === 'plan') return planCalendarData.eventsMap.get(dateStr) || [];
    if (forceMode === 'actual') return actualCalendarData.eventsMap.get(dateStr) || [];
    return activeCalendarData.eventsMap.get(dateStr) || [];
  };

  const getDayLoad = (dateStr: string, forceMode?: 'plan' | 'actual'): DayLoadStats => {
    if (forceMode === 'plan') return planCalendarData.loadMap.get(dateStr) || emptyDayLoad;
    if (forceMode === 'actual') return actualCalendarData.loadMap.get(dateStr) || emptyDayLoad;
    return activeCalendarData.loadMap.get(dateStr) || emptyDayLoad;
  };

  // Monthly load thresholds & summary stats
  const viewedMonthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;

  const monthlySummary = React.useMemo(() => {
    let activeLoadDaysCount = 0;
    let totalActiveDayPcs = 0;
    let maxMonthDayPcs = 0;
    let peakDayStr: string | null = null;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = formatLocalDate(new Date(year, month, d));
      const load = activeCalendarData.loadMap.get(dateStr);
      if (load && load.totalPcs > 0) {
        activeLoadDaysCount += 1;
        totalActiveDayPcs += load.totalPcs;
        if (load.totalPcs > maxMonthDayPcs) {
          maxMonthDayPcs = load.totalPcs;
          peakDayStr = dateStr;
        }
      }
    }

    const avgActiveDayPcs = activeLoadDaysCount > 0 ? Math.round(totalActiveDayPcs / activeLoadDaysCount) : 0;
    const heavyThreshold = Math.max(1200, Math.round(avgActiveDayPcs * 1.35));
    const peakThreshold = Math.max(heavyThreshold + 400, Math.round(avgActiveDayPcs * 1.85));

    const plannedLotsThisMonth = displayedOrders.filter(o => o.dueDate && o.dueDate.startsWith(viewedMonthPrefix));
    const totalPlannedLotsCount = plannedLotsThisMonth.length;
    const totalPlannedPcs = plannedLotsThisMonth.reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);

    const finishedPlannedLots = plannedLotsThisMonth.filter(o => o.status === 'Finish Good');
    const finishedPlannedLotsCount = finishedPlannedLots.length;
    const finishedPlannedPcs = finishedPlannedLots.reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);

    const fgMonthCompletionRate = totalPlannedLotsCount > 0
      ? Math.round((finishedPlannedLotsCount / totalPlannedLotsCount) * 100)
      : 0;
    const fgMonthPcsRate = totalPlannedPcs > 0
      ? Math.round((finishedPlannedPcs / totalPlannedPcs) * 100)
      : 0;

    const actualFinishedThisMonth = displayedOrders.filter(o => {
      const lifecycle = calculateOrderLifecycle(o);
      const actualFGDateStr = lifecycle.finishGoodDate ? lifecycle.finishGoodDate.split('T')[0] : null;
      return actualFGDateStr && actualFGDateStr.startsWith(viewedMonthPrefix);
    });
    const actualFinishedThisMonthCount = actualFinishedThisMonth.length;
    const actualFinishedPcsThisMonth = actualFinishedThisMonth.reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);

    return {
      activeLoadDaysCount,
      avgActiveDayPcs,
      maxMonthDayPcs,
      peakDayStr,
      heavyThreshold,
      peakThreshold,
      totalPlannedLotsCount,
      totalPlannedPcs,
      finishedPlannedLotsCount,
      finishedPlannedPcs,
      fgMonthCompletionRate,
      fgMonthPcsRate,
      actualFinishedThisMonthCount,
      actualFinishedPcsThisMonth
    };
  }, [year, month, daysInMonth, activeCalendarData, displayedOrders, viewedMonthPrefix]);

  const getLoadTier = (totalPcs: number): 'none' | 'normal' | 'heavy' | 'peak' => {
    if (totalPcs <= 0) return 'none';
    if (totalPcs >= monthlySummary.peakThreshold) return 'peak';
    if (totalPcs >= monthlySummary.heavyThreshold) return 'heavy';
    return 'normal';
  };

  // Compute stats for selected date
  const selectedDateObj = parseLocalDate(selectedDateStr);
  const selectedIsHoliday = INDONESIAN_HOLIDAYS_SET.has(selectedDateStr);
  const selectedHolidayName = getDayHolidayName(selectedDateStr);
  const selectedIsWeekend = isWeekend(selectedDateObj);
  
  const isCustomOff = offDays.includes(selectedDateStr);
  const isCustomOvt = ovtDays.includes(selectedDateStr);
  const selectedIsOff = cellIsOffCheck(selectedIsWeekend, selectedIsHoliday, isCustomOff, isCustomOvt);

  function cellIsOffCheck(isWknd: boolean, isHol: boolean, custOff: boolean, custOvt: boolean) {
    return custOff || ((isWknd || isHol) && !custOvt);
  }

  const selectedDayMilestones = getMilestonesForDay(selectedDateStr);
  const selectedDayLoad = getDayLoad(selectedDateStr);
  const selectedDayLoadTier = getLoadTier(selectedDayLoad.totalPcs);

  // Active production run spanning selected date
  const selectedActiveWorkspanOrders = displayedOrders.filter(o => {
    if (calendarMode === 'plan') {
      if (!o.startDate || !o.dueDate) return false;
      const start = parseLocalDate(o.startDate).getTime();
      const end = parseLocalDate(o.dueDate).getTime();
      const sel = selectedDateObj.getTime();
      return sel >= start && sel <= end;
    } else {
      const lifecycle = calculateOrderLifecycle(o);
      if (!lifecycle.createdDate) return false;
      
      const start = parseLocalDate(lifecycle.createdDate.split('T')[0]).getTime();
      const endStr = lifecycle.finishGoodDate ? lifecycle.finishGoodDate.split('T')[0] : formatLocalDate(new Date()); // SYSTEM TODAY
      const end = parseLocalDate(endStr).getTime();
      const sel = selectedDateObj.getTime();
      return sel >= start && sel <= end;
    }
  });
  const selectedWorkspanTotalPcs = selectedActiveWorkspanOrders.reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);

  const { totalWorkdays, totalCalendarDays } = React.useMemo(() => {
    let workdaysCount = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const dateObj = new Date(year, month, d);
      if (isIndonesianBusinessDay(dateObj, offDays, ovtDays)) {
        workdaysCount++;
      }
    }
    return {
      totalWorkdays: workdaysCount,
      totalCalendarDays: daysInMonth
    };
  }, [year, month, daysInMonth, offDays, ovtDays]);

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const renderStandardCell = (cell: { date: Date; dateStr: string; isCurrentMonth: boolean }) => {
    const cellHolidayName = getDayHolidayName(cell.dateStr);
    const cellIsHoliday = cellHolidayName !== null;
    const cellIsWeekend = isWeekend(cell.date);
    const cellIsCustomOff = offDays.includes(cell.dateStr);
    const cellIsCustomOvt = ovtDays.includes(cell.dateStr);
    const isSelected = selectedDateStr === cell.dateStr;
    const dayMilestones = getMilestonesForDay(cell.dateStr);
    const dayLoad = getDayLoad(cell.dateStr);
    const loadTier = getLoadTier(dayLoad.totalPcs);

    const isTodayMock = cell.dateStr === formatLocalDate(new Date());

    let bgClass = '';
    if (cellIsCustomOff) {
      bgClass = 'bg-red-100/30 border border-dashed border-red-200/60';
    } else if (cellIsCustomOvt) {
      bgClass = 'bg-amber-50/40 border border-amber-100/50';
    } else if (cellIsHoliday) {
      bgClass = 'bg-rose-50/70 border border-dashed border-rose-200/50';
    } else if (cellIsWeekend) {
      bgClass = 'bg-red-50/20';
    } else if (loadTier === 'peak') {
      bgClass = 'bg-rose-50/40';
    } else if (loadTier === 'heavy') {
      bgClass = 'bg-amber-50/40';
    }

    let cellTextColor = 'text-slate-700 font-bold';
    if (isTodayMock) {
      cellTextColor = 'bg-slate-900 border border-slate-900 text-white flex items-center justify-center h-5 w-5 rounded-full text-center tracking-tighter font-bold';
    } else if (cellIsCustomOff) {
      cellTextColor = 'text-red-700 font-black';
    } else if (cellIsCustomOvt) {
      cellTextColor = 'text-amber-700 font-black';
    } else if (cellIsWeekend) {
      cellTextColor = 'text-red-600 font-black';
    } else if (cellIsHoliday) {
      cellTextColor = 'text-rose-600 font-extrabold';
    }

    const loadTooltipParts: string[] = [];
    if (dayLoad.totalPcs > 0) {
      loadTooltipParts.push(`Daily Volume: ${dayLoad.totalPcs.toLocaleString()} pcs (${dayLoad.uniqueLots} lot${dayLoad.uniqueLots > 1 ? 's' : ''})`);
      const stageParts: string[] = [];
      if (dayLoad.cuttingPcs > 0) stageParts.push(`Cut: ${dayLoad.cuttingPcs.toLocaleString()}p`);
      if (dayLoad.sewingPcs > 0) stageParts.push(`Sew: ${dayLoad.sewingPcs.toLocaleString()}p`);
      if (dayLoad.fgPcs > 0) stageParts.push(`FG: ${dayLoad.fgPcs.toLocaleString()}p`);
      if (stageParts.length > 0) loadTooltipParts.push(stageParts.join(' • '));
      if (dayLoad.lineBreakdown.length > 0) {
        loadTooltipParts.push(dayLoad.lineBreakdown.map(l => `${l.line}: ${l.pcs.toLocaleString()}p (${l.lots})`).join(' | '));
      }
    }

    const loadBadgeClass =
      loadTier === 'peak'
        ? 'bg-rose-100/90 text-rose-800 border-rose-200'
        : loadTier === 'heavy'
          ? 'bg-amber-100/90 text-amber-800 border-amber-200'
          : 'bg-indigo-50/90 text-indigo-700 border-indigo-200/70';

    const loadBarColor =
      loadTier === 'peak'
        ? 'bg-rose-500'
        : loadTier === 'heavy'
          ? 'bg-amber-500'
          : 'bg-indigo-500';

    const loadBarWidthPct =
      dayLoad.totalPcs > 0
        ? Math.max(12, Math.min(100, Math.round((dayLoad.totalPcs / Math.max(1, monthlySummary.maxMonthDayPcs)) * 100)))
        : 0;

    const remainingMilestones = dayMilestones.slice(3);
    const remainingUniquePcs = Array.from(
      new Map(remainingMilestones.map(ev => [ev.order.id, ev.order])).values()
    ).reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);

    return (
      <button
        key={cell.dateStr}
        onClick={() => setSelectedDateStr(cell.dateStr)}
        className={`p-2 flex flex-col justify-between items-stretch text-left group transition-all duration-150 cursor-pointer focus:outline-hidden relative ${
          !cell.isCurrentMonth ? 'bg-slate-100/60' : ''
        } ${bgClass} ${
          isSelected 
            ? 'ring-2.5 ring-indigo-500/80 z-10 bg-indigo-50/10' 
            : 'hover:bg-slate-50/60'
        }`}
      >
        <div className="flex items-center justify-between w-full mb-1">
          <span className={`text-[11px] shrink-0 ${cellTextColor}`}>
            {cell.date.getDate()}
          </span>

          <div className="flex flex-col items-end gap-0.5 max-w-[70%]">
            {cellIsCustomOff && (
              <span className="text-[7px] bg-red-100 text-red-700 px-1 py-0.2 rounded-full font-black uppercase tracking-tight border border-red-200/50 block scale-90 origin-right">
                OFF (Custom)
              </span>
            )}
            {cellIsCustomOvt && (() => {
              const cfg = ovtConfigs?.[cell.dateStr];
              const stageText = cfg?.stage === 'sewing' ? 'Sew' : cfg?.stage === 'all' ? 'All' : 'Cut';
              const modeText = cfg?.adjustSchedule ? 'Plan' : 'Buf';
              return (
                <span 
                  className="text-[7px] bg-amber-100 text-amber-800 px-1 py-0.2 rounded-full font-black uppercase tracking-tight border border-amber-250 block scale-90 origin-right"
                  title={`Overtime: ${stageText} • ${cfg?.adjustSchedule ? 'Planned Workday' : 'Unplanned Improvement Buffer'}`}
                >
                  OVT ({stageText}•{modeText})
                </span>
              );
            })()}
            {cellIsHoliday && !cellIsCustomOvt && !cellIsCustomOff && (
              <span 
                className="text-[7px] bg-rose-100 text-rose-700 px-1 py-0.2 rounded-full font-black uppercase tracking-tight truncate border border-rose-200/50 block scale-90 origin-right"
                title={cellHolidayName || "Indonesian Holiday"}
              >
                OFF
              </span>
            )}
            {cellIsWeekend && !cellIsHoliday && !cellIsCustomOvt && !cellIsCustomOff && (
              <span className="text-[7px] bg-red-100 text-red-700 px-1 py-0.2 rounded-full font-black uppercase tracking-tight truncate border border-red-200/50 block scale-90 origin-right">
                OFF
              </span>
            )}
          </div>
        </div>

        {/* Daily Volume & Load Indicator */}
        {dayLoad.totalPcs > 0 && (
          <div
            className={`mb-1.5 px-1.5 py-0.5 rounded-md border ${loadBadgeClass} flex flex-col gap-0.5`}
            title={loadTooltipParts.join('\n')}
          >
            <div className="flex items-center justify-between gap-1 text-[8.5px] font-black leading-none tabular-nums">
              <span className="truncate">{dayLoad.totalPcs.toLocaleString()} pcs</span>
              <span className="opacity-75 text-[7.5px] shrink-0">{dayLoad.uniqueLots}L</span>
            </div>
            <div className="h-[2.5px] w-full bg-white/70 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${loadBarColor} transition-all`}
                style={{ width: `${loadBarWidthPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex-1 flex flex-col space-y-1 overflow-y-auto mb-1 max-h-[82px] scrollbar-none">
          {dayMilestones.slice(0, 3).map((ev, evIdx) => {
            let badgeStyle = 'bg-slate-50 text-slate-700';
            if (ev.type === 'cutting') badgeStyle = 'bg-sky-50 text-sky-700 border-sky-100';
            if (ev.type === 'sewing') badgeStyle = 'bg-amber-50 text-amber-700 border-amber-100';
            if (ev.type === 'fg') badgeStyle = 'bg-emerald-50 text-emerald-700 border-emerald-100';

            const orderLine = ev.order.line || 'Line 2';
            const qtyText = (Number(ev.order.quantity) || 0).toLocaleString();
            const stageShort = ev.type === 'cutting' ? 'Cut' : ev.type === 'sewing' ? 'Sew' : (calendarMode === 'plan' ? 'FG' : 'Done');

            return (
              <div
                key={evIdx}
                className={`text-[8.5px] px-1 py-0.5 rounded-sm font-bold border ${badgeStyle} flex items-center justify-between gap-1 leading-tight`}
                title={`${ev.label} • ${toUpperCase(ev.order.styleCode)} • ${qtyText} pcs • ${orderLine}`}
              >
                <span className="truncate">{toUpperCase(ev.order.orderNumber)}</span>
                <span className="opacity-80 text-[7px] shrink-0 tabular-nums whitespace-nowrap">
                  {qtyText}p · {stageShort}
                </span>
              </div>
            );
          })}
          {remainingMilestones.length > 0 && (
            <div className="text-[7.5px] text-slate-500 font-extrabold pl-1 uppercase tracking-wider tabular-nums">
              + {remainingMilestones.length} more ({remainingUniquePcs.toLocaleString()}p)
            </div>
          )}
        </div>

        {cellIsHoliday && cell.isCurrentMonth && (
          <div className="text-[8px] text-rose-600 truncate font-semibold leading-none scale-90 origin-left mt-0.5">
            🏝️ {cellHolidayName}
          </div>
        )}
      </button>
    );
  };

  const renderFullscreenCell = (cell: { date: Date; dateStr: string; isCurrentMonth: boolean }) => {
    const cellHolidayName = getDayHolidayName(cell.dateStr);
    const cellIsHoliday = cellHolidayName !== null;
    const cellIsWeekend = isWeekend(cell.date);
    const isSelected = selectedDateStr === cell.dateStr;
    const dayMilestones = getMilestonesForDay(cell.dateStr);
    const dayLoad = getDayLoad(cell.dateStr);
    const loadTier = getLoadTier(dayLoad.totalPcs);
    const dayNum = cell.date.getDate();

    const fsLoadBadge =
      loadTier === 'peak'
        ? 'bg-rose-950/90 text-rose-300 border-rose-700/50'
        : loadTier === 'heavy'
          ? 'bg-amber-950/90 text-amber-300 border-amber-700/50'
          : 'bg-indigo-950/80 text-indigo-300 border-indigo-700/40';

    const fsLoadBar =
      loadTier === 'peak'
        ? 'bg-rose-500'
        : loadTier === 'heavy'
          ? 'bg-amber-500'
          : 'bg-indigo-500';

    const fsBarPct =
      dayLoad.totalPcs > 0
        ? Math.max(12, Math.min(100, Math.round((dayLoad.totalPcs / Math.max(1, monthlySummary.maxMonthDayPcs)) * 100)))
        : 0;

    const remainingFsMilestones = dayMilestones.slice(3);
    const remainingFsPcs = Array.from(
      new Map(remainingFsMilestones.map(ev => [ev.order.id, ev.order])).values()
    ).reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);

    return (
      <button
        key={cell.dateStr}
        onClick={() => setSelectedDateStr(cell.dateStr)}
        className={`flex flex-col justify-between p-2.5 rounded-xl border text-left cursor-pointer transition-all h-32 md:h-36 relative group ${
          isSelected
            ? 'border-indigo-500 bg-indigo-950/35 ring-1 ring-indigo-500/40'
            : cell.isCurrentMonth
            ? cellIsHoliday
              ? 'bg-rose-950/25 border-rose-900/40 hover:bg-rose-950/35 text-rose-300'
              : loadTier === 'peak'
                ? 'bg-rose-950/20 border-rose-900/45 hover:border-rose-800 hover:bg-rose-950/30'
                : loadTier === 'heavy'
                  ? 'bg-amber-950/15 border-amber-900/40 hover:border-amber-800 hover:bg-amber-950/25'
                  : 'bg-slate-850 border-slate-800/80 hover:border-slate-700 hover:bg-slate-800'
            : 'bg-slate-850 border-slate-800 text-slate-300'
        }`}
      >
        <div className="flex items-center justify-between w-full gap-1.5">
          <span className={`text-sm md:text-base font-black ${
            cellIsWeekend || cellIsHoliday
              ? 'text-rose-400 font-black'
              : isSelected
              ? 'text-indigo-300 font-black'
              : cell.isCurrentMonth
              ? 'text-slate-100'
              : 'text-slate-500'
          }`}>
            {dayNum}
          </span>

          <div className="flex items-center gap-1.5">
            {dayLoad.totalPcs > 0 && (
              <span
                className={`text-[9px] md:text-[10px] px-1.5 py-0.5 rounded-md border font-black tabular-nums ${fsLoadBadge}`}
                title={`${dayLoad.totalPcs.toLocaleString()} pcs across ${dayLoad.uniqueLots} lot(s)`}
              >
                {dayLoad.totalPcs.toLocaleString()}p
              </span>
            )}
            {cellIsHoliday && cell.isCurrentMonth && (
              <span 
                className="w-2 h-2 rounded-full bg-rose-500 shrink-0" 
                title={cellHolidayName || 'Holiday'}
              />
            )}
          </div>
        </div>

        {dayLoad.totalPcs > 0 && (
          <div className="h-[2.5px] w-full bg-slate-800 rounded-full overflow-hidden mt-1">
            <div className={`h-full rounded-full ${fsLoadBar}`} style={{ width: `${fsBarPct}%` }} />
          </div>
        )}

        <div className="space-y-1 w-full pt-1.5 overflow-hidden flex-1 flex flex-col justify-end">
          {dayMilestones.slice(0, 3).map((ev, evIdx) => {
            let badgeStyle = 'bg-slate-800 text-slate-300 border-slate-750';
            if (ev.type === 'cutting') badgeStyle = 'bg-sky-950/70 text-sky-300 border-sky-900/30';
            if (ev.type === 'sewing') badgeStyle = 'bg-amber-950/70 text-amber-300 border-amber-900/30';
            if (ev.type === 'fg') badgeStyle = 'bg-emerald-950/70 text-emerald-300 border-emerald-900/30';

            const qtyText = (Number(ev.order.quantity) || 0).toLocaleString();
            const stageShort = ev.type === 'cutting' ? 'Cut' : ev.type === 'sewing' ? 'Sew' : (calendarMode === 'plan' ? 'FG' : 'Done');

            return (
              <div
                key={evIdx}
                className={`text-[9.5px] md:text-[10.5px] px-2 py-0.5 md:py-1 rounded-md border font-extrabold ${badgeStyle} flex items-center justify-between gap-1`}
                title={`${ev.label} • ${qtyText} pcs • ${ev.order.line || 'Line 2'}`}
              >
                <span className="truncate">{toUpperCase(ev.order.orderNumber)}</span>
                <span className="opacity-85 text-[8px] md:text-[9px] font-bold shrink-0 tabular-nums whitespace-nowrap">
                  {qtyText}p · {stageShort}
                </span>
              </div>
            );
          })}
          {remainingFsMilestones.length > 0 && (
            <span className="text-[8.5px] md:text-[9.5px] text-slate-400 font-black pl-1 tabular-nums">
              + {remainingFsMilestones.length} more ({remainingFsPcs.toLocaleString()}p)
            </span>
          )}
        </div>
      </button>
    );
  };

  if (isFullScreen) {
    const planMilestones = getMilestonesForDay(selectedDateStr, 'plan');
    const actualMilestones = getMilestonesForDay(selectedDateStr, 'actual');
    const {
      totalPlannedLotsCount,
      totalPlannedPcs,
      finishedPlannedLotsCount,
      finishedPlannedPcs,
      fgMonthCompletionRate,
      fgMonthPcsRate,
      actualFinishedThisMonthCount,
      actualFinishedPcsThisMonth
    } = monthlySummary;

    return (
      <div className="fixed inset-0 bg-slate-950 text-slate-100 z-50 p-6 md:p-8 overflow-y-auto flex flex-col space-y-6">
        
        {/* Presentation Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between pb-4 border-b border-slate-800 gap-4">
          <div className="flex items-center space-x-3.5">
            <span className="text-3xl">🖥️</span>
            <div>
              <div className="flex items-center space-x-2.5">
                <h1 className="text-2xl md:text-3xl font-black tracking-tight uppercase text-white">ISA Production Schedule</h1>
                <span className="px-3 py-1 text-xs font-black bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-lg tracking-wider uppercase animate-pulse">
                  Presentation Mode
                </span>
              </div>
              <p className="text-xs md:text-sm text-slate-400 font-semibold mt-1">
                Full-screen production board optimized for screen capture and presentation ({calendarMode === 'plan' ? 'Plan Schedule' : 'Actual Track'}).
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3.5 flex-wrap gap-y-2">
            {/* Calendar View Range Toggle */}
            <div className="bg-slate-900 p-1.5 rounded-xl flex items-center border border-slate-800 shrink-0">
              <button
                onClick={() => setViewRange('month')}
                className={`px-4 py-2 text-xs md:text-sm font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                  viewRange === 'month'
                    ? 'bg-slate-800 text-white shadow-xs font-black'
                    : 'text-slate-400 hover:text-slate-300 font-bold'
                }`}
              >
                Month
              </button>
              <button
                onClick={() => setViewRange('currentWeek')}
                className={`px-4 py-2 text-xs md:text-sm font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                  viewRange === 'currentWeek'
                    ? 'bg-slate-800 text-white shadow-xs font-black'
                    : 'text-slate-400 hover:text-slate-300 font-bold'
                }`}
              >
                Today to D-7
              </button>
            </div>

            {/* Calendar Mode Toggle */}
            <div className="bg-slate-900 p-1.5 rounded-xl flex items-center border border-slate-800 shrink-0">
              <button
                onClick={() => setCalendarMode('plan')}
                className={`px-4 py-2 text-xs md:text-sm font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                  calendarMode === 'plan'
                    ? 'bg-slate-800 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-300'
                }`}
              >
                Plan
              </button>
              <button
                onClick={() => setCalendarMode('actual')}
                className={`px-4 py-2 text-xs md:text-sm font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                  calendarMode === 'actual'
                    ? 'bg-indigo-650 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-300'
                }`}
              >
                Actual
              </button>
            </div>

            {/* Date Nav */}
            <div className="flex items-center space-x-1.5 bg-slate-900 border border-slate-800 p-1.5 rounded-xl">
              <button
                onClick={handlePrevMonth}
                className="p-2 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer transition-all"
                title="Previous Month"
              >
                <ChevronLeft size={18} />
              </button>
              <div className="flex flex-col items-center min-w-[140px] justify-center text-center px-2">
                <span className="text-xs md:text-sm font-black text-slate-200 uppercase tracking-wider leading-none">
                  {monthNames[month]} {year}
                </span>
                <span className="text-[8px] font-black text-indigo-400 tracking-widest uppercase mt-1 leading-none">
                  💼 {totalWorkdays} / {totalCalendarDays} DAYS
                </span>
              </div>
              <button
                onClick={handleNextMonth}
                className="p-2 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer transition-all"
                title="Next Month"
              >
                <ChevronRight size={18} />
              </button>
            </div>

            <button
               onClick={() => setIsFullScreen(false)}
               className="px-4 py-2 text-xs md:text-sm font-black border border-rose-500/30 hover:border-rose-500/50 hover:bg-rose-500/10 text-rose-400 bg-rose-50/5 rounded-xl cursor-pointer transition-all uppercase tracking-wider flex items-center space-x-2"
            >
              <span>❌</span>
              <span>Exit Presentation</span>
            </button>
          </div>
        </div>

        {/* Quick Filters */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 border border-slate-850 p-5 rounded-2xl">
          <div className="flex items-center space-x-3.5 flex-wrap gap-y-2">
            <div className="flex items-center space-x-3">
              <span className="text-xs md:text-sm font-black text-slate-400 uppercase tracking-wider">Active Filters:</span>
              <button
                onClick={() => setFilterCutting(!filterCutting)}
                className={`px-3.5 py-2 rounded-xl text-xs md:text-sm font-black uppercase border cursor-pointer transition-all ${
                  filterCutting ? 'bg-blue-500/15 text-blue-400 border-blue-500/25' : 'bg-transparent text-slate-600 border-slate-800'
                }`}
              >
                ✂️ {calendarMode === 'plan' ? 'Cutting' : 'Actual Cut'}
              </button>
              <button
                onClick={() => setFilterSewing(!filterSewing)}
                className={`px-3.5 py-2 rounded-xl text-xs md:text-sm font-black uppercase border cursor-pointer transition-all ${
                  filterSewing ? 'bg-orange-500/15 text-orange-400 border-orange-500/25' : 'bg-transparent text-slate-600 border-slate-800'
                }`}
              >
                🧵 {calendarMode === 'plan' ? 'Sewing' : 'Actual Sew'}
              </button>
              <button
                onClick={() => setFilterFG(!filterFG)}
                className={`px-3.5 py-2 rounded-xl text-xs md:text-sm font-black uppercase border cursor-pointer transition-all ${
                  filterFG ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' : 'bg-transparent text-slate-600 border-slate-800'
                }`}
              >
                🏁 {calendarMode === 'plan' ? 'FG Due' : 'Actual FG'}
              </button>
            </div>
          </div>

          <div className="text-xs md:text-sm text-slate-400 font-bold">
            Click any calendar day below to inspect production cards.
          </div>
        </div>

        {/* Calendar Core Section */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 flex-1">
          {/* Calendar Grid on dark mode background */}
          <div className="xl:col-span-8 bg-slate-900 border border-slate-800 rounded-3xl p-5 flex flex-col shadow-xl">
            {/* Weekday Titles */}
            {viewRange === 'month' ? (
              <div className="grid grid-cols-7 gap-1 text-center py-3 text-xs md:text-sm font-black uppercase text-slate-400 tracking-wider border-b border-slate-800/60 mb-2">
                <span>Mon</span>
                <span>Tue</span>
                <span>Wed</span>
                <span>Thu</span>
                <span>Fri</span>
                <span className="text-rose-450">Sat</span>
                <span className="text-rose-450">Sun</span>
              </div>
            ) : (
              <div className="grid grid-cols-6 gap-1 text-center py-3 text-xs md:text-sm font-black uppercase text-slate-400 tracking-wider border-b border-slate-800/60 mb-2">
                {weekRangeCells.map((cell) => {
                  const daysShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                  const dayName = daysShort[cell.date.getDay()];
                  const monthNamesShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                  const label = `${dayName} ${monthNamesShort[cell.date.getMonth()]} ${cell.date.getDate()}`;
                  return (
                    <div key={cell.dateStr} className="truncate">
                      <span>{label}</span>
                      {cell.dateStr === formatLocalDate(new Date()) && (
                        <span className="ml-1.5 bg-indigo-650 text-white text-[9px] md:text-[10px] px-2 py-0.5 rounded-full uppercase tracking-wider font-extrabold">Today</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Grid */}
            <div className="grid gap-2.5 flex-1 min-h-[640px] mt-2">
              {viewRange === 'month' ? (
                <div className="grid grid-rows-5 gap-2.5 flex-1">
                  {weeks.map((week, wIdx) => (
                    <div key={wIdx} className="grid grid-cols-7 gap-2.5">
                      {week.map((cell) => renderFullscreenCell(cell))}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-6 gap-2.5 flex-1 items-stretch">
                  {weekRangeCells.map((cell) => renderFullscreenCell(cell))}
                </div>
              )}
            </div>
          </div>

          {/* Side Details panel */}
          <div className="xl:col-span-4 space-y-5">
            <div className="bg-slate-900 border border-slate-800 text-white rounded-3xl p-6 shadow-xl space-y-5">
              <div>
                <span className="text-[10px] md:text-xs font-black text-slate-400 uppercase tracking-wider block">Operational Inspect</span>
                <h4 className="text-lg md:text-xl font-black mt-1 text-slate-100">
                  {selectedDateObj.toLocaleDateString('en-US', {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric'
                  })} Details
                </h4>
              </div>

              {/* Status Banner */}
              <div>
                {isCustomOff ? (
                  <div className="bg-rose-950/35 border border-rose-900/30 p-4 rounded-xl">
                    <span className="text-[10px] md:text-xs font-black text-rose-400 uppercase tracking-widest block">🛑 CUSTOM OFF DAY</span>
                    <span className="text-xs md:text-sm text-rose-300 font-extrabold block mt-1">Factory lines designated OFF</span>
                  </div>
                ) : isCustomOvt ? (() => {
                  const cfg = ovtConfigs?.[selectedDateStr];
                  const stageName = cfg?.stage === 'sewing' ? 'Sewing' : cfg?.stage === 'all' ? 'All Stages' : 'Cutting';
                  return (
                    <div className="bg-amber-950/35 border border-amber-900/30 p-4 rounded-xl space-y-1">
                      <span className="text-[10px] md:text-xs font-black text-amber-400 uppercase tracking-widest block">
                        🔥 OVERTIME ACTIVE ({stageName.toUpperCase()})
                      </span>
                      <span className="text-xs md:text-sm text-amber-300 font-extrabold block">
                        {cfg?.adjustSchedule ? '📅 Active Planned Workday' : '⏱️ Unplanned Improvement Buffer'}
                      </span>
                    </div>
                  );
                })() : selectedIsHoliday ? (
                  <div className="bg-rose-950/35 border border-rose-900/30 p-4 rounded-xl">
                    <span className="text-[10px] md:text-xs font-black text-rose-400 uppercase tracking-widest block">🏝️ NATIONAL HOLIDAY</span>
                    <span className="text-xs md:text-sm text-rose-300 font-extrabold block mt-1">{selectedHolidayName}</span>
                  </div>
                ) : selectedIsWeekend ? (
                  <div className="bg-slate-850 border border-slate-800 p-4 rounded-xl">
                    <span className="text-[10px] md:text-xs font-black text-slate-400 uppercase tracking-widest block">⚠️ WEEKEND OPERATIONS OFF</span>
                    <span className="text-xs md:text-sm text-slate-300 font-extrabold block mt-1">Schedules suspended</span>
                  </div>
                ) : (
                  <div className="bg-emerald-950/35 border border-emerald-900/30 p-4 rounded-xl">
                    <span className="text-[10px] md:text-xs font-black text-emerald-400 uppercase tracking-widest block">🏭 WORKDAY ACTIVE</span>
                    <span className="text-xs md:text-sm text-emerald-300 font-extrabold block mt-1">Manufacturing lines fully online</span>
                  </div>
                )}
              </div>

              {/* Milestones list in 2 columns */}
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  {/* Column 1: Planned Milestones */}
                  <div className="space-y-2.5">
                    <span className="text-[10px] md:text-xs font-black text-indigo-400 uppercase tracking-widest block border-b border-slate-800 pb-2 flex items-center justify-between">
                      <span>📋 Planned for Today</span>
                      <span className="bg-indigo-950/80 text-indigo-300 border border-indigo-550/20 px-2 py-0.5 rounded-full text-[9px] font-mono font-bold">
                        {planMilestones.length}
                      </span>
                    </span>
                    <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1 scrollbar-thin">
                      {planMilestones.length === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-4 text-center">No planned milestones today.</p>
                      ) : (
                        planMilestones.map((ev, i) => {
                          return (
                            <div key={i} className="bg-slate-850 border border-slate-800 rounded-xl p-3.5 space-y-2 transition-all hover:border-slate-700">
                              <div className="flex justify-between items-center">
                                <span className="font-black text-xs md:text-sm">#{toUpperCase(ev.order.orderNumber)}</span>
                                {ev.order.tags && ev.order.tags.filter(tg => (tg || '').trim() !== '50%').length > 0 ? (
                                  <div className="flex items-center space-x-1 flex-wrap gap-y-0.5">
                                    {ev.order.tags.filter(tg => (tg || '').trim() !== '50%').map((tg, tIdx) => (
                                      <span
                                        key={tIdx}
                                        className={`text-[8px] px-1.5 py-0.2 rounded-full font-black uppercase tracking-wider ${
                                          tg === 'Bordir'
                                            ? 'bg-violet-950/60 text-violet-300 border border-violet-800'
                                            : tg === 'Payet'
                                            ? 'bg-amber-950/60 text-amber-300 border border-amber-800'
                                            : 'bg-slate-800 text-slate-300 border border-slate-700'
                                        }`}
                                      >
                                        {tg}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className={`text-[8px] md:text-[9px] px-1.5 py-0.2 rounded-full uppercase tracking-wider font-extrabold border ${
                                    ev.order.priority === 'High' 
                                      ? 'bg-rose-950/40 border-rose-900 text-rose-400' 
                                      : 'bg-slate-800 border-slate-700 text-slate-300'
                                  }`}>
                                    {ev.order.priority || 'Normal'}
                                  </span>
                                )}
                              </div>
                              <div className="space-y-1">
                                <p className="text-[11px] text-slate-300 font-bold">
                                  Style: <span className="text-white">{toUpperCase(ev.order.styleCode)}</span>
                                </p>
                                <p className="text-[10px] text-slate-400 font-semibold font-mono">
                                  Qty: {ev.order.quantity.toLocaleString()} pcs
                                </p>
                              </div>
                              <div className="pt-1.5 border-t border-slate-800/65 flex items-center justify-between">
                                {ev.type === 'cutting' && (
                                  <span className="text-[9px] text-sky-400 font-black uppercase tracking-wider">✂️ Planned Cut</span>
                                )}
                                {ev.type === 'sewing' && (
                                  <span className="text-[9px] text-amber-400 font-black uppercase tracking-wider">🧵 Planned Sew</span>
                                )}
                                {ev.type === 'fg' && (
                                  <span className="text-[9px] text-emerald-400 font-black uppercase tracking-wider">🏁 FG Target</span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Column 2: Actual Milestones */}
                  <div className="space-y-2.5">
                    <span className="text-[10px] md:text-xs font-black text-emerald-400 uppercase tracking-widest block border-b border-slate-800 pb-2 flex items-center justify-between">
                      <span>⚡ Actual on Today</span>
                      <span className="bg-emerald-950/80 text-emerald-300 border border-emerald-550/20 px-2 py-0.5 rounded-full text-[9px] font-mono font-bold">
                        {actualMilestones.length}
                      </span>
                    </span>
                    <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1 scrollbar-thin">
                      {actualMilestones.length === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-4 text-center">No actual milestones today.</p>
                      ) : (
                        actualMilestones.map((ev, i) => {
                          const actualStage = ev.order.status;
                          return (
                            <div key={i} className="bg-slate-850 border border-slate-800 rounded-xl p-3.5 space-y-2 transition-all hover:border-slate-700">
                              <div className="flex justify-between items-center">
                                <span className="font-black text-xs md:text-sm">#{toUpperCase(ev.order.orderNumber)}</span>
                                {ev.order.tags && ev.order.tags.filter(tg => (tg || '').trim() !== '50%').length > 0 ? (
                                  <div className="flex items-center space-x-1 flex-wrap gap-y-0.5">
                                    {ev.order.tags.filter(tg => (tg || '').trim() !== '50%').map((tg, tIdx) => (
                                      <span
                                        key={tIdx}
                                        className={`text-[8px] px-1.5 py-0.2 rounded-full font-black uppercase tracking-wider ${
                                          tg === 'Bordir'
                                            ? 'bg-violet-950/60 text-violet-300 border border-violet-800'
                                            : tg === 'Payet'
                                            ? 'bg-amber-950/60 text-amber-300 border border-amber-800'
                                            : 'bg-slate-800 text-slate-300 border border-slate-700'
                                        }`}
                                      >
                                        {tg}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className={`text-[8px] md:text-[9px] px-1.5 py-0.2 rounded-full uppercase tracking-wider font-extrabold border ${
                                    ev.order.priority === 'High' 
                                      ? 'bg-rose-950/40 border-rose-900 text-rose-400' 
                                      : 'bg-slate-800 border-slate-700 text-slate-300'
                                  }`}>
                                    {ev.order.priority || 'Normal'}
                                  </span>
                                )}
                              </div>
                              <div className="space-y-1">
                                <p className="text-[11px] text-slate-300 font-bold">
                                  Style: <span className="text-white">{toUpperCase(ev.order.styleCode)}</span>
                                </p>
                                <p className="text-[10px] text-slate-400 font-semibold font-mono flex items-center justify-between">
                                  <span>Qty: {ev.order.quantity.toLocaleString()} pcs</span>
                                  <span className="text-emerald-400 font-extrabold">Act: {actualStage}</span>
                                </p>
                              </div>
                              <div className="pt-1.5 border-t border-slate-800/65 flex items-center justify-between">
                                {ev.type === 'cutting' && (
                                  <span className="text-[9px] text-sky-400 font-black uppercase tracking-wider">✂️ Cut Executed</span>
                                )}
                                {ev.type === 'sewing' && (
                                  <span className="text-[9px] text-amber-400 font-black uppercase tracking-wider">🧵 Sew Executed</span>
                                )}
                                {ev.type === 'fg' && (
                                  <span className="text-[9px] text-emerald-400 font-black uppercase tracking-wider">🏁 FG Completed</span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Stats overview panel */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
              <span className="text-[10px] md:text-xs font-black uppercase text-indigo-400 tracking-wider block border-b border-slate-800 pb-1.5">
                {monthNames[month]} {year} Summary
              </span>
              <div className="grid grid-cols-2 gap-3.5">
                <div className="bg-slate-850 border border-slate-800 rounded-xl p-4 text-center flex flex-col justify-between col-span-2">
                  <span className="text-indigo-400 text-[10px] md:text-xs font-bold uppercase tracking-wide block mb-1.5">
                    Active Scheduled Workdays
                  </span>
                  <span className="text-lg md:text-xl font-black text-indigo-200">
                    {totalWorkdays} Workdays / {totalCalendarDays} Calendar Days
                  </span>
                </div>
                <div className="bg-slate-850 border border-slate-800 rounded-xl p-4 text-center flex flex-col justify-between">
                  <span className="text-slate-400 text-[10px] md:text-xs font-bold uppercase tracking-wide block mb-1.5">
                    Planned Lots (FG Due)
                  </span>
                  <div>
                    <span className="text-lg md:text-xl font-black text-white block">
                      {totalPlannedLotsCount} lots
                    </span>
                    <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                      {totalPlannedPcs.toLocaleString()} pcs
                    </span>
                  </div>
                </div>
                <div className="bg-emerald-950/20 border border-emerald-900/30 rounded-xl p-4 text-center flex flex-col justify-between">
                  <span className="text-emerald-400 text-[10px] md:text-xs font-bold uppercase tracking-wide block mb-1.5">
                    Completed (FG Done)
                  </span>
                  <div>
                    <span className="text-lg md:text-xl font-black text-emerald-300 block">
                      {finishedPlannedLotsCount} lots
                    </span>
                    <span className="text-[11px] font-bold text-emerald-400/80 tabular-nums">
                      {finishedPlannedPcs.toLocaleString()} pcs
                    </span>
                  </div>
                </div>
                <div className="bg-indigo-950/25 border border-indigo-900/30 rounded-xl p-4 text-center flex flex-col justify-between col-span-2 sm:col-span-1">
                  <span className="text-indigo-300 text-[10px] md:text-xs font-bold uppercase tracking-wide block mb-1.5">
                    FG Month Rate
                  </span>
                  <div>
                    <span className="text-lg md:text-xl font-black text-indigo-200 block">
                      {fgMonthCompletionRate}% lots
                    </span>
                    <span className="text-[11px] font-bold text-indigo-300/80 tabular-nums">
                      {fgMonthPcsRate}% pcs
                    </span>
                  </div>
                </div>
                <div className="bg-sky-950/20 border border-sky-900/30 rounded-xl p-4 text-center flex flex-col justify-between col-span-2 sm:col-span-1">
                  <span className="text-sky-400 text-[10px] md:text-xs font-bold uppercase tracking-wide block mb-1.5">
                    Actual Finished (Month)
                  </span>
                  <div>
                    <span className="text-lg md:text-xl font-black text-sky-300 block">
                      {actualFinishedThisMonthCount} lots
                    </span>
                    <span className="text-[11px] font-bold text-sky-400/80 tabular-nums">
                      {actualFinishedPcsThisMonth.toLocaleString()} pcs
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div id="production-calendar-view" className="flex flex-col space-y-3.5 animate-in fade-in duration-300">
      
      {/* Single-Row Top Toolbar + Collapsible Stage & Line Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2.5 shadow-xs flex flex-col gap-2.5">
        <div className="flex items-center flex-wrap gap-2 w-full">
          {/* Plan/Actual Toggle Switch */}
          <div className="bg-slate-50 p-1 rounded-xl flex items-center border border-slate-200 h-[34px] shrink-0">
            <button
              onClick={() => setCalendarMode('plan')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold tracking-wide uppercase transition-all cursor-pointer ${
                calendarMode === 'plan'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              🗓️ Plan
            </button>
            <button
              onClick={() => setCalendarMode('actual')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold tracking-wide uppercase transition-all cursor-pointer ${
                calendarMode === 'actual'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              ⚡ Actual
            </button>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={calendarMode === 'plan' ? "Search planned PO #, customer, style..." : "Search actual tracking PO #, customer..."}
              className="w-full pl-9 pr-3 h-[34px] text-xs font-semibold text-slate-800 placeholder:text-slate-400 bg-slate-50 hover:bg-slate-100/50 focus:bg-white border border-slate-200 focus:border-indigo-500 focus:outline-hidden rounded-xl transition-all"
            />
          </div>

          {/* Collapsible Stage & Line Filters Button */}
          <button
            type="button"
            onClick={() => setShowWorkdayFilters(prev => !prev)}
            className={`flex items-center space-x-1.5 px-3 h-[34px] rounded-xl text-[10px] font-extrabold uppercase tracking-wide border transition-all cursor-pointer shrink-0 ${
              showWorkdayFilters || !filterCutting || !filterSewing || !filterFG || selectedLine !== 'All'
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
            title="Show or hide Stage and Production Line filters"
          >
            <Filter size={11} className="stroke-[2.5]" />
            <span>Filters</span>
            {(!filterCutting || !filterSewing || !filterFG || selectedLine !== 'All') && (
              <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[8.5px] font-mono">
                {selectedLine !== 'All' ? selectedLine : 'Custom'}
              </span>
            )}
            {showWorkdayFilters ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>

        {/* Expandable Stage & Line Filter Row */}
        {showWorkdayFilters && (
          <div className="flex items-center flex-wrap gap-2 pt-2 border-t border-slate-100">
            {/* Milestone Quick Stage Filters */}
            <div className="bg-slate-50 p-1 rounded-xl flex items-center border border-slate-200 h-[34px] gap-1">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider px-2">Stage:</span>
              <button
                onClick={() => setFilterCutting(!filterCutting)}
                className={`px-2.5 py-1 rounded-lg text-[9px] font-extrabold uppercase transition-all cursor-pointer flex items-center space-x-1 ${
                  filterCutting 
                    ? 'bg-blue-100 text-blue-800 border border-blue-200/50 shadow-3xs' 
                    : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                <span>✂️</span>
                <span>{calendarMode === 'plan' ? 'Cutting' : 'Cut'}</span>
              </button>

              <button
                onClick={() => setFilterSewing(!filterSewing)}
                className={`px-2.5 py-1 rounded-lg text-[9px] font-extrabold uppercase transition-all cursor-pointer flex items-center space-x-1 ${
                  filterSewing 
                    ? 'bg-orange-100 text-orange-800 border border-orange-200/50 shadow-3xs' 
                    : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                <span>🧵</span>
                <span>{calendarMode === 'plan' ? 'Sewing' : 'Sew'}</span>
              </button>

              <button
                onClick={() => setFilterFG(!filterFG)}
                className={`px-2.5 py-1 rounded-lg text-[9px] font-extrabold uppercase transition-all cursor-pointer flex items-center space-x-1 ${
                  filterFG 
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200/50 shadow-3xs' 
                    : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                <span>🏁</span>
                <span>{calendarMode === 'plan' ? 'FG Due' : 'FG'}</span>
              </button>
            </div>

            {/* Line Filter */}
            <div className="bg-slate-50 p-1 rounded-xl flex items-center border border-slate-200 h-[34px]">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider px-2">Line:</span>
              {['All', ...availableLines.filter(l => l !== 'All')].map(line => (
                <button
                  key={line}
                  onClick={() => setSelectedLine(line)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold tracking-wide uppercase transition-all cursor-pointer ${
                    selectedLine === line
                      ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {line}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Main Calendar Layout Container */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        
        {/* Calendar Grid - Spans 2 cols on Desktop */}
        <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-4 shadow-xs flex flex-col space-y-3">
          
          {/* Calendar Controller & Nav Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center space-x-2.5">
              <Calendar className="text-indigo-650" size={17} />
              <div className="flex items-center gap-2">
                <h2 className="text-slate-900 font-extrabold text-sm uppercase tracking-tight">
                  {monthNames[month]} {year}
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-100 shadow-3xs" title="Total active Workdays / total calendar days for the current viewed month">
                  💼 {totalWorkdays}/{totalCalendarDays}d
                </span>
              </div>
            </div>
            
            <div className="flex items-center flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setShowMonthlySummary(prev => !prev)}
                className={`px-2.5 py-1 rounded-xl border text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-1 ${
                  showMonthlySummary
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
                title="Show or hide monthly volume summary cards"
              >
                <span>{showMonthlySummary ? 'Hide Summary' : `Summary (${monthlySummary.fgMonthPcsRate}%)`}</span>
                {showMonthlySummary ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
              </button>

              <div className="bg-slate-100 p-0.5 rounded-lg flex items-center border border-slate-200">
                <button
                  onClick={() => setViewRange('month')}
                  className={`px-2 py-1 text-[9px] font-black uppercase tracking-wider rounded-md transition-all cursor-pointer ${
                    viewRange === 'month'
                      ? 'bg-white text-slate-950 shadow-3xs font-extrabold'
                      : 'text-slate-500 hover:text-slate-800 font-bold'
                  }`}
                >
                  Month
                </button>
                <button
                  onClick={() => setViewRange('currentWeek')}
                  className={`px-2 py-1 text-[9px] font-black uppercase tracking-wider rounded-md transition-all cursor-pointer ${
                    viewRange === 'currentWeek'
                      ? 'bg-white text-slate-950 shadow-3xs font-extrabold'
                      : 'text-slate-500 hover:text-slate-800 font-bold'
                  }`}
                >
                  D-7
                </button>
              </div>

              <button 
                onClick={() => setIsFullScreen(true)}
                className="px-2.5 py-1 rounded-xl border border-indigo-200 bg-indigo-50/20 text-indigo-750 text-[9px] font-black uppercase tracking-wider hover:bg-indigo-50 transition-all cursor-pointer flex items-center space-x-1"
                title="Enter full-screen presentation mode for screenshots"
              >
                <span>🖥️</span>
                <span>Fullscreen</span>
              </button>
              <button 
                onClick={handleGoToSimulatedToday}
                className="px-2.5 py-1 rounded-xl border border-slate-200 text-[9px] font-black uppercase tracking-wider hover:bg-slate-50 transition-all text-slate-700 cursor-pointer"
              >
                Today
              </button>
              <button 
                onClick={handlePrevMonth}
                className="p-1.5 rounded-xl text-slate-500 hover:text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-250 cursor-pointer transition-colors"
                title="Previous Month"
              >
                <ChevronLeft size={14} />
              </button>
              <button 
                onClick={handleNextMonth}
                className="p-1.5 rounded-xl text-slate-500 hover:text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-250 cursor-pointer transition-colors"
                title="Next Month"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          {/* Monthly Volume & Load Summary Strip (Collapsible) */}
          {showMonthlySummary && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2.5">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                Planned FG ({monthNames[month].slice(0, 3)})
              </span>
              <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
                <span className="text-sm font-black text-slate-900">{monthlySummary.totalPlannedLotsCount} lots</span>
                <span className="text-[11px] font-bold text-slate-500">• {monthlySummary.totalPlannedPcs.toLocaleString()} pcs</span>
              </div>
            </div>

            <div className="bg-emerald-50/50 border border-emerald-200/70 rounded-2xl px-3.5 py-2.5">
              <span className="text-[9px] font-black uppercase tracking-wider text-emerald-700/80 block">
                FG Done ({monthlySummary.fgMonthPcsRate}% Pcs)
              </span>
              <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
                <span className="text-sm font-black text-emerald-900">{monthlySummary.finishedPlannedLotsCount} lots</span>
                <span className="text-[11px] font-bold text-emerald-700">• {monthlySummary.finishedPlannedPcs.toLocaleString()} pcs</span>
              </div>
            </div>

            <div className="bg-indigo-50/45 border border-indigo-200/60 rounded-2xl px-3.5 py-2.5">
              <span className="text-[9px] font-black uppercase tracking-wider text-indigo-700/80 block">
                Avg Active Day Load
              </span>
              <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
                <span className="text-sm font-black text-indigo-950">{monthlySummary.avgActiveDayPcs.toLocaleString()} pcs</span>
                <span className="text-[11px] font-bold text-indigo-600/80">/ {monthlySummary.activeLoadDaysCount}d</span>
              </div>
            </div>

            <button
              type="button"
              disabled={!monthlySummary.peakDayStr}
              onClick={() => monthlySummary.peakDayStr && setSelectedDateStr(monthlySummary.peakDayStr)}
              className={`text-left rounded-2xl px-3.5 py-2.5 border transition-all ${
                monthlySummary.peakDayStr
                  ? 'bg-amber-50/60 border-amber-200/80 hover:bg-amber-100/60 cursor-pointer'
                  : 'bg-slate-50 border-slate-200/70 cursor-default'
              }`}
              title={monthlySummary.peakDayStr ? 'Click to jump to the heaviest milestone day in this month' : undefined}
            >
              <span className="text-[9px] font-black uppercase tracking-wider text-amber-800/80 block">
                Peak Milestone Day
              </span>
              {monthlySummary.peakDayStr ? (
                <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
                  <span className="text-sm font-black text-amber-950">{monthlySummary.maxMonthDayPcs.toLocaleString()} pcs</span>
                  <span className="text-[11px] font-bold text-amber-700">
                    ({parseLocalDate(monthlySummary.peakDayStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})
                  </span>
                </div>
              ) : (
                <span className="text-xs font-bold text-slate-400 mt-0.5 block">No milestones</span>
              )}
            </button>
          </div>
          )}

          {/* Calendar Table Grid */}
          <div className="flex flex-col border border-slate-200 rounded-2xl overflow-hidden shadow-3xs">
            
            {/* Days of Week Headers */}
            {viewRange === 'month' ? (
              <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200 text-center">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, index) => (
                  <div key={d} className={`py-3 text-[10px] font-black uppercase tracking-widest ${
                    index >= 5 ? 'text-red-500 bg-red-50/20' : 'text-slate-500'
                  }`}>
                    {d}
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-6 bg-slate-50 border-b border-slate-200 text-center">
                {weekRangeCells.map((cell) => {
                  const daysShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                  const dayName = daysShort[cell.date.getDay()];
                  const monthNamesShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                  const label = `${dayName} ${monthNamesShort[cell.date.getMonth()]} ${cell.date.getDate()}`;
                  return (
                    <div key={cell.dateStr} className="py-3 text-[10px] font-black uppercase tracking-wider text-slate-500">
                      {label}
                      {cell.dateStr === formatLocalDate(new Date()) && (
                        <span className="ml-1 bg-slate-900 text-white text-[7px] px-1 py-0.2 rounded-full uppercase tracking-wider">Today</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Weeks */}
            <div className="flex flex-col divide-y divide-slate-150">
              {viewRange === 'month' ? (
                weeks.map((week, wIdx) => (
                  <div key={wIdx} className="grid grid-cols-7 divide-x divide-slate-150 min-h-[142px]">
                    {week.map((cell) => renderStandardCell(cell))}
                  </div>
                ))
              ) : (
                <div className="grid grid-cols-6 divide-x divide-slate-150 min-h-[172px]">
                  {weekRangeCells.map((cell) => renderStandardCell(cell))}
                </div>
              )}
            </div>
          </div>

          {/* Load Intensity Legend */}
          <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-slate-500 px-1">
            <span className="uppercase tracking-wider text-slate-400 font-black">Load:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-xs bg-indigo-500 inline-block" />
              <span>&lt;{monthlySummary.heavyThreshold.toLocaleString()}p</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-xs bg-amber-500 inline-block" />
              <span>{monthlySummary.heavyThreshold.toLocaleString()}+p</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-xs bg-rose-500 inline-block" />
              <span>{monthlySummary.peakThreshold.toLocaleString()}+p</span>
            </span>
          </div>
        </div>

        {/* Selected Date Inspector Side panel */}
        <div className="lg:col-span-1 bg-white rounded-3xl border border-slate-200 p-4 shadow-xs flex flex-col">
          
          <div className="border-b pb-2.5 mb-3 border-slate-150 flex items-baseline justify-between gap-2">
            <h3 className="text-slate-900 font-extrabold text-sm leading-tight uppercase tracking-tight">
              {selectedDateObj.toLocaleDateString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric'
              })}
            </h3>
            <span className="text-[9px] font-extrabold text-slate-400 uppercase tracking-widest shrink-0">
              Schedule
            </span>
          </div>

          {/* Operational Status Box */}
          <div className="mb-3">
            {isCustomOff ? (
              <div className="bg-rose-50 border border-rose-150 p-3 rounded-2xl flex items-center justify-between gap-2">
                <div className="flex items-center space-x-2 text-rose-800">
                  <AlertTriangle size={14} className="shrink-0 stroke-[2.5]" />
                  <span className="font-extrabold text-[10px] uppercase tracking-wider">🛑 Custom Off Day</span>
                </div>
                {!isReadOnly && onToggleOffDay && (
                  <button
                    onClick={() => onToggleOffDay(selectedDateStr)}
                    className="text-[10px] font-black uppercase tracking-wider text-rose-700 bg-rose-100 hover:bg-rose-200/60 px-2.5 py-1.5 rounded-xl cursor-pointer transition-all border border-rose-200 shrink-0"
                  >
                    Reset
                  </button>
                )}
              </div>
            ) : isCustomOvt ? (() => {
              const activeOvtConfig = ovtConfigs?.[selectedDateStr];
              const stageLabel = activeOvtConfig?.stage === 'sewing' 
                ? 'Sewing' 
                : activeOvtConfig?.stage === 'all' 
                  ? 'All Stages' 
                  : 'Cutting';
              return (
                <div className="bg-amber-50 border border-amber-250 p-3 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between text-amber-900">
                    <div className="flex items-center space-x-1.5">
                      <Sparkles size={14} className="shrink-0 stroke-[2.2] text-amber-600" />
                      <span className="font-extrabold text-[10px] uppercase tracking-wider">🔥 Overtime Active</span>
                    </div>
                    <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900 border border-amber-300">
                      {stageLabel}
                    </span>
                  </div>
                  {activeOvtConfig?.notes && (
                    <p className="text-[10.5px] text-amber-700 italic">Note: &ldquo;{activeOvtConfig.notes}&rdquo;</p>
                  )}
                  {!isReadOnly && (
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => setOvtModalDate(selectedDateStr)}
                        className="flex-1 text-center text-[10px] font-black uppercase tracking-wider text-amber-900 bg-amber-200 hover:bg-amber-300/80 px-2.5 py-1.5 rounded-xl cursor-pointer transition-all border border-amber-300 flex items-center justify-center space-x-1"
                      >
                        <Settings size={11} className="stroke-[2.2]" />
                        <span>Configure OVT</span>
                      </button>
                      <button
                        onClick={() => onRemoveOvtDay ? onRemoveOvtDay(selectedDateStr) : onToggleOvtDay?.(selectedDateStr)}
                        className="text-center text-[10px] font-black uppercase tracking-wider text-rose-750 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 rounded-xl cursor-pointer transition-all border border-rose-200"
                      >
                        Reset
                      </button>
                    </div>
                  )}
                </div>
              );
            })() : selectedIsHoliday ? (
              <div className="bg-rose-50 border border-rose-150 p-3 rounded-2xl space-y-2">
                <div className="flex items-center justify-between gap-2 text-rose-800">
                  <div className="flex items-center space-x-1.5 min-w-0">
                    <AlertTriangle size={14} className="shrink-0 stroke-[2.5]" />
                    <span className="font-extrabold text-[10px] uppercase tracking-wider truncate">🏝️ {selectedHolidayName}</span>
                  </div>
                  <span className="text-[9px] font-black uppercase text-rose-600 shrink-0">Holiday</span>
                </div>
                {!isReadOnly && (
                  <button
                    onClick={() => setOvtModalDate(selectedDateStr)}
                    className="w-full text-center text-[10px] font-black uppercase tracking-wider text-amber-850 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 rounded-xl cursor-pointer transition-all border border-amber-200 flex items-center justify-center space-x-1.5"
                  >
                    <Sparkles size={11} className="stroke-[2.2]" />
                    <span>Authorize Overtime (OVT)</span>
                  </button>
                )}
              </div>
            ) : selectedIsWeekend ? (
              <div className="bg-slate-100 border border-slate-200 p-3 rounded-2xl flex items-center justify-between gap-2">
                <div className="flex items-center space-x-1.5 text-slate-700">
                  <Info size={14} className="shrink-0 stroke-[2.2]" />
                  <span className="font-extrabold text-[10px] uppercase tracking-wider">Weekend Off</span>
                </div>
                {!isReadOnly && (
                  <button
                    onClick={() => setOvtModalDate(selectedDateStr)}
                    className="text-[10px] font-black uppercase tracking-wider text-amber-850 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 rounded-xl cursor-pointer transition-all border border-amber-200 flex items-center space-x-1 shrink-0"
                  >
                    <Sparkles size={11} className="stroke-[2.2]" />
                    <span>Add OVT</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-emerald-50 border border-emerald-150 p-3 rounded-2xl space-y-2">
                <div className="flex items-center space-x-1.5 text-emerald-800">
                  <Sparkles size={14} className="shrink-0 stroke-[2.2]" />
                  <span className="font-extrabold text-[10px] uppercase tracking-wider">🏭 Workday Active</span>
                </div>
                {!isReadOnly && (
                  <div className="flex items-center space-x-2">
                    {onToggleOffDay && (
                      <button
                        onClick={() => onToggleOffDay(selectedDateStr)}
                        className="flex-1 text-center text-[10px] font-black uppercase tracking-wider text-rose-750 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 rounded-xl cursor-pointer transition-all border border-rose-150"
                      >
                        Mark Off Day
                      </button>
                    )}
                    <button
                      onClick={() => setOvtModalDate(selectedDateStr)}
                      className="flex-1 text-center text-[10px] font-black uppercase tracking-wider text-amber-850 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 rounded-xl cursor-pointer transition-all border border-amber-200 flex items-center justify-center space-x-1"
                    >
                      <Sparkles size={11} className="stroke-[2.2]" />
                      <span>Overtime</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Details Tabs lists */}
          <div className="flex-1 space-y-5 overflow-y-auto max-h-[460px] pr-1">

            {/* Selected Day Volume & Line Breakdown */}
            {selectedDayLoad.totalPcs > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                      Day Milestone Volume
                    </span>
                    <div className="flex items-baseline gap-1.5 tabular-nums">
                      <span className="text-base font-black text-slate-900">
                        {selectedDayLoad.totalPcs.toLocaleString()} pcs
                      </span>
                      <span className="text-[11px] font-bold text-slate-500">
                        ({selectedDayLoad.uniqueLots} lot{selectedDayLoad.uniqueLots > 1 ? 's' : ''})
                      </span>
                    </div>
                  </div>
                  <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${
                    selectedDayLoadTier === 'peak'
                      ? 'bg-rose-100 text-rose-800 border-rose-200'
                      : selectedDayLoadTier === 'heavy'
                        ? 'bg-amber-100 text-amber-800 border-amber-200'
                        : 'bg-indigo-100 text-indigo-800 border-indigo-200'
                  }`}>
                    {selectedDayLoadTier === 'peak' ? 'Peak Load' : selectedDayLoadTier === 'heavy' ? 'Heavy Load' : 'Normal Load'}
                  </span>
                </div>

                {/* Stage Pcs Chips */}
                <div className="flex flex-wrap gap-1.5 text-[9.5px] font-bold tabular-nums">
                  {selectedDayLoad.cuttingPcs > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200/80">
                      ✂️ Cut: {selectedDayLoad.cuttingPcs.toLocaleString()} pcs ({selectedDayLoad.cuttingLots})
                    </span>
                  )}
                  {selectedDayLoad.sewingPcs > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200/80">
                      🧵 Sew: {selectedDayLoad.sewingPcs.toLocaleString()} pcs ({selectedDayLoad.sewingLots})
                    </span>
                  )}
                  {selectedDayLoad.fgPcs > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                      🏁 FG: {selectedDayLoad.fgPcs.toLocaleString()} pcs ({selectedDayLoad.fgLots})
                    </span>
                  )}
                </div>

                {/* Line Breakdown */}
                {selectedDayLoad.lineBreakdown.length > 0 && (
                  <div className="pt-1.5 border-t border-slate-200/70 flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-bold text-slate-600 tabular-nums">
                    {selectedDayLoad.lineBreakdown.map((lb) => (
                      <span key={lb.line}>
                        <span className="text-slate-800 font-extrabold">{lb.line}:</span> {lb.pcs.toLocaleString()} pcs ({lb.lots})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
            
            {/* Milestones list section */}
            <div>
              <h4 className="text-[10px] font-black text-slate-450 uppercase tracking-widest border-b pb-1.5 mb-2.5 flex items-center justify-between">
                <span>⚡ Milestones Occurring This Day ({selectedDayMilestones.length})</span>
                {selectedDayLoad.totalPcs > 0 && (
                  <span className="text-indigo-700 font-black tabular-nums">{selectedDayLoad.totalPcs.toLocaleString()} pcs</span>
                )}
              </h4>
              
              {selectedDayMilestones.length === 0 ? (
                <p className="text-xs text-slate-400 italic">No project task start or ultimate due dates set on this day.</p>
              ) : (
                <div className="flex flex-col space-y-2">
                  {selectedDayMilestones.map((ev, i) => {
                    const plannedStage = ev.type === 'cutting' ? 'Cutting' : ev.type === 'sewing' ? 'Sewing' : 'Finish Good';
                    const actualStage = ev.order.status;
                    return (
                      <div 
                        key={i} 
                        onClick={() => onEditOrder && onEditOrder(ev.order)}
                        className="bg-slate-50 border border-slate-150 rounded-xl p-2.5 flex items-start justify-between cursor-pointer hover:bg-slate-100 transition-colors"
                      >
                        <div className="space-y-1">
                          <p className="font-extrabold text-xs text-slate-800">PO: {toUpperCase(ev.order.orderNumber)}</p>
                          <p className="text-slate-500 font-semibold text-[10px] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                            <span>Style: {toUpperCase(ev.order.styleCode)} • Qty: {ev.order.quantity} pcs</span>
                            <span className="font-mono text-indigo-650">Stage: {plannedStage} (Plan) vs {actualStage} (Act)</span>
                          </p>
                          <div className="flex items-center gap-1.5 text-[9.5px]">
                            {ev.type === 'cutting' && (
                              <span className="text-sky-700 bg-sky-50 px-1.5 py-0.5 font-bold rounded-md border border-sky-200">
                                ✂️ {calendarMode === 'plan' ? 'Cutting stage due' : 'Actual Cutting Entry'}
                              </span>
                            )}
                            {ev.type === 'sewing' && (
                              <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 font-bold rounded-md border border-amber-200">
                                🧵 {calendarMode === 'plan' ? 'Sewing stage due' : 'Actual Sewing Entry'}
                              </span>
                            )}
                            {ev.type === 'fg' && (
                              <span className="text-indigo-700 bg-indigo-50 px-1.5 py-0.5 font-bold rounded-md border border-indigo-200">
                                🏁 {calendarMode === 'plan' ? 'Final due target' : 'Actual FG Completion'}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className={`text-[9px] px-2 py-0.5 rounded-full font-black uppercase border scale-95 ${
                          ev.order.priority === 'High' 
                            ? 'bg-rose-50 border-rose-200 text-rose-700' 
                            : ev.order.priority === 'Medium' 
                              ? 'bg-amber-50 border-amber-200 text-amber-700' 
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}>
                          {ev.order.priority}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Active production orders spanning this day */}
            <div>
              <h4 className="text-[10px] font-black text-slate-450 uppercase tracking-widest border-b pb-1.5 mb-2.5 flex items-center justify-between">
                <span>📦 {calendarMode === 'plan' ? 'In-Progress Production Span' : 'Actual Operational Span'} ({selectedActiveWorkspanOrders.length})</span>
                {selectedWorkspanTotalPcs > 0 && (
                  <span className="text-slate-600 font-black tabular-nums">{selectedWorkspanTotalPcs.toLocaleString()} pcs</span>
                )}
              </h4>
              
              {selectedActiveWorkspanOrders.length === 0 ? (
                <p className="text-xs text-slate-400 italic">No active production runs span across this calendar day.</p>
              ) : (
                <div className="flex flex-col space-y-2">
                  {selectedActiveWorkspanOrders.map((o) => {
                    const progress = o.quantity > 0 ? Math.round((o.completedQty / o.quantity) * 100) : 0;
                    const lifecycle = calculateOrderLifecycle(o);
                    const toDateStr = (isoStr: string | null) => isoStr ? isoStr.split('T')[0] : 'N/A';
                    return (
                      <div 
                        key={o.id}
                        onClick={() => onEditOrder && onEditOrder(o)}
                        className="bg-slate-50 border border-slate-250 hover:bg-slate-100 p-2.5 rounded-xl flex flex-col space-y-2 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-extrabold text-xs text-slate-800">PO: {toUpperCase(o.orderNumber)}</span>
                          <span className="text-[9.5px] px-2 py-0.5 font-bold bg-white border border-slate-200 text-slate-600 rounded-md">
                            {o.status}
                          </span>
                        </div>
                        
                        <div className="text-[10px] text-slate-500 font-semibold space-y-0.5">
                          <p>Customer: <span className="text-slate-800">{toSentenceCase(o.customer)}</span></p>
                          <p>Style Code: <span className="text-slate-800">{toUpperCase(o.styleCode)}</span></p>
                          {calendarMode === 'plan' ? (
                            <p>Active Span: <span className="text-slate-800 font-bold">{o.startDate} &rarr; {o.dueDate}</span></p>
                          ) : (
                            <p>Actual Span: <span className="text-slate-800 font-bold">{toDateStr(lifecycle.createdDate)} &rarr; {toDateStr(lifecycle.finishGoodDate)}</span></p>
                          )}
                        </div>

                        {/* Mini progress monitor bar */}
                        <div className="space-y-1">
                          <div className="flex justify-between text-[9px] text-slate-500 font-extrabold">
                            <span>PROGRESS: {o.completedQty} / {o.quantity} pcs</span>
                            <span>{progress}%</span>
                          </div>
                          <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div 
                              className="h-full bg-indigo-650 transition-all rounded-full" 
                              style={{ width: `${Math.min(100, progress)}%` }} 
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Action to create order starting on this day */}
          {!isReadOnly && !selectedIsOff && onAddOrderWithStartDate && (
            <button
              onClick={() => onAddOrderWithStartDate(selectedDateStr)}
              className="mt-4 w-full bg-slate-900 border border-slate-950 hover:bg-slate-800 text-white font-extrabold py-3 px-4 rounded-xl flex items-center justify-center space-x-2 text-xs transition-all cursor-pointer shadow-sm"
            >
              <Plus size={14} className="stroke-[2.5]" />
              <span>Create PO Starting on this Day</span>
            </button>
          )}
          {selectedIsOff && (
            <div className="mt-4 text-center py-2 px-3 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              <span className="text-[10.5px] text-slate-400 font-bold uppercase tracking-wider">
                Production Off Day (No Scheduling)
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Overtime Configuration Modal */}
      {ovtModalDate && (
        <OvertimeConfigModal
          isOpen={!!ovtModalDate}
          dateStr={ovtModalDate}
          currentConfig={ovtConfigs?.[ovtModalDate]}
          isCurrentlyOvt={ovtDays.includes(ovtModalDate)}
          onClose={() => setOvtModalDate(null)}
          onSave={(config) => {
            if (onSaveOvtConfig) {
              onSaveOvtConfig(config);
            } else if (onToggleOvtDay) {
              onToggleOvtDay(config.date);
            }
            setOvtModalDate(null);
          }}
          onRemove={(dateStr) => {
            if (onRemoveOvtDay) {
              onRemoveOvtDay(dateStr);
            } else if (onToggleOvtDay) {
              onToggleOvtDay(dateStr);
            }
            setOvtModalDate(null);
          }}
        />
      )}
    </div>
  );
}
