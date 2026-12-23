import React, { useRef, useState, useEffect, useMemo } from 'react';
import { toPng, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { 
  X, Download, FileText, Image, Check, 
  Layers, Calendar, Printer, MessageSquare, 
  TrendingUp, Info, Briefcase, Activity, CheckCircle2,
  Clock, Sparkles, Filter, AlertTriangle, PlayCircle, Eye, RefreshCw,
  ArrowUpDown, ArrowUp, ArrowDown
} from 'lucide-react';
import { ProductionOrder, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import * as XLSX from 'xlsx';
import { exportPlanVsActualComprehensiveReport } from '../utils/excel';
import { formatLocalDate, calculateWorkingMs, isCantDeliver } from '../utils/dateHelper';
import { isCmtOrder } from '../utils/modelHelper';
import { LanguageMode } from '../utils/codex';
import { YearMonthPicker } from './YearMonthPicker';
import { APP_LOGO as farrasiLogo } from '../constants/logo';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface StylizedReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: ProductionOrder[];
  processes: string[];
  activeBoardName?: string;
  selectedMonthName?: string;
  selectedLineFilter?: string;
  selectedMonthFilter?: string;
  offDays?: string[];
  ovtDays?: string[];
  langMode?: LanguageMode;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
}

type AccentColor = 'indigo' | 'emerald' | 'rose' | 'amber' | 'slate' | 'violet';
type ReportFilter = 'all' | 'actual' | 'notActual' | 'early' | 'late';

interface ColorTheme {
  primary: string; // text color
  bg: string;      // background color
  border: string;  // border color
  badge: string;   // badge classes
  gradient: string; // gradient classes
  checkbox: string; // active state classes
  accentHex: string; // hex color for visualizations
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

const TODAY_STR = '2026-07-02';

export default function StylizedReportModal({
  isOpen,
  onClose,
  orders,
  processes,
  activeBoardName = 'Production Workspace',
  selectedMonthName,
  selectedLineFilter,
  selectedMonthFilter,
  offDays = [],
  ovtDays = [],
  modelLeadTimes,
  modelCatalogue
}: StylizedReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);

  // Customizer States
  const [reportTitle, setReportTitle] = useState('');
  const [reportSubtitle, setReportSubtitle] = useState('Manufacturing Operations & Planning Summary');
  const [accentColor, setAccentColor] = useState<AccentColor>('indigo');
  const [showSummaryCards, setShowSummaryCards] = useState(true);
  const [showInteractiveGraphs, setShowInteractiveGraphs] = useState(true);
  const [showStagesList, setShowStagesList] = useState(true);
  const [showOrdersTable, setShowOrdersTable] = useState(true);
  const [showComments, setShowComments] = useState(true);
  const [comments, setComments] = useState(
    `1. Cutting Date berdasarkan terbitnya tiket cutting\n2. Sewing Date berdasarkan input d Janet\n3. FG Date berdasarkan terbitnya laporan pengiriman gudang`
  );
  const [isExporting, setIsExporting] = useState(false);
  const [exportType, setExportType] = useState<'PDF' | 'JPG' | null>(null);

  // Active Interactive Filter state inside builder
  const [activeFilter, setActiveFilter] = useState<ReportFilter>('all');
  const [lineFilter, setLineFilter] = useState<string>('All');
  const [monthFilter, setMonthFilter] = useState<string>('All');

  // Columns toggle
  const [selectedColumns, setSelectedColumns] = useState<string[]>([
    'orderNumber', 'styleCode', 'customer', 'line', 'quantity', 'completedQty', 'dueDate', 'status'
  ]);

  // Set default report title and auto remarks based on context
  useEffect(() => {
    if (isOpen && selectedLineFilter) {
      setLineFilter(selectedLineFilter);
    }
  }, [isOpen, selectedLineFilter]);

  useEffect(() => {
    if (isOpen && selectedMonthFilter) {
      setMonthFilter(selectedMonthFilter);
    }
  }, [isOpen, selectedMonthFilter]);

  // Helper local month formatter
  const formatMonthYearLocal = (yearMonthStr: string): string => {
    if (yearMonthStr === 'All') return 'All Months';
    const parts = yearMonthStr.split('-');
    const year = parts[0];
    const month = parts[1];
    if (!year || !month) return yearMonthStr;
    const date = new Date(Number(year), Number(month) - 1, 1);
    return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  };

  useEffect(() => {
    if (isOpen) {
      let title = 'Production Status Report';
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
    }
  }, [isOpen, monthFilter, lineFilter]);

  useEffect(() => {
    if (isOpen && !comments) {
      setComments(`1. Cutting Date berdasarkan terbitnya tiket cutting\n2. Sewing Date berdasarkan input d Janet\n3. FG Date berdasarkan terbitnya laporan pengiriman gudang`);
    }
  }, [isOpen]);

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  // Dynamically extract all available Months from orders' FG dueDates (dueDate)
  const availableMonths = React.useMemo(() => {
    const monthsSet = new Set<string>();
    orders.forEach(o => {
      const dateStr = o.dueDate;
      if (dateStr && dateStr.length >= 7) {
        monthsSet.add(dateStr.substring(0, 7));
      }
    });
    return ['All', ...Array.from(monthsSet).sort()];
  }, [orders]);

  const lineFilteredByMonth = monthFilter === 'All' 
    ? orders 
    : orders.filter(o => (o.dueDate || '').substring(0, 7) === monthFilter);

  // Dynamically compile available lines based on selected month
  const availableLines = ['All', ...Array.from(new Set(lineFilteredByMonth.map(o => o.line || 'Line 2'))).sort()];

  // Filter by line and month
  const lineFilteredOrders = orders.filter(o => {
    const matchesLine = lineFilter === 'All' || (o.line || 'Line 2') === lineFilter;
    const orderMonth = (o.dueDate || '').substring(0, 7);
    const matchesMonth = monthFilter === 'All' || orderMonth === monthFilter;
    return matchesLine && matchesMonth;
  });

  // Helper calculation for Early vs Late status
  const isOrderLate = (o: ProductionOrder) => {
    const finalStatus = processes[processes.length - 1] || 'Finish Good';
    const isStatusFG = o.status && o.status.trim().toLowerCase() === finalStatus.trim().toLowerCase();
    const isCompleted = isStatusFG || (o.completedQty >= o.quantity && o.quantity > 0);

    if (isCompleted) {
      if (o.actualFGFinishDate) {
        return o.actualFGFinishDate > o.dueDate;
      }
      return false; // completed on time or no late actual finish date noted
    } else {
      // Pending running order is late if due date is in the past compared to system today
      const todayStr = formatLocalDate(new Date());
      return o.dueDate < todayStr;
    }
  };

  // Helper to calculate stays for a given order
  const getOrderStays = (o: ProductionOrder) => {
    const nowTime = new Date().getTime(); // App's system today
    const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);
    
    let cuttingStayMs = 0;
    if (!isCmt && o.actualCuttingStart) {
      const start = new Date(o.actualCuttingStart).getTime();
      const end = o.actualSewingStart ? new Date(o.actualSewingStart).getTime() : nowTime;
      cuttingStayMs = calculateWorkingMs(start, end, offDays, ovtDays);
    }
    
    let sewingStayMs = 0;
    if (o.actualSewingStart) {
      const start = new Date(o.actualSewingStart).getTime();
      const end = o.actualFGFinishDate ? new Date(o.actualFGFinishDate).getTime() : nowTime;
      sewingStayMs = calculateWorkingMs(start, end, offDays, ovtDays);
    }
    
    let totalLeadTimeMs = 0;
    const totalStartStr = isCmt ? o.actualSewingStart : o.actualCuttingStart;
    if (totalStartStr) {
      const start = new Date(totalStartStr).getTime();
      const end = o.actualFGFinishDate ? new Date(o.actualFGFinishDate).getTime() : nowTime;
      totalLeadTimeMs = calculateWorkingMs(start, end, offDays, ovtDays);
    }
    
    return {
      cuttingStayMs,
      sewingStayMs,
      totalLeadTimeMs
    };
  };

  const formatDurationLocal = (ms: number) => {
    if (ms <= 0) return '0 hrs';
    const totalHours = ms / (1000 * 60 * 60);
    if (totalHours < 24) {
      return `${Math.round(totalHours)} hrs`;
    }
    const days = Math.floor(totalHours / 24);
    const remainingHours = Math.round(totalHours % 24);
    return remainingHours > 0 ? `${days}d ${remainingHours}h` : `${days}d`;
  };

  // Compute metrics
  const calculateStats = () => {
    const activeOrders = lineFilteredOrders.filter(o => !isCantDeliver(o));
    const totalQty = activeOrders.reduce((sum, o) => sum + o.quantity, 0);
    const totalCompleted = activeOrders.reduce((sum, o) => sum + o.completedQty, 0);
    const totalRemaining = Math.max(0, totalQty - totalCompleted);
    const completionPercentage = totalQty > 0 ? Math.round((totalCompleted / totalQty) * 100) : 0;
    const remainingPercentage = 100 - completionPercentage;
    const batchCount = lineFilteredOrders.length;
    const highPriorityCount = lineFilteredOrders.filter(o => o.priority === 'High').length;

    // Early vs Late calculations
    const lateOrders = lineFilteredOrders.filter(o => isOrderLate(o));
    const earlyOrders = lineFilteredOrders.filter(o => !isOrderLate(o));

    const lateCount = lateOrders.length;
    const earlyCount = earlyOrders.length;
    
    // Percent ratios
    const totalCount = lineFilteredOrders.length;
    const earlyRatio = totalCount > 0 ? Math.round((earlyCount / totalCount) * 100) : 0;
    const lateRatio = totalCount > 0 ? 100 - earlyRatio : 0;

    // Stays averages
    const ordersWithCutting = lineFilteredOrders.filter(o => o.actualCuttingStart && !isCmtOrder(o, modelLeadTimes, modelCatalogue));
    const ordersWithSewing = lineFilteredOrders.filter(o => o.actualSewingStart);
    const completedOrders = lineFilteredOrders.filter(o => {
      const finalStatus = processes[processes.length - 1] || 'Finish Good';
      return o.status && o.status.trim().toLowerCase() === finalStatus.trim().toLowerCase();
    });

    let totalCuttingStayMs = 0;
    ordersWithCutting.forEach(o => {
      const stays = getOrderStays(o);
      totalCuttingStayMs += stays.cuttingStayMs;
    });
    const avgCuttingStayMs = ordersWithCutting.length > 0 ? totalCuttingStayMs / ordersWithCutting.length : 0;

    let totalSewingStayMs = 0;
    ordersWithSewing.forEach(o => {
      const stays = getOrderStays(o);
      totalSewingStayMs += stays.sewingStayMs;
    });
    const avgSewingStayMs = ordersWithSewing.length > 0 ? totalSewingStayMs / ordersWithSewing.length : 0;

    let totalLeadTimeMs = 0;
    completedOrders.forEach(o => {
      const stays = getOrderStays(o);
      totalLeadTimeMs += stays.totalLeadTimeMs;
    });
    const avgLeadTimeMs = completedOrders.length > 0 ? totalLeadTimeMs / completedOrders.length : 0;

    return {
      qty: totalQty,
      completed: totalCompleted,
      remaining: totalRemaining,
      percent: completionPercentage,
      remainingPercent: remainingPercentage,
      batches: batchCount,
      highPriority: highPriorityCount,
      lateCount,
      earlyCount,
      earlyRatio,
      lateRatio,
      avgCuttingStayMs,
      avgSewingStayMs,
      avgLeadTimeMs
    };
  };

  const stats = calculateStats();
  const theme = COLOR_THEMES[accentColor];

  // Filters mapping
  const getFilteredOrders = () => {
    switch (activeFilter) {
      case 'actual':
        return lineFilteredOrders.filter(o => o.completedQty > 0);
      case 'notActual':
        return lineFilteredOrders.filter(o => o.completedQty < o.quantity);
      case 'late':
        return lineFilteredOrders.filter(o => isOrderLate(o));
      case 'early':
        return lineFilteredOrders.filter(o => !isOrderLate(o));
      case 'all':
      default:
        return lineFilteredOrders;
    }
  };

  const filteredOrders = getFilteredOrders();

  // Sorting Config State
  const [sortConfig, setSortConfig] = useState<{
    key: string;
    direction: 'asc' | 'desc';
  } | null>(null);

  const sortedOrders = useMemo(() => {
    if (!sortConfig) return filteredOrders;
    
    return [...filteredOrders].sort((a, b) => {
      let aVal: any;
      let bVal: any;
      
      switch (sortConfig.key) {
        case 'orderNumber':
          aVal = a.orderNumber;
          bVal = b.orderNumber;
          break;
        case 'styleCode':
          aVal = a.styleCode;
          bVal = b.styleCode;
          break;
        case 'customer':
          aVal = a.customer;
          bVal = b.customer;
          break;
        case 'line':
          aVal = a.line || 'Line 2';
          bVal = b.line || 'Line 2';
          break;
        case 'quantity':
          aVal = a.quantity;
          bVal = b.quantity;
          break;
        case 'completedQty':
          aVal = a.completedQty;
          bVal = b.completedQty;
          break;
        case 'percent':
          aVal = a.quantity > 0 ? (a.completedQty / a.quantity) * 100 : 0;
          bVal = b.quantity > 0 ? (b.completedQty / b.quantity) * 100 : 0;
          break;
        case 'cuttingStay':
          aVal = getOrderStays(a).cuttingStayMs;
          bVal = getOrderStays(b).cuttingStayMs;
          break;
        case 'sewingStay':
          aVal = getOrderStays(a).sewingStayMs;
          bVal = getOrderStays(b).sewingStayMs;
          break;
        case 'leadTime':
          aVal = getOrderStays(a).totalLeadTimeMs;
          bVal = getOrderStays(b).totalLeadTimeMs;
          break;
        case 'dueDate':
          aVal = a.dueDate;
          bVal = b.dueDate;
          break;
        case 'status':
          aVal = a.status;
          bVal = b.status;
          break;
        default:
          aVal = '';
          bVal = '';
      }
      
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
  }, [filteredOrders, sortConfig]);

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const renderSortIndicator = (key: string) => {
    if (!sortConfig || sortConfig.key !== key) {
      return <ArrowUpDown size={8} className="ml-1 text-slate-300 group-hover:text-slate-450 transition-colors inline-block" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp size={8} className="ml-1 text-indigo-600 inline-block" />
    ) : (
      <ArrowDown size={8} className="ml-1 text-indigo-600 inline-block" />
    );
  };

  // Table Column definitions
  const columns = [
    { id: 'orderNumber', label: 'PO #' },
    { id: 'styleCode', label: 'Style/Item' },
    { id: 'customer', label: 'Customer' },
    { id: 'line', label: 'Line' },
    { id: 'quantity', label: 'Target' },
    { id: 'completedQty', label: 'Actual' },
    { id: 'percent', label: 'Progress' },
    { id: 'cuttingStay', label: 'Cut Stay' },
    { id: 'sewingStay', label: 'Sew Stay' },
    { id: 'leadTime', label: 'Lead Time' },
    { id: 'dueDate', label: 'Due Date' },
    { id: 'status', label: 'Stage' }
  ];

  const toggleColumn = (colId: string) => {
    if (selectedColumns.includes(colId)) {
      if (selectedColumns.length > 1) { // keep at least one column
        setSelectedColumns(selectedColumns.filter(c => c !== colId));
      }
    } else {
      setSelectedColumns([...selectedColumns, colId]);
    }
  };

  // Helper styles for processes in report
  const getStageStyles = (p: string) => {
    const norm = p.toLowerCase();
    if (norm.includes('cut')) {
      return { text: 'text-sky-600', bg: 'bg-sky-50 border-sky-100', icon: <Layers size={14} /> };
    } else if (norm.includes('sew')) {
      return { text: 'text-amber-600', bg: 'bg-amber-50 border-amber-100', icon: <Activity size={14} /> };
    } else if (norm.includes('finish') || norm.includes('good') || norm.includes('complete')) {
      return { text: 'text-emerald-600', bg: 'bg-emerald-50 border-emerald-100', icon: <CheckCircle2 size={14} /> };
    } else {
      return { text: 'text-indigo-600', bg: 'bg-indigo-50 border-indigo-100', icon: <Sparkles size={14} /> };
    }
  };

  // Export functions
  const handleExportJpg = async () => {
    if (!reportRef.current) return;
    setIsExporting(true);
    setExportType('JPG');
    
    try {
      // Small delay to ensure state transitions complete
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
      
      // Grab base64 image of the container
      const dataUrl = await toPng(element, {
        pixelRatio: 2.2, // higher fidelity for print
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
      
      const pdfWidth = 210; // A4 size in mm
      const pdfHeight = (captureHeight * pdfWidth) / captureWidth;

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: pdfHeight > 297 ? [pdfWidth, pdfHeight] : 'a4'
      });
      
      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
      pdf.save(`${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_report.pdf`);
    } catch (err) {
      console.error('Error generating PDF:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-2 md:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl w-full max-w-6xl h-[95vh] md:h-[92vh] max-h-[95vh] flex flex-col shadow-2xl border border-slate-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Header Bar */}
        <div className="px-4 md:px-6 py-3 md:py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="hidden md:flex p-2 bg-indigo-50 text-indigo-600 rounded-xl animate-pulse shrink-0">
              <Sparkles size={18} className="stroke-[2.2]" />
            </div>
            <div>
              <h2 className="text-xs md:text-sm font-black text-slate-850 uppercase tracking-tight flex items-center">
                Interactive Executive Report Studio
                <span className="ml-2 px-1.5 py-0.5 bg-emerald-100 text-emerald-800 text-[8px] rounded-full font-extrabold uppercase">Live Analytics</span>
              </h2>
              <p className="text-[9px] md:text-[10px] text-slate-400 font-semibold">Customize report options below then export the generated high-quality file.</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-xl transition-all cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content Body split into Config (Left) & Live Preview (Right) */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          
          {/* LEFT: CONFIGURATION & INTERACTIVE CONTROLS */}
          <div className="w-full lg:w-[380px] border-b lg:border-b-0 lg:border-r border-slate-150 bg-slate-50/50 p-4 md:p-5 lg:overflow-y-auto flex flex-col justify-between space-y-4 md:space-y-5 shrink-0">
            
            <div className="space-y-4">
              {/* Interactive Status Segment */}
              <div>
                <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider block mb-2">Interactive Filter Mode</span>
                <div className="grid grid-cols-5 gap-1 bg-slate-150 p-1 rounded-xl">
                  {(['all', 'actual', 'notActual', 'early', 'late'] as ReportFilter[]).map((f) => {
                    let count = 0;
                    if (f === 'all') count = lineFilteredOrders.length;
                    else if (f === 'actual') count = lineFilteredOrders.filter(o => o.completedQty > 0).length;
                    else if (f === 'notActual') count = lineFilteredOrders.filter(o => o.completedQty < o.quantity).length;
                    else if (f === 'early') count = stats.earlyCount;
                    else if (f === 'late') count = stats.lateCount;

                    const label = f === 'all' ? 'All' : f === 'actual' ? 'Actual' : f === 'notActual' ? 'Pending' : f === 'early' ? 'Early' : 'Late';
                    const activeBg = activeFilter === f ? 'bg-white text-slate-900 shadow-3xs font-extrabold' : 'text-slate-500 hover:text-slate-700 font-semibold';
                    
                    return (
                      <button
                        key={f}
                        onClick={() => setActiveFilter(f)}
                        className={`text-[9px] py-1.5 rounded-lg transition-all text-center flex flex-col items-center justify-center cursor-pointer ${activeBg}`}
                      >
                        <span className="block">{label}</span>
                        <span className="text-[8px] opacity-75 mt-0.5">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Interactive Line Filter */}
              <div>
                <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider block mb-2">Filter by Production Line</span>
                <div className="flex flex-wrap gap-1 bg-slate-150 p-1 rounded-xl">
                  {availableLines.map((line) => {
                    const isSelected = lineFilter === line;
                    const count = line === 'All' 
                      ? lineFilteredByMonth.length 
                      : lineFilteredByMonth.filter(o => (o.line || 'Line 2') === line).length;
                    
                    return (
                      <button
                        key={line}
                        onClick={() => setLineFilter(line)}
                        className={`text-[9px] flex-1 py-1.5 rounded-lg transition-all text-center font-bold cursor-pointer ${
                          isSelected
                            ? 'bg-white text-slate-900 shadow-3xs font-extrabold'
                            : 'text-slate-500 hover:text-slate-700 hover:bg-white/40'
                        }`}
                      >
                        {line}
                        <span className="text-[8px] font-mono opacity-70 ml-1">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Interactive Month Filter */}
              <div>
                <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider block mb-2">Filter by Month</span>
                <YearMonthPicker
                  value={monthFilter}
                  onChange={setMonthFilter}
                  availableMonths={availableMonths}
                  variant="split"
                  totalOrdersCount={orders.length}
                  getMonthBadge={(mId) => ({
                    liveCount: orders.filter(o => (o.dueDate || '').substring(0, 7) === mId).length,
                    showLiveCountBadge: true,
                  })}
                  className="w-full"
                />
              </div>

              {/* Title & Subtitle */}
              <div className="space-y-3">
                <div>
                  <label className="block text-[9px] font-black uppercase text-slate-400 mb-1.5">Document Title</label>
                  <input 
                    type="text"
                    value={reportTitle}
                    onChange={(e) => setReportTitle(e.target.value)}
                    placeholder="Enter document title..."
                    className="w-full bg-white border border-slate-200 text-slate-800 text-xs px-3 py-2 rounded-xl outline-hidden focus:border-indigo-500 shadow-3xs font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-black uppercase text-slate-400 mb-1.5">Subtitle / Department</label>
                  <input 
                    type="text"
                    value={reportSubtitle}
                    onChange={(e) => setReportSubtitle(e.target.value)}
                    placeholder="Enter subtitle..."
                    className="w-full bg-white border border-slate-200 text-slate-800 text-xs px-3 py-2 rounded-xl outline-hidden focus:border-indigo-500 shadow-3xs font-medium"
                  />
                </div>
              </div>

              {/* Accent Color Chooser */}
              <div>
                <label className="block text-[9px] font-black uppercase text-slate-400 mb-2">Accent Theme</label>
                <div className="grid grid-cols-6 gap-2">
                  {(Object.keys(COLOR_THEMES) as AccentColor[]).map((col) => (
                    <button
                      key={col}
                      onClick={() => setAccentColor(col)}
                      className={`h-8 rounded-xl border flex items-center justify-center transition-all capitalize text-[9px] font-bold cursor-pointer ${
                        accentColor === col 
                          ? 'border-slate-850 shadow-xs scale-102 font-black' 
                          : 'border-slate-200 bg-white hover:border-slate-350 hover:scale-101'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full mr-1 bg-gradient-to-br ${COLOR_THEMES[col].gradient}`} />
                      <span className="sr-only">{col}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Sections Toggle */}
              <div>
                <label className="block text-[9px] font-black uppercase text-slate-400 mb-2">Include Sections</label>
                <div className="grid grid-cols-2 gap-2 bg-white rounded-xl border border-slate-200 p-3 shadow-3xs">
                  <label className="flex items-center space-x-2 text-[10px] text-slate-650 font-bold cursor-pointer select-none">
                    <input 
                      type="checkbox"
                      checked={showSummaryCards}
                      onChange={(e) => setShowSummaryCards(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 h-3 w-3"
                    />
                    <span>KPI Summary</span>
                  </label>
                  <label className="flex items-center space-x-2 text-[10px] text-slate-650 font-bold cursor-pointer select-none">
                    <input 
                      type="checkbox"
                      checked={showInteractiveGraphs}
                      onChange={(e) => setShowInteractiveGraphs(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 h-3 w-3"
                    />
                    <span>Interactive Charts</span>
                  </label>
                  <label className="flex items-center space-x-2 text-[10px] text-slate-650 font-bold cursor-pointer select-none">
                    <input 
                      type="checkbox"
                      checked={showStagesList}
                      onChange={(e) => setShowStagesList(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 h-3 w-3"
                    />
                    <span>Stage Breakdown</span>
                  </label>
                  <label className="flex items-center space-x-2 text-[10px] text-slate-650 font-bold cursor-pointer select-none">
                    <input 
                      type="checkbox"
                      checked={showOrdersTable}
                      onChange={(e) => setShowOrdersTable(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 h-3 w-3"
                    />
                    <span>Schedule Table</span>
                  </label>
                  <label className="flex items-center space-x-2 text-[10px] text-slate-650 font-bold cursor-pointer select-none col-span-2">
                    <input 
                      type="checkbox"
                      checked={showComments}
                      onChange={(e) => setShowComments(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 h-3 w-3"
                    />
                    <span>Operational Remarks Remarks</span>
                  </label>
                </div>
              </div>

              {/* Column Selection for Table */}
              {showOrdersTable && (
                <div>
                  <label className="block text-[9px] font-black uppercase text-slate-400 mb-2">Table Columns</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 bg-white rounded-xl border border-slate-200 p-2.5 shadow-3xs">
                    {columns.map(col => (
                      <label key={col.id} className="flex items-center space-x-2 text-[10px] text-slate-600 font-bold cursor-pointer select-none p-1.5 rounded-lg hover:bg-slate-50 min-h-[32px] transition-colors">
                        <input 
                          type="checkbox"
                          checked={selectedColumns.includes(col.id)}
                          onChange={() => toggleColumn(col.id)}
                          className="rounded text-indigo-600 h-3.5 w-3.5 shrink-0"
                        />
                        <span className="truncate">{col.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Custom Remark Remarks block */}
              {showComments && (
                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="block text-[9px] font-black uppercase text-slate-400">Operational Remarks</label>
                    <span className="text-[8px] text-slate-400 font-bold flex items-center"><MessageSquare size={10} className="mr-0.5" /> Text/Markdown template</span>
                  </div>
                  <textarea
                    value={comments}
                    onChange={(e) => setComments(e.target.value)}
                    rows={4}
                    placeholder="Enter any status comments, warnings, delay reports, or manager highlights..."
                    className="w-full bg-white border border-slate-200 text-slate-800 text-[11px] p-2.5 rounded-xl outline-hidden focus:border-indigo-500 shadow-3xs font-medium resize-none leading-relaxed"
                  />
                </div>
              )}
            </div>

            {/* Downloader CTA buttons */}
            <div className="pt-4 border-t border-slate-150 space-y-2">
              <div className="flex items-center space-x-1 text-[9px] text-slate-400 font-bold">
                <Info size={11} />
                <span>Exports high-fidelity structured workbook sheets</span>
              </div>
              <div className="flex flex-col space-y-2">
                <button
                  onClick={() => {
                    exportPlanVsActualComprehensiveReport(orders);
                  }}
                  className="w-full flex items-center justify-center space-x-1.5 text-white font-black text-xs py-2.5 rounded-xl transition-all cursor-pointer shadow-3xs hover:brightness-95"
                  style={{ background: `var(--color-${accentColor}-600)` }}
                >
                  <Download size={14} />
                  <span>Export Excel Spreadsheet</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={handleExportPdf}
                    disabled={isExporting}
                    className="flex items-center justify-center space-x-1.5 bg-white hover:bg-slate-50 text-slate-700 font-bold text-[10px] py-2 rounded-xl border border-slate-200 transition-all cursor-pointer shadow-3xs hover:border-slate-350 disabled:opacity-50"
                  >
                    {isExporting && exportType === 'PDF' ? (
                      <span className="h-2.5 w-2.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <FileText size={11} className="text-slate-500" />
                    )}
                    <span>Flat Image PDF</span>
                  </button>
                  <button
                    onClick={handleExportJpg}
                    disabled={isExporting}
                    className="flex items-center justify-center space-x-1.5 bg-white hover:bg-slate-50 text-slate-700 font-bold text-[10px] py-2 rounded-xl border border-slate-200 transition-all cursor-pointer shadow-3xs hover:border-slate-350 disabled:opacity-50"
                  >
                    {isExporting && exportType === 'JPG' ? (
                      <span className="h-2.5 w-2.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Image size={11} className="text-slate-500" />
                    )}
                    <span>Export JPG</span>
                  </button>
                </div>
              </div>
            </div>

          </div>

          {/* RIGHT: LIVE PREVIEW SCREEN WITH FULL INTERACTIVE HOVER MAPS */}
          <div className="flex-1 bg-slate-100 p-4 md:p-8 overflow-auto flex flex-col items-center justify-start min-h-[500px] lg:min-h-0 relative">
            
            {/* Swipe hint for mobile devices */}
            <div className="lg:hidden w-full max-w-[780px] mb-3 bg-indigo-50 border border-indigo-150 text-indigo-800 rounded-xl p-3 flex items-center justify-between text-[11px] font-bold shadow-3xs shrink-0 select-none">
              <div className="flex items-center space-x-2">
                <span className="p-1 bg-indigo-200 text-indigo-700 rounded-lg">💡</span>
                <span><b>Tip:</b> Geser (Swipe) layar ke kanan-kiri untuk membaca seluruh lembar dokumen.</span>
              </div>
            </div>

            {/* Centered A4 Mockup frame */}
            <div 
              id="report-print-target"
              ref={reportRef}
              className="bg-white text-slate-800 p-9 shadow-lg border border-slate-200 rounded-2xl w-[780px] min-w-[780px] min-h-[1050px] flex flex-col justify-between font-sans text-xs relative overflow-hidden shrink-0"
            >
              
              {/* Inner content wrapper */}
              <div className="space-y-6">
                
                {/* Visual Header Ribbon Accent */}
                <div className={`absolute top-0 left-0 right-0 h-2.5 bg-gradient-to-r ${theme.gradient}`} />
                
                {/* 1. Document Header Block */}
                <div className="flex justify-between items-start pt-2">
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
                      <span className={`text-[9px] font-black uppercase tracking-widest ${theme.primary}`}>{activeBoardName}</span>
                      <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">{reportTitle || 'Production Status Report'}</h1>
                      <p className="text-[11px] text-slate-400 font-bold tracking-tight">{reportSubtitle}</p>
                    </div>
                  </div>
                  <div className="text-right space-y-1 font-mono text-[9px] text-slate-400">
                    <div>DATE: {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
                    <div>TIME: {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })} UTC</div>
                    <div>ORDERS COUNT: {lineFilteredOrders.length} batches</div>
                  </div>
                </div>

                {/* Filter info band */}
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-150 flex items-center justify-between text-[10px] text-slate-500 font-bold">
                  <div className="flex items-center space-x-4">
                    <span className="flex items-center"><Calendar size={12} className="mr-1 text-slate-400" /> Month: <b className="text-slate-800 ml-1">{formatMonthYearLocal(monthFilter)}</b></span>
                    <span className="flex items-center"><Briefcase size={12} className="mr-1 text-slate-400" /> Production Line: <b className="text-slate-800 ml-1">{lineFilter || 'All Lines'}</b></span>
                  </div>
                  <span className={`text-[9px] px-2 py-0.5 rounded-full border ${theme.badge}`}>INTERNAL EXECUTIVE COPY</span>
                </div>

                {/* 2. KPI Metrics Summary Cards */}
                {showSummaryCards && (
                  <div className="grid grid-cols-4 gap-4">
                    <button 
                      onClick={() => setActiveFilter('all')}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        activeFilter === 'all' 
                          ? `bg-white ${theme.border} ring-2 ring-indigo-500` 
                          : 'bg-slate-50/50 border-slate-150 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <span className="text-[8px] font-bold text-slate-400 uppercase tracking-wider block mb-1 flex justify-between items-center">
                        Total Orders
                        <Filter size={8} className="text-slate-400" />
                      </span>
                      <div className="flex items-baseline space-x-1.5">
                        <span className="text-lg font-black text-slate-850">{stats.batches}</span>
                        <span className="text-[9px] text-slate-400 font-medium">batches</span>
                      </div>
                      <div className="w-full bg-slate-150 h-1 rounded-full overflow-hidden mt-2">
                        <div className="h-full bg-slate-400 w-full" />
                      </div>
                    </button>

                    <button 
                      onClick={() => setActiveFilter('actual')}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        activeFilter === 'actual' 
                          ? `bg-white ${theme.border} ring-2 ring-indigo-500` 
                          : 'bg-slate-50/50 border-slate-150 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <span className="text-[8px] font-bold text-slate-400 uppercase tracking-wider block mb-1 flex justify-between items-center">
                        Overall Completion
                        <CheckCircle2 size={9} className="text-emerald-500" />
                      </span>
                      <div className="flex items-baseline space-x-1.5">
                        <span className="text-lg font-black text-slate-850">{stats.percent}%</span>
                        <span className="text-[9px] text-slate-400 font-medium">actual</span>
                      </div>
                      <div className="w-full bg-slate-150 h-1.5 rounded-full overflow-hidden mt-2">
                        <div className="h-full rounded-full" style={{ width: `${stats.percent}%`, backgroundColor: `var(--color-${accentColor}-600)` }} />
                      </div>
                    </button>

                    <button 
                      onClick={() => setActiveFilter('notActual')}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        activeFilter === 'notActual' 
                          ? `bg-white ${theme.border} ring-2 ring-indigo-500` 
                          : 'bg-slate-50/50 border-slate-150 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <span className="text-[8px] font-bold text-slate-400 uppercase tracking-wider block mb-1 flex justify-between items-center">
                        Pending Volume
                        <Clock size={8} className="text-indigo-500" />
                      </span>
                      <div className="flex items-baseline space-x-1.5">
                        <span className="text-lg font-black text-indigo-650">{stats.remainingPercent}%</span>
                        <span className="text-[9px] text-slate-400 font-medium">not actual</span>
                      </div>
                      <div className="w-full bg-slate-150 h-1.5 rounded-full overflow-hidden mt-2">
                        <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${stats.remainingPercent}%` }} />
                      </div>
                    </button>

                    <button 
                      onClick={() => setActiveFilter('late')}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        activeFilter === 'late' 
                          ? 'bg-rose-50/50 border-rose-200 ring-2 ring-rose-500' 
                          : 'bg-slate-50/50 border-slate-150 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <span className="text-[8px] font-bold text-slate-400 uppercase tracking-wider block mb-1 flex justify-between items-center">
                        Late FG
                        <AlertTriangle size={9} className="text-rose-500" />
                      </span>
                      <div className="flex items-baseline space-x-1.5">
                        <span className="text-lg font-black text-rose-600">{stats.lateCount}</span>
                        <span className="text-[9px] text-slate-400 font-medium">batches</span>
                      </div>
                      <div className="w-full bg-slate-150 h-1 rounded-full overflow-hidden mt-2">
                        <div className="h-full bg-rose-500 rounded-full" style={{ width: `${stats.batches > 0 ? (stats.lateCount / stats.batches) * 100 : 0}%` }} />
                      </div>
                    </button>
                  </div>
                )}

                {/* Lead Time & Stage Stay Analytics Sub-Grid */}
                {showSummaryCards && (
                  <div className="grid grid-cols-3 gap-4 border border-slate-150 bg-slate-50/40 rounded-2xl p-4">
                    <div className="space-y-1">
                      <span className="text-[8px] font-black uppercase text-slate-400 tracking-wider block flex items-center">
                        <span className="mr-1">✂️</span> Avg Cutting Stay
                      </span>
                      <div className="text-sm font-extrabold text-slate-800 font-mono">
                        {stats.avgCuttingStayMs > 0 ? formatDurationLocal(stats.avgCuttingStayMs) : 'N/A'}
                      </div>
                      <span className="text-[8px] text-slate-400 block font-medium">Time from Cutting start to Sewing start</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[8px] font-black uppercase text-slate-400 tracking-wider block flex items-center">
                        <span className="mr-1">🧵</span> Avg Sewing Stay
                      </span>
                      <div className="text-sm font-extrabold text-slate-800 font-mono">
                        {stats.avgSewingStayMs > 0 ? formatDurationLocal(stats.avgSewingStayMs) : 'N/A'}
                      </div>
                      <span className="text-[8px] text-slate-400 block font-medium">Time from Sewing start to Finish Good pack</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[8px] font-black uppercase text-slate-400 tracking-wider block flex items-center">
                        <span className="mr-1">🏁</span> Avg Total Lead Time
                      </span>
                      <div className="text-sm font-extrabold text-indigo-650 font-mono">
                        {stats.avgLeadTimeMs > 0 ? formatDurationLocal(stats.avgLeadTimeMs) : 'N/A'}
                      </div>
                      <span className="text-[8px] text-indigo-500 block font-medium">Cycle time from Cut start to FG completion</span>
                    </div>
                  </div>
                )}

                {/* NEW INTERACTIVE VISUAL BREAKDOWNS (Actual vs Not Actual / Early vs Late) */}
                {showInteractiveGraphs && (
                  <div className="grid grid-cols-2 gap-5 bg-slate-50/50 border border-slate-150 rounded-2xl p-4">
                    
                    {/* Visual Segment A: Actual vs. Not Actual Quantity */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">Actual Volume vs Remaining</span>
                        <span className="text-[9px] font-bold text-slate-500">Total target: {stats.qty.toLocaleString()} pcs</span>
                      </div>
                      
                      {/* Stylized Double Stacked Bar */}
                      <div className="h-5 bg-slate-150 rounded-lg overflow-hidden flex font-mono text-[9px] font-bold text-white shadow-3xs">
                        {stats.completed > 0 && (
                          <button
                            onClick={() => setActiveFilter('actual')}
                            className="bg-emerald-500 hover:opacity-90 transition-all flex items-center justify-center px-1 border-r border-white/20 select-none cursor-pointer"
                            style={{ width: `${stats.percent}%` }}
                            title={`Completed actual: ${stats.completed.toLocaleString()} pcs`}
                          >
                            <span>{stats.percent}% Actual</span>
                          </button>
                        )}
                        {stats.remaining > 0 && (
                          <button
                            onClick={() => setActiveFilter('notActual')}
                            className="bg-indigo-500 hover:opacity-90 transition-all flex items-center justify-center px-1 select-none cursor-pointer"
                            style={{ width: `${stats.remainingPercent}%` }}
                            title={`Remaining not actual: ${stats.remaining.toLocaleString()} pcs`}
                          >
                            <span>{stats.remainingPercent}% Pending</span>
                          </button>
                        )}
                      </div>

                      {/* Legend Row */}
                      <div className="grid grid-cols-2 gap-4 text-[10px] text-slate-500 font-bold">
                        <div className="flex items-center space-x-1.5 cursor-pointer hover:text-slate-800" onClick={() => setActiveFilter('actual')}>
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 block" />
                          <span>Actual Completed: <b>{stats.completed.toLocaleString()}</b></span>
                        </div>
                        <div className="flex items-center space-x-1.5 cursor-pointer hover:text-slate-800" onClick={() => setActiveFilter('notActual')}>
                          <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 block" />
                          <span>Not Actual Remaining: <b>{stats.remaining.toLocaleString()}</b></span>
                        </div>
                      </div>
                    </div>

                    {/* Visual Segment B: Early vs. Late Timeline Performance */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">Schedule Health Analysis</span>
                        <span className="text-[9px] font-bold text-slate-500">Fulfillment deadline audit</span>
                      </div>

                      {/* Stylized Double Stacked Bar */}
                      <div className="h-5 bg-slate-150 rounded-lg overflow-hidden flex font-mono text-[9px] font-bold text-white shadow-3xs">
                        {stats.earlyCount > 0 && (
                          <button
                            onClick={() => setActiveFilter('early')}
                            className="bg-emerald-600 hover:opacity-90 transition-all flex items-center justify-center px-1 border-r border-white/20 select-none cursor-pointer"
                            style={{ width: `${stats.earlyRatio}%` }}
                            title={`On Track / Early: ${stats.earlyCount} batches`}
                          >
                            <span>{stats.earlyRatio}% On-Time / Early</span>
                          </button>
                        )}
                        {stats.lateCount > 0 && (
                          <button
                            onClick={() => setActiveFilter('late')}
                            className="bg-rose-500 hover:opacity-90 transition-all flex items-center justify-center px-1 select-none cursor-pointer"
                            style={{ width: `${stats.lateRatio}%` }}
                            title={`Late FG: ${stats.lateCount} batches`}
                          >
                            <span>{stats.lateRatio}% Late FG</span>
                          </button>
                        )}
                      </div>

                      {/* Legend Row */}
                      <div className="grid grid-cols-2 gap-4 text-[10px] text-slate-500 font-bold">
                        <div className="flex items-center space-x-1.5 cursor-pointer hover:text-slate-800" onClick={() => setActiveFilter('early')}>
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-650 block" />
                          <span>On Track / Early: <b>{stats.earlyCount}</b></span>
                        </div>
                        <div className="flex items-center space-x-1.5 cursor-pointer hover:text-slate-800" onClick={() => setActiveFilter('late')}>
                          <span className="w-2.5 h-2.5 rounded-full bg-rose-500 block" />
                          <span>Late FG: <b>{stats.lateCount}</b></span>
                        </div>
                      </div>
                    </div>

                  </div>
                )}

                {/* 3. Stages Distribution */}
                {showStagesList && (
                  <div className="space-y-2">
                    <span className="text-[8px] font-bold text-slate-450 uppercase tracking-wider block">Production Stage Breakdown</span>
                    <div className="grid grid-cols-4 gap-3">
                      {processes.map(proc => {
                        const stageOrders = lineFilteredOrders.filter(o => o.status === proc && !isCantDeliver(o));
                        const stageCount = stageOrders.length;
                        const stageQty = stageOrders.reduce((sum, o) => sum + o.quantity, 0);
                        const styles = getStageStyles(proc);

                        return (
                          <div key={proc} className="bg-white rounded-xl border border-slate-150 p-2.5 flex items-center justify-between">
                            <div className="space-y-0.5">
                              <span className="text-[9px] font-bold text-slate-450 uppercase block truncate max-w-[120px]">{proc}</span>
                              <span className="text-sm font-black text-slate-850">
                                {stageCount} <span className="text-[9px] font-bold text-slate-400">{stageCount === 1 ? 'batch' : 'batches'}</span>
                              </span>
                            </div>
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${styles.bg} ${styles.text}`}>
                              {stageQty.toLocaleString()} pcs
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 4. Main Schedule Table */}
                {showOrdersTable && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[8px] font-bold text-slate-450 uppercase tracking-wider block">
                        Active Production Schedule List
                        {activeFilter !== 'all' && (
                          <span className="ml-2 font-black text-indigo-600 bg-indigo-50 border border-indigo-150 px-1.5 py-0.2 rounded-full uppercase text-[7px]">
                            Filtered: {activeFilter}
                          </span>
                        )}
                      </span>
                      {activeFilter !== 'all' && (
                        <button
                          onClick={() => setActiveFilter('all')}
                          className="text-[9px] text-indigo-600 hover:text-indigo-800 font-extrabold flex items-center space-x-0.5 cursor-pointer"
                        >
                          <RefreshCw size={10} />
                          <span>Clear filters</span>
                        </button>
                      )}
                    </div>
                    
                    <div className="border border-slate-150 rounded-xl overflow-hidden bg-white">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse min-w-[650px]">
                        <thead>
                          <tr className="bg-slate-50 text-[8px] font-black uppercase text-slate-400 border-b border-slate-150 select-none">
                            {columns.filter(c => selectedColumns.includes(c.id)).map(col => (
                              <th 
                                key={col.id} 
                                onClick={() => requestSort(col.id)}
                                className="p-2.5 font-black cursor-pointer hover:bg-slate-100/60 hover:text-slate-700 transition-colors group"
                              >
                                <span className="flex items-center">
                                  <span>{col.label}</span>
                                  {renderSortIndicator(col.id)}
                                </span>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sortedOrders.slice(0, 10).map((order) => { // limit to 10 rows to guarantee single page print fitting perfectly with the visual segments
                            const percent = order.quantity > 0 ? Math.round((order.completedQty / order.quantity) * 100) : 0;
                            const stageStyles = getStageStyles(order.status);
                            const late = isOrderLate(order);

                            return (
                              <tr key={order.id} className={`hover:bg-slate-50/50 text-[10px] text-slate-650 font-bold ${late ? 'bg-rose-50/20' : ''}`}>
                                {selectedColumns.includes('orderNumber') && (
                                  <td className="p-2.5">
                                    {(() => {
                                      const norm = (order.status || '').toLowerCase().trim();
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
                                        <span className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold border shadow-3xs ${badgeStyle}`}>
                                          <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} />
                                          <span>{order.orderNumber}</span>
                                        </span>
                                      );
                                    })()}
                                  </td>
                                )}
                                {selectedColumns.includes('styleCode') && (
                                  <td className="p-2.5 truncate max-w-[110px]" title={order.styleCode}>{order.styleCode}</td>
                                )}
                                {selectedColumns.includes('customer') && (
                                  <td className="p-2.5 truncate max-w-[110px]" title={order.customer}>{order.customer}</td>
                                )}
                                {selectedColumns.includes('line') && (
                                  <td className="p-2.5">{order.line || '-'}</td>
                                )}
                                {selectedColumns.includes('quantity') && (
                                  <td className="p-2.5 text-slate-700">{order.quantity.toLocaleString()}</td>
                                )}
                                {selectedColumns.includes('completedQty') && (
                                  <td className="p-2.5 text-slate-700">{order.completedQty.toLocaleString()}</td>
                                )}
                                {selectedColumns.includes('percent') && (
                                  <td className="p-2.5">
                                    <div className="flex items-center space-x-1.5">
                                      <span className="w-7 text-right text-[9px] font-black">{percent}%</span>
                                      <div className="w-12 bg-slate-100 h-1.5 rounded-full overflow-hidden">
                                        <div className="bg-indigo-650 h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: percent === 100 ? '#10b981' : `var(--color-${accentColor}-600)` }} />
                                      </div>
                                    </div>
                                  </td>
                                )}
                                {selectedColumns.includes('cuttingStay') && (
                                  <td className="p-2.5 font-mono text-[9px] text-slate-500">
                                    {isCmtOrder(order, modelLeadTimes, modelCatalogue)
                                      ? 'CMT (Skip)'
                                      : order.actualCuttingStart
                                      ? formatDurationLocal(getOrderStays(order).cuttingStayMs)
                                      : '--'}
                                  </td>
                                )}
                                {selectedColumns.includes('sewingStay') && (
                                  <td className="p-2.5 font-mono text-[9px] text-slate-500">
                                    {order.actualSewingStart ? formatDurationLocal(getOrderStays(order).sewingStayMs) : '--'}
                                  </td>
                                )}
                                {selectedColumns.includes('leadTime') && (
                                  <td className="p-2.5 font-mono text-[9px] text-indigo-650 font-bold">
                                    {(isCmtOrder(order, modelLeadTimes, modelCatalogue) ? order.actualSewingStart : order.actualCuttingStart) && (order.status.toLowerCase() === 'finish good' || order.status.toLowerCase() === 'completed' || order.completedQty >= order.quantity) 
                                      ? formatDurationLocal(getOrderStays(order).totalLeadTimeMs) 
                                      : '--'}
                                  </td>
                                )}
                                {selectedColumns.includes('dueDate') && (
                                  <td className={`p-2.5 font-mono text-[9px] ${late ? 'text-rose-600 font-extrabold' : 'text-slate-500'}`}>
                                    {order.dueDate}
                                    {late && <span className="ml-1 text-[8px] bg-rose-100 text-rose-700 px-1 py-0.1 rounded-md uppercase tracking-tight leading-none font-black">LATE FG</span>}
                                  </td>
                                )}
                                {selectedColumns.includes('status') && (
                                  <td className="p-2.5">
                                    <span className={`px-2 py-0.5 rounded-md border text-[8px] font-black uppercase ${stageStyles.bg} ${stageStyles.text}`}>
                                      {order.status}
                                    </span>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                          
                          {filteredOrders.length > 10 && (
                            <tr>
                              <td colSpan={selectedColumns.length} className="p-2 bg-slate-50 text-center text-[9px] font-bold text-slate-400 italic">
                                ... and {(filteredOrders.length - 10)} other production orders truncated for report presentation fitting ...
                              </td>
                            </tr>
                          )}

                          {filteredOrders.length === 0 && (
                            <tr>
                              <td colSpan={selectedColumns.length} className="p-6 text-center text-slate-400 italic font-bold">
                                No production orders match the interactive filter "{activeFilter}". Click "All" above to reset.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* 5. Custom Operational remarks remarks */}
                {showComments && comments.trim() && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-extrabold text-slate-600 uppercase tracking-wider block">Operational Summary & Manager Remarks</span>
                    <div className="bg-slate-50 border border-slate-150 rounded-xl p-3 text-[12px] md:text-[13px] text-slate-900 font-bold leading-relaxed whitespace-pre-wrap">
                      {comments}
                    </div>
                  </div>
                )}

              </div>

              {/* 6. Document Footer / Metadata Info */}
              <div className="pt-6 border-t border-slate-150 mt-6 flex justify-between items-end text-[9px] text-slate-400 font-semibold font-sans">
                <div>
                  <p>REPORT GENERATED BY FSA PPIC • © RESA SAPTAHANURA</p>
                  <p className="text-[8px] text-slate-350">Data source: Live Local & Firebase Cloud Sync Database</p>
                </div>
                <div className="text-right">
                  <p>Page 1 of 1</p>
                  <p className="text-[8px] text-slate-350">Automated System Audit Log Ref: {Math.random().toString(36).substring(2, 8).toUpperCase()}</p>
                </div>
              </div>

            </div>

          </div>

        </div>

      </div>
    </div>
  );
}
