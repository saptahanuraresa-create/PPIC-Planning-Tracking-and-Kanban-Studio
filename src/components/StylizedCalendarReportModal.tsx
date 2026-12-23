import React, { useRef, useState, useEffect, useMemo } from 'react';
import { toPng, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { 
  X, Download, FileText, Image, Check, 
  Layers, Calendar, Info, Briefcase, Activity, CheckCircle2,
  Clock, Sparkles, Filter, Scissors, ChevronLeft, ChevronRight, ChevronDown, HelpCircle, Printer, Maximize2, Tag, Palette, AlertCircle, Monitor, Table2, CalendarRange
} from 'lucide-react';
import { ProductionOrder, ModelCatalogueItem, ModelLeadTimesMap } from '../types';
import { calculateStageDueDates, formatLocalDate, parseLocalDate, INDONESIAN_HOLIDAYS_SET, INDONESIAN_HOLIDAY_NAMES, getActualDateFromHistory, isCantDeliver, isDeliveredNextMonth, isIndonesianBusinessDay } from '../utils/dateHelper';
import { exportCalendarToExcel } from '../utils/excel';
import { LanguageMode } from '../utils/codex';
import { toSentenceCase, toUpperCase } from '../utils/textHelper';
import { getEffectiveOrderTags, getAllAvailableModelTags, getModelTagBadgeStyle, isPartialFiftyPercentOrder, isCmtOrder } from '../utils/modelHelper';
import { getPantoneColor } from '../utils/pantoneHelper';
import { YearMonthPicker } from './YearMonthPicker';
import ColorDetailModal from './ColorDetailModal';
import OrderMiniDetailModal from './OrderMiniDetailModal';
import ScheduleTimelineView from './ScheduleTimelineView';
import BuyerFilterSelect, { ALL_BUYERS_VALUE, getUniqueBuyers, hasOrdersWithoutBuyer, matchesBuyerFilter } from './BuyerFilterSelect';
import { APP_LOGO as farrasiLogo } from '../constants/logo';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface StylizedCalendarReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: ProductionOrder[];
  processes: string[];
  offDays?: string[];
  ovtDays?: string[];
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  activeBoardName?: string;
  selectedMonthFilter?: string;
  selectedLineFilter?: string;
  isEmbedded?: boolean;
  onUpdateOrder?: (updatedOrder: ProductionOrder) => void;
  onDeleteOrder?: (orderId: string) => void;
  onSaveOrders?: (newOrders: ProductionOrder[]) => void;
  isReadOnly?: boolean;
  langMode?: LanguageMode;
  availableMonths?: string[];
  onMonthFilterChange?: (month: string) => void;
}

type AccentColor = 'indigo' | 'emerald' | 'rose' | 'amber' | 'slate' | 'violet';
type HighlightTheme = 'vibrant-red' | 'soft-rose' | 'sleek-charcoal';
type StageType = 'cutting' | 'sewing' | 'fg';
export type ActualDisplayScope = 'this-month' | 'cross-month';
type ExportSizeOption = 'standard' | '16:9';

function getOrderLifecycleRange(order: ProductionOrder, offDays: string[], ovtDays: string[], stage?: StageType, isCmtOverride?: boolean) {
  const stages = calculateStageDueDates(order.dueDate, offDays, ovtDays);
  const isCmt = isCmtOverride ?? isCmtOrder(order);
  
  if (stage === 'fg') {
    const planFG = order.dueDate;
    const actFG = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;
    
    let startDate = planFG;
    if (actFG && actFG < startDate) {
      startDate = actFG;
    }
    
    let endDate = planFG;
    if (actFG && actFG > endDate) {
      endDate = actFG;
    }
    
    return { startDate, endDate };
  }
  
  if (stage === 'sewing') {
    const planSew = order.sewingDueDate || stages.sewingDueDate;
    const actSew = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
    
    let startDate = planSew;
    if (actSew && actSew < startDate) {
      startDate = actSew;
    }
    
    let endDate = planSew;
    if (actSew && actSew > endDate) {
      endDate = actSew;
    }
    
    return { startDate, endDate };
  }

  if (stage === 'cutting') {
    const planCut = order.cuttingDueDate || stages.cuttingDueDate;
    const actCut = order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null;
    
    let startDate = planCut;
    if (actCut && actCut < startDate) {
      startDate = actCut;
    }
    
    let endDate = planCut;
    if (actCut && actCut > endDate) {
      endDate = actCut;
    }
    
    return { startDate, endDate };
  }
  
  // Start date: earliest of cutting plan/actual (or sewing plan/actual for pure CMT orders)
  const planCutOrSew = isCmt
    ? (order.sewingDueDate || stages.sewingDueDate)
    : (order.cuttingDueDate || stages.cuttingDueDate);
  const actCutOrSew = isCmt
    ? (order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null)
    : (order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null);
  
  let startDate = planCutOrSew;
  if (actCutOrSew && actCutOrSew < startDate) {
    startDate = actCutOrSew;
  }
  
  // End date: latest of plan FG (dueDate) or actual FG finish
  const planFG = order.dueDate;
  const actFG = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;
  
  let endDate = planFG;
  if (actFG && actFG > endDate) {
    endDate = actFG;
  }
  
  return { startDate, endDate };
}

function getMonthsInRange(startStr: string, endStr: string): string[] {
  const months: string[] = [];
  try {
    const startObj = parseLocalDate(startStr);
    const endObj = parseLocalDate(endStr);
    
    let current = new Date(startObj.getFullYear(), startObj.getMonth(), 1);
    const target = new Date(endObj.getFullYear(), endObj.getMonth(), 1);
    
    let maxMonths = 120; // Safeguard up to 10 years
    while (current <= target && maxMonths > 0) {
      maxMonths--;
      const y = current.getFullYear();
      const m = String(current.getMonth() + 1).padStart(2, '0');
      months.push(`${y}-${m}`);
      current.setMonth(current.getMonth() + 1);
    }
  } catch (e) {
    if (startStr && startStr.length >= 7) {
      months.push(startStr.substring(0, 7));
    }
    if (endStr && endStr.length >= 7 && endStr.substring(0, 7) !== startStr.substring(0, 7)) {
      months.push(endStr.substring(0, 7));
    }
  }
  return months;
}

