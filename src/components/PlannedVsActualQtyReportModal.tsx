import React, { useRef, useState, useEffect, useMemo } from 'react';
import { toPng, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { 
  X, Download, FileText, Image, Check, 
  Calendar, Printer, Briefcase, Search,
  BarChart3, ChevronDown, ChevronRight, ChevronLeft, Layers, Hash, Sparkles,
  SlidersHorizontal, Pin, PinOff, Filter, CheckCircle2,
  ArrowUpDown, ArrowUp, ArrowDown, RotateCcw, Truck, CheckCircle, Clock,
  ArrowLeftRight, TrendingUp, TrendingDown, Ban, PlusCircle
} from 'lucide-react';
import { ProductionOrder, ModelCatalogueItem } from '../types';
import { toSentenceCase, toUpperCase } from '../utils/textHelper';
import { LanguageMode } from '../utils/codex';
import { getActualDateFromHistory, isCantDeliver, isDeliveredNextMonth } from '../utils/dateHelper';
import { YearMonthPicker } from './YearMonthPicker';
import BuyerFilterSelect, { ALL_BUYERS_VALUE, getUniqueBuyers, hasOrdersWithoutBuyer, matchesBuyerFilter } from './BuyerFilterSelect';
import * as XLSX from 'xlsx';
import { APP_LOGO as farrasiLogo } from '../constants/logo';
import { useEscapeKey } from '../hooks/useEscapeKey';

export type SalesOrderSubmenu = 'plan' | 'actual_delivery' | 'plan_vs_delivery';
export type PlanVsDeliveryOutcome = 'more' | 'less' | 'not_worked' | 'unplan' | 'exact';
export type OutcomeFilter = 'all' | PlanVsDeliveryOutcome;

/**
 * Resolves the actual Finished Goods (FG) / delivery date for an order.
 * Returns ISO date string (YYYY-MM-DD) or null if order has not reached Finish Goods yet.
 */
export function getOrderActualDeliveryDate(o: ProductionOrder): string | null {
  if (o.actualFGFinishDate) {
    return o.actualFGFinishDate.substring(0, 10);
  }
  const histDate = getActualDateFromHistory(o, 'fg');
  if (histDate) {
    return histDate.substring(0, 10);
  }
  const s = (o.status || '').toLowerCase().trim();
  const isFG = s.includes('finish') || s.includes('good') || s.includes('fg') || s.includes('done') || s.includes('complete');
  if (isFG || (o.completedQty || 0) > 0) {
    if (o.dueDate) return o.dueDate.substring(0, 10);
    if (o.startDate) return o.startDate.substring(0, 10);
  }
  return null;
}

interface PlannedVsActualQtyReportModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  orders: ProductionOrder[];
  processes?: string[];
  modelCatalogue?: ModelCatalogueItem[];
  activeBoardName?: string;
  selectedMonthFilter?: string;
  selectedLineFilter?: string;
  isEmbedded?: boolean;
  langMode?: LanguageMode;
  initialSubmenu?: SalesOrderSubmenu;
}

type GroupingMode = 'byModel' | 'byOrder';

