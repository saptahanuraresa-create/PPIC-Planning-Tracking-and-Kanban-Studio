import React, { useRef, useState, useEffect, useMemo } from 'react';
import { toPng, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { 
  X, Download, FileText, Image, 
  Layers, Printer, 
  TrendingUp, Activity, Clock, Sparkles, Filter, AlertTriangle,
  Scissors, FileSpreadsheet
} from 'lucide-react';
import { ProductionOrder, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import * as XLSX from 'xlsx';
import { toUpperCase } from '../utils/textHelper';
import { formatLocalDate } from '../utils/dateHelper';
import { isCmtOrder } from '../utils/modelHelper';
import { calculateOrderLifecycle } from './LifecycleReport';
import { YearMonthPicker } from './YearMonthPicker';
import { APP_LOGO as farrasiLogo } from '../constants/logo';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface StylizedStayReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: ProductionOrder[];
  selectedMonthFilter?: string;
  selectedLineFilter?: string;
  offDays?: string[];
  ovtDays?: string[];
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  onOrderClick?: (orderNumber: string) => void;
}

type AccentColor = 'indigo' | 'emerald' | 'rose' | 'amber' | 'slate' | 'violet';

interface ColorTheme {
  primary: string;
  bg: string;
  border: string;
  badge: string;
  gradient: string;
  checkbox: string;
  accentHex: string;
}

const COLOR_THEMES: Record<AccentColor, ColorTheme> = {
  indigo: {
    primary: 'text-indigo-600',
    bg: 'bg-indigo-50/50',
    border: 'border-indigo-100',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-150',
    gradient: 'from-indigo-600 to-violet-600',
    checkbox: 'bg-indigo-600 border-indigo-600',
    accentHex: '#4f46e5'
  },
  emerald: {
    primary: 'text-emerald-600',
    bg: 'bg-emerald-50/50',
    border: 'border-emerald-100',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-150',
    gradient: 'from-emerald-600 to-teal-600',
    checkbox: 'bg-emerald-600 border-emerald-600',
    accentHex: '#10b981'
  },
  rose: {
    primary: 'text-rose-600',
    bg: 'bg-rose-50/50',
    border: 'border-rose-100',
    badge: 'bg-rose-50 text-rose-700 border-rose-150',
    gradient: 'from-rose-600 to-pink-600',
    checkbox: 'bg-rose-600 border-rose-600',
    accentHex: '#f43f5e'
  },
  amber: {
    primary: 'text-amber-600',
    bg: 'bg-amber-50/50',
    border: 'border-amber-100',
    badge: 'bg-amber-50 text-amber-800 border-amber-150',
    gradient: 'from-amber-500 to-orange-600',
    checkbox: 'bg-amber-500 border-amber-500',
    accentHex: '#f59e0b'
  },
  violet: {
    primary: 'text-violet-600',
    bg: 'bg-violet-50/50',
    border: 'border-violet-100',
    badge: 'bg-violet-50 text-violet-700 border-violet-150',
    gradient: 'from-violet-600 to-fuchsia-600',
    checkbox: 'bg-violet-600 border-violet-600',
    accentHex: '#8b5cf6'
  },
  slate: {
    primary: 'text-slate-700',
    bg: 'bg-slate-100/70',
    border: 'border-slate-200',
    badge: 'bg-slate-100 text-slate-800 border-slate-250',
    gradient: 'from-slate-700 to-slate-900',
    checkbox: 'bg-slate-700 border-slate-700',
    accentHex: '#475569'
  }
};

export default function StylizedStayReportModal({
  isOpen,
  onClose,
  orders,
  selectedMonthFilter = 'All',
  selectedLineFilter = 'All',
  offDays = [],
  ovtDays = [],
  modelLeadTimes,
  modelCatalogue,
  onOrderClick
}: StylizedStayReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);

  // Customizer Controls State
  const [reportTitle, setReportTitle] = useState('Monthly Workstation Stay & Bottleneck Analysis');
  const [reportSubtitle, setReportSubtitle] = useState('Production Latency & Station Residence Summary');
  const [accentColor, setAccentColor] = useState<AccentColor>('indigo');
  const [monthFilter, setMonthFilter] = useState<string>('All');
  const [lineFilter, setLineFilter] = useState<string>('All');
  
  // Section visibility toggles
  const [showHeroBottlenecks, setShowHeroBottlenecks] = useState(true);
  const [showSummaryStats, setShowSummaryStats] = useState(true);
  const [showCuttingTable, setShowCuttingTable] = useState(true);
  const [showSewingTable, setShowSewingTable] = useState(true);
  const [showLineBreakdown, setShowLineBreakdown] = useState(true);
  const [showNotes, setShowNotes] = useState(true);
  const [notes, setNotes] = useState(
    '1. Cutting Stay: Measured from actual cutting start date until actual sewing start date.\n2. Sewing Stay: Measured from actual sewing start date until actual finish good completion date.\n3. Bottleneck Analysis: Highlights purchase orders exceeding target lead-time thresholds for early intervention.'
  );

  const [isExporting, setIsExporting] = useState(false);
  const [exportType, setExportType] = useState<'PDF' | 'JPG' | 'EXCEL' | null>(null);

  // Sync props on open
  useEffect(() => {
    if (isOpen) {
      if (selectedMonthFilter) setMonthFilter(selectedMonthFilter);
      if (selectedLineFilter) setLineFilter(selectedLineFilter);
    }
  }, [isOpen, selectedMonthFilter, selectedLineFilter]);

  // Format month helper
  const formatMonthYearLocal = (yearMonthStr: string): string => {
    if (yearMonthStr === 'All') return 'All Months';
    const parts = yearMonthStr.split('-');
    const year = parts[0];
    const month = parts[1];
    if (!year || !month) return yearMonthStr;
    const date = new Date(Number(year), Number(month) - 1, 1);
    return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  };

  // Dynamically extract available months
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    orders.forEach(o => {
      if (o.dueDate && o.dueDate.length >= 7) set.add(o.dueDate.substring(0, 7));
      if (!isCmtOrder(o, modelLeadTimes, modelCatalogue) && o.actualCuttingStart && o.actualCuttingStart.length >= 7) set.add(o.actualCuttingStart.substring(0, 7));
      if (o.actualSewingStart && o.actualSewingStart.length >= 7) set.add(o.actualSewingStart.substring(0, 7));
      if (o.actualFGFinishDate && o.actualFGFinishDate.length >= 7) set.add(o.actualFGFinishDate.substring(0, 7));
    });
    return ['All', ...Array.from(set).sort()];
  }, [orders, modelLeadTimes, modelCatalogue]);

  // Dynamically compile available lines
  const availableLines = useMemo(() => {
    const set = new Set<string>();
    orders.forEach(o => {
      if (o.line) set.add(o.line);
    });
    return ['All', ...Array.from(set).sort()];
  }, [orders]);

  // Calculate lifecycles for filtered orders
  const filteredLifecycles = useMemo(() => {
    const lifecycles = orders.map(o => calculateOrderLifecycle(o, offDays, ovtDays, modelLeadTimes, modelCatalogue));
    
    return lifecycles.filter(item => {
      const matchesLine = lineFilter === 'All' || item.line === lineFilter;
      const matchesMonth = monthFilter === 'All' || (item.dueDate || '').substring(0, 7) === monthFilter;
      return matchesLine && matchesMonth;
    });
  }, [orders, offDays, ovtDays, modelLeadTimes, modelCatalogue, monthFilter, lineFilter]);

  // Helper duration formatter
  const formatDurationHuman = (ms: number) => {
    if (ms <= 0) return '0 hrs';
    const totalHours = Math.round(ms / (1000 * 60 * 60));
    if (totalHours < 24) {
      return `${totalHours} hrs`;
    }
    const days = Math.floor(totalHours / 24);
    const remainingHours = totalHours % 24;
    return remainingHours > 0 ? `${days}d ${remainingHours}h` : `${days}d`;
  };

  // Date and Time Clean Formatter
  const formatDisplayDateTime = (dateStr: string | null | undefined): string => {
    if (!dateStr) return '—';
    const trimmed = dateStr.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }

    const d = new Date(trimmed);
    if (isNaN(d.getTime())) return trimmed;

    const pad = (n: number) => String(n).padStart(2, '0');
    const year = d.getFullYear();
    const month = pad(d.getMonth() + 1);
    const day = pad(d.getDate());
    const hours = pad(d.getHours());
    const minutes = pad(d.getMinutes());

    if (hours === '00' && minutes === '00') {
      return `${year}-${month}-${day}`;
    }
    return `${year}-${month}-${day} ${hours}:${minutes}`;
  };

  // Visual severity indicator based purely on stay duration
  // Bottleneck tables are ranked by duration; duration itself is the signal worth color-coding
  const getStayDurationSeverity = (ms: number, stage: 'cutting' | 'sewing') => {
    const hours = ms / (1000 * 60 * 60);
    // Thresholds: Cutting stays > 5 days (120h) = Critical, > 3 days (72h) = Elevated, else Normal
    // Sewing stays > 7 days (168h) = Critical, > 4 days (96h) = Elevated, else Normal
    const criticalThreshold = stage === 'cutting' ? 120 : 168;
    const warningThreshold = stage === 'cutting' ? 72 : 96;

    if (hours >= criticalThreshold) {
      return {
        badge: 'bg-rose-100 text-rose-800 border-rose-200 ring-1 ring-rose-300/60 font-black',
        text: 'text-rose-700',
        bg: 'bg-rose-50/50',
        dot: 'bg-rose-500',
        label: 'Critical'
      };
    }
    if (hours >= warningThreshold) {
      return {
        badge: 'bg-amber-100 text-amber-900 border-amber-200 font-black',
        text: 'text-amber-800',
        bg: 'bg-amber-50/40',
        dot: 'bg-amber-500',
        label: 'Elevated'
      };
    }
    return {
      badge: 'bg-emerald-50 text-emerald-800 border-emerald-200 font-bold',
      text: 'text-emerald-700',
      bg: 'bg-emerald-50/20',
      dot: 'bg-emerald-500',
      label: 'Normal'
    };
  };

  // Contextual, muted schedule adherence pill for spotlight cards
  // Differentiates in-progress live projections vs settled completed stage outcomes
  const getSpotlightScheduleAdherence = (
    order: {
      status: string;
      cuttingDate: string | null;
      sewingDate: string | null;
      finishGoodDate: string | null;
      cuttingDueDate: string | null;
      sewingDueDate: string | null;
      cuttingPVA: string;
      sewingPVA: string;
    },
    stage: 'cutting' | 'sewing'
  ) => {
    // For Cutting card:
    // If sewingDate exists or status is beyond Cutting (e.g. Sewing, Finish Good, Completed),
    // then Cutting stage is completed -> it started sewing on order.sewingDate!
    // If still in Cutting, it hasn't reached sewing yet (live in-progress).
    if (stage === 'cutting') {
      const isCompleted = Boolean(order.sewingDate) || ['Sewing', 'Finish Good', 'Completed'].includes(order.status);
      const targetDateFormatted = formatDisplayDateTime(order.cuttingDueDate);

      if (!isCompleted) {
        // Still in progress mid-cutting
        const startDateFormatted = formatDisplayDateTime(order.cuttingDate);
        return {
          isLiveProjection: true,
          label: `Projected: Cutting started ${startDateFormatted}`,
          subDetail: targetDateFormatted !== '—' ? `Target: ${targetDateFormatted}` : null,
          pva: order.cuttingPVA
        };
      }

      // Settled / completed stage
      const pvaLabel = order.cuttingPVA === 'Early'
        ? 'Cutting Completed Early'
        : order.cuttingPVA === 'Late'
        ? 'Cutting Completed Late'
        : 'Cutting On Time';

      return {
        isLiveProjection: false,
        label: pvaLabel,
        subDetail: targetDateFormatted !== '—' ? `Target: ${targetDateFormatted}` : null,
        pva: order.cuttingPVA
      };
    }

    // For Sewing card:
    // If finishGoodDate exists or status is Finish Good / Completed,
    // then Sewing stage has actually completed.
    // If status is Sewing (or earlier), the order hasn't reached Finish Good yet -> live projection!
    const isCompleted = Boolean(order.finishGoodDate) || ['Finish Good', 'Completed'].includes(order.status);
    const targetDateFormatted = formatDisplayDateTime(order.sewingDueDate);

    if (!isCompleted) {
      // In-progress: mid-cutting-to-sewing or mid-sewing
      const sewStartFormatted = formatDisplayDateTime(order.sewingDate);
      return {
        isLiveProjection: true,
        label: `Projected: Sewing started ${sewStartFormatted}`,
        subDetail: targetDateFormatted !== '—' ? `Target: ${targetDateFormatted}` : null,
        pva: order.sewingPVA
      };
    }

    // Settled / completed stage (e.g. Finish Good / Completed)
    const pvaLabel = order.sewingPVA === 'Early'
      ? 'Sewing Completed Early'
      : order.sewingPVA === 'Late'
      ? 'Sewing Completed Late'
      : 'Sewing On Time';

    return {
      isLiveProjection: false,
      label: pvaLabel,
      subDetail: targetDateFormatted !== '—' ? `Target: ${targetDateFormatted}` : null,
      pva: order.sewingPVA
    };
  };

  // Statistical calculations & Longest Stays
  const stats = useMemo(() => {
    const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000; // 48 hours in milliseconds

    // For cutting: only count POs that are already in sewing OR have a cutting stay > 2 days (skip CMT orders)
    const cuttingItems = filteredLifecycles.filter(l => {
      if (l.cuttingDueDate === '' || !l.cuttingDate || l.cuttingDurationMs <= 0) return false;
      const inSewing = l.sewingDate !== null;
      const isMoreThan2Days = l.cuttingDurationMs > TWO_DAYS_MS;
      return inSewing || isMoreThan2Days;
    });

    // For sewing: only count POs that are already in FG OR have a sewing stay > 2 days
    const sewingItems = filteredLifecycles.filter(l => {
      if (!l.sewingDate || l.sewingDurationMs <= 0) return false;
      const inFG = l.finishGoodDate !== null;
      const isMoreThan2Days = l.sewingDurationMs > TWO_DAYS_MS;
      return inFG || isMoreThan2Days;
    });

    const completedItems = filteredLifecycles.filter(l => l.finishGoodDate !== null && l.totalLeadTimeMs > 0);

    const avgCuttingMs = cuttingItems.length > 0
      ? cuttingItems.reduce((acc, curr) => acc + curr.cuttingDurationMs, 0) / cuttingItems.length
      : 0;

    const avgSewingMs = sewingItems.length > 0
      ? sewingItems.reduce((acc, curr) => acc + curr.sewingDurationMs, 0) / sewingItems.length
      : 0;

    const avgTotalLeadTimeMs = completedItems.length > 0
      ? completedItems.reduce((acc, curr) => acc + curr.totalLeadTimeMs, 0) / completedItems.length
      : 0;

    // Cutting Stays (Longest & Fastest)
    const sortedCuttingLongest = [...cuttingItems].sort((a, b) => b.cuttingDurationMs - a.cuttingDurationMs);
    const sortedCuttingFastest = [...cuttingItems].sort((a, b) => a.cuttingDurationMs - b.cuttingDurationMs);
    const longestCuttingOrder = sortedCuttingLongest[0] || null;

    // Sewing Stays (Longest & Fastest)
    const sortedSewingLongest = [...sewingItems].sort((a, b) => b.sewingDurationMs - a.sewingDurationMs);
    const sortedSewingFastest = [...sewingItems].sort((a, b) => a.sewingDurationMs - b.sewingDurationMs);
    const longestSewingOrder = sortedSewingLongest[0] || null;

    // Line breakdown calculation
    const lineStatsMap: Record<string, { cuttingSum: number; cuttingCount: number; sewingSum: number; sewingCount: number; longestPo: string; maxStay: number }> = {};
    
    cuttingItems.forEach(item => {
      const line = item.line || 'Unassigned';
      if (!lineStatsMap[line]) {
        lineStatsMap[line] = { cuttingSum: 0, cuttingCount: 0, sewingSum: 0, sewingCount: 0, longestPo: '', maxStay: 0 };
      }
      lineStatsMap[line].cuttingSum += item.cuttingDurationMs;
      lineStatsMap[line].cuttingCount += 1;
      if (item.cuttingDurationMs > lineStatsMap[line].maxStay) {
        lineStatsMap[line].maxStay = item.cuttingDurationMs;
        lineStatsMap[line].longestPo = item.orderNumber;
      }
    });

    sewingItems.forEach(item => {
      const line = item.line || 'Unassigned';
      if (!lineStatsMap[line]) {
        lineStatsMap[line] = { cuttingSum: 0, cuttingCount: 0, sewingSum: 0, sewingCount: 0, longestPo: '', maxStay: 0 };
      }
      lineStatsMap[line].sewingSum += item.sewingDurationMs;
      lineStatsMap[line].sewingCount += 1;
      if (item.sewingDurationMs > lineStatsMap[line].maxStay) {
        lineStatsMap[line].maxStay = item.sewingDurationMs;
        lineStatsMap[line].longestPo = item.orderNumber;
      }
    });

    return {
      avgCuttingMs,
      avgSewingMs,
      avgTotalLeadTimeMs,
      longestCuttingOrder,
      longestSewingOrder,
      longestCuttingStays: sortedCuttingLongest.slice(0, 5),
      fastestCuttingStays: sortedCuttingFastest.slice(0, 5),
      longestSewingStays: sortedSewingLongest.slice(0, 5),
      fastestSewingStays: sortedSewingFastest.slice(0, 5),
      totalTracked: filteredLifecycles.length,
      lineStatsMap
    };
  }, [filteredLifecycles]);

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  const theme = COLOR_THEMES[accentColor];

  // Image Export
  const handleExportImage = async (format: 'png' | 'jpeg') => {
    if (!reportRef.current) return;
    setIsExporting(true);
    setExportType('JPG');

    try {
      const element = reportRef.current;
      const options = {
        quality: 0.95,
        backgroundColor: '#ffffff',
        style: { transform: 'scale(1)', transformOrigin: 'top left' }
      };

      const dataUrl = format === 'png' 
        ? await toPng(element, options) 
        : await toJpeg(element, options);

      const link = document.createElement('a');
      const filenameMonth = monthFilter === 'All' ? 'All-Months' : monthFilter;
      link.download = `Stay-Bottleneck-Report_${filenameMonth}_${formatLocalDate(new Date())}.${format}`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Failed to export image:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  // PDF Export
  const handleExportPDF = async () => {
    if (!reportRef.current) return;
    setIsExporting(true);
    setExportType('PDF');

    try {
      const element = reportRef.current;
      const dataUrl = await toPng(element, { quality: 0.98, backgroundColor: '#ffffff' });

      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });

      const imgProps = pdf.getImageProperties(dataUrl);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;

      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight);
      const filenameMonth = monthFilter === 'All' ? 'All-Months' : monthFilter;
      pdf.save(`Stay-Bottleneck-Report_${filenameMonth}_${formatLocalDate(new Date())}.pdf`);
    } catch (err) {
      console.error('Failed to export PDF:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  // Excel Export
  const handleExportExcel = () => {
    setIsExporting(true);
    setExportType('EXCEL');

    try {
      const wb = XLSX.utils.book_new();

      // Sheet 1: Summary & Longest Stays Spotlight
      const summaryRows = [
        ['ISA APPAREL MANUFACTURING'],
        ['STAY & WORKSTATION BOTTLENECK ANALYSIS REPORT'],
        [`Period: ${formatMonthYearLocal(monthFilter)}`, `Line Filter: ${lineFilter}`, `Generated: ${new Date().toLocaleString()}`],
        [''],
        ['METRIC OVERVIEW', 'VALUE'],
        ['Avg Cutting Station Stay', formatDurationHuman(stats.avgCuttingMs)],
        ['Avg Sewing Station Stay', formatDurationHuman(stats.avgSewingMs)],
        ['Avg Total Production Lead Time', formatDurationHuman(stats.avgTotalLeadTimeMs)],
        ['Total Tracked Orders', String(stats.totalTracked)],
        [''],
        ['LONGEST CUTTING STAY SPOTLIGHT (MONTH #1)'],
        ['PO Number', toUpperCase(stats.longestCuttingOrder?.orderNumber) || 'N/A'],
        ['Customer', stats.longestCuttingOrder?.customer || 'N/A'],
        ['Style Code', toUpperCase(stats.longestCuttingOrder?.styleCode) || 'N/A'],
        ['Production Line', stats.longestCuttingOrder?.line || 'N/A'],
        ['Cutting Start Date', stats.longestCuttingOrder?.cuttingDate || 'N/A'],
        ['Stay Duration', formatDurationHuman(stats.longestCuttingOrder?.cuttingDurationMs || 0)],
        ['Current Stage', stats.longestCuttingOrder?.status || 'N/A'],
        [''],
        ['LONGEST SEWING STAY SPOTLIGHT (MONTH #1)'],
        ['PO Number', toUpperCase(stats.longestSewingOrder?.orderNumber) || 'N/A'],
        ['Customer', stats.longestSewingOrder?.customer || 'N/A'],
        ['Style Code', toUpperCase(stats.longestSewingOrder?.styleCode) || 'N/A'],
        ['Production Line', stats.longestSewingOrder?.line || 'N/A'],
        ['Sewing Start Date', stats.longestSewingOrder?.sewingDate || 'N/A'],
        ['Stay Duration', formatDurationHuman(stats.longestSewingOrder?.sewingDurationMs || 0)],
        ['Current Stage', stats.longestSewingOrder?.status || 'N/A'],
      ];

      const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
      XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Summary');

      // Sheet 2: Cutting Stays
      const cuttingRows = [
        ['5 LONGEST CUTTING STAYS'],
        ['Rank', 'PO Number', 'Line', 'Cutting Start Date', 'Sewing Start Date', 'Target Date', 'vs. Plan (Adherence)', 'Cut Stay Duration (Formatted)', 'Cut Stay (Hours)', 'Stay Severity', 'Current Status']
      ];
      stats.longestCuttingStays.forEach((item, idx) => {
        const severity = getStayDurationSeverity(item.cuttingDurationMs, 'cutting');
        cuttingRows.push([
          String(idx + 1),
          toUpperCase(item.orderNumber),
          item.line,
          item.cuttingDate || 'Not Started',
          item.sewingDate || 'In Cutting',
          item.cuttingDueDate || 'N/A',
          item.cuttingPVA,
          formatDurationHuman(item.cuttingDurationMs),
          String(Math.round(item.cuttingDurationMs / (1000 * 60 * 60))),
          severity.label,
          item.status
        ]);
      });

      cuttingRows.push(['']);
      cuttingRows.push(['5 FASTEST CUTTING STAYS']);
      cuttingRows.push(['Rank', 'PO Number', 'Line', 'Cutting Start Date', 'Sewing Start Date', 'Target Date', 'vs. Plan (Adherence)', 'Cut Stay Duration (Formatted)', 'Cut Stay (Hours)', 'Stay Severity', 'Current Status']);

      stats.fastestCuttingStays.forEach((item, idx) => {
        const severity = getStayDurationSeverity(item.cuttingDurationMs, 'cutting');
        cuttingRows.push([
          String(idx + 1),
          toUpperCase(item.orderNumber),
          item.line,
          item.cuttingDate || 'Not Started',
          item.sewingDate || 'In Cutting',
          item.cuttingDueDate || 'N/A',
          item.cuttingPVA,
          formatDurationHuman(item.cuttingDurationMs),
          String(Math.round(item.cuttingDurationMs / (1000 * 60 * 60))),
          severity.label,
          item.status
        ]);
      });

      const wsCutting = XLSX.utils.aoa_to_sheet(cuttingRows);
      XLSX.utils.book_append_sheet(wb, wsCutting, 'Cutting Stays');

      // Sheet 3: Sewing Stays
      const sewingRows = [
        ['5 LONGEST SEWING STAYS'],
        ['Rank', 'PO Number', 'Line', 'Sewing Start Date', 'FG Finish Date', 'Target Date', 'vs. Plan (Adherence)', 'Sew Stay Duration (Formatted)', 'Sew Stay (Hours)', 'Stay Severity', 'Current Status']
      ];
      stats.longestSewingStays.forEach((item, idx) => {
        const severity = getStayDurationSeverity(item.sewingDurationMs, 'sewing');
        sewingRows.push([
          String(idx + 1),
          toUpperCase(item.orderNumber),
          item.line,
          item.sewingDate || 'Not Started',
          item.finishGoodDate || 'In Sewing',
          item.sewingDueDate || 'N/A',
          item.sewingPVA,
          formatDurationHuman(item.sewingDurationMs),
          String(Math.round(item.sewingDurationMs / (1000 * 60 * 60))),
          severity.label,
          item.status
        ]);
      });

      sewingRows.push(['']);
      sewingRows.push(['5 FASTEST SEWING STAYS']);
      sewingRows.push(['Rank', 'PO Number', 'Line', 'Sewing Start Date', 'FG Finish Date', 'Target Date', 'vs. Plan (Adherence)', 'Sew Stay Duration (Formatted)', 'Sew Stay (Hours)', 'Stay Severity', 'Current Status']);

      stats.fastestSewingStays.forEach((item, idx) => {
        const severity = getStayDurationSeverity(item.sewingDurationMs, 'sewing');
        sewingRows.push([
          String(idx + 1),
          toUpperCase(item.orderNumber),
          item.line,
          item.sewingDate || 'Not Started',
          item.finishGoodDate || 'In Sewing',
          item.sewingDueDate || 'N/A',
          item.sewingPVA,
          formatDurationHuman(item.sewingDurationMs),
          String(Math.round(item.sewingDurationMs / (1000 * 60 * 60))),
          severity.label,
          item.status
        ]);
      });

      const wsSewing = XLSX.utils.aoa_to_sheet(sewingRows);
      XLSX.utils.book_append_sheet(wb, wsSewing, 'Sewing Stays');

      // Sheet 4: Line Breakdown
      const lineRows = [
        ['Production Line', 'Avg Cutting Stay (Hours)', 'Avg Cutting Stay (Formatted)', 'Avg Sewing Stay (Hours)', 'Avg Sewing Stay (Formatted)', 'Longest Stay PO']
      ];
      Object.entries(stats.lineStatsMap).forEach(([line, data]) => {
        const avgCut = data.cuttingCount > 0 ? data.cuttingSum / data.cuttingCount : 0;
        const avgSew = data.sewingCount > 0 ? data.sewingSum / data.sewingCount : 0;
        lineRows.push([
          line,
          String(Math.round(avgCut / (1000 * 60 * 60))),
          formatDurationHuman(avgCut),
          String(Math.round(avgSew / (1000 * 60 * 60))),
          formatDurationHuman(avgSew),
          toUpperCase(data.longestPo) || 'N/A'
        ]);
      });
      const wsLine = XLSX.utils.aoa_to_sheet(lineRows);
      XLSX.utils.book_append_sheet(wb, wsLine, 'Line Analysis');

      const filenameMonth = monthFilter === 'All' ? 'All-Months' : monthFilter;
      XLSX.writeFile(wb, `Stay-Bottleneck-Report_${filenameMonth}_${formatLocalDate(new Date())}.xlsx`);
    } catch (err) {
      console.error('Failed to export Excel:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-7xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Top Navigation Bar */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center space-x-3">
            <span className="p-2.5 bg-indigo-500/20 text-indigo-400 rounded-xl border border-indigo-500/30">
              <Sparkles size={20} />
            </span>
            <div>
              <h2 className="text-sm font-black tracking-wide uppercase">Stylized Stay & Bottleneck Analysis Report</h2>
              <p className="text-[11px] text-slate-400 font-medium">Export high-impact workstation latency & stay metrics for executive decision-making</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white bg-slate-800/60 hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
            title="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Main Content (2-Column Grid: Controls Left, Preview Right) */}
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          
          {/* LEFT: Customizer Settings Panel */}
          <div className="lg:col-span-4 p-5 bg-slate-50/70 border-r border-slate-200 space-y-5 overflow-y-auto max-h-full">
            
            {/* Theme & Layout Selector */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-3xs space-y-3">
              <h3 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center justify-between">
                <span>🎨 Visual Theme Accent</span>
                <span className="text-[10px] text-indigo-600 font-bold font-mono">Customizer</span>
              </h3>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(COLOR_THEMES) as AccentColor[]).map((col) => (
                  <button
                    key={col}
                    onClick={() => setAccentColor(col)}
                    className={`py-2 px-3 rounded-xl border text-[10px] font-black uppercase flex items-center justify-center space-x-1.5 transition-all cursor-pointer ${
                      accentColor === col 
                        ? `${COLOR_THEMES[col].bg} ${COLOR_THEMES[col].border} ${COLOR_THEMES[col].primary} ring-2 ring-indigo-500/20 shadow-3xs` 
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${COLOR_THEMES[col].checkbox}`}></span>
                    <span>{col}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Filter Controls (Month & Line) */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-3xs space-y-3.5">
              <h3 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center space-x-2">
                <Filter size={14} className="text-indigo-600" />
                <span>Scope & Target Month</span>
              </h3>

              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase text-slate-500 block">Select Target Month:</label>
                <YearMonthPicker
                  value={monthFilter}
                  onChange={setMonthFilter}
                  availableMonths={availableMonths}
                  variant="split"
                  className="w-full"
                />
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase text-slate-500 block">Select Production Line:</label>
                <select
                  value={lineFilter}
                  onChange={(e) => setLineFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold px-3 py-2 rounded-xl focus:bg-white focus:border-indigo-500 outline-hidden"
                >
                  {availableLines.map((l) => (
                    <option key={l} value={l}>
                      {l === 'All' ? 'All Production Lines' : l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Report Header Content */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-3xs space-y-3">
              <h3 className="text-xs font-black uppercase text-slate-800 tracking-wider">Report Header Info</h3>
              
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold uppercase text-slate-400">Main Title:</label>
                <input 
                  type="text" 
                  value={reportTitle}
                  onChange={(e) => setReportTitle(e.target.value)}
                  className="w-full text-xs font-bold px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-indigo-500 outline-hidden"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold uppercase text-slate-400">Subtitle / Category:</label>
                <input 
                  type="text" 
                  value={reportSubtitle}
                  onChange={(e) => setReportSubtitle(e.target.value)}
                  className="w-full text-xs font-bold px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-indigo-500 outline-hidden"
                />
              </div>
            </div>

            {/* Section Visibility Toggles */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-3xs space-y-2.5">
              <h3 className="text-xs font-black uppercase text-slate-800 tracking-wider">Include Sections</h3>
              
              <label className="flex items-center space-x-2.5 cursor-pointer text-xs font-bold text-slate-700">
                <input 
                  type="checkbox" 
                  checked={showHeroBottlenecks}
                  onChange={(e) => setShowHeroBottlenecks(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Hero Bottleneck Spotlight Cards</span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer text-xs font-bold text-slate-700">
                <input 
                  type="checkbox" 
                  checked={showSummaryStats}
                  onChange={(e) => setShowSummaryStats(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Workstation Average Duration Widgets</span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer text-xs font-bold text-slate-700">
                <input 
                  type="checkbox" 
                  checked={showCuttingTable}
                  onChange={(e) => setShowCuttingTable(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Cutting Stays (5 Longest & 5 Fastest)</span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer text-xs font-bold text-slate-700">
                <input 
                  type="checkbox" 
                  checked={showSewingTable}
                  onChange={(e) => setShowSewingTable(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Sewing Stays (5 Longest & 5 Fastest)</span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer text-xs font-bold text-slate-700">
                <input 
                  type="checkbox" 
                  checked={showLineBreakdown}
                  onChange={(e) => setShowLineBreakdown(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Production Line Breakdown</span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer text-xs font-bold text-slate-700">
                <input 
                  type="checkbox" 
                  checked={showNotes}
                  onChange={(e) => setShowNotes(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Notes & Official Remarks</span>
              </label>
            </div>

            {/* Custom Notes */}
            {showNotes && (
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-3xs space-y-2">
                <h3 className="text-xs font-black uppercase text-slate-800 tracking-wider">Custom Remarks / Notes</h3>
                <textarea 
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full text-xs font-medium px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-indigo-500 outline-hidden"
                />
              </div>
            )}

            {/* Export Actions Panel */}
            <div className="bg-slate-900 text-white p-4.5 rounded-2xl border border-slate-800 space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-200 flex items-center space-x-2">
                <Download size={14} className="text-indigo-400" />
                <span>Export & Download Options</span>
              </h3>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => handleExportImage('png')}
                  disabled={isExporting}
                  className="py-2.5 px-3 bg-indigo-600 hover:bg-indigo-500 active:scale-98 text-white rounded-xl font-extrabold text-[11px] uppercase tracking-wide flex items-center justify-center space-x-1.5 transition-all cursor-pointer shadow-3xs disabled:opacity-50"
                >
                  <Image size={14} />
                  <span>PNG Image</span>
                </button>

                <button
                  onClick={() => handleExportImage('jpeg')}
                  disabled={isExporting}
                  className="py-2.5 px-3 bg-violet-600 hover:bg-violet-500 active:scale-98 text-white rounded-xl font-extrabold text-[11px] uppercase tracking-wide flex items-center justify-center space-x-1.5 transition-all cursor-pointer shadow-3xs disabled:opacity-50"
                >
                  <FileText size={14} />
                  <span>JPG Image</span>
                </button>

                <button
                  onClick={handleExportPDF}
                  disabled={isExporting}
                  className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 active:scale-98 text-white rounded-xl font-extrabold text-[11px] uppercase tracking-wide flex items-center justify-center space-x-1.5 transition-all cursor-pointer shadow-3xs disabled:opacity-50"
                >
                  <Printer size={14} />
                  <span>PDF Doc</span>
                </button>

                <button
                  onClick={handleExportExcel}
                  disabled={isExporting}
                  className="py-2.5 px-3 bg-amber-600 hover:bg-amber-500 active:scale-98 text-white rounded-xl font-extrabold text-[11px] uppercase tracking-wide flex items-center justify-center space-x-1.5 transition-all cursor-pointer shadow-3xs disabled:opacity-50"
                >
                  <FileSpreadsheet size={14} />
                  <span>Excel Sheet</span>
                </button>
              </div>

              {isExporting && (
                <div className="text-center text-[10px] font-mono text-indigo-300 animate-pulse pt-1">
                  Generating {exportType} Report... Please wait...
                </div>
              )}
            </div>

          </div>

          {/* RIGHT: Live Printable Preview Canvas */}
          <div className="lg:col-span-8 p-4 sm:p-6 bg-slate-200/60 overflow-auto max-h-full flex justify-center items-start">
            
            <div 
              ref={reportRef}
              className="w-full bg-white rounded-2xl border border-slate-200/80 shadow-xl p-5 sm:p-8 space-y-6 text-slate-800 text-xs overflow-hidden"
              style={{ minWidth: '680px', maxWidth: '960px' }}
            >
              
              {/* Report Header with Brand & Logo */}
              <div className={`p-6 rounded-2xl border ${theme.bg} ${theme.border} flex items-center justify-between`}>
                <div className="flex items-center space-x-4">
                  <div className="w-14 h-14 bg-white rounded-2xl p-2 shadow-xs border border-slate-200/80 flex items-center justify-center">
                    <img 
                      src={farrasiLogo} 
                      alt="ISA Logo" 
                      className="max-h-full max-w-full object-contain"
                      crossOrigin="anonymous"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                      ISA APPAREL MANUFACTURING
                    </span>
                    <h1 className="text-lg font-black uppercase text-slate-900 tracking-tight">
                      {reportTitle}
                    </h1>
                    <p className="text-xs font-bold text-slate-500 mt-0.5">
                      {reportSubtitle}
                    </p>
                  </div>
                </div>

                <div className="text-right space-y-1">
                  <span className={`inline-block px-3 py-1 rounded-full text-[10px] font-black uppercase font-mono ${theme.badge}`}>
                    {formatMonthYearLocal(monthFilter)}
                  </span>
                  <div className="text-[10px] font-bold text-slate-400 block">
                    Line Scope: <span className="text-slate-800">{lineFilter}</span>
                  </div>
                  <div className="text-[9px] font-medium text-slate-400 font-mono">
                    Generated: {formatLocalDate(new Date())}
                  </div>
                </div>
              </div>

              {/* HERO BOTTLENECK SPOTLIGHT CARDS */}
              {showHeroBottlenecks && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center space-x-2">
                      <AlertTriangle size={15} className="text-rose-500" />
                      <span>Longest Workstation Stays of the Month</span>
                    </h3>
                    <span className="text-[10px] text-slate-400 font-bold">Month's #1 Bottleneck Spotlight</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    
                    {/* Longest Cutting Stay Card */}
                    <div className="bg-white rounded-2xl p-5 border border-rose-200/90 shadow-xs space-y-3 relative overflow-hidden bg-gradient-to-br from-rose-50/40 via-white to-white">
                      <div className="flex items-center justify-between border-b border-rose-100 pb-2.5">
                        <div className="flex items-center space-x-2">
                          <span className="p-1.5 bg-rose-100 text-rose-600 rounded-lg">
                            <Scissors size={15} />
                          </span>
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-800">
                            #1 Longest Cutting Stay
                          </span>
                        </div>
                        <span className="px-2 py-0.5 bg-rose-100 text-rose-700 font-mono text-[9px] font-bold rounded-full border border-rose-200">
                          CUTTING STAGE
                        </span>
                      </div>

                      {stats.longestCuttingOrder ? (
                        <div className="space-y-2">
                          <div className="flex justify-between items-baseline">
                            <div>
                              <button 
                                type="button"
                                onClick={() => onOrderClick && onOrderClick(stats.longestCuttingOrder!.orderNumber)}
                                className="text-base font-black text-slate-900 hover:text-rose-600 cursor-pointer transition-colors"
                              >
                                PO #{toUpperCase(stats.longestCuttingOrder.orderNumber)}
                              </button>
                              <div className="text-[11px] font-bold text-slate-500 truncate max-w-[200px]">
                                {stats.longestCuttingOrder.customer}
                              </div>
                            </div>
                            <div className="text-right">
                              {(() => {
                                const severity = getStayDurationSeverity(stats.longestCuttingOrder.cuttingDurationMs, 'cutting');
                                return (
                                  <>
                                    <div className="flex items-center justify-end space-x-1.5">
                                      <span className={`px-1.5 py-0.2 rounded text-[8px] font-black uppercase tracking-wider ${severity.badge}`}>
                                        {severity.label}
                                      </span>
                                      <span className="text-xs font-mono font-black text-rose-600">
                                        {formatDurationHuman(stats.longestCuttingOrder.cuttingDurationMs)}
                                      </span>
                                    </div>
                                    <div className="text-[9px] text-slate-400 uppercase font-bold">
                                      Stay Duration
                                    </div>
                                  </>
                                );
                              })()}
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-xl text-[10px] border border-slate-200/80 font-mono">
                            <div>
                              <span className="text-slate-500 text-[8px] uppercase block">Style Code</span>
                              <span className="font-bold text-slate-900 truncate block">{stats.longestCuttingOrder.styleCode}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 text-[8px] uppercase block">Line</span>
                              <span className="font-bold text-amber-700 block">{stats.longestCuttingOrder.line}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 text-[8px] uppercase block">Cut Started</span>
                              <span className="font-bold text-slate-700 block">{formatDisplayDateTime(stats.longestCuttingOrder.cuttingDate)}</span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[10px] text-slate-600 pt-1">
                            <span>Status: <strong className="text-slate-800">{stats.longestCuttingOrder.status}</strong></span>
                            {(() => {
                              const adherence = getSpotlightScheduleAdherence(stats.longestCuttingOrder, 'cutting');
                              return (
                                <div className="flex items-center space-x-1.5 text-[9px] text-slate-500 border border-slate-300/80 bg-white/80 px-2 py-0.5 rounded-md font-sans">
                                  <span>{adherence.label}</span>
                                  {adherence.subDetail && (
                                    <>
                                      <span className="text-slate-300">·</span>
                                      <span className="text-slate-400 font-mono">{adherence.subDetail}</span>
                                    </>
                                  )}
                                  {adherence.pva === 'Late' && (
                                    <span className="text-rose-600 font-bold ml-0.5">(Late)</span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      ) : (
                        <div className="text-center py-6 text-slate-400 font-bold text-xs">
                          No Cutting Stays Tracked for this Month
                        </div>
                      )}
                    </div>

                    {/* Longest Sewing Stay Card */}
                    <div className="bg-white rounded-2xl p-5 border border-amber-200/90 shadow-xs space-y-3 relative overflow-hidden bg-gradient-to-br from-amber-50/40 via-white to-white">
                      <div className="flex items-center justify-between border-b border-amber-100 pb-2.5">
                        <div className="flex items-center space-x-2">
                          <span className="p-1.5 bg-amber-100 text-amber-700 rounded-lg">
                            <Layers size={15} />
                          </span>
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-900">
                            #1 Longest Sewing Stay
                          </span>
                        </div>
                        <span className="px-2 py-0.5 bg-amber-100 text-amber-800 font-mono text-[9px] font-bold rounded-full border border-amber-200">
                          SEWING STAGE
                        </span>
                      </div>

                      {stats.longestSewingOrder ? (
                        <div className="space-y-2">
                          <div className="flex justify-between items-baseline">
                            <div>
                              <button 
                                type="button"
                                onClick={() => onOrderClick && onOrderClick(stats.longestSewingOrder!.orderNumber)}
                                className="text-base font-black text-slate-900 hover:text-amber-700 cursor-pointer transition-colors"
                              >
                                PO #{toUpperCase(stats.longestSewingOrder.orderNumber)}
                              </button>
                              <div className="text-[11px] font-bold text-slate-500 truncate max-w-[200px]">
                                {stats.longestSewingOrder.customer}
                              </div>
                            </div>
                            <div className="text-right">
                              {(() => {
                                const severity = getStayDurationSeverity(stats.longestSewingOrder.sewingDurationMs, 'sewing');
                                return (
                                  <>
                                    <div className="flex items-center justify-end space-x-1.5">
                                      <span className={`px-1.5 py-0.2 rounded text-[8px] font-black uppercase tracking-wider ${severity.badge}`}>
                                        {severity.label}
                                      </span>
                                      <span className="text-xs font-mono font-black text-amber-700">
                                        {formatDurationHuman(stats.longestSewingOrder.sewingDurationMs)}
                                      </span>
                                    </div>
                                    <div className="text-[9px] text-slate-400 uppercase font-bold">
                                      Stay Duration
                                    </div>
                                  </>
                                );
                              })()}
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-xl text-[10px] border border-slate-200/80 font-mono">
                            <div>
                              <span className="text-slate-500 text-[8px] uppercase block">Style Code</span>
                              <span className="font-bold text-slate-900 truncate block">{stats.longestSewingOrder.styleCode}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 text-[8px] uppercase block">Line</span>
                              <span className="font-bold text-amber-700 block">{stats.longestSewingOrder.line}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 text-[8px] uppercase block">Sew Started</span>
                              <span className="font-bold text-slate-700 block">{formatDisplayDateTime(stats.longestSewingOrder.sewingDate)}</span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[10px] text-slate-600 pt-1">
                            <span>Status: <strong className="text-slate-800">{stats.longestSewingOrder.status}</strong></span>
                            {(() => {
                              const adherence = getSpotlightScheduleAdherence(stats.longestSewingOrder, 'sewing');
                              return (
                                <div className="flex items-center space-x-1.5 text-[9px] text-slate-500 border border-slate-300/80 bg-white/80 px-2 py-0.5 rounded-md font-sans">
                                  <span>{adherence.label}</span>
                                  {adherence.subDetail && (
                                    <>
                                      <span className="text-slate-300">·</span>
                                      <span className="text-slate-400 font-mono">{adherence.subDetail}</span>
                                    </>
                                  )}
                                  {adherence.pva === 'Late' && (
                                    <span className="text-rose-600 font-bold ml-0.5">(Late)</span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      ) : (
                        <div className="text-center py-6 text-slate-400 font-bold text-xs">
                          No Sewing Stays Tracked for this Month
                        </div>
                      )}
                    </div>

                  </div>
                </div>
              )}

              {/* MONTH OVERVIEW AVERAGE STATS */}
              {showSummaryStats && (
                <div className="grid grid-cols-4 gap-3.5">
                  
                  <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl flex items-center space-x-3">
                    <span className="p-2.5 bg-sky-100 text-sky-700 rounded-xl">
                      <Scissors size={18} />
                    </span>
                    <div>
                      <span className="text-[9px] font-black uppercase text-slate-400 block">Avg Cutting Stay</span>
                      <span className="text-sm font-black text-slate-900 font-mono">{formatDurationHuman(stats.avgCuttingMs)}</span>
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl flex items-center space-x-3">
                    <span className="p-2.5 bg-amber-100 text-amber-700 rounded-xl">
                      <Layers size={18} />
                    </span>
                    <div>
                      <span className="text-[9px] font-black uppercase text-slate-400 block">Avg Sewing Stay</span>
                      <span className="text-sm font-black text-slate-900 font-mono">{formatDurationHuman(stats.avgSewingMs)}</span>
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl flex items-center space-x-3">
                    <span className="p-2.5 bg-indigo-100 text-indigo-700 rounded-xl">
                      <Clock size={18} />
                    </span>
                    <div>
                      <span className="text-[9px] font-black uppercase text-slate-400 block">Avg Total Lead Time</span>
                      <span className="text-sm font-black text-indigo-600 font-mono">{formatDurationHuman(stats.avgTotalLeadTimeMs)}</span>
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl flex items-center space-x-3">
                    <span className="p-2.5 bg-emerald-100 text-emerald-700 rounded-xl">
                      <Activity size={18} />
                    </span>
                    <div>
                      <span className="text-[9px] font-black uppercase text-slate-400 block">Total Tracked POs</span>
                      <span className="text-sm font-black text-slate-900 font-mono">{stats.totalTracked} POs</span>
                    </div>
                  </div>

                </div>
              )}

              {/* CUTTING STAYS TABLES (5 LONGEST & 5 FASTEST) */}
              {showCuttingTable && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center space-x-2">
                      <Scissors size={14} className="text-indigo-600" />
                      <span>Cutting Workstation Stays Performance</span>
                    </h3>
                    <span className="text-[10px] text-slate-400 font-mono">5 Longest & 5 Fastest</span>
                  </div>

                  {/* 5 Longest Cutting Stays */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-800">
                      <span className="flex items-center space-x-1.5 text-rose-700">
                        <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                        <span className="font-extrabold uppercase tracking-wide text-[10px]">5 Longest Cutting Stays</span>
                      </span>
                      <span className="text-[9px] text-slate-400 font-mono">Highest Latency</span>
                    </div>

                    <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-3xs">
                      <table className="w-full text-left border-collapse text-[10px] min-w-[620px]">
                        <thead>
                          <tr className="bg-slate-100/80 text-slate-600 uppercase font-black border-b border-slate-200">
                            <th className="p-2 text-center w-10">Rank</th>
                            <th className="p-2">PO #</th>
                            <th className="p-2">Line</th>
                            <th className="p-2">Cut Started</th>
                            <th className="p-2">Sew Started</th>
                            <th className="p-2">Target Date</th>
                            <th className="p-2 text-center">vs. Plan</th>
                            <th className="p-2 text-right">Cut Stay Duration</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {stats.longestCuttingStays.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="p-4 text-center text-slate-400 italic">No cutting stays recorded.</td>
                            </tr>
                          ) : (
                            stats.longestCuttingStays.map((item, idx) => {
                              const severity = getStayDurationSeverity(item.cuttingDurationMs, 'cutting');
                              return (
                                <tr key={item.orderId} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                                  <td className="p-2 text-center font-bold text-slate-400 font-mono">{idx + 1}</td>
                                  <td className="p-2 font-black text-indigo-600 font-mono">
                                    <button 
                                      type="button"
                                      onClick={() => onOrderClick && onOrderClick(item.orderNumber)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      #{toUpperCase(item.orderNumber)}
                                    </button>
                                  </td>
                                  <td className="p-2 font-bold text-amber-700 font-mono">{item.line}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap">{formatDisplayDateTime(item.cuttingDate)}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap">{item.sewingDate ? formatDisplayDateTime(item.sewingDate) : 'In Cutting'}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap font-bold">{formatDisplayDateTime(item.cuttingDueDate)}</td>
                                  <td className="p-2 text-center">
                                    <span className={`px-2 py-0.5 rounded-md text-[9px] font-mono ${
                                      item.cuttingPVA === 'Late' 
                                        ? 'bg-rose-100 text-rose-800 font-black border border-rose-200' 
                                        : 'bg-slate-100 text-slate-700 font-bold border border-slate-250'
                                    }`}>
                                      {item.cuttingPVA}
                                    </span>
                                  </td>
                                  <td className={`p-2 text-right font-mono ${severity.bg}`}>
                                    <div className="flex items-center justify-end space-x-1.5">
                                      <span className={`w-1.5 h-1.5 rounded-full ${severity.dot}`}></span>
                                      <span className={`font-black ${severity.text}`}>
                                        {formatDurationHuman(item.cuttingDurationMs)}
                                      </span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 5 Fastest Cutting Stays */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-800">
                      <span className="flex items-center space-x-1.5 text-emerald-700">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        <span className="font-extrabold uppercase tracking-wide text-[10px]">5 Fastest Cutting Stays</span>
                      </span>
                      <span className="text-[9px] text-slate-400 font-mono">Lowest Latency</span>
                    </div>

                    <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-3xs">
                      <table className="w-full text-left border-collapse text-[10px] min-w-[620px]">
                        <thead>
                          <tr className="bg-slate-100/80 text-slate-600 uppercase font-black border-b border-slate-200">
                            <th className="p-2 text-center w-10">Rank</th>
                            <th className="p-2">PO #</th>
                            <th className="p-2">Line</th>
                            <th className="p-2">Cut Started</th>
                            <th className="p-2">Sew Started</th>
                            <th className="p-2">Target Date</th>
                            <th className="p-2 text-center">vs. Plan</th>
                            <th className="p-2 text-right">Cut Stay Duration</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {stats.fastestCuttingStays.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="p-4 text-center text-slate-400 italic">No cutting stays recorded.</td>
                            </tr>
                          ) : (
                            stats.fastestCuttingStays.map((item, idx) => {
                              const severity = getStayDurationSeverity(item.cuttingDurationMs, 'cutting');
                              return (
                                <tr key={item.orderId} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                                  <td className="p-2 text-center font-bold text-slate-400 font-mono">{idx + 1}</td>
                                  <td className="p-2 font-black text-indigo-600 font-mono">
                                    <button 
                                      type="button"
                                      onClick={() => onOrderClick && onOrderClick(item.orderNumber)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      #{toUpperCase(item.orderNumber)}
                                    </button>
                                  </td>
                                  <td className="p-2 font-bold text-amber-700 font-mono">{item.line}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap">{formatDisplayDateTime(item.cuttingDate)}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap">{item.sewingDate ? formatDisplayDateTime(item.sewingDate) : 'In Cutting'}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap font-bold">{formatDisplayDateTime(item.cuttingDueDate)}</td>
                                  <td className="p-2 text-center">
                                    <span className={`px-2 py-0.5 rounded-md text-[9px] font-mono ${
                                      item.cuttingPVA === 'Late' 
                                        ? 'bg-rose-100 text-rose-800 font-black border border-rose-200' 
                                        : 'bg-slate-100 text-slate-700 font-bold border border-slate-250'
                                    }`}>
                                      {item.cuttingPVA}
                                    </span>
                                  </td>
                                  <td className={`p-2 text-right font-mono ${severity.bg}`}>
                                    <div className="flex items-center justify-end space-x-1.5">
                                      <span className={`w-1.5 h-1.5 rounded-full ${severity.dot}`}></span>
                                      <span className={`font-black ${severity.text}`}>
                                        {formatDurationHuman(item.cuttingDurationMs)}
                                      </span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* SEWING STAYS TABLES (5 LONGEST & 5 FASTEST) */}
              {showSewingTable && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center space-x-2">
                      <Layers size={14} className="text-amber-600" />
                      <span>Sewing Workstation Stays Performance</span>
                    </h3>
                    <span className="text-[10px] text-slate-400 font-mono">5 Longest & 5 Fastest</span>
                  </div>

                  {/* 5 Longest Sewing Stays */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-800">
                      <span className="flex items-center space-x-1.5 text-rose-700">
                        <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                        <span className="font-extrabold uppercase tracking-wide text-[10px]">5 Longest Sewing Stays</span>
                      </span>
                      <span className="text-[9px] text-slate-400 font-mono">Highest Latency</span>
                    </div>

                    <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-3xs">
                      <table className="w-full text-left border-collapse text-[10px] min-w-[620px]">
                        <thead>
                          <tr className="bg-slate-100/80 text-slate-600 uppercase font-black border-b border-slate-200">
                            <th className="p-2 text-center w-10">Rank</th>
                            <th className="p-2">PO #</th>
                            <th className="p-2">Line</th>
                            <th className="p-2">Sew Started</th>
                            <th className="p-2">FG Finished</th>
                            <th className="p-2">Target Date</th>
                            <th className="p-2 text-center">vs. Plan</th>
                            <th className="p-2 text-right">Sew Stay Duration</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {stats.longestSewingStays.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="p-4 text-center text-slate-400 italic">No sewing stays recorded.</td>
                            </tr>
                          ) : (
                            stats.longestSewingStays.map((item, idx) => {
                              const severity = getStayDurationSeverity(item.sewingDurationMs, 'sewing');
                              return (
                                <tr key={item.orderId} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                                  <td className="p-2 text-center font-bold text-slate-400 font-mono">{idx + 1}</td>
                                  <td className="p-2 font-black text-indigo-600 font-mono">
                                    <button 
                                      type="button"
                                      onClick={() => onOrderClick && onOrderClick(item.orderNumber)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      #{toUpperCase(item.orderNumber)}
                                    </button>
                                  </td>
                                  <td className="p-2 font-bold text-amber-700 font-mono">{item.line}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap">{formatDisplayDateTime(item.sewingDate)}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap">{item.finishGoodDate ? formatDisplayDateTime(item.finishGoodDate) : 'In Sewing'}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap font-bold">{formatDisplayDateTime(item.sewingDueDate)}</td>
                                  <td className="p-2 text-center">
                                    <span className={`px-2 py-0.5 rounded-md text-[9px] font-mono ${
                                      item.sewingPVA === 'Late' 
                                        ? 'bg-rose-100 text-rose-800 font-black border border-rose-200' 
                                        : 'bg-slate-100 text-slate-700 font-bold border border-slate-250'
                                    }`}>
                                      {item.sewingPVA}
                                    </span>
                                  </td>
                                  <td className={`p-2 text-right font-mono ${severity.bg}`}>
                                    <div className="flex items-center justify-end space-x-1.5">
                                      <span className={`w-1.5 h-1.5 rounded-full ${severity.dot}`}></span>
                                      <span className={`font-black ${severity.text}`}>
                                        {formatDurationHuman(item.sewingDurationMs)}
                                      </span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 5 Fastest Sewing Stays */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-800">
                      <span className="flex items-center space-x-1.5 text-emerald-700">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        <span className="font-extrabold uppercase tracking-wide text-[10px]">5 Fastest Sewing Stays</span>
                      </span>
                      <span className="text-[9px] text-slate-400 font-mono">Lowest Latency</span>
                    </div>

                    <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-3xs">
                      <table className="w-full text-left border-collapse text-[10px] min-w-[620px]">
                        <thead>
                          <tr className="bg-slate-100/80 text-slate-600 uppercase font-black border-b border-slate-200">
                            <th className="p-2 text-center w-10">Rank</th>
                            <th className="p-2">PO #</th>
                            <th className="p-2">Line</th>
                            <th className="p-2">Sew Started</th>
                            <th className="p-2">FG Finished</th>
                            <th className="p-2">Target Date</th>
                            <th className="p-2 text-center">vs. Plan</th>
                            <th className="p-2 text-right">Sew Stay Duration</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {stats.fastestSewingStays.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="p-4 text-center text-slate-400 italic">No sewing stays recorded.</td>
                            </tr>
                          ) : (
                            stats.fastestSewingStays.map((item, idx) => {
                              const severity = getStayDurationSeverity(item.sewingDurationMs, 'sewing');
                              return (
                                <tr key={item.orderId} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                                  <td className="p-2 text-center font-bold text-slate-400 font-mono">{idx + 1}</td>
                                  <td className="p-2 font-black text-indigo-600 font-mono">
                                    <button 
                                      type="button"
                                      onClick={() => onOrderClick && onOrderClick(item.orderNumber)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      #{toUpperCase(item.orderNumber)}
                                    </button>
                                  </td>
                                  <td className="p-2 font-bold text-amber-700 font-mono">{item.line}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap">{formatDisplayDateTime(item.sewingDate)}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap">{item.finishGoodDate ? formatDisplayDateTime(item.finishGoodDate) : 'In Sewing'}</td>
                                  <td className="p-2 font-mono text-slate-600 whitespace-nowrap font-bold">{formatDisplayDateTime(item.sewingDueDate)}</td>
                                  <td className="p-2 text-center">
                                    <span className={`px-2 py-0.5 rounded-md text-[9px] font-mono ${
                                      item.sewingPVA === 'Late' 
                                        ? 'bg-rose-100 text-rose-800 font-black border border-rose-200' 
                                        : 'bg-slate-100 text-slate-700 font-bold border border-slate-250'
                                    }`}>
                                      {item.sewingPVA}
                                    </span>
                                  </td>
                                  <td className={`p-2 text-right font-mono ${severity.bg}`}>
                                    <div className="flex items-center justify-end space-x-1.5">
                                      <span className={`w-1.5 h-1.5 rounded-full ${severity.dot}`}></span>
                                      <span className={`font-black ${severity.text}`}>
                                        {formatDurationHuman(item.sewingDurationMs)}
                                      </span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* PRODUCTION LINE BREAKDOWN */}
              {showLineBreakdown && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center space-x-2">
                    <TrendingUp size={14} className="text-indigo-600" />
                    <span>Production Line Workstation Latency Comparison</span>
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {Object.entries(stats.lineStatsMap).map(([lineName, lineData]) => {
                      const avgCut = lineData.cuttingCount > 0 ? lineData.cuttingSum / lineData.cuttingCount : 0;
                      const avgSew = lineData.sewingCount > 0 ? lineData.sewingSum / lineData.sewingCount : 0;

                      return (
                        <div key={lineName} className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2">
                          <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                            <span className="font-extrabold text-xs text-slate-900">{lineName}</span>
                            <span className="text-[9px] font-bold text-slate-400 font-mono">
                              Max: {formatDurationHuman(lineData.maxStay)}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-[10px]">
                            <div>
                              <span className="text-slate-400 font-bold block">Avg Cutting Stay</span>
                              <span className="font-black text-sky-700 font-mono">{formatDurationHuman(avgCut)}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-bold block">Avg Sewing Stay</span>
                              <span className="font-black text-amber-700 font-mono">{formatDurationHuman(avgSew)}</span>
                            </div>
                          </div>

                          {lineData.longestPo && (
                            <div className="text-[9px] text-slate-500 pt-1 font-mono">
                              Peak Latency PO: <strong className="text-indigo-600">#{toUpperCase(lineData.longestPo)}</strong>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* NOTES / REMARKS */}
              {showNotes && notes && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-[10px]">
                  <span className="font-black uppercase tracking-wider text-slate-600 block">Notes & Methodological Remarks:</span>
                  <p className="text-slate-500 whitespace-pre-line leading-relaxed font-medium">{notes}</p>
                </div>
              )}

              {/* REPORT FOOTER */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-[9px] text-slate-400 font-mono">
                <span>ISA Apparel Operations System</span>
                <span>Page 1 of 1 • Confidential Operational Report</span>
                <span>{new Date().toISOString().substring(0, 10)}</span>
              </div>

            </div>

          </div>

        </div>

      </div>
    </div>
  );
}