function renderPOBadges(
  items: { 
    label: string; 
    moved: boolean; 
    hasActual: boolean; 
    orderStatus?: string; 
    isUnplanned?: boolean; 
    isMissed?: boolean; 
    missedReason?: string;
    isCrossMonthActual?: boolean;
    plannedMonth?: string;
  }[],
  stage: StageType,
  isVibrantRedWeekend: boolean,
  isPlanColumn: boolean = false,
  onBadgeClick?: (label: string) => void,
  onDragStartPill?: (e: React.DragEvent, label: string) => void,
  onDragEndPill?: () => void,
  isReadOnly: boolean = false,
  hoveredOrderNumber?: string | null,
  onHoverPill?: (label: string, sourceType: 'plan' | 'actual') => void,
  onLeavePill?: () => void,
  compact: boolean = false
) {
  if (items.length === 0) {
    return <span className="opacity-25">-</span>;
  }

  const isDraggable = !isReadOnly && stage === 'fg' && isPlanColumn;
  const pillType: 'plan' | 'actual' = isPlanColumn ? 'plan' : 'actual';

  return (
    <div className={`flex flex-wrap ${compact ? 'gap-0.5' : 'gap-1'}`}>
      {items.map((item, index) => {
        const norm = (item.orderStatus || '').toLowerCase().trim();
        const isHighlighted = Boolean(hoveredOrderNumber && hoveredOrderNumber === item.label);
        let badgeStyle = '';
        let dotStyle = '';
        let statusTitle = 'Start / Created';

        if (isHighlighted) {
          badgeStyle = 'bg-amber-300 text-slate-950 border-amber-400 font-black shadow-md ring-2 ring-amber-400/80 scale-[1.04] z-20 relative';
          dotStyle = 'bg-purple-700 animate-ping';
          statusTitle = item.isUnplanned ? 'Unplanned Order' : 'Stage Pair Highlighted';
        } else if (item.isCrossMonthActual) {
          badgeStyle = isVibrantRedWeekend
            ? 'bg-red-950 text-red-200 border-red-800 font-extrabold'
            : 'bg-red-50 text-red-800 border-red-300 font-extrabold shadow-2xs';
          dotStyle = 'bg-red-500';
          statusTitle = `Not Ordered This Month (${item.plannedMonth ? `Plan: ${item.plannedMonth}` : 'Cross-Month'}) | Stage: ${item.orderStatus || 'Active'}`;
        } else if (item.isMissed) {
          const mrLower = (item.missedReason || '').toLowerCase();
          const isDelivNext =
            item.missedReason === 'Delivered Next Month' ||
            item.missedReason === 'Delayed Next Month' ||
            mrLower.includes('next month') ||
            mrLower.includes('bulan depan') ||
            /^delivered\s*\(/i.test(item.missedReason || '');
          if (isDelivNext) {
            badgeStyle = isVibrantRedWeekend
              ? 'bg-amber-900 text-amber-200 border-amber-600 font-black'
              : 'bg-amber-400 text-amber-950 border-amber-500 font-black shadow-2xs';
            dotStyle = 'bg-amber-950 animate-pulse';
            statusTitle = `Delivered Next Month (${item.missedReason})`;
          } else {
            badgeStyle = isVibrantRedWeekend
              ? 'bg-rose-950 text-rose-200 border-rose-800 font-black'
              : 'bg-rose-600 text-white border-rose-700 font-black shadow-2xs';
            dotStyle = 'bg-white animate-pulse';
            statusTitle = item.missedReason ? `Missed: ${item.missedReason}` : 'Stage: Cannot Deliver';
          }
        } else if (norm.includes('cut')) {
          badgeStyle = isVibrantRedWeekend
            ? 'bg-blue-950 text-blue-300 border-blue-900 font-extrabold'
            : 'bg-blue-50 text-blue-800 border-blue-150 font-extrabold';
          dotStyle = 'bg-blue-500';
          statusTitle = item.isUnplanned ? 'Unplanned | Stage: Cutting' : 'Stage: Cutting';
        } else if (norm.includes('sew')) {
          badgeStyle = isVibrantRedWeekend
            ? 'bg-amber-950/80 text-amber-300 border-amber-900/60 font-extrabold'
            : 'bg-orange-50 text-orange-800 border-orange-150 font-extrabold';
          dotStyle = 'bg-orange-500';
          statusTitle = item.isUnplanned ? 'Unplanned | Stage: Sewing' : 'Stage: Sewing';
        } else if (norm.includes('fg') || norm.includes('finish') || norm.includes('complete') || norm.includes('good') || norm.includes('done')) {
          badgeStyle = isVibrantRedWeekend
            ? 'bg-emerald-950 text-emerald-250 border-emerald-900 font-extrabold'
            : 'bg-emerald-50 text-emerald-800 border-emerald-150 font-extrabold';
          dotStyle = 'bg-emerald-500';
          statusTitle = item.isUnplanned ? 'Unplanned | Stage: Finish Good' : 'Stage: Finish Good';
        } else if (item.isUnplanned) {
          badgeStyle = isVibrantRedWeekend
            ? 'bg-purple-950 text-purple-300 border-purple-900 font-extrabold'
            : 'bg-purple-50 text-purple-800 border-purple-200 font-extrabold';
          dotStyle = 'bg-purple-500';
          statusTitle = 'Unplanned | Stage: Start';
        } else {
          badgeStyle = isVibrantRedWeekend
            ? 'bg-slate-900 text-slate-400 border-slate-950 font-bold'
            : 'bg-slate-100 text-slate-700 border-slate-200 font-bold';
          dotStyle = 'bg-slate-400';
          statusTitle = 'Stage: Start';
        }

        return (
          <span
            key={index}
            data-order-number={onHoverPill ? item.label : undefined}
            data-pill-type={onHoverPill ? pillType : undefined}
            draggable={isDraggable}
            onMouseEnter={() => {
              onHoverPill?.(item.label, pillType);
            }}
            onMouseLeave={() => {
              onLeavePill?.();
            }}
            onDragStart={(e) => {
              if (isDraggable) {
                e.stopPropagation();
                e.dataTransfer.setData('text/plain', item.label);
                e.dataTransfer.effectAllowed = 'move';
                onLeavePill?.();
                onDragStartPill?.(e, item.label);
              }
            }}
            onDragEnd={() => {
              if (isDraggable) {
                onDragEndPill?.();
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              onBadgeClick?.(item.label);
            }}
            className={`inline-flex items-center ${compact ? 'space-x-0.5 px-1 py-[1px] rounded text-[8.5px] leading-tight' : 'space-x-1 px-1.5 py-0.5 rounded text-[10px]'} max-w-full border shadow-3xs transition-all select-none ${
              isDraggable 
                ? 'cursor-grab active:cursor-grabbing hover:scale-110 hover:ring-2 hover:ring-emerald-500 hover:shadow-md' 
                : 'cursor-pointer hover:scale-105 active:scale-95'
            } ${badgeStyle}`}
            title={
              isDraggable
                ? `${statusTitle} | PO: ${item.label} | 🖐 Drag & drop like Kanban card to reschedule FG date`
                : `${statusTitle} | PO: ${item.label} | Click for stage details`
            }
          >
            <span className={`${compact ? 'h-1 w-1' : 'h-1.5 w-1.5'} rounded-full shrink-0 ${dotStyle}`} />
            <span className="truncate">{item.label}</span>
            {isDraggable && (
              <span className="text-[9px] opacity-60 ml-0.5 font-mono shrink-0">::</span>
            )}
            {item.isUnplanned && (
              <span className="inline-flex items-center px-1 py-0.2 rounded text-[7px] font-black uppercase bg-purple-100 text-purple-700 border border-purple-200">
                Unplan
              </span>
            )}
            {item.isCrossMonthActual && (
              <span 
                className={`inline-flex items-center px-1 py-0.2 rounded text-[7px] font-black uppercase border shadow-3xs ${
                  isVibrantRedWeekend
                    ? 'bg-red-900/90 text-red-100 border-red-700'
                    : 'bg-red-100 text-red-900 border-red-300'
                }`}
                title={`Originally scheduled for ${item.plannedMonth || 'other month'}`}
              >
                {item.plannedMonth ? `Plan:${item.plannedMonth.substring(5)}` : 'Cross'}
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

// Normalise a line name ("line 1", " Line 1 ", "LINE1" -> Line 1; same for Line 2 / Line 3). Empty means Line 2 (the default used across this modal).
// Any other non-empty value is 'other' and is reported as a warning instead of being silently counted.
const getLineKey = (line?: string | null): 'line1' | 'line2' | 'line3' | 'other' => {
  const n = (line || '').replace(/\s+/g, '').toLowerCase();
  if (n === '' || n === 'line2') return 'line2';
  if (n === 'line1') return 'line1';
  if (n === 'line3') return 'line3';
  return 'other';
};

const getDynamicFallbackMonth = (ordersList: ProductionOrder[]): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const currentYm = `${y}-${m}`;
  const monthsSet = new Set<string>();
  ordersList.forEach(o => {
    const d = o.dueDate || o.startDate;
    if (d && d.length >= 7 && /^\d{4}-\d{2}/.test(d)) {
      monthsSet.add(d.substring(0, 7));
    }
  });
  if (monthsSet.has(currentYm)) {
    return currentYm;
  }
  if (monthsSet.size > 0) {
    const sorted = Array.from(monthsSet).sort();
    return sorted[sorted.length - 1];
  }
  return currentYm;
};

export default function StylizedCalendarReportModal({
  isOpen,
  onClose,
  orders: rawOrders,
  processes,
  offDays = [],
  ovtDays = [],
  modelLeadTimes,
  modelCatalogue,
  activeBoardName = 'Production Workspace',
  selectedMonthFilter = 'All',
  selectedLineFilter = 'All',
  isEmbedded = false,
  onUpdateOrder,
  onDeleteOrder,
  onSaveOrders,
  isReadOnly = false,
  availableMonths: availableMonthsProp,
  onMonthFilterChange
}: StylizedCalendarReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);
  const calendarTableContainerRef = useRef<HTMLDivElement>(null);

  // Hover connector line & counterpart lookup state
  const [hoveredOrderNumber, setHoveredOrderNumber] = useState<string | null>(null);
  const [hoveredPillMeta, setHoveredPillMeta] = useState<{
    orderNumber: string;
    sourceType: 'plan' | 'actual';
  } | null>(null);
  const [connectionLineCoords, setConnectionLineCoords] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    sourceIsPlan: boolean;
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

  // Drag & drop state for schedule adjustments
  const [draggingOrderNumber, setDraggingOrderNumber] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<{ dateStr: string; line: 'Line 1' | 'Line 2' | 'Line 3' } | null>(null);
  const [scheduleToast, setScheduleToast] = useState<string | null>(null);

  useEffect(() => {
    if (scheduleToast) {
      const timer = setTimeout(() => setScheduleToast(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [scheduleToast]);

  const handleDragStartPill = (e: React.DragEvent, label: string) => {
    if (isReadOnly) return;
    setDraggingOrderNumber(label);
  };

  const handleDragEndPill = () => {
    setDraggingOrderNumber(null);
    setDragOverTarget(null);
  };

  const handleDropOrder = (targetDateStr: string, targetLine: 'Line 1' | 'Line 2' | 'Line 3') => {
    if (isReadOnly || !draggingOrderNumber) return;

    const labelToFind = draggingOrderNumber;
    const targetOrder = (rawOrders || []).find(
      o => o.orderNumber === labelToFind || o.id === labelToFind || toUpperCase(o.orderNumber) === labelToFind || toSentenceCase(o.orderNumber) === labelToFind || toSentenceCase(o.id) === labelToFind
    );

    if (!targetOrder) {
      setDraggingOrderNumber(null);
      return;
    }

    const currentLine = targetOrder.line || 'Line 2';
    if (targetOrder.dueDate === targetDateStr && currentLine === targetLine) {
      setDraggingOrderNumber(null);
      return;
    }

    const isCmt = isCmtOrder(targetOrder, modelLeadTimes, modelCatalogue);
    // Auto calculate cutting and sewing due dates based on the new FG date
    const { cuttingDueDate, sewingDueDate } = calculateStageDueDates(targetDateStr, offDays, ovtDays);

    const updatedOrder: ProductionOrder = {
      ...targetOrder,
      dueDate: targetDateStr,
      originalDueDate: targetDateStr,
      line: targetLine,
      cuttingDueDate: isCmt ? undefined : cuttingDueDate,
      ...(isCmt ? { actualCuttingStart: undefined } : {}),
      sewingDueDate,
      history: targetOrder.history || []
    };

    if (onUpdateOrder) {
      onUpdateOrder(updatedOrder);
    } else if (onSaveOrders && rawOrders) {
      const newOrders = rawOrders.map(o => o.id === targetOrder.id ? updatedOrder : o);
      onSaveOrders(newOrders);
    }

    setScheduleToast(
      isCmt
        ? `PO #${toUpperCase(targetOrder.orderNumber)} moved to ${targetDateStr} (${targetLine})! CMT (No Cutting), Sewing auto: ${sewingDueDate}`
        : `PO #${toUpperCase(targetOrder.orderNumber)} moved to ${targetDateStr} (${targetLine})! Cutting auto: ${cuttingDueDate}, Sewing auto: ${sewingDueDate}`
    );

    setDraggingOrderNumber(null);
    setDragOverTarget(null);
  };

  const allProcessedOrders = useMemo(() => {
    if (!rawOrders) return [];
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
      const actCutRaw = isCmt ? undefined : (o.actualCuttingStart || (getActualDateFromHistory(o, 'cutting') ?? undefined));
      const actSewRaw = o.actualSewingStart || (getActualDateFromHistory(o, 'sewing') ?? undefined);
      const actFGRaw = o.actualFGFinishDate || (getActualDateFromHistory(o, 'fg') ?? undefined);

      return {
        ...o,
        actualCuttingStart: (!isCmt && actCutRaw && !isBeforeCutting) ? actCutRaw : undefined,
        actualSewingStart: (actSewRaw && !isBeforeSewing) ? actSewRaw : undefined,
        actualFGFinishDate: (actFGRaw && !isBeforeFG) ? actFGRaw : undefined,
      };
    });
  }, [rawOrders, processes, modelLeadTimes, modelCatalogue]);

  const [buyerFilter, setBuyerFilter] = useState<string>(ALL_BUYERS_VALUE);
  const buyerOptions = useMemo(() => ({
    buyers: getUniqueBuyers(allProcessedOrders),
    includeNoBuyer: hasOrdersWithoutBuyer(allProcessedOrders),
  }), [allProcessedOrders]);

  const orders = useMemo(() => {
    if (buyerFilter === ALL_BUYERS_VALUE) return allProcessedOrders;
    return allProcessedOrders.filter(o => matchesBuyerFilter(o, buyerFilter));
  }, [allProcessedOrders, buyerFilter]);

  // Styling Config options
  const [accentColor, setAccentColor] = useState<AccentColor>('indigo');
  const [highlightTheme, setHighlightTheme] = useState<HighlightTheme>('vibrant-red');
  const [selectedStage, setSelectedStage] = useState<StageType>('fg');
  const [actualDisplayScope, setActualDisplayScope] = useState<ActualDisplayScope>(() => {
    try {
      const saved = localStorage.getItem('stylized_cal_actual_display_scope');
      if (saved === 'cross-month' || saved === 'this-month') return saved;
    } catch {}
    return 'cross-month';
  });

  const handleSetActualDisplayScope = (scope: ActualDisplayScope) => {
    setActualDisplayScope(scope);
    try {
      localStorage.setItem('stylized_cal_actual_display_scope', scope);
    } catch {}
  };

  const [scheduleViewMode, setScheduleViewMode] = useState<'table' | 'timeline'>(() => {
    try {
      const saved = localStorage.getItem('stylized_cal_view_mode');
      if (saved === 'table' || saved === 'timeline') return saved;
    } catch {}
    return 'table';
  });
  const handleSetScheduleViewMode = (mode: 'table' | 'timeline') => {
    setScheduleViewMode(mode);
    try {
      localStorage.setItem('stylized_cal_view_mode', mode);
    } catch {}
  };

  const [selectedPOForInfo, setSelectedPOForInfo] = useState<ProductionOrder | null>(null);
  const [hoveredPOColor, setHoveredPOColor] = useState<string | null>(null);
  const [selectedDetailColor, setSelectedDetailColor] = useState<string | null>(null);

  const handleBadgeClick = (label: string) => {
    const clickedOrder = orders.find(o => 
      o.orderNumber === label || 
      o.id === label || 
      toUpperCase(o.orderNumber) === label ||
      toSentenceCase(o.orderNumber) === label || 
      toSentenceCase(o.id) === label
    );
    if (clickedOrder) {
      setSelectedPOForInfo(clickedOrder);
      setHoveredPOColor(null);
      setSelectedDetailColor(null);
    }
  };

  const [reportTitle, setReportTitle] = useState('Production Plan vs Actual Timeline');
  const [reportSubtitle, setReportSubtitle] = useState('Tabular calendar comparing scheduled plans and actual stage completions');
  const [showSummaryStats, setShowSummaryStats] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('stylized_cal_show_summary_stats');
      if (saved !== null) return saved === 'true';
    } catch {}
    return false; // Hidden by default as requested
  });
  const handleToggleSummaryStats = (checked: boolean) => {
    setShowSummaryStats(checked);
    try {
      localStorage.setItem('stylized_cal_show_summary_stats', String(checked));
    } catch {}
  };
  const [showFootnotes, setShowFootnotes] = useState(true);
  const [showHolidays, setShowHolidays] = useState(true);
  const [showOccupancySummary, setShowOccupancySummary] = useState(false);

  // Filter state (interactive within report builder)
  const [monthFilter, setMonthFilter] = useState<string>(() => {
    if (selectedMonthFilter && selectedMonthFilter !== 'All') {
      return selectedMonthFilter;
    }
    return getDynamicFallbackMonth(rawOrders || []);
  });
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  type CalendarRangeMode = 'until-last-po' | 'strict-month' | 'full-month-extended';
  const [calendarRangeMode, setCalendarRangeMode] = useState<CalendarRangeMode>('until-last-po');
  const [hideCantDeliver, setHideCantDeliver] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('stylized_cal_hide_cant_deliver');
      if (saved !== null) return saved === 'true';
    } catch {}
    return false;
  });

  const handleSetHideCantDeliver = (val: boolean) => {
    setHideCantDeliver(val);
    try {
      localStorage.setItem('stylized_cal_hide_cant_deliver', String(val));
    } catch {}
  };
  const [exportSize, setExportSize] = useState<ExportSizeOption>(() => {
    try {
      const saved = localStorage.getItem('stylized_cal_export_size');
      if (saved === '16:9' || saved === 'standard') return saved;
    } catch {}
    return 'standard';
  });
  const handleSetExportSize = (size: ExportSizeOption) => {
    setExportSize(size);
    try {
      localStorage.setItem('stylized_cal_export_size', size);
    } catch {}
  };
  const [isFloatingPanelMinimized, setIsFloatingPanelMinimized] = useState(() => 
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    const handleResize = () => {
      // Ensure layout responsiveness without stale state closures
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const availableTags = useMemo(() => {
    return getAllAvailableModelTags(modelCatalogue, modelLeadTimes);
  }, [modelCatalogue, modelLeadTimes]);

  const filterTagOptions = useMemo(() => {
    return ['All', ...availableTags, '50%'];
  }, [availableTags]);

  const isAllTagsSelected = selectedTags.length === 0;
  const isTagSelected = (tagOpt: string) => {
    if (tagOpt === 'All') return isAllTagsSelected;
    return selectedTags.includes(tagOpt);
  };

  const handleTagClick = (tagOpt: string) => {
    if (tagOpt === 'All') {
      setSelectedTags([]);
      return;
    }

    let next: string[];
    if (selectedTags.includes(tagOpt)) {
      next = selectedTags.filter(t => t !== tagOpt);
    } else {
      next = [...selectedTags, tagOpt];
    }

    // When all available tags + 50% are selected, reset back to All Tags
    const allFilterables = [...availableTags, '50%'];
    const allSelected = allFilterables.length > 0 && allFilterables.every(t => next.includes(t));
    if (allSelected || next.length === 0) {
      setSelectedTags([]);
    } else {
      setSelectedTags(next);
    }
  };

  // Helper to match order against selected tags (OR condition)
  const matchesTagFilter = (order: ProductionOrder): boolean => {
    if (selectedTags.length === 0) return true;
    const tags = getEffectiveOrderTags(order, modelLeadTimes, modelCatalogue);
    const isFifty = isPartialFiftyPercentOrder(order, modelCatalogue);
    return selectedTags.some(sel => {
      if (sel === '50%') return isFifty;
      return tags.some(t => t.toLowerCase() === sel.toLowerCase());
    });
  };

  // Check if an order is scheduled in the selected month.
  // - FG stage: strictly by its Finish Goods due date.
  // - Cutting / Sewing stage, "Until PO" mode: strictly by FG due date. The calendar runs until the plan date of
  //   the last PO whose FG is in the selected month, so a PO whose FG is next month (e.g. cutting planned
  //   Nov 24-30 for a December FG) belongs to next month's calendar. If it was worked on early it only adds an
  //   actual pill here (cross-month) and stays out of this month's plan and KPIs.
  // - Cutting / Sewing stage, other range modes: by FG due date OR by the stage's own PLAN date.
  const isOrderInMonth = (o: ProductionOrder, targetMonth: string): boolean => {
    if (selectedStage === 'cutting' && isCmtOrder(o, modelLeadTimes, modelCatalogue)) return false;
    if (targetMonth === 'All') return true;
    if (o.dueDate && o.dueDate.substring(0, 7) === targetMonth) return true;
    if ((selectedStage === 'cutting' || selectedStage === 'sewing') && o.dueDate) {
      if (calendarRangeMode === 'until-last-po') return false;
      const st = calculateStageDueDates(o.dueDate, offDays, ovtDays);
      const planRaw = selectedStage === 'cutting'
        ? (o.cuttingDueDate || st.cuttingDueDate)
        : (o.sewingDueDate || st.sewingDueDate);
      return !!planRaw && planRaw.substring(0, 7) === targetMonth;
    }
    return false;
  };

  // Check if an order is classified as Can't Deliver / Missed / Delivered Next Month
  const isOrderCantDeliver = (o: ProductionOrder): boolean => {
    if (isCantDeliver(o) || o.isMissed || o.isDeliveredNextMonth) return true;
    const statusLower = (o.status || '').toLowerCase().trim();
    if (
      statusLower === "can't deliver" ||
      statusLower === "cant deliver" ||
      statusLower === "cannot deliver" ||
      statusLower.includes("can't deliver") ||
      statusLower.includes("cant deliver") ||
      statusLower.includes("cannot deliver") ||
      statusLower === "tidak dapat dikirim"
    ) {
      return true;
    }
    if (Array.isArray(o.tags)) {
      for (const t of o.tags) {
        const tl = (t || '').toLowerCase().trim();
        if (
          tl === "can't deliver" ||
          tl === "cant deliver" ||
          tl === "cannot deliver" ||
          tl.includes("can't deliver") ||
          tl.includes("cant deliver") ||
          tl.includes("cannot deliver")
        ) {
          return true;
        }
      }
    }
    if (selectedStage === 'fg' && o.dueDate) {
      const actFGRaw = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg');
      const actFG = actFGRaw ? actFGRaw.split('T')[0] : null;
      const planMonth = o.dueDate.substring(0, 7);
      if (actFG) {
        const actMonth = actFG.substring(0, 7);
        if (actFG > o.dueDate && actMonth > planMonth) return true;
      }
    }
    return false;
  };

  // Occupancy-only rule (same as DashboardSummary): Can't Deliver = isCantDeliver(o).
  // Moved to next month = isCantDeliver + isDeliveredNextMonth -> still occupies its FG due-date day.
  // NOTE: deliberately NOT using isOrderCantDeliver, so the report's own filters / cut-off logic stay untouched.
  const isOccupancyCantDeliver = (o: ProductionOrder): boolean => isCantDeliver(o);
  const isOccupancyMovedNextMonth = (o: ProductionOrder): boolean => isCantDeliver(o) && isDeliveredNextMonth(o);

  // Cutting/Sewing PO whose actual work happened AFTER the selected month (e.g. planned Sep 18, sewn Oct 19).
  // These are hidden from the calendar table and stats, and listed in the "Delayed Next Month" box instead.
  const isDoneAfterMonth = (o: ProductionOrder, targetMonth: string, stage: StageType): boolean => {
    if (stage === 'fg' || targetMonth === 'All') return false;
    const raw = stage === 'cutting' ? o.actualCuttingStart : o.actualSewingStart;
    const act = raw ? raw.split('T')[0] : null;
    return !!act && act.substring(0, 7) > targetMonth;
  };

  // Orders scoped by selected month first (so tag counts only count orders for the chosen month)
  const monthScopedOrders = useMemo(() => {
    let scoped = monthFilter === 'All' ? orders : orders.filter(o => isOrderInMonth(o, monthFilter));
    if (selectedStage === 'cutting') {
      scoped = scoped.filter(o => !isCmtOrder(o, modelLeadTimes, modelCatalogue));
    }
    if (hideCantDeliver) {
      scoped = scoped.filter(o => !isOrderCantDeliver(o));
    }
    return scoped;
  }, [orders, monthFilter, offDays, ovtDays, hideCantDeliver, selectedStage, modelLeadTimes, modelCatalogue, calendarRangeMode]);

  // POs (Cutting/Sewing) scheduled in the selected month (by FG due date) but actually done in a later month
  const delayedNextMonthList = useMemo(() => {
    if (monthFilter === 'All' || selectedStage === 'fg') return [];
    const list: { label: string; line: string; planDate: string; actDate: string }[] = [];
    orders.forEach(o => {
      if (selectedStage === 'cutting' && isCmtOrder(o, modelLeadTimes, modelCatalogue)) return;
      if (!matchesTagFilter(o)) return;
      if (hideCantDeliver && isOrderCantDeliver(o)) return;
      if (!isOrderInMonth(o, monthFilter)) return;
      if (!isDoneAfterMonth(o, monthFilter, selectedStage)) return;
      const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays);
      const planRaw = selectedStage === 'cutting'
        ? (o.cuttingDueDate || stages.cuttingDueDate)
        : (o.sewingDueDate || stages.sewingDueDate);
      const actRaw = selectedStage === 'cutting' ? o.actualCuttingStart : o.actualSewingStart;
      list.push({
        label: toUpperCase(o.orderNumber || o.id),
        line: o.line || 'Line 2',
        planDate: planRaw ? planRaw.split('T')[0] : '',
        actDate: actRaw ? actRaw.split('T')[0] : ''
      });
    });
    list.sort((a, b) => (a.planDate || '').localeCompare(b.planDate || ''));
    return list;
  }, [orders, monthFilter, selectedStage, offDays, ovtDays, selectedTags, modelLeadTimes, modelCatalogue, hideCantDeliver, calendarRangeMode]);

  // Tag counters for filter badges - filtered by month first
  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = { All: monthScopedOrders.length, '50%': 0 };
    availableTags.forEach(t => {
      counts[t] = 0;
    });
    monthScopedOrders.forEach(o => {
      const tags = getEffectiveOrderTags(o, modelLeadTimes, modelCatalogue);
      availableTags.forEach(t => {
        if (tags.some(ot => ot.toLowerCase() === t.toLowerCase())) {
          counts[t] = (counts[t] || 0) + 1;
        }
      });
      if (isPartialFiftyPercentOrder(o, modelCatalogue)) {
        counts['50%'] = (counts['50%'] || 0) + 1;
      }
    });
    return counts;
  }, [monthScopedOrders, availableTags, modelLeadTimes, modelCatalogue]);

  // Line workdays occupancy summary (Occupied, Empty with red highlight if > 0, Utilization Load %)
  // Based ONLY on the FG due date (cutting / sewing dates are not used).
  //   - normal order ....................................... occupies its FG due-date working day (counts 1)
  //   - Can't Deliver ...................................... counts 0
  //   - Can't Deliver but moved/delivered in a later month .. still occupies the day (counts 1)
  const occupancySummary = useMemo(() => {
    const emptySummary = {
      targetMonth: '',
      totalWorkingDays: 0,
      workingDates: [] as string[],
      line1Occupied: 0,
      line1Empty: 0,
      line1LoadPct: 0,
      line1OrdersCount: 0,
      line2Occupied: 0,
      line2Empty: 0,
      line2LoadPct: 0,
      line2OrdersCount: 0,
      line3Occupied: 0,
      line3Empty: 0,
      line3LoadPct: 0,
      line3OrdersCount: 0,
      hasLine3: false,
      totalSlots: 0,
      totalOccupied: 0,
      totalEmpty: 0,
      totalLoadPct: 0,
      movedNextMonthCount: 0,
      offCalendarOrders: [] as ProductionOrder[],
      unmappedOrders: [] as ProductionOrder[]
    };
    const targetMonth = monthFilter !== 'All' ? monthFilter : getDynamicFallbackMonth(orders);
    if (!targetMonth || !targetMonth.includes('-')) return emptySummary;

    const [year, monthNum] = targetMonth.split('-').map(Number);
    const daysInMonth = new Date(year, monthNum, 0).getDate();
    const workingDates: string[] = [];

    for (let d = 1; d <= daysInMonth; d++) {
      const dObj = new Date(year, monthNum - 1, d);
      if (isIndonesianBusinessDay(dObj, offDays, ovtDays)) {
        workingDates.push(formatLocalDate(dObj));
      }
    }
    const workingSet = new Set(workingDates);
    const totalWorkingDays = workingDates.length;

    const line1DatesSet = new Set<string>();
    const line2DatesSet = new Set<string>();
    const line3DatesSet = new Set<string>();
    let line1OrdersCount = 0;
    let line2OrdersCount = 0;
    let line3OrdersCount = 0;
    let hasAnyLine3Order = false;
    let movedNextMonthCount = 0;
    const offCalendarOrders: ProductionOrder[] = [];
    const unmappedOrders: ProductionOrder[] = [];

    orders.forEach(o => {
      const fgDate = (o.dueDate || '').split('T')[0];
      if (!fgDate || !fgDate.startsWith(targetMonth)) return;

      const key = getLineKey(o.line);
      if (key === 'line3') {
        hasAnyLine3Order = true;
      }

      const moved = isOccupancyMovedNextMonth(o);
      const cantDeliver = isOccupancyCantDeliver(o);
      // Can't Deliver counts 0, unless it was moved to a later month (still counts 1)
      if (cantDeliver && !moved) return;
      if (moved) movedNextMonthCount++;

      // Orders due on weekend / holiday / off day cannot fill a working day
      if (!workingSet.has(fgDate)) offCalendarOrders.push(o);

      if (key === 'other') {
        unmappedOrders.push(o);
        return;
      }
      if (key === 'line1') {
        if (!cantDeliver) line1OrdersCount++;
        if (workingSet.has(fgDate)) line1DatesSet.add(fgDate);
      } else if (key === 'line3') {
        if (!cantDeliver) line3OrdersCount++;
        if (workingSet.has(fgDate)) line3DatesSet.add(fgDate);
      } else {
        if (!cantDeliver) line2OrdersCount++;
        if (workingSet.has(fgDate)) line2DatesSet.add(fgDate);
      }
    });

    const line1Occupied = line1DatesSet.size;
    const line1Empty = Math.max(0, totalWorkingDays - line1Occupied);
    const line1LoadPct = totalWorkingDays > 0 ? Math.round((line1Occupied / totalWorkingDays) * 100) : 0;

    const line2Occupied = line2DatesSet.size;
    const line2Empty = Math.max(0, totalWorkingDays - line2Occupied);
    const line2LoadPct = totalWorkingDays > 0 ? Math.round((line2Occupied / totalWorkingDays) * 100) : 0;

    const line3Occupied = line3DatesSet.size;
    const line3Empty = Math.max(0, totalWorkingDays - line3Occupied);
    const line3LoadPct = totalWorkingDays > 0 ? Math.round((line3Occupied / totalWorkingDays) * 100) : 0;

    const hasLine3 = hasAnyLine3Order || line3Occupied > 0 || line3OrdersCount > 0;
    const activeLinesCount = hasLine3 ? 3 : 2;
    const totalSlots = totalWorkingDays * activeLinesCount;
    const totalOccupied = line1Occupied + line2Occupied + (hasLine3 ? line3Occupied : 0);
    const totalEmpty = line1Empty + line2Empty + (hasLine3 ? line3Empty : 0);
    const totalLoadPct = totalSlots > 0 ? Math.round((totalOccupied / totalSlots) * 100) : 0;

    return {
      targetMonth,
      totalWorkingDays,
      workingDates,
      line1Occupied,
      line1Empty,
      line1LoadPct,
      line1OrdersCount,
      line2Occupied,
      line2Empty,
      line2LoadPct,
      line2OrdersCount,
      line3Occupied,
      line3Empty,
      line3LoadPct,
      line3OrdersCount,
      hasLine3,
      totalSlots,
      totalOccupied,
      totalEmpty,
      totalLoadPct,
      movedNextMonthCount,
      offCalendarOrders,
      unmappedOrders
    };
  }, [orders, monthFilter, offDays, ovtDays]);

  // Only show Line 3 in Schedule when the selected month scope actually has Line 3 activity
  const hasLine3InMonth = useMemo(() => {
    if (occupancySummary.hasLine3) return true;
    return orders.some(o => {
      if (getLineKey(o.line) !== 'line3') return false;
      if (monthFilter === 'All') return true;
      if (o.dueDate && o.dueDate.substring(0, 7) === monthFilter) return true;
      if ((selectedStage === 'cutting' || selectedStage === 'sewing') && o.dueDate) {
        const st = calculateStageDueDates(o.dueDate, offDays, ovtDays);
        const planRaw = selectedStage === 'cutting'
          ? (o.cuttingDueDate || st.cuttingDueDate)
          : (o.sewingDueDate || st.sewingDueDate);
        if (planRaw && planRaw.substring(0, 7) === monthFilter) return true;
      }
      if (actualDisplayScope === 'cross-month') {
        const actRaw = selectedStage === 'cutting'
          ? (o.actualCuttingStart || getActualDateFromHistory(o, 'cutting'))
          : selectedStage === 'sewing'
            ? (o.actualSewingStart || getActualDateFromHistory(o, 'sewing'))
            : (o.actualFGFinishDate || getActualDateFromHistory(o, 'fg'));
        if (actRaw && actRaw.split('T')[0].substring(0, 7) === monthFilter) return true;
      }
      return false;
    });
  }, [orders, monthFilter, selectedStage, actualDisplayScope, offDays, ovtDays, occupancySummary.hasLine3]);

  // Footnote remarks
  const defaultRemarks = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const TODAY_STR = `${y}-${m}-${d}`;

    const cuttingToday: string[] = [];
    const sewingToday: string[] = [];
    const fgToday: string[] = [];

    orders.forEach(order => {
      if (!matchesTagFilter(order)) return;
      const isCmt = isCmtOrder(order, modelLeadTimes, modelCatalogue);
      const actCut = !isCmt && order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null;
      const actSew = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
      const actFG = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;

      const label = `${toUpperCase(order.orderNumber)} (${toUpperCase(order.styleCode) || 'No style'})`;

      if (actCut === TODAY_STR) {
        cuttingToday.push(label);
      }
      if (actSew === TODAY_STR) {
        sewingToday.push(label);
      }
      if (actFG === TODAY_STR) {
        fgToday.push(label);
      }
    });

    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const formattedToday = `${parseInt(d, 10)} ${monthNames[now.getMonth()]} ${y}`;
    
    let activityText = `Log Aktivitas Hari Ini (${formattedToday}):\n`;
    activityText += `• Masuk Cutting: ${cuttingToday.length > 0 ? cuttingToday.join(', ') : 'Tidak ada'}\n`;
    activityText += `• Masuk Sewing: ${sewingToday.length > 0 ? sewingToday.join(', ') : 'Tidak ada'}\n`;
    activityText += `• Selesai FG: ${fgToday.length > 0 ? fgToday.join(', ') : 'Tidak ada'}`;

    return `1. Cutting Date berdasarkan terbitnya tiket cutting\n2. Sewing Date berdasarkan input d Janet\n3. FG Date berdasarkan terbitnya laporan pengiriman gudang\n\n${activityText}`;
  }, [orders]);

  const [remarks, setRemarks] = useState('');

  const [isExporting, setIsExporting] = useState(false);
  const [exportType, setExportType] = useState<'PDF' | 'JPG' | null>(null);

  const prevIsOpenRef = useRef(false);
  const selectedMonthFilterRef = useRef(selectedMonthFilter);
  selectedMonthFilterRef.current = selectedMonthFilter;
  const rawOrdersRef = useRef(rawOrders);
  rawOrdersRef.current = rawOrders;
  const defaultRemarksRef = useRef(defaultRemarks);
  defaultRemarksRef.current = defaultRemarks;

  const handleMonthChange = (newMonth: string) => {
    setMonthFilter(newMonth);
    onMonthFilterChange?.(newMonth);
  };

  // Synchronize initial filters ONLY on the initial open transition (isOpening).
  // Once a user picks a month inside this report, it must stay picked regardless of what Kanban's filter does elsewhere.
  useEffect(() => {
    const isOpening = isOpen && !prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;

    if (isOpening) {
      const initialMonth = selectedMonthFilterRef.current;
      if (initialMonth && initialMonth !== 'All') {
        setMonthFilter(initialMonth);
      } else {
        setMonthFilter(getDynamicFallbackMonth(rawOrdersRef.current || []));
      }

      setRemarks(prev => (prev ? prev : defaultRemarksRef.current));
    }
  }, [isOpen]);

  // Handle active calendar Month date calculations based on monthFilter (YYYY-MM format)
  const currentCalendarDate = useMemo(() => {
    if (monthFilter === 'All') {
      const fallback = getDynamicFallbackMonth(orders);
      const [fYear, fMonth] = fallback.split('-');
      return new Date(Number(fYear), Number(fMonth) - 1, 1);
    }
    const [year, month] = monthFilter.split('-');
    return new Date(Number(year), Number(month) - 1, 1);
  }, [monthFilter, orders]);

  const year = currentCalendarDate.getFullYear();
  const month = currentCalendarDate.getMonth();

  const formatMonthYearLocal = (yearMonthStr: string): string => {
    if (yearMonthStr === 'All') return 'All Months';
    const parts = yearMonthStr.split('-');
    const y = parts[0];
    const m = parts[1];
    if (!y || !m) return yearMonthStr;
    const date = new Date(Number(y), Number(m) - 1, 1);
    return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  };

  // Generate calendar days sequence dynamically based on the orders in scope for the selected month.
  // The scope goes from the earliest plan/actual cutting date of any in-scope order to its plan finish good (dueDate).
  const cells = useMemo(() => {
    const targetOrders = orders.filter(o => {
      if (selectedStage === 'cutting' && isCmtOrder(o, modelLeadTimes, modelCatalogue)) return false;
      if (!matchesTagFilter(o)) return false;
      if (hideCantDeliver && isOrderCantDeliver(o)) return false;
      if (monthFilter === 'All') return true;
      return isOrderInMonth(o, monthFilter);
    });

    if (targetOrders.length === 0) {
      // Fallback to traditional full-month grid sequence if no orders fall in the chosen month
      const list: { date: Date; dateStr: string; isCurrentMonth: boolean }[] = [];
      const firstDay = new Date(year, month, 1);
      const startDayOfWeek = (firstDay.getDay() + 6) % 7; // Monday-based
      const daysInMonth = new Date(year, month + 1, 0).getDate();

      const prevMonthDate = new Date(year, month, 0);
      const prevMonthDays = prevMonthDate.getDate();
      for (let i = startDayOfWeek - 1; i >= 0; i--) {
        const d = new Date(year, month - 1, prevMonthDays - i);
        list.push({
          date: d,
          dateStr: formatLocalDate(d),
          isCurrentMonth: false,
        });
      }

      for (let d = 1; d <= daysInMonth; d++) {
        const dObj = new Date(year, month, d);
        list.push({
          date: dObj,
          dateStr: formatLocalDate(dObj),
          isCurrentMonth: true,
        });
      }

      const totalCells = Math.ceil(list.length / 7) * 7;
      const nextPadding = totalCells - list.length;
      for (let d = 1; d <= nextPadding; d++) {
        const dObj = new Date(year, month + 1, d);
        list.push({
          date: dObj,
          dateStr: formatLocalDate(dObj),
          isCurrentMonth: false,
        });
      }
      return list;
    }

    // Determine the earliest start date and latest end date of the orders of the selected month
    let minTime = Infinity;
    let maxTime = -Infinity;

    const monthEndStr = formatLocalDate(new Date(year, month + 1, 0));

    targetOrders.forEach(o => {
      const { startDate, endDate } = getOrderLifecycleRange(o, offDays, ovtDays, selectedStage, isCmtOrder(o, modelLeadTimes, modelCatalogue));
      if (startDate) {
        const t = parseLocalDate(startDate).getTime();
        if (t < minTime) minTime = t;
      }

      // "Until PO": a delivery done after the selected month (e.g. FG due Sep, delivered Oct)
      // must not stretch the calendar into the next month. The PO stays on its planned day,
      // flagged "Delivered Next Month", and is excluded from the KPIs as before.
      let effectiveEndDate = endDate;

      // Cutting / Sewing "Until PO": end on the last PLANNED date of the month's POs. A PO cut or
      // sewn after its plan (e.g. planned the 21st, done the 27th) no longer stretches the
      // calendar; it is listed in the "after plan" box under the calendar instead.
      if (
        calendarRangeMode === 'until-last-po' &&
        monthFilter !== 'All' &&
        (selectedStage === 'cutting' || selectedStage === 'sewing')
      ) {
        const planStagesB = calculateStageDueDates(o.dueDate, offDays, ovtDays);
        const planRawB = selectedStage === 'sewing'
          ? (o.sewingDueDate || planStagesB.sewingDueDate)
          : (o.cuttingDueDate || planStagesB.cuttingDueDate);
        const planDayB = planRawB ? planRawB.split('T')[0] : '';
        if (planDayB) effectiveEndDate = planDayB;
      }

      if (
        calendarRangeMode === 'until-last-po' &&
        monthFilter !== 'All' &&
        effectiveEndDate &&
        effectiveEndDate.substring(0, 10) > monthEndStr
      ) {
        const planStages = calculateStageDueDates(o.dueDate, offDays, ovtDays);
        const planRaw = selectedStage === 'fg'
          ? o.dueDate
          : selectedStage === 'sewing'
            ? (o.sewingDueDate || planStages.sewingDueDate)
            : (o.cuttingDueDate || planStages.cuttingDueDate);
        const planOnly = planRaw ? planRaw.split('T')[0] : '';
        effectiveEndDate = (planOnly && planOnly <= monthEndStr) ? planOnly : monthEndStr;
      }

      if (effectiveEndDate) {
        const t = parseLocalDate(effectiveEndDate).getTime();
        if (t > maxTime) maxTime = t;
      }
    });

    // Safeguard and ensure the range covers at least the full calendar month
    const monthStart = new Date(year, month, 1).getTime();
    const monthEnd = new Date(year, month + 1, 0).getTime();

    if (calendarRangeMode === 'strict-month') {
      minTime = monthStart;
      maxTime = monthEnd;
    } else if (calendarRangeMode === 'until-last-po') {
      if (minTime === Infinity || minTime > monthStart) {
        minTime = monthStart;
      }
      // End on the last plan/actual date of the POs in scope (do NOT pad to the end of the month)
      if (maxTime === -Infinity) {
        maxTime = monthEnd;
      }
      // Hard stop for every stage (cutting, sewing, FG): "Until PO" for a month never runs past
      // the last day of that month. Anything done later is listed as delayed / delivered next month.
      if (monthFilter !== 'All' && maxTime > monthEnd) {
        maxTime = monthEnd;
      }
      // Ends right on the day of the last PO milestone (e.g. QamYar's completion date in early August) without padding to the end of August
    } else {
      // 'full-month-extended'
      if (minTime === Infinity || minTime > monthStart) {
        minTime = monthStart;
      }
      if (maxTime === -Infinity || maxTime < monthEnd) {
        maxTime = monthEnd;
      }

      // Ensure maxTime reaches the last day of the ending month
      const maxDateObj = new Date(maxTime);
      const endOfMonthForMax = new Date(maxDateObj.getFullYear(), maxDateObj.getMonth() + 1, 0).getTime();
      if (maxTime < endOfMonthForMax) {
        maxTime = endOfMonthForMax;
      }
    }

    const list: { date: Date; dateStr: string; isCurrentMonth: boolean }[] = [];
    const current = new Date(minTime);
    const end = new Date(maxTime);

    let loops = 0;
    while (current <= end && loops < 250) {
      const dObj = new Date(current);
      const dateStr = formatLocalDate(dObj);
      list.push({
        date: dObj,
        dateStr,
        isCurrentMonth: dateStr.substring(0, 7) === monthFilter
      });
      current.setDate(current.getDate() + 1);
      loops++;
    }

    return list;
  }, [orders, monthFilter, offDays, ovtDays, year, month, selectedStage, calendarRangeMode, selectedTags, hideCantDeliver, modelLeadTimes, modelCatalogue]);

  const splitCells = useMemo(() => {
    const mid = Math.ceil(cells.length / 2);
    return {
      left: cells.slice(0, mid),
      right: cells.slice(mid)
    };
  }, [cells]);

  // Orders matching the active Schedule filters (kept in sync with table dayDetails scope)
  const timelineOrders = useMemo(() => {
    const cellDates = new Set(cells.map(c => c.dateStr));
    return orders.filter(o => {
      if (selectedStage === 'cutting' && isCmtOrder(o, modelLeadTimes, modelCatalogue)) return false;
      if (!matchesTagFilter(o)) return false;
      if (hideCantDeliver && isOrderCantDeliver(o)) return false;
      if (monthFilter === 'All') return true;
      if (isOrderInMonth(o, monthFilter)) return true;

      if (actualDisplayScope === 'cross-month') {
        let actRaw: string | undefined | null = null;
        if (selectedStage === 'cutting') {
          actRaw = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
        } else if (selectedStage === 'sewing') {
          actRaw = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
        } else {
          actRaw = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg');
        }
        if (actRaw) {
          const actDateStr = actRaw.split('T')[0];
          if (actDateStr && (cellDates.has(actDateStr) || actDateStr.substring(0, 7) === monthFilter)) {
            return true;
          }
        }
      }

      return false;
    });
  }, [orders, cells, monthFilter, selectedStage, actualDisplayScope, selectedTags, hideCantDeliver, modelLeadTimes, modelCatalogue, offDays, ovtDays, calendarRangeMode]);

  // Cutting/Sewing POs of the selected month whose actual date is AFTER the last day shown
  // (e.g. planned the 21st, cut the 27th while "Until PO" ends on the last planned day).
  // POs done in a later month are listed in the "Delayed Next Month" box instead.
  const lateAfterPlanList = useMemo(() => {
    if (monthFilter === 'All' || selectedStage === 'fg' || cells.length === 0) return [];
    const lastShown = cells[cells.length - 1].dateStr;
    const list: { label: string; line: string; planDate: string; actDate: string; daysLate: number }[] = [];
    orders.forEach(o => {
      if (selectedStage === 'cutting' && isCmtOrder(o, modelLeadTimes, modelCatalogue)) return;
      if (!matchesTagFilter(o)) return;
      if (hideCantDeliver && isOrderCantDeliver(o)) return;
      if (!isOrderInMonth(o, monthFilter)) return;
      if (!isDoneAfterMonth(o, monthFilter, selectedStage)) return;
      const actRaw = selectedStage === 'cutting' ? o.actualCuttingStart : o.actualSewingStart;
      const act = actRaw ? actRaw.split('T')[0] : '';
      if (!act || act <= lastShown) return;
      const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays);
      const planRaw = selectedStage === 'cutting'
        ? (o.cuttingDueDate || stages.cuttingDueDate)
        : (o.sewingDueDate || stages.sewingDueDate);
      const plan = planRaw ? planRaw.split('T')[0] : '';
      let daysLate = 0;
      try {
        if (plan) daysLate = Math.round((parseLocalDate(act).getTime() - parseLocalDate(plan).getTime()) / 86400000);
      } catch {}
      list.push({
        label: toUpperCase(o.orderNumber || o.id),
        line: o.line || 'Line 2',
        planDate: plan,
        actDate: act,
        daysLate
      });
    });
    list.sort((a, b) => a.actDate.localeCompare(b.actDate));
    return list;
  }, [orders, cells, monthFilter, selectedStage, offDays, ovtDays, selectedTags, modelLeadTimes, modelCatalogue, hideCantDeliver, calendarRangeMode]);

  // Map day names to 3-letter Indonesian abbreviations: Min, Sen, Sel, Rab, Kam, Jum, Sab
  const getIndonesianDayName = (date: Date): string => {
    const dayIndex = date.getDay();
    switch (dayIndex) {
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

  // Aggregate style plans and completions by Date and Line using Order ID as label with stage-advancement status
  const dayDetails = useMemo(() => {
    const map: Record<string, {
      line1Planned: { label: string; moved: boolean; hasActual: boolean; orderStatus?: string; isUnplanned?: boolean; isMissed?: boolean; missedReason?: string }[];
      line1Actual: { label: string; moved: boolean; hasActual: boolean; orderStatus?: string; isUnplanned?: boolean; isMissed?: boolean; missedReason?: string; isCrossMonthActual?: boolean; plannedMonth?: string }[];
      line2Planned: { label: string; moved: boolean; hasActual: boolean; orderStatus?: string; isUnplanned?: boolean; isMissed?: boolean; missedReason?: string }[];
      line2Actual: { label: string; moved: boolean; hasActual: boolean; orderStatus?: string; isUnplanned?: boolean; isMissed?: boolean; missedReason?: string; isCrossMonthActual?: boolean; plannedMonth?: string }[];
      line3Planned: { label: string; moved: boolean; hasActual: boolean; orderStatus?: string; isUnplanned?: boolean; isMissed?: boolean; missedReason?: string }[];
      line3Actual: { label: string; moved: boolean; hasActual: boolean; orderStatus?: string; isUnplanned?: boolean; isMissed?: boolean; missedReason?: string; isCrossMonthActual?: boolean; plannedMonth?: string }[];
    }> = {};

    cells.forEach(({ dateStr }) => {
      map[dateStr] = {
        line1Planned: [],
        line1Actual: [],
        line2Planned: [],
        line2Actual: [],
        line3Planned: [],
        line3Actual: []
      };
    });

    // Filter orders according to selected month & actualDisplayScope
    const targetOrders = orders.filter(o => {
      if (selectedStage === 'cutting' && isCmtOrder(o, modelLeadTimes, modelCatalogue)) return false;
      if (!matchesTagFilter(o)) return false;
      if (hideCantDeliver && isOrderCantDeliver(o)) return false;
      // NOTE: POs actually done AFTER this month are kept: they stay on their PLAN day (amber "Delayed Next Month" pill)
      if (monthFilter === 'All') return true;

      // 1. Orders scheduled/due in the selected month
      const isPlannedInMonth = isOrderInMonth(o, monthFilter);
      if (isPlannedInMonth) return true;

      // 2. Cross-month mode: also include any order that has an actual completion date in this calendar
      if (actualDisplayScope === 'cross-month') {
        let actRaw: string | undefined | null = null;
        if (selectedStage === 'cutting') {
          actRaw = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
        } else if (selectedStage === 'sewing') {
          actRaw = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
        } else {
          actRaw = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg');
        }
        if (actRaw) {
          const actDateStr = actRaw.split('T')[0];
          if (actDateStr && (map[actDateStr] !== undefined || actDateStr.substring(0, 7) === monthFilter)) {
            return true;
          }
        }
      }

      return false;
    });

    targetOrders.forEach(order => {
      const orderLine = order.line || 'Line 2';
      const stages = calculateStageDueDates(order.dueDate, offDays, ovtDays);
      
      let planDate: string | undefined;
      let actDate: string | null = null;
      
      if (selectedStage === 'cutting') {
        planDate = order.cuttingDueDate || stages.cuttingDueDate;
        const actRaw = order.actualCuttingStart || getActualDateFromHistory(order, 'cutting');
        actDate = actRaw ? actRaw.split('T')[0] : null;
      } else if (selectedStage === 'sewing') {
        planDate = order.sewingDueDate || stages.sewingDueDate;
        const actRaw = order.actualSewingStart || getActualDateFromHistory(order, 'sewing');
        actDate = actRaw ? actRaw.split('T')[0] : null;
      } else {
        // fg
        planDate = order.dueDate;
        const actRaw = order.actualFGFinishDate || getActualDateFromHistory(order, 'fg');
        actDate = actRaw ? actRaw.split('T')[0] : null;
      }

      // Check if order has moved to next stages
      const movedToSew = !!order.actualSewingStart || !!order.actualFGFinishDate || order.status === 'Sewing' || order.status === 'Finish Good' || order.status.toLowerCase().includes('sew') || order.status.toLowerCase().includes('fg') || order.status.toLowerCase().includes('finish');
      const movedToFG = !!order.actualFGFinishDate || order.status === 'Finish Good' || order.status.toLowerCase().includes('fg') || order.status.toLowerCase().includes('finish');
      
      const moved = selectedStage === 'cutting' ? movedToSew : (selectedStage === 'sewing' ? movedToFG : false);

      // Check if order already has an actual record for the current stage
      const actCutRaw = order.actualCuttingStart || getActualDateFromHistory(order, 'cutting');
      const actSewRaw = order.actualSewingStart || getActualDateFromHistory(order, 'sewing');
      const actFGRaw = order.actualFGFinishDate || getActualDateFromHistory(order, 'fg');

      const hasActual = selectedStage === 'cutting'
        ? !!actCutRaw
        : (selectedStage === 'sewing'
          ? !!actSewRaw
          : !!actFGRaw);

      // Determine isMissed
      let isMissedForReport = isCantDeliver(order) || !!order.isMissed || !!order.isDeliveredNextMonth;

      // RULE FOR FG: Late and Missed are different.
      // Missed means did not deliver that month.
      // Late delivery within the same month is NOT missed; delivery in a subsequent month (or not delivered past that month) IS missed.
      if (selectedStage === 'fg') {
        const planFG = order.dueDate;
        const actFG = actFGRaw ? actFGRaw.split('T')[0] : null;

        if (isCantDeliver(order) || order.isMissed || order.isDeliveredNextMonth) {
          isMissedForReport = true;
        } else if (planFG && actFG) {
          const planMonth = planFG.substring(0, 7);
          const actMonth = actFG.substring(0, 7);
          if (actFG > planFG && actMonth > planMonth) {
            isMissedForReport = true;
          } else {
            isMissedForReport = false;
          }
        }
      }

      // Cutting/Sewing done in a later month than the selected one -> flag on its plan day
      const doneAfterThisMonth = isDoneAfterMonth(order, monthFilter, selectedStage);
      if (doneAfterThisMonth) isMissedForReport = true;

      const missedReason = doneAfterThisMonth
        ? 'Delayed Next Month'
        : isMissedForReport
        ? (order.missedReason && order.missedReason !== 'Late' 
            ? order.missedReason 
            : (order.isDeliveredNextMonth || isDeliveredNextMonth(order) || (actFGRaw && actFGRaw.split('T')[0] > (order.dueDate || ''))
                ? 'Delivered Next Month'
                : 'Cannot Deliver'))
        : undefined;

      // Display the Order ID as the label
      const label = toUpperCase(order.orderNumber || order.id);

      // Unplanned rules apply ONLY to FG (Finish Good), not to Cutting or Sewing
      const isUnplannedForReport = selectedStage === 'fg' ? !!order.isUnplanned : false;

      const isCrossMonthActual = Boolean(
        order.dueDate && 
        monthFilter !== 'All' && 
        !isOrderInMonth(order, monthFilter)
      );
      const plannedMonth = order.dueDate ? order.dueDate.substring(0, 7) : undefined;
      // Cross-month actuals (POs scheduled in another month) only add actual pills, never plan pills
      const isScheduledInMonth = monthFilter === 'All' || isOrderInMonth(order, monthFilter);

      const lineKey = getLineKey(orderLine);

      if (lineKey === 'line1') {
        if (isScheduledInMonth && planDate && map[planDate]) {
          map[planDate].line1Planned.push({ 
            label, 
            moved, 
            hasActual, 
            orderStatus: order.status,
            isUnplanned: isUnplannedForReport,
            isMissed: isMissedForReport,
            missedReason
          });
        }
        if (actDate && map[actDate]) {
          map[actDate].line1Actual.push({ 
            label, 
            moved, 
            hasActual, 
            orderStatus: order.status,
            isUnplanned: isUnplannedForReport,
            isMissed: isMissedForReport,
            missedReason,
            isCrossMonthActual,
            plannedMonth
          });
        }
      } else if (lineKey === 'line3') {
        if (isScheduledInMonth && planDate && map[planDate]) {
          map[planDate].line3Planned.push({ 
            label, 
            moved, 
            hasActual, 
            orderStatus: order.status,
            isUnplanned: isUnplannedForReport,
            isMissed: isMissedForReport,
            missedReason
          });
        }
        if (actDate && map[actDate]) {
          map[actDate].line3Actual.push({ 
            label, 
            moved, 
            hasActual, 
            orderStatus: order.status,
            isUnplanned: isUnplannedForReport,
            isMissed: isMissedForReport,
            missedReason,
            isCrossMonthActual,
            plannedMonth
          });
        }
      } else {
        // Line 2
        if (isScheduledInMonth && planDate && map[planDate]) {
          map[planDate].line2Planned.push({ 
            label, 
            moved, 
            hasActual, 
            orderStatus: order.status,
            isUnplanned: isUnplannedForReport,
            isMissed: isMissedForReport,
            missedReason
          });
        }
        if (actDate && map[actDate]) {
          map[actDate].line2Actual.push({ 
            label, 
            moved, 
            hasActual, 
            orderStatus: order.status,
            isUnplanned: isUnplannedForReport,
            isMissed: isMissedForReport,
            missedReason,
            isCrossMonthActual,
            plannedMonth
          });
        }
      }
    });

    return map;
  }, [cells, orders, monthFilter, selectedStage, actualDisplayScope, offDays, ovtDays, selectedTags, modelLeadTimes, modelCatalogue, hideCantDeliver, calendarRangeMode]);

  // Compile active months list from orders
  const availableMonths = useMemo(() => {
    if (availableMonthsProp && availableMonthsProp.length > 0) {
      return availableMonthsProp;
    }
    const monthsSet = new Set<string>();
    orders.forEach(o => {
      const dateStr = o.dueDate;
      if (dateStr && dateStr.length >= 7) {
        monthsSet.add(dateStr.substring(0, 7));
      }
    });
    return Array.from(monthsSet).sort();
  }, [orders, availableMonthsProp]);

  // Color theme mapper
  const getThemeStyles = (color: AccentColor) => {
    const maps = {
      indigo: {
        primary: 'text-indigo-600',
        bg: 'bg-indigo-600 hover:bg-indigo-750',
        badge: 'bg-indigo-50 text-indigo-700 border-indigo-150',
        border: 'border-indigo-500',
        gradient: 'from-indigo-550 to-violet-600',
        accentText: 'text-indigo-650'
      },
      emerald: {
        primary: 'text-emerald-600',
        bg: 'bg-emerald-600 hover:bg-emerald-750',
        badge: 'bg-emerald-50 text-emerald-700 border-emerald-150',
        border: 'border-emerald-500',
        gradient: 'from-emerald-550 to-teal-600',
        accentText: 'text-emerald-650'
      },
      rose: {
        primary: 'text-rose-600',
        bg: 'bg-rose-600 hover:bg-rose-750',
        badge: 'bg-rose-50 text-rose-700 border-rose-150',
        border: 'border-rose-500',
        gradient: 'from-rose-550 to-orange-600',
        accentText: 'text-rose-650'
      },
      amber: {
        primary: 'text-amber-600',
        bg: 'bg-amber-600 hover:bg-amber-750',
        badge: 'bg-amber-50 text-amber-700 border-amber-150',
        border: 'border-amber-500',
        gradient: 'from-amber-550 to-yellow-600',
        accentText: 'text-amber-650'
      },
      slate: {
        primary: 'text-slate-700',
        bg: 'bg-slate-700 hover:bg-slate-800',
        badge: 'bg-slate-50 text-slate-700 border-slate-200',
        border: 'border-slate-500',
        gradient: 'from-slate-600 to-slate-800',
        accentText: 'text-slate-700'
      },
      violet: {
        primary: 'text-violet-600',
        bg: 'bg-violet-600 hover:bg-violet-750',
        badge: 'bg-violet-50 text-violet-700 border-violet-150',
        border: 'border-violet-500',
        gradient: 'from-violet-550 to-fuchsia-600',
        accentText: 'text-violet-650'
      }
    };
    return maps[color];
  };

  // Helper to format YYYY-MM-DD to a beautiful friendly format like "3 Jul 2026"
  const formatFriendlyDateStr = (dateStr: string): string => {
    try {
      const parts = dateStr.split('-');
      if (parts.length !== 3) return dateStr;
      const day = parseInt(parts[2], 10);
      const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const monthIndex = parseInt(parts[1], 10) - 1;
      const year = parts[0];
      if (monthIndex >= 0 && monthIndex < 12) {
        return `${day} ${monthNames[monthIndex]} ${year}`;
      }
    } catch (e) {}
    return dateStr;
  };

  const theme = getThemeStyles(accentColor);

  const handleHoverPill = (orderLabel: string, sourceType: 'plan' | 'actual') => {
    setHoveredOrderNumber(orderLabel);
    setHoveredPillMeta({ orderNumber: orderLabel, sourceType });
  };

  const handleLeavePill = () => {
    setHoveredOrderNumber(null);
    setHoveredPillMeta(null);
  };

  // Resolve counterpart plan/actual metadata for a hovered pill in the calendar table
  const getCalendarCounterpartInfo = (
    orderLabel: string,
    sourceType: 'plan' | 'actual'
  ) => {
    const order = orders.find(
      (o) =>
        toUpperCase(o.orderNumber || o.id) === orderLabel ||
        o.orderNumber === orderLabel ||
        o.id === orderLabel
    );
    if (!order) return null;

    const stages = calculateStageDueDates(order.dueDate, offDays, ovtDays);
    let planDate: string | null = null;
    let actDate: string | null = null;

    if (selectedStage === 'cutting') {
      planDate = order.cuttingDueDate ? order.cuttingDueDate.split('T')[0] : (stages.cuttingDueDate || null);
      const actRaw = order.actualCuttingStart || getActualDateFromHistory(order, 'cutting');
      actDate = actRaw ? actRaw.split('T')[0] : null;
    } else if (selectedStage === 'sewing') {
      planDate = order.sewingDueDate ? order.sewingDueDate.split('T')[0] : (stages.sewingDueDate || null);
      const actRaw = order.actualSewingStart || getActualDateFromHistory(order, 'sewing');
      actDate = actRaw ? actRaw.split('T')[0] : null;
    } else {
      planDate = order.dueDate ? order.dueDate.split('T')[0] : null;
      const actRaw = order.actualFGFinishDate || getActualDateFromHistory(order, 'fg');
      actDate = actRaw ? actRaw.split('T')[0] : null;
    }

    if (sourceType === 'plan') {
      if (actDate) {
        return {
          label: 'Actual Output',
          dateStr: formatFriendlyDateStr(actDate),
          icon: '📍',
        };
      }
      if (isCantDeliver(order) || order.isMissed) {
        return {
          label: 'Actual Output',
          dateStr: 'Missed',
          extra: order.missedReason || 'Cannot deliver',
          icon: '⚠️',
        };
      }
      return {
        label: 'Actual Output',
        dateStr: 'In Progress',
        extra: 'Not yet completed',
        icon: '⏳',
      };
    }

    if ((selectedStage === 'fg' && order.isUnplanned) || !planDate) {
      return {
        label: 'Planned Date',
        dateStr: 'Unplanned Order',
        extra: 'No scheduled plan date',
        icon: '✨',
      };
    }
    return {
      label: 'Planned Date',
      dateStr: formatFriendlyDateStr(planDate),
      icon: '📅',
    };
  };

  // Track exact DOM positions for connecting line between Plan and Actual pills on hover
  useEffect(() => {
    if (!hoveredPillMeta || draggingOrderNumber) {
      setConnectionLineCoords(null);
      setHoveredPillTooltip(null);
      return;
    }

    const { orderNumber, sourceType } = hoveredPillMeta;
    const container = calendarTableContainerRef.current;
    if (!container) return;

    const updatePosition = () => {
      const containerRect = container.getBoundingClientRect();
      const pills = container.querySelectorAll<HTMLElement>('[data-order-number]');
      let sourceEl: HTMLElement | null = null;
      let counterpartEl: HTMLElement | null = null;
      const counterpartType = sourceType === 'plan' ? 'actual' : 'plan';

      pills.forEach((el) => {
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
      const info = getCalendarCounterpartInfo(orderNumber, sourceType);

      if (counterpartEl) {
        const counterpartRect = counterpartEl.getBoundingClientRect();
        const verticalDist = Math.abs(sourceRect.top - counterpartRect.top);
        const isTooFar = verticalDist > 550;

        // Connect nearest horizontal edges (supports Plan->Actual left-to-right & swapped edge cases)
        let x1: number;
        let x2: number;
        const y1 = sourceRect.top - containerRect.top + sourceRect.height / 2;
        const y2 = counterpartRect.top - containerRect.top + counterpartRect.height / 2;

        if (sourceRect.right <= counterpartRect.left + 2) {
          x1 = sourceRect.right - containerRect.left;
          x2 = counterpartRect.left - containerRect.left;
        } else if (counterpartRect.right <= sourceRect.left + 2) {
          x1 = sourceRect.left - containerRect.left;
          x2 = counterpartRect.right - containerRect.left;
        } else {
          x1 = sourceCenterX;
          x2 = counterpartRect.left - containerRect.left + counterpartRect.width / 2;
        }

        setConnectionLineCoords({
          x1,
          y1,
          x2,
          y2,
          sourceIsPlan: sourceType === 'plan',
        });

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
            y: sourceTop,
          });
        } else {
          setHoveredPillTooltip(null);
        }
      } else {
        setConnectionLineCoords(null);
        if (info) {
          setHoveredPillTooltip({
            orderNumber,
            sourceType,
            label: info.label,
            dateStr: info.dateStr,
            extra: info.extra || 'Outside current calendar view',
            icon: info.icon,
            x: sourceCenterX,
            y: sourceTop,
          });
        }
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    container.addEventListener('scroll', updatePosition);

    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      container.removeEventListener('scroll', updatePosition);
    };
  }, [hoveredPillMeta, draggingOrderNumber, orders, selectedStage, monthFilter, actualDisplayScope, offDays, ovtDays]);

  // Aggregate stats for all orders in scope (selected by monthFilter based on final FG due date) up to today
  const monthStats = useMemo(() => {
    // Get actual today dynamically, formatting as YYYY-MM-DD
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const TODAY_STR = `${y}-${m}-${d}`;

    // Filter orders by monthFilter and tagFilter based on o.dueDate and actualDisplayScope
    const filteredOrders = orders.filter(o => {
      if (selectedStage === 'cutting' && isCmtOrder(o, modelLeadTimes, modelCatalogue)) return false;
      if (!matchesTagFilter(o)) return false;
      if (hideCantDeliver && isOrderCantDeliver(o)) return false;
      if (monthFilter === 'All') return true;
      const isPlannedInMonth = isOrderInMonth(o, monthFilter);
      if (isPlannedInMonth) return true;

      if (actualDisplayScope === 'cross-month') {
        let actRaw: string | undefined | null = null;
        if (selectedStage === 'cutting') {
          actRaw = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
        } else if (selectedStage === 'sewing') {
          actRaw = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
        } else {
          actRaw = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg');
        }
        if (actRaw) {
          const actDateStr = actRaw.split('T')[0];
          if (actDateStr && actDateStr.substring(0, 7) === monthFilter) {
            return true;
          }
        }
      }

      return false;
    });

    // Check if there are any planned dates in the past or today for this selected month/filter
    const hasPastOrTodayPlans = filteredOrders.some(order => {
      const stages = calculateStageDueDates(order.dueDate, offDays, ovtDays);
      let planDate: string | undefined;
      if (selectedStage === 'cutting') {
        planDate = order.cuttingDueDate || stages.cuttingDueDate;
      } else if (selectedStage === 'sewing') {
        planDate = order.sewingDueDate || stages.sewingDueDate;
      } else {
        planDate = order.dueDate;
      }
      return planDate && planDate <= TODAY_STR;
    });

    let totalPlanned = 0;
    let totalActual = 0;
    let line1Planned = 0;
    let line1Actual = 0;
    let line2Planned = 0;
    let line2Actual = 0;
    let line3Planned = 0;
    let line3Actual = 0;

    filteredOrders.forEach(order => {
      const isNextMonthPull = Boolean(order.isDeliveredNextMonth) || 
        isDeliveredNextMonth(order) || 
        (typeof order.missedReason === 'string' && order.missedReason.toLowerCase().includes('next month'));
      if (isNextMonthPull || isCantDeliver(order) || order.isMissed) {
        return;
      }

      const orderLine = order.line || 'Line 2';
      const lineKey = getLineKey(orderLine);
      const stages = calculateStageDueDates(order.dueDate, offDays, ovtDays);
      let planDate: string | undefined;
      let actDate: string | null = null;
      
      if (selectedStage === 'cutting') {
        planDate = order.cuttingDueDate || stages.cuttingDueDate;
        actDate = order.actualCuttingStart ? order.actualCuttingStart.split('T')[0] : null;
      } else if (selectedStage === 'sewing') {
        planDate = order.sewingDueDate || stages.sewingDueDate;
        actDate = order.actualSewingStart ? order.actualSewingStart.split('T')[0] : null;
      } else {
        // fg
        planDate = order.dueDate;
        actDate = order.actualFGFinishDate ? order.actualFGFinishDate.split('T')[0] : null;
      }

      const isCrossMonth = Boolean(
        order.dueDate && 
        monthFilter !== 'All' && 
        !isOrderInMonth(order, monthFilter)
      );

      // If we have some plans in the past/today, we only evaluate up to today.
      // Otherwise (for future months), we evaluate all plans and actuals.
      // Cross-month actuals do not count toward planned target of this month.
      const countPlan = !isCrossMonth && (hasPastOrTodayPlans ? (planDate && planDate <= TODAY_STR) : !!planDate);
      // Strict KPIs: cross-month (unplanned pull) actuals never count toward the actual total either.
      const countAct = !isCrossMonth && !isDoneAfterMonth(order, monthFilter, selectedStage) && (hasPastOrTodayPlans ? (actDate && actDate <= TODAY_STR) : !!actDate);

      if (countPlan) {
        totalPlanned++;
        if (lineKey === 'line1') {
          line1Planned++;
        } else if (lineKey === 'line3') {
          line3Planned++;
        } else {
          line2Planned++;
        }
      }
      if (countAct) {
        totalActual++;
        if (lineKey === 'line1') {
          line1Actual++;
        } else if (lineKey === 'line3') {
          line3Actual++;
        } else {
          line2Actual++;
        }
      }
    });

    return { 
      planned: totalPlanned, 
      actual: totalActual, 
      line1Planned,
      line1Actual,
      line2Planned,
      line2Actual,
      line3Planned,
      line3Actual,
      todayStr: TODAY_STR 
    };
  }, [orders, monthFilter, selectedStage, actualDisplayScope, offDays, ovtDays, selectedTags, modelLeadTimes, modelCatalogue, hideCantDeliver, calendarRangeMode]);

  // Export functions
  const handleExportJpg = async (sizeOverride?: ExportSizeOption) => {
    const targetSize = sizeOverride || exportSize;
    if (sizeOverride && sizeOverride !== exportSize) {
      handleSetExportSize(sizeOverride);
      await new Promise(resolve => setTimeout(resolve, 250));
    }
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
      link.download = `${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}${targetSize === '16:9' ? '_16x9' : ''}_calendar_report.jpg`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Error generating calendar JPG:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  const handleExportPdf = async (sizeOverride?: ExportSizeOption) => {
    const targetSize = sizeOverride || exportSize;
    if (sizeOverride && sizeOverride !== exportSize) {
      handleSetExportSize(sizeOverride);
      await new Promise(resolve => setTimeout(resolve, 250));
    }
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
      
      const pdfWidth = 297;
      const rawPropHeight = (captureHeight * pdfWidth) / captureWidth;
      const pdfHeight = targetSize === '16:9'
        ? Math.max((297 * 9) / 16, rawPropHeight)
        : rawPropHeight;
      
      const pdf = new jsPDF({
        orientation: pdfWidth > pdfHeight ? 'landscape' : 'portrait',
        unit: 'mm',
        format: [pdfWidth, pdfHeight]
      });
      
      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, rawPropHeight);
      pdf.save(`${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}${targetSize === '16:9' ? '_16x9' : ''}_calendar_report.pdf`);
    } catch (err) {
      console.error('Error generating calendar PDF:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  // "Delayed Next Month" box (Cutting/Sewing POs done after the selected month, hidden from the table)
  const renderDelayedNextMonthBox = (variant: 'sheet' | 'card') => {
    if (delayedNextMonthList.length === 0) return null;
    const shown = delayedNextMonthList.slice(0, 6);
    const extra = delayedNextMonthList.length - shown.length;
    const stageLabel = selectedStage === 'cutting' ? 'Cutting' : 'Sewing';
    return (
      <div className={`${variant === 'sheet' ? 'col-span-12 rounded-xl p-3' : 'rounded-2xl p-6'} bg-amber-50 border border-amber-200 flex flex-col gap-2`}>
        <span className="text-[10px] font-black uppercase text-amber-700 tracking-wider">
          ⚠️ Missed Model • Delayed Next Month ({stageLabel})
        </span>
        <table className="w-full text-left border-collapse text-[10px] font-bold">
          <thead>
            <tr className="border-b border-amber-200 text-amber-600 uppercase text-[8px] tracking-wider">
              <th className="pb-1">Order No</th>
              <th className="pb-1">Line</th>
              <th className="pb-1 text-center">Plan</th>
              <th className="pb-1 text-center">Actual</th>
              <th className="pb-1 text-right">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-amber-100">
            {shown.map((item, i) => (
              <tr key={i}>
                <td className="py-1 font-black text-slate-900">{item.label}</td>
                <td className="py-1 text-slate-600">{item.line}</td>
                <td className="py-1 text-center font-mono text-slate-700">{item.planDate ? formatFriendlyDateStr(item.planDate) : '-'}</td>
                <td className="py-1 text-center font-mono text-slate-700">{item.actDate ? formatFriendlyDateStr(item.actDate) : '-'}</td>
                <td className="py-1 text-right italic font-extrabold text-amber-700">Delayed Next Month</td>
              </tr>
            ))}
          </tbody>
        </table>
        {extra > 0 && <span className="text-[9px] font-bold text-amber-600">+{extra} more</span>}
      </div>
    );
  };

  // "After plan" box: Cutting/Sewing POs of this month done after the last day shown on the calendar
  const renderLateAfterPlanBox = (variant: 'sheet' | 'card') => {
    if (lateAfterPlanList.length === 0) return null;
    const shown = lateAfterPlanList.slice(0, 6);
    const extra = lateAfterPlanList.length - shown.length;
    const title = selectedStage === 'cutting' ? 'Cut after plan' : 'Sewn after plan';
    return (
      <div className={`${variant === 'sheet' ? 'col-span-12 rounded-xl p-3' : 'rounded-2xl p-6'} bg-orange-50 border border-orange-200 flex flex-col gap-2`}>
        <span className="text-[10px] font-black uppercase text-orange-700 tracking-wider">
          ⏱️ {title} • done after the last planned day
        </span>
        <table className="w-full text-left border-collapse text-[10px] font-bold">
          <thead>
            <tr className="border-b border-orange-200 text-orange-600 uppercase text-[8px] tracking-wider">
              <th className="pb-1">Order No</th>
              <th className="pb-1">Line</th>
              <th className="pb-1 text-center">Plan</th>
              <th className="pb-1 text-center">Actual</th>
              <th className="pb-1 text-right">Late</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-orange-100">
            {shown.map((item, i) => (
              <tr key={i}>
                <td className="py-1 font-black text-slate-900">{item.label}</td>
                <td className="py-1 text-slate-600">{item.line}</td>
                <td className="py-1 text-center font-mono text-slate-700">{item.planDate ? formatFriendlyDateStr(item.planDate) : '-'}</td>
                <td className="py-1 text-center font-mono text-slate-700">{item.actDate ? formatFriendlyDateStr(item.actDate) : '-'}</td>
                <td className="py-1 text-right italic font-extrabold text-orange-700">{item.daysLate > 0 ? `+${item.daysLate}d` : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {extra > 0 && <span className="text-[9px] font-bold text-orange-600">+{extra} more</span>}
      </div>
    );
  };

  // Stage name displays
  const getStageDisplayLabel = (stg: StageType) => {
    if (stg === 'cutting') return 'CUTING';
    if (stg === 'sewing') return 'SEWING';
    return 'Finish Goods';
  };

  useEscapeKey(onClose, Boolean(isOpen && !isEmbedded));

  if (!isOpen && !isEmbedded) return null;
  
  const renderContent = (
    <div
      className={isEmbedded ? "w-full flex flex-col animate-fade-in" : "bg-slate-50 w-full max-w-[1450px] h-[95vh] md:h-[92vh] max-h-[95vh] rounded-3xl border border-slate-800 shadow-2xl flex flex-col overflow-hidden"}
      onClick={!isEmbedded ? (e) => e.stopPropagation() : undefined}
    >
        
        {/* Top Control Bar */}
        {!isEmbedded && (
          <div className="bg-slate-900 border-b border-slate-850 px-4 md:px-6 py-3 md:py-4 flex items-center justify-between text-white shrink-0">
            <div className="flex items-center space-x-2.5 md:space-x-3">
              <div className="h-8 w-8 md:h-10 md:w-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shrink-0">
                <Calendar size={16} className="animate-pulse" />
              </div>
              <div>
                <div className="flex items-center space-x-1.5 md:space-x-2">
                  <span className="text-[8px] md:text-[10px] font-black uppercase tracking-widest text-indigo-400">Report Template Engine</span>
                  <span className="px-1.5 py-0.2 bg-indigo-550 text-white text-[7px] md:text-[8px] rounded font-black uppercase leading-none">Tabular Sequential Calendar</span>
                </div>
                <h2 className="text-xs md:text-sm font-black text-slate-100 tracking-tight uppercase">STYLIZED CALENDAR REPORT BUILDER</h2>
              </div>
            </div>
            
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg border border-slate-800 hover:bg-slate-800 text-slate-400 hover:text-white transition-all cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
        )}

        {/* Modal Main Body Workspace */}
        <div className={isEmbedded ? "flex-1 flex flex-col" : "flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden"}>
          
          {/* LEFT PANEL: CONFIGURATION CONTROLS */}
          {!isEmbedded && (
            <div className="w-full lg:w-[340px] border-b lg:border-b-0 lg:border-r border-slate-200 bg-white p-4 md:p-5 lg:overflow-y-auto space-y-4 md:space-y-5 select-none shrink-0">
              
              {/* Interactive Process Stage Selector */}
            <div className="space-y-2">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Target Manufacturing Stage</span>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {(['cutting', 'sewing', 'fg'] as StageType[]).map((stg) => {
                  const isSelected = selectedStage === stg;
                  return (
                    <button
                      key={stg}
                      onClick={() => setSelectedStage(stg)}
                      className={`text-[10px] py-2 px-1 rounded-lg transition-all text-center font-bold cursor-pointer uppercase ${
                        isSelected
                          ? 'bg-slate-900 text-white shadow-3xs font-black'
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                      }`}
                    >
                      {stg === 'fg' ? 'Finish Goods' : stg}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Production Tag Filter */}
            <div className="space-y-2 pt-1.5 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1">
                  <Tag size={10} className="text-purple-600 stroke-[2.5]" />
                  Production Tag Filter
                </span>
                {!isAllTagsSelected && (
                  <span className="text-[8.5px] font-black text-purple-700 bg-purple-50 px-1.5 py-0.2 rounded-full border border-purple-100 uppercase">
                    {selectedTags.join(' + ')}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {filterTagOptions.map((tagOpt) => {
                  const isSelected = isTagSelected(tagOpt);
                  const tagStyles = tagOpt === 'All'
                    ? (isSelected ? 'bg-slate-900 text-white shadow-3xs font-black' : 'text-slate-600 hover:text-slate-800 hover:bg-white/50')
                    : (isSelected ? `${getModelTagBadgeStyle(tagOpt, true).active} font-black` : getModelTagBadgeStyle(tagOpt, false).idle);

                  return (
                    <button
                      key={tagOpt}
                      type="button"
                      onClick={() => handleTagClick(tagOpt)}
                      className={`text-[9.5px] py-1.5 px-2 rounded-lg transition-all text-center font-bold cursor-pointer uppercase flex items-center justify-between ${tagStyles}`}
                    >
                      <span>{tagOpt === 'All' ? 'All Tags' : tagOpt}</span>
                      <span className={`text-[8.5px] px-1 py-0.2 rounded-full font-black ${isSelected ? 'bg-white/25 text-white' : 'bg-slate-200 text-slate-600'}`}>
                        {tagCounts[tagOpt] ?? 0}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Filters */}
            <div className="space-y-3.5 pt-1.5 border-t border-slate-100">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Interactive Report Month</span>
              
              {/* Month filter */}
              <div className="space-y-1.5">
                <YearMonthPicker
                  value={monthFilter}
                  onChange={handleMonthChange}
                  availableMonths={availableMonths}
                  variant="split"
                  className="w-full"
                />
              </div>

              {/* Calendar Range Mode Toggle */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Calendar Scope Range</span>
                </div>
                <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setCalendarRangeMode('until-last-po')}
                    className={`text-[9px] py-1.5 px-1 rounded-lg transition-all text-center font-bold cursor-pointer leading-tight ${
                      calendarRangeMode === 'until-last-po'
                        ? 'bg-slate-900 text-white shadow-3xs font-black'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                    }`}
                    title="Display calendar up to the date of the last active PO (e.g., QamYar completion date)"
                  >
                    Until PO
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarRangeMode('strict-month')}
                    className={`text-[9px] py-1.5 px-1 rounded-lg transition-all text-center font-bold cursor-pointer leading-tight ${
                      calendarRangeMode === 'strict-month'
                        ? 'bg-slate-900 text-white shadow-3xs font-black'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                    }`}
                    title="Limit calendar strictly from the 1st to the end of the selected month"
                  >
                    1 Month Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarRangeMode('full-month-extended')}
                    className={`text-[9px] py-1.5 px-1 rounded-lg transition-all text-center font-bold cursor-pointer leading-tight ${
                      calendarRangeMode === 'full-month-extended'
                        ? 'bg-slate-900 text-white shadow-3xs font-black'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                    }`}
                    title="Show full extended calendar through the end of the month"
                  >
                    Full Month
                  </button>
                </div>
              </div>
            </div>

            {/* Actual Row Display Scope */}
            <div className="space-y-2 pt-1.5 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Actual Row Scope</span>
                <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-full border uppercase ${
                  actualDisplayScope === 'cross-month'
                    ? 'text-indigo-700 bg-indigo-50 border-indigo-200'
                    : 'text-slate-600 bg-slate-100 border-slate-200'
                }`}>
                  {actualDisplayScope === 'cross-month' ? 'Cross-Month' : 'Scheduled Month'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => handleSetActualDisplayScope('this-month')}
                  className={`text-[9px] py-1.5 rounded-lg transition-all text-center font-bold cursor-pointer ${
                    actualDisplayScope === 'this-month'
                      ? 'bg-white text-slate-900 shadow-3xs font-black'
                      : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                  }`}
                  title="Only show actuals for orders scheduled in this month"
                >
                  This Month Only
                </button>
                <button
                  type="button"
                  onClick={() => handleSetActualDisplayScope('cross-month')}
                  className={`text-[9px] py-1.5 rounded-lg transition-all text-center font-bold cursor-pointer ${
                    actualDisplayScope === 'cross-month'
                      ? 'bg-indigo-600 text-white shadow-3xs font-black'
                      : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                  }`}
                  title="Show all actual orders completed in this month, even when scheduled for prev or next month"
                >
                  All Actuals (Cross-Mo)
                </button>
              </div>
            </div>

            {/* Weekend/Non-working highlight style */}
            <div className="space-y-2 pt-1.5 border-t border-slate-100">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Weekend Highlight Tone</span>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {(['vibrant-red', 'soft-rose', 'sleek-charcoal'] as HighlightTheme[]).map((themeOpt) => {
                  const isSelected = highlightTheme === themeOpt;
                  return (
                    <button
                      key={themeOpt}
                      onClick={() => setHighlightTheme(themeOpt)}
                      className={`text-[9px] py-1.5 rounded-lg transition-all text-center font-bold cursor-pointer ${
                        isSelected
                          ? 'bg-white text-slate-900 shadow-3xs font-black'
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                      }`}
                    >
                      {themeOpt === 'vibrant-red' ? 'Vibrant Red' : themeOpt === 'soft-rose' ? 'Soft Rose' : 'Charcoal'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Accent Color Selection */}
            <div className="space-y-2 pt-1.5 border-t border-slate-100">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Brand Accent Ribbon</span>
              <div className="flex items-center space-x-2.5">
                {(['indigo', 'emerald', 'rose', 'amber', 'slate', 'violet'] as AccentColor[]).map((color) => {
                  const isSelected = accentColor === color;
                  const dotColors = {
                    indigo: 'bg-indigo-600',
                    emerald: 'bg-emerald-600',
                    rose: 'bg-rose-600',
                    amber: 'bg-amber-600',
                    slate: 'bg-slate-600',
                    violet: 'bg-violet-600'
                  };
                  return (
                    <button
                      key={color}
                      onClick={() => setAccentColor(color)}
                      className={`h-6 w-6 rounded-full flex items-center justify-center transition-transform hover:scale-110 cursor-pointer ${dotColors[color]} relative`}
                    >
                      {isSelected && (
                        <div className="h-4 w-4 rounded-full border-2 border-white flex items-center justify-center">
                          <Check size={8} className="text-white stroke-[3.5]" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Titles */}
            <div className="space-y-3.5 pt-1.5 border-t border-slate-100">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block font-bold">Metadata Customizer</span>
              <div className="space-y-3">
                <div className="space-y-1">
                  <span className="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide block">Report Title</span>
                  <input
                    type="text"
                    value={reportTitle}
                    onChange={(e) => setReportTitle(e.target.value)}
                    placeholder="Enter main title..."
                    className="w-full bg-slate-50 border border-slate-200 text-slate-800 text-xs px-3 py-2 rounded-xl focus:outline-hidden focus:border-indigo-500 shadow-3xs font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide block">Subtitle description</span>
                  <input
                    type="text"
                    value={reportSubtitle}
                    onChange={(e) => setReportSubtitle(e.target.value)}
                    placeholder="Enter short description..."
                    className="w-full bg-slate-50 border border-slate-200 text-slate-800 text-xs px-3 py-2 rounded-xl focus:outline-hidden focus:border-indigo-500 shadow-3xs font-medium"
                  />
                </div>
              </div>
            </div>

            {/* Toggle Elements */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Document Sections</span>
              <div className="space-y-2">
                <label className="flex items-center space-x-2.5 text-xs text-slate-650 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showSummaryStats}
                    onChange={(e) => handleToggleSummaryStats(e.target.checked)}
                    className="rounded-md border-slate-300 text-indigo-650 focus:ring-indigo-550 h-3.5 w-3.5 cursor-pointer"
                  />
                  <span>Show Plan vs Actual Metrics</span>
                </label>
                <label className="flex items-center space-x-2.5 text-xs text-slate-650 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showFootnotes}
                    onChange={(e) => setShowFootnotes(e.target.checked)}
                    className="rounded-md border-slate-300 text-indigo-650 focus:ring-indigo-550 h-3.5 w-3.5 cursor-pointer"
                  />
                  <span>Show Official Notes</span>
                </label>
                <label className="flex items-center space-x-2.5 text-xs text-slate-650 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hideCantDeliver}
                    onChange={(e) => handleSetHideCantDeliver(e.target.checked)}
                    className="rounded-md border-slate-300 text-rose-600 focus:ring-rose-500 h-3.5 w-3.5 cursor-pointer"
                  />
                  <span className={hideCantDeliver ? "text-rose-700 font-black" : ""}>Hide "Can't Deliver" Orders</span>
                </label>
              </div>
            </div>

            {/* Editable Notes Section */}
            {showFootnotes && (
              <div className="space-y-1.5 pt-1 border-t border-slate-100 animate-fade-in">
                <span className="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide block">Footnote Custom Remarks</span>
                <textarea
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows={4}
                  placeholder="Enter remarks..."
                  className="w-full bg-white border border-slate-200 text-slate-800 text-[10px] p-2.5 rounded-xl outline-hidden focus:border-indigo-500 shadow-3xs font-medium resize-none leading-relaxed"
                />
              </div>
            )}

            {/* Downloader CTA buttons */}
            <div className="pt-4 border-t border-slate-150 space-y-2.5">
              {/* Export Layout Size Selector */}
              <div className="space-y-1">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">PDF / JPG Slide Format</span>
                <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => handleSetExportSize('standard')}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-black uppercase tracking-wide transition-all cursor-pointer flex items-center justify-center space-x-1 ${
                      exportSize === 'standard'
                        ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <FileText size={11} />
                    <span>Standard</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetExportSize('16:9')}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-black uppercase tracking-wide transition-all cursor-pointer flex items-center justify-center space-x-1 ${
                      exportSize === '16:9'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Monitor size={11} />
                    <span>16:9 Slide</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col space-y-2">
                <button
                  onClick={() => {
                    let targetYear: number | undefined;
                    let targetMonth: number | undefined;
                    if (monthFilter !== 'All') {
                      const [yStr, mStr] = monthFilter.split('-');
                      targetYear = parseInt(yStr, 10);
                      targetMonth = parseInt(mStr, 10) - 1;
                    }
                    const stage = selectedStage === 'cutting' ? 'cutting' : selectedStage === 'sewing' ? 'sewing' : 'fg';
                    const exportOrders = orders.filter(o => {
                      if (!isAllTagsSelected && !matchesTagFilter(o)) return false;
                      if (hideCantDeliver && isOrderCantDeliver(o)) return false;
                      return true;
                    });
                    exportCalendarToExcel(exportOrders, targetYear, targetMonth, stage, offDays, ovtDays, occupancySummary);
                  }}
                  className="w-full flex items-center justify-center space-x-1.5 text-white font-black text-xs py-2.5 rounded-xl transition-all cursor-pointer shadow-3xs hover:brightness-95"
                  style={{ background: `var(--color-${accentColor}-600)` }}
                >
                  <Download size={14} />
                  <span>Export Excel Spreadsheet</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handleExportPdf()}
                    disabled={isExporting}
                    className="flex items-center justify-center space-x-1.5 bg-white hover:bg-slate-50 text-slate-700 font-bold text-[10px] py-2 rounded-xl border border-slate-200 transition-all cursor-pointer shadow-3xs hover:border-slate-350 disabled:opacity-50"
                  >
                    {isExporting && exportType === 'PDF' ? (
                      <span className="h-2.5 w-2.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <FileText size={11} className="text-slate-500" />
                    )}
                    <span>{exportSize === '16:9' ? 'PDF (16:9)' : 'Flat Image PDF'}</span>
                  </button>
                  <button
                    onClick={() => handleExportJpg()}
                    disabled={isExporting}
                    className="flex items-center justify-center space-x-1.5 bg-white hover:bg-slate-50 text-slate-700 font-bold text-[10px] py-2 rounded-xl border border-slate-200 transition-all cursor-pointer shadow-3xs hover:border-slate-350 disabled:opacity-50"
                  >
                    {isExporting && exportType === 'JPG' ? (
                      <span className="h-2.5 w-2.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Image size={11} className="text-slate-500" />
                    )}
                    <span>{exportSize === '16:9' ? 'JPG (16:9)' : 'Export JPG'}</span>
                  </button>
                </div>
              </div>
            </div>

            </div>
          )}

          {/* RIGHT: LIVE PREVIEW SCREEN WITH LANDSCAPE A4 SHEETS */}
          <div className={isEmbedded
            ? "flex-1 bg-slate-150 py-2 sm:py-3 flex flex-col sm:flex-row sm:items-start gap-4 min-h-[500px] relative"
            : "flex-1 bg-slate-150 p-4 md:p-8 overflow-auto flex flex-col items-center justify-start min-h-[500px] lg:min-h-0 relative"
          }>
            
            {/* FLOATING / STICKY LEFT FILTER CONTROL (Stage & Month Panel) */}
            {isFloatingPanelMinimized ? (
              <button
                type="button"
                onClick={() => setIsFloatingPanelMinimized(false)}
                className={`flex items-center gap-2 z-40 bg-white/95 backdrop-blur-md px-3 py-2 rounded-2xl shadow-lg border border-slate-200 text-slate-700 hover:text-slate-900 font-extrabold text-xs cursor-pointer transition-all hover:scale-105 select-none animate-fade-in group min-h-[38px] ${
                  isEmbedded
                    ? 'fixed left-3 bottom-4 sm:sticky sm:top-4 sm:left-auto sm:bottom-auto sm:self-start sm:shrink-0'
                    : 'fixed left-3 sm:left-4 bottom-4 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2'
                }`}
                title="Expand Floating Filters Menu"
              >
                <div className="p-1 rounded-lg bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                  <Filter size={13} className="animate-pulse" />
                </div>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">Filters</span>
                <ChevronRight size={13} className="text-slate-400 group-hover:text-slate-700 group-hover:translate-x-0.5 transition-all" />
              </button>
            ) : (
              <div className={`flex flex-col gap-2 z-40 bg-white/98 backdrop-blur-md p-2.5 rounded-2xl border border-slate-200/90 select-none transition-all animate-fade-in group w-auto max-w-[calc(100vw-16px)] overflow-y-auto overflow-x-hidden custom-scrollbar ${
                isEmbedded
                  ? 'fixed inset-x-2 bottom-3 sm:sticky sm:top-4 sm:inset-x-auto sm:bottom-auto sm:self-start sm:shrink-0 sm:w-[196px] max-h-[calc(100vh-32px)] shadow-md hover:shadow-lg'
                  : 'fixed inset-x-2 bottom-3 sm:inset-x-auto sm:bottom-auto sm:left-4 sm:top-1/2 sm:-translate-y-1/2 sm:w-[200px] max-h-[92vh] shadow-2xl hover:shadow-2xl'
              }`}>
                
                {/* PANEL HEADER WITH MINIMIZE BUTTON */}
                <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                  <span className="text-[9.5px] font-black uppercase text-slate-600 tracking-wider flex items-center gap-1">
                    <Filter size={11} className="text-indigo-600" />
                    Quick Filters
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsFloatingPanelMinimized(true)}
                    className="px-1.5 py-0.5 rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-all cursor-pointer flex items-center gap-0.5 group/btn"
                    title="Minimize filter panel"
                  >
                    <span className="text-[8.5px] font-bold text-slate-400 group-hover/btn:text-slate-700">Hide</span>
                    <ChevronLeft size={11} className="group-hover/btn:-translate-x-0.5 transition-transform" />
                  </button>
                </div>

                {/* MONTH SELECTOR - Compact 1-Row Dropdown */}
                <div>
                  <YearMonthPicker
                    value={monthFilter}
                    onChange={handleMonthChange}
                    availableMonths={availableMonths}
                    variant="dropdown"
                    className="w-full"
                    triggerClassName="w-full py-1 px-2 text-[10px] rounded-lg font-bold"
                  />
                </div>

                {/* STAGE SECTION - Compact 3-Column Grid */}
                <div className="space-y-1 pt-1.5 border-t border-slate-150">
                  <div className="px-1 flex items-center justify-between">
                    <span className="text-[8.5px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                      <Scissors size={10} className="text-indigo-600" />
                      Stage Filter
                    </span>
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-ping" />
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['cutting', 'sewing', 'fg'] as StageType[]).map((stg) => {
                      const isSelected = selectedStage === stg;
                      const meta = {
                        cutting: { label: 'Cutting Stage', short: 'Cutting', icon: <Scissors size={11} />, activeClass: 'bg-blue-600 text-white shadow-2xs font-black' },
                        sewing: { label: 'Sewing Stage', short: 'Sewing', icon: <Layers size={11} />, activeClass: 'bg-amber-600 text-white shadow-2xs font-black' },
                        fg: { label: 'Finish Goods', short: 'FG', icon: <CheckCircle2 size={11} />, activeClass: 'bg-emerald-600 text-white shadow-2xs font-black' }
                      }[stg];

                      return (
                        <button
                          key={stg}
                          type="button"
                          onClick={() => setSelectedStage(stg)}
                          title={meta.label}
                          className={`flex flex-col items-center justify-center py-1.5 px-0.5 rounded-xl text-[9px] font-extrabold transition-all cursor-pointer ${
                            isSelected
                              ? meta.activeClass
                              : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/70'
                          }`}
                        >
                          <span className={isSelected ? 'text-white' : 'text-slate-400'}>{meta.icon}</span>
                          <span className="tracking-tight mt-0.5">{meta.short}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* BUYER FILTER SECTION */}
                <div className="pt-1.5 border-t border-slate-150">
                  <BuyerFilterSelect
                    id="schedule-buyer-filter"
                    value={buyerFilter}
                    onChange={setBuyerFilter}
                    buyers={buyerOptions.buyers}
                    includeNoBuyer={buyerOptions.includeNoBuyer}
                    variant="compact"
                  />
                </div>

                {/* TAG FILTER SECTION - Tight 2-Column Grid */}
                <div className="space-y-1 pt-1.5 border-t border-slate-150">
                  <div className="px-1 flex items-center justify-between">
                    <span className="text-[8.5px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                      <Tag size={10} className="text-purple-600" />
                      Tag Filter
                    </span>
                    {!isAllTagsSelected && (
                      <span className="text-[7.5px] font-black text-purple-700 bg-purple-50 px-1 py-0.2 rounded-full border border-purple-100 uppercase">
                        {selectedTags.join('+')}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {filterTagOptions.map((tagOpt) => {
                      const isSelected = isTagSelected(tagOpt);
                      const optStyle = tagOpt === 'All'
                        ? (isSelected ? 'bg-slate-900 text-white shadow-xs font-black' : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200/70')
                        : (isSelected ? `${getModelTagBadgeStyle(tagOpt, true).active} font-black` : `${getModelTagBadgeStyle(tagOpt, false).idle} border`);

                      return (
                        <button
                          key={tagOpt}
                          type="button"
                          onClick={() => handleTagClick(tagOpt)}
                          className={`flex items-center justify-between px-1.5 py-1 rounded-lg text-[9px] font-extrabold transition-all cursor-pointer ${optStyle}`}
                          title={`Filter by ${tagOpt}`}
                        >
                          <span className="truncate">{tagOpt === 'All' ? 'All' : tagOpt}</span>
                          <span className={`text-[8px] px-1 py-0.2 rounded-full font-black ${isSelected ? 'bg-white/20 text-white' : 'bg-white/70 text-slate-600'}`}>
                            {tagCounts[tagOpt] ?? 0}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* SCOPE RANGE SECTION - Horizontal Segmented 3-Way Control */}
                <div className="space-y-1 pt-1.5 border-t border-slate-150">
                  <div className="px-1 flex items-center justify-between">
                    <span className="text-[8.5px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                      <Maximize2 size={10} className="text-indigo-600" />
                      Scope Range
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-0.5 bg-slate-100 p-0.5 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setCalendarRangeMode('until-last-po')}
                      className={`py-1 px-0.5 rounded-lg text-[8.5px] font-extrabold text-center transition-all cursor-pointer truncate ${
                        calendarRangeMode === 'until-last-po'
                          ? 'bg-slate-900 text-white shadow-3xs font-black'
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                      }`}
                      title="Display calendar up to the date of the last active PO"
                    >
                      Until PO
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalendarRangeMode('strict-month')}
                      className={`py-1 px-0.5 rounded-lg text-[8.5px] font-extrabold text-center transition-all cursor-pointer truncate ${
                        calendarRangeMode === 'strict-month'
                          ? 'bg-slate-900 text-white shadow-3xs font-black'
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                      }`}
                      title="Limit calendar strictly from the 1st to the end of the month"
                    >
                      1 Month
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalendarRangeMode('full-month-extended')}
                      className={`py-1 px-0.5 rounded-lg text-[8.5px] font-extrabold text-center transition-all cursor-pointer truncate ${
                        calendarRangeMode === 'full-month-extended'
                          ? 'bg-slate-900 text-white shadow-3xs font-black'
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                      }`}
                      title="Show full extended calendar through the end of the month"
                    >
                      Full Mo
                    </button>
                  </div>
                </div>

                {/* ACTUAL ROW SCOPE - Horizontal Segmented 2-Way Control */}
                <div className="space-y-1 pt-1.5 border-t border-slate-150">
                  <div className="px-1 flex items-center justify-between">
                    <span className="text-[8.5px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                      <Activity size={10} className="text-indigo-600" />
                      Actual Row Scope
                    </span>
                    {actualDisplayScope === 'cross-month' && (
                      <span className="text-[7.5px] font-black text-indigo-700 bg-indigo-50 px-1 py-0.2 rounded-full border border-indigo-100 uppercase">
                        Cross-Mo
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-0.5 bg-slate-100 p-0.5 rounded-xl">
                    <button
                      type="button"
                      onClick={() => handleSetActualDisplayScope('this-month')}
                      className={`py-1 px-1 rounded-lg text-[8.5px] font-extrabold text-center transition-all cursor-pointer truncate ${
                        actualDisplayScope === 'this-month'
                          ? 'bg-slate-900 text-white shadow-3xs font-black'
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                      }`}
                      title="Standard: only show actuals for orders scheduled in this month"
                    >
                      Scheduled
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetActualDisplayScope('cross-month')}
                      className={`py-1 px-1 rounded-lg text-[8.5px] font-extrabold text-center transition-all cursor-pointer truncate ${
                        actualDisplayScope === 'cross-month'
                          ? 'bg-indigo-600 text-white shadow-3xs font-black'
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                      }`}
                      title="Cross-Month: display actual order numbers even if scheduled in next or prev month"
                    >
                      All Actuals
                    </button>
                  </div>
                </div>

                {/* CAN'T DELIVER FILTER - Horizontal Segmented 2-Way Control */}
                <div className="space-y-1 pt-1.5 border-t border-slate-150">
                  <div className="px-1 flex items-center justify-between">
                    <span className="text-[8.5px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                      <AlertCircle size={10} className={hideCantDeliver ? "text-rose-600" : "text-slate-400"} />
                      Can't Deliver
                    </span>
                    {hideCantDeliver ? (
                      <span className="text-[7.5px] font-black text-rose-700 bg-rose-50 px-1 py-0.2 rounded-full border border-rose-200 uppercase">
                        Hidden
                      </span>
                    ) : (
                      <span className="text-[7.5px] font-bold text-slate-500 bg-slate-100 px-1 py-0.2 rounded-full border border-slate-200 uppercase">
                        Shown
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-0.5 bg-slate-100 p-0.5 rounded-xl">
                    <button
                      type="button"
                      onClick={() => handleSetHideCantDeliver(false)}
                      className={`py-1 px-1 rounded-lg text-[8.5px] font-extrabold text-center transition-all cursor-pointer truncate ${
                        !hideCantDeliver
                          ? 'bg-slate-900 text-white shadow-3xs font-black'
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                      }`}
                      title="Show Can't Deliver orders as red pills on calendar"
                    >
                      Show All
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetHideCantDeliver(true)}
                      className={`py-1 px-1 rounded-lg text-[8.5px] font-extrabold text-center transition-all cursor-pointer truncate ${
                        hideCantDeliver
                          ? 'bg-rose-600 text-white shadow-3xs font-black'
                          : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                      }`}
                      title="Hide Can't Deliver / Missed orders from calendar"
                    >
                      Hide
                    </button>
                  </div>
                </div>

                {/* OCCUPANCY SUMMARY MINI WIDGET */}
                <div className="space-y-1 pt-1.5 border-t border-slate-150">
                  <div className="px-1 flex items-center justify-between">
                    <span className="text-[8.5px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
                      <Layers size={10} className="text-purple-600" />
                      Occupancy
                    </span>
                    <span className="text-[7.5px] font-mono text-slate-400 font-bold">
                      {occupancySummary.totalWorkingDays} Workdays
                    </span>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-1.5 border border-slate-200/80 space-y-1 text-[8.5px]">
                    <div className="flex justify-between items-center">
                      <span className="font-extrabold text-indigo-700 flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
                        Line 1:
                      </span>
                      <span className="font-mono">
                        <span className="font-bold text-slate-800">{occupancySummary.line1Occupied} Occ</span>
                        <span className="text-slate-300 mx-1">•</span>
                        <strong className={occupancySummary.line1Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700"}>
                          {occupancySummary.line1Empty} Empty
                        </strong>
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="font-extrabold text-purple-700 flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-purple-600" />
                        Line 2:
                      </span>
                      <span className="font-mono">
                        <span className="font-bold text-slate-800">{occupancySummary.line2Occupied} Occ</span>
                        <span className="text-slate-300 mx-1">•</span>
                        <strong className={occupancySummary.line2Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700"}>
                          {occupancySummary.line2Empty} Empty
                        </strong>
                      </span>
                    </div>
                    {hasLine3InMonth && (
                      <div className="flex justify-between items-center">
                        <span className="font-extrabold text-amber-700 flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-600" />
                          Line 3:
                        </span>
                        <span className="font-mono">
                          <span className="font-bold text-slate-800">{occupancySummary.line3Occupied} Occ</span>
                          <span className="text-slate-300 mx-1">•</span>
                          <strong className={occupancySummary.line3Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700"}>
                            {occupancySummary.line3Empty} Empty
                          </strong>
                        </span>
                      </div>
                    )}
                  </div>
                </div>

              </div>
            )}
            
            <div className={isEmbedded ? 'flex-1 min-w-0 flex flex-col items-stretch' : 'w-full flex flex-col items-center'}>
            {/* Inline Top Filters Bar for Embedded mode - 1 Row Layout */}
            {isEmbedded && (
              <div className="bg-white rounded-2xl border border-slate-200 px-2.5 py-2 shadow-xs flex items-center justify-between gap-2 w-full mb-3.5 animate-fade-in select-none flex-wrap lg:flex-nowrap">
                {/* Left side: View Mode Toggle & Display Checkboxes */}
                <div className="flex items-center gap-2 shrink-0 min-w-0">

                  {/* Table vs Timeline View Toggle */}
                  <div className="bg-slate-100 p-0.5 rounded-xl flex items-center border border-slate-200 h-[32px] shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSetScheduleViewMode('table')}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold tracking-wide transition-all cursor-pointer h-full flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        scheduleViewMode === 'table'
                          ? 'bg-white text-slate-900 border border-slate-200'
                          : 'text-slate-500 hover:text-slate-900 border border-transparent'
                      }`}
                      title="Tabular calendar schedule"
                    >
                      <Table2 size={12} />
                      <span>Table</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetScheduleViewMode('timeline')}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold tracking-wide transition-all cursor-pointer h-full flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        scheduleViewMode === 'timeline'
                          ? 'bg-indigo-600 text-white border border-indigo-600'
                          : 'text-slate-500 hover:text-slate-900 border border-transparent'
                      }`}
                      title="Horizontal Gantt-style timeline view"
                    >
                      <CalendarRange size={12} />
                      <span>Timeline</span>
                    </button>
                  </div>

                  {/* Checkboxes */}
                  <div className="flex items-center gap-2.5 bg-slate-50 px-2.5 py-1 rounded-xl border border-slate-200 h-[32px] shrink-0">
                    <label title="Show Occupancy Summary" className="flex items-center gap-1 text-[9.5px] text-slate-600 font-bold uppercase tracking-wide cursor-pointer select-none whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={showOccupancySummary}
                        onChange={(e) => setShowOccupancySummary(e.target.checked)}
                        className="rounded border-slate-300 text-purple-600 focus:ring-purple-500 h-3.5 w-3.5 cursor-pointer"
                      />
                      <span>Occupancy</span>
                    </label>
                    <label title="Show Metrics" className="flex items-center gap-1 text-[9.5px] text-slate-600 font-bold uppercase tracking-wide cursor-pointer select-none whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={showSummaryStats}
                        onChange={(e) => handleToggleSummaryStats(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5 cursor-pointer"
                      />
                      <span>Metrics</span>
                    </label>
                    <label title="Show Notes" className="flex items-center gap-1 text-[9.5px] text-slate-600 font-bold uppercase tracking-wide cursor-pointer select-none whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={showFootnotes}
                        onChange={(e) => setShowFootnotes(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5 cursor-pointer"
                      />
                      <span>Notes</span>
                    </label>
                    <label title="Hide Can't Deliver orders" className="flex items-center gap-1 text-[9.5px] text-slate-600 font-bold uppercase tracking-wide cursor-pointer select-none whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={hideCantDeliver}
                        onChange={(e) => handleSetHideCantDeliver(e.target.checked)}
                        className="rounded border-slate-300 text-rose-600 focus:ring-rose-500 h-3.5 w-3.5 cursor-pointer"
                      />
                      <span className={hideCantDeliver ? "text-rose-700 font-black" : ""}>Hide Can't Del.</span>
                    </label>
                  </div>
                </div>

                {/* Right side: Export buttons */}
                <div className="flex items-center gap-1.5 shrink-0">
                    {/* Standard vs 16:9 Toggle */}
                    <div className="bg-slate-100 p-0.5 rounded-xl border border-slate-200 flex items-center h-[32px] shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSetExportSize('standard')}
                        className={`px-2 py-1 text-[9.5px] font-black rounded-lg transition-all uppercase tracking-wide cursor-pointer h-full flex items-center whitespace-nowrap ${
                          exportSize === 'standard'
                            ? 'bg-indigo-600 text-white shadow-3xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                        title="Standard Schedule Report Layout"
                      >
                        STD
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetExportSize('16:9')}
                        className={`px-2 py-1 text-[9.5px] font-black rounded-lg transition-all flex items-center gap-1 uppercase tracking-wide cursor-pointer h-full whitespace-nowrap ${
                          exportSize === '16:9'
                            ? 'bg-indigo-600 text-white shadow-3xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                        title="16:9 Widescreen Slide Layout"
                      >
                        <Monitor size={10} />
                        <span>16:9</span>
                      </button>
                    </div>

                    <button
                      onClick={() => {
                        let targetYear: number | undefined;
                        let targetMonth: number | undefined;
                        if (monthFilter !== 'All') {
                          const [yStr, mStr] = monthFilter.split('-');
                          targetYear = parseInt(yStr, 10);
                          targetMonth = parseInt(mStr, 10) - 1;
                        }
                        const stage = selectedStage === 'cutting' ? 'cutting' : selectedStage === 'sewing' ? 'sewing' : 'fg';
                        const exportOrders = orders.filter(o => {
                          if (!isAllTagsSelected && !matchesTagFilter(o)) return false;
                          if (hideCantDeliver && isOrderCantDeliver(o)) return false;
                          return true;
                        });
                        exportCalendarToExcel(exportOrders, targetYear, targetMonth, stage, offDays, ovtDays, occupancySummary);
                      }}
                      title="Export Excel"
                      className="flex items-center gap-1 text-white font-black text-[10px] px-2.5 py-1.5 rounded-xl transition-all cursor-pointer shadow-3xs hover:brightness-95 uppercase tracking-wide h-[32px] whitespace-nowrap shrink-0"
                      style={{ background: `var(--color-${accentColor}-600)` }}
                    >
                      <Download size={11} className="stroke-[2.5]" />
                      <span>Excel</span>
                    </button>
                    
                    <div className="relative group shrink-0">
                      <button
                        onClick={() => handleExportPdf()}
                        disabled={isExporting}
                        className="flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 font-black text-[10px] px-2.5 py-1.5 rounded-xl border border-slate-200 transition-all cursor-pointer shadow-3xs hover:border-slate-350 disabled:opacity-50 uppercase tracking-wide h-[32px] whitespace-nowrap"
                      >
                        {isExporting && exportType === 'PDF' ? (
                          <span className="h-2.5 w-2.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <FileText size={11} className="text-slate-500" />
                        )}
                        <span>PDF{exportSize === '16:9' ? ' 16:9' : ''}</span>
                      </button>
                      <div className="hidden group-hover:flex absolute right-0 top-full mt-1 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-1.5 z-50 flex-col min-w-[140px]">
                        <button
                          type="button"
                          onClick={() => handleExportPdf('standard')}
                          disabled={isExporting}
                          className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg text-left flex items-center justify-between cursor-pointer disabled:opacity-40"
                        >
                          <span>Standard PDF</span>
                          {exportSize === 'standard' && <Check size={11} className="text-emerald-400" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportPdf('16:9')}
                          disabled={isExporting}
                          className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg text-left flex items-center justify-between cursor-pointer disabled:opacity-40"
                        >
                          <span className="flex items-center space-x-1 text-indigo-300">
                            <Monitor size={11} />
                            <span>16:9 Slide PDF</span>
                          </span>
                          {exportSize === '16:9' && <Check size={11} className="text-emerald-400" />}
                        </button>
                      </div>
                    </div>

                    <div className="relative group shrink-0">
                      <button
                        onClick={() => handleExportJpg()}
                        disabled={isExporting}
                        className="flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 font-black text-[10px] px-2.5 py-1.5 rounded-xl border border-slate-200 transition-all cursor-pointer shadow-3xs hover:border-slate-350 disabled:opacity-50 uppercase tracking-wide h-[32px] whitespace-nowrap"
                      >
                        {isExporting && exportType === 'JPG' ? (
                          <span className="h-2.5 w-2.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Image size={11} className="text-slate-500" />
                        )}
                        <span>JPG{exportSize === '16:9' ? ' 16:9' : ''}</span>
                      </button>
                      <div className="hidden group-hover:flex absolute right-0 top-full mt-1 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-1.5 z-50 flex-col min-w-[140px]">
                        <button
                          type="button"
                          onClick={() => handleExportJpg('standard')}
                          disabled={isExporting}
                          className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg text-left flex items-center justify-between cursor-pointer disabled:opacity-40"
                        >
                          <span>Standard JPG</span>
                          {exportSize === 'standard' && <Check size={11} className="text-emerald-400" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportJpg('16:9')}
                          disabled={isExporting}
                          className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg text-left flex items-center justify-between cursor-pointer disabled:opacity-40"
                        >
                          <span className="flex items-center space-x-1 text-indigo-300">
                            <Monitor size={11} />
                            <span>16:9 Slide JPG</span>
                          </span>
                          {exportSize === '16:9' && <Check size={11} className="text-emerald-400" />}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

            {/* OFF-SCREEN CAPTURE AREA (Hidden from user, but fully rendered for html2canvas/dom-to-image/html-to-image) */}
            <div style={{ position: 'fixed', left: '-9999px', top: '0', pointerEvents: 'none', zIndex: -1000 }} className="opacity-0">
              {/* Centered landscape mockup frame */}
              <div 
                id="report-print-target"
                ref={reportRef}
                className={
                  exportSize === '16:9'
                    ? "bg-white text-slate-800 p-5 border border-slate-200 w-[1333px] min-w-[1333px] min-h-[750px] flex flex-col justify-between font-sans text-xs relative overflow-hidden shrink-0"
                    : "bg-white text-slate-800 p-8 shadow-lg border border-slate-200 rounded-2xl w-[1100px] min-w-[1100px] flex flex-col justify-between font-sans text-xs relative overflow-hidden shrink-0"
                }
              >
                {exportSize === '16:9' ? (
                  /* ================= 16:9 WIDESCREEN 2-COLUMN SCHEDULE SLIDE ================= */
                  <>
                    <div className="space-y-2.5">
                      <div className={`absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r ${theme.gradient}`} />

                      {/* Compact Executive Header + Occupancy Inline Ribbon */}
                      <div className="flex items-center justify-between pt-1 pb-2 border-b border-slate-200 gap-3">
                        <div className="flex items-center space-x-3 min-w-0">
                          <div className="flex-shrink-0 bg-white p-1 rounded-lg border border-slate-200 shadow-3xs flex items-center justify-center">
                            <img src={farrasiLogo} alt="Logo" className="h-8 w-auto object-contain rounded" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={`text-[8px] font-black uppercase tracking-widest ${theme.primary}`}>{activeBoardName}</span>
                              <span className={`text-[7.5px] font-black uppercase px-1.5 py-0.5 rounded border ${theme.badge}`}>
                                {formatMonthYearLocal(monthFilter)} • {selectedStage.toUpperCase()} ({getStageDisplayLabel(selectedStage)})
                              </span>
                            </div>
                            <h1 className="text-base font-extrabold text-slate-900 tracking-tight truncate">{reportTitle || 'Plan vs Actual Calendar'}</h1>
                          </div>
                        </div>

                        {/* Inline Occupancy Summary Chips + Date */}
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-[8.5px] font-extrabold">
                            <span className="text-slate-400 uppercase font-black mr-0.5">Workdays: {occupancySummary.totalWorkingDays}d</span>
                            <span className="text-slate-300">|</span>
                            <span className="text-indigo-700">L1: {occupancySummary.line1Occupied}/{occupancySummary.totalWorkingDays} ({occupancySummary.line1LoadPct}%)</span>
                            <span className="text-slate-300">•</span>
                            <span className="text-purple-700">L2: {occupancySummary.line2Occupied}/{occupancySummary.totalWorkingDays} ({occupancySummary.line2LoadPct}%)</span>
                            {hasLine3InMonth && (
                              <>
                                <span className="text-slate-300">•</span>
                                <span className="text-amber-700">L3: {occupancySummary.line3Occupied}/{occupancySummary.totalWorkingDays} ({occupancySummary.line3LoadPct}%)</span>
                              </>
                            )}
                            <span className="text-slate-300">|</span>
                            <span className="text-emerald-700 font-black">Util: {occupancySummary.totalLoadPct}%</span>
                          </div>
                          <div className="text-right font-mono text-[8px] text-slate-400 leading-tight">
                            <div>{new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</div>
                            <div className="font-black text-indigo-600">16:9 SLIDE</div>
                          </div>
                        </div>
                      </div>

                      {/* Compact Legend Strip */}
                      <div className="bg-slate-50 rounded-lg px-2.5 py-1 border border-slate-200/80 flex items-center justify-between text-[7.5px] font-bold">
                        <div className="flex items-center space-x-1.5 flex-wrap">
                          <span className="text-slate-400 uppercase tracking-wider font-black mr-0.5">Stage Status:</span>
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-extrabold">
                            <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                            <span>Start</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-150 font-extrabold">
                            <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                            <span>Cutting</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-orange-50 text-orange-800 border border-orange-150 font-extrabold">
                            <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                            <span>Sewing</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-150 font-extrabold">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            <span>Finish Good</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 border border-purple-200 font-extrabold">
                            <span className="h-1.5 w-1.5 rounded-full bg-purple-500" />
                            <span>Unplan</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-amber-400 text-amber-950 border border-amber-500 font-extrabold">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-950" />
                            <span>Delivered Next Month</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-red-50 text-red-800 border border-red-300 font-extrabold">
                            <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                            <span>Other Month Plan</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-rose-600 text-white border border-rose-700 font-extrabold">
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                            <span>Cannot Deliver</span>
                          </span>
                        </div>
                        {showSummaryStats && (
                          <div className="flex items-center gap-2 font-mono text-[8px] font-black text-slate-700 shrink-0 ml-2">
                            <span className="text-emerald-700">Total: {monthStats.actual}/{monthStats.planned} ({monthStats.planned > 0 ? Math.round((monthStats.actual / monthStats.planned) * 100) : 0}%)</span>
                            <span>L1: {monthStats.line1Actual}/{monthStats.line1Planned}</span>
                            <span>L2: {monthStats.line2Actual}/{monthStats.line2Planned}</span>
                            {hasLine3InMonth && <span>L3: {monthStats.line3Actual}/{monthStats.line3Planned}</span>}
                          </div>
                        )}
                      </div>

                      {/* Two Side-by-Side Schedule Tables (Fits comfortably in 16:9 widescreen slide) */}
                      <div className="grid grid-cols-2 gap-3 items-start">
                        {[splitCells.left, splitCells.right].map((halfCells, panelIdx) => (
                          <div key={panelIdx} className="border border-slate-300 rounded-xl overflow-hidden bg-white shadow-3xs">
                            <table className="w-full text-left border-collapse table-fixed">
                              <thead>
                                <tr className="bg-slate-100 border-b border-slate-300 text-slate-700 font-black text-[8.5px] tracking-tight select-none">
                                  <th className="py-1.5 px-1 border-r border-slate-300 w-[32px] text-center uppercase">Hari</th>
                                  <th className="py-1.5 px-1 border-r border-slate-300 w-[28px] text-center uppercase">Tgl</th>
                                  <th className="py-1.5 px-1.5 border-r border-slate-300 w-auto uppercase">Plan L1</th>
                                  <th className="py-1.5 px-1.5 border-r border-slate-300 w-auto uppercase">Akt L1</th>
                                  <th className="py-1.5 px-1.5 border-r border-slate-300 w-auto uppercase">Plan L2</th>
                                  <th className={`py-1.5 px-1.5 w-auto uppercase ${hasLine3InMonth ? 'border-r border-slate-300' : ''}`}>Akt L2</th>
                                  {hasLine3InMonth && (
                                    <>
                                      <th className="py-1.5 px-1.5 border-r border-slate-300 w-auto uppercase">Plan L3</th>
                                      <th className="py-1.5 px-1.5 w-auto uppercase">Akt L3</th>
                                    </>
                                  )}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {halfCells.map(({ date, dateStr }) => {
                                  const dayName = getIndonesianDayName(date);
                                  const dayNum = date.getDate();
                                  const isHoliday = showHolidays && INDONESIAN_HOLIDAYS_SET.has(dateStr);
                                  const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                                  const isCustomOff = offDays.includes(dateStr);
                                  const isOvtDay = ovtDays.includes(dateStr);
                                  const isOffDay = (isWeekend || isHoliday || isCustomOff) && !isOvtDay;

                                  const details = dayDetails[dateStr] || {
                                    line1Planned: [],
                                    line1Actual: [],
                                    line2Planned: [],
                                    line2Actual: [],
                                    line3Planned: [],
                                    line3Actual: []
                                  };

                                  let rowBgClass = 'bg-white';
                                  let rowTextClass = 'text-slate-900 font-extrabold';
                                  if (isOffDay) {
                                    if (highlightTheme === 'vibrant-red') {
                                      rowBgClass = 'bg-[#FF0000]';
                                      rowTextClass = 'text-black font-extrabold';
                                    } else if (highlightTheme === 'soft-rose') {
                                      rowBgClass = 'bg-rose-100';
                                      rowTextClass = 'text-rose-950 font-bold';
                                    } else {
                                      rowBgClass = 'bg-slate-100';
                                      rowTextClass = 'text-slate-800 font-bold';
                                    }
                                  }

                                  const isVibrantRed = isOffDay && highlightTheme === 'vibrant-red';

                                  return (
                                    <tr key={dateStr} className={`${rowBgClass} ${rowTextClass}`}>
                                      <td className={`py-1 px-1 border-r border-slate-300 text-center text-[8.5px] font-extrabold whitespace-nowrap ${
                                        isVibrantRed
                                          ? 'text-black font-black'
                                          : (isWeekend || isHoliday) && !isOvtDay
                                          ? 'text-rose-600 font-extrabold'
                                          : 'text-slate-900 font-extrabold'
                                      }`}>
                                        {dayName}
                                      </td>
                                      <td className={`py-1 px-1 border-r border-slate-300 text-center text-[9px] font-mono font-black ${
                                        isVibrantRed ? 'text-black' : 'text-slate-950'
                                      }`}>
                                        {dayNum}
                                      </td>
                                      <td className="py-1 px-1.5 border-r border-slate-300/80 font-medium text-[8.5px] leading-tight">
                                        {renderPOBadges(details.line1Planned, selectedStage, isVibrantRed, true, undefined, undefined, undefined, true, null, undefined, undefined, true)}
                                      </td>
                                      <td className="py-1 px-1.5 border-r border-slate-300/80 font-medium text-[8.5px] leading-tight">
                                        {renderPOBadges(details.line1Actual, selectedStage, isVibrantRed, false, undefined, undefined, undefined, true, null, undefined, undefined, true)}
                                      </td>
                                      <td className="py-1 px-1.5 border-r border-slate-300/80 font-medium text-[8.5px] leading-tight">
                                        {renderPOBadges(details.line2Planned, selectedStage, isVibrantRed, true, undefined, undefined, undefined, true, null, undefined, undefined, true)}
                                      </td>
                                      <td className={`py-1 px-1.5 font-medium text-[8.5px] leading-tight ${hasLine3InMonth ? 'border-r border-slate-300/80' : ''}`}>
                                        {renderPOBadges(details.line2Actual, selectedStage, isVibrantRed, false, undefined, undefined, undefined, true, null, undefined, undefined, true)}
                                      </td>
                                      {hasLine3InMonth && (
                                        <>
                                          <td className="py-1 px-1.5 border-r border-slate-300/80 font-medium text-[8.5px] leading-tight">
                                            {renderPOBadges(details.line3Planned, selectedStage, isVibrantRed, true, undefined, undefined, undefined, true, null, undefined, undefined, true)}
                                          </td>
                                          <td className="py-1 px-1.5 font-medium text-[8.5px] leading-tight">
                                            {renderPOBadges(details.line3Actual, selectedStage, isVibrantRed, false, undefined, undefined, undefined, true, null, undefined, undefined, true)}
                                          </td>
                                        </>
                                      )}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        ))}
                      </div>

                      {/* Compact Slide Notes / Delayed Summary if present */}
                      {((showFootnotes && remarks.trim()) || delayedNextMonthList.length > 0 || lateAfterPlanList.length > 0) && (
                        <div className="grid grid-cols-12 gap-2.5 text-[8.5px]">
                          {showFootnotes && remarks.trim() && (
                            <div className="col-span-6 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200 flex items-start gap-2">
                              <span className="font-black uppercase text-slate-500 shrink-0">Notes:</span>
                              <span className="font-bold text-slate-800 whitespace-pre-wrap line-clamp-2">{remarks}</span>
                            </div>
                          )}
                          {delayedNextMonthList.length > 0 && (
                            <div className="col-span-3 bg-amber-50 rounded-lg px-2.5 py-1.5 border border-amber-200 text-amber-800 font-bold">
                              <span className="font-black uppercase block text-[7.5px]">Delayed Next Month ({delayedNextMonthList.length})</span>
                              <span className="truncate block">{delayedNextMonthList.slice(0, 4).map(i => i.label).join(', ')}{delayedNextMonthList.length > 4 ? '...' : ''}</span>
                            </div>
                          )}
                          {lateAfterPlanList.length > 0 && (
                            <div className="col-span-3 bg-orange-50 rounded-lg px-2.5 py-1.5 border border-orange-200 text-orange-800 font-bold">
                              <span className="font-black uppercase block text-[7.5px]">Done After Plan ({lateAfterPlanList.length})</span>
                              <span className="truncate block">{lateAfterPlanList.slice(0, 4).map(i => i.label).join(', ')}{lateAfterPlanList.length > 4 ? '...' : ''}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 16:9 Slide Footer */}
                    <div className="flex justify-between items-center text-[7.5px] font-bold text-slate-400 border-t border-slate-150 pt-2 mt-2">
                      <div className="flex items-center space-x-1.5">
                        <span>SYSTEM AUDITED BY: ISA MFG PLANNER</span>
                        <span className="text-slate-300">•</span>
                        <span>16:9 WIDESCREEN SCHEDULE SLIDE</span>
                        <span className="text-slate-300">•</span>
                        <span className="text-slate-500 font-extrabold">© RESA SAPTAHANURA</span>
                      </div>
                      <div>SLIDE 1 OF 1</div>
                    </div>
                  </>
                ) : (
                <>
                {/* Inner content wrapper */}
                <div className="space-y-4">
                  {/* Visual Header Ribbon Accent */}
                  <div className={`absolute top-0 left-0 right-0 h-2 bg-gradient-to-r ${theme.gradient}`} />
                  
                  {/* Header Section */}
                  <div className="flex justify-between items-start pt-1.5">
                    <div className="flex items-center space-x-3.5">
                      {/* ISA Logo */}
                      <div className="flex-shrink-0 bg-white p-1 rounded-lg border border-slate-200 shadow-3xs flex items-center justify-center">
                        <img 
                          src={farrasiLogo} 
                          alt="Logo" 
                          className="h-10 w-auto object-contain rounded"
                        />
                      </div>
                      <div className="space-y-0.5">
                        <span className={`text-[8.5px] font-black uppercase tracking-widest ${theme.primary}`}>{activeBoardName}</span>
                        <h1 className="text-lg font-extrabold text-slate-900 tracking-tight">{reportTitle || 'Plan vs Actual Calendar'}</h1>
                        <p className="text-[10px] text-slate-400 font-bold tracking-tight">{reportSubtitle}</p>
                      </div>
                    </div>
                    <div className="text-right space-y-1 font-mono text-[8.5px] text-slate-400">
                      <div>DATE: {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
                      <div>FILTER: {formatMonthYearLocal(monthFilter)} • Stage: {selectedStage.toUpperCase()}</div>
                      <div className="uppercase">INDONESIAN CALENDAR FORMAT</div>
                    </div>
                  </div>

                  {/* Filter info band - strictly 1 single row */}
                  <div className="bg-slate-50 rounded-xl px-2.5 py-1.5 border border-slate-150 flex items-center justify-between text-[8.5px] text-slate-500 font-bold whitespace-nowrap select-none">
                    <div className="flex items-center space-x-2.5 shrink-0 min-w-0">
                      <span className="flex items-center shrink-0">
                        <Calendar size={11} className="mr-1 text-slate-400 shrink-0" /> Month: <b className="text-slate-800 ml-1 font-extrabold">{formatMonthYearLocal(monthFilter)}</b>
                      </span>
                      <span className="flex items-center shrink-0">
                        <Layers size={11} className="mr-1 text-slate-400 shrink-0" /> Stage: <b className="text-slate-800 ml-1 uppercase font-extrabold">{selectedStage} ({getStageDisplayLabel(selectedStage)})</b>
                      </span>
                      
                      {/* Dynamic Legend (1 Row) */}
                      <div className="flex items-center space-x-1.5 text-[7.5px] border-l border-slate-250 pl-2.5 font-sans select-none shrink-0 whitespace-nowrap">
                        <span className="text-slate-400 uppercase tracking-wider font-black text-[7.5px] shrink-0 mr-0.5">Order Stage Status:</span>
                        <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-extrabold shadow-3xs shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                          <span>Start</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-150 font-extrabold shadow-3xs shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                          <span>Cutting</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-orange-50 text-orange-800 border border-orange-150 font-extrabold shadow-3xs shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                          <span>Sewing</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-150 font-extrabold shadow-3xs shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          <span>Finish Good</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 border border-purple-200 font-extrabold shadow-3xs shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-purple-500" />
                          <span>Unplan</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-amber-400 text-amber-950 border border-amber-500 font-extrabold shadow-3xs shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-950 animate-pulse" />
                          <span>Delivered Next Month</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-red-50 text-red-800 border border-red-300 font-extrabold shadow-3xs shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                          <span>Other Month Plan</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-rose-600 text-white border border-rose-700 font-extrabold shadow-3xs shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                          <span>Cannot Deliver</span>
                        </span>
                      </div>
                    </div>
                    <span className={`text-[7.5px] px-2 py-0.5 rounded-full border ${theme.badge} shrink-0 whitespace-nowrap ml-2`}>OFFICIAL TIMELINE DOCUMENT</span>
                  </div>

                  {/* LINE WORKDAYS OCCUPANCY SUMMARY (Included in Schedule Export Report) */}
                  <div className="bg-slate-50/90 rounded-xl border border-slate-200 p-3.5 shadow-3xs flex flex-col gap-2.5">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                      <div className="flex items-center space-x-2">
                        <div className="p-1.5 rounded-lg bg-purple-100 text-purple-700 border border-purple-200">
                          <Layers size={13} className="stroke-[2.5]" />
                        </div>
                        <div>
                          <div className="text-[10px] font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                            <span>Line Workdays Occupancy Summary</span>
                            <span className="text-[8px] font-mono px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 font-extrabold">
                              {occupancySummary.targetMonth}
                            </span>
                            <span className="text-[7.5px] font-black uppercase px-1.5 py-0.2 rounded bg-slate-200/70 text-slate-700">
                              Basis: FG Due Date
                            </span>
                          </div>
                          <p className="text-[8.5px] text-slate-400 font-medium">
                            Based on {occupancySummary.totalWorkingDays} effective manufacturing workdays per line (Mon–Fri & planned overtime, holidays & off-days excluded) • Can't Deliver = 0, unless moved to next month = still occupies
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-[8.5px] font-bold">
                        <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-600">
                          Total Factory Workdays: <b className="text-slate-900 font-mono font-black">{occupancySummary.totalWorkingDays} days</b>
                        </span>
                      </div>
                    </div>

                    {(occupancySummary.offCalendarOrders.length > 0 || occupancySummary.unmappedOrders.length > 0 || occupancySummary.movedNextMonthCount > 0) && (
                      <div className="bg-amber-50/90 border border-amber-200 rounded-lg p-2 text-[8px] font-bold text-amber-900 space-y-1">
                        {occupancySummary.movedNextMonthCount > 0 && (
                          <div>{occupancySummary.movedNextMonthCount} Can't Deliver order(s) moved to next month still occupy their FG due-date day.</div>
                        )}
                        {occupancySummary.offCalendarOrders.length > 0 && (
                          <div>
                            {occupancySummary.offCalendarOrders.length} order(s) due on non-working days excluded from occupancy calculation ({occupancySummary.offCalendarOrders.map(o => toUpperCase(o.orderNumber || o.id)).slice(0, 5).join(', ')}{occupancySummary.offCalendarOrders.length > 5 ? '...' : ''}).
                          </div>
                        )}
                      </div>
                    )}

                    {/* Occupancy Breakdown for Print & Export */}
                    <div className={`grid ${hasLine3InMonth ? 'grid-cols-4' : 'grid-cols-3'} gap-2.5`}>
                      {/* Line 1 Card */}
                      <div className="bg-white rounded-lg border border-slate-200 p-2.5 flex flex-col justify-between">
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-[9.5px] font-black text-indigo-700 uppercase tracking-wide flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
                            Line 1
                          </span>
                          <span className={`text-[8px] font-black px-1.5 py-0.2 rounded ${
                            occupancySummary.line1Empty === 0 
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                              : 'bg-rose-100 text-rose-800 border border-rose-200'
                          }`}>
                            {occupancySummary.line1Empty === 0 ? 'Full (0 open)' : `${occupancySummary.line1Empty} Days Open`}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 my-1">
                          <div>
                            <span className="text-[7.5px] font-bold text-slate-400 uppercase tracking-wider block">Occupied Days</span>
                            <span className="text-sm font-black text-slate-900 font-mono">
                              {occupancySummary.line1Occupied} <span className="text-[8.5px] text-slate-400 font-normal">/ {occupancySummary.totalWorkingDays}</span>
                            </span>
                          </div>
                          <div>
                            <span className="text-[7.5px] font-bold text-slate-400 uppercase tracking-wider block">Empty Days</span>
                            <span className={`text-sm font-mono ${occupancySummary.line1Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-black"}`}>
                              {occupancySummary.line1Empty} <span className="text-[8.5px] text-slate-400 font-normal">days left</span>
                            </span>
                          </div>
                        </div>
                        <div className="pt-1 border-t border-slate-100">
                          <div className="flex justify-between text-[8px] font-extrabold text-slate-500 mb-0.5">
                            <span>Occupancy Load</span>
                            <span className="font-mono text-indigo-700">{occupancySummary.line1LoadPct}%</span>
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div className="bg-indigo-600 h-full rounded-full" style={{ width: `${occupancySummary.line1LoadPct}%` }} />
                          </div>
                        </div>
                      </div>

                      {/* Line 2 Card */}
                      <div className="bg-white rounded-lg border border-slate-200 p-2.5 flex flex-col justify-between">
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-[9.5px] font-black text-purple-700 uppercase tracking-wide flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 rounded-full bg-purple-600" />
                            Line 2
                          </span>
                          <span className={`text-[8px] font-black px-1.5 py-0.2 rounded ${
                            occupancySummary.line2Empty === 0 
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                              : 'bg-rose-100 text-rose-800 border border-rose-200'
                          }`}>
                            {occupancySummary.line2Empty === 0 ? 'Full (0 open)' : `${occupancySummary.line2Empty} Days Open`}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 my-1">
                          <div>
                            <span className="text-[7.5px] font-bold text-slate-400 uppercase tracking-wider block">Occupied Days</span>
                            <span className="text-sm font-black text-slate-900 font-mono">
                              {occupancySummary.line2Occupied} <span className="text-[8.5px] text-slate-400 font-normal">/ {occupancySummary.totalWorkingDays}</span>
                            </span>
                          </div>
                          <div>
                            <span className="text-[7.5px] font-bold text-slate-400 uppercase tracking-wider block">Empty Days</span>
                            <span className={`text-sm font-mono ${occupancySummary.line2Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-black"}`}>
                              {occupancySummary.line2Empty} <span className="text-[8.5px] text-slate-400 font-normal">days left</span>
                            </span>
                          </div>
                        </div>
                        <div className="pt-1 border-t border-slate-100">
                          <div className="flex justify-between text-[8px] font-extrabold text-slate-500 mb-0.5">
                            <span>Occupancy Load</span>
                            <span className="font-mono text-purple-700">{occupancySummary.line2LoadPct}%</span>
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div className="bg-purple-600 h-full rounded-full" style={{ width: `${occupancySummary.line2LoadPct}%` }} />
                          </div>
                        </div>
                      </div>

                      {/* Line 3 Card */}
                      {hasLine3InMonth && (
                      <div className="bg-white rounded-lg border border-slate-200 p-2.5 flex flex-col justify-between">
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-[9.5px] font-black text-amber-700 uppercase tracking-wide flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-600" />
                            Line 3
                          </span>
                          <span className={`text-[8px] font-black px-1.5 py-0.2 rounded ${
                            occupancySummary.line3Empty === 0 
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                              : 'bg-rose-100 text-rose-800 border border-rose-200'
                          }`}>
                            {occupancySummary.line3Empty === 0 ? 'Full (0 open)' : `${occupancySummary.line3Empty} Days Open`}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 my-1">
                          <div>
                            <span className="text-[7.5px] font-bold text-slate-400 uppercase tracking-wider block">Occupied Days</span>
                            <span className="text-sm font-black text-slate-900 font-mono">
                              {occupancySummary.line3Occupied} <span className="text-[8.5px] text-slate-400 font-normal">/ {occupancySummary.totalWorkingDays}</span>
                            </span>
                          </div>
                          <div>
                            <span className="text-[7.5px] font-bold text-slate-400 uppercase tracking-wider block">Empty Days</span>
                            <span className={`text-sm font-mono ${occupancySummary.line3Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-black"}`}>
                              {occupancySummary.line3Empty} <span className="text-[8.5px] text-slate-400 font-normal">days left</span>
                            </span>
                          </div>
                        </div>
                        <div className="pt-1 border-t border-slate-100">
                          <div className="flex justify-between text-[8px] font-extrabold text-slate-500 mb-0.5">
                            <span>Occupancy Load</span>
                            <span className="font-mono text-amber-700">{occupancySummary.line3LoadPct}%</span>
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div className="bg-amber-600 h-full rounded-full" style={{ width: `${occupancySummary.line3LoadPct}%` }} />
                          </div>
                        </div>
                      </div>
                      )}

                      {/* Combined Factory Capacity Card */}
                      <div className="bg-white rounded-lg border border-slate-200 p-2.5 flex flex-col justify-between">
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-[9.5px] font-black text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Combined Factory Capacity
                          </span>
                          <span className="text-[8px] font-black font-mono px-1.5 py-0.2 rounded bg-slate-100 text-slate-700">
                            {occupancySummary.totalSlots} Line-Days
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 my-1">
                          <div>
                            <span className="text-[7.5px] font-bold text-slate-400 uppercase tracking-wider block">Total Occupied</span>
                            <span className="text-sm font-black text-slate-900 font-mono">
                              {occupancySummary.totalOccupied} <span className="text-[8.5px] text-slate-400 font-normal">/ {occupancySummary.totalSlots}</span>
                            </span>
                          </div>
                          <div>
                            <span className="text-[7.5px] font-bold text-slate-400 uppercase tracking-wider block">Total Empty Slots</span>
                            <span className={`text-sm font-mono ${occupancySummary.totalEmpty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-black"}`}>
                              {occupancySummary.totalEmpty} <span className="text-[8.5px] text-slate-400 font-normal">open slots</span>
                            </span>
                          </div>
                        </div>
                        <div className="pt-1 border-t border-slate-100">
                          <div className="flex justify-between text-[8px] font-extrabold text-slate-500 mb-0.5">
                            <span>Overall Utilization</span>
                            <span className="font-mono text-emerald-700">{occupancySummary.totalLoadPct}%</span>
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div className="bg-emerald-600 h-full rounded-full" style={{ width: `${occupancySummary.totalLoadPct}%` }} />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* TABULAR SEQUENTIAL CALENDAR */}
                  <div className="border border-slate-300 rounded-xl overflow-hidden bg-white shadow-3xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse table-fixed min-w-[800px]">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-300 text-slate-700 font-black text-[10px] tracking-wide select-none">
                          <th className="py-2.5 px-1.5 border-r border-slate-300 w-[48px] text-center uppercase">Hari</th>
                          <th className="py-2.5 px-1.5 border-r border-slate-300 w-[58px] text-center uppercase">Tanggal</th>
                          <th className="py-2.5 px-4 border-r border-slate-300 w-auto uppercase">Plan Line 1</th>
                          <th className="py-2.5 px-4 border-r border-slate-300 w-auto uppercase">Aktual {getStageDisplayLabel(selectedStage)}</th>
                          <th className="py-2.5 px-4 border-r border-slate-300 w-auto uppercase">Plan Line 2</th>
                          <th className={`py-2.5 px-4 w-auto uppercase ${hasLine3InMonth ? 'border-r border-slate-300' : ''}`}>Aktual {getStageDisplayLabel(selectedStage)}</th>
                          {hasLine3InMonth && (
                            <>
                              <th className="py-2.5 px-4 border-r border-slate-300 w-auto uppercase">Plan Line 3</th>
                              <th className="py-2.5 px-4 w-auto uppercase">Aktual {getStageDisplayLabel(selectedStage)}</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {cells.map(({ date, dateStr, isCurrentMonth }) => {
                          const dayName = getIndonesianDayName(date);
                          const dayNum = date.getDate();
                          const isHoliday = showHolidays && INDONESIAN_HOLIDAYS_SET.has(dateStr);
                          const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                          const isCustomOff = offDays.includes(dateStr);
                          const isOvtDay = ovtDays.includes(dateStr);
                          const isOffDay = (isWeekend || isHoliday || isCustomOff) && !isOvtDay;

                          const details = dayDetails[dateStr] || {
                            line1Planned: [],
                            line1Actual: [],
                            line2Planned: [],
                            line2Actual: [],
                            line3Planned: [],
                            line3Actual: []
                          };

                          let rowBgClass = '';
                          let rowTextClass = 'text-slate-900 font-extrabold';
                          if (isOffDay) {
                            if (highlightTheme === 'vibrant-red') {
                              rowBgClass = 'bg-[#FF0000] hover:bg-[#FF0000]';
                              rowTextClass = 'text-black font-extrabold';
                            } else if (highlightTheme === 'soft-rose') {
                              rowBgClass = 'bg-rose-100 hover:bg-rose-150';
                              rowTextClass = 'text-rose-950 font-bold';
                            } else {
                              rowBgClass = 'bg-slate-100 hover:bg-slate-150';
                              rowTextClass = 'text-slate-800 font-bold';
                            }
                          } else if (!isCurrentMonth) {
                            rowBgClass = 'bg-white';
                            rowTextClass = 'text-slate-900 font-extrabold';
                          }

                          const isVibrantRed = isOffDay && highlightTheme === 'vibrant-red';

                          return (
                            <tr 
                              key={dateStr} 
                              className={`${rowBgClass} ${rowTextClass} transition-colors min-h-[42px]`}
                            >
                              {/* Hari Column */}
                              <td className={`py-2 px-1.5 border-r border-slate-300 text-center text-[10.5px] font-extrabold whitespace-nowrap ${
                                isVibrantRed 
                                  ? 'text-black font-black' 
                                  : (isWeekend || isHoliday) && !isOvtDay 
                                  ? 'text-rose-600 font-extrabold' 
                                  : 'text-slate-900 font-extrabold'
                              }`}>
                                {dayName}
                              </td>

                              {/* Tanggal Column */}
                              <td className={`py-2 px-1.5 border-r border-slate-300 text-center text-[11px] font-mono font-black ${
                                isVibrantRed ? 'text-black' : 'text-slate-950'
                              }`}>
                                {dayNum}
                              </td>

                              {/* Plan Line 1 Column */}
                              <td className="py-2 px-4 border-r border-slate-300/80 font-medium text-[10.5px] whitespace-pre-wrap leading-snug">
                                {renderPOBadges(details.line1Planned, selectedStage, isVibrantRed, true, handleBadgeClick, undefined, undefined, isReadOnly)}
                              </td>

                              {/* Aktual Line 1 Column */}
                              <td className="py-2 px-4 border-r border-slate-300/80 font-medium text-[10.5px] whitespace-pre-wrap leading-snug">
                                {renderPOBadges(details.line1Actual, selectedStage, isVibrantRed, false, handleBadgeClick, undefined, undefined, isReadOnly)}
                              </td>

                              {/* Plan Line 2 Column */}
                              <td className="py-2 px-4 border-r border-slate-300/80 font-medium text-[10.5px] whitespace-pre-wrap leading-snug">
                                {renderPOBadges(details.line2Planned, selectedStage, isVibrantRed, true, handleBadgeClick, undefined, undefined, isReadOnly)}
                              </td>

                              {/* Aktual Line 2 Column */}
                              <td className={`py-2 px-4 font-medium text-[10.5px] whitespace-pre-wrap leading-snug ${hasLine3InMonth ? 'border-r border-slate-300/80' : ''}`}>
                                {renderPOBadges(details.line2Actual, selectedStage, isVibrantRed, false, handleBadgeClick, undefined, undefined, isReadOnly)}
                              </td>

                              {hasLine3InMonth && (
                                <>
                                  {/* Plan Line 3 Column */}
                                  <td className="py-2 px-4 border-r border-slate-300/80 font-medium text-[10.5px] whitespace-pre-wrap leading-snug">
                                    {renderPOBadges(details.line3Planned, selectedStage, isVibrantRed, true, handleBadgeClick, undefined, undefined, isReadOnly)}
                                  </td>

                                  {/* Aktual Line 3 Column */}
                                  <td className="py-2 px-4 font-medium text-[10.5px] whitespace-pre-wrap leading-snug">
                                    {renderPOBadges(details.line3Actual, selectedStage, isVibrantRed, false, handleBadgeClick, undefined, undefined, isReadOnly)}
                                  </td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    </div>
                  </div>

                  {/* Additional footer options (Summary & Footnotes) */}
                  <div className="grid grid-cols-12 gap-5 mt-3">
                    
                    {/* Monthly Summary Box */}
                    {showSummaryStats && (
                      <div className="col-span-6 bg-slate-50 rounded-xl p-3 border border-slate-150 flex flex-col justify-start gap-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[8px] font-black uppercase text-slate-400 tracking-wider">
                            Plan vs Actual Aggregates ({selectedStage === 'cutting' ? 'Cutting' : selectedStage === 'sewing' ? 'Sewing' : 'Finish Goods'}, Until Today)
                          </span>
                          <span className="text-[8px] text-slate-400 font-bold">
                            As of {formatFriendlyDateStr(monthStats.todayStr)}
                          </span>
                        </div>
                        
                        <div className="space-y-1.5">
                          {/* TOTAL ROW */}
                          <div className="bg-emerald-500/5 border border-emerald-500/10 rounded-lg p-2 flex items-center justify-between">
                            <div className="flex items-center space-x-1.5">
                              <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              <span className="text-[9.5px] font-black text-emerald-950 uppercase tracking-tight">TOTAL</span>
                            </div>
                            <div className="flex items-center space-x-4">
                              <div className="text-right">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Plan</span>
                                <span className="text-[11px] font-black text-slate-800 font-mono leading-tight">{monthStats.planned}</span>
                              </div>
                              <div className="text-right">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Actual</span>
                                <span className="text-[11px] font-black text-emerald-700 font-mono leading-tight">{monthStats.actual}</span>
                              </div>
                              <div className="text-right min-w-[45px]">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Fulfill</span>
                                <span className="text-[10px] font-black px-1.5 py-0.2 bg-emerald-500/10 text-emerald-700 border border-emerald-500/20 rounded font-mono">
                                  {monthStats.planned > 0 ? Math.round((monthStats.actual / monthStats.planned) * 100) : 0}%
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* LINE 1 ROW */}
                          <div className="bg-white border border-slate-150 rounded-lg p-2 flex items-center justify-between">
                            <div className="flex items-center space-x-1.5">
                              <div className="w-1.5 h-1.5 rounded-full bg-sky-500" />
                              <span className="text-[9.5px] font-extrabold text-slate-700 uppercase tracking-tight">LINE 1</span>
                            </div>
                            <div className="flex items-center space-x-4">
                              <div className="text-right">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Plan</span>
                                <span className="text-[11px] font-black text-slate-800 font-mono leading-tight">{monthStats.line1Planned}</span>
                              </div>
                              <div className="text-right">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Actual</span>
                                <span className="text-[11px] font-black text-sky-700 font-mono leading-tight">{monthStats.line1Actual}</span>
                              </div>
                              <div className="text-right min-w-[45px]">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Fulfill</span>
                                <span className={`text-[10px] font-black px-1.5 py-0.2 rounded font-mono ${
                                  monthStats.line1Planned > 0 && (monthStats.line1Actual / monthStats.line1Planned >= 1)
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-500/20'
                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                }`}>
                                  {monthStats.line1Planned > 0 ? Math.round((monthStats.line1Actual / monthStats.line1Planned) * 100) : 0}%
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* LINE 2 ROW */}
                          <div className="bg-white border border-slate-150 rounded-lg p-2 flex items-center justify-between">
                            <div className="flex items-center space-x-1.5">
                              <div className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                              <span className="text-[9.5px] font-extrabold text-slate-700 uppercase tracking-tight">LINE 2</span>
                            </div>
                            <div className="flex items-center space-x-4">
                              <div className="text-right">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Plan</span>
                                <span className="text-[11px] font-black text-slate-800 font-mono leading-tight">{monthStats.line2Planned}</span>
                              </div>
                              <div className="text-right">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Actual</span>
                                <span className="text-[11px] font-black text-indigo-700 font-mono leading-tight">{monthStats.line2Actual}</span>
                              </div>
                              <div className="text-right min-w-[45px]">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Fulfill</span>
                                <span className={`text-[10px] font-black px-1.5 py-0.2 rounded font-mono ${
                                  monthStats.line2Planned > 0 && (monthStats.line2Actual / monthStats.line2Planned >= 1)
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-500/20'
                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                }`}>
                                  {monthStats.line2Planned > 0 ? Math.round((monthStats.line2Actual / monthStats.line2Planned) * 100) : 0}%
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* LINE 3 ROW */}
                          {hasLine3InMonth && (
                          <div className="bg-white border border-slate-150 rounded-lg p-2 flex items-center justify-between">
                            <div className="flex items-center space-x-1.5">
                              <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              <span className="text-[9.5px] font-extrabold text-slate-700 uppercase tracking-tight">LINE 3</span>
                            </div>
                            <div className="flex items-center space-x-4">
                              <div className="text-right">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Plan</span>
                                <span className="text-[11px] font-black text-slate-800 font-mono leading-tight">{monthStats.line3Planned}</span>
                              </div>
                              <div className="text-right">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Actual</span>
                                <span className="text-[11px] font-black text-amber-700 font-mono leading-tight">{monthStats.line3Actual}</span>
                              </div>
                              <div className="text-right min-w-[45px]">
                                <span className="text-[7.5px] uppercase text-slate-400 block font-bold leading-none">Fulfill</span>
                                <span className={`text-[10px] font-black px-1.5 py-0.2 rounded font-mono ${
                                  monthStats.line3Planned > 0 && (monthStats.line3Actual / monthStats.line3Planned >= 1)
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-500/20'
                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                }`}>
                                  {monthStats.line3Planned > 0 ? Math.round((monthStats.line3Actual / monthStats.line3Planned) * 100) : 0}%
                                </span>
                              </div>
                            </div>
                          </div>
                          )}

                        </div>
                      </div>
                    )}

                    {/* Footnotes Box */}
                    {showFootnotes && remarks.trim() && (
                      <div className={`${showSummaryStats ? 'col-span-6' : 'col-span-12'} bg-slate-50 rounded-xl p-3.5 border border-slate-150 flex flex-col justify-start gap-2`}>
                        <span className="text-[10px] font-black uppercase text-slate-600 tracking-wider block">Official Guidelines & Remarks</span>
                        <div className="text-[12px] md:text-[13px] text-slate-900 font-bold leading-relaxed whitespace-pre-wrap">
                          {remarks}
                        </div>
                      </div>
                    )}

                    {renderDelayedNextMonthBox('sheet')}
                    {renderLateAfterPlanBox('sheet')}

                  </div>

                </div>

                {/* A4 Sheet Footer */}
                <div className="flex justify-between items-center text-[8px] font-bold text-slate-400 border-t border-slate-150 pt-3 mt-4">
                  <div className="flex items-center space-x-1.5">
                    <span>SYSTEM AUDITED BY: ISA MFG PLANNER</span>
                    <span className="text-slate-300">•</span>
                    <span>VERSION 2.5</span>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-500 font-extrabold">© RESA SAPTAHANURA</span>
                  </div>
                  <div>PAGE 1 OF 1</div>
                </div>
                </>
                )}

              </div>
            </div>

            {/* VISIBLE RESPONSIVE INTERACTIVE DASHBOARD VIEW (Modern, screen-friendly, beautiful) */}
            <div className={`${isEmbedded ? 'w-full max-w-none gap-3.5' : 'w-full max-w-[1400px] gap-6'} flex flex-col select-none animate-fade-in pb-10`}>
              
              {/* Dashboard Branding Header: Full card in Modal export preview, slim occupancy strip when Embedded */}
              {!isEmbedded ? (
                <div className="w-full bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                  <div className="flex items-center space-x-4">
                    <div className="flex-shrink-0 bg-white p-1 rounded-lg border border-slate-200 shadow-3xs flex items-center justify-center">
                      <img 
                        src={farrasiLogo} 
                        alt="ISA Logo" 
                        className="h-10 w-auto object-contain rounded"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <div>
                      <span className={`text-[10px] font-black uppercase tracking-widest ${theme.primary}`}>{activeBoardName}</span>
                      <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">{reportTitle || 'Plan vs Actual Calendar'}</h1>
                      <p className="text-xs text-slate-550 font-medium">{reportSubtitle}</p>
                    </div>
                  </div>
                  <div className="text-left md:text-right font-mono text-xs text-slate-400 space-y-1">
                    <div>DATE: {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
                    <div>FILTER: {formatMonthYearLocal(monthFilter)} • Stage: {selectedStage.toUpperCase()}</div>
                    <div className="pt-0.5 text-[11px] font-sans font-bold">
                      <span className="text-indigo-700 font-extrabold">Line 1:</span> {occupancySummary.line1Occupied} Occ • <span className={occupancySummary.line1Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-extrabold"}>{occupancySummary.line1Empty} Empty</span>
                      <span className="text-slate-300 mx-1.5">|</span>
                      <span className="text-purple-700 font-extrabold">Line 2:</span> {occupancySummary.line2Occupied} Occ • <span className={occupancySummary.line2Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-extrabold"}>{occupancySummary.line2Empty} Empty</span>
                      {hasLine3InMonth && (
                        <>
                          <span className="text-slate-300 mx-1.5">|</span>
                          <span className="text-amber-700 font-extrabold">Line 3:</span> {occupancySummary.line3Occupied} Occ • <span className={occupancySummary.line3Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-extrabold"}>{occupancySummary.line3Empty} Empty</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="w-full bg-white rounded-xl border border-slate-200 px-4 py-2 shadow-3xs flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                  <div className="flex items-center gap-2 font-mono text-slate-500">
                    <span className="font-sans font-black uppercase text-slate-800 tracking-wide">{formatMonthYearLocal(monthFilter)}</span>
                    <span className="text-slate-300">•</span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-sans font-black text-[10px] uppercase">{getStageDisplayLabel(selectedStage)}</span>
                    <span className="text-slate-300 hidden sm:inline">•</span>
                    <span className="hidden sm:inline text-[10px]">{occupancySummary.totalWorkingDays} workdays</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span>
                      <span className="text-indigo-700 font-extrabold">L1:</span> {occupancySummary.line1Occupied} Occ / <span className={occupancySummary.line1Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-extrabold"}>{occupancySummary.line1Empty} Empty</span>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      <span className="text-purple-700 font-extrabold">L2:</span> {occupancySummary.line2Occupied} Occ / <span className={occupancySummary.line2Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-extrabold"}>{occupancySummary.line2Empty} Empty</span>
                    </span>
                    {hasLine3InMonth && (
                      <>
                        <span className="text-slate-300">|</span>
                        <span>
                          <span className="text-amber-700 font-extrabold">L3:</span> {occupancySummary.line3Occupied} Occ / <span className={occupancySummary.line3Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-extrabold"}>{occupancySummary.line3Empty} Empty</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Line Workdays Occupancy Summary Banner (Collapsed by default when embedded) */}
              {(!isEmbedded || showOccupancySummary) && (
              <div className="w-full bg-white rounded-2xl border border-slate-200 p-5 shadow-3xs flex flex-col gap-3.5 select-none animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center space-x-2.5">
                    <div className="p-2 rounded-xl bg-purple-50 text-purple-600 border border-purple-200/70 shadow-3xs">
                      <Layers size={16} className="stroke-[2.5]" />
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                        <span>Line Workdays Occupancy Summary</span>
                        <span className="text-[9.5px] font-mono px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 font-extrabold">
                          {occupancySummary.targetMonth}
                        </span>
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          Basis: FG DUE DATE
                        </span>
                      </h3>
                      <p className="text-[10.5px] text-slate-400 font-medium">
                        Based on {occupancySummary.totalWorkingDays} effective manufacturing workdays per line (Mon–Fri & planned overtime, holidays & off-days excluded) • Can't Deliver = 0, unless moved to next month = still occupies
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-[10px] font-bold">
                    <span className="px-3 py-1 rounded-xl bg-slate-50 border border-slate-200 text-slate-600">
                      Total Factory Workdays: <b className="text-slate-900 font-mono font-black">{occupancySummary.totalWorkingDays} days</b>
                    </span>
                  </div>
                </div>

                {(occupancySummary.offCalendarOrders.length > 0 || occupancySummary.unmappedOrders.length > 0 || occupancySummary.movedNextMonthCount > 0) && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2 text-[10.5px] font-bold text-amber-900">
                    {occupancySummary.movedNextMonthCount > 0 && (
                      <div>{occupancySummary.movedNextMonthCount} Can't Deliver order(s) moved to next month still occupy their FG due-date day.</div>
                    )}
                    {occupancySummary.offCalendarOrders.length > 0 && (
                      <div>
                        <div>{occupancySummary.offCalendarOrders.length} order(s) due on a non-working day (weekend / holiday / off day) — not counted in occupancy:</div>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {occupancySummary.offCalendarOrders.map(o => (
                            <span key={o.id} className="font-mono text-[10px] bg-white border border-amber-200 px-2 py-0.5 rounded-lg">
                              {toUpperCase(o.orderNumber || o.id)} • {(o.dueDate || '').substring(0, 10)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {occupancySummary.unmappedOrders.length > 0 && (
                      <div>
                        <div>{occupancySummary.unmappedOrders.length} order(s) with an unknown line — not counted in {hasLine3InMonth ? 'Line 1 / Line 2 / Line 3' : 'Line 1 / Line 2'}:</div>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {occupancySummary.unmappedOrders.map(o => (
                            <span key={o.id} className="font-mono text-[10px] bg-white border border-amber-200 px-2 py-0.5 rounded-lg">
                              {toUpperCase(o.orderNumber || o.id)} • {o.line}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Occupancy Breakdown Cards */}
                <div className={`grid grid-cols-1 ${hasLine3InMonth ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'} gap-4`}>
                  {/* Line 1 Card */}
                  <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-3.5 flex flex-col justify-between hover:border-slate-300 transition-all">
                    <div className="flex justify-between items-center mb-2.5">
                      <span className="text-xs font-black text-indigo-700 uppercase tracking-wide flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-indigo-600" />
                        Line 1
                      </span>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                        occupancySummary.line1Empty === 0 
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                          : 'bg-rose-100 text-rose-800 border border-rose-200'
                      }`}>
                        {occupancySummary.line1Empty === 0 ? 'Full (0 open)' : `${occupancySummary.line1Empty} Days Open`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 my-1">
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Occupied Days</span>
                        <span className="text-xl font-black text-slate-900 font-mono">
                          {occupancySummary.line1Occupied} <span className="text-xs text-slate-400 font-normal">/ {occupancySummary.totalWorkingDays}</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Empty Days</span>
                        <span className={`text-xl font-mono ${occupancySummary.line1Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-black"}`}>
                          {occupancySummary.line1Empty} <span className="text-xs text-slate-400 font-normal">days left</span>
                        </span>
                      </div>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-200/60">
                      <div className="flex justify-between text-[10px] font-extrabold text-slate-500 mb-1">
                        <span>Occupancy Load</span>
                        <span className="font-mono text-indigo-700">{occupancySummary.line1LoadPct}%</span>
                      </div>
                      <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                        <div className="bg-indigo-600 h-full rounded-full transition-all duration-500" style={{ width: `${occupancySummary.line1LoadPct}%` }} />
                      </div>
                    </div>
                  </div>

                  {/* Line 2 Card */}
                  <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-3.5 flex flex-col justify-between hover:border-slate-300 transition-all">
                    <div className="flex justify-between items-center mb-2.5">
                      <span className="text-xs font-black text-purple-700 uppercase tracking-wide flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-purple-600" />
                        Line 2
                      </span>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                        occupancySummary.line2Empty === 0 
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                          : 'bg-rose-100 text-rose-800 border border-rose-200'
                      }`}>
                        {occupancySummary.line2Empty === 0 ? 'Full (0 open)' : `${occupancySummary.line2Empty} Days Open`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 my-1">
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Occupied Days</span>
                        <span className="text-xl font-black text-slate-900 font-mono">
                          {occupancySummary.line2Occupied} <span className="text-xs text-slate-400 font-normal">/ {occupancySummary.totalWorkingDays}</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Empty Days</span>
                        <span className={`text-xl font-mono ${occupancySummary.line2Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-black"}`}>
                          {occupancySummary.line2Empty} <span className="text-xs text-slate-400 font-normal">days left</span>
                        </span>
                      </div>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-200/60">
                      <div className="flex justify-between text-[10px] font-extrabold text-slate-500 mb-1">
                        <span>Occupancy Load</span>
                        <span className="font-mono text-purple-700">{occupancySummary.line2LoadPct}%</span>
                      </div>
                      <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                        <div className="bg-purple-600 h-full rounded-full transition-all duration-500" style={{ width: `${occupancySummary.line2LoadPct}%` }} />
                      </div>
                    </div>
                  </div>

                  {/* Line 3 Card */}
                  {hasLine3InMonth && (
                  <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-3.5 flex flex-col justify-between hover:border-slate-300 transition-all">
                    <div className="flex justify-between items-center mb-2.5">
                      <span className="text-xs font-black text-amber-700 uppercase tracking-wide flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-amber-600" />
                        Line 3
                      </span>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                        occupancySummary.line3Empty === 0 
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                          : 'bg-rose-100 text-rose-800 border border-rose-200'
                      }`}>
                        {occupancySummary.line3Empty === 0 ? 'Full (0 open)' : `${occupancySummary.line3Empty} Days Open`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 my-1">
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Occupied Days</span>
                        <span className="text-xl font-black text-slate-900 font-mono">
                          {occupancySummary.line3Occupied} <span className="text-xs text-slate-400 font-normal">/ {occupancySummary.totalWorkingDays}</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Empty Days</span>
                        <span className={`text-xl font-mono ${occupancySummary.line3Empty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-black"}`}>
                          {occupancySummary.line3Empty} <span className="text-xs text-slate-400 font-normal">days left</span>
                        </span>
                      </div>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-200/60">
                      <div className="flex justify-between text-[10px] font-extrabold text-slate-500 mb-1">
                        <span>Occupancy Load</span>
                        <span className="font-mono text-amber-700">{occupancySummary.line3LoadPct}%</span>
                      </div>
                      <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                        <div className="bg-amber-600 h-full rounded-full transition-all duration-500" style={{ width: `${occupancySummary.line3LoadPct}%` }} />
                      </div>
                    </div>
                  </div>
                  )}

                  {/* Combined Factory Capacity Card */}
                  <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-3.5 flex flex-col justify-between hover:border-slate-300 transition-all">
                    <div className="flex justify-between items-center mb-2.5">
                      <span className="text-xs font-black text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        Combined Factory Capacity
                      </span>
                      <span className="text-[10px] font-black font-mono px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-700">
                        {occupancySummary.totalSlots} Line-Days
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 my-1">
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Total Occupied</span>
                        <span className="text-xl font-black text-slate-900 font-mono">
                          {occupancySummary.totalOccupied} <span className="text-xs text-slate-400 font-normal">/ {occupancySummary.totalSlots}</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Total Empty Slots</span>
                        <span className={`text-xl font-mono ${occupancySummary.totalEmpty > 0 ? "text-rose-600 font-black" : "text-emerald-700 font-black"}`}>
                          {occupancySummary.totalEmpty} <span className="text-xs text-slate-400 font-normal">open slots</span>
                        </span>
                      </div>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-200/60">
                      <div className="flex justify-between text-[10px] font-extrabold text-slate-500 mb-1">
                        <span>Overall Utilization</span>
                        <span className="font-mono text-emerald-700">{occupancySummary.totalLoadPct}%</span>
                      </div>
                      <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                        <div className="bg-emerald-600 h-full rounded-full transition-all duration-500" style={{ width: `${occupancySummary.totalLoadPct}%` }} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              )}

              {/* Dynamic KPI Widgets Grid */}
              {showSummaryStats && (
                <div className={`grid grid-cols-1 ${hasLine3InMonth ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'} gap-5 w-full`}>
                  {/* Total Fulfill Card */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-3xs flex flex-col justify-between hover:border-slate-300 hover:shadow-xs transition-all duration-300">
                    <div className="flex justify-between items-center mb-4">
                      <span className="text-xl">📊</span>
                      <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-700 uppercase tracking-wider border border-indigo-500/20">
                        Total Fulfill
                      </span>
                    </div>
                    <div>
                      <div className="text-4.5xl font-black text-slate-900 font-mono tracking-tight leading-none mb-1">
                        {monthStats.planned > 0 ? Math.round((monthStats.actual / monthStats.planned) * 100) : 0}%
                      </div>
                      <div className="text-[10.5px] font-black text-slate-400 uppercase tracking-wider">Combined Lines</div>
                      <div className="border-t border-slate-100 mt-4 pt-3 flex justify-between text-xs font-bold text-slate-500">
                        <span>Planned: <b className="text-slate-800">{monthStats.planned}</b></span>
                        <span>Actual: <b className="text-indigo-650">{monthStats.actual}</b></span>
                      </div>
                    </div>
                  </div>

                  {/* Line 1 Card */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-3xs flex flex-col justify-between hover:border-slate-300 hover:shadow-xs transition-all duration-300">
                    <div className="flex justify-between items-center mb-4">
                      <span className="text-xl">⚡</span>
                      <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-sky-500/10 text-sky-700 uppercase tracking-wider border border-sky-500/20">
                        Line 1 Fulfill
                      </span>
                    </div>
                    <div>
                      <div className="text-4.5xl font-black text-slate-900 font-mono tracking-tight leading-none mb-1">
                        {monthStats.line1Planned > 0 ? Math.round((monthStats.line1Actual / monthStats.line1Planned) * 100) : 0}%
                      </div>
                      <div className="text-[10.5px] font-black text-slate-400 uppercase tracking-wider">Line 1 Production</div>
                      <div className="border-t border-slate-100 mt-4 pt-3 flex justify-between text-xs font-bold text-slate-500">
                        <span>Planned: <b className="text-slate-800">{monthStats.line1Planned}</b></span>
                        <span>Actual: <b className="text-sky-655">{monthStats.line1Actual}</b></span>
                      </div>
                    </div>
                  </div>

                  {/* Line 2 Card */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-3xs flex flex-col justify-between hover:border-slate-300 hover:shadow-xs transition-all duration-300">
                    <div className="flex justify-between items-center mb-4">
                      <span className="text-xl">⭐</span>
                      <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 uppercase tracking-wider border border-emerald-500/20">
                        Line 2 Fulfill
                      </span>
                    </div>
                    <div>
                      <div className="text-4.5xl font-black text-slate-900 font-mono tracking-tight leading-none mb-1">
                        {monthStats.line2Planned > 0 ? Math.round((monthStats.line2Actual / monthStats.line2Planned) * 100) : 0}%
                      </div>
                      <div className="text-[10.5px] font-black text-slate-400 uppercase tracking-wider">Line 2 Production</div>
                      <div className="border-t border-slate-100 mt-4 pt-3 flex justify-between text-xs font-bold text-slate-500">
                        <span>Planned: <b className="text-slate-800">{monthStats.line2Planned}</b></span>
                        <span>Actual: <b className="text-emerald-655">{monthStats.line2Actual}</b></span>
                      </div>
                    </div>
                  </div>

                  {/* Line 3 Card */}
                  {hasLine3InMonth && (
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-3xs flex flex-col justify-between hover:border-slate-300 hover:shadow-xs transition-all duration-300">
                    <div className="flex justify-between items-center mb-4">
                      <span className="text-xl">🔥</span>
                      <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 uppercase tracking-wider border border-amber-500/20">
                        Line 3 Fulfill
                      </span>
                    </div>
                    <div>
                      <div className="text-4.5xl font-black text-slate-900 font-mono tracking-tight leading-none mb-1">
                        {monthStats.line3Planned > 0 ? Math.round((monthStats.line3Actual / monthStats.line3Planned) * 100) : 0}%
                      </div>
                      <div className="text-[10.5px] font-black text-slate-400 uppercase tracking-wider">Line 3 Production</div>
                      <div className="border-t border-slate-100 mt-4 pt-3 flex justify-between text-xs font-bold text-slate-500">
                        <span>Planned: <b className="text-slate-800">{monthStats.line3Planned}</b></span>
                        <span>Actual: <b className="text-amber-600">{monthStats.line3Actual}</b></span>
                      </div>
                    </div>
                  </div>
                  )}
                </div>
              )}

              {/* Main Schedule View: Timeline or Table */}
              {scheduleViewMode === 'timeline' ? (
                <div className="flex flex-col gap-3">
                  {scheduleToast && (
                    <div className="bg-emerald-600 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-md flex items-center justify-between animate-fade-in">
                      <div className="flex items-center space-x-2">
                        <span className="text-base">✨</span>
                        <span>{scheduleToast}</span>
                      </div>
                      <button onClick={() => setScheduleToast(null)} className="text-white/80 hover:text-white font-black text-sm cursor-pointer">✕</button>
                    </div>
                  )}
                  {!isEmbedded && (
                    <div className="flex items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 px-3.5 py-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        Schedule View
                      </span>
                      <div className="bg-slate-100 p-0.5 rounded-lg flex items-center border border-slate-200 h-[30px]">
                        <button
                          type="button"
                          onClick={() => handleSetScheduleViewMode('table')}
                          className="px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-all cursor-pointer h-full flex items-center gap-1.5 text-slate-500 hover:text-slate-900 whitespace-nowrap"
                        >
                          <Table2 size={12} />
                          <span>Table</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetScheduleViewMode('timeline')}
                          className="px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-all cursor-pointer h-full flex items-center gap-1.5 bg-indigo-600 text-white whitespace-nowrap"
                        >
                          <CalendarRange size={12} />
                          <span>Timeline</span>
                        </button>
                      </div>
                    </div>
                  )}
                  <ScheduleTimelineView
                    orders={timelineOrders}
                    days={cells}
                    selectedStage={selectedStage}
                    monthFilter={monthFilter}
                    availableMonths={availableMonths}
                    offDays={offDays}
                    ovtDays={ovtDays}
                    showHolidays={showHolidays}
                    hasLine3={hasLine3InMonth}
                    modelLeadTimes={modelLeadTimes}
                    modelCatalogue={modelCatalogue}
                    isOrderCantDeliver={isOrderCantDeliver}
                    isOrderPlannedInMonth={isOrderInMonth}
                    onStageChange={(stg) => setSelectedStage(stg)}
                    onMonthChange={handleMonthChange}
                    buyerFilter={buyerFilter}
                    availableBuyers={buyerOptions.buyers}
                    includeNoBuyer={buyerOptions.includeNoBuyer}
                    onBuyerChange={setBuyerFilter}
                    onSelectOrder={(o) => {
                      setSelectedPOForInfo(o);
                      setHoveredPOColor(null);
                      setSelectedDetailColor(null);
                    }}
                  />
                </div>
              ) : (
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-3xs flex flex-col gap-3.5">
                {scheduleToast && (
                  <div className="bg-emerald-600 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-md flex items-center justify-between animate-fade-in">
                    <div className="flex items-center space-x-2">
                      <span className="text-base">✨</span>
                      <span>{scheduleToast}</span>
                    </div>
                    <button onClick={() => setScheduleToast(null)} className="text-white/80 hover:text-white font-black text-sm cursor-pointer">✕</button>
                  </div>
                )}

                {/* Drag & Drop Status (compact inline note when embedded, full callout in modal) */}
                {!isEmbedded ? (
                  isReadOnly ? (
                    <div className="bg-slate-100 border border-slate-200/80 rounded-xl px-3.5 py-2 flex items-center space-x-2 text-xs text-slate-650">
                      <Info size={14} className="text-slate-500 shrink-0" />
                      <span><strong>View-Only Mode:</strong> Schedule modification via drag & drop is restricted for viewers.</span>
                    </div>
                  ) : selectedStage === 'fg' ? (
                    <div className="bg-indigo-50/80 border border-indigo-200/80 rounded-xl px-3.5 py-2 flex items-center justify-between text-xs text-indigo-900 shadow-2xs">
                      <div className="flex items-center space-x-2">
                        <span className="flex h-2 w-2 rounded-full bg-indigo-600 animate-pulse" />
                        <span><strong>Kanban Drag & Drop Active:</strong> Drag any <strong>Finish Goods Plan order pill</strong> (e.g. :: handle) to any date or line column to reschedule. Cutting & Sewing dates auto-recalculate!</span>
                      </div>
                      {draggingOrderNumber && (
                        <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white font-black text-[10px] animate-bounce shrink-0 ml-2">
                          Dragging PO: {draggingOrderNumber}...
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl px-3.5 py-2 flex items-center space-x-2 text-xs text-amber-900">
                      <Info size={14} className="text-amber-600 shrink-0" />
                      <span><strong>Schedule Revision Rule:</strong> Only Finish Goods Plan stage pills can be moved freely. Switch to <strong>Finish Goods</strong> stage above to adjust dates.</span>
                    </div>
                  )
                ) : draggingOrderNumber ? (
                  <div className="bg-indigo-600 text-white rounded-xl px-3.5 py-1.5 flex items-center justify-between text-xs font-bold shadow-xs">
                    <span>Drop PO {draggingOrderNumber} onto a date &amp; line column to reschedule</span>
                  </div>
                ) : null}

                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className={`text-sm font-black uppercase tracking-wider flex items-center gap-2 ${theme.primary}`}>
                      <span>📅</span> Tabular Sequential Calendar ({getStageDisplayLabel(selectedStage)})
                    </h3>
                    {!isEmbedded && (
                      <div className="bg-slate-100 p-0.5 rounded-lg flex items-center border border-slate-200 h-[28px]">
                        <button
                          type="button"
                          onClick={() => handleSetScheduleViewMode('table')}
                          className="px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer h-full flex items-center gap-1 bg-white text-slate-900 border border-slate-200 whitespace-nowrap"
                        >
                          <Table2 size={11} />
                          <span>Table</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetScheduleViewMode('timeline')}
                          className="px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer h-full flex items-center gap-1 text-slate-500 hover:text-slate-900 border border-transparent whitespace-nowrap"
                        >
                          <CalendarRange size={11} />
                          <span>Timeline</span>
                        </button>
                      </div>
                    )}
                    {isEmbedded && !isReadOnly && (
                      <span className="text-[10px] font-semibold text-slate-400">
                        {selectedStage === 'fg' ? '• Drag Plan pills to reschedule' : '• Switch to Finish Goods to drag-reschedule'}
                      </span>
                    )}
                  </div>
                  
                  {/* Dynamic Status Legend */}
                  <div className="flex flex-wrap gap-1.5 items-center text-[10px] font-extrabold text-slate-500">
                    <span className="text-slate-400 uppercase text-[8.5px] font-black tracking-wider mr-1">Status Legend:</span>
                    <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-extrabold shadow-3xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                      <span>Start</span>
                    </span>
                    <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-150 font-extrabold shadow-3xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                      <span>Cutting</span>
                    </span>
                    <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-orange-50 text-orange-800 border border-orange-150 font-extrabold shadow-3xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                      <span>Sewing</span>
                    </span>
                    <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-150 font-extrabold shadow-3xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      <span>Finish Good</span>
                    </span>
                    <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 border border-purple-200 font-extrabold shadow-3xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-purple-500" />
                      <span>Unplan</span>
                    </span>
                    <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-amber-400 text-amber-950 border border-amber-500 font-extrabold shadow-3xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-950 animate-pulse" />
                      <span>Delivered Next Month</span>
                    </span>
                    <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-red-50 text-red-800 border border-red-300 font-extrabold shadow-3xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                      <span>Other Month Plan</span>
                    </span>
                    <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-rose-600 text-white border border-rose-700 font-extrabold shadow-3xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                      <span>Cannot Deliver</span>
                    </span>
                  </div>
                </div>

                {/* Table wrapper sized to container so no horizontal scroll is needed */}
                <div className="w-full overflow-x-auto rounded-xl border border-slate-150 relative">
                  <div ref={calendarTableContainerRef} className="relative w-full">
                    <table className="w-full text-left border-collapse table-fixed">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-650 font-black text-[10.5px] tracking-wider uppercase select-none">
                          <th className="py-2.5 px-1 border-r border-slate-200 w-[42px] text-center">Hari</th>
                          <th className="py-2.5 px-1 border-r border-slate-200 w-[36px] text-center font-mono">Tgl</th>
                          <th className="py-2.5 px-2 border-r border-slate-200 w-auto">Plan Line 1</th>
                          <th className="py-2.5 px-2 border-r border-slate-200 w-auto">Aktual Line 1</th>
                          <th className="py-2.5 px-2 border-r border-slate-200 w-auto">Plan Line 2</th>
                          <th className={`py-2.5 px-2 w-auto ${hasLine3InMonth ? 'border-r border-slate-200' : ''}`}>Aktual Line 2</th>
                          {hasLine3InMonth && (
                            <>
                              <th className="py-2.5 px-2 border-r border-slate-200 w-auto">Plan Line 3</th>
                              <th className="py-2.5 px-2 w-auto">Aktual Line 3</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {cells.map(({ date, dateStr, isCurrentMonth }) => {
                          const dayName = getIndonesianDayName(date);
                          const dayNum = date.getDate();
                          const isHoliday = showHolidays && INDONESIAN_HOLIDAYS_SET.has(dateStr);
                          const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                          const isCustomOff = offDays.includes(dateStr);
                          const isOvtDay = ovtDays.includes(dateStr);
                          const isOffDay = (isWeekend || isHoliday || isCustomOff) && !isOvtDay;

                          const details = dayDetails[dateStr] || {
                            line1Planned: [],
                            line1Actual: [],
                            line2Planned: [],
                            line2Actual: [],
                            line3Planned: [],
                            line3Actual: []
                          };

                          let rowBgClass = '';
                          let rowTextClass = 'text-slate-900 font-extrabold';
                          if (isOffDay) {
                            if (highlightTheme === 'vibrant-red') {
                              rowBgClass = 'bg-[#FF0000] hover:bg-[#FF0000]';
                              rowTextClass = 'text-black font-extrabold';
                            } else if (highlightTheme === 'soft-rose') {
                              rowBgClass = 'bg-rose-100 hover:bg-rose-150';
                              rowTextClass = 'text-rose-950 font-bold';
                            } else {
                              rowBgClass = 'bg-slate-100 hover:bg-slate-150';
                              rowTextClass = 'text-slate-800 font-bold';
                            }
                          } else if (!isCurrentMonth) {
                            rowBgClass = 'bg-white';
                            rowTextClass = 'text-slate-900 font-extrabold';
                          }

                          const isVibrantRed = isOffDay && highlightTheme === 'vibrant-red';
                          const isStageFG = selectedStage === 'fg' && !isReadOnly;
                          const isLine1Over = dragOverTarget?.dateStr === dateStr && dragOverTarget?.line === 'Line 1';
                          const isLine2Over = dragOverTarget?.dateStr === dateStr && dragOverTarget?.line === 'Line 2';
                          const isLine3Over = dragOverTarget?.dateStr === dateStr && dragOverTarget?.line === 'Line 3';

                          return (
                            <tr 
                              key={dateStr} 
                              className={`${rowBgClass} ${rowTextClass} transition-colors min-h-[46px] hover:bg-slate-50/50`}
                            >
                              {/* Hari Column */}
                              <td className={`py-2.5 px-1 border-r border-slate-100 text-center text-xs font-extrabold whitespace-nowrap ${
                                isVibrantRed ? 'text-black font-black' : (isWeekend || isHoliday) && !isOvtDay ? 'text-rose-600 font-extrabold' : 'text-slate-900 font-extrabold'
                              }`}>
                                {dayName}
                              </td>

                              {/* Tanggal Column */}
                              <td className={`py-2.5 px-1 border-r border-slate-100 text-center text-xs font-mono font-black ${
                                isVibrantRed ? 'text-black' : 'text-slate-950'
                              }`}>
                                {dayNum}
                              </td>

                              {/* Plan Line 1 Column */}
                              <td 
                                className={`py-2.5 px-2 border-r border-slate-100 font-medium text-xs transition-all relative ${
                                  isStageFG ? 'hover:bg-emerald-500/10 cursor-pointer' : ''
                                } ${
                                  isLine1Over
                                    ? 'bg-emerald-100/90 ring-2 ring-emerald-500 ring-inset font-bold shadow-inner'
                                    : ''
                                }`}
                                onDragOver={(e) => {
                                  if (isStageFG) {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                  }
                                }}
                                onDragEnter={(e) => {
                                  if (isStageFG) {
                                    e.preventDefault();
                                    setDragOverTarget({ dateStr, line: 'Line 1' });
                                  }
                                }}
                                onDragLeave={(e) => {
                                  if (isStageFG) {
                                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                      setDragOverTarget(null);
                                    }
                                  }
                                }}
                                onDrop={(e) => {
                                  if (isStageFG) {
                                    e.preventDefault();
                                    setDragOverTarget(null);
                                    handleDropOrder(dateStr, 'Line 1');
                                  }
                                }}
                              >
                                {renderPOBadges(details.line1Planned, selectedStage, isVibrantRed, true, handleBadgeClick, handleDragStartPill, handleDragEndPill, isReadOnly, hoveredOrderNumber, handleHoverPill, handleLeavePill)}
                              </td>

                              {/* Aktual Line 1 Column */}
                              <td className="py-2.5 px-2 border-r border-slate-100 font-medium text-xs">
                                {renderPOBadges(details.line1Actual, selectedStage, isVibrantRed, false, handleBadgeClick, undefined, undefined, isReadOnly, hoveredOrderNumber, handleHoverPill, handleLeavePill)}
                              </td>

                              {/* Plan Line 2 Column */}
                              <td 
                                className={`py-2.5 px-2 border-r border-slate-100 font-medium text-xs transition-all relative ${
                                  isStageFG ? 'hover:bg-emerald-500/10 cursor-pointer' : ''
                                } ${
                                  isLine2Over
                                    ? 'bg-emerald-100/90 ring-2 ring-emerald-500 ring-inset font-bold shadow-inner'
                                    : ''
                                }`}
                                onDragOver={(e) => {
                                  if (isStageFG) {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                  }
                                }}
                                onDragEnter={(e) => {
                                  if (isStageFG) {
                                    e.preventDefault();
                                    setDragOverTarget({ dateStr, line: 'Line 2' });
                                  }
                                }}
                                onDragLeave={(e) => {
                                  if (isStageFG) {
                                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                      setDragOverTarget(null);
                                    }
                                  }
                                }}
                                onDrop={(e) => {
                                  if (isStageFG) {
                                    e.preventDefault();
                                    setDragOverTarget(null);
                                    handleDropOrder(dateStr, 'Line 2');
                                  }
                                }}
                              >
                                {renderPOBadges(details.line2Planned, selectedStage, isVibrantRed, true, handleBadgeClick, handleDragStartPill, handleDragEndPill, isReadOnly, hoveredOrderNumber, handleHoverPill, handleLeavePill)}
                              </td>

                              {/* Aktual Line 2 Column */}
                              <td className={`py-2.5 px-2 font-medium text-xs ${hasLine3InMonth ? 'border-r border-slate-100' : ''}`}>
                                {renderPOBadges(details.line2Actual, selectedStage, isVibrantRed, false, handleBadgeClick, undefined, undefined, isReadOnly, hoveredOrderNumber, handleHoverPill, handleLeavePill)}
                              </td>

                              {hasLine3InMonth && (
                                <>
                                  {/* Plan Line 3 Column */}
                                  <td 
                                    className={`py-2.5 px-2 border-r border-slate-100 font-medium text-xs transition-all relative ${
                                      isStageFG ? 'hover:bg-emerald-500/10 cursor-pointer' : ''
                                    } ${
                                      isLine3Over
                                        ? 'bg-emerald-100/90 ring-2 ring-emerald-500 ring-inset font-bold shadow-inner'
                                        : ''
                                    }`}
                                    onDragOver={(e) => {
                                      if (isStageFG) {
                                        e.preventDefault();
                                        e.dataTransfer.dropEffect = 'move';
                                      }
                                    }}
                                    onDragEnter={(e) => {
                                      if (isStageFG) {
                                        e.preventDefault();
                                        setDragOverTarget({ dateStr, line: 'Line 3' });
                                      }
                                    }}
                                    onDragLeave={(e) => {
                                      if (isStageFG) {
                                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                          setDragOverTarget(null);
                                        }
                                      }
                                    }}
                                    onDrop={(e) => {
                                      if (isStageFG) {
                                        e.preventDefault();
                                        setDragOverTarget(null);
                                        handleDropOrder(dateStr, 'Line 3');
                                      }
                                    }}
                                  >
                                    {renderPOBadges(details.line3Planned, selectedStage, isVibrantRed, true, handleBadgeClick, handleDragStartPill, handleDragEndPill, isReadOnly, hoveredOrderNumber, handleHoverPill, handleLeavePill)}
                                  </td>

                                  {/* Aktual Line 3 Column */}
                                  <td className="py-2.5 px-2 font-medium text-xs">
                                    {renderPOBadges(details.line3Actual, selectedStage, isVibrantRed, false, handleBadgeClick, undefined, undefined, isReadOnly, hoveredOrderNumber, handleHoverPill, handleLeavePill)}
                                  </td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    {/* Dynamic connecting line directing from hovered pill to its Plan/Actual counterpart */}
                    {connectionLineCoords && (
                      <svg
                        className="absolute inset-0 pointer-events-none w-full h-full z-30 overflow-visible"
                        style={{ width: '100%', height: '100%' }}
                      >
                        <defs>
                          <filter id="calendar-purple-glow" x="-20%" y="-20%" width="140%" height="140%">
                            <feDropShadow dx="0" dy="1" stdDeviation="1.5" floodColor="#7c3aed" floodOpacity="0.4" />
                          </filter>
                          <marker
                            id="calendar-counterpart-arrow"
                            viewBox="0 0 10 10"
                            refX="7"
                            refY="5"
                            markerWidth="5.5"
                            markerHeight="5.5"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#7c3aed" />
                          </marker>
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

                        {/* Main purple line pointing toward counterpart */}
                        <line
                          x1={connectionLineCoords.x1}
                          y1={connectionLineCoords.y1}
                          x2={connectionLineCoords.x2}
                          y2={connectionLineCoords.y2}
                          stroke="#7c3aed"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          markerEnd="url(#calendar-counterpart-arrow)"
                          filter="url(#calendar-purple-glow)"
                        />

                        {/* Origin node on hovered pill */}
                        <circle
                          cx={connectionLineCoords.x1}
                          cy={connectionLineCoords.y1}
                          r="3.5"
                          fill="#7c3aed"
                          stroke="#ffffff"
                          strokeWidth="1.5"
                        />
                      </svg>
                    )}

                    {/* Floating Tooltip informing where counterpart is when far away or outside calendar filter */}
                    {hoveredPillTooltip && (
                      <div
                        className="absolute pointer-events-none z-40 transform -translate-x-1/2 -translate-y-full mb-2 transition-all duration-150 animate-in fade-in zoom-in-95"
                        style={{
                          left: hoveredPillTooltip.x,
                          top: Math.max(hoveredPillTooltip.y - 8, 32),
                        }}
                      >
                        <div className="bg-slate-900/95 text-white text-[11px] font-black px-3 py-1.5 rounded-xl shadow-2xl border border-indigo-500/50 flex items-center gap-1.5 whitespace-nowrap backdrop-blur-xs">
                          <span className="text-amber-400">{hoveredPillTooltip.icon}</span>
                          <span className="text-slate-300 font-extrabold">{hoveredPillTooltip.label}:</span>
                          <span className="text-amber-300 font-mono font-black">{hoveredPillTooltip.dateStr}</span>
                          {hoveredPillTooltip.extra && (
                            <span className="text-slate-300 font-bold text-[9px] bg-indigo-950/80 px-2 py-0.5 rounded-full border border-indigo-500/30">
                              {hoveredPillTooltip.extra}
                            </span>
                          )}
                        </div>
                        <div className="w-2.5 h-2.5 bg-slate-900 border-r border-b border-indigo-500/50 rotate-45 mx-auto -mt-1.5" />
                      </div>
                    )}
                  </div>
                </div>
              </div>
              )}

              {renderDelayedNextMonthBox('card')}
              {renderLateAfterPlanBox('card')}

              {/* Guidelines & Remarks Card */}
              {showFootnotes && remarks.trim() && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 flex flex-col gap-3">
                  <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
                    <span>💬</span> Official Guidelines & Remarks
                  </span>
                  <div className="text-xs text-slate-800 font-medium leading-relaxed whitespace-pre-wrap">
                    {remarks}
                  </div>
                  <div className="border-t border-slate-200/60 pt-4 mt-2 flex flex-col sm:flex-row justify-between items-start sm:items-center text-[10px] font-bold text-slate-400 gap-2">
                    <span>SYSTEM AUDITED BY: ISA MFG PLANNER</span>
                    <span>VERSION 2.5 • PAGE 1 OF 1</span>
                  </div>
                </div>
              )}

            </div>

            </div>

          </div>

        </div>

      </div>
  );

  const renderPOInfoWindow = () => {
    if (!selectedPOForInfo) return null;
    return (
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
        onDeleteOrder={
          !isReadOnly && onDeleteOrder && !selectedPOForInfo.isArchived
            ? (orderId) => {
                const deletedLabel = toUpperCase(selectedPOForInfo.orderNumber || orderId);
                onDeleteOrder(orderId);
                setSelectedPOForInfo(null);
                setHoveredPOColor(null);
                setSelectedDetailColor(null);
                setScheduleToast(`Deleted #${deletedLabel} from schedule & board.`);
              }
            : undefined
        }
      />
    );
  };

  if (isEmbedded) {
    return (
      <>
        {renderContent}
        {renderPOInfoWindow()}
      </>
    );
  }

  return (
    <div
      className="fixed inset-0 bg-slate-950/85 backdrop-blur-xs z-50 flex items-center justify-center p-2 md:p-4 overflow-hidden animate-fade-in"
      onClick={onClose}
    >
      {renderContent}
      {renderPOInfoWindow()}
    </div>
  );
}