export default function PlannedVsActualQtyReportModal({
  isOpen = false,
  onClose,
  orders: rawOrders,
  modelCatalogue = [],
  activeBoardName = 'Production Workspace',
  selectedMonthFilter = 'All',
  selectedLineFilter = 'All',
  isEmbedded = false,
  initialSubmenu = 'plan'
}: PlannedVsActualQtyReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);

  const [buyerFilter, setBuyerFilter] = useState<string>(ALL_BUYERS_VALUE);
  const buyerOptions = useMemo(() => ({
    buyers: getUniqueBuyers(rawOrders),
    includeNoBuyer: hasOrdersWithoutBuyer(rawOrders),
  }), [rawOrders]);

  const orders = useMemo(() => {
    if (buyerFilter === ALL_BUYERS_VALUE) return rawOrders;
    return rawOrders.filter(o => matchesBuyerFilter(o, buyerFilter));
  }, [rawOrders, buyerFilter]);

  // Submenu: 'plan' | 'actual_delivery' | 'plan_vs_delivery'
  const [activeSubmenu, setActiveSubmenu] = useState<SalesOrderSubmenu>(initialSubmenu || 'plan');
  const [selectedOutcomes, setSelectedOutcomes] = useState<PlanVsDeliveryOutcome[]>([]);

  const toggleOutcomeFilter = (target: OutcomeFilter) => {
    if (target === 'all') {
      setSelectedOutcomes([]);
      return;
    }
    const isCombinable = target === 'not_worked' || target === 'unplan';
    setSelectedOutcomes(prev => {
      if (!isCombinable) {
        return prev.length === 1 && prev[0] === target ? [] : [target];
      }
      const onlyCombinablesActive = prev.every(o => o === 'not_worked' || o === 'unplan');
      if (!onlyCombinablesActive) {
        return [target];
      }
      return prev.includes(target) ? prev.filter(o => o !== target) : [...prev, target];
    });
  };

  // States
  const [monthFilter, setMonthFilter] = useState<string>('All');
  const [lineFilter, setLineFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [groupingMode, setGroupingMode] = useState<GroupingMode>('byOrder');
  const [reportTitle, setReportTitle] = useState('Planned vs Actual Quantity Report');
  const [reportSubtitle, setReportSubtitle] = useState('Production Quantity Summary & Fulfillment Audit');
  const [isExporting, setIsExporting] = useState(false);
  const [exportType, setExportType] = useState<'PDF' | 'JPG' | null>(null);

  // Sorting state (default: separated by line then fg date early to late)
  type SortColumn = 'default' | 'label' | 'meta1' | 'meta2' | 'fgPlanDate' | 'planned' | 'actual' | 'money' | 'percent' | 'variance' | 'outcome';
  type SortDirection = 'asc' | 'desc';
  const [sortColumn, setSortColumn] = useState<SortColumn>('default');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const handleColumnSort = (col: SortColumn) => {
    if (sortColumn === col) {
      if (sortDirection === 'asc') {
        setSortDirection('desc');
      } else {
        setSortColumn('default');
        setSortDirection('asc');
      }
    } else {
      setSortColumn(col);
      if (col === 'planned' || col === 'actual' || col === 'money' || col === 'percent' || col === 'variance') {
        setSortDirection('desc');
      } else {
        setSortDirection('asc');
      }
    }
  };

  const resetToDefaultSort = () => {
    setSortColumn('default');
    setSortDirection('asc');
  };

  // Floating Quick Filters on the Left
  const [isFloatingPanelMinimized, setIsFloatingPanelMinimized] = useState(false);
  const [showDocSettings, setShowDocSettings] = useState(false);

  const getDefaultMonthFilter = () => {
    if (selectedMonthFilter && selectedMonthFilter !== 'All') {
      return selectedMonthFilter;
    }
    const now = new Date();
    const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const months = Array.from(new Set(orders.map(o => (o.dueDate || '').substring(0, 7)))).filter(Boolean).sort();
    if (months.includes(currentYm)) {
      return currentYm;
    }
    if (months.length > 0) {
      return months[months.length - 1];
    }
    return 'All';
  };

  // Initialize filters based on props - runs only when the report opens or the
  // parent's own filter selection changes, not on every board data update
  // (orders intentionally excluded from deps below - see bug history).
  useEffect(() => {
    if (isOpen || isEmbedded) {
      setMonthFilter(getDefaultMonthFilter());
      setLineFilter(selectedLineFilter || 'All');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isEmbedded, selectedMonthFilter, selectedLineFilter]);

  // Sync active submenu when initialSubmenu changes
  useEffect(() => {
    if (initialSubmenu) {
      setActiveSubmenu(initialSubmenu);
    }
  }, [initialSubmenu]);

  const handleSelectSubmenu = (nextSubmenu: SalesOrderSubmenu) => {
    if (nextSubmenu === activeSubmenu) return;
    setActiveSubmenu(nextSubmenu);
    setMonthFilter(getDefaultMonthFilter());
    setLineFilter('All');
    setBuyerFilter(ALL_BUYERS_VALUE);
    setSearchQuery('');
    setGroupingMode('byOrder');
    setSelectedOutcomes([]);
    resetToDefaultSort();
  };

  // Set report title dynamically
  useEffect(() => {
    if (isOpen || isEmbedded) {
      const isActual = activeSubmenu === 'actual_delivery';
      const isCompare = activeSubmenu === 'plan_vs_delivery';
      let title = isCompare
        ? 'Plan vs Delivery Variance Report'
        : isActual
          ? 'Actual Delivery Report'
          : 'Planned vs Actual Qty Report';
      if (groupingMode === 'byModel') {
        title = isCompare
          ? 'Plan vs Delivery Variance per Model'
          : isActual
            ? 'Actual Delivery Report per Model'
            : 'Planned vs Actual Qty Report per Model';
      } else {
        title = isCompare
          ? 'Plan vs Delivery Variance per Order ID'
          : isActual
            ? 'Actual Delivery Report per Order ID'
            : 'Planned vs Actual Qty Report per Order ID';
      }
      
      const parts: string[] = [];
      if (monthFilter && monthFilter !== 'All') {
        parts.push(formatMonthYearLocal(monthFilter));
      }
      if (lineFilter && lineFilter !== 'All') {
        parts.push(lineFilter);
      }
      if (parts.length > 0) {
        title = `${title} (${parts.join(' - ')})`;
      }
      setReportTitle(title);
      setReportSubtitle(
        isCompare
          ? 'Direct Plan vs Delivery Reconciliation — Over, Short, Not Worked & Unplanned Orders'
          : isActual
            ? 'Actual Completed Delivery to Finish Goods (FG) & Realized Achievements'
            : 'Production Quantity Summary & Scheduled Fulfillment Audit'
      );
    }
  }, [isOpen, isEmbedded, monthFilter, lineFilter, groupingMode, activeSubmenu]);

  // Extract available months from data (incorporating both planned due dates and actual delivery dates)
  const availableMonths = React.useMemo(() => {
    const set = new Set<string>();
    orders.forEach(o => {
      [o.dueDate, o.actualCuttingStart, o.actualSewingStart, o.actualFGFinishDate].forEach(dateStr => {
        if (dateStr && dateStr.length >= 7) {
          set.add(dateStr.substring(0, 7));
        }
      });
      const delDate = getOrderActualDeliveryDate(o);
      if (delDate && delDate.length >= 7) {
        set.add(delDate.substring(0, 7));
      }
    });
    return Array.from(set).sort();
  }, [orders]);

  // Extract available lines
  const availableLines = React.useMemo(() => {
    const set = new Set<string>();
    orders.forEach(o => {
      if (o.line) {
        set.add(o.line);
      }
    });
    return Array.from(set).sort();
  }, [orders]);

  // Submenu Count badges for current month & line
  const planOrdersCount = React.useMemo(() => {
    return orders.filter(o => {
      const isCorduroy = o.orderNumber === 'PO-210' || (o.styleCode && o.styleCode.toLowerCase().includes('cord'));
      let matchesMonth = false;
      if (monthFilter === 'All') {
        matchesMonth = true;
      } else if (isCorduroy) {
        matchesMonth = monthFilter === '2026-08';
      } else {
        const dueMonth = (o.dueDate || '').substring(0, 7);
        matchesMonth = dueMonth === monthFilter;
      }
      const matchesLine = lineFilter === 'All' || (o.line || 'Line 2') === lineFilter;
      return matchesMonth && matchesLine;
    }).length;
  }, [orders, monthFilter, lineFilter]);

  const actualDeliveryOrdersCount = React.useMemo(() => {
    return orders.filter(o => {
      const act = getOrderActualDeliveryDate(o);
      if (!act) return false;
      const matchesMonth = monthFilter === 'All' || act.substring(0, 7) === monthFilter;
      const matchesLine = lineFilter === 'All' || (o.line || 'Line 2') === lineFilter;
      return matchesMonth && matchesLine;
    }).length;
  }, [orders, monthFilter, lineFilter]);

  function formatShortMonthYear(ym?: string): string {
    if (!ym || ym.length < 7) return ym || '';
    const [y, m] = ym.split('-');
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const idx = parseInt(m, 10) - 1;
    if (idx >= 0 && idx < 12) return `${monthNames[idx]} ${y}`;
    return ym;
  }

  function formatSignedIdr(val: number): string {
    const rounded = Math.round(val);
    if (rounded > 0) return `+Rp ${rounded.toLocaleString('id-ID')}`;
    if (rounded < 0) return `-Rp ${Math.abs(rounded).toLocaleString('id-ID')}`;
    return 'Rp 0';
  }

  // Helper to evaluate a single order's Plan vs Delivery position in the selected monthFilter
  function evaluateOrderPlanVsDelivery(o: ProductionOrder, targetMonth: string) {
    const isCorduroy = o.orderNumber === 'PO-210' || (o.styleCode && o.styleCode.toLowerCase().includes('cord'));
    const rawPlanDate = o.dueDate ? o.dueDate.substring(0, 10) : '';
    const planMonth = isCorduroy ? '2026-08' : (rawPlanDate.length >= 7 ? rawPlanDate.substring(0, 7) : '');

    const sNorm = (o.status || '').toLowerCase().trim();
    const isFGFinished = sNorm.includes('finish') || sNorm.includes('good') || sNorm.includes('fg') || sNorm.includes('done') || sNorm.includes('complete');
    const totalDeliveredQty = (o.completedQty != null && o.completedQty > 0)
      ? o.completedQty
      : (isFGFinished ? (o.quantity || 0) : 0);

    const rawDelivDate = getOrderActualDeliveryDate(o) || '';
    const delivMonth = rawDelivDate.length >= 7 ? rawDelivDate.substring(0, 7) : '';

    const isPlannedInMonth = !o.isUnplanned && Boolean(planMonth) && (targetMonth === 'All' || planMonth === targetMonth);
    const isDeliveredInMonth = totalDeliveredQty > 0 && (
      targetMonth === 'All'
        ? true
        : (delivMonth ? delivMonth === targetMonth : planMonth === targetMonth)
    );

    const planQty = isPlannedInMonth ? (o.quantity || 0) : 0;
    const delivQty = isDeliveredInMonth ? totalDeliveredQty : 0;
    const variance = delivQty - planQty;

    let outcome: PlanVsDeliveryOutcome = 'exact';
    if (planQty === 0 && delivQty > 0) outcome = 'unplan';
    else if (planQty > 0 && delivQty === 0) outcome = 'not_worked';
    else if (planQty > 0 && delivQty > planQty) outcome = 'more';
    else if (planQty > 0 && delivQty > 0 && delivQty < planQty) outcome = 'less';
    else outcome = 'exact';

    let reason = '';
    if (outcome === 'unplan') {
      if (o.isUnplanned) {
        reason = o.notes?.trim() || 'Unplanned Order';
      } else if (targetMonth !== 'All' && planMonth && planMonth < targetMonth) {
        reason = `Carryover (${formatShortMonthYear(planMonth)})`;
      } else if (targetMonth !== 'All' && planMonth && planMonth > targetMonth) {
        reason = `Pulled (${formatShortMonthYear(planMonth)})`;
      } else {
        reason = o.notes?.trim() || 'No Plan Date';
      }
    } else if (outcome === 'not_worked') {
      if (targetMonth !== 'All' && totalDeliveredQty > 0 && delivMonth && delivMonth !== targetMonth) {
        reason = `Delivered ${formatShortMonthYear(delivMonth)}`;
      } else if (o.isDeliveredNextMonth || isDeliveredNextMonth(o)) {
        reason = 'Moved Next Month';
      } else if (isCantDeliver(o) || o.isMissed) {
        reason = o.missedReason?.trim() || "Can't Deliver";
      } else if (sNorm.includes('sew')) {
        reason = 'Still Sewing';
      } else if (sNorm.includes('cut')) {
        reason = 'Still Cutting';
      } else {
        reason = o.status || 'Not Started';
      }
    } else if (outcome === 'more') {
      reason = `+${variance.toLocaleString()} pcs over plan`;
    } else if (outcome === 'less') {
      reason = `${variance.toLocaleString()} pcs under plan`;
    } else {
      reason = '100% On Target';
    }

    return {
      isIncluded: planQty > 0 || delivQty > 0,
      planMonth,
      delivMonth,
      rawPlanDate,
      rawDelivDate,
      planQty,
      delivQty,
      variance,
      outcome,
      reason,
    };
  }

  const planVsDeliveryOrdersCount = React.useMemo(() => {
    return orders.filter(o => {
      const matchesLine = lineFilter === 'All' || (o.line || 'Line 2') === lineFilter;
      if (!matchesLine) return false;
      return evaluateOrderPlanVsDelivery(o, monthFilter).isIncluded;
    }).length;
  }, [orders, monthFilter, lineFilter]);

  // Filter orders by line and month based on active submenu:
  // - 'plan': based strictly on Finished Goods (FG) plan due date (o.dueDate)
  // - 'actual_delivery': based strictly on actual delivery date in that month
  // - 'plan_vs_delivery': union of planned in month OR delivered in month
  const filteredOrders = React.useMemo(() => {
    return orders.filter(o => {
      const matchesLine = lineFilter === 'All' || (o.line || 'Line 2') === lineFilter;
      if (!matchesLine) return false;

      if (activeSubmenu === 'plan_vs_delivery') {
        return evaluateOrderPlanVsDelivery(o, monthFilter).isIncluded;
      }

      if (activeSubmenu === 'actual_delivery') {
        const actDate = getOrderActualDeliveryDate(o);
        if (!actDate) return false;

        if (monthFilter === 'All') return true;
        return actDate.substring(0, 7) === monthFilter;
      } else {
        const isCorduroy = o.orderNumber === 'PO-210' || (o.styleCode && o.styleCode.toLowerCase().includes('cord'));
        let matchesMonth = false;
        if (monthFilter === 'All') {
          matchesMonth = true;
        } else if (isCorduroy) {
          matchesMonth = monthFilter === '2026-08';
        } else {
          const dueMonth = (o.dueDate || '').substring(0, 7);
          matchesMonth = dueMonth === monthFilter;
        }
        return matchesMonth;
      }
    });
  }, [orders, monthFilter, lineFilter, activeSubmenu]);

  // Helper date formatters for FG Plan Date
  function formatFGPlanDate(dateStr?: string): string {
    if (!dateStr || dateStr === 'N/A' || dateStr === '-') return '-';
    const clean = dateStr.substring(0, 10);
    const parts = clean.split('-');
    if (parts.length === 3) {
      const year = parts[0];
      const month = parseInt(parts[1], 10);
      const day = parseInt(parts[2], 10);
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      if (!isNaN(month) && !isNaN(day) && month >= 1 && month <= 12) {
        return `${day} ${monthNames[month - 1]} ${year}`;
      }
    }
    return dateStr;
  }

  function formatFGPlanDateRange(dates: string[]): string {
    const validDates = Array.from(new Set(dates.filter(d => d && d !== 'N/A' && d !== '-'))).sort();
    if (validDates.length === 0) return '-';
    if (validDates.length === 1) return formatFGPlanDate(validDates[0]);
    
    const first = validDates[0].substring(0, 10);
    const last = validDates[validDates.length - 1].substring(0, 10);
    
    const fParts = first.split('-');
    const lParts = last.split('-');
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    if (fParts.length === 3 && lParts.length === 3) {
      const fYear = fParts[0];
      const fMonth = parseInt(fParts[1], 10);
      const fDay = parseInt(fParts[2], 10);
      
      const lYear = lParts[0];
      const lMonth = parseInt(lParts[1], 10);
      const lDay = parseInt(lParts[2], 10);
      
      if (fYear === lYear && fMonth === lMonth) {
        return `${fDay} - ${lDay} ${monthNames[fMonth - 1]} ${fYear}`;
      }
      if (fYear === lYear) {
        return `${fDay} ${monthNames[fMonth - 1]} - ${lDay} ${monthNames[lMonth - 1]} ${fYear}`;
      }
      return `${fDay} ${monthNames[fMonth - 1]} ${fYear} - ${lDay} ${monthNames[lMonth - 1]} ${lYear}`;
    }
    
    return `${formatFGPlanDate(first)} - ${formatFGPlanDate(last)}`;
  }

  // Helper for stage color-coded pills (Stage-only priority matching the Stage legend)
  function getStagePillStyle(status?: string, isMissed?: boolean) {
    const norm = (status || '').toLowerCase().trim();
    if (norm.includes('fg') || norm.includes('finish') || norm.includes('good') || norm.includes('complete') || norm.includes('done')) {
      return {
        bg: 'bg-emerald-50 text-emerald-800 border-emerald-250 shadow-3xs',
        dot: 'bg-emerald-500',
        label: 'Finish Good',
      };
    }
    if (norm.includes('sew')) {
      return {
        bg: 'bg-amber-50 text-amber-800 border-amber-250 shadow-3xs',
        dot: 'bg-amber-500',
        label: 'Sewing',
      };
    }
    if (norm.includes('cut')) {
      return {
        bg: 'bg-blue-50 text-blue-700 border-blue-200/90 shadow-3xs',
        dot: 'bg-blue-500',
        label: 'Cutting',
      };
    }
    if (isMissed || norm.includes("can't") || norm.includes('cannot') || norm.includes('miss') || norm.includes('cancel')) {
      return {
        bg: 'bg-rose-50 text-rose-700 border-rose-200 shadow-3xs',
        dot: 'bg-rose-500',
        label: "Can't Deliver",
      };
    }
    return {
      bg: 'bg-slate-100 text-slate-800 border-slate-250 shadow-3xs',
      dot: 'bg-slate-400',
      label: status || 'Active',
    };
  }

  // Aggregate Data
  const { reportData, reconciliationStats } = React.useMemo(() => {
    const modelPriceMap = new Map<string, number>();
    (modelCatalogue || []).forEach(m => {
      if (m.name && typeof m.price === 'number' && m.price > 0) {
        modelPriceMap.set(m.name.trim().toUpperCase(), m.price);
      }
    });

    const getUnitPrice = (orderPrice?: number, styleCode?: string) => {
      if (typeof orderPrice === 'number' && orderPrice > 0) return orderPrice;
      if (!styleCode) return 0;
      return modelPriceMap.get(styleCode.trim().toUpperCase()) || 0;
    };

    const OUTCOME_PRIORITY: Record<PlanVsDeliveryOutcome, number> = {
      more: 0,
      less: 1,
      not_worked: 2,
      unplan: 3,
      exact: 4,
    };

    type ReportRow = {
      id: string;
      label: string;
      planned: number;
      actual: number;
      variance: number;
      outcome: PlanVsDeliveryOutcome;
      reason: string;
      plannedMoney: number;
      actualMoney: number;
      varianceMoney: number;
      batchCount: number;
      meta1: string;
      meta2: string;
      fgPlanDate: string;
      actualDeliveryDate: string;
      actualDeliveryDateRaw?: string;
      earliestActualDeliveryDate?: string;
      deliveryTiming?: { status: 'early' | 'on_time' | 'late'; label: string } | null;
      primaryLine: string;
      earliestDueDate: string;
      percent: number;
      status?: string;
      isMissed?: boolean;
    };

    let list: ReportRow[] = [];

    if (groupingMode === 'byModel') {
      const map: Record<string, {
        model: string;
        planned: number;
        actual: number;
        plannedMoney: number;
        actualMoney: number;
        batches: number;
        customers: Set<string>;
        lines: Set<string>;
        dueDates: string[];
        actualDeliveryDates: string[];
        outcomeCounts: Record<PlanVsDeliveryOutcome, number>;
        reasons: Set<string>;
      }> = {};

      filteredOrders.forEach(o => {
        const key = o.styleCode || 'N/A';
        if (!map[key]) {
          map[key] = {
            model: key,
            planned: 0,
            actual: 0,
            plannedMoney: 0,
            actualMoney: 0,
            batches: 0,
            customers: new Set(),
            lines: new Set(),
            dueDates: [],
            actualDeliveryDates: [],
            outcomeCounts: { more: 0, less: 0, not_worked: 0, unplan: 0, exact: 0 },
            reasons: new Set(),
          };
        }

        const unitPrice = getUnitPrice(o.price, o.styleCode);

        if (activeSubmenu === 'plan_vs_delivery') {
          const evalRes = evaluateOrderPlanVsDelivery(o, monthFilter);
          map[key].planned += evalRes.planQty;
          map[key].actual += evalRes.delivQty;
          map[key].plannedMoney += evalRes.planQty * unitPrice;
          map[key].actualMoney += evalRes.delivQty * unitPrice;
          map[key].batches += 1;
          map[key].outcomeCounts[evalRes.outcome] += 1;
          if (evalRes.reason) map[key].reasons.add(evalRes.reason);
          if (o.customer) map[key].customers.add(o.customer);
          if (o.line) map[key].lines.add(o.line);
          if (evalRes.planQty > 0 && o.dueDate) map[key].dueDates.push(o.dueDate);
          if (evalRes.delivQty > 0 && evalRes.rawDelivDate) map[key].actualDeliveryDates.push(evalRes.rawDelivDate);
        } else {
          const isCancelled = (o.status === "Can't Deliver" || o.status === "Cannot Deliver" || !!o.isMissed || !!o.isDeliveredNextMonth) && !o.completedQty;
          const isPlannedInMonth = !isCancelled;
          const plannedQty = isPlannedInMonth ? (o.quantity || 0) : 0;
          const sNorm = (o.status || '').toLowerCase();
          const isFGFinished = sNorm.includes('finish') || sNorm.includes('good') || sNorm.includes('fg') || sNorm.includes('done') || sNorm.includes('complete');
          const actualQty = (o.completedQty != null && o.completedQty > 0) ? o.completedQty : (isFGFinished ? (o.quantity || 0) : 0);

          map[key].planned += plannedQty;
          map[key].actual += actualQty;
          map[key].plannedMoney += plannedQty * unitPrice;
          map[key].actualMoney += actualQty * unitPrice;
          map[key].batches += 1;
          if (o.customer) map[key].customers.add(o.customer);
          if (o.line) map[key].lines.add(o.line);
          if (o.dueDate) map[key].dueDates.push(o.dueDate);
          const actDel = getOrderActualDeliveryDate(o);
          if (actDel) map[key].actualDeliveryDates.push(actDel);
        }
      });

      list = Object.values(map)
        .map(item => {
          const validDueDates = item.dueDates.filter(d => d && d !== 'N/A' && d !== '-').sort();
          const earliestDueDate = validDueDates.length > 0 ? validDueDates[0].substring(0, 10) : '9999-99-99';
          const validDeliveryDates = item.actualDeliveryDates.filter(Boolean).sort();
          const earliestActualDeliveryDate = validDeliveryDates.length > 0 ? validDeliveryDates[0].substring(0, 10) : '9999-99-99';
          const linesArr = Array.from(item.lines).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          const primaryLine = linesArr[0] || 'Line 2';
          const variance = item.actual - item.planned;

          let outcome: PlanVsDeliveryOutcome = 'exact';
          if (item.planned === 0 && item.actual > 0) outcome = 'unplan';
          else if (item.planned > 0 && item.actual === 0) outcome = 'not_worked';
          else if (item.planned > 0 && item.actual > item.planned) outcome = 'more';
          else if (item.planned > 0 && item.actual > 0 && item.actual < item.planned) outcome = 'less';
          else outcome = 'exact';

          const breakdownParts: string[] = [];
          if (item.outcomeCounts.more > 0) breakdownParts.push(`${item.outcomeCounts.more} more`);
          if (item.outcomeCounts.less > 0) breakdownParts.push(`${item.outcomeCounts.less} less`);
          if (item.outcomeCounts.not_worked > 0) breakdownParts.push(`${item.outcomeCounts.not_worked} not worked`);
          if (item.outcomeCounts.unplan > 0) breakdownParts.push(`${item.outcomeCounts.unplan} unplan`);
          if (item.outcomeCounts.exact > 0 && breakdownParts.length > 0) breakdownParts.push(`${item.outcomeCounts.exact} exact`);
          const reason = breakdownParts.length > 0
            ? breakdownParts.join(' · ')
            : (Array.from(item.reasons)[0] || (outcome === 'exact' ? '100% On Target' : '-'));

          return {
            id: item.model,
            label: toUpperCase(item.model),
            planned: item.planned,
            actual: item.actual,
            variance,
            outcome,
            reason,
            plannedMoney: item.plannedMoney,
            actualMoney: item.actualMoney,
            varianceMoney: item.actualMoney - item.plannedMoney,
            batchCount: item.batches,
            meta1: `${item.batches} ${item.batches === 1 ? 'batch' : 'batches'}`,
            meta2: Array.from(item.customers).map(c => toSentenceCase(c)).join(', ') || '-',
            fgPlanDate: formatFGPlanDateRange(item.dueDates),
            actualDeliveryDate: formatFGPlanDateRange(item.actualDeliveryDates),
            earliestActualDeliveryDate,
            primaryLine,
            earliestDueDate,
            percent: item.planned > 0 ? Math.round((item.actual / item.planned) * 100) : (item.actual > 0 ? 100 : 0)
          };
        })
        .filter(item => {
          if (!searchQuery.trim()) return true;
          const q = searchQuery.toLowerCase();
          return item.label.toLowerCase().includes(q) || 
            item.meta2.toLowerCase().includes(q) || 
            item.fgPlanDate.toLowerCase().includes(q) ||
            item.actualDeliveryDate.toLowerCase().includes(q) ||
            item.reason.toLowerCase().includes(q);
        });
    } else {
      // Group by Order ID (PO #)
      const map: Record<string, {
        orderNumber: string;
        styleCode: string;
        customer: string;
        planned: number;
        actual: number;
        plannedMoney: number;
        actualMoney: number;
        line: string;
        dueDate?: string;
        actualDeliveryDate?: string | null;
        status?: string;
        isMissed?: boolean;
        outcome: PlanVsDeliveryOutcome;
        reasons: string[];
      }> = {};

      filteredOrders.forEach(o => {
        const key = o.orderNumber || o.id || 'N/A';
        if (!map[key]) {
          map[key] = {
            orderNumber: key,
            styleCode: o.styleCode || 'N/A',
            customer: o.customer || 'N/A',
            planned: 0,
            actual: 0,
            plannedMoney: 0,
            actualMoney: 0,
            line: o.line || 'Line 2',
            dueDate: o.dueDate,
            actualDeliveryDate: getOrderActualDeliveryDate(o),
            status: o.status,
            isMissed: !!o.isMissed,
            outcome: 'exact',
            reasons: [],
          };
        }

        const unitPrice = getUnitPrice(o.price, o.styleCode);

        if (activeSubmenu === 'plan_vs_delivery') {
          const evalRes = evaluateOrderPlanVsDelivery(o, monthFilter);
          map[key].planned += evalRes.planQty;
          map[key].actual += evalRes.delivQty;
          map[key].plannedMoney += evalRes.planQty * unitPrice;
          map[key].actualMoney += evalRes.delivQty * unitPrice;
          if (evalRes.reason) map[key].reasons.push(evalRes.reason);
          if (evalRes.planQty > 0 && o.dueDate && !map[key].dueDate) {
            map[key].dueDate = o.dueDate;
          }
          if (evalRes.delivQty > 0 && evalRes.rawDelivDate) {
            map[key].actualDeliveryDate = evalRes.rawDelivDate;
          }
        } else {
          const isCancelled = (o.status === "Can't Deliver" || o.status === "Cannot Deliver" || !!o.isMissed || !!o.isDeliveredNextMonth) && !o.completedQty;
          const isPlannedInMonth = !isCancelled;
          const plannedQty = isPlannedInMonth ? (o.quantity || 0) : 0;
          const sNorm = (o.status || '').toLowerCase();
          const isFGFinished = sNorm.includes('finish') || sNorm.includes('good') || sNorm.includes('fg') || sNorm.includes('done') || sNorm.includes('complete');
          const actualQty = (o.completedQty != null && o.completedQty > 0) ? o.completedQty : (isFGFinished ? (o.quantity || 0) : 0);

          map[key].planned += plannedQty;
          map[key].actual += actualQty;
          map[key].plannedMoney += plannedQty * unitPrice;
          map[key].actualMoney += actualQty * unitPrice;
          if (o.dueDate && !map[key].dueDate) {
            map[key].dueDate = o.dueDate;
          }
          if (!map[key].actualDeliveryDate) {
            map[key].actualDeliveryDate = getOrderActualDeliveryDate(o);
          }
        }
      });

      list = Object.values(map)
        .map(item => {
          const rawDueDate = item.dueDate ? item.dueDate.substring(0, 10) : '9999-99-99';
          const rawDeliveryDate = item.actualDeliveryDate ? item.actualDeliveryDate.substring(0, 10) : '';
          
          let deliveryTiming: { status: 'early' | 'on_time' | 'late'; label: string } | null = null;
          if (rawDeliveryDate && item.dueDate) {
            const planClean = item.dueDate.substring(0, 10);
            if (rawDeliveryDate < planClean) {
              deliveryTiming = { status: 'early', label: 'Early' };
            } else if (rawDeliveryDate === planClean) {
              deliveryTiming = { status: 'on_time', label: 'On-Time' };
            } else {
              deliveryTiming = { status: 'late', label: 'Late' };
            }
          }

          const variance = item.actual - item.planned;
          let outcome: PlanVsDeliveryOutcome = 'exact';
          if (item.planned === 0 && item.actual > 0) outcome = 'unplan';
          else if (item.planned > 0 && item.actual === 0) outcome = 'not_worked';
          else if (item.planned > 0 && item.actual > item.planned) outcome = 'more';
          else if (item.planned > 0 && item.actual > 0 && item.actual < item.planned) outcome = 'less';
          else outcome = 'exact';

          const reason = item.reasons.length > 0
            ? (outcome === 'more'
                ? `+${variance.toLocaleString()} pcs over plan`
                : outcome === 'less'
                  ? `${variance.toLocaleString()} pcs under plan`
                  : item.reasons[0])
            : (outcome === 'exact' ? '100% On Target' : '');

          return {
            id: item.orderNumber,
            label: toUpperCase(item.orderNumber),
            status: item.status || 'Cutting',
            isMissed: item.isMissed,
            planned: item.planned,
            actual: item.actual,
            variance,
            outcome,
            reason,
            plannedMoney: item.plannedMoney,
            actualMoney: item.actualMoney,
            varianceMoney: item.actualMoney - item.plannedMoney,
            batchCount: 1,
            meta1: toUpperCase(item.styleCode),
            meta2: `${toSentenceCase(item.customer)} (${item.line})`,
            fgPlanDate: formatFGPlanDate(item.dueDate),
            actualDeliveryDate: formatFGPlanDate(item.actualDeliveryDate || undefined),
            actualDeliveryDateRaw: rawDeliveryDate || '9999-99-99',
            deliveryTiming,
            primaryLine: item.line || 'Line 2',
            earliestDueDate: rawDueDate,
            percent: item.planned > 0 ? Math.round((item.actual / item.planned) * 100) : (item.actual > 0 ? 100 : 0)
          };
        })
        .filter(item => {
          const q = searchQuery.toLowerCase();
          return item.label.toLowerCase().includes(q) || 
            item.meta1.toLowerCase().includes(q) || 
            item.meta2.toLowerCase().includes(q) || 
            item.fgPlanDate.toLowerCase().includes(q) ||
            item.actualDeliveryDate.toLowerCase().includes(q) ||
            item.reason.toLowerCase().includes(q);
        });
    }

    // Compute Reconciliation Breakdown Stats BEFORE applying outcomeFilter
    const rStats = {
      allCount: list.length,
      totalPlanned: 0,
      totalDelivered: 0,
      netVariance: 0,
      totalPlannedMoney: 0,
      totalDeliveredMoney: 0,
      netVarianceMoney: 0,
      moreCount: 0,
      morePcs: 0,
      moreMoney: 0,
      lessCount: 0,
      lessPcs: 0,
      lessMoney: 0,
      notWorkedCount: 0,
      notWorkedPcs: 0,
      notWorkedMoney: 0,
      unplanCount: 0,
      unplanPcs: 0,
      unplanMoney: 0,
      exactCount: 0,
      exactPcs: 0,
      exactMoney: 0,
    };

    list.forEach(item => {
      rStats.totalPlanned += item.planned;
      rStats.totalDelivered += item.actual;
      rStats.netVariance += item.variance;
      rStats.totalPlannedMoney += item.plannedMoney;
      rStats.totalDeliveredMoney += item.actualMoney;
      rStats.netVarianceMoney += item.varianceMoney;
      if (item.outcome === 'more') {
        rStats.moreCount += 1;
        rStats.morePcs += item.variance; // positive excess
        rStats.moreMoney += item.varianceMoney;
      } else if (item.outcome === 'less') {
        rStats.lessCount += 1;
        rStats.lessPcs += Math.abs(item.variance); // positive shortfall magnitude
        rStats.lessMoney += Math.abs(item.varianceMoney);
      } else if (item.outcome === 'not_worked') {
        rStats.notWorkedCount += 1;
        rStats.notWorkedPcs += item.planned; // positive unworked magnitude
        rStats.notWorkedMoney += item.plannedMoney;
      } else if (item.outcome === 'unplan') {
        rStats.unplanCount += 1;
        rStats.unplanPcs += item.actual; // positive unplanned delivered qty
        rStats.unplanMoney += item.actualMoney;
      } else {
        rStats.exactCount += 1;
        rStats.exactPcs += item.actual;
        rStats.exactMoney += item.actualMoney;
      }
    });

    // Filter by selectedOutcomes when inside Plan vs Delivery subtab
    const visibleList = (activeSubmenu === 'plan_vs_delivery' && selectedOutcomes.length > 0)
      ? list.filter(item => selectedOutcomes.includes(item.outcome))
      : list;

    // Apply Sorting:
    // When activeSubmenu === 'actual_delivery': default is Line -> Actual Delivery Date early to late
    // When activeSubmenu === 'plan': default is Line -> FG Plan Date early to late
    // When activeSubmenu === 'plan_vs_delivery': default is Line -> Effective Date (Plan or Delivery) early to late
    const sortedList = visibleList.sort((a, b) => {
      if (sortColumn === 'default') {
        // 1. Production line (Line 1 < Line 2 < Line 3...)
        const lineComp = (a.primaryLine || '').localeCompare(b.primaryLine || '', undefined, { numeric: true });
        if (lineComp !== 0) return sortDirection === 'asc' ? lineComp : -lineComp;

        // 2. Date early to late
        const getEffectiveDate = (r: ReportRow) => {
          if (activeSubmenu === 'actual_delivery') return r.actualDeliveryDateRaw || r.earliestActualDeliveryDate || '9999-99-99';
          if (activeSubmenu === 'plan_vs_delivery') {
            if (r.planned > 0) return r.earliestDueDate || '9999-99-99';
            return r.actualDeliveryDateRaw || r.earliestActualDeliveryDate || r.earliestDueDate || '9999-99-99';
          }
          return r.earliestDueDate || '9999-99-99';
        };
        const dateA = getEffectiveDate(a);
        const dateB = getEffectiveDate(b);
        const dateComp = dateA.localeCompare(dateB);
        if (dateComp !== 0) return sortDirection === 'asc' ? dateComp : -dateComp;

        // 3. Planned qty / label fallback
        if (b.planned !== a.planned) return b.planned - a.planned;
        return a.label.localeCompare(b.label, undefined, { numeric: true });
      }

      let comp = 0;
      if (sortColumn === 'label') {
        comp = a.label.localeCompare(b.label, undefined, { numeric: true });
      } else if (sortColumn === 'meta1') {
        if (groupingMode === 'byModel') {
          comp = (a.batchCount || 0) - (b.batchCount || 0);
        } else {
          comp = a.meta1.localeCompare(b.meta1, undefined, { numeric: true });
        }
      } else if (sortColumn === 'meta2') {
        comp = a.meta2.localeCompare(b.meta2, undefined, { numeric: true });
      } else if (sortColumn === 'fgPlanDate') {
        const dateA = activeSubmenu === 'actual_delivery' 
          ? (a.actualDeliveryDateRaw || a.earliestActualDeliveryDate || '9999-99-99')
          : (a.earliestDueDate !== '9999-99-99' ? a.earliestDueDate : (a.actualDeliveryDateRaw || a.earliestActualDeliveryDate || '9999-99-99'));
        const dateB = activeSubmenu === 'actual_delivery' 
          ? (b.actualDeliveryDateRaw || b.earliestActualDeliveryDate || '9999-99-99')
          : (b.earliestDueDate !== '9999-99-99' ? b.earliestDueDate : (b.actualDeliveryDateRaw || b.earliestActualDeliveryDate || '9999-99-99'));
        comp = dateA.localeCompare(dateB);
      } else if (sortColumn === 'planned') {
        comp = a.planned - b.planned;
      } else if (sortColumn === 'actual') {
        comp = a.actual - b.actual;
      } else if (sortColumn === 'variance') {
        comp = a.variance - b.variance;
        if (comp === 0) comp = a.varianceMoney - b.varianceMoney;
      } else if (sortColumn === 'outcome') {
        comp = OUTCOME_PRIORITY[a.outcome] - OUTCOME_PRIORITY[b.outcome];
      } else if (sortColumn === 'money') {
        const valA = activeSubmenu === 'plan_vs_delivery' ? Math.max(a.plannedMoney, a.actualMoney) : a.plannedMoney;
        const valB = activeSubmenu === 'plan_vs_delivery' ? Math.max(b.plannedMoney, b.actualMoney) : b.plannedMoney;
        comp = valA - valB;
      } else if (sortColumn === 'percent') {
        comp = a.percent - b.percent;
      }

      if (comp === 0) {
        // Secondary sort by line then date
        const lineComp = (a.primaryLine || '').localeCompare(b.primaryLine || '', undefined, { numeric: true });
        if (lineComp !== 0) return lineComp;
        const dateA = activeSubmenu === 'actual_delivery' 
          ? (a.actualDeliveryDateRaw || a.earliestActualDeliveryDate || '9999-99-99')
          : (a.earliestDueDate || '9999-99-99');
        const dateB = activeSubmenu === 'actual_delivery' 
          ? (b.actualDeliveryDateRaw || b.earliestActualDeliveryDate || '9999-99-99')
          : (b.earliestDueDate || '9999-99-99');
        return dateA.localeCompare(dateB);
      }

      return sortDirection === 'asc' ? comp : -comp;
    });

    return { reportData: sortedList, reconciliationStats: rStats };
  }, [filteredOrders, groupingMode, searchQuery, sortColumn, sortDirection, modelCatalogue, activeSubmenu, monthFilter, selectedOutcomes]);

  // Overall statistics for the summary footer
  const stats = React.useMemo(() => {
    let totalPlanned = 0;
    let totalActual = 0;
    let totalPlannedMoney = 0;
    let totalActualMoney = 0;
    let onTimeCount = 0;
    let totalTimed = 0;

    reportData.forEach(d => {
      totalPlanned += d.planned;
      totalActual += d.actual;
      totalPlannedMoney += d.plannedMoney;
      totalActualMoney += d.actualMoney;
      if (d.deliveryTiming) {
        totalTimed++;
        if (d.deliveryTiming.status === 'on_time' || d.deliveryTiming.status === 'early') {
          onTimeCount++;
        }
      }
    });

    const percent = totalPlanned > 0 ? Math.round((totalActual / totalPlanned) * 100) : 0;
    const remaining = Math.max(0, totalPlanned - totalActual);
    const netVariance = totalActual - totalPlanned;
    const netVarianceMoney = totalActualMoney - totalPlannedMoney;
    const onTimeRate = totalTimed > 0 ? Math.round((onTimeCount / totalTimed) * 100) : 100;

    return {
      planned: totalPlanned,
      actual: totalActual,
      netVariance,
      plannedMoney: totalPlannedMoney,
      actualMoney: totalActualMoney,
      netVarianceMoney,
      percent,
      remaining,
      itemsCount: reportData.length,
      onTimeRate
    };
  }, [reportData]);

  // Helper local month formatter
  function formatMonthYearLocal(yearMonthStr: string): string {
    if (yearMonthStr === 'All') return 'All Months';
    const parts = yearMonthStr.split('-');
    if (parts.length !== 2) return yearMonthStr;
    const date = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, 1);
    return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }

  // Export handlers
  const handleExportJpg = async () => {
    if (!reportRef.current) return;
    setIsExporting(true);
    setExportType('JPG');
    try {
      await new Promise(resolve => setTimeout(resolve, 350));
      const element = reportRef.current;
      const captureWidth = Math.max(element.scrollWidth, element.offsetWidth);
      const captureHeight = Math.max(element.scrollHeight, element.offsetHeight);

      const dataUrl = await toJpeg(element, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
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
      link.download = `${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_report.jpg`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Error generating JPG:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  const handleExportPdf = async () => {
    if (!reportRef.current) return;
    setIsExporting(true);
    setExportType('PDF');
    try {
      await new Promise(resolve => setTimeout(resolve, 350));
      const element = reportRef.current;
      const captureWidth = Math.max(element.scrollWidth, element.offsetWidth);
      const captureHeight = Math.max(element.scrollHeight, element.offsetHeight);

      const dataUrl = await toPng(element, {
        pixelRatio: 2.2,
        backgroundColor: '#ffffff',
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
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });
      const pdfWidth = 210;
      const pdfHeight = (captureHeight * pdfWidth) / captureWidth;
      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
      pdf.save(`${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_report.pdf`);
    } catch (err) {
      console.error('Error generating PDF:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  const getOutcomeLabel = (outcome: PlanVsDeliveryOutcome): string => {
    if (outcome === 'more') return 'Came More';
    if (outcome === 'less') return 'Came Less';
    if (outcome === 'not_worked') return 'Not Worked';
    if (outcome === 'unplan') return 'Unplan';
    return 'Exact Match';
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const isCompare = activeSubmenu === 'plan_vs_delivery';
    const datestamp = new Date().toISOString().split('T')[0];

    if (isCompare) {
      const dataRows = reportData.map((d, index) => ({
        'No': index + 1,
        [groupingMode === 'byModel' ? 'Style / Model Code' : 'Order ID (PO #)']: d.label,
        [groupingMode === 'byModel' ? 'Batches' : 'Style Code']: d.meta1,
        [groupingMode === 'byModel' ? 'Customer' : 'Customer & Line']: d.meta2,
        'FG Plan Date': d.fgPlanDate || '-',
        'Actual Delivery Date': d.actualDeliveryDate || '-',
        'Planned Qty': d.planned,
        'Delivered Qty': d.actual,
        'Variance (pcs)': d.variance,
        'Planned Value (IDR)': d.plannedMoney || 0,
        'Delivered Value (IDR)': d.actualMoney || 0,
        'Variance Value (IDR)': d.varianceMoney || 0,
        'Outcome': getOutcomeLabel(d.outcome),
        'Detail / Reason': d.reason || '-',
      }));

      dataRows.push({
        'No': '' as any,
        [groupingMode === 'byModel' ? 'Style / Model Code' : 'Order ID (PO #)']: 'TOTAL SUMMARY',
        [groupingMode === 'byModel' ? 'Batches' : 'Style Code']: `${reportData.length} items`,
        [groupingMode === 'byModel' ? 'Customer' : 'Customer & Line']: '-',
        'FG Plan Date': '-',
        'Actual Delivery Date': '-',
        'Planned Qty': stats.planned,
        'Delivered Qty': stats.actual,
        'Variance (pcs)': stats.netVariance,
        'Planned Value (IDR)': stats.plannedMoney,
        'Delivered Value (IDR)': stats.actualMoney,
        'Variance Value (IDR)': stats.netVarianceMoney,
        'Outcome': `${stats.percent}% Fulfilled`,
        'Detail / Reason': `More: +${reconciliationStats.morePcs} | Less: -${reconciliationStats.lessPcs} | Not Worked: -${reconciliationStats.notWorkedPcs} | Unplan: +${reconciliationStats.unplanPcs}`,
      });

      const ws = XLSX.utils.json_to_sheet(dataRows);
      ws['!cols'] = [
        { wch: 6 },
        { wch: 24 },
        { wch: 20 },
        { wch: 28 },
        { wch: 18 },
        { wch: 18 },
        { wch: 14 },
        { wch: 14 },
        { wch: 16 },
        { wch: 22 },
        { wch: 22 },
        { wch: 22 },
        { wch: 16 },
        { wch: 36 }
      ];
      XLSX.utils.book_append_sheet(wb, ws, 'Plan vs Delivery');
      XLSX.writeFile(wb, `Plan_Vs_Delivery_Variance_${datestamp}.xlsx`);
      return;
    }

    const dateColName = activeSubmenu === 'actual_delivery' ? 'Actual Delivery Date' : 'FG Plan Date';
    const dataRows = reportData.map((d, index) => ({
      'No': index + 1,
      [groupingMode === 'byModel' ? 'Style / Model Code' : 'Order ID (PO #)']: d.label,
      [groupingMode === 'byModel' ? 'Batches' : 'Style Code']: d.meta1,
      [groupingMode === 'byModel' ? 'Customer' : 'Customer & Line']: d.meta2,
      [dateColName]: activeSubmenu === 'actual_delivery' ? (d.actualDeliveryDate || d.fgPlanDate) : d.fgPlanDate,
      'Planned Qty (Target)': d.planned,
      'Actual Qty (Completed)': d.actual,
      'Planned Order Value (IDR)': d.plannedMoney || 0,
      'Actual Order Value (IDR)': d.actualMoney || 0,
      'Completion Rate (%)': `${d.percent}%`
    }));

    // Add summary row
    dataRows.push({
      'No': '' as any,
      [groupingMode === 'byModel' ? 'Style / Model Code' : 'Order ID (PO #)']: 'TOTAL SUMMARY',
      [groupingMode === 'byModel' ? 'Batches' : 'Style Code']: `${reportData.length} items`,
      [groupingMode === 'byModel' ? 'Customer' : 'Customer & Line']: '-',
      [dateColName]: '-',
      'Planned Qty (Target)': stats.planned,
      'Actual Qty (Completed)': stats.actual,
      'Planned Order Value (IDR)': stats.plannedMoney,
      'Actual Order Value (IDR)': stats.actualMoney,
      'Completion Rate (%)': `${stats.percent}%`
    });

    const ws = XLSX.utils.json_to_sheet(dataRows);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 28 },
      { wch: 20 },
      { wch: 32 },
      { wch: 24 },
      { wch: 22 },
      { wch: 22 },
      { wch: 24 },
      { wch: 24 },
      { wch: 20 }
    ];

    const sheetName = activeSubmenu === 'actual_delivery' ? 'Actual Delivery Qty' : 'Plan vs Actual Qty';
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    const fileName = activeSubmenu === 'actual_delivery' 
      ? `Actual_Delivery_Qty_Report_${datestamp}.xlsx`
      : `Plan_Vs_Actual_Qty_Report_${datestamp}.xlsx`;
    XLSX.writeFile(wb, fileName);
  };

  useEscapeKey(() => onClose?.(), Boolean(isOpen && !isEmbedded && onClose));

  if (!isOpen && !isEmbedded) return null;

  const renderModalContent = (
    <div
      className={`bg-white rounded-3xl w-full flex flex-col border border-slate-200 overflow-hidden ${
        isEmbedded ? 'min-h-[85vh] shadow-xs' : 'max-w-[98vw] 2xl:max-w-[1550px] xl:max-w-7xl h-[95vh] md:h-[92vh] max-h-[95vh] shadow-2xl'
      }`}
      onClick={!isEmbedded ? (e) => e.stopPropagation() : undefined}
    >
      
      {/* Single Streamlined Toolbar: Mode Tabs + Filters on Left | Exports on Right */}
      <div className="px-4 sm:px-6 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 relative z-30 shrink-0">
        <div className="flex items-center flex-wrap gap-2.5">
          {!isEmbedded && (
            <div className="flex items-center space-x-2 pr-1">
              <div className={`p-1.5 rounded-lg border shrink-0 ${
                activeSubmenu === 'plan_vs_delivery'
                  ? 'bg-indigo-50 text-indigo-600 border-indigo-200'
                  : activeSubmenu === 'actual_delivery'
                    ? 'bg-blue-50 text-blue-600 border-blue-200'
                    : 'bg-emerald-50 text-emerald-600 border-emerald-150'
              }`}>
                {activeSubmenu === 'plan_vs_delivery' ? (
                  <ArrowLeftRight size={15} className="stroke-[2.5]" />
                ) : activeSubmenu === 'actual_delivery' ? (
                  <Truck size={15} className="stroke-[2.5]" />
                ) : (
                  <BarChart3 size={15} className="stroke-[2.5]" />
                )}
              </div>
              <span className="text-xs font-black text-slate-900 uppercase tracking-tight">
                {activeSubmenu === 'plan_vs_delivery'
                  ? 'Plan vs Delivery'
                  : activeSubmenu === 'actual_delivery'
                    ? 'Actual Delivery Qty'
                    : 'Plan vs Actual Qty'}
              </span>
            </div>
          )}

          <div className="flex items-center space-x-1 p-1 bg-slate-100 rounded-xl">
            <button
              id="salesorder-subtab-plan"
              type="button"
              onClick={() => handleSelectSubmenu('plan')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10px] sm:text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer select-none whitespace-nowrap shrink-0 ${
                activeSubmenu === 'plan'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-white/40'
              }`}
            >
              <Calendar size={12} className="text-emerald-600 stroke-[2.5]" />
              <span>Based on Plan</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[8.5px] font-mono font-bold tabular-nums ${
                activeSubmenu === 'plan' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-slate-200/70 text-slate-600'
              }`}>
                {planOrdersCount}
              </span>
            </button>

            <button
              id="salesorder-subtab-actual-delivery"
              type="button"
              onClick={() => handleSelectSubmenu('actual_delivery')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10px] sm:text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer select-none whitespace-nowrap shrink-0 ${
                activeSubmenu === 'actual_delivery'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-white/40'
              }`}
            >
              <Truck size={12} className="text-blue-600 stroke-[2.5]" />
              <span>Based on Actual Delivery</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[8.5px] font-mono font-bold tabular-nums ${
                activeSubmenu === 'actual_delivery' ? 'bg-blue-50 text-blue-800 border border-blue-200' : 'bg-slate-200/70 text-slate-600'
              }`}>
                {actualDeliveryOrdersCount}
              </span>
            </button>

            <button
              id="salesorder-subtab-plan-vs-delivery"
              type="button"
              onClick={() => handleSelectSubmenu('plan_vs_delivery')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10px] sm:text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer select-none whitespace-nowrap shrink-0 ${
                activeSubmenu === 'plan_vs_delivery'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-white/40'
              }`}
            >
              <ArrowLeftRight size={12} className="text-indigo-600 stroke-[2.5]" />
              <span>Plan vs Delivery</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[8.5px] font-mono font-bold tabular-nums ${
                activeSubmenu === 'plan_vs_delivery' ? 'bg-indigo-50 text-indigo-800 border border-indigo-200' : 'bg-slate-200/70 text-slate-600'
              }`}>
                {planVsDeliveryOrdersCount}
              </span>
            </button>
          </div>

          <button
            onClick={() => setIsFloatingPanelMinimized(prev => !prev)}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer border shadow-3xs select-none bg-slate-50 hover:bg-slate-100 text-slate-750 border-slate-200 whitespace-nowrap shrink-0"
            title="Toggle Quick Filters Panel"
          >
            <Filter size={12} className={
              activeSubmenu === 'plan_vs_delivery'
                ? 'text-indigo-600'
                : activeSubmenu === 'actual_delivery'
                  ? 'text-blue-600'
                  : 'text-emerald-600'
            } />
            <span>Filters</span>
            <span className={`px-1.5 py-0.2 text-[8.5px] rounded-md font-extrabold normal-case border ${
              activeSubmenu === 'plan_vs_delivery'
                ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
                : activeSubmenu === 'actual_delivery'
                  ? 'bg-blue-100 text-blue-800 border-blue-200'
                  : 'bg-emerald-100 text-emerald-800 border-emerald-200'
            }`}>
              {groupingMode === 'byModel' ? 'Model' : 'PO #'} • {monthFilter === 'All' ? 'All' : monthFilter.split('-')[1]}
            </span>
          </button>
        </div>

        {/* Upper Right Corner: Export Document Actions */}
        <div className="flex items-center space-x-2 shrink-0">
          <button
            onClick={handleExportExcel}
            className="flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs px-3 py-1.5 rounded-xl transition-all cursor-pointer shadow-2xs"
            title="Export Excel spreadsheet (.xlsx)"
          >
            <Download size={12} className="stroke-[2.5]" />
            <span>Export Excel</span>
          </button>
          <button
            onClick={handleExportPdf}
            disabled={isExporting}
            className="flex items-center space-x-1.5 bg-white hover:bg-slate-100 text-slate-750 font-extrabold text-[11px] px-3 py-1.5 rounded-xl border border-slate-250 transition-all cursor-pointer shadow-3xs disabled:opacity-50"
            title="Export Flat PDF document"
          >
            {isExporting && exportType === 'PDF' ? (
              <span className="h-3 w-3 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
            ) : (
              <FileText size={12} className="text-rose-500" />
            )}
            <span>Flat PDF</span>
          </button>
          <button
            onClick={handleExportJpg}
            disabled={isExporting}
            className="flex items-center space-x-1.5 bg-white hover:bg-slate-100 text-slate-750 font-extrabold text-[11px] px-3 py-1.5 rounded-xl border border-slate-250 transition-all cursor-pointer shadow-3xs disabled:opacity-50"
            title="Export Image JPG"
          >
            {isExporting && exportType === 'JPG' ? (
              <span className="h-3 w-3 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
            ) : (
              <Image size={12} className="text-blue-500" />
            )}
            <span>Image JPG</span>
          </button>
          {!isEmbedded && onClose && (
            <button 
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl transition-all cursor-pointer ml-1"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Main Full-Width Document Workspace */}
      <div className={`flex-1 bg-slate-100/90 p-2.5 sm:p-4 md:p-5 overflow-auto flex flex-col items-center justify-start relative ${
        isEmbedded ? 'min-h-[550px]' : 'min-h-0'
      }`}>
          
          {/* FLOATING QUICK FILTERS DOCKED ON LEFT (Matching Calendar Report) */}
          {isFloatingPanelMinimized ? (
            <button
              type="button"
              onClick={() => setIsFloatingPanelMinimized(false)}
              className="hidden lg:flex items-center gap-1.5 fixed left-2 top-1/2 -translate-y-1/2 z-40 bg-white/95 backdrop-blur-md px-2.5 py-2 rounded-xl shadow-lg border border-slate-200/90 text-slate-750 hover:bg-slate-900 hover:text-white transition-all cursor-pointer group text-[9px] font-black uppercase tracking-wider"
              title="Expand Quick Filters"
            >
              <div className="p-1 rounded-md bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                <Filter size={11} className="animate-pulse" />
              </div>
              <span>Filters</span>
              <ChevronRight size={11} className="text-slate-400 group-hover:text-white group-hover:translate-x-0.5 transition-all" />
            </button>
          ) : (
            <div className="hidden lg:flex flex-col gap-2 fixed left-2 top-1/2 -translate-y-1/2 z-40 bg-white/98 backdrop-blur-md p-2 rounded-2xl shadow-xl border border-slate-200/90 select-none transition-all hover:shadow-2xl animate-fade-in group w-[142px] max-h-[85vh] overflow-y-auto custom-scrollbar text-left">
              
              {/* PANEL HEADER WITH MINIMIZE BUTTON */}
              <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                <span className="text-[8.5px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1">
                  <Filter size={10} className="text-emerald-600 animate-pulse" />
                  Quick Filters
                </span>
                <button
                  type="button"
                  onClick={() => setIsFloatingPanelMinimized(true)}
                  className="px-1 py-0.2 rounded text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-all cursor-pointer flex items-center gap-0.5 group/btn"
                  title="Minimize filter panel"
                >
                  <span className="text-[8px] font-bold text-slate-400 group-hover/btn:text-slate-700">Hide</span>
                  <ChevronLeft size={10} className="group-hover/btn:-translate-x-0.5 transition-transform" />
                </button>
              </div>

              {/* GROUP ANALYSIS BY SECTION */}
              <div className="space-y-1">
                <div className="px-0.5 pt-0.5 pb-0.5 flex items-center justify-between border-b border-slate-100">
                  <span className="text-[8px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                    <Layers size={9.5} className="text-emerald-600" />
                    Group Analysis
                  </span>
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-ping" />
                </div>
                <div className="flex flex-col gap-1">
                  <button
                    onClick={() => setGroupingMode('byModel')}
                    className={`flex items-center space-x-1.5 px-2 py-1.5 rounded-lg text-[9.5px] font-extrabold transition-all duration-150 cursor-pointer ${
                      groupingMode === 'byModel'
                        ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs shadow-emerald-500/25 font-black'
                        : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/80'
                    }`}
                  >
                    <span className={groupingMode === 'byModel' ? 'text-white' : 'text-slate-400'}>
                      <Layers size={10} />
                    </span>
                    <span className="whitespace-nowrap tracking-tight">Per Model</span>
                    {groupingMode === 'byModel' && (
                      <span className="ml-auto h-1.5 w-1.5 rounded-full bg-white shadow-3xs" />
                    )}
                  </button>

                  <button
                    onClick={() => setGroupingMode('byOrder')}
                    className={`flex items-center space-x-1.5 px-2 py-1.5 rounded-lg text-[9.5px] font-extrabold transition-all duration-150 cursor-pointer ${
                      groupingMode === 'byOrder'
                        ? 'bg-slate-900 text-white shadow-xs shadow-slate-900/25 font-black'
                        : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/80'
                    }`}
                  >
                    <span className={groupingMode === 'byOrder' ? 'text-white' : 'text-slate-400'}>
                      <Hash size={10} />
                    </span>
                    <span className="whitespace-nowrap tracking-tight">Per Order (PO)</span>
                    {groupingMode === 'byOrder' && (
                      <span className="ml-auto h-1.5 w-1.5 rounded-full bg-white shadow-3xs" />
                    )}
                  </button>
                </div>
              </div>

              {/* MONTH FILTER SECTION */}
              <div className="space-y-1 pt-1 border-t border-slate-150">
                <div className="px-0.5 pb-0.5 flex items-center justify-between border-b border-slate-100">
                  <span className="text-[8px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                    <Calendar size={9.5} className="text-emerald-600" />
                    Month Filter
                  </span>
                  <span className="text-[7.5px] font-black text-emerald-800 bg-emerald-50 px-1 py-0.2 rounded-full border border-emerald-100">
                    {monthFilter === 'All' ? 'ALL' : monthFilter}
                  </span>
                </div>

                <div className="pt-0.5">
                  <YearMonthPicker
                    value={monthFilter}
                    onChange={setMonthFilter}
                    availableMonths={availableMonths}
                    variant="split"
                    className="w-full text-[9px]"
                  />
                </div>
              </div>

              {/* LINE FILTER SECTION */}
              <div className="space-y-1 pt-1 border-t border-slate-150">
                <div className="px-0.5 pb-0.5 flex items-center justify-between border-b border-slate-100">
                  <span className="text-[8px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                    <Briefcase size={9.5} className="text-emerald-600" />
                    Production Line
                  </span>
                  <span className="text-[7.5px] font-black text-slate-600 bg-slate-100 px-1 py-0.2 rounded-full">
                    {lineFilter}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <button
                    onClick={() => setLineFilter('All')}
                    className={`flex items-center justify-between px-2 py-1 rounded-lg text-[9px] font-bold transition-all cursor-pointer ${
                      lineFilter === 'All'
                        ? 'bg-slate-900 text-white shadow-xs font-black'
                        : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/70'
                    }`}
                  >
                    <span>All Lines</span>
                    {lineFilter === 'All' && <CheckCircle2 size={9} className="text-emerald-400 shrink-0 ml-1" />}
                  </button>
                  {availableLines.map((l) => {
                    const isSelected = lineFilter === l;
                    return (
                      <button
                        key={l}
                        onClick={() => setLineFilter(l)}
                        className={`flex items-center justify-between px-2 py-1 rounded-lg text-[9px] font-bold transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 text-white shadow-xs font-black'
                            : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/70'
                        }`}
                      >
                        <span>{l}</span>
                        {isSelected && <CheckCircle2 size={9} className="text-emerald-400 shrink-0 ml-1" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* BUYER FILTER SECTION */}
              <div className="pt-1 border-t border-slate-150">
                <BuyerFilterSelect
                  id="sales-order-buyer-filter"
                  value={buyerFilter}
                  onChange={setBuyerFilter}
                  buyers={buyerOptions.buyers}
                  includeNoBuyer={buyerOptions.includeNoBuyer}
                  variant="compact"
                />
              </div>

              {/* SEARCH FILTER */}
              <div className="space-y-1 pt-1 border-t border-slate-150">
                <div className="px-0.5 pb-0.5">
                  <span className="text-[8px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                    <Search size={9.5} className="text-emerald-600" />
                    Search Table
                  </span>
                </div>
                <div className="relative">
                  <input 
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter style, PO..."
                    className="w-full bg-slate-50 border border-slate-250 text-slate-850 text-[9.5px] px-2 py-1 rounded-lg outline-hidden focus:border-emerald-500 focus:bg-white transition-all font-medium pr-5"
                  />
                  {searchQuery && (
                    <button 
                      onClick={() => setSearchQuery('')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
              </div>

            </div>
          )}

          {/* Table Container Frame */}
          <div 
            id="report-print-target"
            ref={reportRef}
            className={`bg-white text-slate-850 p-3 sm:p-4 md:p-5 shadow-xs border border-slate-200 rounded-2xl w-full max-w-[1550px] flex flex-col font-sans relative shrink-0 transition-all ${
              isFloatingPanelMinimized 
                ? 'mx-auto' 
                : 'lg:ml-[152px] xl:ml-[156px] 2xl:mx-auto'
            }`}
          >
            {/* Direct Plan vs Delivery Reconciliation Strip */}
            {activeSubmenu === 'plan_vs_delivery' && (
              <div className="mb-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-150">
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight">
                      {reportTitle}
                    </h3>
                    <p className="text-[10.5px] text-slate-500 font-medium">
                      {reportSubtitle}
                    </p>
                  </div>

                  {/* Quick Outcome Segmented Filter */}
                  <div className="flex items-center flex-wrap gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80">
                    {([
                      { id: 'all', label: 'All', count: reconciliationStats.allCount },
                      { id: 'more', label: 'Came More', count: reconciliationStats.moreCount },
                      { id: 'less', label: 'Came Less', count: reconciliationStats.lessCount },
                      { id: 'not_worked', label: 'Not Worked', count: reconciliationStats.notWorkedCount },
                      { id: 'unplan', label: 'Unplan', count: reconciliationStats.unplanCount },
                      { id: 'exact', label: 'Exact', count: reconciliationStats.exactCount },
                    ] as const).map(tab => {
                      const isTabActive =
                        tab.id === 'all'
                          ? selectedOutcomes.length === 0
                          : selectedOutcomes.includes(tab.id);
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => toggleOutcomeFilter(tab.id)}
                          className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                            isTabActive
                              ? 'bg-white text-slate-900 shadow-2xs border border-slate-200/80'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span className="font-mono tabular-nums text-[9.5px] text-slate-400">
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 5-Column Variance Summary Strip (Single-Elevation Hairline Cards, Click to Filter) */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {/* Card 1: Net Plan vs Delivery */}
                  <button
                    type="button"
                    onClick={() => toggleOutcomeFilter('all')}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      selectedOutcomes.length === 0
                        ? 'bg-slate-50 border-slate-400'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500">
                      <span>Net Plan vs Delivery</span>
                      <ArrowLeftRight size={12} className="text-slate-400" />
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className={`text-base font-black font-mono tabular-nums ${
                        reconciliationStats.netVariance > 0
                          ? 'text-emerald-700'
                          : reconciliationStats.netVariance < 0
                            ? 'text-rose-700'
                            : 'text-slate-900'
                      }`}>
                        {reconciliationStats.netVariance > 0 ? `+${reconciliationStats.netVariance.toLocaleString()}` : reconciliationStats.netVariance.toLocaleString()} pcs
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {reconciliationStats.totalPlanned > 0 ? Math.round((reconciliationStats.totalDelivered / reconciliationStats.totalPlanned) * 100) : 0}%
                      </span>
                    </div>
                    <div className={`mt-0.5 text-[11px] font-mono tabular-nums font-bold truncate ${
                      reconciliationStats.netVarianceMoney > 0
                        ? 'text-emerald-700'
                        : reconciliationStats.netVarianceMoney < 0
                          ? 'text-rose-700'
                          : 'text-slate-600'
                    }`} title={`Plan Rp ${Math.round(reconciliationStats.totalPlannedMoney).toLocaleString('id-ID')} / Deliv Rp ${Math.round(reconciliationStats.totalDeliveredMoney).toLocaleString('id-ID')}`}>
                      {formatSignedIdr(reconciliationStats.netVarianceMoney)}
                    </div>
                    <div className="mt-0.5 text-[10px] font-mono tabular-nums text-slate-500 truncate">
                      Plan {reconciliationStats.totalPlanned.toLocaleString()} / Deliv {reconciliationStats.totalDelivered.toLocaleString()} pcs
                    </div>
                  </button>

                  {/* Card 2: Came More */}
                  <button
                    type="button"
                    onClick={() => toggleOutcomeFilter('more')}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      selectedOutcomes.includes('more')
                        ? 'bg-emerald-50/70 border-emerald-400'
                        : 'bg-white border-slate-200 hover:border-emerald-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-semibold text-emerald-700">
                      <span>Came More</span>
                      <TrendingUp size={12} className="text-emerald-600" />
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="text-base font-black font-mono tabular-nums text-emerald-700">
                        +{reconciliationStats.morePcs.toLocaleString()} pcs
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {reconciliationStats.moreCount} {groupingMode === 'byModel' ? 'styles' : 'POs'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono tabular-nums font-bold text-emerald-700 truncate">
                      +{`Rp ${Math.round(reconciliationStats.moreMoney).toLocaleString('id-ID')}`}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500 truncate">
                      Delivered above plan qty
                    </div>
                  </button>

                  {/* Card 3: Came Less */}
                  <button
                    type="button"
                    onClick={() => toggleOutcomeFilter('less')}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      selectedOutcomes.includes('less')
                        ? 'bg-amber-50/70 border-amber-400'
                        : 'bg-white border-slate-200 hover:border-amber-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-semibold text-amber-700">
                      <span>Came Less</span>
                      <TrendingDown size={12} className="text-amber-600" />
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="text-base font-black font-mono tabular-nums text-amber-700">
                        {reconciliationStats.lessPcs > 0 ? `-${reconciliationStats.lessPcs.toLocaleString()}` : '0'} pcs
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {reconciliationStats.lessCount} {groupingMode === 'byModel' ? 'styles' : 'POs'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono tabular-nums font-bold text-amber-700 truncate">
                      {reconciliationStats.lessMoney > 0 ? `-Rp ${Math.round(reconciliationStats.lessMoney).toLocaleString('id-ID')}` : 'Rp 0'}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500 truncate">
                      Partial / short vs plan qty
                    </div>
                  </button>

                  {/* Card 4: Not Worked */}
                  <button
                    type="button"
                    onClick={() => toggleOutcomeFilter('not_worked')}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      selectedOutcomes.includes('not_worked')
                        ? 'bg-rose-50/70 border-rose-400'
                        : 'bg-white border-slate-200 hover:border-rose-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-semibold text-rose-700">
                      <span>Not Worked</span>
                      <Ban size={12} className="text-rose-600" />
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="text-base font-black font-mono tabular-nums text-rose-700">
                        {reconciliationStats.notWorkedPcs > 0 ? `-${reconciliationStats.notWorkedPcs.toLocaleString()}` : '0'} pcs
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {reconciliationStats.notWorkedCount} {groupingMode === 'byModel' ? 'styles' : 'POs'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono tabular-nums font-bold text-rose-700 truncate">
                      {reconciliationStats.notWorkedMoney > 0 ? `-Rp ${Math.round(reconciliationStats.notWorkedMoney).toLocaleString('id-ID')}` : 'Rp 0'}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500 truncate">
                      Planned with 0 FG delivery
                    </div>
                  </button>

                  {/* Card 5: Unplan */}
                  <button
                    type="button"
                    onClick={() => toggleOutcomeFilter('unplan')}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer col-span-2 sm:col-span-1 ${
                      selectedOutcomes.includes('unplan')
                        ? 'bg-indigo-50/70 border-indigo-400'
                        : 'bg-white border-slate-200 hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-semibold text-indigo-700">
                      <span>Unplan</span>
                      <PlusCircle size={12} className="text-indigo-600" />
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="text-base font-black font-mono tabular-nums text-indigo-700">
                        +{reconciliationStats.unplanPcs.toLocaleString()} pcs
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {reconciliationStats.unplanCount} {groupingMode === 'byModel' ? 'styles' : 'POs'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono tabular-nums font-bold text-indigo-700 truncate">
                      +{`Rp ${Math.round(reconciliationStats.unplanMoney).toLocaleString('id-ID')}`}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500 truncate">
                      Unplanned, pulled or carryover
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Sort State Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-[10px] text-slate-500 font-semibold px-0.5">
              <div className="flex items-center gap-1.5">
                <span className={`inline-block w-1.5 h-1.5 rounded-full ${
                  activeSubmenu === 'plan_vs_delivery'
                    ? 'bg-indigo-500'
                    : activeSubmenu === 'actual_delivery'
                      ? 'bg-blue-500'
                      : 'bg-emerald-500'
                }`}></span>
                {sortColumn === 'default' ? (
                  <span>Default Sort: <strong className="text-slate-800">Production Line → {activeSubmenu === 'actual_delivery' ? 'Actual Delivery Date' : activeSubmenu === 'plan_vs_delivery' ? 'Plan / Delivery Date' : 'FG Plan Date'} (Early to Late)</strong></span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    <span>Sorted by: <strong className={`${activeSubmenu === 'plan_vs_delivery' ? 'text-indigo-800' : activeSubmenu === 'actual_delivery' ? 'text-blue-800' : 'text-emerald-800'} uppercase font-black`}>{sortColumn === 'meta1' ? (groupingMode === 'byModel' ? 'Batches' : 'Style Code') : sortColumn === 'meta2' ? (groupingMode === 'byModel' ? 'Customer' : 'Customer & Line') : sortColumn === 'label' ? (groupingMode === 'byModel' ? 'Style / Model' : 'Order ID') : sortColumn === 'fgPlanDate' ? (activeSubmenu === 'actual_delivery' ? 'Actual Delivery Date' : activeSubmenu === 'plan_vs_delivery' ? 'Plan / Delivery Date' : 'FG Plan Date') : sortColumn}</strong> ({sortDirection === 'asc' ? 'Ascending' : 'Descending'})</span>
                    <button 
                      onClick={resetToDefaultSort}
                      className="text-[9px] text-amber-750 bg-amber-50 hover:bg-amber-100 border border-amber-250 px-1.5 py-0.5 rounded-md font-black cursor-pointer inline-flex items-center gap-0.5 transition-colors"
                      title="Reset back to default sort (Line → Date early to late)"
                    >
                      <RotateCcw size={8.5} /> Reset
                    </button>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5 text-[9.5px] text-slate-500 font-medium">
                {groupingMode === 'byOrder' && (
                  <div className="hidden sm:flex items-center gap-1.5 border-r border-slate-200 pr-2.5 mr-0.5 select-none">
                    <span className="text-slate-400 font-bold uppercase text-[8.5px]">Stage:</span>
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-blue-700 bg-blue-50/90 px-1.5 py-0.5 rounded border border-blue-200 shadow-3xs">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span> Cutting
                    </span>
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-800 bg-amber-50/90 px-1.5 py-0.5 rounded border border-amber-250 shadow-3xs">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Sewing
                    </span>
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-800 bg-emerald-50/90 px-1.5 py-0.5 rounded border border-emerald-250 shadow-3xs">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Finish Good
                    </span>
                  </div>
                )}
                <span>Click column headers to sort</span>
              </div>
            </div>

            {/* Aggregate Production Volume Audit Table */}
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-3xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-full">
                <thead>
                  <tr className="bg-slate-100/90 text-[10px] sm:text-[10.5px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200 select-none">
                    {groupingMode === 'byModel' ? (
                      <>
                        <th 
                          onClick={resetToDefaultSort}
                          className="px-3 py-2.5 font-black w-10 text-center cursor-pointer hover:bg-slate-200/70 transition-colors group"
                          title="Click to reset default sort (Line → FG Date Early to Late)"
                        >
                          <div className="inline-flex items-center justify-center gap-0.5 w-full">
                            <span>No</span>
                            {sortColumn !== 'default' && (
                              <RotateCcw size={8.5} className="text-amber-600 opacity-70 group-hover:opacity-100" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('label')}
                          className={`px-3 py-2.5 font-black cursor-pointer transition-colors group ${
                            sortColumn === 'label' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Style / Model Code"
                        >
                          <div className="inline-flex items-center gap-1">
                            <span>Style / Model Code</span>
                            {sortColumn === 'label' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('meta1')}
                          className={`px-3 py-2.5 font-black cursor-pointer transition-colors group ${
                            sortColumn === 'meta1' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Batches"
                        >
                          <div className="inline-flex items-center gap-1">
                            <span>Batches</span>
                            {sortColumn === 'meta1' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('meta2')}
                          className={`px-3 py-2.5 font-black cursor-pointer transition-colors group ${
                            sortColumn === 'meta2' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Customer"
                        >
                          <div className="inline-flex items-center gap-1">
                            <span>Customer</span>
                            {sortColumn === 'meta2' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('fgPlanDate')}
                          className={`px-3 py-2.5 font-black text-center cursor-pointer transition-colors group ${
                            sortColumn === 'fgPlanDate' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title={activeSubmenu === 'actual_delivery' ? "Sort by Actual Delivery Date" : "Sort by Finished Goods (FG) Plan Date"}
                        >
                          <div className="inline-flex items-center justify-center gap-1 w-full">
                            <span>{activeSubmenu === 'actual_delivery' ? 'Actual Delivery Date' : activeSubmenu === 'plan_vs_delivery' ? 'Plan / Deliv Date' : 'FG Plan Date'}</span>
                            {sortColumn === 'fgPlanDate' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('planned')}
                          className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                            sortColumn === 'planned' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Planned Quantity"
                        >
                          <div className="inline-flex items-center justify-end gap-1 w-full">
                            <span>Planned (Target)</span>
                            {sortColumn === 'planned' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('actual')}
                          className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                            sortColumn === 'actual' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Actual Completed Quantity"
                        >
                          <div className="inline-flex items-center justify-end gap-1 w-full">
                            <span>{activeSubmenu === 'plan_vs_delivery' ? 'Delivered (FG)' : 'Actual (Done)'}</span>
                            {sortColumn === 'actual' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        {activeSubmenu === 'plan_vs_delivery' ? (
                          <>
                            <th 
                              onClick={() => handleColumnSort('variance')}
                              className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                                sortColumn === 'variance' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Variance (Delivered - Planned)"
                            >
                              <div className="inline-flex items-center justify-end gap-1 w-full">
                                <span>Variance (Δ)</span>
                                {sortColumn === 'variance' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                            <th 
                              onClick={() => handleColumnSort('money')}
                              className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                                sortColumn === 'money' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Order Value (IDR)"
                            >
                              <div className="inline-flex items-center justify-end gap-1 w-full">
                                <span>Order Value (Plan / Deliv)</span>
                                {sortColumn === 'money' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                            <th 
                              onClick={() => handleColumnSort('outcome')}
                              className={`px-3 py-2.5 font-black text-left cursor-pointer transition-colors group w-44 ${
                                sortColumn === 'outcome' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Outcome (More / Less / Not Worked / Unplan / Exact)"
                            >
                              <div className="inline-flex items-center gap-1 w-full">
                                <span>Outcome & Breakdown</span>
                                {sortColumn === 'outcome' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                          </>
                        ) : (
                          <>
                            <th 
                              onClick={() => handleColumnSort('money')}
                              className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                                sortColumn === 'money' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Planned Order Value"
                            >
                              <div className="inline-flex items-center justify-end gap-1 w-full">
                                <span>Order Value (Plan / Act)</span>
                                {sortColumn === 'money' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                            <th 
                              onClick={() => handleColumnSort('percent')}
                              className={`px-3 py-2.5 font-black text-center w-28 sm:w-36 cursor-pointer transition-colors group ${
                                sortColumn === 'percent' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Fulfillment Percentage"
                            >
                              <div className="inline-flex items-center justify-center gap-1 w-full">
                                <span>Progress</span>
                                {sortColumn === 'percent' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <th 
                          onClick={resetToDefaultSort}
                          className="px-3 py-2.5 font-black w-10 text-center cursor-pointer hover:bg-slate-200/70 transition-colors group"
                          title="Click to reset default sort (Line → FG Date Early to Late)"
                        >
                          <div className="inline-flex items-center justify-center gap-0.5 w-full">
                            <span>No</span>
                            {sortColumn !== 'default' && (
                              <RotateCcw size={8.5} className="text-amber-600 opacity-70 group-hover:opacity-100" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('label')}
                          className={`px-3 py-2.5 font-black cursor-pointer transition-colors group ${
                            sortColumn === 'label' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Order ID (PO #)"
                        >
                          <div className="inline-flex items-center gap-1">
                            <span>Order ID (PO #)</span>
                            {sortColumn === 'label' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('meta1')}
                          className={`px-3 py-2.5 font-black cursor-pointer transition-colors group ${
                            sortColumn === 'meta1' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Style Code"
                        >
                          <div className="inline-flex items-center gap-1">
                            <span>Style Code</span>
                            {sortColumn === 'meta1' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('meta2')}
                          className={`px-3 py-2.5 font-black cursor-pointer transition-colors group ${
                            sortColumn === 'meta2' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Customer & Line"
                        >
                          <div className="inline-flex items-center gap-1">
                            <span>Customer & Line</span>
                            {sortColumn === 'meta2' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('fgPlanDate')}
                          className={`px-3 py-2.5 font-black text-center cursor-pointer transition-colors group ${
                            sortColumn === 'fgPlanDate' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title={activeSubmenu === 'actual_delivery' ? "Sort by Actual Delivery Date" : "Sort by Finished Goods (FG) Plan Date"}
                        >
                          <div className="inline-flex items-center justify-center gap-1 w-full">
                            <span>{activeSubmenu === 'actual_delivery' ? 'Actual Delivery Date' : activeSubmenu === 'plan_vs_delivery' ? 'Plan / Deliv Date' : 'FG Plan Date'}</span>
                            {sortColumn === 'fgPlanDate' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('planned')}
                          className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                            sortColumn === 'planned' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Planned Quantity"
                        >
                          <div className="inline-flex items-center justify-end gap-1 w-full">
                            <span>Planned (Target)</span>
                            {sortColumn === 'planned' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        <th 
                          onClick={() => handleColumnSort('actual')}
                          className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                            sortColumn === 'actual' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                          title="Sort by Actual Completed Quantity"
                        >
                          <div className="inline-flex items-center justify-end gap-1 w-full">
                            <span>{activeSubmenu === 'plan_vs_delivery' ? 'Delivered (FG)' : 'Actual (Done)'}</span>
                            {sortColumn === 'actual' ? (
                              sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                            ) : (
                              <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                            )}
                          </div>
                        </th>
                        {activeSubmenu === 'plan_vs_delivery' ? (
                          <>
                            <th 
                              onClick={() => handleColumnSort('variance')}
                              className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                                sortColumn === 'variance' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Variance (Delivered - Planned)"
                            >
                              <div className="inline-flex items-center justify-end gap-1 w-full">
                                <span>Variance (Δ)</span>
                                {sortColumn === 'variance' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                            <th 
                              onClick={() => handleColumnSort('money')}
                              className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                                sortColumn === 'money' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Order Value (IDR)"
                            >
                              <div className="inline-flex items-center justify-end gap-1 w-full">
                                <span>Order Value (Plan / Deliv)</span>
                                {sortColumn === 'money' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                            <th 
                              onClick={() => handleColumnSort('outcome')}
                              className={`px-3 py-2.5 font-black text-left cursor-pointer transition-colors group w-44 ${
                                sortColumn === 'outcome' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Outcome (More / Less / Not Worked / Unplan / Exact)"
                            >
                              <div className="inline-flex items-center gap-1 w-full">
                                <span>Outcome & Reason</span>
                                {sortColumn === 'outcome' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-indigo-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                          </>
                        ) : (
                          <>
                            <th 
                              onClick={() => handleColumnSort('money')}
                              className={`px-3 py-2.5 font-black text-right cursor-pointer transition-colors group ${
                                sortColumn === 'money' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Planned Order Value"
                            >
                              <div className="inline-flex items-center justify-end gap-1 w-full">
                                <span>Order Value (Plan / Act)</span>
                                {sortColumn === 'money' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                            <th 
                              onClick={() => handleColumnSort('percent')}
                              className={`px-3 py-2.5 font-black text-center w-28 sm:w-36 cursor-pointer transition-colors group ${
                                sortColumn === 'percent' ? 'bg-slate-200/90 text-slate-900' : 'hover:bg-slate-200/70 hover:text-slate-900'
                              }`}
                              title="Sort by Fulfillment Percentage"
                            >
                              <div className="inline-flex items-center justify-center gap-1 w-full">
                                <span>Progress</span>
                                {sortColumn === 'percent' ? (
                                  sortDirection === 'asc' ? <ArrowUp size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" /> : <ArrowDown size={11} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                                ) : (
                                  <ArrowUpDown size={10} className="text-slate-400 opacity-25 group-hover:opacity-100 shrink-0 transition-opacity" />
                                )}
                              </div>
                            </th>
                          </>
                        )}
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-150">
                  {reportData.map((item, idx) => {
                    const renderOutcomeCell = () => {
                      const badgeMap: Record<PlanVsDeliveryOutcome, { bg: string; label: string }> = {
                        more: { bg: 'bg-emerald-50 text-emerald-800 border-emerald-200', label: 'Came More' },
                        less: { bg: 'bg-amber-50 text-amber-800 border-amber-200', label: 'Came Less' },
                        not_worked: { bg: 'bg-rose-50 text-rose-800 border-rose-200', label: 'Not Worked' },
                        unplan: { bg: 'bg-indigo-50 text-indigo-800 border-indigo-200', label: 'Unplan' },
                        exact: { bg: 'bg-slate-100 text-slate-700 border-slate-200', label: 'Exact Match' },
                      };
                      const cfg = badgeMap[item.outcome];
                      return (
                        <div className="flex flex-col items-start gap-0.5">
                          <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-black border ${cfg.bg}`}>
                            {cfg.label}
                          </span>
                          <span className="text-[10px] text-slate-500 font-medium leading-tight truncate max-w-[175px]" title={item.reason}>
                            {item.reason}
                          </span>
                        </div>
                      );
                    };

                    const renderVarianceCell = () => {
                      const varColor = item.variance > 0
                        ? (item.outcome === 'unplan' ? 'text-indigo-700' : 'text-emerald-700')
                        : item.variance < 0
                          ? (item.outcome === 'not_worked' ? 'text-rose-700' : 'text-amber-700')
                          : 'text-slate-500';
                      const moneyColor = item.varianceMoney > 0
                        ? (item.outcome === 'unplan' ? 'text-indigo-600' : 'text-emerald-600')
                        : item.varianceMoney < 0
                          ? (item.outcome === 'not_worked' ? 'text-rose-600' : 'text-amber-600')
                          : 'text-slate-400';

                      return (
                        <div className="flex flex-col items-end leading-tight whitespace-nowrap">
                          <span className={`font-mono tabular-nums font-black text-[11px] sm:text-xs ${varColor}`}>
                            {item.variance > 0 ? `+${item.variance.toLocaleString()}` : item.variance.toLocaleString()} pcs
                          </span>
                          {(item.plannedMoney > 0 || item.actualMoney > 0) && (
                            <span className={`font-mono tabular-nums font-bold text-[10px] ${moneyColor}`}>
                              {formatSignedIdr(item.varianceMoney)}
                            </span>
                          )}
                        </div>
                      );
                    };

                    const renderOrderValueCell = () => (
                      item.plannedMoney > 0 || item.actualMoney > 0 ? (
                        <div className="flex flex-col items-end leading-tight font-mono tabular-nums whitespace-nowrap">
                          <div className="text-[11px] sm:text-xs font-bold text-slate-800">
                            <span className="text-[8px] sm:text-[8.5px] font-semibold text-slate-400 mr-1 uppercase">Plan</span>
                            <span>Rp {Math.round(item.plannedMoney).toLocaleString('id-ID')}</span>
                          </div>
                          <div className="text-[10px] sm:text-[11px] font-black text-emerald-700">
                            <span className="text-[8px] sm:text-[8.5px] font-semibold text-emerald-600/70 mr-1 uppercase">Deliv</span>
                            <span>Rp {Math.round(item.actualMoney).toLocaleString('id-ID')}</span>
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-350 italic text-[10px] font-semibold" title="No unit price configured in Model Catalogue">
                          —
                        </span>
                      )
                    );

                    return (
                      <tr key={idx} className="hover:bg-slate-50/80 text-[11px] sm:text-xs text-slate-700 font-medium transition-colors">
                        {groupingMode === 'byModel' ? (
                          <>
                            <td className="px-3 py-2.5 text-center text-slate-400 font-mono tabular-nums text-[10px] font-bold">{idx + 1}</td>
                            <td className="px-3 py-2.5 text-slate-900 font-bold text-xs sm:text-[12.5px]">{item.label}</td>
                            <td className="px-3 py-2.5 font-mono text-[10.5px] text-slate-500 font-medium">{item.meta1}</td>
                            <td className="px-3 py-2.5 truncate max-w-[170px] text-slate-650 font-medium" title={item.meta2}>{item.meta2}</td>
                            <td className="px-3 py-2.5 text-center font-mono tabular-nums text-[10.5px] sm:text-[11px] font-bold text-slate-650 whitespace-nowrap">
                              {activeSubmenu === 'actual_delivery' ? (
                                item.actualDeliveryDate || '-'
                              ) : activeSubmenu === 'plan_vs_delivery' ? (
                                <div className="flex flex-col items-center leading-tight">
                                  <span className="text-slate-700">Plan: {item.fgPlanDate || '-'}</span>
                                  <span className="text-[9.5px] text-slate-500">Deliv: {item.actualDeliveryDate || '-'}</span>
                                </div>
                              ) : (
                                item.fgPlanDate
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 font-bold text-[11px] sm:text-xs whitespace-nowrap">{item.planned.toLocaleString()} pcs</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-650 font-black text-[11px] sm:text-xs whitespace-nowrap">{item.actual.toLocaleString()} pcs</td>
                            {activeSubmenu === 'plan_vs_delivery' ? (
                              <>
                                <td className="px-3 py-2.5 text-right">{renderVarianceCell()}</td>
                                <td className="px-3 py-2.5 text-right">{renderOrderValueCell()}</td>
                                <td className="px-3 py-2.5">{renderOutcomeCell()}</td>
                              </>
                            ) : (
                              <>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                  {item.plannedMoney > 0 || item.actualMoney > 0 ? (
                                    <div className="flex flex-col items-end leading-tight">
                                      <div className="text-[11px] sm:text-xs font-bold text-slate-800">
                                        <span className="text-[8px] sm:text-[8.5px] font-semibold text-slate-400 mr-1 uppercase">Plan</span>
                                        <span>Rp {item.plannedMoney.toLocaleString('id-ID')}</span>
                                      </div>
                                      <div className="text-[10px] sm:text-[11px] font-black text-emerald-700">
                                        <span className="text-[8px] sm:text-[8.5px] font-semibold text-emerald-600/70 mr-1 uppercase">Act</span>
                                        <span>Rp {item.actualMoney.toLocaleString('id-ID')}</span>
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-slate-350 italic text-[10px] font-semibold" title="No unit price configured in Model Catalogue">
                                      —
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex items-center space-x-1.5 justify-end">
                                    <span className="w-8 text-right text-[11px] sm:text-xs font-black text-slate-900 font-mono tabular-nums">{item.percent}%</span>
                                    <div className="w-14 sm:w-20 bg-slate-150 h-1.5 rounded-full overflow-hidden">
                                      <div 
                                        className="h-full rounded-full bg-emerald-500" 
                                        style={{ width: `${Math.min(item.percent, 100)}%` }} 
                                      />
                                    </div>
                                  </div>
                                </td>
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            <td className="px-3 py-2.5 text-center text-slate-400 font-mono tabular-nums text-[10px] font-bold">{idx + 1}</td>
                            <td className="px-3 py-2.5">
                              {(() => {
                                const stageStyle = getStagePillStyle(item.status, item.isMissed);
                                return (
                                  <span 
                                    className={`inline-flex items-center space-x-1.5 px-2 py-0.5 rounded text-[10.5px] font-bold border font-mono transition-colors ${stageStyle.bg}`}
                                    title={`Stage: ${stageStyle.label}`}
                                  >
                                    <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${stageStyle.dot}`} />
                                    <span>#{item.label}</span>
                                  </span>
                                );
                              })()}
                            </td>
                            <td className="px-3 py-2.5 text-slate-900 font-bold text-xs sm:text-[12.5px] truncate max-w-[160px]" title={item.meta1}>{item.meta1}</td>
                            <td className="px-3 py-2.5 truncate max-w-[160px] text-slate-650 font-medium" title={item.meta2}>{item.meta2}</td>
                            <td className="px-3 py-2.5 text-center font-mono tabular-nums text-[10.5px] sm:text-[11px] font-bold text-slate-650 whitespace-nowrap">
                              {activeSubmenu === 'actual_delivery' ? (
                                <div className="flex flex-col items-center justify-center">
                                  <span>{item.actualDeliveryDate || '-'}</span>
                                  {item.deliveryTiming && (
                                    <span className={`text-[8px] font-extrabold uppercase px-1.5 py-0.2 rounded-full mt-0.5 border ${
                                      item.deliveryTiming.status === 'early' 
                                        ? 'bg-purple-50 text-purple-700 border-purple-200' 
                                        : item.deliveryTiming.status === 'on_time'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-rose-50 text-rose-700 border-rose-200'
                                    }`}>
                                      {item.deliveryTiming.label}
                                    </span>
                                  )}
                                </div>
                              ) : activeSubmenu === 'plan_vs_delivery' ? (
                                <div className="flex flex-col items-center justify-center leading-tight">
                                  <span className="text-slate-700">Plan: {item.fgPlanDate || '-'}</span>
                                  <span className="text-[9.5px] text-slate-500">Deliv: {item.actualDeliveryDate || '-'}</span>
                                </div>
                              ) : (
                                item.fgPlanDate
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 font-bold text-[11px] sm:text-xs whitespace-nowrap">{item.planned.toLocaleString()} pcs</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-650 font-black text-[11px] sm:text-xs whitespace-nowrap">{item.actual.toLocaleString()} pcs</td>
                            {activeSubmenu === 'plan_vs_delivery' ? (
                              <>
                                <td className="px-3 py-2.5 text-right">{renderVarianceCell()}</td>
                                <td className="px-3 py-2.5 text-right">{renderOrderValueCell()}</td>
                                <td className="px-3 py-2.5">{renderOutcomeCell()}</td>
                              </>
                            ) : (
                              <>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                  {item.plannedMoney > 0 || item.actualMoney > 0 ? (
                                    <div className="flex flex-col items-end leading-tight">
                                      <div className="text-[11px] sm:text-xs font-bold text-slate-800">
                                        <span className="text-[8px] sm:text-[8.5px] font-semibold text-slate-400 mr-1 uppercase">Plan</span>
                                        <span>Rp {item.plannedMoney.toLocaleString('id-ID')}</span>
                                      </div>
                                      <div className="text-[10px] sm:text-[11px] font-black text-emerald-700">
                                        <span className="text-[8px] sm:text-[8.5px] font-semibold text-emerald-600/70 mr-1 uppercase">Act</span>
                                        <span>Rp {item.actualMoney.toLocaleString('id-ID')}</span>
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-slate-350 italic text-[10px] font-semibold" title="No unit price configured in Model Catalogue">
                                      —
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex items-center space-x-1.5 justify-end">
                                    <span className="w-8 text-right text-[11px] sm:text-xs font-black text-slate-900 font-mono tabular-nums">{item.percent}%</span>
                                    <div className="w-14 sm:w-20 bg-slate-150 h-1.5 rounded-full overflow-hidden">
                                      <div 
                                        className="h-full rounded-full bg-emerald-500" 
                                        style={{ width: `${Math.min(item.percent, 100)}%` }} 
                                      />
                                    </div>
                                  </div>
                                </td>
                              </>
                            )}
                          </>
                        )}
                      </tr>
                    );
                  })}

                  {reportData.length === 0 && (
                    <tr>
                      <td colSpan={activeSubmenu === 'plan_vs_delivery' ? 10 : 9} className="p-8 text-center text-slate-400 italic font-bold text-xs">
                        No production data found matching the selected filters.
                      </td>
                    </tr>
                  )}
                </tbody>
                {reportData.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-100/95 text-[11px] sm:text-xs font-black text-slate-900 border-t-2 border-slate-300">
                      <td colSpan={5} className="px-3 py-2.5 uppercase tracking-wider">
                        Total Summary ({reportData.length} items)
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-black text-slate-900 text-[11px] sm:text-xs whitespace-nowrap">
                        {stats.planned.toLocaleString()} pcs
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-black text-emerald-700 text-[11px] sm:text-xs whitespace-nowrap">
                        {stats.actual.toLocaleString()} pcs
                      </td>
                      {activeSubmenu === 'plan_vs_delivery' ? (
                        <>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="flex flex-col items-end leading-tight">
                              <span className={`font-black text-[11px] sm:text-xs ${
                                stats.netVariance > 0 ? 'text-emerald-700' : stats.netVariance < 0 ? 'text-rose-700' : 'text-slate-700'
                              }`}>
                                {stats.netVariance > 0 ? `+${stats.netVariance.toLocaleString()}` : stats.netVariance.toLocaleString()} pcs
                              </span>
                              {(stats.plannedMoney > 0 || stats.actualMoney > 0) && (
                                <span className={`font-bold text-[10px] ${
                                  stats.netVarianceMoney > 0 ? 'text-emerald-600' : stats.netVarianceMoney < 0 ? 'text-rose-600' : 'text-slate-500'
                                }`}>
                                  {formatSignedIdr(stats.netVarianceMoney)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-black whitespace-nowrap">
                            {stats.plannedMoney > 0 || stats.actualMoney > 0 ? (
                              <div className="flex flex-col items-end leading-tight">
                                <div className="text-slate-900 font-black text-[11px] sm:text-xs">
                                  <span className="text-[8px] sm:text-[8.5px] font-semibold text-slate-400 mr-1 uppercase">Plan</span>
                                  <span>Rp {Math.round(stats.plannedMoney).toLocaleString('id-ID')}</span>
                                </div>
                                <div className="text-emerald-800 font-black text-[10px] sm:text-[11px]">
                                  <span className="text-[8px] sm:text-[8.5px] font-semibold text-emerald-600/70 mr-1 uppercase">Deliv</span>
                                  <span>Rp {Math.round(stats.actualMoney).toLocaleString('id-ID')}</span>
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400 text-xs">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-left font-mono tabular-nums text-[10.5px] text-slate-700">
                            {stats.percent}% Fulfilled
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-black whitespace-nowrap">
                            {stats.plannedMoney > 0 || stats.actualMoney > 0 ? (
                              <div className="flex flex-col items-end leading-tight">
                                <div className="text-slate-900 font-black text-[11px] sm:text-xs">
                                  <span className="text-[8px] sm:text-[8.5px] font-semibold text-slate-400 mr-1 uppercase">Plan</span>
                                  <span>Rp {stats.plannedMoney.toLocaleString('id-ID')}</span>
                                </div>
                                <div className="text-emerald-800 font-black text-[10px] sm:text-[11px]">
                                  <span className="text-[8px] sm:text-[8.5px] font-semibold text-emerald-600/70 mr-1 uppercase">Act</span>
                                  <span>Rp {stats.actualMoney.toLocaleString('id-ID')}</span>
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400 text-xs">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center space-x-1.5 justify-end">
                              <span className="w-8 text-right text-[11px] sm:text-xs font-black text-emerald-700 font-mono tabular-nums">{stats.percent}%</span>
                              <div className="w-14 sm:w-20 bg-slate-200 h-2 rounded-full overflow-hidden">
                                <div 
                                  className="h-full rounded-full bg-emerald-600" 
                                  style={{ width: `${Math.min(stats.percent, 100)}%` }} 
                                />
                              </div>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  </tfoot>
                )}
              </table>
              </div>
            </div>

          </div>

      </div>

    </div>
  );

  if (isEmbedded) {
    return renderModalContent;
  }

  return (
    <div
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-2 md:p-4 animate-fade-in"
      onClick={() => onClose?.()}
    >
      {renderModalContent}
    </div>
  );
}
