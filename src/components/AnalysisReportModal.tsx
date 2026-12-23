import React, { useRef, useState, useEffect, useMemo } from 'react';
import { toPng, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { 
  X, Download, FileText, Image, Check, 
  Calendar, Filter, CheckCircle2, AlertCircle, Info, Sparkles, TrendingUp, Printer, Monitor,
  Layers, GitBranch, ArrowRight, Clock, ArrowUpRight, Search, Activity,
  ChevronDown, ChevronUp, SlidersHorizontal
} from 'lucide-react';
import { ProductionOrder, OvertimeConfigsMap, ModelCatalogueItem } from '../types';
import { 
  calculateStageDueDates, 
  formatLocalDate, 
  parseLocalDate, 
  isCantDeliver, 
  isDeliveredNextMonth, 
  countWorkingDaysDifference, 
  getActualDateFromHistory, 
  getBusinessDaysAfter 
} from '../utils/dateHelper';
import { LanguageMode } from '../utils/codex';
import { toSentenceCase, toUpperCase } from '../utils/textHelper';
import { isCmtOrder } from '../utils/modelHelper';
import * as XLSX from 'xlsx';
import { exportAnalysisReportToExcel, exportCascadingLeadTimeReport, CascadingLeadTimeExportRow } from '../utils/excel';
import { YearMonthPicker } from './YearMonthPicker';
import { ALL_BUYERS_VALUE, NO_BUYER_VALUE, getUniqueBuyers, hasOrdersWithoutBuyer, matchesBuyerFilter } from './BuyerFilterSelect';
import OrderMiniDetailModal from './OrderMiniDetailModal';

import { APP_LOGO as farrasiLogo } from '../constants/logo';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface AnalysisReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: ProductionOrder[];
  processes: string[];
  offDays?: string[];
  ovtDays?: string[];
  activeBoardName?: string;
  selectedMonthFilter?: string;
  selectedLineFilter?: string;
  isEmbedded?: boolean;
  langMode?: LanguageMode;
  ovtConfigs?: OvertimeConfigsMap;
  modelLeadTimes?: Record<string, any>;
  modelCatalogue?: ModelCatalogueItem[];
}

type AnalysisStage = 'cutting' | 'sewing' | 'fg';
type ReportTheme = 'dark-slate' | 'light-print';

export default function AnalysisReportModal({
  isOpen,
  onClose,
  orders: rawOrders,
  processes,
  offDays = [],
  ovtDays = [],
  activeBoardName = 'Production Workspace',
  selectedMonthFilter = 'All',
  selectedLineFilter = 'All',
  isEmbedded = false,
  ovtConfigs,
  modelLeadTimes,
  modelCatalogue = []
}: AnalysisReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);
  const [selectedOrderForDetail, setSelectedOrderForDetail] = useState<ProductionOrder | null>(null);
  
  // Sanitize actual dates for reports so that if an order has been moved back to an early stage,
  // we do not leak subsequent actual dates onto report timelines.
  const allSanitizedOrders = useMemo(() => {
    return rawOrders.map(o => {
      const statusLower = o.status.toLowerCase();
      const statusIdx = processes.indexOf(o.status);
      const cIdx = processes.findIndex(p => p.toLowerCase().includes('cut'));
      const sIdx = processes.findIndex(p => p.toLowerCase().includes('sew'));
      const fIdx = processes.findIndex(p => {
        const n = p.toLowerCase();
        return n.includes('finish') || n.includes('good') || n.includes('complete') || n.includes('done');
      });

      const isBeforeCutting = (cIdx !== -1 && statusIdx !== -1 && statusIdx < cIdx) || 
        (!statusLower.includes('cut') && !statusLower.includes('sew') && !statusLower.includes('finish') && !statusLower.includes('good') && !statusLower.includes('complete') && !statusLower.includes('done'));

      const isBeforeSewing = (sIdx !== -1 && statusIdx !== -1 && statusIdx < sIdx) || 
        (!statusLower.includes('sew') && !statusLower.includes('finish') && !statusLower.includes('good') && !statusLower.includes('complete') && !statusLower.includes('done'));

      const isBeforeFG = (fIdx !== -1 && statusIdx !== -1 && statusIdx < fIdx) || 
        (!statusLower.includes('finish') && !statusLower.includes('good') && !statusLower.includes('complete') && !statusLower.includes('done'));

      const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);
      const cutRaw = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
      const sewRaw = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
      const fgRaw = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg');

      return {
        ...o,
        actualCuttingStart: (!isCmt && cutRaw && !isBeforeCutting) ? cutRaw : undefined,
        actualSewingStart: (sewRaw && !isBeforeSewing) ? sewRaw : undefined,
        actualFGFinishDate: (fgRaw && !isBeforeFG) ? fgRaw : undefined,
      };
    });
  }, [rawOrders, processes, modelLeadTimes, modelCatalogue]);

  // Local state filters
  const [monthFilter, setMonthFilter] = useState<string>('All');
  const [lineFilter, setLineFilter] = useState<string>('All');
  const [buyerFilter, setBuyerFilter] = useState<string>(ALL_BUYERS_VALUE);
  const [stageFilter, setStageFilter] = useState<AnalysisStage>('fg');

  const buyerOptions = useMemo(() => ({
    buyers: getUniqueBuyers(allSanitizedOrders),
    includeNoBuyer: hasOrdersWithoutBuyer(allSanitizedOrders),
  }), [allSanitizedOrders]);

  const orders = useMemo(() => {
    if (buyerFilter === ALL_BUYERS_VALUE) return allSanitizedOrders;
    return allSanitizedOrders.filter(o => matchesBuyerFilter(o, buyerFilter));
  }, [allSanitizedOrders, buyerFilter]);
  type CalendarRangeMode = 'until-last-po' | 'strict-month' | 'full-month-extended';
  const [calendarRangeMode, setCalendarRangeMode] = useState<CalendarRangeMode>('until-last-po');
  // Actual row scope: only actuals of POs scheduled in the selected month, or also actuals that
  // happened in the selected month for POs scheduled in the previous / next months.
  type ActualScope = 'scheduled-month' | 'all-actuals';
  const [actualScope, setActualScope] = useState<ActualScope>('scheduled-month');
  type AnalysisSubmenu = 'plan_vs_actual' | 'cascading_lead_time';
  const [activeSubmenu, setActiveSubmenu] = useState<AnalysisSubmenu>('plan_vs_actual');
  const [cascadingSearch, setCascadingSearch] = useState<string>('');
  const [cascadingStatusFilter, setCascadingStatusFilter] = useState<'all' | 'early' | 'ontime' | 'late' | 'pending'>('all');
  type CascadingViewStage = 'sewing' | 'fg' | 'all';
  const [cascadingViewStage, setCascadingViewStage] = useState<CascadingViewStage>('sewing');
  const [matrixWidthMode, setMatrixWidthMode] = useState<'compact' | 'full'>('compact');
  const [filterActiveDaysOnly, setFilterActiveDaysOnly] = useState<boolean>(false);
  const [cascadingItemDisplayMode, setCascadingItemDisplayMode] = useState<'order_number' | 'model_name'>('order_number');
  const [hoveredOrderNumber, setHoveredOrderNumber] = useState<string | null>(null);
  const [connectionLineCoords, setConnectionLineCoords] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [hoveredPillMeta, setHoveredPillMeta] = useState<{
    orderNumber: string;
    sourceType: 'plan' | 'actual';
    tableContext: 'production' | 'cascading';
    order?: ProductionOrder;
  } | null>(null);
  const [hoveredPillTooltip, setHoveredPillTooltip] = useState<{
    orderNumber: string;
    sourceType: 'plan' | 'actual';
    label: string;
    dateStr: string;
    extra?: string;
    icon: string;
    x: number;
    y: number;
  } | null>(null);
  const cascadingMatrixTableContainerRef = useRef<HTMLDivElement>(null);
  const productionTableContainerRef = useRef<HTMLDivElement>(null);

  const [theme, setTheme] = useState<ReportTheme>('light-print');
  type ExportSizeOption = 'standard' | '16:9';
  const [exportSize, setExportSize] = useState<ExportSizeOption>('standard');
  const [graphViewMode, setGraphViewMode] = useState<'summary' | 'trend'>('summary');
  const [graphMetric, setGraphMetric] = useState<'acceptable' | 'strict'>('acceptable');
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [hoveredSummaryIdx, setHoveredSummaryIdx] = useState<number | null>(null);
  const [showKpiSummary, setShowKpiSummary] = useState(false);
  const [showAdvancedControls, setShowAdvancedControls] = useState(false);
  
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<string | null>(null);

  const [overallRemarks, setOverallRemarks] = useState<string>('');

  const [customReasons, setCustomReasons] = useState<Record<string, string>>(() => {
    try {
      const stored = localStorage.getItem('analysis_missed_model_reasons');
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  const [customUnplannedNotes, setCustomUnplannedNotes] = useState<Record<string, string>>(() => {
    try {
      const stored = localStorage.getItem('analysis_unplanned_model_notes');
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  // Sync overall remarks with localStorage when filters change
  useEffect(() => {
    const key = `analysis_remarks_${monthFilter}_${lineFilter}_${stageFilter}`;
    setOverallRemarks(localStorage.getItem(key) || '');
  }, [monthFilter, lineFilter, stageFilter]);

  const handleRemarksChange = (val: string) => {
    setOverallRemarks(val);
    const key = `analysis_remarks_${monthFilter}_${lineFilter}_${stageFilter}`;
    localStorage.setItem(key, val);
  };

  const handleUpdateReason = (orderId: string, reason: string) => {
    const customKey = `${orderId}_${stageFilter}`;
    const newReasons = { ...customReasons, [customKey]: reason };
    setCustomReasons(newReasons);
    localStorage.setItem('analysis_missed_model_reasons', JSON.stringify(newReasons));
  };

  const handleUpdateUnplannedNote = (orderId: string, note: string) => {
    const newNotes = { ...customUnplannedNotes, [orderId]: note };
    setCustomUnplannedNotes(newNotes);
    localStorage.setItem('analysis_unplanned_model_notes', JSON.stringify(newNotes));
  };

  // Ref to access fresh orders at mount/open time without listing in dependencies
  const ordersRef = useRef(orders);
  ordersRef.current = orders;

  // Track initial sync so it only happens once when the report opens
  const hasSyncedInitialFilters = useRef(false);
  const prevIsOpenRef = useRef(isOpen);

  const getDefaultMonthFilter = () => {
    if (selectedMonthFilter && selectedMonthFilter !== 'All') {
      return selectedMonthFilter;
    }
    const now = new Date();
    const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const monthsSet = new Set<string>();
    ordersRef.current.forEach(o => {
      if (o.dueDate && o.dueDate.length >= 7) {
        monthsSet.add(o.dueDate.substring(0, 7));
      }
    });
    const sortedMonths = Array.from(monthsSet).sort();
    if (sortedMonths.includes(currentYm)) {
      return currentYm;
    }
    if (sortedMonths.length > 0) {
      return sortedMonths[sortedMonths.length - 1];
    }
    return 'All';
  };

  // Sync initial filters from parent once when report first opens / mounts
  useEffect(() => {
    const isOpening = isOpen && !prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;

    if (!hasSyncedInitialFilters.current || isOpening) {
      hasSyncedInitialFilters.current = true;
      setMonthFilter(getDefaultMonthFilter());
      setLineFilter(selectedLineFilter || 'All');
    }
  }, [isOpen]);

  const handleSelectSubmenu = (nextSubmenu: AnalysisSubmenu) => {
    if (nextSubmenu === activeSubmenu) return;
    setActiveSubmenu(nextSubmenu);
    setMonthFilter(getDefaultMonthFilter());
    setLineFilter('All');
    setStageFilter('fg');
    setCascadingSearch('');
    setCascadingStatusFilter('all');
    setCascadingViewStage('sewing');
    setCalendarRangeMode('until-last-po');
    setActualScope('scheduled-month');
    setFilterActiveDaysOnly(false);
    setGraphViewMode('summary');
  };

  // Extract all available months
  const availableMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    orders.forEach(o => {
      [o.dueDate, o.cuttingDueDate, o.sewingDueDate].forEach(dateStr => {
        if (dateStr && dateStr.length >= 7) {
          monthsSet.add(dateStr.substring(0, 7));
        }
      });
    });
    return Array.from(monthsSet).sort();
  }, [orders]);

  // Format Indonesian Day of Week
  const getIndonesianDayName = (dateStr: string): string => {
    try {
      const d = parseLocalDate(dateStr);
      const day = d.getDay();
      switch (day) {
        case 0: return 'Minggu';
        case 1: return 'Senin';
        case 2: return 'Selasa';
        case 3: return 'Rabu';
        case 4: return 'Kamis';
        case 5: return "Jum'at";
        case 6: return 'Sabtu';
        default: return '';
      }
    } catch {
      return '';
    }
  };

  // Format date as 4-May
  const formatFriendlyDateStr = (dateStr: string): string => {
    if (!dateStr) return '';
    try {
      const d = parseLocalDate(dateStr);
      const day = d.getDate();
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${day}-${months[d.getMonth()]}`;
    } catch {
      return dateStr;
    }
  };

  // Precomputed fast lookups so filter toggles never re-run expensive stage date math
  const offDaysSet = useMemo(() => new Set(offDays), [offDays]);

  const isCmtByOrderId = useMemo(() => {
    const map = new Map<string, boolean>();
    orders.forEach(o => {
      map.set(o.id, isCmtOrder(o, modelLeadTimes, modelCatalogue));
    });
    return map;
  }, [orders, modelLeadTimes, modelCatalogue]);

  const stageDatesByOrderId = useMemo(() => {
    const map = new Map<string, { cuttingDueDate: string; sewingDueDate: string }>();
    const dueDateCache = new Map<string, { cuttingDueDate: string; sewingDueDate: string }>();
    orders.forEach(o => {
      const d = o.dueDate || '';
      let cached = dueDateCache.get(d);
      if (!cached) {
        cached = calculateStageDueDates(d, offDays, ovtDays);
        dueDateCache.set(d, cached);
      }
      map.set(o.id, cached);
    });
    return map;
  }, [orders, offDays, ovtDays]);

  // Helper to determine if an order belongs / is planned for the target month
  const isOrderPlannedInMonth = (
    order: ProductionOrder,
    targetMonth: string,
    stage: 'cutting' | 'sewing' | 'fg'
  ): boolean => {
    if (stage === 'cutting' && (isCmtByOrderId.get(order.id) ?? isCmtOrder(order, modelLeadTimes, modelCatalogue))) return false;
    if (targetMonth === 'All') return true;

    // FG: an order belongs to the month of its Finish Goods due date.
    const fgInMonth = !!(order.dueDate && order.dueDate.substring(0, 7) === targetMonth);
    if (stage === 'fg') return fgInMonth;
    // "Until PO" mode: scope by FG month ONLY. The report runs until the plan date of the last PO whose FG is in
    // the selected month, so a PO whose FG is next month (e.g. cutting planned Nov 24-30 for a December FG) belongs
    // to next month's report. It still appears in Unplanned Model as "<Month> progress" when it was worked on early.
    // Orders without a due date fall through to the stage plan month below.
    if (calendarRangeMode === 'until-last-po' && order.dueDate) return fgInMonth;

    // Cutting / Sewing: an order belongs to the month of its OWN planned date for that stage,
    // so a cutting job planned in October for a November FG order shows in October's report.
    const stageDates = stageDatesByOrderId.get(order.id) ?? calculateStageDueDates(order.dueDate, offDays, ovtDays);
    const stagePlan = stage === 'cutting'
      ? (order.cuttingDueDate ? order.cuttingDueDate.split('T')[0] : stageDates.cuttingDueDate)
      : (order.sewingDueDate ? order.sewingDueDate.split('T')[0] : stageDates.sewingDueDate);
    return !!(stagePlan && stagePlan.substring(0, 7) === targetMonth);
  };

  // Cutting/Sewing PO whose actual work happened AFTER the selected month (e.g. planned Sep 18, sewn Oct 19).
  // These are hidden from the table and KPIs and listed in Missed Models as "Delayed Next Month".
  const isDoneAfterMonth = (
    order: ProductionOrder,
    targetMonth: string,
    stage: 'cutting' | 'sewing' | 'fg'
  ): boolean => {
    if (stage === 'fg' || targetMonth === 'All') return false;
    const raw = stage === 'cutting' ? order.actualCuttingStart : order.actualSewingStart;
    const act = raw ? raw.split('T')[0] : null;
    return !!act && act.substring(0, 7) > targetMonth;
  };

  // Compile daily items for the selected month & filter criteria
  const reportData = useMemo(() => {
    if (monthFilter === 'All') return [];

    const [yearStr, monthStr] = monthFilter.split('-');
    const year = parseInt(yearStr);
    const month = parseInt(monthStr) - 1; // 0-indexed

    // Filter orders by Planned Month (including Corduroy and orders executed early/late) AND Line
    const lineFilterLower = lineFilter !== 'All' ? lineFilter.toLowerCase() : null;
    const filteredOrders = orders.filter(o => {
      if (stageFilter === 'cutting' && isCmtByOrderId.get(o.id)) return false;
      if (lineFilterLower) {
        const orderLine = o.line || 'Line 2';
        if (orderLine.toLowerCase() !== lineFilterLower) {
          return false;
        }
      }

      // POs actually done AFTER this month are kept: they stay on their PLAN day (amber "Delayed Next Month" pill)
      if (monthFilter !== 'All') {
        return isOrderPlannedInMonth(o, monthFilter, stageFilter);
      }
      return true;
    });

    const monthStartDate = new Date(year, month, 1);
    const monthEndDate = new Date(year, month + 1, 0);
    const monthStart = monthStartDate.getTime();
    const monthEnd = monthEndDate.getTime();
    const monthEndStr = formatLocalDate(monthEndDate);

    // Actual date of an order for the selected stage
    const getActDate = (o: ProductionOrder): string | null => {
      const raw = stageFilter === 'cutting' ? o.actualCuttingStart
        : stageFilter === 'sewing' ? o.actualSewingStart
        : o.actualFGFinishDate;
      return raw ? raw.split('T')[0] : null;
    };

    // "All Actuals": POs NOT scheduled in this month, whose actual date falls inside the displayed
    // report date range (previous-month carryover or next-month progress). Filtered against [minTime, maxTime]
    // below once the report range is finalized so extra actuals only add actual pills and never move the range.
    const extraCandidates = actualScope === 'all-actuals'
      ? orders.filter(o => {
          if (stageFilter === 'cutting' && isCmtByOrderId.get(o.id)) return false;
          if (lineFilterLower) {
            const orderLine = o.line || 'Line 2';
            if (orderLine.toLowerCase() !== lineFilterLower) return false;
          }
          if (isOrderPlannedInMonth(o, monthFilter, stageFilter)) return false;
          return !!getActDate(o);
        })
      : [];

    let minTime = Infinity;
    let minPlanTime = Infinity;
    let maxTime = -Infinity;

    // Precompute plan/actual items and bucket them by date in O(M) instead of O(Days * M)
    const plannedByDate = new Map<string, { order: ProductionOrder; label: string; delayedNextMonth?: boolean }[]>();
    const actualByDate = new Map<string, { order: ProductionOrder; label: string; isComplete: boolean; delayStatus: 'early' | 'on_time' | 'late' | 'unplanned'; daysDiff: number; isExtra?: boolean }[]>();

    filteredOrders.forEach(order => {
      const stages = stageDatesByOrderId.get(order.id) ?? calculateStageDueDates(order.dueDate, offDays, ovtDays);
      let planDate: string | undefined;
      let actDate: string | null = null;

      if (stageFilter === 'cutting') {
        planDate = order.cuttingDueDate ? order.cuttingDueDate.split('T')[0] : stages.cuttingDueDate;
        actDate = order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null;
      } else if (stageFilter === 'sewing') {
        planDate = order.sewingDueDate ? order.sewingDueDate.split('T')[0] : stages.sewingDueDate;
        actDate = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
      } else {
        planDate = order.dueDate ? order.dueDate.split('T')[0] : undefined;
        actDate = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;
      }
      // Done in a later month -> the actual belongs to that month, not to this table
      const delayedNextMonth = isDoneAfterMonth(order, monthFilter, stageFilter);
      if (delayedNextMonth) actDate = null;

      // "Until PO": a delivery done after the selected month (e.g. FG due Sep, delivered Oct)
      // must not stretch the table into the next month. It is listed in Missed Models
      // as "Delivered Next Month" and is already excluded from the KPIs.
      const rangeAct = (calendarRangeMode === 'until-last-po' && actDate && actDate > monthEndStr)
        ? null
        : actDate;

      let startDate = planDate;
      if (rangeAct && (!startDate || rangeAct < startDate)) {
        startDate = rangeAct;
      }

      let endDate = planDate;
      if (rangeAct && (!endDate || rangeAct > endDate)) {
        endDate = rangeAct;
      }

      if (startDate) {
        const t = parseLocalDate(startDate).getTime();
        if (t < minTime) minTime = t;
      }
      if (endDate) {
        const t = parseLocalDate(endDate).getTime();
        if (t > maxTime) maxTime = t;
      }

      const numOnly = order.orderNumber ? order.orderNumber.replace(/^[a-zA-Z]+/, '').replace(/^0+/, '') : '';
      const styleSentence = toUpperCase(order.styleCode);
      const poSentence = toUpperCase(order.orderNumber || order.id);
      const displayLabel = numOnly ? `${styleSentence} ${numOnly}` : `${styleSentence} (${poSentence})`;

      if (planDate) {
        const pt = parseLocalDate(planDate).getTime();
        if (pt < minPlanTime) minPlanTime = pt;
        let pList = plannedByDate.get(planDate);
        if (!pList) {
          pList = [];
          plannedByDate.set(planDate, pList);
        }
        pList.push({ order, label: displayLabel, delayedNextMonth });
      }

      if (actDate) {
        const statusLower = order.status.toLowerCase();
        const isComplete = order.completedQty >= order.quantity || statusLower.includes('done') || statusLower.includes('complete') || statusLower.includes('finish');
        let delayStatus: 'early' | 'on_time' | 'late' | 'unplanned' = 'on_time';
        let daysDiff = 0;

        if (planDate) {
          daysDiff = countWorkingDaysDifference(planDate, actDate, offDays, ovtDays);
        }

        if (order.isUnplanned || !planDate) {
          delayStatus = 'unplanned';
        } else if (actDate < planDate) {
          delayStatus = 'early';
        } else if (actDate > planDate) {
          delayStatus = 'late';
        }

        let aList = actualByDate.get(actDate);
        if (!aList) {
          aList = [];
          actualByDate.set(actDate, aList);
        }
        aList.push({ order, label: displayLabel, isComplete, delayStatus, daysDiff });
      }
    });

    // Fallback when no orders have dates
    if (minTime === Infinity) {
      minTime = monthStart;
      maxTime = monthEnd;
    }

    if (calendarRangeMode === 'strict-month') {
      minTime = monthStart;
      maxTime = monthEnd;
    } else if (calendarRangeMode === 'until-last-po') {
      // Start on the 1st (or earlier if work started earlier),
      // end on the latest plan/actual date of the POs in scope
      if (minTime > monthStart) minTime = monthStart;
      if (maxTime === -Infinity) maxTime = monthEnd;
    } else {
      // 'full-month-extended'
      if (minTime > monthStart) minTime = monthStart;
      if (maxTime < monthEnd) maxTime = monthEnd;
      const maxDateObj = new Date(maxTime);
      const endOfMonthForMax = new Date(maxDateObj.getFullYear(), maxDateObj.getMonth() + 1, 0).getTime();
      if (maxTime < endOfMonthForMax) maxTime = endOfMonthForMax;
    }

    // Extra actuals never move the range: only those inside the month's production window
    // (starting at the earliest planned stage date in "Until PO", or the 1st of the month)
    // and up to maxTime are shown—so prior-month orders finished in their own month never leak
    // into next month's report even if an early next-month PO stretched minTime earlier.
    const extraMinTime = (calendarRangeMode === 'until-last-po' && minPlanTime < monthStart)
      ? Math.max(minTime, minPlanTime)
      : Math.max(minTime, monthStart);

    extraCandidates.forEach(order => {
      const act = getActDate(order);
      if (!act) return;
      const t = parseLocalDate(act).getTime();
      if (t < extraMinTime || t > maxTime) return;

      const statusLower = order.status.toLowerCase();
      const isComplete = order.completedQty >= order.quantity || statusLower.includes('done') || statusLower.includes('complete') || statusLower.includes('finish');
      const numOnly = order.orderNumber ? order.orderNumber.replace(/^[a-zA-Z]+/, '').replace(/^0+/, '') : '';
      const styleSentence = toUpperCase(order.styleCode);
      const poSentence = toUpperCase(order.orderNumber || order.id);
      const baseLabel = numOnly ? `${styleSentence} ${numOnly}` : `${styleSentence} (${poSentence})`;
      const fgMonth = order.dueDate
        ? parseLocalDate(order.dueDate.split('T')[0]).toLocaleDateString('en-US', { month: 'short' })
        : '';
      const label = fgMonth ? `${baseLabel} (${fgMonth} FG)` : baseLabel;

      let aList = actualByDate.get(act);
      if (!aList) {
        aList = [];
        actualByDate.set(act, aList);
      }
      aList.push({ order, label, isComplete, delayStatus: 'unplanned', daysDiff: 0, isExtra: true });
    });

    const daysList: string[] = [];
    const current = new Date(minTime);
    const end = new Date(maxTime);

    let loops = 0;
    while (current <= end && loops < 250) {
      const dObj = new Date(current);
      daysList.push(formatLocalDate(dObj));
      current.setDate(current.getDate() + 1);
      loops++;
    }

    // Build rows in O(Days) using O(1) map lookups
    const rows: {
      dateStr: string;
      dayNum: string;
      monthAbbr?: string;
      dayName: string;
      plannedItems: { order: ProductionOrder; label: string; delayedNextMonth?: boolean }[];
      actualItems: { order: ProductionOrder; label: string; isComplete: boolean; delayStatus: 'early' | 'on_time' | 'late' | 'unplanned'; daysDiff: number; isExtra?: boolean }[];
    }[] = [];

    daysList.forEach(dateStr => {
      const dayName = getIndonesianDayName(dateStr);
      const isWeekend = dayName === 'Sabtu' || dayName === 'Minggu';
      const isCustomOff = offDaysSet.has(dateStr);
      const plannedItems = plannedByDate.get(dateStr) || [];
      const actualItems = actualByDate.get(dateStr) || [];

      if (plannedItems.length === 0 && actualItems.length === 0 && (isWeekend || isCustomOff)) {
        return;
      }

      const [y, m, d] = dateStr.split('-');
      const dMonth = `${y}-${m}`;
      const isDifferentMonth = monthFilter !== 'All' && dMonth !== monthFilter;
      const monthAbbr = isDifferentMonth ? parseLocalDate(dateStr).toLocaleDateString('en-US', { month: 'short' }) : undefined;

      rows.push({
        dateStr,
        dayNum: d,
        monthAbbr,
        dayName,
        plannedItems,
        actualItems
      });
    });

    return rows;
  }, [monthFilter, lineFilter, stageFilter, orders, offDays, ovtDays, offDaysSet, stageDatesByOrderId, isCmtByOrderId, calendarRangeMode, actualScope, modelLeadTimes, modelCatalogue]);

  // Derived arrays: Missed Models
  const missedModels = useMemo(() => {
    if (monthFilter === 'All') return [];
    
    const list: { order: ProductionOrder; model: string; plannedDate: string; reason: string }[] = [];
    const [yearStr, monthStr] = monthFilter.split('-');

    orders.forEach(order => {
      if (stageFilter === 'cutting' && isCmtByOrderId.get(order.id)) return;
      if (lineFilter !== 'All') {
        const orderLine = order.line || 'Line 2';
        if (orderLine.toLowerCase() !== lineFilter.toLowerCase()) return;
      }

      const stages = stageDatesByOrderId.get(order.id) ?? calculateStageDueDates(order.dueDate, offDays, ovtDays);
      let planDate: string | undefined;
      let actDate: string | null = null;

      if (stageFilter === 'cutting') {
        planDate = order.cuttingDueDate ? order.cuttingDueDate.split('T')[0] : stages.cuttingDueDate;
        actDate = order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null;
      } else if (stageFilter === 'sewing') {
        planDate = order.sewingDueDate ? order.sewingDueDate.split('T')[0] : stages.sewingDueDate;
        actDate = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
      } else {
        planDate = order.dueDate ? order.dueDate.split('T')[0] : undefined;
        actDate = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;
      }

      if (!isOrderPlannedInMonth(order, monthFilter, stageFilter)) return;

      const todayStr = formatLocalDate(new Date());

      let isMissed = false;
      let defaultReason = 'Missed';

      if (isCantDeliver(order) || order.isMissed || order.isDeliveredNextMonth) {
        isMissed = true;
        defaultReason = order.missedReason || (order.isDeliveredNextMonth || isDeliveredNextMonth(order) ? 'Delivered Next Month' : 'Cannot Deliver');
      } else if (stageFilter === 'fg') {
        const planFG = planDate;
        const actFG = actDate;
        if (planFG) {
          const planMonth = planFG.substring(0, 7);
          if (actFG) {
            const actMonth = actFG.substring(0, 7);
            if (actFG > planFG && actMonth > planMonth) {
              isMissed = true;
              defaultReason = 'Delivered Next Month';
            } else if (actMonth === planMonth) {
              isMissed = false; // Delivered within month -> NOT missed
            } else {
              isMissed = false;
            }
          } else {
            const currentMonthStr = todayStr.substring(0, 7);
            if (planMonth < currentMonthStr) {
              isMissed = true;
              defaultReason = 'Not Delivered That Month';
            }
          }
        }
      } else {
        const isAutoMissed = !actDate && planDate && planDate < todayStr;
        const isManualMissed = !!order.isMissed;
        const doneNextMonth = isDoneAfterMonth(order, monthFilter, stageFilter);
        isMissed = isManualMissed || isAutoMissed || doneNextMonth;
        defaultReason = order.missedReason || (doneNextMonth ? 'Delayed Next Month' : 'Late');
      }

      if (isMissed) {
        const customKey = `${order.id}_${stageFilter}`;
        const reason = customReasons[customKey] !== undefined 
          ? customReasons[customKey] 
          : defaultReason;
        list.push({
          order,
          model: toUpperCase(order.orderNumber || order.id) || 'No order no',
          plannedDate: planDate || order.dueDate || '—',
          reason: reason
        });
      }
    });

    return list.slice(0, 6); // Cap at 6 for print-page scaling
  }, [orders, monthFilter, lineFilter, stageFilter, offDays, ovtDays, customReasons, calendarRangeMode, modelLeadTimes, modelCatalogue]);

  // Derived arrays: Unplanned Models (Unplanned rules apply to Cutting, Sewing, and FG)
  const unplannedModels = useMemo(() => {
    if (monthFilter === 'All') return [];

    const monthStartStr = `${monthFilter}-01`;
    const firstPlannedDay = reportData.find(d => d.plannedItems.length > 0)?.dateStr;
    const carryoverWindowStart = (calendarRangeMode === 'until-last-po' && firstPlannedDay && firstPlannedDay < monthStartStr)
      ? firstPlannedDay
      : monthStartStr;
    const rangeEnd = reportData.length > 0 ? reportData[reportData.length - 1].dateStr : null;

    const list: { order: ProductionOrder; model: string; actualDate: string; note: string }[] = [];
    orders.forEach(order => {
      if (stageFilter === 'cutting' && isCmtByOrderId.get(order.id)) return;
      if (lineFilter !== 'All') {
        const orderLine = order.line || 'Line 2';
        if (orderLine.toLowerCase() !== lineFilter.toLowerCase()) return;
      }

      const stages = stageDatesByOrderId.get(order.id) ?? calculateStageDueDates(order.dueDate, offDays, ovtDays);
      let planDate: string | undefined;
      let actDate: string | null = null;

      if (stageFilter === 'cutting') {
        planDate = order.cuttingDueDate ? order.cuttingDueDate.split('T')[0] : stages.cuttingDueDate;
        actDate = order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null;
      } else if (stageFilter === 'sewing') {
        planDate = order.sewingDueDate ? order.sewingDueDate.split('T')[0] : stages.sewingDueDate;
        actDate = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
      } else {
        planDate = order.dueDate ? order.dueDate.split('T')[0] : undefined;
        actDate = order.actualFGFinishDate 
          ? order.actualFGFinishDate.split('T')[0] 
          : (order.isUnplanned && order.dueDate ? order.dueDate.split('T')[0] : null);
      }

      const orderDueMonth = order.dueDate ? order.dueDate.substring(0, 7) : null;
      const actMonth = actDate ? actDate.substring(0, 7) : null;
      const planMonth = planDate ? planDate.substring(0, 7) : null;
      const actInScope = Boolean(
        actDate && (
          actMonth === monthFilter ||
          (calendarRangeMode === 'until-last-po' && rangeEnd && actDate >= carryoverWindowStart && actDate <= rangeEnd)
        )
      );

      const belongsToMonth = orderDueMonth === monthFilter || planMonth === monthFilter || actInScope;
      if (!belongsToMonth) return;

      const displayDate = actDate || planDate || order.dueDate || '—';
      // Month used to decide "carryover" or "progress": FG uses the due date, and so does "Until PO" mode
      // (POs are scoped by FG due date). Other modes use the stage's own plan date for Cutting/Sewing.
      const useFGScope = stageFilter === 'fg' || calendarRangeMode === 'until-last-po';
      const refDate: string = (useFGScope ? order.dueDate : (planDate || order.dueDate)) || '';

      // Unplanned if:
      // 1. Manually tagged as Unplanned (isUnplanned = true) -> Custom note / order.notes / Replacement
      // 2. It has no order.dueDate
      // 3. Its order.dueDate is from an EARLIER month and actual work was done in this month or visible period (carryover!)
      // 4. Its order.dueDate is from a NEXT month and actual work was done in this month or visible period (next month progress!)
      if (order.isUnplanned) {
        const isTargetMonth = order.dueDate?.substring(0, 7) === monthFilter || actInScope || planMonth === monthFilter;
        if (isTargetMonth) {
          const resolvedNote = customUnplannedNotes[order.id] !== undefined
            ? customUnplannedNotes[order.id]
            : (order.notes?.trim() || 'Replacement');
          list.push({
            order,
            model: toUpperCase(order.orderNumber || order.id) || 'No order no',
            actualDate: displayDate,
            note: resolvedNote
          });
        }
      } else if (!order.dueDate) {
        if (actInScope || planMonth === monthFilter) {
          const resolvedNote = customUnplannedNotes[order.id] !== undefined
            ? customUnplannedNotes[order.id]
            : (order.notes?.trim() || 'Unscheduled / Extra Batch');
          list.push({
            order,
            model: toUpperCase(order.orderNumber || order.id) || 'No order no',
            actualDate: displayDate,
            note: resolvedNote
          });
        }
      } else if (refDate.substring(0, 7) < monthFilter && actInScope) {
        const carryoverMonthName = parseLocalDate(refDate).toLocaleDateString('en-US', { month: 'long' });
        const defaultNote = `${carryoverMonthName} carryover`;
        const resolvedNote = customUnplannedNotes[order.id] !== undefined
          ? customUnplannedNotes[order.id]
          : (order.notes?.trim() || defaultNote);
        list.push({
          order,
          model: toUpperCase(order.orderNumber || order.id) || 'No order no',
          actualDate: displayDate,
          note: resolvedNote
        });
      } else if (refDate.substring(0, 7) > monthFilter && actInScope) {
        // Any PO due in a LATER month but actually done in this month is unplanned for this month
        // (previously FG only listed Corduroy / XEN style POs, so other Nov-FG POs delivered in Oct were missing).
        const nextMonthName = parseLocalDate(order.dueDate).toLocaleDateString('en-US', { month: 'long' });
        const defaultNote = `${nextMonthName} progress`;
        const resolvedNote = customUnplannedNotes[order.id] !== undefined
          ? customUnplannedNotes[order.id]
          : (order.notes?.trim() || defaultNote);
        list.push({
          order,
          model: toUpperCase(order.orderNumber || order.id) || 'No order no',
          actualDate: displayDate,
          note: resolvedNote
        });
      }
    });

    // "Until PO": the unplanned list must stay inside the date range the report table actually shows,
    // so runs dated after the last PO date (or before the first day) are dropped.
    let scoped = list;
    if (calendarRangeMode === 'until-last-po' && reportData.length > 0) {
      const rangeStart = reportData[0].dateStr;
      const rangeEnd = reportData[reportData.length - 1].dateStr;
      scoped = list.filter(item => {
        const d = (item.actualDate || '').substring(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return true; // no usable date: keep
        return d >= rangeStart && d <= rangeEnd;
      });
    }

    return scoped.slice(0, 6); // Cap at 6 for print-page scaling
  }, [orders, monthFilter, lineFilter, stageFilter, offDays, ovtDays, customUnplannedNotes, calendarRangeMode, reportData, modelLeadTimes, modelCatalogue]);

  // Helpers for 16:9 Widescreen Layout matching reference image
  const formatShortMonthDate = (dateStr: string) => {
    if (!dateStr) return '';
    const date = parseLocalDate(dateStr);
    const monthShort = date.toLocaleDateString('en-US', { month: 'short' }).toLowerCase();
    const day = date.getDate();
    if (monthShort === 'apr') return `pr ${day}`;
    return `${monthShort.charAt(0).toUpperCase() + monthShort.slice(1)} ${day}`;
  };

  const generateDayNote = (day: any) => {
    if (day.actualItems.length > 0) {
      const notes: string[] = [];
      day.actualItems.forEach((a: any) => {
        if (a.delayStatus === 'on_time') {
          notes.push('Perfect match');
        } else if (a.delayStatus === 'early') {
          notes.push(`${a.label} delivered early`);
        } else if (a.delayStatus === 'late') {
          notes.push(`${a.label} delayed delivery`);
        } else if (!day.plannedItems.some((p: any) => p.label === a.label)) {
          notes.push(`${a.label} not in plan`);
        }
      });
      return notes.join('; ');
    } else if (day.plannedItems.length > 0) {
      return 'No Delivery';
    }
    return '';
  };

  const render169StatusBadge = (day: any) => {
    if (day.actualItems.length > 0) {
      return (
        <div className="flex flex-col gap-1 items-start">
          {day.actualItems.map((a: any, i: number) => {
            const isUnplannedOrder = a.order?.isUnplanned || a.delayStatus === 'unplanned';
            const diff = a.daysDiff ?? 0;

            if (isUnplannedOrder) {
              return (
                <span key={i} className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-300 text-sky-600 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                  • UNPLANNED
                </span>
              );
            } else if (a.delayStatus === 'on_time') {
              return (
                <span key={i} className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-600 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                  • ON TIME
                </span>
              );
            } else if (a.delayStatus === 'early') {
              const diffText = diff !== 0 ? `-${Math.abs(diff)}` : '-1';
              return (
                <span key={i} className="px-2 py-0.5 rounded-full bg-purple-50 border border-purple-300 text-purple-600 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                  • EARLY ({diffText})
                </span>
              );
            } else if (a.delayStatus === 'late') {
              const diffText = diff !== 0 ? `+${Math.abs(diff)}` : '+1';
              return (
                <span key={i} className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-300 text-rose-500 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                  • LATE ({diffText})
                </span>
              );
            } else {
              return (
                <span key={i} className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-300 text-sky-600 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                  • UNPLANNED
                </span>
              );
            }
          })}
        </div>
      );
    } else if (day.plannedItems.length > 0) {
      return (
        <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-600 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
          • NO INPUT
        </span>
      );
    } else {
      return (
        <span className="px-2 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-slate-400 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
          • NO ACTIVITY
        </span>
      );
    }
  };

  // Metrics Calculations
  const metrics = useMemo(() => {
    const todayStr = formatLocalDate(new Date());
    
    // Filter orders by planned in month (including Corduroy and early/late execution) AND Line
    const filteredOrders = orders.filter(o => {
      if (stageFilter === 'cutting' && isCmtByOrderId.get(o.id)) return false;
      if (monthFilter !== 'All') {
        if (!isOrderPlannedInMonth(o, monthFilter, stageFilter)) {
          return false;
        }
      }
      // Line Filter
      if (lineFilter !== 'All') {
        const orderLine = o.line || 'Line 2';
        return orderLine.toLowerCase() === lineFilter.toLowerCase();
      }
      return true;
    });

    // Check if there are any days in reportData that are in the past or today
    const hasPastOrTodayDays = reportData.some(day => day.dateStr <= todayStr);
    
    // We only count days in the past or today for metrics if the period contains any such days.
    // Otherwise (for future months), we evaluate all days.
    const evaluatedDays = hasPastOrTodayDays
      ? reportData.filter(day => day.dateStr <= todayStr)
      : reportData;

    // In monthFilter mode, evaluate working days and days with delivery strictly within the filtered month
    const monthEvaluatedDays = monthFilter === 'All'
      ? evaluatedDays
      : evaluatedDays.filter(day => day.dateStr.substring(0, 7) === monthFilter);

    const workingDays = monthEvaluatedDays.length;

    if (workingDays === 0) {
      return {
        workingDays: 0,
        strictOnTimeDays: 0,
        acceptableOnTimeDays: 0,
        lateDays: 0,
        deliveredCount: 0,
        plannedCount: 0,
        missedCount: 0,
        daysWithDelivery: 0,
        strictAccuracy: '0%',
        acceptableAccuracy: '0%',
        lateRate: '0%',
        deliveredRate: '0%',
        missedRate: '0%',
        daysWithDeliveryRate: '0%',
        strictCalcText: '0 ÷ 0 × 100',
        acceptableCalcText: '(0 + 0) ÷ 0 × 100',
        lateCalcText: '0 ÷ 0 × 100',
        deliveredCalcText: '0 ÷ 0 × 100',
        missedCalcText: '0 ÷ 0 × 100',
        daysWithDeliveryCalcText: '0 ÷ 0 × 100'
      };
    }

    let strictCount = 0;
    let earlyCount = 0;
    let lateCount = 0;
    let pendingCount = 0;
    let deliveredCount = 0;
    let plannedCount = 0;
    let missedCount = 0;
    let daysWithDelivery = 0;

    // Calculate daysWithDelivery from monthEvaluatedDays (strictly within the selected month)
    monthEvaluatedDays.forEach(day => {
      if (day.actualItems.some(a => !a.isExtra)) {
        daysWithDelivery++;
      }
    });

    filteredOrders.forEach(order => {
      const stages = stageDatesByOrderId.get(order.id) ?? calculateStageDueDates(order.dueDate, offDays, ovtDays);
      let planDate: string | undefined;
      let actDate: string | null = null;

      if (stageFilter === 'cutting') {
        planDate = order.cuttingDueDate ? order.cuttingDueDate.split('T')[0] : stages.cuttingDueDate;
        actDate = order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null;
      } else if (stageFilter === 'sewing') {
        planDate = order.sewingDueDate ? order.sewingDueDate.split('T')[0] : stages.sewingDueDate;
        actDate = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
      } else {
        planDate = order.dueDate ? order.dueDate.split('T')[0] : undefined;
        actDate = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;
      }

      // DO NOT count next month pull in calculation formula
      const isDelivNextMonth = Boolean(order.isDeliveredNextMonth) || 
        isDeliveredNextMonth(order) || 
        (typeof order.missedReason === 'string' && order.missedReason.toLowerCase().includes('next month'));

      const isDeliveredInNextMonth = Boolean(
        stageFilter === 'fg' && planDate && actDate && actDate > planDate && actDate.substring(0, 7) > planDate.substring(0, 7)
      ) || isDoneAfterMonth(order, monthFilter, stageFilter);

      const isPulledFromNextMonth = false; // month scoping now handles this

      if (isDelivNextMonth || isDeliveredInNextMonth || isPulledFromNextMonth) {
        return; // Exclude next month pull from calculation formula completely
      }

      // Determine if this order is missed
      let isMissed = false;
      if (isCantDeliver(order) || order.isMissed) {
        isMissed = true;
      } else if (stageFilter === 'fg') {
        if (planDate) {
          const planMonth = planDate.substring(0, 7);
          if (!actDate) {
            const currentMonthStr = todayStr.substring(0, 7);
            if (planMonth < currentMonthStr) {
              isMissed = true;
            }
          }
        }
      } else {
        const isAutoMissed = !actDate && planDate && planDate < todayStr;
        isMissed = !!order.isMissed || !!isAutoMissed;
      }

      if (isMissed) {
        missedCount++;
      }

      if (isCantDeliver(order) || order.isMissed) {
        return; // Skip "Can't Deliver" orders from the lot calculations so they don't affect accuracy and rates
      }

      if (planDate) {
        plannedCount++;
        if (actDate) {
          deliveredCount++;
          if (actDate === planDate) {
            strictCount++;
          } else if (actDate < planDate) {
            earlyCount++;
          } else {
            lateCount++;
          }
        } else {
          // No actual date yet
          if (planDate < todayStr) {
            lateCount++;
          } else {
            pendingCount++;
          }
        }
      } else if (actDate) {
        // Unplanned delivery
        deliveredCount++;
        earlyCount++; // count as early/on-time for acceptable ratio
      }
    });

    const totalPlannedInScope = Math.max(plannedCount, 1);

    const strictAccuracyVal = Math.round((strictCount / totalPlannedInScope) * 100);
    const acceptableAccuracyVal = Math.round(((strictCount + earlyCount) / totalPlannedInScope) * 100);
    const lateRateVal = Math.round((lateCount / totalPlannedInScope) * 100);
    const deliveredRateVal = Math.round((deliveredCount / totalPlannedInScope) * 100);
    const missedRateVal = Math.round((missedCount / totalPlannedInScope) * 100);
    const daysWithDeliveryRateVal = Math.round((daysWithDelivery / workingDays) * 100);

    return {
      workingDays,
      strictOnTimeDays: strictCount,
      acceptableOnTimeDays: strictCount + earlyCount,
      lateDays: lateCount,
      deliveredCount,
      plannedCount,
      missedCount,
      daysWithDelivery,
      strictAccuracy: `${strictAccuracyVal}%`,
      acceptableAccuracy: `${acceptableAccuracyVal}%`,
      lateRate: `${lateRateVal}%`,
      deliveredRate: `${deliveredRateVal}%`,
      missedRate: `${missedRateVal}%`,
      daysWithDeliveryRate: `${daysWithDeliveryRateVal}%`,
      
      strictCalcText: `${strictCount} ÷ ${plannedCount} × 100`,
      acceptableCalcText: `(${strictCount} + ${earlyCount}) ÷ ${plannedCount} × 100`,
      lateCalcText: `${lateCount} ÷ ${plannedCount} × 100`,
      deliveredCalcText: `${deliveredCount} ÷ ${plannedCount} × 100`,
      missedCalcText: `${missedCount} ÷ ${plannedCount} × 100`,
      daysWithDeliveryCalcText: `${daysWithDelivery} ÷ ${workingDays} × 100`
    };
  }, [reportData, stageFilter, offDays, ovtDays, orders, monthFilter, lineFilter, calendarRangeMode, modelLeadTimes, modelCatalogue]);

  // Dedicated Line 1, Line 2 & Line 3 Accuracy Metrics calculation
  const lineComparison = useMemo(() => {
    const todayStr = formatLocalDate(new Date());

    const inScopePlannedOrders = orders.filter(o => {
      if (stageFilter === 'cutting' && isCmtByOrderId.get(o.id)) return false;
      if (monthFilter !== 'All') {
        if (!isOrderPlannedInMonth(o, monthFilter, stageFilter)) return false;
      }
      return true;
    });

    const getMetricsForLine = (lineName: string) => {
      const lineLower = lineName.toLowerCase();
      const filteredOrders = inScopePlannedOrders.filter(o => (o.line || 'Line 2').toLowerCase() === lineLower);

      let strictCount = 0;
      let earlyCount = 0;
      let lateCount = 0;
      let deliveredCount = 0;
      let plannedCount = 0;
      let missedCount = 0;

      filteredOrders.forEach(order => {
        const stages = stageDatesByOrderId.get(order.id) ?? calculateStageDueDates(order.dueDate, offDays, ovtDays);
        let planDate: string | undefined;
        let actDate: string | null = null;

        if (stageFilter === 'cutting') {
          planDate = order.cuttingDueDate ? order.cuttingDueDate.split('T')[0] : stages.cuttingDueDate;
          actDate = order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null;
        } else if (stageFilter === 'sewing') {
          planDate = order.sewingDueDate ? order.sewingDueDate.split('T')[0] : stages.sewingDueDate;
          actDate = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
        } else {
          planDate = order.dueDate ? order.dueDate.split('T')[0] : undefined;
          actDate = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;
        }

        // DO NOT count next month pull in calculation formula
        const isDelivNextMonth = Boolean(order.isDeliveredNextMonth) || 
          isDeliveredNextMonth(order) || 
          (typeof order.missedReason === 'string' && order.missedReason.toLowerCase().includes('next month'));

        const isDeliveredInNextMonth = Boolean(
          stageFilter === 'fg' && planDate && actDate && actDate > planDate && actDate.substring(0, 7) > planDate.substring(0, 7)
        ) || isDoneAfterMonth(order, monthFilter, stageFilter);

        if (isDelivNextMonth || isDeliveredInNextMonth) {
          return; // Exclude next month pull from calculation formula completely
        }

        let isMissed = false;
        if (isCantDeliver(order) || order.isMissed) {
          isMissed = true;
        } else if (stageFilter === 'fg') {
          if (planDate) {
            const planMonth = planDate.substring(0, 7);
            if (!actDate) {
              const currentMonthStr = todayStr.substring(0, 7);
              if (planMonth < currentMonthStr) isMissed = true;
            }
          }
        } else {
          const isAutoMissed = !actDate && planDate && planDate < todayStr;
          isMissed = !!order.isMissed || !!isAutoMissed;
        }

        if (isMissed) missedCount++;
        if (isCantDeliver(order) || order.isMissed) return;

        if (planDate) {
          plannedCount++;
          if (actDate) {
            deliveredCount++;
            if (actDate === planDate) strictCount++;
            else if (actDate < planDate) earlyCount++;
            else lateCount++;
          } else {
            if (planDate < todayStr) lateCount++;
          }
        } else if (actDate) {
          deliveredCount++;
          earlyCount++;
        }
      });

      const totalPlanned = Math.max(plannedCount, 1);
      const strictVal = Math.round((strictCount / totalPlanned) * 100);
      const acceptableVal = Math.round(((strictCount + earlyCount) / totalPlanned) * 100);
      const lateVal = Math.round((lateCount / totalPlanned) * 100);
      const deliveredVal = Math.round((deliveredCount / totalPlanned) * 100);
      const missedVal = Math.round((missedCount / totalPlanned) * 100);

      return {
        lineName,
        plannedCount,
        strictCount,
        earlyCount,
        acceptableCount: strictCount + earlyCount,
        lateCount,
        deliveredCount,
        missedCount,
        strictAccuracy: strictVal,
        acceptableAccuracy: acceptableVal,
        lateRate: lateVal,
        deliveredRate: deliveredVal,
        missedRate: missedVal,
      };
    };

    const line1 = getMetricsForLine('Line 1');
    const line2 = getMetricsForLine('Line 2');
    const line3 = getMetricsForLine('Line 3');

    // Bucket daily counts in a SINGLE O(M) pass instead of O(Days * 3 * N)
    const trendBuckets = new Map<string, {
      l1P: number; l1S: number; l1A: number;
      l2P: number; l2S: number; l2A: number;
      l3P: number; l3S: number; l3A: number;
    }>();

    inScopePlannedOrders.forEach(o => {
      const isNextMonthPull = Boolean(o.isDeliveredNextMonth) || 
        isDeliveredNextMonth(o) || 
        (typeof o.missedReason === 'string' && o.missedReason.toLowerCase().includes('next month'));
      if (isNextMonthPull || isCantDeliver(o) || o.isMissed) return;
      if (isDoneAfterMonth(o, monthFilter, stageFilter)) return;

      const stages = stageDatesByOrderId.get(o.id) ?? calculateStageDueDates(o.dueDate, offDays, ovtDays);
      let planDate: string | undefined;
      let actDate: string | null = null;
      if (stageFilter === 'cutting') {
        planDate = o.cuttingDueDate ? o.cuttingDueDate.split('T')[0] : stages.cuttingDueDate;
        actDate = o.actualCuttingStart ? o.actualCuttingStart.split('T')[0] : null;
      } else if (stageFilter === 'sewing') {
        planDate = o.sewingDueDate ? o.sewingDueDate.split('T')[0] : stages.sewingDueDate;
        actDate = o.actualSewingStart ? o.actualSewingStart.split('T')[0] : null;
      } else {
        planDate = o.dueDate ? o.dueDate.split('T')[0] : undefined;
        actDate = o.actualFGFinishDate ? o.actualFGFinishDate.split('T')[0] : null;
      }

      if (!planDate) return;
      let bucket = trendBuckets.get(planDate);
      if (!bucket) {
        bucket = { l1P: 0, l1S: 0, l1A: 0, l2P: 0, l2S: 0, l2A: 0, l3P: 0, l3S: 0, l3A: 0 };
        trendBuckets.set(planDate, bucket);
      }

      const lineLower = (o.line || 'Line 2').toLowerCase();
      const isAcceptable = !!(actDate && actDate <= planDate);
      const isStrict = !!(actDate && actDate === planDate);

      if (lineLower === 'line 1') {
        bucket.l1P++;
        if (isAcceptable) bucket.l1A++;
        if (isStrict) bucket.l1S++;
      } else if (lineLower === 'line 3') {
        bucket.l3P++;
        if (isAcceptable) bucket.l3A++;
        if (isStrict) bucket.l3S++;
      } else if (lineLower === 'line 2') {
        bucket.l2P++;
        if (isAcceptable) bucket.l2A++;
        if (isStrict) bucket.l2S++;
      }
    });

    // Daily accuracy trend comparison in O(Days)
    const dailyTrend = reportData.map(day => {
      const dStr = day.dateStr;
      const dayLabel = dStr.split('-').slice(1).join('/');
      const b = trendBuckets.get(dStr);
      const l1P = b?.l1P || 0;
      const l2P = b?.l2P || 0;
      const l3P = b?.l3P || 0;

      return {
        dateStr: dStr,
        dayLabel,
        line1Strict: l1P > 0 ? Math.round(((b?.l1S || 0) / l1P) * 100) : 0,
        line1Acceptable: l1P > 0 ? Math.round(((b?.l1A || 0) / l1P) * 100) : 0,
        line1Planned: l1P,
        line2Strict: l2P > 0 ? Math.round(((b?.l2S || 0) / l2P) * 100) : 0,
        line2Acceptable: l2P > 0 ? Math.round(((b?.l2A || 0) / l2P) * 100) : 0,
        line2Planned: l2P,
        line3Strict: l3P > 0 ? Math.round(((b?.l3S || 0) / l3P) * 100) : 0,
        line3Acceptable: l3P > 0 ? Math.round(((b?.l3A || 0) / l3P) * 100) : 0,
        line3Planned: l3P,
      };
    });

    return {
      line1,
      line2,
      line3,
      dailyTrend,
    };
  }, [orders, monthFilter, stageFilter, reportData, offDays, ovtDays, stageDatesByOrderId, isCmtByOrderId, calendarRangeMode, modelLeadTimes, modelCatalogue]);

  // Dedicated Finish Good (FG) Quantity Gap calculation
  const fgQtyStats = useMemo(() => {
    if (stageFilter !== 'fg') return null;

    const inScopeOrders = orders.filter(o => {
      if (monthFilter !== 'All') {
        if (!isOrderPlannedInMonth(o, monthFilter, 'fg')) return false;
      }
      if (lineFilter !== 'All') {
        const orderLine = o.line || 'Line 2';
        if (orderLine.toLowerCase() !== lineFilter.toLowerCase()) return false;
      }
      return true;
    });

    let totalPlanQty = 0;
    let totalActQty = 0;
    let line1Plan = 0;
    let line1Act = 0;
    let line2Plan = 0;
    let line2Act = 0;
    let line3Plan = 0;
    let line3Act = 0;

    inScopeOrders.forEach(o => {
      const isNextMonthPull = Boolean(o.isDeliveredNextMonth) || 
        isDeliveredNextMonth(o) || 
        (typeof o.missedReason === 'string' && o.missedReason.toLowerCase().includes('next month'));
      if (isNextMonthPull) return;

      const isMissedOrCantDeliver = isCantDeliver(o) || o.isMissed;
      const planQty = isMissedOrCantDeliver && !o.completedQty ? 0 : (o.quantity || 0);
      const actQty = o.completedQty || 0;
      const line = (o.line || 'Line 2').toLowerCase();

      totalPlanQty += planQty;
      totalActQty += actQty;

      if (line === 'line 1') {
        line1Plan += planQty;
        line1Act += actQty;
      } else if (line === 'line 3') {
        line3Plan += planQty;
        line3Act += actQty;
      } else {
        line2Plan += planQty;
        line2Act += actQty;
      }
    });

    const gap = totalActQty - totalPlanQty;
    const fulfillmentRate = totalPlanQty > 0 ? Math.round((totalActQty / totalPlanQty) * 100) : 0;
    const line1Gap = line1Act - line1Plan;
    const line2Gap = line2Act - line2Plan;
    const line3Gap = line3Act - line3Plan;

    return {
      totalPlanQty,
      totalActQty,
      gap,
      fulfillmentRate,
      line1Plan,
      line1Act,
      line1Gap,
      line2Plan,
      line2Act,
      line2Gap,
      line3Plan,
      line3Act,
      line3Gap,
      totalOrders: inScopeOrders.length
    };
  }, [orders, monthFilter, lineFilter, stageFilter]);

  // Types for Cascading Lead Time Matrix
  interface CascadingOrderRow {
    order: ProductionOrder;
    orderNumber: string;
    styleCode: string;
    line: string;
    quantity: number;
    cutActualDate: string;
    sewTargetDate: string;
    sewActualDate: string | null;
    sewVarianceDays: number | null;
    sewStatus: 'early' | 'ontime' | 'late' | 'pending';
    fgOriginDate: string;
    fgTargetDate: string;
    fgActualDate: string | null;
    fgVarianceDays: number | null;
    fgStatus: 'early' | 'ontime' | 'late' | 'pending';
    totalFlowDays: number | null;
    totalFlowStatus: 'early' | 'ontime' | 'late' | 'pending';
    /** Only in "All Actuals": PO due in another month, shown on its actual dates inside this month */
    isExtra?: boolean;
  }

  interface CascadingDayItem {
    dateStr: string;
    dayNum: number;
    dayName: string;
    monthAbbr: string;
    isWorkingDay: boolean;
    cutActualItems: CascadingOrderRow[];
    sewTargetItems: CascadingOrderRow[];
    sewActualItems: CascadingOrderRow[];
    fgTargetItems: CascadingOrderRow[];
    fgActualItems: CascadingOrderRow[];
  }

  // Precompute all cascading rows once per data/line/calendar change (independent of actualScope/month/viewStage)
  const allCascadingRows = useMemo<CascadingOrderRow[]>(() => {
    if (activeSubmenu !== 'cascading_lead_time') return [];
    const lineFilterLower = lineFilter !== 'All' ? lineFilter.toLowerCase() : null;
    const evaluatedOrders = orders.filter(o => {
      if (isCmtByOrderId.get(o.id)) return false;
      const cutDateRaw = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
      if (!cutDateRaw) return false;

      if (lineFilterLower) {
        const orderLine = o.line || 'Line 2';
        if (orderLine.toLowerCase() !== lineFilterLower) return false;
      }
      return true;
    });

    return evaluatedOrders.map(o => {
      const cutRaw = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
      const cutActualDate = cutRaw!.substring(0, 10);

      // Sewing target = Cutting Actual Date + 2 factory working days (skipping off-days/holidays)
      const sewTargetDate = getBusinessDaysAfter(cutActualDate, 2, offDays, ovtDays, 'sewing');

      // Sewing Actual
      const sewRaw = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
      const sewActualDate = sewRaw ? sewRaw.substring(0, 10) : null;

      let sewVarianceDays: number | null = null;
      let sewStatus: 'early' | 'ontime' | 'late' | 'pending' = 'pending';

      if (sewActualDate) {
        sewVarianceDays = countWorkingDaysDifference(sewTargetDate, sewActualDate, offDays, ovtDays);
        if (sewVarianceDays > 0) sewStatus = 'early';
        else if (sewVarianceDays === 0) sewStatus = 'ontime';
        else sewStatus = 'late';
      }

      // FG Target: cascaded from sewing actual date (if available) or sewing target date + 3 factory working days
      const fgOriginDate = sewActualDate || sewTargetDate;
      const fgTargetDate = getBusinessDaysAfter(fgOriginDate, 3, offDays, ovtDays, 'fg');

      // FG Actual
      const fgRaw = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg');
      const fgActualDate = fgRaw ? fgRaw.substring(0, 10) : null;

      let fgVarianceDays: number | null = null;
      let fgStatus: 'early' | 'ontime' | 'late' | 'pending' = 'pending';

      if (fgActualDate) {
        fgVarianceDays = countWorkingDaysDifference(fgTargetDate, fgActualDate, offDays, ovtDays);
        if (fgVarianceDays > 0) fgStatus = 'early';
        else if (fgVarianceDays === 0) fgStatus = 'ontime';
        else fgStatus = 'late';
      }

      // Total Flow Working Days (benchmark: 5 factory workdays)
      let totalFlowDays: number | null = null;
      let totalFlowStatus: 'early' | 'ontime' | 'late' | 'pending' = 'pending';

      if (cutActualDate && fgActualDate) {
        const diff = countWorkingDaysDifference(cutActualDate, fgActualDate, offDays, ovtDays);
        totalFlowDays = Math.abs(diff);
        if (totalFlowDays < 5) totalFlowStatus = 'early';
        else if (totalFlowDays === 5) totalFlowStatus = 'ontime';
        else totalFlowStatus = 'late';
      }

      return {
        order: o,
        orderNumber: o.orderNumber,
        styleCode: o.styleCode,
        line: o.line || 'Line 2',
        quantity: o.quantity || 0,
        cutActualDate,
        sewTargetDate,
        sewActualDate,
        sewVarianceDays,
        sewStatus,
        fgOriginDate,
        fgTargetDate,
        fgActualDate,
        fgVarianceDays,
        fgStatus,
        totalFlowDays,
        totalFlowStatus
      };
    });
  }, [activeSubmenu, orders, lineFilter, offDays, ovtDays, isCmtByOrderId]);

  // Cascading Lead Time Matrix Data Computation Hook
  const cascadingReportData = useMemo(() => {
    if (activeSubmenu !== 'cascading_lead_time') {
      const emptyLine = (lineName: string) => ({
        lineName,
        totalEval: 0,
        completedCount: 0,
        earlyCount: 0,
        ontimeCount: 0,
        lateCount: 0,
        pendingCount: 0,
        strictAccuracy: '0%',
        acceptableAccuracy: '0%',
        lateRate: '0%',
        earlyRate: '0%'
      });
      return {
        rows: [] as CascadingOrderRow[],
        dailyMatrix: [] as CascadingDayItem[],
        metrics: {
          evaluatedTotal: 0, evaluatedQty: 0,
          sewCompletedCount: 0, sewEarly: 0, sewOntime: 0, sewLate: 0, sewPending: 0,
          sewStrictPct: 0, sewAcceptablePct: 0, sewLatePct: 0, sewEarlyPct: 0, sewCompletedPct: 0, sewPendingPct: 0,
          fgCompletedCount: 0, fgEarly: 0, fgOntime: 0, fgLate: 0, fgPending: 0,
          fgStrictPct: 0, fgAcceptablePct: 0, fgLatePct: 0, fgEarlyPct: 0, fgCompletedPct: 0, fgPendingPct: 0,
          e2eCompletedCount: 0, e2eOnTarget: 0, e2eStrict: 0, e2eEarly: 0, e2eLate: 0, e2ePending: 0,
          e2eEfficiencyPct: 0, e2eStrictPct: 0, e2eLatePct: 0, e2eEarlyPct: 0, e2eCompletedPct: 0, e2ePendingPct: 0,
          avgFlowDays: '0.0',
          activeStrictPct: 0, activeAcceptablePct: 0, activeLatePct: 0, activeEarlyPct: 0, activeCompletedPct: 0, activePendingPct: 0,
          activeStrictCount: 0, activeEarlyCount: 0, activeLateCount: 0, activeCompletedCount: 0, activePendingCount: 0,
          activeStrictFormula: '0 ÷ 1 × 100', activeAcceptableFormula: '(0 + 0) ÷ 1 × 100',
          activeLateFormula: '0 ÷ 1 × 100', activeEarlyFormula: '0 ÷ 1 × 100',
          activeCompletedFormula: '0 ÷ 1 × 100', activePendingFormula: '0 ÷ 1 × 100',
          line1Cascading: emptyLine('Line 1'), line2Cascading: emptyLine('Line 2'), line3Cascading: emptyLine('Line 3')
        }
      };
    }

    // 3. Month scope: same rule as Plan vs Actual.
    // A PO belongs to the month of its FG DUE date. Lead times are still counted from the
    // actual cutting date (Cut +2 workdays = Sew target, Sew +3 workdays = FG target).
    // Only POs that have already been cut can be evaluated.
    const monthsAbbr = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dueMonthOf = (r: CascadingOrderRow): string => (r.order.dueDate || '').substring(0, 7);

    const monthFilteredRows = allCascadingRows.filter(row =>
      monthFilter === 'All' || dueMonthOf(row) === monthFilter
    );

    // Dates that matter for the stage being viewed (the cut date is never shown as a column)
    const viewDates = (row: CascadingOrderRow): string[] => {
      const d = cascadingViewStage === 'sewing'
        ? [row.sewTargetDate, row.sewActualDate]
        : cascadingViewStage === 'fg'
        ? [row.fgTargetDate, row.fgActualDate]
        : [row.sewTargetDate, row.sewActualDate, row.fgTargetDate, row.fgActualDate];
      return d.filter(Boolean) as string[];
    };
    const viewActualDates = (row: CascadingOrderRow): string[] => {
      const d = cascadingViewStage === 'sewing'
        ? [row.sewActualDate]
        : cascadingViewStage === 'fg'
        ? [row.fgActualDate]
        : [row.sewActualDate, row.fgActualDate];
      return d.filter(Boolean) as string[];
    };

    // "All Actuals": POs due in OTHER months whose actual sewing/FG happened inside this month.
    // Like Plan vs Actual they only add actual pills (labelled with their FG month), never
    // plan pills, never move the date range and are not counted in the KPIs.
    const extraRows: CascadingOrderRow[] = (actualScope === 'all-actuals' && monthFilter !== 'All')
      ? allCascadingRows
          .filter(row => dueMonthOf(row) !== monthFilter)
          .filter(row => viewActualDates(row).some(d => d.startsWith(monthFilter)))
          .map(row => {
            const dueRaw = row.order.dueDate ? row.order.dueDate.substring(0, 10) : '';
            let suffix = '';
            try {
              if (dueRaw) suffix = ` (${monthsAbbr[parseLocalDate(dueRaw).getMonth()]} FG)`;
            } catch {}
            return {
              ...row,
              orderNumber: `${row.orderNumber}${suffix}`,
              styleCode: `${row.styleCode}${suffix}`,
              isExtra: true
            };
          })
      : [];

    // 4. Build daily pipeline calendar matrix for the month based on calendarRangeMode
    let targetYear = new Date().getFullYear();
    let targetMonthIdx = new Date().getMonth();
    if (monthFilter !== 'All' && monthFilter.includes('-')) {
      const [y, m] = monthFilter.split('-').map(Number);
      targetYear = y;
      targetMonthIdx = m - 1;
    }

    const firstDay = new Date(targetYear, targetMonthIdx, 1);
    const lastDay = new Date(targetYear, targetMonthIdx + 1, 0);
    const monthStart = firstDay.getTime();
    const monthEnd = lastDay.getTime();

    let earliestTime = Infinity;
    let maxTime = -Infinity;

    // Pre-bucket items by date in O(M) instead of filtering per day
    const cutActualMap = new Map<string, CascadingOrderRow[]>();
    const sewTargetMap = new Map<string, CascadingOrderRow[]>();
    const sewActualMap = new Map<string, CascadingOrderRow[]>();
    const fgTargetMap = new Map<string, CascadingOrderRow[]>();
    const fgActualMap = new Map<string, CascadingOrderRow[]>();
    const extraSewActualMap = new Map<string, CascadingOrderRow[]>();
    const extraFgActualMap = new Map<string, CascadingOrderRow[]>();

    const pushMap = (m: Map<string, CascadingOrderRow[]>, k: string | null | undefined, row: CascadingOrderRow) => {
      if (!k) return;
      let arr = m.get(k);
      if (!arr) {
        arr = [];
        m.set(k, arr);
      }
      arr.push(row);
    };

    monthFilteredRows.forEach(row => {
      pushMap(cutActualMap, row.cutActualDate, row);
      pushMap(sewTargetMap, row.sewTargetDate, row);
      pushMap(sewActualMap, row.sewActualDate, row);
      pushMap(fgTargetMap, row.fgTargetDate, row);
      pushMap(fgActualMap, row.fgActualDate, row);
      viewDates(row).forEach(dStr => {
        try {
          const t = parseLocalDate(dStr).getTime();
          if (t < earliestTime) earliestTime = t;
          if (t <= monthEnd && t > maxTime) maxTime = t;
        } catch {}
      });
    });

    extraRows.forEach(row => {
      pushMap(extraSewActualMap, row.sewActualDate, row);
      pushMap(extraFgActualMap, row.fgActualDate, row);
    });

    const canStartEarly = monthFilter !== 'All' && earliestTime < monthStart;
    let minTime = monthStart;

    if (calendarRangeMode === 'strict-month') {
      minTime = monthStart;
      maxTime = monthEnd;
    } else if (calendarRangeMode === 'until-last-po') {
      minTime = canStartEarly ? earliestTime : monthStart;
      if (maxTime === -Infinity) {
        maxTime = monthEnd;
      } else if (maxTime < monthStart) {
        maxTime = monthStart; // always include the 1st
      }
    } else {
      // 'full-month-extended'
      minTime = canStartEarly ? earliestTime : monthStart;
      maxTime = monthEnd;
    }

    const dailyMatrix: CascadingDayItem[] = [];
    const curr = new Date(minTime);
    const endDate = new Date(maxTime);
    let safeguard = 120;

    while (curr <= endDate && safeguard > 0) {
      safeguard--;
      const dateStr = formatLocalDate(curr);
      const dayName = getIndonesianDayName(dateStr);
      const isSun = curr.getDay() === 0;
      const isWorking = !isSun && !offDaysSet.has(dateStr);
      const dayNum = curr.getDate();
      const monthAbbr = monthsAbbr[curr.getMonth()];
      const inSelectedMonth = monthFilter === 'All' || dateStr.startsWith(monthFilter);

      const cutActualItems = cutActualMap.get(dateStr) || [];
      const sewTargetItems = sewTargetMap.get(dateStr) || [];
      const baseSewAct = sewActualMap.get(dateStr) || [];
      const extraSewAct = inSelectedMonth ? (extraSewActualMap.get(dateStr) || []) : [];
      const sewActualItems = extraSewAct.length > 0 ? [...baseSewAct, ...extraSewAct] : baseSewAct;

      const fgTargetItems = fgTargetMap.get(dateStr) || [];
      const baseFgAct = fgActualMap.get(dateStr) || [];
      const extraFgAct = inSelectedMonth ? (extraFgActualMap.get(dateStr) || []) : [];
      const fgActualItems = extraFgAct.length > 0 ? [...baseFgAct, ...extraFgAct] : baseFgAct;

      dailyMatrix.push({
        dateStr,
        dayNum,
        dayName,
        monthAbbr,
        isWorkingDay: isWorking,
        cutActualItems,
        sewTargetItems,
        sewActualItems,
        fgTargetItems,
        fgActualItems
      });

      curr.setDate(curr.getDate() + 1);
    }

    // 5. Compute summary metrics & KPIs
    const evaluatedTotal = monthFilteredRows.length;
    const evaluatedQty = monthFilteredRows.reduce((acc, r) => acc + r.quantity, 0);


    // Sewing stage KPIs
    const sewCompleted = monthFilteredRows.filter(r => r.sewActualDate !== null);
    const sewEarly = sewCompleted.filter(r => r.sewStatus === 'early').length;
    const sewOntime = sewCompleted.filter(r => r.sewStatus === 'ontime').length;
    const sewLate = sewCompleted.filter(r => r.sewStatus === 'late').length;
    const sewPending = monthFilteredRows.filter(r => r.sewStatus === 'pending').length;
    const sewStrictPct = sewCompleted.length > 0 ? Math.round((sewOntime / sewCompleted.length) * 100) : 0;
    const sewAcceptablePct = sewCompleted.length > 0 ? Math.round(((sewOntime + sewEarly) / sewCompleted.length) * 100) : 0;
    const sewLatePct = sewCompleted.length > 0 ? Math.round((sewLate / sewCompleted.length) * 100) : 0;
    const sewEarlyPct = sewCompleted.length > 0 ? Math.round((sewEarly / sewCompleted.length) * 100) : 0;
    const sewCompletedPct = evaluatedTotal > 0 ? Math.round((sewCompleted.length / evaluatedTotal) * 100) : 0;
    const sewPendingPct = evaluatedTotal > 0 ? Math.round((sewPending / evaluatedTotal) * 100) : 0;

    // FG stage KPIs
    const fgCompleted = monthFilteredRows.filter(r => r.fgActualDate !== null);
    const fgEarly = fgCompleted.filter(r => r.fgStatus === 'early').length;
    const fgOntime = fgCompleted.filter(r => r.fgStatus === 'ontime').length;
    const fgLate = fgCompleted.filter(r => r.fgStatus === 'late').length;
    const fgPending = monthFilteredRows.filter(r => r.fgStatus === 'pending').length;
    const fgStrictPct = fgCompleted.length > 0 ? Math.round((fgOntime / fgCompleted.length) * 100) : 0;
    const fgAcceptablePct = fgCompleted.length > 0 ? Math.round(((fgOntime + fgEarly) / fgCompleted.length) * 100) : 0;
    const fgLatePct = fgCompleted.length > 0 ? Math.round((fgLate / fgCompleted.length) * 100) : 0;
    const fgEarlyPct = fgCompleted.length > 0 ? Math.round((fgEarly / fgCompleted.length) * 100) : 0;
    const fgCompletedPct = evaluatedTotal > 0 ? Math.round((fgCompleted.length / evaluatedTotal) * 100) : 0;
    const fgPendingPct = evaluatedTotal > 0 ? Math.round((fgPending / evaluatedTotal) * 100) : 0;

    // End-to-End Pipeline Throughput
    const e2eCompleted = monthFilteredRows.filter(r => r.totalFlowDays !== null);
    const e2eOnTarget = e2eCompleted.filter(r => r.totalFlowDays! <= 5).length;
    const e2eStrict = e2eCompleted.filter(r => r.totalFlowDays === 5).length;
    const e2eEarly = e2eCompleted.filter(r => r.totalFlowDays! < 5).length;
    const e2eLate = e2eCompleted.filter(r => r.totalFlowDays! > 5).length;
    const e2ePending = evaluatedTotal - e2eCompleted.length;
    const e2eEfficiencyPct = e2eCompleted.length > 0 ? Math.round((e2eOnTarget / e2eCompleted.length) * 100) : 0;
    const e2eStrictPct = e2eCompleted.length > 0 ? Math.round((e2eStrict / e2eCompleted.length) * 100) : 0;
    const e2eLatePct = e2eCompleted.length > 0 ? Math.round((e2eLate / e2eCompleted.length) * 100) : 0;
    const e2eEarlyPct = e2eCompleted.length > 0 ? Math.round((e2eEarly / e2eCompleted.length) * 100) : 0;
    const e2eCompletedPct = evaluatedTotal > 0 ? Math.round((e2eCompleted.length / evaluatedTotal) * 100) : 0;
    const e2ePendingPct = evaluatedTotal > 0 ? Math.round((e2ePending / evaluatedTotal) * 100) : 0;
    const avgFlowDays = e2eCompleted.length > 0
      ? (e2eCompleted.reduce((sum, r) => sum + r.totalFlowDays!, 0) / e2eCompleted.length).toFixed(1)
      : '0.0';

    // Active stage accuracy calculations (matching Plan vs Actual Accuracy Metrics format)
    const isSewing = cascadingViewStage === 'sewing';
    const isFG = cascadingViewStage === 'fg';

    const activeStrictPct = isSewing ? sewStrictPct : isFG ? fgStrictPct : e2eStrictPct;
    const activeAcceptablePct = isSewing ? sewAcceptablePct : isFG ? fgAcceptablePct : e2eEfficiencyPct;
    const activeLatePct = isSewing ? sewLatePct : isFG ? fgLatePct : e2eLatePct;
    const activeEarlyPct = isSewing ? sewEarlyPct : isFG ? fgEarlyPct : e2eEarlyPct;
    const activeCompletedPct = isSewing ? sewCompletedPct : isFG ? fgCompletedPct : e2eCompletedPct;
    const activePendingPct = isSewing ? sewPendingPct : isFG ? fgPendingPct : e2ePendingPct;

    const activeStrictCount = isSewing ? sewOntime : isFG ? fgOntime : e2eStrict;
    const activeEarlyCount = isSewing ? sewEarly : isFG ? fgEarly : e2eEarly;
    const activeLateCount = isSewing ? sewLate : isFG ? fgLate : e2eLate;
    const activeCompletedCount = isSewing ? sewCompleted.length : isFG ? fgCompleted.length : e2eCompleted.length;
    const activePendingCount = isSewing ? sewPending : isFG ? fgPending : e2ePending;

    const activeFormulaBase = Math.max(activeCompletedCount, 1);
    const activeEvaluatedBase = Math.max(evaluatedTotal, 1);

    const activeStrictFormula = `${activeStrictCount} ÷ ${activeFormulaBase} × 100`;
    const activeAcceptableFormula = `(${activeStrictCount} + ${activeEarlyCount}) ÷ ${activeFormulaBase} × 100`;
    const activeLateFormula = `${activeLateCount} ÷ ${activeFormulaBase} × 100`;
    const activeEarlyFormula = `${activeEarlyCount} ÷ ${activeFormulaBase} × 100`;
    const activeCompletedFormula = `${activeCompletedCount} ÷ ${activeEvaluatedBase} × 100`;
    const activePendingFormula = `${activePendingCount} ÷ ${activeEvaluatedBase} × 100`;

    // Line 1 vs Line 2 breakdown for cascading
    const getCascadingMetricsForLine = (lineName: string) => {
      const lineRows = monthFilteredRows.filter(r => (r.line || 'Line 2').toLowerCase() === lineName.toLowerCase());
      const totalEval = lineRows.length;
      let completedCount = 0;
      let earlyCount = 0;
      let ontimeCount = 0;
      let lateCount = 0;
      let pendingCount = 0;

      lineRows.forEach(r => {
        const status = isSewing ? r.sewStatus : isFG ? r.fgStatus : r.totalFlowStatus;
        const isDone = isSewing ? r.sewActualDate !== null : isFG ? r.fgActualDate !== null : r.totalFlowDays !== null;
        if (isDone) completedCount++;

        if (status === 'early') earlyCount++;
        else if (status === 'ontime') ontimeCount++;
        else if (status === 'late') lateCount++;
        else pendingCount++;
      });

      const base = Math.max(completedCount, 1);
      const strictAcc = Math.round((ontimeCount / base) * 100);
      const acceptableAcc = Math.round(((ontimeCount + earlyCount) / base) * 100);
      const lateR = Math.round((lateCount / base) * 100);
      const earlyR = Math.round((earlyCount / base) * 100);

      return {
        lineName,
        totalEval,
        completedCount,
        earlyCount,
        ontimeCount,
        lateCount,
        pendingCount,
        strictAccuracy: `${strictAcc}%`,
        acceptableAccuracy: `${acceptableAcc}%`,
        lateRate: `${lateR}%`,
        earlyRate: `${earlyR}%`
      };
    };

    // Line 1, Line 2 & Line 3 breakdown for cascading
    const line1Cascading = getCascadingMetricsForLine('Line 1');
    const line2Cascading = getCascadingMetricsForLine('Line 2');
    const line3Cascading = getCascadingMetricsForLine('Line 3');

    return {
      rows: monthFilteredRows,
      dailyMatrix,
      metrics: {
        evaluatedTotal,
        evaluatedQty,
        sewCompletedCount: sewCompleted.length,
        sewEarly,
        sewOntime,
        sewLate,
        sewPending,
        sewStrictPct,
        sewAcceptablePct,
        sewLatePct,
        sewEarlyPct,
        sewCompletedPct,
        sewPendingPct,
        fgCompletedCount: fgCompleted.length,
        fgEarly,
        fgOntime,
        fgLate,
        fgPending,
        fgStrictPct,
        fgAcceptablePct,
        fgLatePct,
        fgEarlyPct,
        fgCompletedPct,
        fgPendingPct,
        e2eCompletedCount: e2eCompleted.length,
        e2eOnTarget,
        e2eStrict,
        e2eEarly,
        e2eLate,
        e2ePending,
        e2eEfficiencyPct,
        e2eStrictPct,
        e2eLatePct,
        e2eEarlyPct,
        e2eCompletedPct,
        e2ePendingPct,
        avgFlowDays,
        // Active view accuracy metrics
        activeStrictPct,
        activeAcceptablePct,
        activeLatePct,
        activeEarlyPct,
        activeCompletedPct,
        activePendingPct,
        activeStrictCount,
        activeEarlyCount,
        activeLateCount,
        activeCompletedCount,
        activePendingCount,
        activeStrictFormula,
        activeAcceptableFormula,
        activeLateFormula,
        activeEarlyFormula,
        activeCompletedFormula,
        activePendingFormula,
        // Line comparisons
        line1Cascading,
        line2Cascading,
        line3Cascading
      }
    };
  }, [activeSubmenu, allCascadingRows, monthFilter, offDaysSet, calendarRangeMode, actualScope, cascadingViewStage]);

  // Evaluated rows filtered by search and status filter
  const filteredCascadingRows = useMemo(() => {
    return cascadingReportData.rows.filter(r => {
      if (cascadingStatusFilter !== 'all') {
        if (cascadingViewStage === 'sewing') {
          if (r.sewStatus !== cascadingStatusFilter) return false;
        } else if (cascadingViewStage === 'fg') {
          if (r.fgStatus !== cascadingStatusFilter) return false;
        } else {
          if (cascadingStatusFilter === 'early' && r.sewStatus !== 'early' && r.fgStatus !== 'early') return false;
          if (cascadingStatusFilter === 'ontime' && r.sewStatus !== 'ontime' && r.fgStatus !== 'ontime') return false;
          if (cascadingStatusFilter === 'late' && r.sewStatus !== 'late' && r.fgStatus !== 'late') return false;
        }
      }
      if (cascadingSearch.trim()) {
        const q = cascadingSearch.trim().toLowerCase();
        const mPO = r.orderNumber.toLowerCase().includes(q);
        const mStyle = r.styleCode.toLowerCase().includes(q);
        const mLine = r.line.toLowerCase().includes(q);
        if (!mPO && !mStyle && !mLine) return false;
      }
      return true;
    });
  }, [cascadingReportData.rows, cascadingStatusFilter, cascadingSearch, cascadingViewStage]);

  // Daily matrix filtered if active-days-only is enabled
  const displayedDailyMatrix = useMemo(() => {
    if (!filterActiveDaysOnly) return cascadingReportData.dailyMatrix;
    return cascadingReportData.dailyMatrix.filter(day => {
      const isSewing = cascadingViewStage === 'sewing';
      const isFG = cascadingViewStage === 'fg';
      const planned = isSewing ? day.sewTargetItems : isFG ? day.fgTargetItems : [...day.sewTargetItems, ...day.fgTargetItems];
      const actual = isSewing ? day.sewActualItems : isFG ? day.fgActualItems : [...day.sewActualItems, ...day.fgActualItems];
      return planned.length > 0 || actual.length > 0;
    });
  }, [cascadingReportData.dailyMatrix, filterActiveDaysOnly, cascadingViewStage]);

  // Export Cascading Excel handler
  const handleExportCascadingExcel = () => {
    const exportRows: CascadingLeadTimeExportRow[] = filteredCascadingRows.map(row => {
      let sewStatusText = 'Pending / In Progress';
      if (row.sewStatus === 'early') sewStatusText = `Early (+${row.sewVarianceDays} workdays)`;
      else if (row.sewStatus === 'ontime') sewStatusText = 'On-Time (2 workdays)';
      else if (row.sewStatus === 'late') sewStatusText = `Late (${row.sewVarianceDays} workdays)`;

      let fgStatusText = 'Pending / In Progress';
      if (row.fgStatus === 'early') fgStatusText = `Early (+${row.fgVarianceDays} workdays)`;
      else if (row.fgStatus === 'ontime') fgStatusText = 'On-Time (3 workdays)';
      else if (row.fgStatus === 'late') fgStatusText = `Late (${row.fgVarianceDays} workdays)`;

      return {
        orderNumber: row.orderNumber,
        styleCode: row.styleCode,
        line: row.line,
        quantity: row.quantity,
        cutActualDate: row.cutActualDate,
        sewTargetDate: row.sewTargetDate,
        sewActualDate: row.sewActualDate,
        sewStatusText,
        fgTargetDate: row.fgTargetDate,
        fgActualDate: row.fgActualDate,
        fgStatusText,
        totalFlowDays: row.totalFlowDays
      };
    });

    exportCascadingLeadTimeReport(exportRows, monthFilter, lineFilter, cascadingViewStage);
  };

  // Dedicated Analysis Excel export handler (distinct from Schedule's calendar export)
  const handleExportAnalysisExcel = () => {
    const dailyRows = reportData.map(day => ({
      dateStr: day.dateStr,
      dayName: day.dayName,
      plannedLabels: day.plannedItems.map(p => p.delayedNextMonth ? `${p.label} (Delayed Next Month)` : p.label),
      actualItems: day.actualItems.map(a => {
        const stages = stageDatesByOrderId.get(a.order.id) ?? calculateStageDueDates(a.order.dueDate, offDays, ovtDays);
        const targetDate =
          stageFilter === 'cutting'
            ? (a.order.cuttingDueDate || stages.cuttingDueDate)
            : stageFilter === 'sewing'
            ? (a.order.sewingDueDate || stages.sewingDueDate)
            : a.order.dueDate;
        const targetDateLabel = formatFriendlyDateStr(targetDate || '');
        const isUnplannedOrder = a.order?.isUnplanned || a.delayStatus === 'unplanned';
        const diff = a.daysDiff ?? 0;
        let statusText = 'ON TIME';
        if (isUnplannedOrder) {
          statusText = 'UNPLANNED';
        } else if (a.delayStatus === 'early') {
          statusText = `EARLY (-${diff !== 0 ? Math.abs(diff) : 1})`;
        } else if (a.delayStatus === 'late') {
          statusText = `LATE (+${diff !== 0 ? Math.abs(diff) : 1})`;
        }
        return {
          label: a.isComplete ? a.label : `${a.label} (started)`,
          planQty: a.order.quantity || 0,
          actualQty: a.order.completedQty || 0,
          targetDateLabel,
          statusText,
          isExtra: a.isExtra,
        };
      }),
    }));

    const seenOrderIds = new Map<string, {
      orderNumber: string;
      styleCode: string;
      line: string;
      quantity: number;
      completedQty: number;
      planDate: string;
      actualDate: string;
      status: string;
      scopeType: string;
    }>();

    reportData.forEach(day => {
      day.plannedItems.forEach(p => {
        const stages = stageDatesByOrderId.get(p.order.id) ?? calculateStageDueDates(p.order.dueDate, offDays, ovtDays);
        const planDate =
          stageFilter === 'cutting'
            ? (p.order.cuttingDueDate?.split('T')[0] || stages.cuttingDueDate || '')
            : stageFilter === 'sewing'
            ? (p.order.sewingDueDate?.split('T')[0] || stages.sewingDueDate || '')
            : (p.order.dueDate?.split('T')[0] || '');
        const actDate =
          stageFilter === 'cutting'
            ? (p.order.actualCuttingStart?.split('T')[0] || '')
            : stageFilter === 'sewing'
            ? (p.order.actualSewingStart?.split('T')[0] || '')
            : (p.order.actualFGFinishDate?.split('T')[0] || '');

        if (!seenOrderIds.has(p.order.id)) {
          seenOrderIds.set(p.order.id, {
            orderNumber: toUpperCase(p.order.orderNumber || p.order.id),
            styleCode: toUpperCase(p.order.styleCode || ''),
            line: p.order.line || 'Line 2',
            quantity: p.order.quantity || 0,
            completedQty: p.order.completedQty || 0,
            planDate,
            actualDate: actDate,
            status: p.delayedNextMonth ? 'Delayed Next Month' : (actDate ? (actDate === planDate ? 'ON TIME' : actDate < planDate ? 'EARLY' : 'LATE') : 'NO INPUT'),
            scopeType: 'Planned in Period',
          });
        }
      });

      day.actualItems.forEach(a => {
        const stages = stageDatesByOrderId.get(a.order.id) ?? calculateStageDueDates(a.order.dueDate, offDays, ovtDays);
        const planDate =
          stageFilter === 'cutting'
            ? (a.order.cuttingDueDate?.split('T')[0] || stages.cuttingDueDate || '')
            : stageFilter === 'sewing'
            ? (a.order.sewingDueDate?.split('T')[0] || stages.sewingDueDate || '')
            : (a.order.dueDate?.split('T')[0] || '');
        const statusText =
          a.order?.isUnplanned || a.delayStatus === 'unplanned'
            ? 'UNPLANNED'
            : a.delayStatus === 'early'
            ? `EARLY (-${a.daysDiff !== 0 ? Math.abs(a.daysDiff) : 1})`
            : a.delayStatus === 'late'
            ? `LATE (+${a.daysDiff !== 0 ? Math.abs(a.daysDiff) : 1})`
            : 'ON TIME';

        seenOrderIds.set(a.order.id, {
          orderNumber: toUpperCase(a.order.orderNumber || a.order.id),
          styleCode: toUpperCase(a.order.styleCode || ''),
          line: a.order.line || 'Line 2',
          quantity: a.order.quantity || 0,
          completedQty: a.order.completedQty || 0,
          planDate,
          actualDate: day.dateStr,
          status: statusText,
          scopeType: a.isExtra ? 'Carryover / Cross-Month' : 'Planned in Period',
        });
      });
    });

    exportAnalysisReportToExcel({
      boardName: activeBoardName,
      monthFilter,
      lineFilter,
      stageFilter,
      calendarRangeMode,
      actualScope,
      overallRemarks,
      dailyRows,
      metrics,
      lineComparison: [lineComparison.line1, lineComparison.line2, lineComparison.line3],
      fgQtyStats,
      missedModels: missedModels.map(m => ({
        model: m.model,
        styleCode: toUpperCase(m.order.styleCode || ''),
        line: m.order.line || 'Line 2',
        plannedDate: m.plannedDate,
        reason: m.reason,
      })),
      unplannedModels: unplannedModels.map(u => ({
        model: u.model,
        styleCode: toUpperCase(u.order.styleCode || ''),
        line: u.order.line || 'Line 2',
        actualDate: u.actualDate,
        note: u.note,
      })),
      orderDetails: Array.from(seenOrderIds.values()),
    });
  };

  // Status badge renderer for Cascading Matrix matching standardized app colors:
  // Early = Purple, On-Time = Green, Late = Red
  const renderCascadingStatusPill = (
    status: 'early' | 'ontime' | 'late' | 'pending', 
    varianceDays: number | null,
    targetDaysLabel: string = ''
  ) => {
    if (status === 'early') {
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-black border bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800 tracking-tight whitespace-nowrap">
          Early (+{varianceDays}d)
        </span>
      );
    }
    if (status === 'ontime') {
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-black border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 tracking-tight whitespace-nowrap">
          On-Time {targetDaysLabel ? `(${targetDaysLabel})` : ''}
        </span>
      );
    }
    if (status === 'late') {
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-black border bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 tracking-tight whitespace-nowrap">
          Late ({varianceDays}d)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-bold border bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 tracking-tight whitespace-nowrap">
        In Progress
      </span>
    );
  };

  // Check if an order is already completed on a specific stage
  const isOrderDoneOnStage = (order: ProductionOrder | undefined, stage: string): boolean => {
    if (!order) return false;
    const statusLower = (order.status || '').toLowerCase();
    const isAllComplete = (order.completedQty || 0) >= (order.quantity || 0) ||
      statusLower.includes('done') ||
      statusLower.includes('complete') ||
      statusLower.includes('finish');

    if (isAllComplete) return true;

    const s = stage.toLowerCase();
    if (s.includes('cut')) {
      return Boolean(
        order.actualCuttingStart ||
        order.actualSewingStart ||
        order.actualFGFinishDate ||
        statusLower.includes('sew') ||
        statusLower.includes('fg') ||
        statusLower.includes('finish')
      );
    }

    if (s.includes('sew')) {
      return Boolean(
        order.actualSewingStart ||
        order.actualFGFinishDate ||
        statusLower.includes('fg') ||
        statusLower.includes('finish')
      );
    }

    if (s.includes('fg') || s.includes('finish') || s.includes('good')) {
      return Boolean(
        order.actualFGFinishDate ||
        isAllComplete
      );
    }

    return false;
  };

  // Helper to resolve counterpart (plan or actual) date & status for any order
  const getOrderCounterpartInfo = (
    order: ProductionOrder | undefined,
    sourceType: 'plan' | 'actual',
    tableContext: 'production' | 'cascading'
  ) => {
    if (!order) return null;

    if (tableContext === 'production') {
      const stages = stageDatesByOrderId.get(order.id) ?? calculateStageDueDates(order.dueDate, offDays, ovtDays);
      let planDate: string | null = null;
      let actDate: string | null = null;

      if (stageFilter === 'cutting') {
        planDate = order.cuttingDueDate ? order.cuttingDueDate.split('T')[0] : (stages.cuttingDueDate || null);
        actDate = order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null;
      } else if (stageFilter === 'sewing') {
        planDate = order.sewingDueDate ? order.sewingDueDate.split('T')[0] : (stages.sewingDueDate || null);
        actDate = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
      } else {
        planDate = order.dueDate ? order.dueDate.split('T')[0] : null;
        actDate = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;
      }

      if (sourceType === 'plan') {
        if (actDate) {
          return {
            label: 'Actual Output',
            dateStr: formatFriendlyDateStr(actDate),
            rawDate: actDate,
            hasCounterpart: true,
            icon: '📍'
          };
        }
        if (isCantDeliver(order) || order.isMissed) {
          return {
            label: 'Actual Output',
            dateStr: 'Missed',
            extra: order.missedReason || 'Cannot deliver',
            hasCounterpart: false,
            icon: '⚠️'
          };
        }
        return {
          label: 'Actual Output',
          dateStr: 'In Progress',
          extra: 'Not yet completed',
          hasCounterpart: false,
          icon: '⏳'
        };
      } else {
        // sourceType === 'actual'
        if (order.isUnplanned || !planDate) {
          return {
            label: 'Planned Model',
            dateStr: 'Unplanned Order',
            extra: 'No scheduled plan date',
            hasCounterpart: false,
            icon: '✨'
          };
        }
        return {
          label: 'Planned Model',
          dateStr: formatFriendlyDateStr(planDate),
          rawDate: planDate,
          hasCounterpart: true,
          icon: '📅'
        };
      }
    } else {
      // tableContext === 'cascading'
      const cascadingRow = cascadingReportData.rows.find(r => r.orderNumber === order.orderNumber);
      
      let targetDate: string | null = null;
      let actualDate: string | null = null;
      let status: string = 'pending';

      if (cascadingRow) {
        if (cascadingViewStage === 'sewing') {
          targetDate = cascadingRow.sewTargetDate;
          actualDate = cascadingRow.sewActualDate;
          status = cascadingRow.sewStatus;
        } else if (cascadingViewStage === 'fg') {
          targetDate = cascadingRow.fgTargetDate;
          actualDate = cascadingRow.fgActualDate;
          status = cascadingRow.fgStatus;
        } else {
          targetDate = cascadingRow.fgTargetDate || cascadingRow.sewTargetDate;
          actualDate = cascadingRow.fgActualDate || cascadingRow.sewActualDate;
          status = cascadingRow.fgStatus !== 'pending' ? cascadingRow.fgStatus : cascadingRow.sewStatus;
        }
      } else {
        if (cascadingViewStage === 'sewing') {
          actualDate = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
          if (order.actualCuttingStart) {
            targetDate = getBusinessDaysAfter(order.actualCuttingStart.split('T')[0], 2, offDays, ovtDays);
          }
        } else {
          actualDate = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;
          const sewDate = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
          if (sewDate) {
            targetDate = getBusinessDaysAfter(sewDate, 3, offDays, ovtDays);
          }
        }
      }

      if (sourceType === 'plan') {
        if (actualDate) {
          return {
            label: 'Actual Output',
            dateStr: formatFriendlyDateStr(actualDate),
            rawDate: actualDate,
            hasCounterpart: true,
            icon: '📍'
          };
        }
        return {
          label: 'Actual Output',
          dateStr: status === 'late' ? 'Late / In Progress' : 'In Progress',
          extra: 'Not yet completed',
          hasCounterpart: false,
          icon: '⏳'
        };
      } else {
        // sourceType === 'actual'
        if (targetDate) {
          return {
            label: 'Target Plan',
            dateStr: formatFriendlyDateStr(targetDate),
            rawDate: targetDate,
            hasCounterpart: true,
            icon: '🎯'
          };
        }
        return {
          label: 'Target Plan',
          dateStr: 'Unscheduled',
          extra: 'No origin cut date',
          hasCounterpart: false,
          icon: '✨'
        };
      }
    }
  };

  // Measure positions of planned pill and actual pill when hovering an order
  useEffect(() => {
    if (!hoveredPillMeta) {
      setConnectionLineCoords(null);
      setHoveredPillTooltip(null);
      return;
    }

    const { orderNumber, sourceType, tableContext, order } = hoveredPillMeta;
    const container = tableContext === 'cascading'
      ? cascadingMatrixTableContainerRef.current
      : productionTableContainerRef.current;

    if (!container) return;

    const updatePosition = () => {
      const containerRect = container.getBoundingClientRect();
      const pills = container.querySelectorAll<HTMLElement>('[data-order-number]');
      let sourceEl: HTMLElement | null = null;
      let counterpartEl: HTMLElement | null = null;

      const counterpartType = sourceType === 'plan' ? 'actual' : 'plan';

      pills.forEach(el => {
        if (el.dataset.orderNumber === orderNumber) {
          if (el.dataset.pillType === sourceType && !sourceEl) sourceEl = el;
          if (el.dataset.pillType === counterpartType && !counterpartEl) counterpartEl = el;
        }
      });

      if (!sourceEl) {
        setConnectionLineCoords(null);
        setHoveredPillTooltip(null);
        return;
      }

      const sourceRect = sourceEl.getBoundingClientRect();
      const sourceCenterX = sourceRect.left - containerRect.left + sourceRect.width / 2;
      const sourceTop = sourceRect.top - containerRect.top;

      const info = getOrderCounterpartInfo(order, sourceType, tableContext);

      if (counterpartEl) {
        const counterpartRect = counterpartEl.getBoundingClientRect();
        const verticalDist = Math.abs(sourceRect.top - counterpartRect.top);
        const isTooFar = verticalDist > 550;

        // Plan pill is in left column, Actual pill is in right column
        const planRect = sourceType === 'plan' ? sourceRect : counterpartRect;
        const actRect = sourceType === 'actual' ? sourceRect : counterpartRect;

        const x1 = planRect.right - containerRect.left;
        const y1 = planRect.top - containerRect.top + planRect.height / 2;
        const x2 = actRect.left - containerRect.left;
        const y2 = actRect.top - containerRect.top + actRect.height / 2;

        setConnectionLineCoords({ x1, y1, x2, y2 });

        if (isTooFar && info) {
          const direction = counterpartRect.top > sourceRect.top ? 'further down' : 'further up';
          setHoveredPillTooltip({
            orderNumber,
            sourceType,
            label: info.label,
            dateStr: info.dateStr,
            extra: `Row is ${direction}`,
            icon: info.icon,
            x: sourceCenterX,
            y: sourceTop
          });
        } else {
          setHoveredPillTooltip(null);
        }
      } else {
        // Counterpart is NOT present in current filter/view!
        setConnectionLineCoords(null);
        if (info) {
          setHoveredPillTooltip({
            orderNumber,
            sourceType,
            label: info.label,
            dateStr: info.dateStr,
            extra: info.extra || 'Outside current filter',
            icon: info.icon,
            x: sourceCenterX,
            y: sourceTop
          });
        }
      }
    };

    updatePosition();

    const handleUpdate = () => updatePosition();
    window.addEventListener('resize', handleUpdate);
    window.addEventListener('scroll', handleUpdate, true);
    container.addEventListener('scroll', handleUpdate);

    return () => {
      window.removeEventListener('resize', handleUpdate);
      window.removeEventListener('scroll', handleUpdate, true);
      container.removeEventListener('scroll', handleUpdate);
    };
  }, [hoveredPillMeta]);

  // Export functions
  const handleExportPNG = async (sizeOverride?: ExportSizeOption) => {
    const targetSize = sizeOverride || exportSize;
    if (sizeOverride && sizeOverride !== exportSize) {
      setExportSize(sizeOverride);
    }
    setIsExporting(true);
    setExportProgress(`Rendering ${targetSize === '16:9' ? '16:9 Widescreen' : 'Digital'} PNG...`);
    try {
      await new Promise(resolve => setTimeout(resolve, 350));
      if (!reportRef.current) return;
      const element = reportRef.current;
      const captureWidth = Math.max(element.scrollWidth, element.offsetWidth);
      const captureHeight = Math.max(element.scrollHeight, element.offsetHeight);

      const dataUrl = await toPng(element, {
        quality: 0.98,
        backgroundColor: theme === 'dark-slate' ? '#0b0f19' : '#ffffff',
        pixelRatio: 2,
        width: captureWidth,
        height: captureHeight,
        style: {
          width: `${captureWidth}px`,
          height: `${captureHeight}px`,
          maxWidth: 'none',
          maxHeight: 'none',
          boxShadow: 'none',
          margin: '0 auto',
          transform: 'none',
          boxSizing: 'border-box'
        }
      });
      const link = document.createElement('a');
      const stageName = activeSubmenu === 'cascading_lead_time'
        ? (cascadingViewStage === 'sewing' ? 'CASCADING_SEWING' : cascadingViewStage === 'fg' ? 'CASCADING_FG' : 'CASCADING_LEAD_TIME')
        : stageFilter.toUpperCase();
      link.download = `ISA_Analysis_${targetSize === '16:9' ? '16x9_' : ''}${stageName}_${monthFilter}_${lineFilter.replace(' ', '_')}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error(err);
      alert('Error generating image');
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  const handleExportJPEG = async (sizeOverride?: ExportSizeOption) => {
    const targetSize = sizeOverride || exportSize;
    if (sizeOverride && sizeOverride !== exportSize) {
      setExportSize(sizeOverride);
    }
    setIsExporting(true);
    setExportProgress(`Generating ${targetSize === '16:9' ? '16:9 Widescreen' : 'Printable'} JPEG...`);
    try {
      await new Promise(resolve => setTimeout(resolve, 350));
      if (!reportRef.current) return;
      const element = reportRef.current;
      const captureWidth = Math.max(element.scrollWidth, element.offsetWidth);
      const captureHeight = Math.max(element.scrollHeight, element.offsetHeight);

      const dataUrl = await toJpeg(element, {
        quality: 0.98,
        backgroundColor: theme === 'dark-slate' ? '#0b0f19' : '#ffffff',
        pixelRatio: 2,
        width: captureWidth,
        height: captureHeight,
        style: {
          width: `${captureWidth}px`,
          height: `${captureHeight}px`,
          maxWidth: 'none',
          maxHeight: 'none',
          boxShadow: 'none',
          margin: '0 auto',
          transform: 'none',
          boxSizing: 'border-box'
        }
      });
      const link = document.createElement('a');
      const stageName = activeSubmenu === 'cascading_lead_time'
        ? (cascadingViewStage === 'sewing' ? 'CASCADING_SEWING' : cascadingViewStage === 'fg' ? 'CASCADING_FG' : 'CASCADING_LEAD_TIME')
        : stageFilter.toUpperCase();
      link.download = `ISA_Analysis_${targetSize === '16:9' ? '16x9_' : ''}${stageName}_${monthFilter}_${lineFilter.replace(' ', '_')}.jpg`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error(err);
      alert('Error generating JPEG');
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  const handleExportPDF = async (sizeOverride?: ExportSizeOption) => {
    const targetSize = sizeOverride || exportSize;
    if (sizeOverride && sizeOverride !== exportSize) {
      setExportSize(sizeOverride);
    }
    setIsExporting(true);
    setExportProgress(`Bundling ${targetSize === '16:9' ? '16:9 Widescreen' : 'Vector'} PDF...`);
    try {
      await new Promise(resolve => setTimeout(resolve, 350));
      if (!reportRef.current) return;
      const element = reportRef.current;
      const captureWidth = Math.max(element.scrollWidth, element.offsetWidth);
      const captureHeight = Math.max(element.scrollHeight, element.offsetHeight);

      const dataUrl = await toJpeg(element, {
        quality: 0.98,
        backgroundColor: theme === 'dark-slate' ? '#0b0f19' : '#ffffff',
        pixelRatio: 2,
        width: captureWidth,
        height: captureHeight,
        style: {
          width: `${captureWidth}px`,
          height: `${captureHeight}px`,
          maxWidth: 'none',
          maxHeight: 'none',
          boxShadow: 'none',
          margin: '0 auto',
          transform: 'none',
          boxSizing: 'border-box'
        }
      });

      let pdfWidth = 210; // A4 width mm
      let pdfHeight = (captureHeight * pdfWidth) / captureWidth;
      let orientation: 'landscape' | 'portrait' = captureWidth > captureHeight ? 'landscape' : 'portrait';

      if (targetSize === '16:9') {
        pdfWidth = 297; // mm landscape width
        pdfHeight = (297 * 9) / 16; // 167.0625 mm height for true 16:9 aspect ratio
        orientation = 'landscape';
      }

      const pdf = new jsPDF({
        orientation: orientation,
        unit: 'mm',
        format: targetSize === '16:9' ? [pdfWidth, pdfHeight] : (pdfHeight > 297 ? [pdfWidth, pdfHeight] : 'a4')
      });
      pdf.addImage(dataUrl, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
      const stageName = activeSubmenu === 'cascading_lead_time'
        ? (cascadingViewStage === 'sewing' ? 'CASCADING_SEWING' : cascadingViewStage === 'fg' ? 'CASCADING_FG' : 'CASCADING_LEAD_TIME')
        : stageFilter.toUpperCase();
      pdf.save(`ISA_Analysis_${targetSize === '16:9' ? '16x9_' : ''}${stageName}_${monthFilter}_${lineFilter.replace(' ', '_')}.pdf`);
    } catch (err) {
      console.error(err);
      alert('Error generating PDF');
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  useEscapeKey(onClose, Boolean(isOpen && !isEmbedded));

  if (!isOpen && !isEmbedded) return null;

  const renderContent = (
    <div
      className={`w-full flex flex-col rounded-3xl overflow-hidden border transition-all ${
        isEmbedded ? '' : 'max-w-7xl w-full shadow-2xl max-h-[94vh]'
      } ${
        theme === 'dark-slate' 
          ? 'bg-slate-900 border-slate-750/85 text-white' 
          : 'bg-white border-slate-200 text-slate-900 shadow-sm'
      }`}
      onClick={!isEmbedded ? (e) => e.stopPropagation() : undefined}
    >
      
      {/* Unified Top Bar: Sub-Menu Tabs on Left | Summary, Display Options & Exports on Right */}
      <div className={`px-4 sm:px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2.5 shrink-0 ${
        theme === 'dark-slate' ? 'bg-slate-950 border-slate-800/80 text-white' : 'bg-white border-slate-200 text-slate-900'
      }`}>
        <div className="flex items-center flex-wrap gap-2">
          {!isEmbedded && (
            <div className="flex items-center space-x-2 pr-1">
              <span className={`p-1.5 rounded-lg ${theme === 'dark-slate' ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20' : 'bg-indigo-50 text-indigo-600 border border-indigo-100'}`}>
                <TrendingUp className="w-4 h-4" />
              </span>
              <span className="text-xs font-black uppercase tracking-tight">Analysis</span>
            </div>
          )}

          <div className={`flex items-center p-1 rounded-xl gap-1 ${
            theme === 'dark-slate' ? 'bg-slate-900 border border-slate-800' : 'bg-slate-100'
          }`}>
            <button
              type="button"
              onClick={() => handleSelectSubmenu('plan_vs_actual')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all flex items-center space-x-1.5 cursor-pointer ${
                activeSubmenu === 'plan_vs_actual'
                  ? 'bg-indigo-600 text-white shadow-3xs'
                  : theme === 'dark-slate'
                    ? 'text-slate-400 hover:text-white hover:bg-slate-800/80'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Plan vs Actual</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectSubmenu('cascading_lead_time')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all flex items-center space-x-1.5 cursor-pointer ${
                activeSubmenu === 'cascading_lead_time'
                  ? 'bg-indigo-600 text-white shadow-3xs'
                  : theme === 'dark-slate'
                    ? 'text-slate-400 hover:text-white hover:bg-slate-800/80'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Cascading Lead Time</span>
              <span className={`hidden sm:inline text-[9px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                activeSubmenu === 'cascading_lead_time'
                  ? 'bg-white/20 text-white'
                  : 'bg-purple-500/15 text-purple-600 dark:text-purple-300'
              }`}>
                +2d/+3d
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowKpiSummary(prev => !prev)}
            className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wide border transition-all cursor-pointer ${
              showKpiSummary
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/30'
                : theme === 'dark-slate'
                  ? 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
            title="Show or hide top 5 KPI summary cards"
          >
            <span>
              {showKpiSummary
                ? 'Hide KPIs'
                : `KPIs (${activeSubmenu === 'cascading_lead_time' ? `${cascadingReportData.metrics.activeAcceptablePct}%` : metrics.acceptableAccuracy})`}
            </span>
            {showKpiSummary ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>

          <button
            type="button"
            onClick={() => setShowAdvancedControls(prev => !prev)}
            className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wide border transition-all cursor-pointer ${
              showAdvancedControls
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/30'
                : theme === 'dark-slate'
                  ? 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
            title="Show or hide Scope Range, Actual Row Scope, Theme & Export Size options"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Options</span>
            {showAdvancedControls ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>

        {/* Right: Export Actions */}
        <div className="flex items-center flex-wrap gap-1.5">
          <div className={`p-0.5 rounded-xl border flex items-center gap-1 shadow-3xs ${
            theme === 'dark-slate' ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200/90'
          }`}>
            <button
              type="button"
              onClick={() => handleExportPNG()}
              disabled={isExporting}
              className="px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all flex items-center space-x-1 cursor-pointer hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40"
              title="Export as PNG Image"
            >
              <Image className="w-3 h-3 text-sky-500" />
              <span>PNG</span>
            </button>

            <div className="relative group">
              <button
                type="button"
                onClick={() => handleExportJPEG()}
                disabled={isExporting}
                className="px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all flex items-center space-x-1 cursor-pointer hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                title="Export as JPG Image"
              >
                <Image className="w-3 h-3 text-amber-500" />
                <span>JPG{exportSize === '16:9' ? ' (16:9)' : ''}</span>
              </button>
              <div className="hidden group-hover:flex absolute right-0 top-full mt-1 bg-slate-900 border border-slate-750 rounded-xl shadow-2xl p-1.5 z-50 flex-col min-w-[140px] animate-in fade-in zoom-in-95">
                <button
                  type="button"
                  onClick={() => handleExportJPEG('standard')}
                  disabled={isExporting}
                  className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg text-left flex items-center justify-between cursor-pointer disabled:opacity-40"
                >
                  <span>Standard JPG</span>
                  {exportSize === 'standard' && <Check className="w-3 h-3 text-emerald-400" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleExportJPEG('16:9')}
                  disabled={isExporting}
                  className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg text-left flex items-center justify-between cursor-pointer disabled:opacity-40"
                >
                  <span className="flex items-center space-x-1 text-indigo-300">
                    <Monitor className="w-3 h-3" />
                    <span>16:9 Size JPG</span>
                  </span>
                  {exportSize === '16:9' && <Check className="w-3 h-3 text-emerald-400" />}
                </button>
              </div>
            </div>

            <div className="relative group">
              <button
                type="button"
                onClick={() => handleExportPDF()}
                disabled={isExporting}
                className="px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all flex items-center space-x-1 cursor-pointer hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                title="Export as PDF Document"
              >
                <FileText className="w-3 h-3 text-rose-500" />
                <span>PDF{exportSize === '16:9' ? ' (16:9)' : ''}</span>
              </button>
              <div className="hidden group-hover:flex absolute right-0 top-full mt-1 bg-slate-900 border border-slate-750 rounded-xl shadow-2xl p-1.5 z-50 flex-col min-w-[140px] animate-in fade-in zoom-in-95">
                <button
                  type="button"
                  onClick={() => handleExportPDF('standard')}
                  disabled={isExporting}
                  className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg text-left flex items-center justify-between cursor-pointer disabled:opacity-40"
                >
                  <span>Standard PDF</span>
                  {exportSize === 'standard' && <Check className="w-3 h-3 text-emerald-400" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleExportPDF('16:9')}
                  disabled={isExporting}
                  className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg text-left flex items-center justify-between cursor-pointer disabled:opacity-40"
                >
                  <span className="flex items-center space-x-1 text-indigo-300">
                    <Monitor className="w-3 h-3" />
                    <span>16:9 Size PDF</span>
                  </span>
                  {exportSize === '16:9' && <Check className="w-3 h-3 text-emerald-400" />}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (activeSubmenu === 'cascading_lead_time') {
                  handleExportCascadingExcel();
                } else {
                  handleExportAnalysisExcel();
                }
              }}
              className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[10px] font-black transition-all flex items-center space-x-1 shadow-xs cursor-pointer"
              title="Export data to Excel Spreadsheet"
            >
              <Download className="w-3 h-3" />
              <span>Excel</span>
            </button>
          </div>

          {!isEmbedded && (
            <button
              type="button"
              onClick={onClose}
              className={`p-1.5 rounded-xl transition-all cursor-pointer ${
                theme === 'dark-slate' ? 'text-slate-400 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-800' : 'text-slate-500 hover:text-slate-800 bg-white hover:bg-slate-100 border border-slate-200 shadow-3xs'
              }`}
              title="Close Report Modal"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Compact Inline Filter Row + Collapsible Secondary Options */}
      <div className={`px-4 sm:px-5 py-2.5 border-b transition-colors shrink-0 ${
        theme === 'dark-slate' ? 'bg-slate-900/90 border-slate-800/80 text-white' : 'bg-slate-50/90 border-slate-200/90 text-slate-800'
      }`}>
        <div className="flex flex-wrap items-center gap-2.5">
          {/* 1. Month Picker */}
          <YearMonthPicker
            value={monthFilter}
            onChange={setMonthFilter}
            availableMonths={availableMonths}
            variant="dropdown"
            theme={theme}
            className="h-8.5"
            triggerClassName="h-8.5 px-3 py-0 rounded-xl text-xs"
          />

          {/* 2. Production Line */}
          <select
            value={lineFilter}
            onChange={(e) => setLineFilter(e.target.value)}
            className={`h-8.5 px-3 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 cursor-pointer border transition-all ${
              theme === 'dark-slate' 
                ? 'bg-slate-950 text-white border-slate-800 hover:border-slate-700' 
                : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300 shadow-3xs'
            }`}
          >
            <option value="All">All Lines</option>
            <option value="Line 1">Line 1 Only</option>
            <option value="Line 2">Line 2 Only</option>
            <option value="Line 3">Line 3 Only</option>
          </select>

          {/* 2b. Buyer Filter */}
          <select
            value={buyerFilter}
            onChange={(e) => setBuyerFilter(e.target.value)}
            title="Filter by buyer"
            className={`h-8.5 px-3 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 cursor-pointer border transition-all max-w-[160px] ${
              buyerFilter !== ALL_BUYERS_VALUE
                ? theme === 'dark-slate'
                  ? 'bg-indigo-950 text-indigo-200 border-indigo-500'
                  : 'bg-indigo-50 text-indigo-800 border-indigo-300 shadow-3xs'
                : theme === 'dark-slate'
                  ? 'bg-slate-950 text-white border-slate-800 hover:border-slate-700'
                  : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300 shadow-3xs'
            }`}
          >
            <option value={ALL_BUYERS_VALUE}>All Buyers</option>
            {buyerOptions.buyers.map(b => (
              <option key={b} value={b}>{b}</option>
            ))}
            {buyerOptions.includeNoBuyer && <option value={NO_BUYER_VALUE}>(No Buyer)</option>}
          </select>

          {/* 3. Workflow Stage */}
          {activeSubmenu === 'plan_vs_actual' ? (
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as AnalysisStage)}
              className={`h-8.5 px-3 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 cursor-pointer border transition-all ${
                theme === 'dark-slate' 
                  ? 'bg-slate-950 text-white border-slate-800 hover:border-slate-700' 
                  : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300 shadow-3xs'
              }`}
            >
              <option value="cutting">Cutting (Plan vs Actual)</option>
              <option value="sewing">Sewing (Plan vs Actual)</option>
              <option value="fg">Finish Goods Pack (Delivery)</option>
            </select>
          ) : (
            <>
              <select
                value={cascadingViewStage}
                onChange={(e) => setCascadingViewStage(e.target.value as CascadingViewStage)}
                className={`h-8.5 px-3 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 cursor-pointer border transition-all ${
                  theme === 'dark-slate' 
                    ? 'bg-slate-950 text-white border-slate-800 hover:border-slate-700' 
                    : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300 shadow-3xs'
                }`}
              >
                <option value="sewing">Sewing (Cut + 2d)</option>
                <option value="fg">Finish Goods (Sew + 3d)</option>
                <option value="all">All Stages (Full Pipeline)</option>
              </select>

              <div className={`h-8.5 flex items-center p-0.5 rounded-xl border ${
                theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-slate-200/70 border-slate-250'
              }`}>
                <button
                  type="button"
                  onClick={() => setCascadingStatusFilter('all')}
                  className={`h-full text-[10px] px-2 rounded-lg font-black cursor-pointer transition-all ${
                    cascadingStatusFilter === 'all'
                      ? 'bg-indigo-600 text-white shadow-3xs'
                      : theme === 'dark-slate' ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All ({cascadingReportData.rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCascadingStatusFilter('early')}
                  className={`h-full text-[10px] px-2 rounded-lg font-black cursor-pointer transition-all ${
                    cascadingStatusFilter === 'early'
                      ? 'bg-purple-600 text-white shadow-3xs'
                      : theme === 'dark-slate' ? 'text-purple-400 hover:text-white' : 'text-purple-700 hover:text-purple-900'
                  }`}
                >
                  Early ({cascadingReportData.rows.filter(r => r.sewStatus === 'early' || r.fgStatus === 'early').length})
                </button>
                <button
                  type="button"
                  onClick={() => setCascadingStatusFilter('ontime')}
                  className={`h-full text-[10px] px-2 rounded-lg font-black cursor-pointer transition-all ${
                    cascadingStatusFilter === 'ontime'
                      ? 'bg-emerald-600 text-white shadow-3xs'
                      : theme === 'dark-slate' ? 'text-emerald-400 hover:text-white' : 'text-emerald-700 hover:text-emerald-900'
                  }`}
                >
                  OT ({cascadingReportData.rows.filter(r => r.sewStatus === 'ontime' || r.fgStatus === 'ontime').length})
                </button>
                <button
                  type="button"
                  onClick={() => setCascadingStatusFilter('late')}
                  className={`h-full text-[10px] px-2 rounded-lg font-black cursor-pointer transition-all ${
                    cascadingStatusFilter === 'late'
                      ? 'bg-rose-600 text-white shadow-3xs'
                      : theme === 'dark-slate' ? 'text-rose-400 hover:text-white' : 'text-rose-700 hover:text-rose-900'
                  }`}
                >
                  Late ({cascadingReportData.rows.filter(r => r.sewStatus === 'late' || r.fgStatus === 'late').length})
                </button>
              </div>

              <div className="relative flex-1 min-w-[160px] max-w-[240px]">
                <input
                  type="text"
                  value={cascadingSearch}
                  onChange={(e) => setCascadingSearch(e.target.value)}
                  placeholder="Search PO or style..."
                  className={`w-full h-8.5 pl-8 pr-3 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 border transition-all ${
                    theme === 'dark-slate' 
                      ? 'bg-slate-950 text-white border-slate-800 placeholder-slate-600' 
                      : 'bg-white text-slate-900 border-slate-200 placeholder-slate-400 shadow-3xs'
                  }`}
                />
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>
            </>
          )}

          <span className={`ml-auto text-[10px] font-bold font-mono hidden md:inline ${theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-500'}`}>
            {calendarRangeMode === 'until-last-po' ? 'Until PO' : calendarRangeMode === 'strict-month' ? '1 Month' : 'Full Month'} • {actualScope === 'scheduled-month' ? 'Scheduled Mo' : 'All Actuals'}
          </span>

          {exportProgress && (
            <div className={`px-3 py-1 border rounded-xl text-[10px] font-bold animate-pulse flex items-center space-x-2 ${
              theme === 'dark-slate' ? 'bg-slate-800 text-indigo-300 border-indigo-500/30' : 'bg-indigo-50 text-indigo-700 border-indigo-200 shadow-3xs'
            }`}>
              <div className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-ping" />
              <span>{exportProgress}</span>
            </div>
          )}
        </div>

        {/* Collapsible Secondary Scope & Display Options */}
        {showAdvancedControls && (
          <div className={`flex flex-wrap items-center gap-3 pt-2.5 mt-2.5 border-t ${
            theme === 'dark-slate' ? 'border-slate-800' : 'border-slate-200/80'
          }`}>
            {/* Report Scope Range */}
            <div className="flex items-center gap-1.5">
              <span className={`text-[9.5px] font-black uppercase tracking-wider ${theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-500'}`}>Scope:</span>
              <div className={`h-8 flex items-center p-0.5 rounded-xl border ${
                theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-slate-200/70 border-slate-250'
              }`}>
                <button
                  type="button"
                  onClick={() => setCalendarRangeMode('until-last-po')}
                  className={`h-full text-[10px] px-2.5 rounded-lg font-black cursor-pointer transition-all ${
                    calendarRangeMode === 'until-last-po'
                      ? 'bg-indigo-600 text-white shadow-3xs'
                      : theme === 'dark-slate' ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Until PO
                </button>
                <button
                  type="button"
                  onClick={() => setCalendarRangeMode('strict-month')}
                  className={`h-full text-[10px] px-2.5 rounded-lg font-black cursor-pointer transition-all ${
                    calendarRangeMode === 'strict-month'
                      ? 'bg-indigo-600 text-white shadow-3xs'
                      : theme === 'dark-slate' ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  1 Month Only
                </button>
                <button
                  type="button"
                  onClick={() => setCalendarRangeMode('full-month-extended')}
                  className={`h-full text-[10px] px-2.5 rounded-lg font-black cursor-pointer transition-all ${
                    calendarRangeMode === 'full-month-extended'
                      ? 'bg-indigo-600 text-white shadow-3xs'
                      : theme === 'dark-slate' ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Full Month
                </button>
              </div>
            </div>

            {/* Actual Row Scope */}
            <div className="flex items-center gap-1.5">
              <span className={`text-[9.5px] font-black uppercase tracking-wider ${theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-500'}`}>Actuals:</span>
              <div className={`h-8 flex items-center p-0.5 rounded-xl border ${
                theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-slate-200/70 border-slate-250'
              }`}>
                <button
                  type="button"
                  onClick={() => setActualScope('scheduled-month')}
                  className={`h-full text-[10px] px-2.5 rounded-lg font-black cursor-pointer transition-all ${
                    actualScope === 'scheduled-month'
                      ? 'bg-indigo-600 text-white shadow-3xs'
                      : theme === 'dark-slate' ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Scheduled Month
                </button>
                <button
                  type="button"
                  onClick={() => setActualScope('all-actuals')}
                  className={`h-full text-[10px] px-2.5 rounded-lg font-black cursor-pointer transition-all ${
                    actualScope === 'all-actuals'
                      ? 'bg-indigo-600 text-white shadow-3xs'
                      : theme === 'dark-slate' ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Actuals (Prev/Next)
                </button>
              </div>
            </div>

            {/* Display Theme & Export Aspect Ratio */}
            <div className={`h-8 p-0.5 rounded-xl border flex items-center gap-1.5 ${
              theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-200/90'
            }`}>
              <div className={`p-0.5 rounded-lg flex items-center ${theme === 'dark-slate' ? 'bg-slate-800' : 'bg-slate-100'}`}>
                <button
                  type="button"
                  onClick={() => setTheme('dark-slate')}
                  className={`px-2 py-0.5 text-[10px] font-black rounded transition-all uppercase tracking-wide cursor-pointer ${
                    theme === 'dark-slate' ? 'bg-slate-900 text-white shadow-3xs' : 'text-slate-400 hover:text-slate-800'
                  }`}
                >
                  Dark View
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('light-print')}
                  className={`px-2 py-0.5 text-[10px] font-black rounded transition-all uppercase tracking-wide cursor-pointer ${
                    theme === 'light-print' ? 'bg-white text-slate-900 font-extrabold shadow-3xs' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Print Light
                </button>
              </div>

              <div className="h-4 w-px bg-slate-200 dark:bg-slate-800" />

              <div className={`p-0.5 rounded-lg flex items-center ${theme === 'dark-slate' ? 'bg-slate-800' : 'bg-slate-100'}`}>
                <button
                  type="button"
                  onClick={() => setExportSize('standard')}
                  className={`px-2 py-0.5 text-[10px] font-black rounded transition-all uppercase tracking-wide cursor-pointer ${
                    exportSize === 'standard' 
                      ? 'bg-indigo-600 text-white shadow-3xs' 
                      : theme === 'dark-slate' ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  A4
                </button>
                <button
                  type="button"
                  onClick={() => setExportSize('16:9')}
                  className={`px-2 py-0.5 text-[10px] font-black rounded transition-all flex items-center space-x-1 uppercase tracking-wide cursor-pointer ${
                    exportSize === '16:9' 
                      ? 'bg-indigo-600 text-white shadow-3xs' 
                      : theme === 'dark-slate' ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>16:9</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* OFF-SCREEN CAPTURE AREA (Mounted only during export to avoid heavy duplicate DOM re-renders) */}
      {isExporting && (
      <div style={{ position: 'fixed', left: '-9999px', top: '0', pointerEvents: 'none', zIndex: -1000 }} className="opacity-0">
        <div 
          id="analysis-report-capture"
          ref={reportRef}
          className={`flex flex-col justify-between relative overflow-visible shrink-0 transition-all ${
            exportSize === '16:9'
              ? 'w-[1333px] min-w-[1333px] h-auto min-h-[750px] p-6 bg-white text-slate-900 font-sans'
              : `w-[790px] min-w-[790px] h-auto p-6 rounded-2xl ${
                  theme === 'dark-slate' 
                    ? 'bg-[#0b0f19] text-white border border-slate-800' 
                    : 'bg-white text-slate-900 border border-slate-300'
                }`
          }`}
        >
          {activeSubmenu === 'cascading_lead_time' ? (
            /* ================= CASCADING LEAD TIME CAPTURE LAYOUT ================= */
            <div className="w-full flex flex-col justify-between bg-white text-slate-900 p-4 font-sans rounded-2xl gap-4">
              {/* Top Header */}
              <div className="flex justify-between items-start border-b pb-3 border-slate-200">
                <div className="flex items-center space-x-3.5">
                  <img 
                    src={farrasiLogo} 
                    alt="Logo" 
                    className="h-9 w-9 rounded-lg object-contain bg-white p-0.5 border border-slate-200 shrink-0"
                  />
                  <div>
                    <h1 className="text-lg font-black uppercase tracking-tight flex items-center gap-1.5">
                      {cascadingViewStage === 'sewing' ? 'CASCADING SEWING REPORT' : cascadingViewStage === 'fg' ? 'CASCADING FINISH GOODS REPORT' : 'CASCADING LEAD TIME MATRIX'}
                      <span className="text-[9px] px-1.5 py-0.5 bg-purple-600 text-white rounded font-mono font-black tracking-widest leading-none">
                        {cascadingViewStage === 'sewing' ? 'CUT + 2 WORKDAYS ➔ SEWING' : cascadingViewStage === 'fg' ? 'SEW + 3 WORKDAYS ➔ FG DELIVERY' : 'CUT → SEW (+2d) → FG (+3d)'}
                      </span>
                    </h1>
                    <p className="text-[9px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">
                      {activeBoardName} • {lineFilter === 'All' ? 'Combined Lines' : lineFilter} • {actualScope === 'scheduled-month' ? 'Scheduled Month' : 'All Actuals'} • Range: {calendarRangeMode === 'until-last-po' ? 'Until PO' : calendarRangeMode === 'strict-month' ? '1 Month Only' : 'Full Month'} • Factory Workdays
                    </p>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-[8px] uppercase font-black text-slate-400 tracking-widest">EVALUATION PERIOD</div>
                  <div className="text-xs font-black uppercase mt-0.5">
                    {monthFilter === 'All' ? 'All Months' : monthFilter}
                  </div>
                  <div className="text-[8px] font-semibold text-slate-400 mt-0.5">
                    Generated: {new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </div>
                </div>
              </div>

              {/* 4 Summary Metric Pills */}
              <div className="grid grid-cols-4 gap-3">
                {cascadingViewStage === 'sewing' ? (
                  <>
                    <div className="p-2.5 rounded-xl border border-purple-200 bg-purple-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-purple-700">Sewing Compliance (≤2d)</span>
                      <div className="text-xl font-black text-purple-800">{cascadingReportData.metrics.sewAcceptablePct}%</div>
                      <span className="text-[7.5px] text-purple-600 font-semibold">{cascadingReportData.metrics.sewOntime} OT • {cascadingReportData.metrics.sewEarly} Early</span>
                    </div>
                    <div className="p-2.5 rounded-xl border border-indigo-200 bg-indigo-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-indigo-700">Strict 2d On-Time</span>
                      <div className="text-xl font-black text-indigo-800">{cascadingReportData.metrics.sewStrictPct}%</div>
                      <span className="text-[7.5px] text-indigo-600 font-semibold">{cascadingReportData.metrics.sewOntime} Lots exactly on-time</span>
                    </div>
                    <div className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-emerald-700">Completed Volume</span>
                      <div className="text-xl font-black text-emerald-800">{cascadingReportData.metrics.sewCompletedCount} Lots</div>
                      <span className="text-[7.5px] text-emerald-600 font-semibold">{cascadingReportData.metrics.sewPending} Pending / In Progress</span>
                    </div>
                    <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-slate-700">Cutting Origin Lots</span>
                      <div className="text-xl font-black text-slate-900">{cascadingReportData.metrics.evaluatedTotal} Lots</div>
                      <span className="text-[7.5px] text-slate-500 font-semibold">{cascadingReportData.metrics.evaluatedQty.toLocaleString()} pcs</span>
                    </div>
                  </>
                ) : cascadingViewStage === 'fg' ? (
                  <>
                    <div className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-emerald-700">FG Compliance (≤3d)</span>
                      <div className="text-xl font-black text-emerald-800">{cascadingReportData.metrics.fgAcceptablePct}%</div>
                      <span className="text-[7.5px] text-emerald-600 font-semibold">{cascadingReportData.metrics.fgOntime} OT • {cascadingReportData.metrics.fgEarly} Early</span>
                    </div>
                    <div className="p-2.5 rounded-xl border border-indigo-200 bg-indigo-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-indigo-700">Strict 3d On-Time</span>
                      <div className="text-xl font-black text-indigo-800">{cascadingReportData.metrics.fgStrictPct}%</div>
                      <span className="text-[7.5px] text-indigo-600 font-semibold">{cascadingReportData.metrics.fgOntime} Lots exactly on-time</span>
                    </div>
                    <div className="p-2.5 rounded-xl border border-purple-200 bg-purple-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-purple-700">Delivered Volume</span>
                      <div className="text-xl font-black text-purple-800">{cascadingReportData.metrics.fgCompletedCount} Lots</div>
                      <span className="text-[7.5px] text-purple-600 font-semibold">{cascadingReportData.metrics.fgPending} Pending / In Progress</span>
                    </div>
                    <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-slate-700">Evaluated Lots</span>
                      <div className="text-xl font-black text-slate-900">{cascadingReportData.metrics.evaluatedTotal} Lots</div>
                      <span className="text-[7.5px] text-slate-500 font-semibold">{cascadingReportData.metrics.evaluatedQty.toLocaleString()} pcs</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="p-2.5 rounded-xl border border-purple-200 bg-purple-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-purple-700">Cut → Sew (≤2d)</span>
                      <div className="text-xl font-black text-purple-800">{cascadingReportData.metrics.sewAcceptablePct}%</div>
                      <span className="text-[7.5px] text-purple-600 font-semibold">{cascadingReportData.metrics.sewOntime} OT • {cascadingReportData.metrics.sewEarly} Early</span>
                    </div>
                    <div className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-emerald-700">Sew → FG (≤3d)</span>
                      <div className="text-xl font-black text-emerald-800">{cascadingReportData.metrics.fgAcceptablePct}%</div>
                      <span className="text-[7.5px] text-emerald-600 font-semibold">{cascadingReportData.metrics.fgOntime} OT • {cascadingReportData.metrics.fgEarly} Early</span>
                    </div>
                    <div className="p-2.5 rounded-xl border border-indigo-200 bg-indigo-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-indigo-700">Pipeline (≤5d)</span>
                      <div className="text-xl font-black text-indigo-800">{cascadingReportData.metrics.e2eEfficiencyPct}%</div>
                      <span className="text-[7.5px] text-indigo-600 font-semibold">Avg: {cascadingReportData.metrics.avgFlowDays} workdays</span>
                    </div>
                    <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                      <span className="text-[8px] font-extrabold uppercase text-slate-700">Evaluated Lots</span>
                      <div className="text-xl font-black text-slate-900">{cascadingReportData.metrics.evaluatedTotal} Lots</div>
                      <span className="text-[7.5px] text-slate-500 font-semibold">{cascadingReportData.metrics.evaluatedQty.toLocaleString()} pcs</span>
                    </div>
                  </>
                )}
              </div>

              {/* Matrix Table */}
              <div className="w-full border border-slate-200 rounded-xl overflow-hidden bg-white">
                <table className="w-full text-left border-collapse text-[8.5px] font-bold">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-black uppercase text-[7.5px] tracking-wider">
                      <th className="py-1 px-1.5 border-r border-slate-200 text-center w-[45px]">DATE</th>
                      <th className="py-1 px-1.5 border-r border-slate-200 w-[55px]">DAY</th>
                      <th className="py-1 px-1.5 border-r border-slate-200">
                        {cascadingItemDisplayMode === 'order_number' ? 'PLANNED NO. ORDER' : 'PLANNED MODELS'}
                      </th>
                      <th className="py-1 px-1.5 border-r border-slate-200">
                        {cascadingItemDisplayMode === 'order_number' ? 'ACTUAL OUTPUT (NO. ORDER)' : 'ACTUAL OUTPUT'}
                      </th>
                      <th className="py-1 px-1.5 border-r border-slate-200 w-[75px]">QUANTITY</th>
                      <th className="py-1 px-1.5 border-r border-slate-200 w-[75px]">TARGET DATE</th>
                      <th className="py-1 px-1.5 w-[90px]">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cascadingReportData.dailyMatrix.map((day, idx) => {
                      const isSewing = cascadingViewStage === 'sewing';
                      const isFG = cascadingViewStage === 'fg';

                      const plannedItems = isSewing 
                        ? day.sewTargetItems 
                        : isFG 
                        ? day.fgTargetItems 
                        : [...day.sewTargetItems, ...day.fgTargetItems];

                      const actualItems = isSewing
                        ? day.sewActualItems
                        : isFG
                        ? day.fgActualItems
                        : [...day.sewActualItems, ...day.fgActualItems];

                      const hasAny = plannedItems.length > 0 || actualItems.length > 0;

                      return (
                        <tr key={idx} className={!hasAny ? 'opacity-35' : ''}>
                          {/* DATE */}
                          <td className="py-0.5 px-1.5 border-r border-slate-100 text-center font-bold text-[8px] text-slate-900">
                            <div>{String(day.dayNum).padStart(2, '0')}</div>
                            {day.monthAbbr && (
                              <div className="text-[6.5px] font-black uppercase text-purple-600 tracking-wider -mt-0.5">{day.monthAbbr}</div>
                            )}
                          </td>

                          {/* DAY */}
                          <td className="py-0.5 px-1.5 border-r border-slate-100 font-black text-[8px] text-slate-700 uppercase">
                            {day.dayName}
                          </td>

                          {/* PLANNED MODELS / NO. ORDER */}
                          <td className="py-0.5 px-1.5 border-r border-slate-100 text-[8px]">
                            {plannedItems.length > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                {plannedItems.map((item, i) => {
                                  const isDone = isOrderDoneOnStage(item.order, isFG ? 'fg' : isSewing ? 'sewing' : 'fg');
                                  return (
                                    <span
                                      key={i}
                                      className={`px-1.5 py-0.5 rounded text-[7.5px] font-bold border font-mono ${
                                        isDone
                                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                          : 'border-indigo-200 bg-indigo-50/50 text-indigo-900'
                                      }`}
                                      title={isDone ? 'Stage Completed (Done)' : undefined}
                                    >
                                      {cascadingItemDisplayMode === 'order_number' ? item.orderNumber : item.styleCode}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : '-'}
                          </td>

                          {/* ACTUAL OUTPUT */}
                          <td className="py-0.5 px-1.5 border-r border-slate-100 text-[8px]">
                            {actualItems.length > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                {actualItems.map((item, i) => (
                                  <span key={i} className="px-1.5 py-0.5 rounded text-[7.5px] font-bold border border-emerald-300 bg-emerald-50 text-emerald-800 font-mono">
                                    {cascadingItemDisplayMode === 'order_number' ? item.orderNumber : item.styleCode}
                                  </span>
                                ))}
                              </div>
                            ) : '-'}
                          </td>

                          {/* QUANTITY */}
                          <td className="py-0.5 px-1.5 border-r border-slate-100 font-mono text-[7.5px]">
                            {actualItems.length > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                {actualItems.map((item, i) => {
                                  const planQty = item.quantity || 0;
                                  const actQty = item.order?.completedQty ?? item.quantity;
                                  const isUnder = actQty < planQty;
                                  return (
                                    <span key={i} className={`px-1 py-0.2 rounded border font-mono font-bold ${
                                      isUnder ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                    }`}>
                                      {planQty} / {actQty}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : '-'}
                          </td>

                          {/* TARGET DATE */}
                          <td className="py-0.5 px-1.5 border-r border-slate-100 font-mono text-[7.5px] font-bold text-slate-800">
                            {actualItems.length > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                {actualItems.map((item, i) => {
                                  const targetDate = isFG 
                                    ? item.fgTargetDate 
                                    : isSewing 
                                    ? item.sewTargetDate 
                                    : (item.fgTargetDate || item.sewTargetDate);
                                  return (
                                    <span key={i}>{formatFriendlyDateStr(targetDate)}</span>
                                  );
                                })}
                              </div>
                            ) : '-'}
                          </td>

                          {/* STATUS */}
                          <td className="py-0.5 px-1.5 text-[7.5px]">
                            {actualItems.length > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                {actualItems.map((item, i) => {
                                  const status = isFG ? item.fgStatus : isSewing ? item.sewStatus : (item.fgStatus !== 'pending' ? item.fgStatus : item.sewStatus);
                                  const variance = isFG ? item.fgVarianceDays : isSewing ? item.sewVarianceDays : (item.fgVarianceDays ?? item.sewVarianceDays);
                                  if (status === 'early') {
                                    return (
                                      <span key={i} className="px-1.5 py-0.2 rounded-full border border-purple-300 bg-purple-50 text-purple-700 font-bold whitespace-nowrap">
                                        ● EARLY ({variance !== null && variance !== undefined ? `-${Math.abs(variance)}` : ''})
                                      </span>
                                    );
                                  }
                                  if (status === 'ontime') {
                                    return (
                                      <span key={i} className="px-1.5 py-0.2 rounded-full border border-emerald-300 bg-emerald-50 text-emerald-700 font-bold whitespace-nowrap">
                                        ● ON-TIME
                                      </span>
                                    );
                                  }
                                  if (status === 'late') {
                                    return (
                                      <span key={i} className="px-1.5 py-0.2 rounded-full border border-rose-300 bg-rose-50 text-rose-700 font-bold whitespace-nowrap">
                                        ● LATE (+{variance !== null && variance !== undefined ? Math.abs(variance) : 1})
                                      </span>
                                    );
                                  }
                                  return <span key={i} className="text-slate-400">In Progress</span>;
                                })}
                              </div>
                            ) : plannedItems.length > 0 ? (
                              <span className="px-1.5 py-0.2 rounded-full border border-amber-300 bg-amber-50 text-amber-700 font-bold">● PENDING</span>
                            ) : (
                              <span className="text-slate-400 italic">● No Activity</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Accuracy Metrics & Line Breakdown for Single-Sheet Print Capture */}
              <div className="grid grid-cols-12 gap-3 pt-1">
                {/* Accuracy Metrics Table (col-span-8) */}
                <div className="col-span-8 border border-slate-200 rounded-xl overflow-hidden bg-white">
                  <div className="bg-slate-50 border-b border-slate-200 px-2.5 py-1 flex items-center justify-between">
                    <span className="text-[8.5px] font-black uppercase text-indigo-700 tracking-wider">
                      📉 Cascading Accuracy Metrics & Live Formula ({cascadingViewStage === 'sewing' ? 'Cut + 2d' : cascadingViewStage === 'fg' ? 'Sew + 3d' : '5d Flow'})
                    </span>
                    <span className="text-[7.5px] font-bold text-slate-500">
                      Evaluated: {cascadingReportData.metrics.evaluatedTotal} Lots
                    </span>
                  </div>
                  <table className="w-full text-left border-collapse text-[8.5px] font-bold">
                    <thead>
                      <tr className="border-b border-slate-100 text-[7px] font-extrabold uppercase text-slate-400 bg-slate-50/50">
                        <th className="py-0.5 px-2">Metric</th>
                        <th className="py-0.5 px-2">Live Formula</th>
                        <th className="py-0.5 px-2 text-right">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="py-0.5 px-2 font-black text-slate-900">Strict Accuracy (Exact On-Time)</td>
                        <td className="py-0.5 px-2 font-mono text-[7.5px] text-slate-500">{cascadingReportData.metrics.activeStrictFormula}</td>
                        <td className="py-0.5 px-2 text-right font-black text-emerald-600">{cascadingReportData.metrics.activeStrictPct}%</td>
                      </tr>
                      <tr>
                        <td className="py-0.5 px-2 font-black text-slate-900">Acceptable Accuracy (On-Time + Early)</td>
                        <td className="py-0.5 px-2 font-mono text-[7.5px] text-slate-500">{cascadingReportData.metrics.activeAcceptableFormula}</td>
                        <td className="py-0.5 px-2 text-right font-black text-emerald-600">{cascadingReportData.metrics.activeAcceptablePct}%</td>
                      </tr>
                      <tr>
                        <td className="py-0.5 px-2 font-black text-slate-900">Late Rate (Delayed Beyond Target)</td>
                        <td className="py-0.5 px-2 font-mono text-[7.5px] text-slate-500">{cascadingReportData.metrics.activeLateFormula}</td>
                        <td className="py-0.5 px-2 text-right font-black text-rose-600">{cascadingReportData.metrics.activeLatePct}%</td>
                      </tr>
                      <tr>
                        <td className="py-0.5 px-2 font-black text-slate-900">Early Rate (Ahead of Schedule)</td>
                        <td className="py-0.5 px-2 font-mono text-[7.5px] text-slate-500">{cascadingReportData.metrics.activeEarlyFormula}</td>
                        <td className="py-0.5 px-2 text-right font-black text-purple-600">{cascadingReportData.metrics.activeEarlyPct}%</td>
                      </tr>
                      <tr>
                        <td className="py-0.5 px-2 font-black text-slate-900">Stage Completion Rate</td>
                        <td className="py-0.5 px-2 font-mono text-[7.5px] text-slate-500">{cascadingReportData.metrics.activeCompletedFormula}</td>
                        <td className="py-0.5 px-2 text-right font-black text-indigo-600">{cascadingReportData.metrics.activeCompletedPct}%</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Line Comparison Card (col-span-4) */}
                <div className="col-span-4 border border-slate-200 rounded-xl p-2 bg-slate-50/70 flex flex-col justify-between">
                  <div className="text-[8px] font-black uppercase text-slate-500 mb-1 flex items-center justify-between">
                    <span>🏭 Line Comparison</span>
                    <span>{cascadingReportData.metrics.evaluatedTotal} Lots</span>
                  </div>
                  <div className="space-y-1 text-[7.5px]">
                    <div className="bg-white border border-slate-200 rounded-lg p-1.5 flex justify-between items-center">
                      <span className="font-black text-indigo-600 uppercase">Line 1</span>
                      <div className="text-right font-mono">
                        <span className="font-black text-emerald-600">{cascadingReportData.metrics.line1Cascading.acceptableAccuracy} Acc</span> • 
                        <span className="font-black text-rose-600 ml-1">{cascadingReportData.metrics.line1Cascading.lateRate} Late</span>
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-1.5 flex justify-between items-center">
                      <span className="font-black text-indigo-600 uppercase">Line 2</span>
                      <div className="text-right font-mono">
                        <span className="font-black text-emerald-600">{cascadingReportData.metrics.line2Cascading.acceptableAccuracy} Acc</span> • 
                        <span className="font-black text-rose-600 ml-1">{cascadingReportData.metrics.line2Cascading.lateRate} Late</span>
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-1.5 flex justify-between items-center">
                      <span className="font-black text-amber-600 uppercase">Line 3</span>
                      <div className="text-right font-mono">
                        <span className="font-black text-emerald-600">{cascadingReportData.metrics.line3Cascading.acceptableAccuracy} Acc</span> • 
                        <span className="font-black text-rose-600 ml-1">{cascadingReportData.metrics.line3Cascading.lateRate} Late</span>
                      </div>
                    </div>
                  </div>
                  <div className="text-[6.5px] text-slate-400 mt-1 uppercase">
                    Factory Workdays (Sundays & off-days excluded)
                  </div>
                </div>
              </div>

              {/* Bottom Verification Footer */}
              <div className="border-t border-slate-200 pt-2 flex justify-between items-center text-[8px] text-slate-500 font-extrabold uppercase tracking-wider">
                <div>ISA Manufacturing Execution System (MES) • Cascading Lead Time Matrix</div>
                <div>Early: Purple • On-Time: Green • Late: Red</div>
              </div>
            </div>
          ) : exportSize === '16:9' ? (
            /* ================= 16:9 WIDESCREEN STYLISH PRESENTATION LAYOUT ================= */
            <div className="w-full flex flex-col justify-between bg-slate-50/50 text-slate-900 p-4 font-sans rounded-3xl border border-slate-200 gap-4">
              
              {/* Main Content Area: 2 Columns */}
              <div className="flex gap-5 items-start">
                
                {/* LEFT COLUMN: Title & Main Table in Rounded Card */}
                <div className="w-[50%] flex flex-col bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm">
                  
                  {/* Header Title */}
                  <div className="mb-2.5 shrink-0 flex items-center justify-between border-b border-slate-100 pb-2">
                    <div>
                      <h1 className="text-3xl font-black tracking-tighter text-slate-900 leading-none uppercase">
                        {lineFilter === 'All' ? 'ALL LINES' : lineFilter.toUpperCase()}
                      </h1>
                      <h2 className="text-[11px] font-black tracking-widest text-indigo-600 uppercase mt-1">
                        ANALYSIS • STAGE: {stageFilter.toUpperCase()} • {monthFilter}
                      </h2>
                    </div>
                    <div className="text-right">
                      <span className="text-[9.5px] font-extrabold px-2.5 py-1 bg-indigo-50 text-indigo-700 rounded-full border border-indigo-200">
                        {activeBoardName}
                      </span>
                    </div>
                  </div>

                  {/* Main Analysis Table inside rounded container - No Scrollbar */}
                  <div className="w-full border border-slate-200 rounded-xl overflow-hidden bg-white">
                    <table className="w-full text-left border-collapse text-[9px] font-bold">
                      <thead>
                        <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-black uppercase text-[8px] tracking-wider">
                          <th className="py-1 px-1.5 border-r border-slate-200 text-center w-[50px]">Tanggal</th>
                          <th className="py-1 px-1.5 border-r border-slate-200 w-[45px]">Hari</th>
                          <th className="py-1 px-1.5 border-r border-slate-200">Planned Items</th>
                          <th className="py-1 px-1.5 border-r border-slate-200">
                            {stageFilter === 'cutting' ? 'Aktual Cutting' : stageFilter === 'sewing' ? 'Aktual Sewing' : 'Aktual FG'}
                          </th>
                          {stageFilter === 'fg' && (
                            <th className="py-1 px-1.5 border-r border-slate-200 w-[75px] text-center">Quantity</th>
                          )}
                          <th className="py-1 px-1.5 border-r border-slate-200 w-[110px]">Status</th>
                          <th className="py-1 px-1.5">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reportData.map((day, idx) => {
                          const notesStr = generateDayNote(day);

                          return (
                            <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                              {/* Tanggal */}
                              <td className="py-0.5 px-1.5 border-r border-slate-100 text-center font-bold text-[8.5px] text-slate-900 whitespace-nowrap">
                                {formatShortMonthDate(day.dateStr)}
                              </td>
                              {/* Hari */}
                              <td className="py-0.5 px-1.5 border-r border-slate-100 font-bold text-[8.5px] text-slate-600 uppercase">
                                {day.dayName}
                              </td>
                              {/* Planned Items */}
                              <td className="py-0.5 px-1.5 border-r border-slate-100 text-[8.5px] text-slate-800">
                                {day.plannedItems.length > 0 ? (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {day.plannedItems.map((p, i) => {
                                      const cantDeliver = isCantDeliver(p.order) || p.order.isMissed || isDeliveredNextMonth(p.order);
                                      const delayedNext = !!p.delayedNextMonth;
                                      const isDone = isOrderDoneOnStage(p.order, stageFilter);
                                      return (
                                        <span
                                          key={i}
                                          className={`px-1 py-0.5 rounded text-[8px] font-bold border ${
                                            delayedNext
                                              ? 'bg-amber-100 border-amber-300 text-amber-800 font-extrabold'
                                              : cantDeliver
                                              ? 'bg-rose-100 border-rose-300 text-rose-800 font-extrabold'
                                              : isDone
                                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-extrabold'
                                              : 'bg-slate-50 border-slate-200 text-slate-750'
                                          }`}
                                          title={cantDeliver ? "Can't Deliver / Moved" : isDone ? "Stage Completed (Done)" : undefined}
                                        >
                                          {p.label}
                                        </span>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <span className="text-slate-400 font-normal">NO SCHEDULE</span>
                                )}
                              </td>
                              {/* Actual Items */}
                              <td className="py-0.5 px-1.5 border-r border-slate-100 text-[8.5px] text-slate-900 font-semibold">
                                {day.actualItems.length > 0 
                                  ? day.actualItems.map(a => `${a.label}${a.isComplete ? '' : ' (started)'}`).join(', ') 
                                  : <span className="text-slate-400 font-normal">-</span>}
                              </td>
                              {/* Quantity (FG only: Plan / Actual Qty matching actual output) */}
                              {stageFilter === 'fg' && (
                                <td className="py-0.5 px-1.5 border-r border-slate-100 text-[8.5px] font-mono text-center font-bold whitespace-nowrap">
                                  {day.actualItems.length > 0 ? (
                                    <div className="flex flex-wrap items-center justify-center gap-1">
                                      {day.actualItems.map((a, i) => {
                                        const planQty = a.order.quantity || 0;
                                        const actQty = a.order.completedQty || 0;
                                        const isUnder = actQty < planQty;
                                        return (
                                          <span
                                            key={i}
                                            className={`px-1 py-0.5 rounded text-[8px] font-bold border font-mono ${
                                              isUnder
                                                ? 'bg-rose-50 border-rose-200 text-rose-700'
                                                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                            }`}
                                            title={`${a.label}: Plan ${planQty.toLocaleString()} / Actual ${actQty.toLocaleString()}`}
                                          >
                                            {planQty.toLocaleString()} / {actQty.toLocaleString()}
                                          </span>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400 font-normal">-</span>
                                  )}
                                </td>
                              )}
                              {/* Status */}
                              <td className="py-0.5 px-1.5 border-r border-slate-100 text-[8px] font-black whitespace-nowrap">
                                {render169StatusBadge(day)}
                              </td>
                              {/* Notes */}
                              <td className="py-0.5 px-1.5 text-[8px] font-semibold text-slate-700 leading-tight">
                                {notesStr}
                              </td>
                            </tr>
                          );
                        })}
                        {reportData.length === 0 && (
                          <tr>
                            <td colSpan={stageFilter === 'fg' ? 7 : 6} className="py-8 text-center text-slate-400 font-bold italic text-[10px]">
                              No schedule data found for selected period
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* RIGHT COLUMN: Missed/Unplanned Cards + Accuracy Metrics + Remarks */}
                <div className="w-[50%] flex flex-col gap-3">
                  
                  {/* Top Row: Missed Model & Unplanned Model side-by-side */}
                  <div className="grid grid-cols-2 gap-3 shrink-0">
                    
                    {/* MISSED MODEL CARD */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm flex flex-col">
                      <div className="flex items-center gap-1.5 text-slate-800 font-black text-xs tracking-wider uppercase mb-1.5">
                        <span>⚠️</span>
                        <span>MISSED MODEL</span>
                      </div>
                      <div className="w-full overflow-hidden">
                        <table className="w-full text-left border-collapse text-[9px] font-bold">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-400 font-extrabold uppercase text-[8px] tracking-wider">
                              <th className="pb-1 text-left">ORDER NO</th>
                              <th className="pb-1 text-center w-[55px]">TANGGAL</th>
                              <th className="pb-1 text-right">REASON</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {missedModels.map((item, i) => (
                              <tr key={i}>
                                <td className="py-1 font-black text-slate-900 text-[9.5px]">{item.model}</td>
                                <td className="py-1 text-center font-bold text-slate-600 text-[9px] whitespace-nowrap">{formatFriendlyDateStr(item.plannedDate)}</td>
                                <td className="py-1 text-right italic font-extrabold text-rose-600 text-[9px]">{item.reason || 'Not Delivered That Month'}</td>
                              </tr>
                            ))}
                            {missedModels.length === 0 && (
                              <tr>
                                <td colSpan={3} className="py-3 text-center text-slate-400 italic text-[8.5px]">No missed models</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* UNPLANNED MODEL CARD */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm flex flex-col">
                      <div className="flex items-center gap-1.5 text-indigo-600 font-black text-xs tracking-wider uppercase mb-1.5">
                        <span>✨</span>
                        <span>UNPLANNED MODEL</span>
                      </div>
                      <div className="w-full overflow-hidden">
                        <table className="w-full text-left border-collapse text-[9px] font-bold">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-400 font-extrabold uppercase text-[8px] tracking-wider">
                              <th className="pb-1 text-left">ORDER NO</th>
                              <th className="pb-1 text-center w-[55px]">DATE</th>
                              <th className="pb-1 text-right">NOTE</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {unplannedModels.map((item, i) => (
                              <tr key={i}>
                                <td className="py-1 font-black text-slate-900 text-[9.5px]">{item.model}</td>
                                <td className="py-1 text-center font-bold text-slate-600 text-[9px] whitespace-nowrap">{formatFriendlyDateStr(item.actualDate)}</td>
                                <td className="py-1 text-right font-black text-slate-800 text-[9px]">{item.note || 'Replacement'}</td>
                              </tr>
                            ))}
                            {unplannedModels.length === 0 && (
                              <tr>
                                <td colSpan={3} className="py-3 text-center text-slate-400 italic text-[8.5px]">No unplanned models</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                  </div>

                  {/* Middle Section: ACCURACY METRICS & LIVE FORMULA CARD */}
                  <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm flex flex-col shrink-0">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-1.5 text-indigo-600 font-black text-xs tracking-wider uppercase">
                        <span>📉</span>
                        <span>ACCURACY METRICS & LIVE FORMULA</span>
                      </div>
                      <div className="px-2.5 py-0.5 bg-slate-100 border border-slate-200 text-slate-700 font-mono font-black text-[9px] rounded-full uppercase">
                        WORKING DAYS: {metrics.workingDays}
                      </div>
                    </div>

                    <div className="w-full border border-slate-200 rounded-xl overflow-hidden bg-white">
                      <table className="w-full text-left border-collapse text-[9.5px] font-bold">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-400 font-extrabold uppercase text-[8px] tracking-wider">
                            <th className="py-1 px-2.5 w-[160px]">METRIC</th>
                            <th className="py-1 px-2.5">CALCULATION FORMULA</th>
                            <th className="py-1 px-2.5 text-right w-[65px]">RESULT</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          <tr>
                            <td className="py-1 px-2.5">
                              <div className="font-black text-slate-900 text-[9.5px]">Strict Accuracy</div>
                              <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">ON-TIME OVER TOTAL PLANNED</div>
                            </td>
                            <td className="py-1 px-2.5 text-slate-500 font-mono text-[8.5px]">
                              ON TIME ÷ Planned × 100 ({metrics.strictOnTimeDays} ÷ {metrics.plannedCount || 1} × 100)
                            </td>
                            <td className="py-1 px-2.5 text-right font-black text-slate-900 text-xs">{metrics.strictAccuracy}</td>
                          </tr>
                          <tr>
                            <td className="py-1 px-2.5">
                              <div className="font-black text-slate-900 text-[9.5px]">Acceptable Accuracy</div>
                              <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">(ON-TIME + EARLY) LOTS RATIO</div>
                            </td>
                            <td className="py-1 px-2.5 text-slate-500 font-mono text-[8.5px]">
                              (OT+ERL) ÷ Planned (({metrics.acceptableOnTimeDays}) ÷ {metrics.plannedCount || 1} × 100)
                            </td>
                            <td className="py-1 px-2.5 text-right font-black text-slate-900 text-xs">{metrics.acceptableAccuracy}</td>
                          </tr>
                          <tr>
                            <td className="py-1 px-2.5">
                              <div className="font-black text-slate-900 text-[9.5px]">Late Rate</div>
                              <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">DELAYED DELIVERY RATIO</div>
                            </td>
                            <td className="py-1 px-2.5 text-slate-500 font-mono text-[8.5px]">
                              LATE ÷ Planned × 100 ({metrics.lateDays} ÷ {metrics.plannedCount || 1} × 100)
                            </td>
                            <td className="py-1 px-2.5 text-right font-black text-slate-900 text-xs">{metrics.lateRate}</td>
                          </tr>
                          <tr>
                            <td className="py-1 px-2.5">
                              <div className="font-black text-slate-900 text-[9.5px]">Items Delivered Rate</div>
                              <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">MODELS COMPLETION RATE</div>
                            </td>
                            <td className="py-1 px-2.5 text-slate-500 font-mono text-[8.5px]">
                              Delivered ÷ Planned ({metrics.deliveredCount} ÷ {metrics.plannedCount || 1} × 100)
                            </td>
                            <td className="py-1 px-2.5 text-right font-black text-slate-900 text-xs">{metrics.deliveredRate}</td>
                          </tr>
                          <tr>
                            <td className="py-1 px-2.5">
                              <div className="font-black text-slate-900 text-[9.5px]">Items Missed Rate</div>
                              <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">MISSED/PENDING RATIO</div>
                            </td>
                            <td className="py-1 px-2.5 text-slate-500 font-mono text-[8.5px]">
                              Missed ÷ Planned × 100 ({metrics.missedCount} ÷ {metrics.plannedCount || 1} × 100)
                            </td>
                            <td className="py-1 px-2.5 text-right font-black text-slate-900 text-xs">{metrics.missedRate}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* FG QUANTITY GAP CARD (FG ONLY - JUST ABOVE REMARKS) */}
                  {stageFilter === 'fg' && fgQtyStats && (
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-3 shadow-sm flex flex-col shrink-0">
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-1.5 text-indigo-600 font-black text-xs tracking-wider uppercase">
                          <span>📦</span>
                          <span>FG QUANTITY GAP</span>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black font-mono border ${
                          fgQtyStats.gap < 0
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}>
                          Gap: {fgQtyStats.gap >= 0 ? '+' : ''}{fgQtyStats.gap.toLocaleString()} pcs ({fgQtyStats.fulfillmentRate}%)
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 mb-1.5">
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 flex items-center justify-between">
                          <span className="text-[8px] font-extrabold uppercase text-slate-400">Total Planned</span>
                          <span className="text-xs font-black font-mono text-slate-800">
                            {fgQtyStats.totalPlanQty.toLocaleString()} <span className="text-[8px] font-normal text-slate-400">pcs</span>
                          </span>
                        </div>
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 flex items-center justify-between">
                          <span className="text-[8px] font-extrabold uppercase text-slate-400">Total Actual</span>
                          <span className={`text-xs font-black font-mono ${fgQtyStats.totalActQty >= fgQtyStats.totalPlanQty ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {fgQtyStats.totalActQty.toLocaleString()} <span className="text-[8px] font-normal text-slate-400">pcs</span>
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[8.5px] text-slate-500 font-mono">
                        <span>Actual − Planned ({fgQtyStats.totalActQty.toLocaleString()} − {fgQtyStats.totalPlanQty.toLocaleString()})</span>
                        <span className={`font-black ${fgQtyStats.gap < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {fgQtyStats.gap >= 0 ? '+' : ''}{fgQtyStats.gap.toLocaleString()} pcs
                        </span>
                      </div>

                      {lineFilter === 'All' && (
                        <div className="pt-1.5 mt-1.5 border-t border-slate-100 grid grid-cols-3 gap-2 text-[8px] text-slate-500">
                          <div className="flex justify-between items-center gap-1">
                            <span className="font-semibold">Line 1:</span>
                            <span className={`font-mono font-bold ${fgQtyStats.line1Gap < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {fgQtyStats.line1Act.toLocaleString()}/{fgQtyStats.line1Plan.toLocaleString()} ({fgQtyStats.line1Gap >= 0 ? '+' : ''}{fgQtyStats.line1Gap.toLocaleString()})
                            </span>
                          </div>
                          <div className="flex justify-between items-center gap-1">
                            <span className="font-semibold">Line 2:</span>
                            <span className={`font-mono font-bold ${fgQtyStats.line2Gap < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {fgQtyStats.line2Act.toLocaleString()}/{fgQtyStats.line2Plan.toLocaleString()} ({fgQtyStats.line2Gap >= 0 ? '+' : ''}{fgQtyStats.line2Gap.toLocaleString()})
                            </span>
                          </div>
                          <div className="flex justify-between items-center gap-1">
                            <span className="font-semibold">Line 3:</span>
                            <span className={`font-mono font-bold ${fgQtyStats.line3Gap < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {fgQtyStats.line3Act.toLocaleString()}/{fgQtyStats.line3Plan.toLocaleString()} ({fgQtyStats.line3Gap >= 0 ? '+' : ''}{fgQtyStats.line3Gap.toLocaleString()})
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Bottom Section: OVERALL REMARKS CARD */}
                  <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm flex flex-col shrink-0">
                    <div className="flex items-center gap-1.5 text-indigo-600 font-black text-xs tracking-wider uppercase mb-1.5">
                      <span>💬</span>
                      <span>OVERALL REMARKS</span>
                    </div>
                    <div 
                      className="rounded-xl border-2 border-slate-600 bg-slate-500/10 p-3 text-slate-800 font-extrabold text-xs leading-relaxed min-h-[46px] flex items-center whitespace-pre-wrap"
                      title="Editable via Executive Remarks in the sidebar below"
                    >
                      {overallRemarks.trim() ? overallRemarks : ''}
                    </div>
                  </div>

                </div>

              </div>

              {/* Bottom Watermark / Verification Footer */}
              <div className="border-t border-slate-200 pt-2 flex justify-between items-center text-[8.5px] text-slate-500 font-extrabold uppercase tracking-wider">
                <div>ISA Manufacturing Execution System (MES) • Verification Code: {Math.random().toString(36).substring(2, 8).toUpperCase()} • © Resa Saptahanura</div>
                <div>16:9 WIDESCREEN PRESENTATION FORMAT</div>
              </div>

            </div>
          ) : (
            /* ================= STANDARD PORTRAIT LAYOUT ================= */
            <>
              {/* Top Branding Header */}
              <div className="flex justify-between items-start border-b pb-3 border-dashed border-slate-700/60">
                <div className="flex items-center space-x-3.5">
                  <img 
                    src={farrasiLogo} 
                    alt="Logo" 
                    className="h-9 w-9 rounded-lg object-contain bg-white p-0.5 border border-slate-200 shrink-0" 
                  />
                  <div>
                    <h1 className="text-lg font-black uppercase tracking-tight flex items-center gap-1.5">
                      ANALYSIS
                      <span className="text-[9px] px-1.5 py-0.5 bg-indigo-500 text-white rounded font-mono font-black tracking-widest leading-none">
                        STAGE: {stageFilter.toUpperCase()}
                      </span>
                    </h1>
                    <p className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider mt-0.5">
                      {activeBoardName} • {lineFilter === 'All' ? 'Combined Lines' : lineFilter}
                    </p>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-[8px] uppercase font-black text-slate-400 tracking-widest">EVALUATION PERIOD</div>
                  <div className="text-xs font-black uppercase mt-0.5">
                    {monthFilter === 'All' ? 'All Months' : parseLocalDate(`${monthFilter}-01`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                  </div>
                  <div className="text-[8px] font-semibold text-slate-400 mt-0.5">Generated: {new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                </div>
              </div>

              {/* Layout Container */}
              <div className="flex flex-col gap-4 my-4 overflow-visible">
                
                {/* Section A - Main Daily ANALYSIS Table (Full Width!) */}
                <div className="flex flex-col w-full">
                  <h3 className="text-xs font-black uppercase text-indigo-400 mb-2 tracking-wider flex items-center gap-1.5">
                    <span>📊</span> Daily Stage Tracking Log
                  </h3>

                  <div className="w-full border border-slate-700/40 rounded-xl">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className={`border-b text-[8.5px] font-black uppercase tracking-wider ${
                          theme === 'dark-slate' ? 'border-slate-800 bg-slate-900/60 text-slate-400' : 'border-slate-200 bg-slate-50 text-slate-550'
                        }`}>
                          <th className="py-2 px-2 text-center w-[50px]">Tanggal</th>
                          <th className="py-2 px-2 w-[70px]">Hari</th>
                          <th className="py-2 px-2">Planned Items</th>
                          <th className="py-2 px-2">Actual Items</th>
                          {stageFilter === 'fg' && (
                            <th className="py-2 px-2 w-[110px]">Quantity</th>
                          )}
                          <th className="py-2 px-2 w-[110px]">Should Be Done</th>
                          <th className="py-2 px-2 w-[110px]">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/40">
                        {reportData.map((day, idx) => {
                          const hasPlanned = day.plannedItems.length > 0;
                          const hasActual = day.actualItems.length > 0;

                          const targetsList = day.actualItems.map(act => {
                            const stages = stageDatesByOrderId.get(act.order.id) ?? calculateStageDueDates(act.order.dueDate, offDays, ovtDays);
                            let tDate = act.order.dueDate;
                            if (stageFilter === 'cutting') {
                              tDate = act.order.cuttingDueDate || stages.cuttingDueDate;
                            } else if (stageFilter === 'sewing') {
                              tDate = act.order.sewingDueDate || stages.sewingDueDate;
                            }
                            return formatFriendlyDateStr(tDate);
                          });

                          return (
                            <tr key={idx} className={`text-[9px] font-bold hover:bg-slate-800/10 ${
                              !hasPlanned && !hasActual ? 'opacity-40' : ''
                            }`}>
                              <td className="py-1.5 px-2 text-center font-black border-r border-slate-800/45 text-slate-400">
                                <div>{day.dayNum}</div>
                                {day.monthAbbr && (
                                  <div className="text-[7.5px] font-black uppercase text-indigo-400 tracking-wider -mt-0.5">{day.monthAbbr}</div>
                                )}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-800/45 text-slate-455 uppercase text-[8px]">
                                {day.dayName}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-800/45">
                                {day.plannedItems.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {day.plannedItems.map((p, i) => {
                                      const cantDeliver = isCantDeliver(p.order) || p.order.isMissed || isDeliveredNextMonth(p.order);
                                      const delayedNext = !!p.delayedNextMonth;
                                      const isDone = isOrderDoneOnStage(p.order, stageFilter);
                                      return (
                                        <span key={i} className={`px-1 py-0.5 rounded text-[8px] font-black border ${
                                          delayedNext
                                            ? theme === 'dark-slate'
                                              ? 'bg-amber-950/60 border-amber-700 text-amber-300'
                                              : 'bg-amber-100 border-amber-300 text-amber-800'
                                            : cantDeliver
                                            ? theme === 'dark-slate'
                                              ? 'bg-rose-950/70 border-rose-700 text-rose-300'
                                              : 'bg-rose-100 border-rose-300 text-rose-800'
                                            : isDone
                                            ? theme === 'dark-slate'
                                              ? 'bg-emerald-950/40 border-emerald-900 text-emerald-300'
                                              : 'bg-emerald-50 border-emerald-200 text-emerald-850'
                                            : theme === 'dark-slate'
                                              ? 'bg-slate-900 border-slate-800 text-slate-300'
                                              : 'bg-slate-50 border-slate-150 text-slate-700'
                                        }`}
                                        title={cantDeliver ? "Can't Deliver / Moved" : isDone ? "Stage Completed (Done)" : undefined}
                                        >
                                          {p.label}
                                        </span>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <span className="text-slate-600 text-[8px]">-</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-800/45">
                                {day.actualItems.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {day.actualItems.map((a, i) => (
                                      <span key={i} className={`px-1 py-0.5 rounded text-[8px] font-black border ${
                                        theme === 'dark-slate'
                                          ? 'bg-emerald-950/40 border-emerald-900 text-emerald-300'
                                          : 'bg-emerald-50 border-emerald-200 text-emerald-850'
                                      }`}>
                                        {a.label}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-slate-600 text-[8px]">-</span>
                                )}
                              </td>
                              {stageFilter === 'fg' && (
                                <td className="py-1.5 px-2 border-r border-slate-800/45 text-slate-455 font-mono text-[8.5px]">
                                  {day.actualItems.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {day.actualItems.map((a, i) => {
                                        const planQty = a.order.quantity || 0;
                                        const actQty = a.order.completedQty || 0;
                                        const isUnder = actQty < planQty;
                                        return (
                                          <span
                                            key={i}
                                            className={`px-1.5 py-0.5 rounded text-[8px] font-bold border font-mono ${
                                              theme === 'dark-slate'
                                                ? isUnder
                                                  ? 'bg-rose-950/40 border-rose-900 text-rose-300'
                                                  : 'bg-emerald-950/40 border-emerald-900 text-emerald-300'
                                                : isUnder
                                                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                                                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                            }`}
                                            title={`${a.label}: Plan ${planQty.toLocaleString()} / Actual ${actQty.toLocaleString()}`}
                                          >
                                            {planQty.toLocaleString()} / {actQty.toLocaleString()}
                                          </span>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <span className="text-slate-600 text-[8px]">-</span>
                                  )}
                                </td>
                              )}
                              <td className="py-1.5 px-2 border-r border-slate-800/45 text-slate-455 font-mono text-[8.5px]">
                                {targetsList.length > 0 ? targetsList.join(', ') : '-'}
                              </td>
                              <td className="py-1.5 px-2">
                                {day.actualItems.length > 0 ? (
                                  <div className="flex flex-col gap-1 items-start">
                                    {day.actualItems.map((a, i) => {
                                      const isUnplannedOrder = a.order?.isUnplanned || a.delayStatus === 'unplanned';
                                      const diff = a.daysDiff ?? 0;
                                      
                                      if (isUnplannedOrder) {
                                        return (
                                          <span key={i} className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-300 text-sky-600 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                                            • UNPLANNED
                                          </span>
                                        );
                                      } else if (a.delayStatus === 'early') {
                                        const diffText = diff !== 0 ? `-${Math.abs(diff)}` : '-1';
                                        return (
                                          <span key={i} className="px-2 py-0.5 rounded-full bg-purple-50 border border-purple-300 text-purple-600 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                                            • EARLY ({diffText})
                                          </span>
                                        );
                                      } else if (a.delayStatus === 'late') {
                                        const diffText = diff !== 0 ? `+${Math.abs(diff)}` : '+1';
                                        return (
                                          <span key={i} className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-300 text-rose-500 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                                            • LATE ({diffText})
                                          </span>
                                        );
                                      } else {
                                        return (
                                          <span key={i} className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-600 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                                            • ON TIME
                                          </span>
                                        );
                                      }
                                    })}
                                  </div>
                                ) : day.plannedItems.length > 0 ? (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-600 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                                    • NO INPUT
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-slate-400 font-extrabold text-[8.5px] leading-tight whitespace-nowrap inline-flex items-center gap-1">
                                    • NO ACTIVITY
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {reportData.length === 0 && (
                          <tr>
                            <td colSpan={stageFilter === 'fg' ? 7 : 6} className="py-10 text-center text-slate-500 font-extrabold italic text-xs">
                              No schedule items or working days found in selected month
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Section B - Two Columns */}
                <div className="grid grid-cols-12 gap-4 w-full overflow-visible">
                  
                  {/* Left Column - Missed Models & Unplanned Models (col-span-5) */}
                  <div className="col-span-5 flex flex-col space-y-3">
                    
                    {/* Missed Models */}
                    <div className={`flex-1 flex flex-col border p-3 rounded-xl ${theme === 'dark-slate' ? 'border-slate-800/50' : 'border-slate-200 bg-white'}`}>
                      <h4 className="text-[10px] font-black uppercase text-rose-450 tracking-wider mb-2 flex items-center gap-1 shrink-0">
                        <span className="text-xs">⚠️</span> MISSED MODEL
                      </h4>
                      <div className="w-full">
                        <table className="w-full text-left border-collapse text-[9px]">
                          <thead>
                            <tr className={`border-b text-[8px] font-black uppercase ${theme === 'dark-slate' ? 'border-slate-800 text-slate-455' : 'border-slate-300 text-slate-800'}`}>
                              <th className="pb-1 text-left">Order No</th>
                              <th className="pb-1 text-center w-[50px]">Tanggal</th>
                              <th className="pb-1 text-right">Reason</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/20">
                            {missedModels.map((item, i) => (
                              <tr key={i} className="hover:bg-slate-850/20 font-bold">
                                <td className={`py-1 font-black truncate max-w-[90px] ${theme === 'dark-slate' ? 'text-slate-300' : 'text-slate-900'}`}>{item.model}</td>
                                <td className={`py-1 text-center font-mono text-[8px] ${theme === 'dark-slate' ? 'text-slate-455' : 'text-slate-800'}`}>{formatFriendlyDateStr(item.plannedDate)}</td>
                                <td className={`py-1 text-right font-black italic text-[8.5px] ${theme === 'dark-slate' ? 'text-rose-400' : 'text-rose-600'}`}>
                                  {item.reason || '-'}
                                </td>
                              </tr>
                            ))}
                            {missedModels.length === 0 && (
                              <tr>
                                <td colSpan={3} className="py-6 text-center text-slate-650 font-extrabold italic text-[9px]">
                                  Perfect schedule match! No missed models.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Unplanned Models */}
                    <div className={`flex-1 flex flex-col border p-3 rounded-xl ${theme === 'dark-slate' ? 'border-slate-800/50' : 'border-slate-200 bg-white'}`}>
                      <h4 className="text-[10px] font-black uppercase text-purple-450 tracking-wider mb-2 flex items-center gap-1 shrink-0">
                        <span className="text-xs">✨</span> UNPLANNED MODEL
                      </h4>
                      <div className="w-full">
                        <table className="w-full text-left border-collapse text-[9px]">
                          <thead>
                            <tr className={`border-b text-[8px] font-black uppercase ${theme === 'dark-slate' ? 'border-slate-800 text-slate-455' : 'border-slate-300 text-slate-800'}`}>
                              <th className="pb-1 text-left">Order No</th>
                              <th className="pb-1 text-center w-[50px]">Date</th>
                              <th className="pb-1 text-right">Note</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/20">
                            {unplannedModels.map((item, i) => (
                              <tr key={i} className="hover:bg-slate-850/20 font-bold">
                                <td className={`py-1 font-black truncate max-w-[90px] ${theme === 'dark-slate' ? 'text-slate-300' : 'text-slate-900'}`}>{item.model}</td>
                                <td className={`py-1 text-center font-mono text-[8px] ${theme === 'dark-slate' ? 'text-slate-455' : 'text-slate-800'}`}>{formatFriendlyDateStr(item.actualDate)}</td>
                                <td className="py-1 text-right text-purple-450 font-black truncate max-w-[80px]" title={item.note}>{item.note}</td>
                              </tr>
                            ))}
                            {unplannedModels.length === 0 && (
                              <tr>
                                <td colSpan={3} className="py-6 text-center text-slate-650 font-extrabold italic text-[9px]">
                                  All processed items were planned!
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                  </div>

                  {/* Right Column - Accuracy Metrics, Remarks & Guidelines (col-span-7) */}
                  <div className="col-span-7 flex flex-col space-y-3">
                    
                    {/* Calculation Metrics Sheet */}
                    <div className={`border p-3 rounded-xl flex flex-col justify-between ${theme === 'dark-slate' ? 'border-slate-800/50' : 'border-slate-200 bg-white'}`}>
                      <div className="flex justify-between items-center mb-1.5 shrink-0">
                        <h4 className="text-[10px] font-black uppercase text-indigo-400 tracking-wider flex items-center gap-1">
                          <span>📉</span> Accuracy Metrics & Live Formula
                        </h4>
                        <span className={`text-[8px] font-black border px-1.5 py-0.5 rounded uppercase ${
                          theme === 'dark-slate' ? 'text-slate-455 bg-slate-900 border-slate-800' : 'text-slate-700 bg-slate-50 border-slate-200'
                        }`}>
                          Working Days: {metrics.workingDays}
                        </span>
                      </div>

                      <div className="w-full">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className={`border-b text-[7.5px] font-black uppercase tracking-wider ${theme === 'dark-slate' ? 'border-slate-800 text-slate-455' : 'border-slate-300 text-slate-800'}`}>
                              <th className="pb-1">Metric</th>
                              <th className="pb-1">Calculation Formula</th>
                              <th className="pb-1 text-right w-[50px]">Result</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/15">
                            {/* Strict Accuracy */}
                            <tr className="hover:bg-slate-850/10">
                              <td className="py-1">
                                <span className={`block text-[9px] font-black ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-900'}`}>Strict Accuracy</span>
                                <span className={`block text-[7.5px] font-semibold uppercase tracking-wider ${theme === 'dark-slate' ? 'text-slate-455' : 'text-slate-655'}`}>On-time over total planned</span>
                              </td>
                              <td className={`py-1 font-mono text-[8px] ${theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-700'}`}>
                                ON TIME ÷ Planned × 100 ({metrics.strictCalcText})
                              </td>
                              <td className={`py-1 text-right font-black text-xs ${theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-650'}`}>
                                {metrics.strictAccuracy}
                              </td>
                            </tr>

                            {/* Acceptable Accuracy */}
                            <tr className="hover:bg-slate-850/10">
                              <td className="py-1">
                                <span className={`block text-[9px] font-black ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-900'}`}>Acceptable Accuracy</span>
                                <span className={`block text-[7.5px] font-semibold uppercase tracking-wider ${theme === 'dark-slate' ? 'text-slate-455' : 'text-slate-655'}`}>(On-time + Early) lots ratio</span>
                              </td>
                              <td className={`py-1 font-mono text-[8px] ${theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-700'}`}>
                                (OT+ERL) ÷ Planned ({metrics.acceptableCalcText})
                              </td>
                              <td className={`py-1 text-right font-black text-xs ${theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-650'}`}>
                                {metrics.acceptableAccuracy}
                              </td>
                            </tr>

                            {/* Late Rate */}
                            <tr className="hover:bg-slate-850/10">
                              <td className="py-1">
                                <span className={`block text-[9px] font-black ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-900'}`}>Late Rate</span>
                                <span className={`block text-[7.5px] font-semibold uppercase tracking-wider ${theme === 'dark-slate' ? 'text-slate-455' : 'text-slate-655'}`}>Delayed delivery ratio</span>
                              </td>
                              <td className={`py-1 font-mono text-[8px] ${theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-700'}`}>
                                LATE ÷ Planned × 100 ({metrics.lateCalcText})
                              </td>
                              <td className={`py-1 text-right font-black text-xs ${theme === 'dark-slate' ? 'text-rose-400' : 'text-rose-650'}`}>
                                {metrics.lateRate}
                              </td>
                            </tr>

                            {/* Items Delivered Rate */}
                            <tr className="hover:bg-slate-850/10">
                              <td className="py-1">
                                <span className={`block text-[9px] font-black ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-900'}`}>Items Delivered Rate</span>
                                <span className={`block text-[7.5px] font-semibold uppercase tracking-wider ${theme === 'dark-slate' ? 'text-slate-455' : 'text-slate-655'}`}>Models completion rate</span>
                              </td>
                              <td className={`py-1 font-mono text-[8px] ${theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-700'}`}>
                                Delivered ÷ Planned ({metrics.deliveredCalcText})
                              </td>
                              <td className={`py-1 text-right font-black text-xs ${theme === 'dark-slate' ? 'text-indigo-400' : 'text-indigo-650'}`}>
                                {metrics.deliveredRate}
                              </td>
                            </tr>

                            {/* Items Missed Rate */}
                            <tr className="hover:bg-slate-850/10">
                              <td className="py-1">
                                <span className={`block text-[9px] font-black ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-900'}`}>Items Missed Rate</span>
                                <span className={`block text-[7.5px] font-semibold uppercase tracking-wider ${theme === 'dark-slate' ? 'text-slate-455' : 'text-slate-655'}`}>Missed/pending ratio</span>
                              </td>
                              <td className={`py-1 font-mono text-[8px] ${theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-700'}`}>
                                Missed ÷ Planned × 100 ({metrics.missedCalcText})
                              </td>
                              <td className={`py-1 text-right font-black text-xs ${theme === 'dark-slate' ? 'text-rose-455' : 'text-rose-650'}`}>
                                {metrics.missedRate}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* QTY GAP (FG ONLY) FOR COMPACT / PRINT */}
                    {stageFilter === 'fg' && fgQtyStats && (
                      <div className={`mt-3 border p-2.5 rounded-xl flex flex-col shrink-0 text-left ${
                        theme === 'dark-slate' ? 'bg-slate-900/20 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-800'
                      }`}>
                        <div className="flex justify-between items-center mb-1">
                          <label className={`text-[8.5px] font-extrabold uppercase tracking-wider flex items-center gap-1 ${
                            theme === 'dark-slate' ? 'text-indigo-400' : 'text-indigo-600'
                          }`}>
                            <span>📦</span> FG Quantity Gap
                          </label>
                          <span className={`text-[8px] font-black px-1.5 py-0.5 rounded border font-mono ${
                            fgQtyStats.gap < 0
                              ? theme === 'dark-slate' ? 'bg-rose-950/40 border-rose-900 text-rose-300' : 'bg-rose-50 border-rose-200 text-rose-700'
                              : theme === 'dark-slate' ? 'bg-emerald-950/40 border-emerald-900 text-emerald-300' : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          }`}>
                            Gap: {fgQtyStats.gap >= 0 ? '+' : ''}{fgQtyStats.gap.toLocaleString()} pcs ({fgQtyStats.fulfillmentRate}%)
                          </span>
                        </div>
                        <div className="text-[8px] font-bold text-slate-450 font-mono flex justify-between items-center">
                          <span>Plan: {fgQtyStats.totalPlanQty.toLocaleString()} pcs</span>
                          <span className={fgQtyStats.gap < 0 ? 'text-rose-500' : 'text-emerald-500'}>
                            Actual: {fgQtyStats.totalActQty.toLocaleString()} pcs
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Overall Remarks View */}
                    <div className={`mt-3 border border-slate-800/50 p-3 rounded-xl flex flex-col shrink-0 text-left ${
                      theme === 'dark-slate' ? 'bg-slate-900/10 text-slate-300' : 'bg-slate-50/30 text-slate-800'
                    }`}>
                      <label className={`text-[8.5px] font-extrabold uppercase tracking-wider mb-1 flex items-center gap-1 ${
                        theme === 'dark-slate' ? 'text-slate-455' : 'text-slate-600'
                      }`}>
                        <span>💬</span> Overall Remarks
                      </label>
                      <div className="text-[9px] font-bold p-2 min-h-[48px] bg-slate-950/45 rounded-lg border border-slate-850 leading-relaxed whitespace-pre-wrap">
                        {overallRemarks.trim() ? overallRemarks : ''}
                      </div>
                    </div>

                    {/* Official Guidelines */}
                    <div className={`mt-3 pt-2 border-t flex items-start gap-1.5 text-[8px] leading-normal shrink-0 ${
                      theme === 'dark-slate'
                        ? 'border-slate-800 text-slate-455'
                        : 'border-slate-200 text-slate-500'
                    }`}>
                      <span className="text-xs shrink-0 leading-none">📌</span>
                      <div>
                        <span className={`font-extrabold uppercase tracking-wider block mb-0.5 ${
                          theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-800'
                        }`}>
                          Official Stage Definitions & Rules
                        </span>
                        <span className="block font-semibold">
                          1. <span className={`font-extrabold ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-800'}`}>Cutting Date</span> berdasarkan terbitnya tiket cutting • 
                          2. <span className={`font-extrabold ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-800'}`}>Sewing Date</span> berdasarkan input d Janet • 
                          3. <span className={`font-extrabold ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-800'}`}>FG Date</span> berdasarkan terbitnya laporan pengiriman gudang
                        </span>
                      </div>
                    </div>

                  </div>

                </div>

              </div>

              {/* Print Footer Acknowledgement */}
              <div className="border-t pt-3.5 border-dashed border-slate-700/60 flex justify-between items-center text-[8.5px] text-slate-500 font-extrabold uppercase tracking-widest">
                <div>ISA Manufacturing Execution System (MES) • Verification Code: {Math.random().toString(36).substring(2, 8).toUpperCase()} • © Resa Saptahanura</div>
                <div>Page 1 of 1 • Single-Sheet Portrait Format</div>
              </div>
            </>
          )}

        </div>
      </div>
      )}

      {/* VISIBLE RESPONSIVE INTERACTIVE DASHBOARD VIEW */}
      <div className={`p-6 flex flex-col gap-6 overflow-auto ${
        theme === 'dark-slate' ? 'bg-slate-950 text-white' : 'bg-slate-50 text-slate-900'
      } ${isEmbedded ? '' : 'flex-1 min-h-0'}`}>

        {activeSubmenu === 'cascading_lead_time' ? (
          /* ========================================================================= */
          /* =================== CASCADING LEAD TIME MATRIX DASHBOARD ================= */
          /* ========================================================================= */
          <div className="flex flex-col gap-6 w-full">
            
            {/* Dashboard Dynamic KPI Widgets Grid (Collapsible behind KPIs toggle) */}
            {showKpiSummary && (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
              
              {/* KPI Widget 1: Strict Accuracy */}
              <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-lg">🎯</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-emerald-500/10 text-emerald-500">
                    Strict
                  </span>
                </div>
                <div>
                  <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-650'}`}>
                    {cascadingReportData.metrics.activeStrictPct}%
                  </div>
                  <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">Strict Accuracy</div>
                  <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">
                    Exact target lead time ({cascadingViewStage === 'sewing' ? '≤2d' : cascadingViewStage === 'fg' ? '≤3d' : '≤5d'})
                  </div>
                </div>
              </div>

              {/* KPI Widget 2: Acceptable Accuracy */}
              <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-lg">⭐</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-emerald-500/10 text-emerald-500">
                    Acceptable
                  </span>
                </div>
                <div>
                  <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-650'}`}>
                    {cascadingReportData.metrics.activeAcceptablePct}%
                  </div>
                  <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">Acceptable Ratio</div>
                  <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">
                    OT + Early ({cascadingReportData.metrics.activeStrictCount + cascadingReportData.metrics.activeEarlyCount} lots)
                  </div>
                </div>
              </div>

              {/* KPI Widget 3: Late Rate */}
              <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-lg">🚨</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-rose-500/10 text-rose-500">
                    Lateness
                  </span>
                </div>
                <div>
                  <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-rose-400' : 'text-rose-650'}`}>
                    {cascadingReportData.metrics.activeLatePct}%
                  </div>
                  <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">Late Rate</div>
                  <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">
                    Delayed beyond target ({cascadingReportData.metrics.activeLateCount} lots)
                  </div>
                </div>
              </div>

              {/* KPI Widget 4: Stage Completion */}
              <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-lg">📦</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-indigo-500/10 text-indigo-500">
                    Completion
                  </span>
                </div>
                <div>
                  <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-indigo-400' : 'text-indigo-650'}`}>
                    {cascadingReportData.metrics.activeCompletedPct}%
                  </div>
                  <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">Stage Completion</div>
                  <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">
                    {cascadingReportData.metrics.activeCompletedCount} of {cascadingReportData.metrics.evaluatedTotal} lots processed
                  </div>
                </div>
              </div>

              {/* KPI Widget 5: In-Progress / Pending */}
              <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-lg">⏳</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-amber-500/10 text-amber-500">
                    Pending
                  </span>
                </div>
                <div>
                  <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-amber-400' : 'text-amber-650'}`}>
                    {cascadingReportData.metrics.activePendingPct}%
                  </div>
                  <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">In-Progress Rate</div>
                  <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">
                    {cascadingReportData.metrics.activePendingCount} lots awaiting stage completion
                  </div>
                </div>
              </div>

            </div>
            )}

            {/* Bento Grid layout columns (Matching Production Performance architecture) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full items-start">
              
              {/* Main daily tracking log table - Spans 8 cols */}
              <div className={`lg:col-span-8 p-4 rounded-2xl border shadow-3xs flex flex-col gap-3 overflow-hidden ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className={`text-sm font-black uppercase tracking-wider flex items-center gap-2 ${
                  theme === 'dark-slate' ? 'text-indigo-400' : 'text-indigo-600'
                }`}>
                  <span>📊</span>
                  {cascadingViewStage === 'sewing'
                    ? '🧵 Sewing Pipeline Matrix (Cut + 2d)'
                    : cascadingViewStage === 'fg'
                    ? '📦 FG Pipeline Matrix (Sew + 3d)'
                    : 'Cascading Lead Time Matrix'}
                </h3>
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Item Identifier Toggle: No. Order vs Model Name */}
                  <div className={`flex items-center rounded-lg border p-0.5 text-[9px] font-extrabold uppercase ${
                    theme === 'dark-slate' ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-slate-100'
                  }`}>
                    <button
                      type="button"
                      onClick={() => setCascadingItemDisplayMode('order_number')}
                      className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                        cascadingItemDisplayMode === 'order_number'
                          ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-2xs font-black'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                      title="Display Order Number (PO Number) on badges"
                    >
                      No. Order
                    </button>
                    <button
                      type="button"
                      onClick={() => setCascadingItemDisplayMode('model_name')}
                      className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                        cascadingItemDisplayMode === 'model_name'
                          ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-2xs font-black'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                      title="Display Model / Style Name on badges"
                    >
                      Model Name
                    </button>
                  </div>

                  {/* Table Width Sizing Toggle */}
                  <div className={`flex items-center rounded-lg border p-0.5 text-[9px] font-extrabold uppercase ${
                    theme === 'dark-slate' ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-slate-100'
                  }`}>
                    <button
                      type="button"
                      onClick={() => setMatrixWidthMode('compact')}
                      className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                        matrixWidthMode === 'compact'
                          ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-2xs font-black'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                      title="Optimized compact width (1100px) so columns are tightly proportioned"
                    >
                      Compact Fit
                    </button>
                    <button
                      type="button"
                      onClick={() => setMatrixWidthMode('full')}
                      className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                        matrixWidthMode === 'full'
                          ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-2xs font-black'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                      title="Expand to full screen container width"
                    >
                      Full Width
                    </button>
                  </div>

                  {/* Active Days Filter Toggle */}
                  <button
                    type="button"
                    onClick={() => setFilterActiveDaysOnly(!filterActiveDaysOnly)}
                    className={`text-[9.5px] font-black px-2.5 py-0.5 rounded-md uppercase border transition-all cursor-pointer flex items-center gap-1 ${
                      filterActiveDaysOnly
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : theme === 'dark-slate'
                        ? 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-750'
                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                    }`}
                    title="Toggle between all calendar days and days with active pipeline events"
                  >
                    <span>{filterActiveDaysOnly ? '⚡ Active Only' : '📅 All Days'}</span>
                  </button>

                  <span className={`text-[9.5px] font-black px-2 py-0.5 rounded-md uppercase border ${
                    theme === 'dark-slate' ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}>
                    Scope: {actualScope === 'scheduled-month' ? 'Scheduled Month' : 'All Actuals'}
                  </span>
                  <span className={`text-[9.5px] font-black px-2 py-0.5 rounded-md uppercase border ${
                    theme === 'dark-slate' ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}>
                    Range: {calendarRangeMode === 'until-last-po' ? 'Until PO' : calendarRangeMode === 'strict-month' ? '1 Month Only' : 'Full Month'}
                  </span>
                  <span className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase ${
                    theme === 'dark-slate' ? 'bg-slate-850 text-indigo-305' : 'bg-indigo-50 text-indigo-700'
                  }`}>
                    {displayedDailyMatrix.length} Days {filterActiveDaysOnly ? 'Active' : 'in Period'}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800/10 relative">
                <div ref={cascadingMatrixTableContainerRef} className="relative min-w-full inline-block align-middle">
                  <table className="w-full text-left border-collapse text-xs min-w-[760px] table-fixed">
                  <thead>
                    <tr className={`border-b text-[10.5px] font-black uppercase tracking-wider ${
                      theme === 'dark-slate' ? 'border-slate-800 bg-slate-950/40 text-slate-400' : 'border-slate-200 bg-slate-50/70 text-slate-500'
                    }`}>
                      <th className="py-2.5 px-3 text-center w-[68px]">DATE</th>
                      <th className="py-2.5 px-3 w-[88px]">DAY</th>
                      <th className="py-2.5 px-3 w-[26%] min-w-[170px]">
                        {cascadingItemDisplayMode === 'order_number' ? 'PLANNED NO. ORDER' : 'PLANNED MODELS'}
                      </th>
                      <th className="py-2.5 px-3 w-[26%] min-w-[170px]">
                        {cascadingItemDisplayMode === 'order_number' ? 'ACTUAL OUTPUT (NO. ORDER)' : 'ACTUAL OUTPUT'}
                      </th>
                      <th className="py-2.5 px-3 w-[125px] text-center">QUANTITY</th>
                      <th className="py-2.5 px-3 w-[115px] text-center">TARGET DATE</th>
                      <th className="py-2.5 px-3 w-[150px] text-center">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/10 font-bold">
                    {displayedDailyMatrix.map((day, idx) => {
                      const isSewing = cascadingViewStage === 'sewing';
                      const isFG = cascadingViewStage === 'fg';

                      const plannedItems = isSewing 
                        ? day.sewTargetItems 
                        : isFG 
                        ? day.fgTargetItems 
                        : [...day.sewTargetItems, ...day.fgTargetItems];

                      const actualItems = isSewing
                        ? day.sewActualItems
                        : isFG
                        ? day.fgActualItems
                        : [...day.sewActualItems, ...day.fgActualItems];

                      const hasAny = plannedItems.length > 0 || actualItems.length > 0;

                      return (
                        <tr 
                          key={idx} 
                          className={`hover:bg-indigo-500/[0.03] transition-colors ${
                            !hasAny ? 'opacity-40' : ''
                          }`}
                        >
                          {/* DATE */}
                          <td className={`px-3 text-center border-r border-slate-800/10 whitespace-nowrap ${hasAny ? 'py-2.5' : 'py-1.5'}`}>
                            <div className="text-sm font-black text-slate-700 dark:text-slate-200 leading-tight">
                              {String(day.dayNum).padStart(2, '0')}
                            </div>
                            {day.monthAbbr && (
                              <div className="text-[9px] font-black uppercase text-purple-600 dark:text-purple-400 tracking-wider">
                                {day.monthAbbr}
                              </div>
                            )}
                          </td>

                          {/* DAY */}
                          <td className={`px-3 font-black text-slate-850 dark:text-white uppercase text-[11px] border-r border-slate-800/10 ${hasAny ? 'py-2.5' : 'py-1.5'}`}>
                            {day.dayName}
                          </td>

                          {/* PLANNED NO. ORDER / MODELS */}
                          <td className={`px-3 border-r border-slate-800/10 ${hasAny ? 'py-2.5' : 'py-1.5'}`}>
                            {plannedItems.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5 items-center">
                                {plannedItems.map((item, i) => {
                                  const isHighlighted = hoveredOrderNumber === item.orderNumber;
                                  const isDone = isOrderDoneOnStage(item.order, isFG ? 'fg' : isSewing ? 'sewing' : 'fg');
                                  return (
                                    <span 
                                      key={i} 
                                      data-order-number={item.orderNumber}
                                      data-pill-type="plan"
                                      data-cascading-order={item.orderNumber}
                                      data-cascading-type="plan"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedOrderForDetail(item.order);
                                      }}
                                      onMouseEnter={() => {
                                        setHoveredOrderNumber(item.orderNumber);
                                        setHoveredPillMeta({
                                          orderNumber: item.orderNumber,
                                          sourceType: 'plan',
                                          tableContext: 'cascading',
                                          order: item.order
                                        });
                                      }}
                                      onMouseLeave={() => {
                                        setHoveredOrderNumber(null);
                                        setHoveredPillMeta(null);
                                      }}
                                      className={`px-2 py-0.5 rounded text-[10.5px] font-black border leading-tight font-mono tracking-tight transition-all duration-150 cursor-pointer select-none ${
                                        isHighlighted
                                          ? 'bg-amber-300 text-slate-950 border-amber-400 dark:bg-amber-300 dark:text-slate-950 dark:border-amber-400 shadow-md ring-2 ring-amber-400/80 scale-[1.04] z-20'
                                          : isDone
                                          ? 'border-emerald-300 bg-emerald-50/70 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-700 dark:text-emerald-300 hover:border-emerald-500 hover:scale-[1.02]'
                                          : 'border-indigo-200/80 bg-indigo-50/50 text-indigo-900 dark:bg-slate-950 dark:border-slate-800 dark:text-indigo-300 hover:border-indigo-400 hover:scale-[1.02]'
                                      }`}
                                      title={cascadingItemDisplayMode === 'order_number'
                                        ? `Model: ${item.styleCode} • ${item.quantity.toLocaleString()} pcs${isDone ? ' (Stage Completed)' : ''} • Click for details`
                                        : `PO: ${item.orderNumber} • ${item.quantity.toLocaleString()} pcs${isDone ? ' (Stage Completed)' : ''} • Click for details`}
                                    >
                                      {cascadingItemDisplayMode === 'order_number' ? item.orderNumber : item.styleCode}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-slate-350 dark:text-slate-650 font-bold text-xs pl-1">—</span>
                            )}
                          </td>

                          {/* ACTUAL OUTPUT */}
                          <td className={`px-3 border-r border-slate-800/10 ${hasAny ? 'py-2.5' : 'py-1.5'}`}>
                            {actualItems.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5 items-center">
                                {actualItems.map((item, i) => {
                                  const isHighlighted = hoveredOrderNumber === item.orderNumber;
                                  return (
                                    <span 
                                      key={i} 
                                      data-order-number={item.orderNumber}
                                      data-pill-type="actual"
                                      data-cascading-order={item.orderNumber}
                                      data-cascading-type="actual"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedOrderForDetail(item.order);
                                      }}
                                      onMouseEnter={() => {
                                        setHoveredOrderNumber(item.orderNumber);
                                        setHoveredPillMeta({
                                          orderNumber: item.orderNumber,
                                          sourceType: 'actual',
                                          tableContext: 'cascading',
                                          order: item.order
                                        });
                                      }}
                                      onMouseLeave={() => {
                                        setHoveredOrderNumber(null);
                                        setHoveredPillMeta(null);
                                      }}
                                      className={`px-2 py-0.5 rounded text-[10.5px] font-black border leading-tight font-mono tracking-tight transition-all duration-150 cursor-pointer select-none ${
                                        isHighlighted
                                          ? 'bg-amber-300 text-slate-950 border-amber-400 dark:bg-amber-300 dark:text-slate-950 dark:border-amber-400 shadow-md ring-2 ring-amber-400/80 scale-[1.04] z-20'
                                          : 'border-emerald-300 bg-emerald-50/70 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-700 dark:text-emerald-300 hover:border-emerald-500 hover:scale-[1.02]'
                                      }`}
                                      title={cascadingItemDisplayMode === 'order_number'
                                        ? `Model: ${item.styleCode} • Qty: ${item.quantity.toLocaleString()} • Click for details`
                                        : `PO: ${item.orderNumber} • Click for details`}
                                    >
                                      {cascadingItemDisplayMode === 'order_number' ? item.orderNumber : item.styleCode}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-slate-350 dark:text-slate-650 font-bold text-xs pl-1">—</span>
                            )}
                          </td>

                          {/* QUANTITY */}
                          <td className={`px-3 border-r border-slate-800/10 text-center ${hasAny ? 'py-2.5' : 'py-1.5'}`}>
                            {actualItems.length > 0 ? (
                              <div className="flex flex-col gap-1 items-center justify-center">
                                {actualItems.map((item, i) => {
                                  const planQty = item.quantity || 0;
                                  const actQty = item.order?.completedQty ?? item.quantity;
                                  const isUnder = actQty < planQty;
                                  return (
                                    <span
                                      key={i}
                                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-black border leading-tight ${
                                        isUnder
                                          ? 'border-rose-300 bg-rose-50/60 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                                          : 'border-emerald-300 bg-emerald-50/60 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                      }`}
                                    >
                                      {planQty.toLocaleString()} / {actQty.toLocaleString()}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-slate-350 dark:text-slate-650 font-bold text-xs">—</span>
                            )}
                          </td>

                          {/* TARGET DATE */}
                          <td className={`px-3 border-r border-slate-800/10 font-mono font-bold text-[11px] text-slate-850 dark:text-slate-100 text-center ${hasAny ? 'py-2.5' : 'py-1.5'}`}>
                            {actualItems.length > 0 ? (
                              <div className="flex flex-col gap-1 items-center justify-center">
                                {actualItems.map((item, i) => {
                                  const targetDate = isFG 
                                    ? item.fgTargetDate 
                                    : isSewing 
                                    ? item.sewTargetDate 
                                    : (item.fgTargetDate || item.sewTargetDate);
                                  return (
                                    <span key={i} className="py-0.5 leading-tight whitespace-nowrap">
                                      {formatFriendlyDateStr(targetDate)}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-slate-350 dark:text-slate-650 font-bold text-xs">—</span>
                            )}
                          </td>

                          {/* STATUS */}
                          <td className={`px-3 text-center ${hasAny ? 'py-2.5' : 'py-1.5'}`}>
                            {actualItems.length > 0 ? (
                              <div className="flex flex-col gap-1 items-center justify-center">
                                {actualItems.map((item, i) => {
                                  const status = isFG ? item.fgStatus : isSewing ? item.sewStatus : (item.fgStatus !== 'pending' ? item.fgStatus : item.sewStatus);
                                  const variance = isFG ? item.fgVarianceDays : isSewing ? item.sewVarianceDays : (item.fgVarianceDays ?? item.sewVarianceDays);

                                  if (status === 'early') {
                                    return (
                                      <span 
                                        key={i} 
                                        className="px-2.5 py-0.5 rounded-full text-[9px] font-black border border-purple-300 bg-purple-50 text-purple-700 dark:border-purple-800 dark:bg-purple-950/40 dark:text-purple-300 inline-flex items-center gap-1 uppercase whitespace-nowrap"
                                      >
                                        <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
                                        EARLY ({variance !== null && variance !== undefined ? `-${Math.abs(variance)}` : ''})
                                      </span>
                                    );
                                  }
                                  if (status === 'ontime') {
                                    return (
                                      <span 
                                        key={i} 
                                        className="px-2.5 py-0.5 rounded-full text-[9px] font-black border border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 inline-flex items-center gap-1 uppercase whitespace-nowrap"
                                      >
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                        ON TIME
                                      </span>
                                    );
                                  }
                                  if (status === 'late') {
                                    return (
                                      <span 
                                        key={i} 
                                        className="px-2.5 py-0.5 rounded-full text-[9px] font-black border border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 inline-flex items-center gap-1 uppercase whitespace-nowrap"
                                      >
                                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                                        LATE (+{variance !== null && variance !== undefined ? Math.abs(variance) : 1})
                                      </span>
                                    );
                                  }
                                  return (
                                    <span 
                                      key={i} 
                                      className="px-2.5 py-0.5 rounded-full text-[9px] font-bold border border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 inline-flex items-center gap-1 uppercase whitespace-nowrap"
                                    >
                                      <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                      IN PROGRESS
                                    </span>
                                  );
                                })}
                              </div>
                            ) : plannedItems.length > 0 ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[9px] font-bold border border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 inline-flex items-center gap-1 uppercase">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                PENDING
                              </span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500 text-[9.5px] italic font-semibold">
                                ● No Activity
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}

                    {displayedDailyMatrix.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-slate-500 font-extrabold italic text-xs">
                          {filterActiveDaysOnly 
                            ? 'No active cascading events found for the selected period' 
                            : 'No cascading activity found for the selected period'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>

                {/* Dynamic connecting line between Planned and Actual pill on hover */}
                {connectionLineCoords && (
                  <svg
                    className="absolute inset-0 pointer-events-none w-full h-full z-30 overflow-visible"
                    style={{ width: '100%', height: '100%' }}
                  >
                    <defs>
                      <filter id="cascading-purple-glow" x="-20%" y="-20%" width="140%" height="140%">
                        <feDropShadow dx="0" dy="1" stdDeviation="1.5" floodColor="#7c3aed" floodOpacity="0.4" />
                      </filter>
                    </defs>
                    
                    {/* Subtle shadow track line */}
                    <line
                      x1={connectionLineCoords.x1}
                      y1={connectionLineCoords.y1}
                      x2={connectionLineCoords.x2}
                      y2={connectionLineCoords.y2}
                      stroke="#581c87"
                      strokeWidth="3.5"
                      strokeOpacity="0.15"
                      strokeLinecap="round"
                    />

                    {/* Main thin purple line matching user design */}
                    <line
                      x1={connectionLineCoords.x1}
                      y1={connectionLineCoords.y1}
                      x2={connectionLineCoords.x2}
                      y2={connectionLineCoords.y2}
                      stroke="#7c3aed"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      filter="url(#cascading-purple-glow)"
                    />

                    {/* Endpoint node on Planned pill */}
                    <circle
                      cx={connectionLineCoords.x1}
                      cy={connectionLineCoords.y1}
                      r="3.5"
                      fill="#7c3aed"
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />

                    {/* Endpoint node on Actual pill */}
                    <circle
                      cx={connectionLineCoords.x2}
                      cy={connectionLineCoords.y2}
                      r="3.5"
                      fill="#7c3aed"
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                  </svg>
                )}

                {/* Floating Tooltip informing where the counterpart pill is when outside filter or far away */}
                {hoveredPillTooltip && hoveredPillMeta?.tableContext === 'cascading' && (
                  <div
                    className="absolute pointer-events-none z-40 transform -translate-x-1/2 -translate-y-full mb-2 transition-all duration-150 animate-in fade-in zoom-in-95"
                    style={{
                      left: hoveredPillTooltip.x,
                      top: Math.max(hoveredPillTooltip.y - 8, 32),
                    }}
                  >
                    <div className="bg-slate-900/95 dark:bg-slate-850 text-white text-[11px] font-black px-3 py-1.5 rounded-xl shadow-2xl border border-indigo-500/50 flex items-center gap-1.5 whitespace-nowrap backdrop-blur-xs">
                      <span className="text-amber-400">{hoveredPillTooltip.icon}</span>
                      <span className="text-slate-300 font-extrabold">{hoveredPillTooltip.label}:</span>
                      <span className="text-amber-300 font-mono font-black">{hoveredPillTooltip.dateStr}</span>
                      {hoveredPillTooltip.extra && (
                        <span className="text-slate-300 font-bold text-[9px] bg-indigo-950/80 dark:bg-slate-800 px-2 py-0.5 rounded-full border border-indigo-500/30">
                          {hoveredPillTooltip.extra}
                        </span>
                      )}
                    </div>
                    <div className="w-2.5 h-2.5 bg-slate-900 dark:bg-slate-850 border-r border-b border-indigo-500/50 rotate-45 mx-auto -mt-1.5" />
                  </div>
                )}
              </div>
            </div>
          </div>

              {/* Sidebar configuration & analysis components - Spans 4 cols */}
              <div className="lg:col-span-4 flex flex-col gap-6">
                
                {/* Accuracy Metrics & Live Formula Card */}
                <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-4 ${
                  theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-indigo-500 font-black text-xs tracking-wider uppercase">
                      <span>📉</span>
                      <span>ACCURACY METRICS & LIVE FORMULA</span>
                    </div>
                    <div className="px-2.5 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-mono font-black text-[9px] rounded-full uppercase">
                      SCOPE: {cascadingReportData.metrics.evaluatedTotal} LOTS
                    </div>
                  </div>

                  <div className={`w-full border rounded-xl overflow-hidden ${
                    theme === 'dark-slate' ? 'border-slate-800 bg-slate-950/40' : 'border-slate-200 bg-white'
                  }`}>
                    <table className="w-full text-left border-collapse text-[9.5px] font-bold">
                      <thead>
                        <tr className={`border-b text-[8px] font-extrabold uppercase tracking-wider ${
                          theme === 'dark-slate' ? 'bg-slate-900 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}>
                          <th className="py-1 px-2.5 w-[140px]">METRIC</th>
                          <th className="py-1 px-2.5">CALCULATION FORMULA</th>
                          <th className="py-1 px-2.5 text-right w-[65px]">RESULT</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${theme === 'dark-slate' ? 'divide-slate-800/60' : 'divide-slate-100'}`}>
                        <tr>
                          <td className="py-1 px-2.5">
                            <div className={`font-black text-[9.5px] ${theme === 'dark-slate' ? 'text-slate-100' : 'text-slate-900'}`}>Strict Accuracy</div>
                            <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">EXACT TARGET ({cascadingViewStage === 'sewing' ? '2D' : cascadingViewStage === 'fg' ? '3D' : '5D'})</div>
                          </td>
                          <td className="py-1 px-2.5 text-slate-500 dark:text-slate-400 font-mono text-[8.5px]">
                            {cascadingReportData.metrics.activeStrictFormula}
                          </td>
                          <td className="py-1 px-2.5 text-right font-black text-xs font-mono text-emerald-600 dark:text-emerald-400">
                            {cascadingReportData.metrics.activeStrictPct}%
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1 px-2.5">
                            <div className={`font-black text-[9.5px] ${theme === 'dark-slate' ? 'text-slate-100' : 'text-slate-900'}`}>Acceptable Accuracy</div>
                            <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">(ON-TIME + EARLY) RATIO</div>
                          </td>
                          <td className="py-1 px-2.5 text-slate-500 dark:text-slate-400 font-mono text-[8.5px]">
                            {cascadingReportData.metrics.activeAcceptableFormula}
                          </td>
                          <td className="py-1 px-2.5 text-right font-black text-xs font-mono text-emerald-600 dark:text-emerald-400">
                            {cascadingReportData.metrics.activeAcceptablePct}%
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1 px-2.5">
                            <div className={`font-black text-[9.5px] ${theme === 'dark-slate' ? 'text-slate-100' : 'text-slate-900'}`}>Late Rate</div>
                            <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">DELAYED BEYOND TARGET</div>
                          </td>
                          <td className="py-1 px-2.5 text-slate-500 dark:text-slate-400 font-mono text-[8.5px]">
                            {cascadingReportData.metrics.activeLateFormula}
                          </td>
                          <td className="py-1 px-2.5 text-right font-black text-xs font-mono text-rose-600 dark:text-rose-400">
                            {cascadingReportData.metrics.activeLatePct}%
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1 px-2.5">
                            <div className={`font-black text-[9.5px] ${theme === 'dark-slate' ? 'text-slate-100' : 'text-slate-900'}`}>Early Rate</div>
                            <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">AHEAD OF SCHEDULE</div>
                          </td>
                          <td className="py-1 px-2.5 text-slate-500 dark:text-slate-400 font-mono text-[8.5px]">
                            {cascadingReportData.metrics.activeEarlyFormula}
                          </td>
                          <td className="py-1 px-2.5 text-right font-black text-xs font-mono text-purple-600 dark:text-purple-400">
                            {cascadingReportData.metrics.activeEarlyPct}%
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1 px-2.5">
                            <div className={`font-black text-[9.5px] ${theme === 'dark-slate' ? 'text-slate-100' : 'text-slate-900'}`}>Stage Completion</div>
                            <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">PROCESSED LOTS RATIO</div>
                          </td>
                          <td className="py-1 px-2.5 text-slate-500 dark:text-slate-400 font-mono text-[8.5px]">
                            {cascadingReportData.metrics.activeCompletedFormula}
                          </td>
                          <td className="py-1 px-2.5 text-right font-black text-xs font-mono text-indigo-600 dark:text-indigo-400">
                            {cascadingReportData.metrics.activeCompletedPct}%
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1 px-2.5">
                            <div className={`font-black text-[9.5px] ${theme === 'dark-slate' ? 'text-slate-100' : 'text-slate-900'}`}>In-Progress Rate</div>
                            <div className="text-[7.5px] text-slate-400 font-semibold uppercase tracking-tight">AWAITING STAGE COMPLETION</div>
                          </td>
                          <td className="py-1 px-2.5 text-slate-500 dark:text-slate-400 font-mono text-[8.5px]">
                            {cascadingReportData.metrics.activePendingFormula}
                          </td>
                          <td className="py-1 px-2.5 text-right font-black text-xs font-mono text-amber-600 dark:text-amber-400">
                            {cascadingReportData.metrics.activePendingPct}%
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Line 1, Line 2 & Line 3 Performance Comparison Card */}
                <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-3.5 ${
                  theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}>
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <span>🏭</span> LINE 1, 2 &amp; 3 PERFORMANCE
                    </h4>
                    <span className="text-[9px] font-bold text-slate-400 uppercase">
                      {lineFilter === 'All' ? 'Combined View' : `Filtered: ${lineFilter}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Line 1 */}
                    <div className={`p-3 rounded-xl border flex flex-col gap-2 ${
                      theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-indigo-500 uppercase">Line 1</span>
                        <span className="text-[9px] font-mono font-bold text-slate-400">
                          {cascadingReportData.metrics.line1Cascading.completedCount}/{cascadingReportData.metrics.line1Cascading.totalEval} Lots
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-800 text-[9px]">
                        <div>
                          <span className="text-[8px] text-slate-400 uppercase font-bold block">Compliance</span>
                          <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm">
                            {cascadingReportData.metrics.line1Cascading.acceptableAccuracy}
                          </span>
                        </div>
                        <div>
                          <span className="text-[8px] text-slate-400 uppercase font-bold block">Late Rate</span>
                          <span className="font-mono font-black text-rose-600 dark:text-rose-400 text-sm">
                            {cascadingReportData.metrics.line1Cascading.lateRate}
                          </span>
                        </div>
                      </div>
                      <div className="text-[8px] text-slate-400 font-semibold flex justify-between pt-1 border-t border-slate-100 dark:border-slate-850">
                        <span>OT: {cascadingReportData.metrics.line1Cascading.strictAccuracy}</span>
                        <span>Early: {cascadingReportData.metrics.line1Cascading.earlyRate}</span>
                      </div>
                    </div>

                    {/* Line 2 */}
                    <div className={`p-3 rounded-xl border flex flex-col gap-2 ${
                      theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-indigo-500 uppercase">Line 2</span>
                        <span className="text-[9px] font-mono font-bold text-slate-400">
                          {cascadingReportData.metrics.line2Cascading.completedCount}/{cascadingReportData.metrics.line2Cascading.totalEval} Lots
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-800 text-[9px]">
                        <div>
                          <span className="text-[8px] text-slate-400 uppercase font-bold block">Compliance</span>
                          <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm">
                            {cascadingReportData.metrics.line2Cascading.acceptableAccuracy}
                          </span>
                        </div>
                        <div>
                          <span className="text-[8px] text-slate-400 uppercase font-bold block">Late Rate</span>
                          <span className="font-mono font-black text-rose-600 dark:text-rose-400 text-sm">
                            {cascadingReportData.metrics.line2Cascading.lateRate}
                          </span>
                        </div>
                      </div>
                      <div className="text-[8px] text-slate-400 font-semibold flex justify-between pt-1 border-t border-slate-100 dark:border-slate-850">
                        <span>OT: {cascadingReportData.metrics.line2Cascading.strictAccuracy}</span>
                        <span>Early: {cascadingReportData.metrics.line2Cascading.earlyRate}</span>
                      </div>
                    </div>

                    {/* Line 3 */}
                    <div className={`p-3 rounded-xl border flex flex-col gap-2 ${
                      theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-amber-500 uppercase">Line 3</span>
                        <span className="text-[9px] font-mono font-bold text-slate-400">
                          {cascadingReportData.metrics.line3Cascading.completedCount}/{cascadingReportData.metrics.line3Cascading.totalEval} Lots
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-800 text-[9px]">
                        <div>
                          <span className="text-[8px] text-slate-400 uppercase font-bold block">Compliance</span>
                          <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm">
                            {cascadingReportData.metrics.line3Cascading.acceptableAccuracy}
                          </span>
                        </div>
                        <div>
                          <span className="text-[8px] text-slate-400 uppercase font-bold block">Late Rate</span>
                          <span className="font-mono font-black text-rose-600 dark:text-rose-400 text-sm">
                            {cascadingReportData.metrics.line3Cascading.lateRate}
                          </span>
                        </div>
                      </div>
                      <div className="text-[8px] text-slate-400 font-semibold flex justify-between pt-1 border-t border-slate-100 dark:border-slate-850">
                        <span>OT: {cascadingReportData.metrics.line3Cascading.strictAccuracy}</span>
                        <span>Early: {cascadingReportData.metrics.line3Cascading.earlyRate}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Benchmark Guidelines & Pipeline Rules Card */}
                <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-3.5 ${
                  theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}>
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase text-indigo-500 tracking-wider flex items-center gap-1.5">
                      <span>📐</span> BENCHMARK RULES & PIPELINE
                    </h4>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div>
                      <span className="block text-[11px] font-black uppercase text-slate-700 dark:text-slate-300">
                        🧵 Sewing Target: Cut Actual + 2 Days
                      </span>
                      <p className="text-[10px] font-semibold text-slate-450 mt-0.5">
                        Production must initiate sewing within 2 factory working days of cutting completion.
                      </p>
                    </div>
                    <div>
                      <span className="block text-[11px] font-black uppercase text-slate-700 dark:text-slate-300">
                        📦 FG Target: Sew Actual + 3 Days
                      </span>
                      <p className="text-[10px] font-semibold text-slate-450 mt-0.5">
                        Finishing & packaging delivered to warehouse within 3 working days of sewing completion.
                      </p>
                    </div>
                    <div>
                      <span className="block text-[11px] font-black uppercase text-slate-700 dark:text-slate-300">
                        ⏱️ 5-Day Pipeline Benchmark
                      </span>
                      <p className="text-[10px] font-semibold text-slate-450 mt-0.5">
                        Factory calendar standard: 5 working days total pipeline. Sundays & factory off-days are excluded.
                      </p>
                    </div>
                  </div>

                  {/* Status Pill Color Legend */}
                  <div className={`pt-3 border-t flex flex-col gap-1.5 text-[10px] ${
                    theme === 'dark-slate' ? 'border-slate-800' : 'border-slate-100'
                  }`}>
                    <span className="text-slate-450 font-bold uppercase text-[9px]">Status Pill Color Code:</span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded border bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800 font-black text-[9.5px]">
                        Early (Ahead of Schedule)
                      </span>
                      <span className="px-2 py-0.5 rounded border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 font-black text-[9.5px]">
                        On-Time (Exact Target)
                      </span>
                      <span className="px-2 py-0.5 rounded border bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 font-black text-[9.5px]">
                        Late (Delayed Past Target)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Overall Executive Remarks Card */}
                <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-4 ${
                  theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}>
                  <div>
                    <h3 className="text-xs font-black uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                      <span>💬</span> EXECUTIVE REMARKS
                    </h3>
                    <p className="text-[10px] text-slate-450 mt-0.5">Type overall summary for executive compliance reports</p>
                  </div>

                  <textarea
                    value={overallRemarks}
                    onChange={(e) => handleRemarksChange(e.target.value)}
                    placeholder="Type executive comments, lead time bottlenecks, or operational summary notes..."
                    className={`w-full text-xs p-3 rounded-xl border focus:ring-1 focus:outline-none resize-none h-[110px] font-bold transition-all ${
                      theme === 'dark-slate'
                        ? 'bg-slate-950 border-slate-800 text-slate-200 placeholder-slate-750 focus:border-indigo-500 focus:ring-indigo-500/50'
                        : 'bg-white border-slate-200 text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:ring-indigo-500/50'
                    }`}
                  />
                </div>

              </div>

            </div>

            {/* Matrix Section 2: Order-by-Order Flow Breakdown Table */}
            {cascadingViewStage === 'sewing' ? (
              /* FOCUSED SEWING VIEW: 9 Columns */
              <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-4 ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className={`text-sm font-black uppercase tracking-wider flex items-center gap-2 ${
                      theme === 'dark-slate' ? 'text-purple-400' : 'text-purple-650'
                    }`}>
                      <span>🧵</span> Sewing Lead Time Flow (+2 Factory Workdays) Breakdown
                    </h3>
                    <p className="text-[10px] text-slate-450 font-semibold mt-0.5">
                      Origin: Cut Actual Date + 2 Factory Workdays ➔ Target Sew Date vs Actual Sewing Completion
                    </p>
                  </div>
                  <span className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase ${
                    theme === 'dark-slate' ? 'bg-purple-950/60 text-purple-300 border border-purple-800/60' : 'bg-purple-50 text-purple-700 border border-purple-200'
                  }`}>
                    Showing {filteredCascadingRows.length} Evaluated Sewing Orders
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-800/10">
                  <table className="w-full text-left border-collapse text-xs min-w-[800px]">
                    <thead>
                      <tr className={`border-b text-[10px] font-black uppercase tracking-wider ${
                        theme === 'dark-slate' ? 'border-slate-800 bg-slate-950/40 text-slate-400' : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}>
                        <th className="py-2.5 px-3">PO Number</th>
                        <th className="py-2.5 px-3">Style / Model</th>
                        <th className="py-2.5 px-3 text-center">Line</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3 text-center">✂️ Cut Actual (Origin)</th>
                        <th className="py-2.5 px-3 text-center">🧵 Sew Target (+2d)</th>
                        <th className="py-2.5 px-3 text-center">🧵 Sew Actual</th>
                        <th className="py-2.5 px-3 text-center">Variance vs +2d Target</th>
                        <th className="py-2.5 px-3 text-center">Sewing Compliance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/10 font-bold">
                      {filteredCascadingRows.map((row, i) => (
                        <tr key={i} className="hover:bg-purple-500/[0.03] transition-colors">
                          <td className="py-2.5 px-3 font-black text-slate-900 dark:text-white">
                            <button
                              type="button"
                              onClick={() => setSelectedOrderForDetail(row.order)}
                              className="font-mono font-black text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline cursor-pointer transition-colors text-left"
                              title="Click to view mini order details"
                            >
                              {row.orderNumber}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                            {row.styleCode}
                          </td>
                          <td className="py-2.5 px-3 text-center font-semibold text-slate-500">
                            {row.line}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">
                            {row.quantity.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px] text-sky-600 dark:text-sky-400">
                            {formatFriendlyDateStr(row.cutActualDate)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px] text-purple-600 dark:text-purple-400">
                            {formatFriendlyDateStr(row.sewTargetDate)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px]">
                            {row.sewActualDate ? (
                              <span className="text-slate-800 dark:text-slate-200">{formatFriendlyDateStr(row.sewActualDate)}</span>
                            ) : (
                              <span className="text-slate-400 font-normal italic">In Progress</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px]">
                            {row.sewVarianceDays !== null ? (
                              row.sewVarianceDays > 0 ? (
                                <span className="text-purple-650 dark:text-purple-400 font-extrabold">+{row.sewVarianceDays}d earlier</span>
                              ) : row.sewVarianceDays === 0 ? (
                                <span className="text-emerald-650 dark:text-emerald-400 font-extrabold">Exact (+2d target)</span>
                              ) : (
                                <span className="text-rose-650 dark:text-rose-400 font-extrabold">{Math.abs(row.sewVarianceDays)}d late</span>
                              )
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {renderCascadingStatusPill(row.sewStatus, row.sewVarianceDays, '2d')}
                          </td>
                        </tr>
                      ))}

                      {filteredCascadingRows.length === 0 && (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-slate-500 font-extrabold italic text-xs">
                            No sewing orders found matching the filter criteria
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : cascadingViewStage === 'fg' ? (
              /* FOCUSED FINISH GOODS VIEW: 9 Columns */
              <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-4 ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className={`text-sm font-black uppercase tracking-wider flex items-center gap-2 ${
                      theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-650'
                    }`}>
                      <span>📦</span> Finish Goods Delivery (+3 Factory Workdays) Breakdown
                    </h3>
                    <p className="text-[10px] text-slate-450 font-semibold mt-0.5">
                      Origin: Sew Actual Completed (or Target) + 3 Factory Workdays ➔ Target FG Delivery vs Actual FG Delivery
                    </p>
                  </div>
                  <span className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase ${
                    theme === 'dark-slate' ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/60' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}>
                    Showing {filteredCascadingRows.length} Evaluated FG Orders
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-800/10">
                  <table className="w-full text-left border-collapse text-xs min-w-[800px]">
                    <thead>
                      <tr className={`border-b text-[10px] font-black uppercase tracking-wider ${
                        theme === 'dark-slate' ? 'border-slate-800 bg-slate-950/40 text-slate-400' : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}>
                        <th className="py-2.5 px-3">PO Number</th>
                        <th className="py-2.5 px-3">Style / Model</th>
                        <th className="py-2.5 px-3 text-center">Line</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3 text-center">🧵 Sew Actual (Origin)</th>
                        <th className="py-2.5 px-3 text-center">📦 FG Target (+3d)</th>
                        <th className="py-2.5 px-3 text-center">📦 FG Actual</th>
                        <th className="py-2.5 px-3 text-center">Variance vs +3d Target</th>
                        <th className="py-2.5 px-3 text-center">FG Compliance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/10 font-bold">
                      {filteredCascadingRows.map((row, i) => (
                        <tr key={i} className="hover:bg-emerald-500/[0.03] transition-colors">
                          <td className="py-2.5 px-3 font-black text-slate-900 dark:text-white">
                            <button
                              type="button"
                              onClick={() => setSelectedOrderForDetail(row.order)}
                              className="font-mono font-black text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline cursor-pointer transition-colors text-left"
                              title="Click to view mini order details"
                            >
                              {row.orderNumber}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                            {row.styleCode}
                          </td>
                          <td className="py-2.5 px-3 text-center font-semibold text-slate-500">
                            {row.line}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">
                            {row.quantity.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px] text-purple-600 dark:text-purple-400">
                            {row.fgOriginDate ? formatFriendlyDateStr(row.fgOriginDate) : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                            {formatFriendlyDateStr(row.fgTargetDate)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px]">
                            {row.fgActualDate ? (
                              <span className="text-slate-800 dark:text-slate-200">{formatFriendlyDateStr(row.fgActualDate)}</span>
                            ) : (
                              <span className="text-slate-400 font-normal italic">In Progress</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px]">
                            {row.fgVarianceDays !== null ? (
                              row.fgVarianceDays > 0 ? (
                                <span className="text-purple-650 dark:text-purple-400 font-extrabold">+{row.fgVarianceDays}d earlier</span>
                              ) : row.fgVarianceDays === 0 ? (
                                <span className="text-emerald-650 dark:text-emerald-400 font-extrabold">Exact (+3d target)</span>
                              ) : (
                                <span className="text-rose-650 dark:text-rose-400 font-extrabold">{Math.abs(row.fgVarianceDays)}d late</span>
                              )
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {renderCascadingStatusPill(row.fgStatus, row.fgVarianceDays, '3d')}
                          </td>
                        </tr>
                      ))}

                      {filteredCascadingRows.length === 0 && (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-slate-500 font-extrabold italic text-xs">
                            No finish goods orders found matching the filter criteria
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              /* MASTER ALL PIPELINE VIEW: 12 Columns */
              <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-4 ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className={`text-sm font-black uppercase tracking-wider flex items-center gap-2 ${
                      theme === 'dark-slate' ? 'text-indigo-400' : 'text-indigo-600'
                    }`}>
                      <span>📋</span> Order-by-Order Cascading Flow Breakdown
                    </h3>
                    <p className="text-[10px] text-slate-450 font-semibold mt-0.5">
                      Individual lot lead time tracking: Cut Actual ➔ Sewing (+2d) ➔ Finish Good (+3d)
                    </p>
                  </div>
                  <span className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase ${
                    theme === 'dark-slate' ? 'bg-slate-850 text-indigo-305' : 'bg-indigo-50 text-indigo-700'
                  }`}>
                    Showing {filteredCascadingRows.length} Evaluated Orders
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-800/10">
                  <table className="w-full text-left border-collapse text-xs min-w-[960px]">
                    <thead>
                      <tr className={`border-b text-[10px] font-black uppercase tracking-wider ${
                        theme === 'dark-slate' ? 'border-slate-800 bg-slate-950/40 text-slate-400' : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}>
                        <th className="py-2.5 px-3">PO Number</th>
                        <th className="py-2.5 px-3">Style / Model</th>
                        <th className="py-2.5 px-3 text-center">Line</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3 text-center">✂️ Cut Actual</th>
                        <th className="py-2.5 px-3 text-center">🧵 Sew Target (+2d)</th>
                        <th className="py-2.5 px-3 text-center">🧵 Sew Actual</th>
                        <th className="py-2.5 px-3 text-center">Sew Status</th>
                        <th className="py-2.5 px-3 text-center">📦 FG Target (+3d)</th>
                        <th className="py-2.5 px-3 text-center">📦 FG Actual</th>
                        <th className="py-2.5 px-3 text-center">FG Status</th>
                        <th className="py-2.5 px-3 text-center">Total Flow</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/10 font-bold">
                      {filteredCascadingRows.map((row, i) => (
                        <tr key={i} className="hover:bg-indigo-500/[0.02] transition-colors">
                          <td className="py-2.5 px-3 font-black text-slate-900 dark:text-white">
                            <button
                              type="button"
                              onClick={() => setSelectedOrderForDetail(row.order)}
                              className="font-mono font-black text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline cursor-pointer transition-colors text-left"
                              title="Click to view mini order details"
                            >
                              {row.orderNumber}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                            {row.styleCode}
                          </td>
                          <td className="py-2.5 px-3 text-center font-semibold text-slate-500">
                            {row.line}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">
                            {row.quantity.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px] text-sky-600 dark:text-sky-400">
                            {formatFriendlyDateStr(row.cutActualDate)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px] text-purple-600 dark:text-purple-400">
                            {formatFriendlyDateStr(row.sewTargetDate)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px]">
                            {row.sewActualDate ? formatFriendlyDateStr(row.sewActualDate) : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {renderCascadingStatusPill(row.sewStatus, row.sewVarianceDays, '2d')}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                            {formatFriendlyDateStr(row.fgTargetDate)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[11px]">
                            {row.fgActualDate ? formatFriendlyDateStr(row.fgActualDate) : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {renderCascadingStatusPill(row.fgStatus, row.fgVarianceDays, '3d')}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {row.totalFlowDays !== null ? (
                              <span className={`inline-flex items-center px-2 py-0.5 rounded text-[8px] font-black border font-mono ${
                                row.totalFlowDays < 5
                                  ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300'
                                  : row.totalFlowDays === 5
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300'
                              }`}>
                                {row.totalFlowDays} Days {row.totalFlowDays <= 5 ? '✓' : '⚠️'}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[10px]">In Progress</span>
                            )}
                          </td>
                        </tr>
                      ))}

                      {filteredCascadingRows.length === 0 && (
                        <tr>
                          <td colSpan={12} className="py-10 text-center text-slate-500 font-extrabold italic text-xs">
                            No orders with completed cutting found for this period and line filter
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          </div>
        ) : (
          <>
          {/* Dashboard Dynamic KPI Widgets Grid (Collapsible behind KPIs toggle) */}
          {showKpiSummary && (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
          
          {/* KPI Widget 1: Strict Accuracy */}
          <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
            theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            <div className="flex justify-between items-center mb-2">
              <span className="text-lg">🎯</span>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-emerald-500/10 text-emerald-500">
                Strict
              </span>
            </div>
            <div>
              <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-650'}`}>
                {metrics.strictAccuracy}
              </div>
              <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">Strict Accuracy</div>
              <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">OT over total planned</div>
            </div>
          </div>

          {/* KPI Widget 2: Acceptable Accuracy */}
          <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
            theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            <div className="flex justify-between items-center mb-2">
              <span className="text-lg">⭐</span>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-emerald-500/10 text-emerald-500">
                Acceptable
              </span>
            </div>
            <div>
              <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-650'}`}>
                {metrics.acceptableAccuracy}
              </div>
              <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">Acceptable Ratio</div>
              <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">OT + Early deliveries</div>
            </div>
          </div>

          {/* KPI Widget 3: Late Rate */}
          <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
            theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            <div className="flex justify-between items-center mb-2">
              <span className="text-lg">🚨</span>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-rose-500/10 text-rose-500">
                Lateness
              </span>
            </div>
            <div>
              <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-rose-400' : 'text-rose-650'}`}>
                {metrics.lateRate}
              </div>
              <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">Late Rate</div>
              <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">Delayed over total</div>
            </div>
          </div>

          {/* KPI Widget 4: Items Delivered */}
          <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
            theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            <div className="flex justify-between items-center mb-2">
              <span className="text-lg">📦</span>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-indigo-500/10 text-indigo-500">
                Completion
              </span>
            </div>
            <div>
              <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-indigo-400' : 'text-indigo-650'}`}>
                {metrics.deliveredRate}
              </div>
              <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">Items Delivered</div>
              <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">{metrics.deliveredCount} of {metrics.plannedCount} items</div>
            </div>
          </div>

          {/* KPI Widget 5: Items Missed */}
          <div className={`p-4 rounded-2xl border transition-all shadow-3xs flex flex-col justify-between ${
            theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            <div className="flex justify-between items-center mb-2">
              <span className="text-lg">❌</span>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-amber-500/10 text-amber-500">
                Pending/Missed
              </span>
            </div>
            <div>
              <div className={`text-2xl font-black ${theme === 'dark-slate' ? 'text-amber-400' : 'text-amber-650'}`}>
                {metrics.missedRate}
              </div>
              <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mt-0.5">Items Missed Rate</div>
              <div className="text-[8px] font-medium text-slate-450 mt-1 truncate">Missed or pending ratio</div>
            </div>
          </div>

        </div>
          )}

        {/* Bento Grid layout columns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full items-start">
          
          {/* Main daily tracking log table - Spans 8 cols */}
          <div className={`lg:col-span-8 p-4 rounded-2xl border shadow-3xs flex flex-col gap-3 overflow-hidden ${
            theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            <div className="flex items-center justify-between">
              <h3 className={`text-sm font-black uppercase tracking-wider flex items-center gap-2 ${
                theme === 'dark-slate' ? 'text-indigo-400' : 'text-indigo-600'
              }`}>
                <span>📊</span> Daily Stage Tracking Log
              </h3>
              <span className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase ${
                theme === 'dark-slate' ? 'bg-slate-850 text-indigo-305' : 'bg-indigo-50 text-indigo-700'
              }`}>
                {reportData.length} Days in Period
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800/10 relative">
              <div ref={productionTableContainerRef} className="relative min-w-full inline-block align-middle">
                <table className="w-full text-left border-collapse text-xs min-w-[720px]">
                <thead>
                  <tr className={`border-b text-[10px] font-black uppercase tracking-wider ${
                    theme === 'dark-slate' ? 'border-slate-800 bg-slate-950/40 text-slate-400' : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}>
                    <th className="py-3 px-3 text-center w-[60px]">Date</th>
                    <th className="py-3 px-3 w-[80px]">Day</th>
                    <th className="py-3 px-3">Planned Models</th>
                    <th className="py-3 px-3">Actual Output</th>
                    {stageFilter === 'fg' && (
                      <th className="py-3 px-3 w-[120px]">Quantity</th>
                    )}
                    <th className="py-3 px-3 w-[130px]">Target Date</th>
                    <th className="py-3 px-3 w-[150px]">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/10 font-bold">
                  {reportData.map((day, idx) => {
                    const hasPlanned = day.plannedItems.length > 0;
                    const hasActual = day.actualItems.length > 0;

                    const targetsList = day.actualItems.map(act => {
                      const stages = stageDatesByOrderId.get(act.order.id) ?? calculateStageDueDates(act.order.dueDate, offDays, ovtDays);
                      let tDate = act.order.dueDate;
                      if (stageFilter === 'cutting') {
                        tDate = act.order.cuttingDueDate || stages.cuttingDueDate;
                      } else if (stageFilter === 'sewing') {
                        tDate = act.order.sewingDueDate || stages.sewingDueDate;
                      }
                      return formatFriendlyDateStr(tDate);
                    });

                    return (
                      <tr key={idx} className={`hover:bg-indigo-500/[0.02] transition-colors ${
                        !hasPlanned && !hasActual ? 'opacity-30' : ''
                      }`}>
                        <td className="py-2.5 px-3 text-center font-black text-slate-400 border-r border-slate-800/10">
                          <div>{day.dayNum}</div>
                          {day.monthAbbr && (
                            <div className="text-[8px] font-black uppercase text-indigo-400 tracking-wider -mt-0.5">{day.monthAbbr}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 uppercase text-[10px] font-extrabold text-slate-450 border-r border-slate-800/10">
                          {day.dayName}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-800/10">
                          {day.plannedItems.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {day.plannedItems.map((p, i) => {
                                const isHighlighted = hoveredOrderNumber === p.order.orderNumber;
                                const cantDeliver = isCantDeliver(p.order) || p.order.isMissed || isDeliveredNextMonth(p.order);
                                      const delayedNext = !!p.delayedNextMonth;
                                const isDone = isOrderDoneOnStage(p.order, stageFilter);
                                return (
                                  <span 
                                    key={i} 
                                    data-order-number={p.order.orderNumber}
                                    data-pill-type="plan"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedOrderForDetail(p.order);
                                    }}
                                    onMouseEnter={() => {
                                      setHoveredOrderNumber(p.order.orderNumber);
                                      setHoveredPillMeta({
                                        orderNumber: p.order.orderNumber,
                                        sourceType: 'plan',
                                        tableContext: 'production',
                                        order: p.order
                                      });
                                    }}
                                    onMouseLeave={() => {
                                      setHoveredOrderNumber(null);
                                      setHoveredPillMeta(null);
                                    }}
                                    className={`px-2 py-0.5 rounded text-[10px] font-black border leading-tight font-mono tracking-tight transition-all duration-150 cursor-pointer select-none ${
                                      isHighlighted
                                        ? 'bg-amber-300 text-slate-950 border-amber-400 dark:bg-amber-300 dark:text-slate-950 dark:border-amber-400 shadow-md ring-2 ring-amber-400/80 scale-[1.04] z-20'
                                        : delayedNext
                                        ? theme === 'dark-slate'
                                          ? 'bg-amber-950/60 border-amber-700 text-amber-300 hover:border-amber-500 hover:scale-[1.02]'
                                          : 'bg-amber-100 border-amber-300 text-amber-800 hover:border-amber-400 hover:scale-[1.02]'
                                        : cantDeliver
                                        ? theme === 'dark-slate'
                                          ? 'bg-rose-950/70 border-rose-700 text-rose-300 hover:border-rose-500 hover:scale-[1.02]'
                                          : 'bg-rose-100 border-rose-300 text-rose-800 hover:border-rose-400 hover:scale-[1.02]'
                                        : isDone
                                        ? theme === 'dark-slate'
                                          ? 'bg-emerald-950/40 border-emerald-900/40 text-emerald-300 hover:border-emerald-700 hover:scale-[1.02]'
                                          : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:border-emerald-400 hover:scale-[1.02]'
                                        : theme === 'dark-slate'
                                          ? 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700 hover:scale-[1.02]'
                                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 hover:scale-[1.02]'
                                    }`}
                                    title={cantDeliver 
                                      ? "Can't Deliver / Moved • Click for details" 
                                      : isDone 
                                      ? "Stage Completed (Done) • Click for details" 
                                      : "Click for details"}
                                  >
                                    {p.label}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-slate-500 text-[10px] font-semibold">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-800/10">
                          {day.actualItems.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {day.actualItems.map((a, i) => {
                                const isHighlighted = hoveredOrderNumber === a.order.orderNumber;
                                return (
                                  <span 
                                    key={i} 
                                    data-order-number={a.order.orderNumber}
                                    data-pill-type="actual"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedOrderForDetail(a.order);
                                    }}
                                    onMouseEnter={() => {
                                      setHoveredOrderNumber(a.order.orderNumber);
                                      setHoveredPillMeta({
                                        orderNumber: a.order.orderNumber,
                                        sourceType: 'actual',
                                        tableContext: 'production',
                                        order: a.order
                                      });
                                    }}
                                    onMouseLeave={() => {
                                      setHoveredOrderNumber(null);
                                      setHoveredPillMeta(null);
                                    }}
                                    className={`px-2 py-0.5 rounded text-[10px] font-black border leading-tight font-mono tracking-tight transition-all duration-150 cursor-pointer select-none ${
                                      isHighlighted
                                        ? 'bg-amber-300 text-slate-950 border-amber-400 dark:bg-amber-300 dark:text-slate-950 dark:border-amber-400 shadow-md ring-2 ring-amber-400/80 scale-[1.04] z-20'
                                        : theme === 'dark-slate'
                                        ? 'bg-emerald-950/40 border-emerald-900/40 text-emerald-300 hover:border-emerald-700 hover:scale-[1.02]'
                                        : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:border-emerald-400 hover:scale-[1.02]'
                                    }`}
                                    title="Click for details"
                                  >
                                    {a.label}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-slate-500 text-[10px] font-semibold">-</span>
                          )}
                        </td>
                        {stageFilter === 'fg' && (
                          <td className="py-2.5 px-3 border-r border-slate-800/10 font-mono text-[10px]">
                            {day.actualItems.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {day.actualItems.map((a, i) => {
                                  const planQty = a.order.quantity || 0;
                                  const actQty = a.order.completedQty || 0;
                                  const isUnder = actQty < planQty;
                                  return (
                                    <span
                                      key={i}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedOrderForDetail(a.order);
                                      }}
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold border font-mono cursor-pointer transition-all hover:scale-[1.02] ${
                                        theme === 'dark-slate'
                                          ? isUnder
                                            ? 'bg-rose-950/40 border-rose-900/60 text-rose-300 hover:border-rose-700'
                                            : 'bg-emerald-950/40 border-emerald-900/60 text-emerald-300 hover:border-emerald-700'
                                          : isUnder
                                            ? 'bg-rose-50 border-rose-200 text-rose-700 hover:border-rose-400'
                                            : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:border-emerald-400'
                                      }`}
                                      title={`${a.label}: Plan ${planQty.toLocaleString()} pcs / Actual ${actQty.toLocaleString()} pcs • Click for details`}
                                    >
                                      {planQty.toLocaleString()} / {actQty.toLocaleString()}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-slate-500 text-[10px] font-semibold">-</span>
                            )}
                          </td>
                        )}
                        <td className="py-2.5 px-3 border-r border-slate-800/10 font-mono text-[10px] text-slate-450">
                          {targetsList.length > 0 ? targetsList.join(', ') : '-'}
                        </td>
                        <td className="py-2.5 px-3">
                          {day.actualItems.length > 0 ? (
                            <div className="space-y-1">
                              {day.actualItems.map((a, i) => {
                                const status = a.delayStatus;
                                const diff = a.daysDiff ?? 0;
                                let statusClasses = 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20';
                                let statusText = 'ON TIME';
                                if (a.order?.isUnplanned || status === 'unplanned') {
                                  statusClasses = 'bg-sky-500/10 text-sky-600 border-sky-500/20';
                                  statusText = 'UNPLANNED';
                                } else if (status === 'early') {
                                  statusClasses = 'bg-purple-500/10 text-purple-600 border-purple-500/20';
                                  const diffText = diff !== 0 ? `-${Math.abs(diff)}` : '-1';
                                  statusText = `EARLY (${diffText})`;
                                } else if (status === 'late') {
                                  statusClasses = 'bg-rose-500/10 text-rose-500 border-rose-500/20';
                                  const diffText = diff !== 0 ? `+${Math.abs(diff)}` : '+1';
                                  statusText = `LATE (${diffText})`;
                                }
                                return (
                                  <span 
                                    key={i} 
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedOrderForDetail(a.order);
                                    }}
                                    className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-extrabold border leading-none cursor-pointer transition-all hover:scale-[1.02] ${statusClasses}`}
                                    title="Click for details"
                                  >
                                    ● {statusText}
                                  </span>
                                );
                              })}
                            </div>
                          ) : day.plannedItems.length > 0 ? (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-extrabold border bg-amber-500/10 border-amber-500/20 text-amber-500 leading-none">● NO INPUT</span>
                          ) : (
                            <span className="text-slate-500 text-[10px] italic font-semibold">● No Activity</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Dynamic connecting line between Planned and Actual pill on hover */}
              {activeSubmenu === 'plan_vs_actual' && connectionLineCoords && (
                <svg
                  className="absolute inset-0 pointer-events-none w-full h-full z-30 overflow-visible"
                  style={{ width: '100%', height: '100%' }}
                >
                  <defs>
                    <filter id="production-purple-glow" x="-20%" y="-20%" width="140%" height="140%">
                      <feDropShadow dx="0" dy="1" stdDeviation="1.5" floodColor="#7c3aed" floodOpacity="0.4" />
                    </filter>
                  </defs>
                  
                  {/* Subtle shadow track line */}
                  <line
                    x1={connectionLineCoords.x1}
                    y1={connectionLineCoords.y1}
                    x2={connectionLineCoords.x2}
                    y2={connectionLineCoords.y2}
                    stroke="#581c87"
                    strokeWidth="3.5"
                    strokeOpacity="0.15"
                    strokeLinecap="round"
                  />

                  {/* Main thin purple line */}
                  <line
                    x1={connectionLineCoords.x1}
                    y1={connectionLineCoords.y1}
                    x2={connectionLineCoords.x2}
                    y2={connectionLineCoords.y2}
                    stroke="#7c3aed"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    filter="url(#production-purple-glow)"
                  />

                  {/* Endpoint node on Planned pill */}
                  <circle
                    cx={connectionLineCoords.x1}
                    cy={connectionLineCoords.y1}
                    r="3.5"
                    fill="#7c3aed"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />

                  {/* Endpoint node on Actual pill */}
                  <circle
                    cx={connectionLineCoords.x2}
                    cy={connectionLineCoords.y2}
                    r="3.5"
                    fill="#7c3aed"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                </svg>
              )}

              {/* Floating Tooltip informing where the counterpart pill is when outside filter or far away */}
              {hoveredPillTooltip && hoveredPillMeta?.tableContext === 'production' && (
                <div
                  className="absolute pointer-events-none z-40 transform -translate-x-1/2 -translate-y-full mb-2 transition-all duration-150 animate-in fade-in zoom-in-95"
                  style={{
                    left: hoveredPillTooltip.x,
                    top: Math.max(hoveredPillTooltip.y - 8, 32),
                  }}
                >
                  <div className="bg-slate-900/95 dark:bg-slate-850 text-white text-[11px] font-black px-3 py-1.5 rounded-xl shadow-2xl border border-indigo-500/50 flex items-center gap-1.5 whitespace-nowrap backdrop-blur-xs">
                    <span className="text-amber-400">{hoveredPillTooltip.icon}</span>
                    <span className="text-slate-300 font-extrabold">{hoveredPillTooltip.label}:</span>
                    <span className="text-amber-300 font-mono font-black">{hoveredPillTooltip.dateStr}</span>
                    {hoveredPillTooltip.extra && (
                      <span className="text-slate-300 font-bold text-[9px] bg-indigo-950/80 dark:bg-slate-800 px-2 py-0.5 rounded-full border border-indigo-500/30">
                        {hoveredPillTooltip.extra}
                      </span>
                    )}
                  </div>
                  <div className="w-2.5 h-2.5 bg-slate-900 dark:bg-slate-850 border-r border-b border-indigo-500/50 rotate-45 mx-auto -mt-1.5" />
                </div>
              )}
            </div>
          </div>
        </div>

          {/* Sidebar configuration components - Spans 4 cols */}
          <div className="lg:col-span-4 flex flex-col gap-6">
            
            {/* Missed Models card */}
            <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-4 ${
              theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}>
              <div>
                <h3 className="text-xs font-black uppercase text-rose-500 tracking-wider flex items-center gap-1.5">
                  <span>⚠️</span> MISSED MODEL DELAYS
                </h3>
                <p className="text-[10px] text-slate-450 mt-0.5">Configure late excuses and root cause reasons</p>
              </div>

              <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                {missedModels.map((item, i) => (
                  <div key={i} className={`p-3.5 rounded-xl border flex flex-col gap-2.5 transition-all ${
                    theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-850 hover:border-slate-800' : 'bg-slate-50 border-slate-150 hover:border-slate-250'
                  }`}>
                    <div className="flex justify-between items-center">
                      <button
                        type="button"
                        onClick={() => setSelectedOrderForDetail(item.order)}
                        className="font-extrabold text-xs text-indigo-505 hover:text-indigo-700 hover:underline cursor-pointer text-left transition-colors"
                        title="Click to view mini order details"
                      >
                        {item.model}
                      </button>
                      <span className={`text-[10px] font-mono font-bold ${theme === 'dark-slate' ? 'text-slate-500' : 'text-slate-600'}`}>
                        {formatFriendlyDateStr(item.plannedDate)}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wide">Root Cause Reason:</label>
                      <input
                        type="text"
                        value={item.reason}
                        onChange={(e) => handleUpdateReason(item.order.id, e.target.value)}
                        placeholder="Type late reason (e.g. Material Late, Machine Down)..."
                        className={`text-xs px-3 py-1.5 rounded-lg border font-bold transition-all focus:outline-none focus:ring-1 ${
                          theme === 'dark-slate'
                            ? 'bg-slate-900 border-slate-800 text-rose-400 placeholder-slate-700 focus:border-rose-500 focus:ring-rose-500/40'
                            : 'bg-white border-slate-200 text-rose-700 placeholder-slate-400 focus:border-rose-500 focus:ring-rose-500/40'
                        }`}
                      />
                    </div>
                  </div>
                ))}
                {missedModels.length === 0 && (
                  <div className="text-center py-10 text-slate-500 font-extrabold italic text-xs">
                    Amazing! No missed models detected.
                  </div>
                )}
              </div>
            </div>

            {/* Unplanned Models card */}
            <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-4 ${
              theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}>
              <div>
                <h3 className="text-xs font-black uppercase text-purple-500 tracking-wider flex items-center gap-1.5">
                  <span>✨</span> UNPLANNED RUNS
                </h3>
                <p className="text-[10px] text-slate-450 mt-0.5">Models completed that were not scheduled</p>
              </div>

              <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                {unplannedModels.map((item, i) => (
                  <div key={i} className={`p-3.5 rounded-xl border flex flex-col gap-2.5 transition-all ${
                    theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-850 hover:border-slate-800' : 'bg-slate-50 border-slate-150 hover:border-slate-250'
                  }`}>
                    <div className="flex justify-between items-center">
                      <button
                        type="button"
                        onClick={() => setSelectedOrderForDetail(item.order)}
                        className="font-extrabold text-xs text-purple-500 hover:text-purple-700 hover:underline cursor-pointer text-left transition-colors"
                        title="Click to view mini order details"
                      >
                        {item.model}
                      </button>
                      <span className={`text-[10px] font-mono font-bold ${theme === 'dark-slate' ? 'text-slate-500' : 'text-slate-600'}`}>
                        {formatFriendlyDateStr(item.actualDate)}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wide">Notes / Reason:</label>
                      <input
                        type="text"
                        value={item.note}
                        onChange={(e) => handleUpdateUnplannedNote(item.order.id, e.target.value)}
                        placeholder="Type note (e.g. Special case, Urgent order, Sample run)..."
                        className={`text-xs px-3 py-1.5 rounded-lg border font-bold transition-all focus:outline-none focus:ring-1 ${
                          theme === 'dark-slate'
                            ? 'bg-slate-900 border-slate-800 text-purple-300 placeholder-slate-700 focus:border-purple-500 focus:ring-purple-500/40'
                            : 'bg-white border-slate-200 text-purple-700 placeholder-slate-400 focus:border-purple-500 focus:ring-purple-500/40'
                        }`}
                      />
                    </div>
                  </div>
                ))}
                {unplannedModels.length === 0 && (
                  <div className="text-center py-10 text-slate-500 font-extrabold italic text-xs">
                    All outputs strictly adhered to plans.
                  </div>
                )}
              </div>
            </div>

            {/* Overall Executive Remarks Card */}
            <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-4 ${
              theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}>
              <div>
                <h3 className="text-xs font-black uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                  <span>💬</span> EXECUTIVE REMARKS
                </h3>
                <p className="text-[10px] text-slate-450 mt-0.5">Type overall summary for executive compliance reports</p>
              </div>

              <textarea
                value={overallRemarks}
                onChange={(e) => handleRemarksChange(e.target.value)}
                placeholder="Type executive comments, issues found, or operational summary notes..."
                className={`w-full text-xs p-3 rounded-xl border focus:ring-1 focus:outline-none resize-none h-[110px] font-bold transition-all ${
                  theme === 'dark-slate'
                    ? 'bg-slate-950 border-slate-800 text-slate-200 placeholder-slate-750 focus:border-indigo-500 focus:ring-indigo-500/50'
                    : 'bg-white border-slate-200 text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:ring-indigo-500/50'
                }`}
              />
            </div>

            {/* Calculations & Legend Card */}
            <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-4 ${
              theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}>
              <h4 className="text-xs font-black uppercase text-indigo-400 tracking-wider flex items-center gap-1.5">
                <span>📉</span> Calculation Formula List
              </h4>
              <div className="space-y-3.5 text-xs">
                <div>
                  <span className="block text-[11px] font-black uppercase text-slate-450">Strict Accuracy</span>
                  <p className="text-[10px] font-semibold text-slate-500 mt-0.5">ON TIME ÷ Planned Lots ({metrics.strictCalcText}) = {metrics.strictAccuracy}</p>
                </div>
                <div>
                  <span className="block text-[11px] font-black uppercase text-slate-450">Acceptable Accuracy</span>
                  <p className="text-[10px] font-semibold text-slate-500 mt-0.5">(OT + ERL) ÷ Planned Lots ({metrics.acceptableCalcText}) = {metrics.acceptableAccuracy}</p>
                </div>
                <div>
                  <span className="block text-[11px] font-black uppercase text-slate-450">Late Rate</span>
                  <p className="text-[10px] font-semibold text-slate-500 mt-0.5">LATE ÷ Planned Lots ({metrics.lateCalcText}) = {metrics.lateRate}</p>
                </div>
              </div>
            </div>

            {/* Quantity Gap Card (FG Only) */}
            {stageFilter === 'fg' && fgQtyStats && (
              <div className={`p-5 rounded-2xl border shadow-3xs flex flex-col gap-3.5 transition-all ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}>
                <div className="flex items-center justify-between">
                  <h4 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${
                    theme === 'dark-slate' ? 'text-indigo-400' : 'text-indigo-600'
                  }`}>
                    <span>📦</span> FG Quantity Gap
                  </h4>
                  <span className={`px-2 py-0.5 rounded-md text-[9.5px] font-black font-mono border ${
                    fgQtyStats.gap < 0
                      ? theme === 'dark-slate'
                        ? 'bg-rose-950/40 text-rose-300 border-rose-900/60'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                      : theme === 'dark-slate'
                        ? 'bg-emerald-950/40 text-emerald-300 border-emerald-900/60'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}>
                    {fgQtyStats.gap < 0 
                      ? `${fgQtyStats.gap.toLocaleString()} pcs (${fgQtyStats.fulfillmentRate}%)`
                      : `+${fgQtyStats.gap.toLocaleString()} pcs (${fgQtyStats.fulfillmentRate}%)`}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className={`p-2.5 rounded-xl border ${
                    theme === 'dark-slate' ? 'bg-slate-950/70 border-slate-800/80' : 'bg-slate-50 border-slate-200/80'
                  }`}>
                    <span className="block text-[9px] font-extrabold uppercase text-slate-400">Total Planned Qty</span>
                    <span className={`text-sm font-black font-mono mt-0.5 block ${
                      theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-800'
                    }`}>
                      {fgQtyStats.totalPlanQty.toLocaleString()} <span className="text-[9px] text-slate-400 font-normal">pcs</span>
                    </span>
                  </div>
                  <div className={`p-2.5 rounded-xl border ${
                    theme === 'dark-slate' ? 'bg-slate-950/70 border-slate-800/80' : 'bg-slate-50 border-slate-200/80'
                  }`}>
                    <span className="block text-[9px] font-extrabold uppercase text-slate-400">Total Actual Output</span>
                    <span className={`text-sm font-black font-mono mt-0.5 block ${
                      fgQtyStats.totalActQty >= fgQtyStats.totalPlanQty ? 'text-emerald-500' : 'text-rose-500'
                    }`}>
                      {fgQtyStats.totalActQty.toLocaleString()} <span className="text-[9px] text-slate-400 font-normal">pcs</span>
                    </span>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <span className="block text-[11px] font-black uppercase text-slate-450">Quantity Gap Formula</span>
                    <p className="text-[10px] font-semibold text-slate-500 mt-0.5">
                      Actual Qty − Planned Qty ({fgQtyStats.totalActQty.toLocaleString()} − {fgQtyStats.totalPlanQty.toLocaleString()}) = <span className={`font-bold font-mono ${fgQtyStats.gap < 0 ? 'text-rose-500' : 'text-emerald-500'}`}>{fgQtyStats.gap >= 0 ? '+' : ''}{fgQtyStats.gap.toLocaleString()} pcs</span>
                    </p>
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden mt-1">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        fgQtyStats.gap < 0 ? 'bg-rose-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, fgQtyStats.fulfillmentRate))}%` }}
                    />
                  </div>

                  {/* Line 1 vs Line 2 Breakdown */}
                  {lineFilter === 'All' && (
                    <div className={`pt-2 border-t flex flex-col gap-1 text-[10px] ${
                      theme === 'dark-slate' ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-600'
                    }`}>
                      <div className="flex justify-between items-center">
                        <span className="font-semibold">Line 1 Qty Gap:</span>
                        <span className={`font-mono font-bold ${
                          fgQtyStats.line1Gap < 0 
                            ? theme === 'dark-slate' ? 'text-rose-400' : 'text-rose-600' 
                            : theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-600'
                        }`}>
                          {fgQtyStats.line1Act.toLocaleString()} / {fgQtyStats.line1Plan.toLocaleString()} ({fgQtyStats.line1Gap >= 0 ? '+' : ''}{fgQtyStats.line1Gap.toLocaleString()} pcs)
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="font-semibold">Line 2 Qty Gap:</span>
                        <span className={`font-mono font-bold ${
                          fgQtyStats.line2Gap < 0 
                            ? theme === 'dark-slate' ? 'text-rose-400' : 'text-rose-600' 
                            : theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-600'
                        }`}>
                          {fgQtyStats.line2Act.toLocaleString()} / {fgQtyStats.line2Plan.toLocaleString()} ({fgQtyStats.line2Gap >= 0 ? '+' : ''}{fgQtyStats.line2Gap.toLocaleString()} pcs)
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="font-semibold">Line 3 Qty Gap:</span>
                        <span className={`font-mono font-bold ${
                          fgQtyStats.line3Gap < 0 
                            ? theme === 'dark-slate' ? 'text-rose-400' : 'text-rose-600' 
                            : theme === 'dark-slate' ? 'text-emerald-400' : 'text-emerald-600'
                        }`}>
                          {fgQtyStats.line3Act.toLocaleString()} / {fgQtyStats.line3Plan.toLocaleString()} ({fgQtyStats.line3Gap >= 0 ? '+' : ''}{fgQtyStats.line3Gap.toLocaleString()} pcs)
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Official Stage Definitions Card */}
            <div className={`p-4 rounded-xl border text-[11px] leading-relaxed flex flex-col gap-1.5 ${
              theme === 'dark-slate' ? 'bg-slate-900/45 border-slate-850/60 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}>
              <h4 className={`font-extrabold uppercase tracking-wider flex items-center gap-1 ${
                theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-800'
              }`}>
                <span>📌</span> Official Rules
              </h4>
              <span className="font-semibold block">
                1. <strong>Cutting Date:</strong> Released cutting tickets.
              </span>
              <span className="font-semibold block">
                2. <strong>Sewing Date:</strong> Registered Janet database inputs.
              </span>
              <span className="font-semibold block">
                3. <strong>FG Date:</strong> Final warehouse delivery notes.
              </span>
            </div>

          </div>

          {/* Line 1 vs Line 2 Accuracy Metrics Comparison Card & Interactive Graph - Full 12 Cols */}
          <div className={`col-span-1 lg:col-span-12 p-6 rounded-2xl border shadow-3xs flex flex-col gap-6 overflow-hidden ${
            theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            {/* Card Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-slate-800/10">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xl">📈</span>
                  <h3 className={`text-base font-black uppercase tracking-wider ${
                    theme === 'dark-slate' ? 'text-indigo-400' : 'text-indigo-600'
                  }`}>
                    Line 1 vs Line 2 vs Line 3 Accuracy Metrics Comparison
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase bg-indigo-500/10 text-indigo-500 border border-indigo-500/20">
                    {stageFilter.toUpperCase()} STAGE
                  </span>
                </div>
                <p className="text-xs text-slate-450 font-semibold mt-1">
                  Comparative analysis of manufacturing precision, on-time lot completions, and delay rates across production lines
                </p>
              </div>

              {/* Toggle Graph View Mode & Metric */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className={`p-1 rounded-xl border flex items-center gap-1 text-xs font-bold ${
                  theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'
                }`}>
                  <button
                    type="button"
                    onClick={() => setGraphViewMode('summary')}
                    className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                      graphViewMode === 'summary'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>📊</span> Performance Summary
                  </button>
                  <button
                    type="button"
                    onClick={() => setGraphViewMode('trend')}
                    className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                      graphViewMode === 'trend'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>📈</span> Daily Trend
                  </button>
                </div>

                {graphViewMode === 'trend' && (
                  <div className={`p-1 rounded-xl border flex items-center gap-1 text-xs font-bold ${
                    theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'
                  }`}>
                    <button
                      type="button"
                      onClick={() => setGraphMetric('acceptable')}
                      className={`px-2.5 py-1 rounded-lg transition-all ${
                        graphMetric === 'acceptable'
                          ? 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/30'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Acceptable
                    </button>
                    <button
                      type="button"
                      onClick={() => setGraphMetric('strict')}
                      className={`px-2.5 py-1 rounded-lg transition-all ${
                        graphMetric === 'strict'
                          ? 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/30'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Strict
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Quick Line Comparison Header Badges */}
            {(() => {
              const rankThree = (v1: number, v2: number, v3: number, lowerIsBetter = false) => {
                const list = [
                  { label: 'Line 1', val: v1, color: '#38bdf8', textCls: 'text-sky-400' },
                  { label: 'Line 2', val: v2, color: '#34d399', textCls: 'text-emerald-400' },
                  { label: 'Line 3', val: v3, color: '#f59e0b', textCls: 'text-amber-400' },
                ];
                if (v1 === v2 && v2 === v3) {
                  return { text: 'Tied', color: '#94a3b8', textCls: 'text-slate-400', isTied: true, topLabel: 'Tied' };
                }
                const sorted = [...list].sort((a, b) => (lowerIsBetter ? a.val - b.val : b.val - a.val));
                const top = sorted[0];
                const second = sorted[1];
                if (top.val === second.val) {
                  return {
                    text: `${top.label} & ${second.label} Tied`,
                    color: '#818cf8',
                    textCls: 'text-indigo-400',
                    isTied: true,
                    topLabel: `${top.label} & ${second.label}`,
                  };
                }
                const diff = lowerIsBetter ? second.val - top.val : top.val - second.val;
                return {
                  text: lowerIsBetter ? `${top.label} (-${diff}% delays)` : `${top.label} (+${diff}%)`,
                  color: top.color,
                  textCls: top.textCls,
                  isTied: false,
                  topLabel: top.label,
                  diff,
                };
              };

              const strictLead = rankThree(lineComparison.line1.strictAccuracy, lineComparison.line2.strictAccuracy, lineComparison.line3.strictAccuracy);
              const acceptLead = rankThree(lineComparison.line1.acceptableAccuracy, lineComparison.line2.acceptableAccuracy, lineComparison.line3.acceptableAccuracy);
              const lateLead = rankThree(lineComparison.line1.lateRate, lineComparison.line2.lateRate, lineComparison.line3.lateRate, true);
              const lotsLead = rankThree(lineComparison.line1.plannedCount, lineComparison.line2.plannedCount, lineComparison.line3.plannedCount);

              const l1Avg = Math.round((lineComparison.line1.strictAccuracy + lineComparison.line1.acceptableAccuracy + (100 - lineComparison.line1.lateRate) + lineComparison.line1.deliveredRate) / 4);
              const l2Avg = Math.round((lineComparison.line2.strictAccuracy + lineComparison.line2.acceptableAccuracy + (100 - lineComparison.line2.lateRate) + lineComparison.line2.deliveredRate) / 4);
              const l3Avg = Math.round((lineComparison.line3.strictAccuracy + lineComparison.line3.acceptableAccuracy + (100 - lineComparison.line3.lateRate) + lineComparison.line3.deliveredRate) / 4);
              const overallLead = rankThree(l1Avg, l2Avg, l3Avg);

              return (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                    {/* Strict Accuracy Card */}
                    <div className={`p-4 rounded-xl border flex flex-col justify-between ${
                      theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-450">Strict Accuracy</span>
                      <div className="flex items-baseline justify-between gap-2 mt-2">
                        <div>
                          <span className="text-[11px] font-bold text-sky-400">L1: </span>
                          <span className="text-base font-black text-sky-400">{lineComparison.line1.strictAccuracy}%</span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-emerald-400">L2: </span>
                          <span className="text-base font-black text-emerald-400">{lineComparison.line2.strictAccuracy}%</span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-amber-400">L3: </span>
                          <span className="text-base font-black text-amber-400">{lineComparison.line3.strictAccuracy}%</span>
                        </div>
                      </div>
                      <div className="text-[9.5px] font-extrabold mt-1 text-slate-400 flex items-center gap-1">
                        <span>Leader:</span>
                        <span className={strictLead.textCls}>{strictLead.text}</span>
                      </div>
                    </div>

                    {/* Acceptable Accuracy Card */}
                    <div className={`p-4 rounded-xl border flex flex-col justify-between ${
                      theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-450">Acceptable Accuracy</span>
                      <div className="flex items-baseline justify-between gap-2 mt-2">
                        <div>
                          <span className="text-[11px] font-bold text-sky-400">L1: </span>
                          <span className="text-base font-black text-sky-400">{lineComparison.line1.acceptableAccuracy}%</span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-emerald-400">L2: </span>
                          <span className="text-base font-black text-emerald-400">{lineComparison.line2.acceptableAccuracy}%</span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-amber-400">L3: </span>
                          <span className="text-base font-black text-amber-400">{lineComparison.line3.acceptableAccuracy}%</span>
                        </div>
                      </div>
                      <div className="text-[9.5px] font-extrabold mt-1 text-slate-400 flex items-center gap-1">
                        <span>Leader:</span>
                        <span className={acceptLead.textCls}>{acceptLead.text}</span>
                      </div>
                    </div>

                    {/* Late Rate Card */}
                    <div className={`p-4 rounded-xl border flex flex-col justify-between ${
                      theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-450">Late Rate</span>
                      <div className="flex items-baseline justify-between gap-2 mt-2">
                        <div>
                          <span className="text-[11px] font-bold text-sky-400">L1: </span>
                          <span className="text-base font-black text-rose-400">{lineComparison.line1.lateRate}%</span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-emerald-400">L2: </span>
                          <span className="text-base font-black text-rose-400">{lineComparison.line2.lateRate}%</span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-amber-400">L3: </span>
                          <span className="text-base font-black text-rose-400">{lineComparison.line3.lateRate}%</span>
                        </div>
                      </div>
                      <div className="text-[9.5px] font-extrabold mt-1 text-slate-400 flex items-center gap-1">
                        <span>Lowest Delay:</span>
                        <span className={lateLead.textCls}>{lateLead.topLabel}</span>
                      </div>
                    </div>

                    {/* Total Planned Lots Card */}
                    <div className={`p-4 rounded-xl border flex flex-col justify-between ${
                      theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-450">Planned Lots & Models</span>
                      <div className="flex items-baseline justify-between gap-2 mt-2">
                        <div>
                          <span className="text-[11px] font-bold text-sky-400">L1: </span>
                          <span className={`text-base font-black ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-800'}`}>{lineComparison.line1.plannedCount}</span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-emerald-400">L2: </span>
                          <span className={`text-base font-black ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-800'}`}>{lineComparison.line2.plannedCount}</span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-amber-400">L3: </span>
                          <span className={`text-base font-black ${theme === 'dark-slate' ? 'text-slate-200' : 'text-slate-800'}`}>{lineComparison.line3.plannedCount}</span>
                        </div>
                      </div>
                      <div className="text-[9.5px] font-extrabold mt-1 text-slate-400 flex items-center gap-1">
                        <span>Volume Leader:</span>
                        <span className={lotsLead.textCls}>{lotsLead.topLabel}</span>
                      </div>
                    </div>
                  </div>

                  {/* Interactive SVG Comparison Graph */}
                  <div className={`p-5 rounded-2xl border flex flex-col gap-3 relative ${
                    theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-slate-50/70 border-slate-200'
                  }`}>
                    <div className="flex justify-between items-center flex-wrap gap-2">
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                          {graphViewMode === 'summary' 
                            ? 'Performance Summary Metrics Comparison' 
                            : `Daily Accuracy Trend (${graphMetric === 'acceptable' ? 'Acceptable' : 'Strict'})`}
                        </span>
                        <div className="flex items-center gap-4 text-xs font-bold">
                          <div className="flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded-full bg-sky-500 inline-block shadow-2xs"></span>
                            <span className={theme === 'dark-slate' ? 'text-sky-300' : 'text-sky-700'}>Line 1</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block shadow-2xs"></span>
                            <span className={theme === 'dark-slate' ? 'text-emerald-300' : 'text-emerald-700'}>Line 2</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded-full bg-amber-500 inline-block shadow-2xs"></span>
                            <span className={theme === 'dark-slate' ? 'text-amber-300' : 'text-amber-700'}>Line 3</span>
                          </div>
                        </div>
                      </div>

                      {/* Performance Outcome / Hover Callout */}
                      {graphViewMode === 'summary' ? (
                        hoveredSummaryIdx !== null ? (
                          <div className="text-xs font-extrabold px-3 py-1 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                            {(() => {
                              const m = [
                                { label: 'Strict Accuracy', l1: lineComparison.line1.strictAccuracy, l2: lineComparison.line2.strictAccuracy, l3: lineComparison.line3.strictAccuracy },
                                { label: 'Acceptable Accuracy', l1: lineComparison.line1.acceptableAccuracy, l2: lineComparison.line2.acceptableAccuracy, l3: lineComparison.line3.acceptableAccuracy },
                                { label: 'On-Time Rate', l1: 100 - lineComparison.line1.lateRate, l2: 100 - lineComparison.line2.lateRate, l3: 100 - lineComparison.line3.lateRate },
                                { label: 'Delivered Completion', l1: lineComparison.line1.deliveredRate, l2: lineComparison.line2.deliveredRate, l3: lineComparison.line3.deliveredRate }
                              ][hoveredSummaryIdx];
                              if (!m) return null;
                              const lead = rankThree(m.l1, m.l2, m.l3);
                              return `${m.label}: L1 (${m.l1}%) · L2 (${m.l2}%) · L3 (${m.l3}%) • ${lead.text}`;
                            })()}
                          </div>
                        ) : (
                          <div className="text-xs font-extrabold px-3 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1.5">
                            <span>🏆</span>
                            <span>
                              Overall Leader:{' '}
                              {overallLead.isTied
                                ? `${overallLead.text} (${l1Avg}% score)`
                                : `${overallLead.topLabel} (${l1Avg}% / ${l2Avg}% / ${l3Avg}%)`}
                            </span>
                          </div>
                        )
                      ) : (
                        hoveredTrendIdx !== null && lineComparison.dailyTrend[hoveredTrendIdx] && (
                          <div className="text-xs font-extrabold px-3 py-1 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                            {lineComparison.dailyTrend[hoveredTrendIdx].dateStr} • L1: {
                              graphMetric === 'strict' ? lineComparison.dailyTrend[hoveredTrendIdx].line1Strict : lineComparison.dailyTrend[hoveredTrendIdx].line1Acceptable
                            }% · L2: {
                              graphMetric === 'strict' ? lineComparison.dailyTrend[hoveredTrendIdx].line2Strict : lineComparison.dailyTrend[hoveredTrendIdx].line2Acceptable
                            }% · L3: {
                              graphMetric === 'strict' ? lineComparison.dailyTrend[hoveredTrendIdx].line3Strict : lineComparison.dailyTrend[hoveredTrendIdx].line3Acceptable
                            }%
                          </div>
                        )
                      )}
                    </div>

                    {/* SVG Graph Container */}
                    <div className="w-full h-[230px] relative mt-1 overflow-hidden">
                      {graphViewMode === 'summary' ? (
                        (() => {
                          const metrics = [
                            {
                              key: 'strict',
                              label: 'Strict Accuracy',
                              sublabel: 'Exact On-Time',
                              l1Val: lineComparison.line1.strictAccuracy,
                              l2Val: lineComparison.line2.strictAccuracy,
                              l3Val: lineComparison.line3.strictAccuracy,
                            },
                            {
                              key: 'acceptable',
                              label: 'Acceptable Accuracy',
                              sublabel: 'On-Time + Early',
                              l1Val: lineComparison.line1.acceptableAccuracy,
                              l2Val: lineComparison.line2.acceptableAccuracy,
                              l3Val: lineComparison.line3.acceptableAccuracy,
                            },
                            {
                              key: 'ontime',
                              label: 'On-Time Rate',
                              sublabel: `${lineComparison.line1.lateRate}% / ${lineComparison.line2.lateRate}% / ${lineComparison.line3.lateRate}% late`,
                              l1Val: 100 - lineComparison.line1.lateRate,
                              l2Val: 100 - lineComparison.line2.lateRate,
                              l3Val: 100 - lineComparison.line3.lateRate,
                            },
                            {
                              key: 'delivered',
                              label: 'Items Delivered',
                              sublabel: `${lineComparison.line1.deliveredCount}/${lineComparison.line1.plannedCount} · ${lineComparison.line2.deliveredCount}/${lineComparison.line2.plannedCount} · ${lineComparison.line3.deliveredCount}/${lineComparison.line3.plannedCount}`,
                              l1Val: lineComparison.line1.deliveredRate,
                              l2Val: lineComparison.line2.deliveredRate,
                              l3Val: lineComparison.line3.deliveredRate,
                            },
                          ];

                          const W = 700;
                          const H = 210;
                          const padL = 40;
                          const padR = 20;
                          const padT = 50;
                          const padB = 40;

                          const plotW = W - padL - padR;
                          const plotH = H - padT - padB;
                          const groupW = plotW / metrics.length;
                          const barW = 20;
                          const barGap = 4;

                          const getY = (val: number) => padT + (1 - Math.min(Math.max(val, 0), 100) / 100) * plotH;
                          const gridTicks = [100, 75, 50, 25, 0];

                          return (
                            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full overflow-visible">
                              <defs>
                                <linearGradient id="gradL1Bar" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="1" />
                                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.85" />
                                </linearGradient>
                                <linearGradient id="gradL2Bar" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#34d399" stopOpacity="1" />
                                  <stop offset="100%" stopColor="#059669" stopOpacity="0.85" />
                                </linearGradient>
                                <linearGradient id="gradL3Bar" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#fbbf24" stopOpacity="1" />
                                  <stop offset="100%" stopColor="#d97706" stopOpacity="0.85" />
                                </linearGradient>
                              </defs>

                              {/* Gridlines */}
                              {gridTicks.map(gt => {
                                const yPos = getY(gt);
                                return (
                                  <g key={`grid-${gt}`}>
                                    <line
                                      x1={padL}
                                      y1={yPos}
                                      x2={W - padR}
                                      y2={yPos}
                                      stroke={theme === 'dark-slate' ? '#1e293b' : '#e2e8f0'}
                                      strokeDasharray={gt === 0 || gt === 100 ? 'none' : '3 3'}
                                      strokeWidth="1"
                                    />
                                    <text
                                      x={padL - 8}
                                      y={yPos + 3}
                                      fill={theme === 'dark-slate' ? '#64748b' : '#94a3b8'}
                                      fontSize="8.5"
                                      fontWeight="800"
                                      textAnchor="end"
                                    >
                                      {gt}%
                                    </text>
                                  </g>
                                );
                              })}

                              {/* Metrics Group Bars */}
                              {metrics.map((m, idx) => {
                                const groupCenterX = padL + idx * groupW + groupW / 2;
                                const bar1X = groupCenterX - barW * 1.5 - barGap;
                                const bar2X = groupCenterX - barW / 2;
                                const bar3X = groupCenterX + barW / 2 + barGap;

                                const y1 = getY(m.l1Val);
                                const h1 = padT + plotH - y1;

                                const y2 = getY(m.l2Val);
                                const h2 = padT + plotH - y2;

                                const y3 = getY(m.l3Val);
                                const h3 = padT + plotH - y3;

                                const lead = rankThree(m.l1Val, m.l2Val, m.l3Val);
                                const isHovered = hoveredSummaryIdx === idx;

                                return (
                                  <g
                                    key={m.key}
                                    className="cursor-pointer transition-all"
                                    onMouseEnter={() => setHoveredSummaryIdx(idx)}
                                    onMouseLeave={() => setHoveredSummaryIdx(null)}
                                  >
                                    {/* Background highlight on hover */}
                                    {isHovered && (
                                      <rect
                                        x={padL + idx * groupW + 4}
                                        y={padT - 20}
                                        width={groupW - 8}
                                        height={plotH + 50}
                                        fill={theme === 'dark-slate' ? '#334155' : '#e2e8f0'}
                                        fillOpacity="0.3"
                                        rx="8"
                                      />
                                    )}

                                    {/* Winner Badge on Top */}
                                    <text
                                      x={groupCenterX}
                                      y={padT - 25}
                                      fill={lead.color}
                                      fontSize="9"
                                      fontWeight={lead.isTied ? '800' : '900'}
                                      textAnchor="middle"
                                    >
                                      {lead.text}
                                    </text>

                                    {/* Line 1 Bar */}
                                    <rect
                                      x={bar1X}
                                      y={y1}
                                      width={barW}
                                      height={Math.max(h1, 3)}
                                      rx={4}
                                      fill="url(#gradL1Bar)"
                                      className="transition-all hover:opacity-90"
                                    />
                                    {/* Line 1 Value Text */}
                                    <text
                                      x={bar1X + barW / 2}
                                      y={y1 - 5}
                                      fill="#38bdf8"
                                      fontSize="9.5"
                                      fontWeight="900"
                                      textAnchor="middle"
                                    >
                                      {m.l1Val}%
                                    </text>

                                    {/* Line 2 Bar */}
                                    <rect
                                      x={bar2X}
                                      y={y2}
                                      width={barW}
                                      height={Math.max(h2, 3)}
                                      rx={4}
                                      fill="url(#gradL2Bar)"
                                      className="transition-all hover:opacity-90"
                                    />
                                    {/* Line 2 Value Text */}
                                    <text
                                      x={bar2X + barW / 2}
                                      y={y2 - 5}
                                      fill="#34d399"
                                      fontSize="9.5"
                                      fontWeight="900"
                                      textAnchor="middle"
                                    >
                                      {m.l2Val}%
                                    </text>

                                    {/* Line 3 Bar */}
                                    <rect
                                      x={bar3X}
                                      y={y3}
                                      width={barW}
                                      height={Math.max(h3, 3)}
                                      rx={4}
                                      fill="url(#gradL3Bar)"
                                      className="transition-all hover:opacity-90"
                                    />
                                    {/* Line 3 Value Text */}
                                    <text
                                      x={bar3X + barW / 2}
                                      y={y3 - 5}
                                      fill="#f59e0b"
                                      fontSize="9.5"
                                      fontWeight="900"
                                      textAnchor="middle"
                                    >
                                      {m.l3Val}%
                                    </text>

                                    {/* Metric Title Label */}
                                    <text
                                      x={groupCenterX}
                                      y={padT + plotH + 16}
                                      fill={isHovered ? '#818cf8' : (theme === 'dark-slate' ? '#e2e8f0' : '#334155')}
                                      fontSize="9.5"
                                      fontWeight="900"
                                      textAnchor="middle"
                                    >
                                      {m.label}
                                    </text>

                                    {/* Metric Sub-label */}
                                    <text
                                      x={groupCenterX}
                                      y={padT + plotH + 28}
                                      fill={theme === 'dark-slate' ? '#64748b' : '#94a3b8'}
                                      fontSize="8"
                                      fontWeight="700"
                                      textAnchor="middle"
                                    >
                                      {m.sublabel}
                                    </text>
                                  </g>
                                );
                              })}
                            </svg>
                          );
                        })()
                      ) : (
                        (() => {
                          const trend = lineComparison.dailyTrend;
                          const N = trend.length;
                          if (N === 0) return <div className="text-center py-20 text-slate-500 font-bold">No date data available</div>;

                          const W = 700;
                          const H = 180;
                          const padL = 40;
                          const padR = 20;
                          const padT = 20;
                          const padB = 30;

                          const plotW = W - padL - padR;
                          const plotH = H - padT - padB;

                          const getX = (idx: number) => padL + (N > 1 ? (idx / (N - 1)) * plotW : plotW / 2);
                          const getY = (val: number) => padT + (1 - val / 100) * plotH;

                          const pointsL1 = trend.map((d, i) => {
                            const val = graphMetric === 'strict' ? d.line1Strict : d.line1Acceptable;
                            return { x: getX(i), y: getY(val), val, d };
                          });

                          const pointsL2 = trend.map((d, i) => {
                            const val = graphMetric === 'strict' ? d.line2Strict : d.line2Acceptable;
                            return { x: getX(i), y: getY(val), val, d };
                          });

                          const pointsL3 = trend.map((d, i) => {
                            const val = graphMetric === 'strict' ? d.line3Strict : d.line3Acceptable;
                            return { x: getX(i), y: getY(val), val, d };
                          });

                          const pathL1 = pointsL1.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
                          const pathL2 = pointsL2.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
                          const pathL3 = pointsL3.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

                          const areaL1 = `${pathL1} L ${pointsL1[pointsL1.length - 1].x} ${padT + plotH} L ${pointsL1[0].x} ${padT + plotH} Z`;
                          const areaL2 = `${pathL2} L ${pointsL2[pointsL2.length - 1].x} ${padT + plotH} L ${pointsL2[0].x} ${padT + plotH} Z`;
                          const areaL3 = `${pathL3} L ${pointsL3[pointsL3.length - 1].x} ${padT + plotH} L ${pointsL3[0].x} ${padT + plotH} Z`;

                          const gridTicks = [100, 75, 50, 25, 0];

                          return (
                            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full overflow-visible">
                              <defs>
                                <linearGradient id="gradL1" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.22" />
                                  <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.0" />
                                </linearGradient>
                                <linearGradient id="gradL2" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
                                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                                </linearGradient>
                                <linearGradient id="gradL3" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.22" />
                                  <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.0" />
                                </linearGradient>
                              </defs>

                              {/* Horizontal Gridlines & Y-axis Labels */}
                              {gridTicks.map(gt => {
                                const yPos = getY(gt);
                                return (
                                  <g key={gt}>
                                    <line
                                      x1={padL}
                                      y1={yPos}
                                      x2={W - padR}
                                      y2={yPos}
                                      stroke={theme === 'dark-slate' ? '#1e293b' : '#e2e8f0'}
                                      strokeDasharray={gt === 0 || gt === 100 ? 'none' : '3 3'}
                                      strokeWidth="1"
                                    />
                                    <text
                                      x={padL - 8}
                                      y={yPos + 3}
                                      fill={theme === 'dark-slate' ? '#64748b' : '#94a3b8'}
                                      fontSize="8"
                                      fontWeight="800"
                                      textAnchor="end"
                                    >
                                      {gt}%
                                    </text>
                                  </g>
                                );
                              })}

                              {/* Area fills */}
                              <path d={areaL1} fill="url(#gradL1)" />
                              <path d={areaL2} fill="url(#gradL2)" />
                              <path d={areaL3} fill="url(#gradL3)" />

                              {/* Line Paths */}
                              <path d={pathL1} fill="none" stroke="#3b82f6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                              <path d={pathL2} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                              <path d={pathL3} fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

                              {/* Data Points */}
                              {pointsL1.map((p, i) => (
                                <circle
                                  key={`l1-${i}`}
                                  cx={p.x}
                                  cy={p.y}
                                  r={hoveredTrendIdx === i ? "5" : "3.5"}
                                  fill="#3b82f6"
                                  stroke={theme === 'dark-slate' ? '#0f172a' : '#ffffff'}
                                  strokeWidth="2"
                                  className="transition-all cursor-pointer hover:r-6"
                                  onMouseEnter={() => setHoveredTrendIdx(i)}
                                  onMouseLeave={() => setHoveredTrendIdx(null)}
                                />
                              ))}

                              {pointsL2.map((p, i) => (
                                <circle
                                  key={`l2-${i}`}
                                  cx={p.x}
                                  cy={p.y}
                                  r={hoveredTrendIdx === i ? "5" : "3.5"}
                                  fill="#10b981"
                                  stroke={theme === 'dark-slate' ? '#0f172a' : '#ffffff'}
                                  strokeWidth="2"
                                  className="transition-all cursor-pointer hover:r-6"
                                  onMouseEnter={() => setHoveredTrendIdx(i)}
                                  onMouseLeave={() => setHoveredTrendIdx(null)}
                                />
                              ))}

                              {pointsL3.map((p, i) => (
                                <circle
                                  key={`l3-${i}`}
                                  cx={p.x}
                                  cy={p.y}
                                  r={hoveredTrendIdx === i ? "5" : "3.5"}
                                  fill="#f59e0b"
                                  stroke={theme === 'dark-slate' ? '#0f172a' : '#ffffff'}
                                  strokeWidth="2"
                                  className="transition-all cursor-pointer hover:r-6"
                                  onMouseEnter={() => setHoveredTrendIdx(i)}
                                  onMouseLeave={() => setHoveredTrendIdx(null)}
                                />
                              ))}

                              {/* Hover vertical line highlight */}
                              {hoveredTrendIdx !== null && (
                                <line
                                  x1={getX(hoveredTrendIdx)}
                                  y1={padT}
                                  x2={getX(hoveredTrendIdx)}
                                  y2={padT + plotH}
                                  stroke="#818cf8"
                                  strokeDasharray="2 2"
                                  strokeWidth="1.5"
                                />
                              )}

                              {/* X-axis Date Labels */}
                              {trend.map((d, i) => {
                                if (N > 15 && i % Math.ceil(N / 12) !== 0 && i !== N - 1) return null;
                                return (
                                  <text
                                    key={`x-${i}`}
                                    x={getX(i)}
                                    y={H - 8}
                                    fill={hoveredTrendIdx === i ? '#818cf8' : (theme === 'dark-slate' ? '#64748b' : '#94a3b8')}
                                    fontSize="8.5"
                                    fontWeight={hoveredTrendIdx === i ? "900" : "700"}
                                    textAnchor="middle"
                                  >
                                    {d.dayLabel}
                                  </text>
                                );
                              })}
                            </svg>
                          );
                        })()
                      )}
                    </div>
                  </div>

                  {/* Detailed Side-by-Side Metric Bar Breakdown & Matrix Table */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                    
                    {/* Visual Tri-Bar Metric Cards */}
                    <div className={`p-4 rounded-xl border flex flex-col gap-3.5 ${
                      theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <h4 className="text-xs font-black uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                        <span>📊</span> Key Metrics Comparison
                      </h4>

                      <div className="space-y-3 text-xs">
                        {/* Strict Accuracy */}
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] font-bold">
                            <span>Strict Accuracy (On-Time)</span>
                            <span>L1: {lineComparison.line1.strictAccuracy}% | L2: {lineComparison.line2.strictAccuracy}% | L3: {lineComparison.line3.strictAccuracy}%</span>
                          </div>
                          <div className="w-full bg-slate-800/20 h-2 rounded-full overflow-hidden flex gap-0.5">
                            <div className="bg-sky-500 h-full transition-all" style={{ width: `${lineComparison.line1.strictAccuracy}%` }}></div>
                            <div className="bg-emerald-500 h-full transition-all opacity-80" style={{ width: `${lineComparison.line2.strictAccuracy}%` }}></div>
                            <div className="bg-amber-500 h-full transition-all opacity-85" style={{ width: `${lineComparison.line3.strictAccuracy}%` }}></div>
                          </div>
                        </div>

                        {/* Acceptable Accuracy */}
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] font-bold">
                            <span>Acceptable Accuracy (On-Time + Early)</span>
                            <span>L1: {lineComparison.line1.acceptableAccuracy}% | L2: {lineComparison.line2.acceptableAccuracy}% | L3: {lineComparison.line3.acceptableAccuracy}%</span>
                          </div>
                          <div className="w-full bg-slate-800/20 h-2 rounded-full overflow-hidden flex gap-0.5">
                            <div className="bg-sky-500 h-full transition-all" style={{ width: `${lineComparison.line1.acceptableAccuracy}%` }}></div>
                            <div className="bg-emerald-500 h-full transition-all opacity-80" style={{ width: `${lineComparison.line2.acceptableAccuracy}%` }}></div>
                            <div className="bg-amber-500 h-full transition-all opacity-85" style={{ width: `${lineComparison.line3.acceptableAccuracy}%` }}></div>
                          </div>
                        </div>

                        {/* Late Rate */}
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] font-bold">
                            <span>Late Rate</span>
                            <span>L1: {lineComparison.line1.lateRate}% | L2: {lineComparison.line2.lateRate}% | L3: {lineComparison.line3.lateRate}%</span>
                          </div>
                          <div className="w-full bg-slate-800/20 h-2 rounded-full overflow-hidden flex gap-0.5">
                            <div className="bg-rose-500 h-full transition-all" style={{ width: `${lineComparison.line1.lateRate}%` }}></div>
                            <div className="bg-orange-500 h-full transition-all opacity-80" style={{ width: `${lineComparison.line2.lateRate}%` }}></div>
                            <div className="bg-amber-500 h-full transition-all opacity-80" style={{ width: `${lineComparison.line3.lateRate}%` }}></div>
                          </div>
                        </div>

                        {/* Delivered Completion Rate */}
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] font-bold">
                            <span>Items Delivered Completion</span>
                            <span>L1: {lineComparison.line1.deliveredRate}% | L2: {lineComparison.line2.deliveredRate}% | L3: {lineComparison.line3.deliveredRate}%</span>
                          </div>
                          <div className="w-full bg-slate-800/20 h-2 rounded-full overflow-hidden flex gap-0.5">
                            <div className="bg-sky-500 h-full transition-all" style={{ width: `${lineComparison.line1.deliveredRate}%` }}></div>
                            <div className="bg-emerald-500 h-full transition-all opacity-80" style={{ width: `${lineComparison.line2.deliveredRate}%` }}></div>
                            <div className="bg-amber-500 h-full transition-all opacity-85" style={{ width: `${lineComparison.line3.deliveredRate}%` }}></div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Matrix Comparison Table */}
                    <div className={`p-4 rounded-xl border flex flex-col gap-3 ${
                      theme === 'dark-slate' ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <h4 className="text-xs font-black uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                        <span>📋</span> Performance Summary Matrix
                      </h4>

                      <div className="overflow-x-auto rounded-lg border border-slate-800/10">
                        <table className="w-full text-left border-collapse text-[10px] font-bold min-w-[480px]">
                          <thead>
                            <tr className={`border-b ${theme === 'dark-slate' ? 'bg-slate-900 border-slate-800 text-slate-400' : 'bg-slate-100 border-slate-200 text-slate-600'}`}>
                              <th className="py-2 px-2.5">METRIC</th>
                              <th className="py-2 px-2.5 text-center text-sky-400">LINE 1</th>
                              <th className="py-2 px-2.5 text-center text-emerald-400">LINE 2</th>
                              <th className="py-2 px-2.5 text-center text-amber-400">LINE 3</th>
                              <th className="py-2 px-2.5 text-right">LEADING LINE</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/10">
                            <tr>
                              <td className="py-1.5 px-2.5 font-extrabold">Planned Lots</td>
                              <td className="py-1.5 px-2.5 text-center font-mono">{lineComparison.line1.plannedCount}</td>
                              <td className="py-1.5 px-2.5 text-center font-mono">{lineComparison.line2.plannedCount}</td>
                              <td className="py-1.5 px-2.5 text-center font-mono">{lineComparison.line3.plannedCount}</td>
                              <td className="py-1.5 px-2.5 text-right text-slate-400">{lotsLead.topLabel}</td>
                            </tr>
                            <tr>
                              <td className="py-1.5 px-2.5 font-extrabold">Strict Accuracy</td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-sky-400">{lineComparison.line1.strictAccuracy}%</td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-emerald-400">{lineComparison.line2.strictAccuracy}%</td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-amber-400">{lineComparison.line3.strictAccuracy}%</td>
                              <td className="py-1.5 px-2.5 text-right font-black">
                                <span className={strictLead.textCls}>{strictLead.text}</span>
                              </td>
                            </tr>
                            <tr>
                              <td className="py-1.5 px-2.5 font-extrabold">Acceptable Accuracy</td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-sky-400">{lineComparison.line1.acceptableAccuracy}%</td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-emerald-400">{lineComparison.line2.acceptableAccuracy}%</td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-amber-400">{lineComparison.line3.acceptableAccuracy}%</td>
                              <td className="py-1.5 px-2.5 text-right font-black">
                                <span className={acceptLead.textCls}>{acceptLead.text}</span>
                              </td>
                            </tr>
                            <tr>
                              <td className="py-1.5 px-2.5 font-extrabold">Late Rate</td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-rose-400">{lineComparison.line1.lateRate}%</td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-rose-400">{lineComparison.line2.lateRate}%</td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-rose-400">{lineComparison.line3.lateRate}%</td>
                              <td className="py-1.5 px-2.5 text-right font-black">
                                <span className={lateLead.textCls}>{lateLead.text}</span>
                              </td>
                            </tr>
                            <tr>
                              <td className="py-1.5 px-2.5 font-extrabold">Delivered Items</td>
                              <td className="py-1.5 px-2.5 text-center font-mono">{lineComparison.line1.deliveredCount} ({lineComparison.line1.deliveredRate}%)</td>
                              <td className="py-1.5 px-2.5 text-center font-mono">{lineComparison.line2.deliveredCount} ({lineComparison.line2.deliveredRate}%)</td>
                              <td className="py-1.5 px-2.5 text-center font-mono">{lineComparison.line3.deliveredCount} ({lineComparison.line3.deliveredRate}%)</td>
                              <td className="py-1.5 px-2.5 text-right font-black text-slate-400">
                                {rankThree(lineComparison.line1.deliveredRate, lineComparison.line2.deliveredRate, lineComparison.line3.deliveredRate).topLabel}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>

                  </div>
                </>
              );
            })()}
          </div>

        </div>
        </>
      )}

      </div>
    </div>
  );

  return (
    <>
      {isEmbedded ? (
        renderContent
      ) : (
        <div
          className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={onClose}
        >
          {renderContent}
        </div>
      )}

      {selectedOrderForDetail && (
        <OrderMiniDetailModal
          order={selectedOrderForDetail}
          onClose={() => setSelectedOrderForDetail(null)}
          offDays={offDays}
          ovtDays={ovtDays}
          ovtConfigs={ovtConfigs}
          modelLeadTimes={modelLeadTimes}
          modelCatalogue={modelCatalogue}
        />
      )}
    </>
  );
}
