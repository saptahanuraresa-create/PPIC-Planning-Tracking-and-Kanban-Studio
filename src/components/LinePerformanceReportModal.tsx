import React, { useRef, useState, useEffect, useMemo } from 'react';
import { toPng, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { 
  X, Download, FileText, Image, Check, 
  Calendar, Filter, CheckCircle2, AlertCircle, Info, Sparkles, TrendingUp, Printer, Monitor, BarChart2
} from 'lucide-react';
import { ProductionOrder, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import { calculateStageDueDates, formatLocalDate, parseLocalDate } from '../utils/dateHelper';
import { isCmtOrder } from '../utils/modelHelper';
import { YearMonthPicker } from './YearMonthPicker';
import { APP_LOGO as farrasiLogo } from '../constants/logo';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface LinePerformanceReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: ProductionOrder[];
  processes?: string[];
  offDays?: string[];
  ovtDays?: string[];
  activeBoardName?: string;
  selectedMonthFilter?: string;
  selectedLineFilter?: string;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
}

type ReportStage = 'cutting' | 'sewing' | 'fg';
type ReportTheme = 'dark-slate' | 'light-print';
type ExportSizeOption = 'standard' | '16:9';

export default function LinePerformanceReportModal({
  isOpen,
  onClose,
  orders: rawOrders,
  offDays = [],
  ovtDays = [],
  activeBoardName = 'Production Workspace',
  selectedMonthFilter = 'All',
  selectedLineFilter = 'All',
  modelLeadTimes,
  modelCatalogue
}: LinePerformanceReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);

  const [theme, setTheme] = useState<ReportTheme>('light-print');
  const [exportSize, setExportSize] = useState<ExportSizeOption>('standard');
  const [stageFilter, setStageFilter] = useState<ReportStage>('sewing');
  const [monthFilter, setMonthFilter] = useState<string>('All');
  const [graphViewMode, setGraphViewMode] = useState<'summary' | 'trend'>('summary');
  const [graphMetric, setGraphMetric] = useState<'acceptable' | 'strict'>('acceptable');

  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [hoveredSummaryIdx, setHoveredSummaryIdx] = useState<number | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<string | null>(null);
  const [executiveNotes, setExecutiveNotes] = useState<string>(() => {
    try {
      return localStorage.getItem('line_perf_exec_notes') || '';
    } catch {
      return '';
    }
  });

  const handleExecutiveNotesChange = (val: string) => {
    setExecutiveNotes(val);
    try {
      localStorage.setItem('line_perf_exec_notes', val);
    } catch {}
  };

  // Sync initial month filter from parent on mount or prop change - runs only
  // when the parent's own selection changes, not on every board data update.
  useEffect(() => {
    if (selectedMonthFilter && selectedMonthFilter !== 'All') {
      setMonthFilter(selectedMonthFilter);
    } else {
      const monthsSet = new Set<string>();
      rawOrders.forEach(o => {
        if (o.dueDate && o.dueDate.length >= 7) {
          monthsSet.add(o.dueDate.substring(0, 7));
        }
      });
      const sortedMonths = Array.from(monthsSet).sort();
      if (sortedMonths.length > 0) {
        setMonthFilter(sortedMonths[sortedMonths.length - 1]);
      } else {
        setMonthFilter('All');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMonthFilter]);

  // Extract available month list
  const availableMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    rawOrders.forEach(o => {
      if (o.dueDate && o.dueDate.length >= 7) {
        monthsSet.add(o.dueDate.substring(0, 7));
      }
    });
    return Array.from(monthsSet).sort();
  }, [rawOrders]);

  // Sanitize actual dates based on order stage progression
  const orders = useMemo(() => {
    return rawOrders.map(o => {
      const cleanOrder = { ...o };
      const isCmt = isCmtOrder(cleanOrder, modelLeadTimes, modelCatalogue);
      if (isCmt) {
        cleanOrder.actualCuttingStart = undefined;
      }
      if (!isCmt && !cleanOrder.actualCuttingStart) {
        cleanOrder.actualSewingStart = null;
        cleanOrder.actualFGFinishDate = null;
      } else if (!cleanOrder.actualSewingStart) {
        cleanOrder.actualFGFinishDate = null;
      }
      return cleanOrder;
    });
  }, [rawOrders, modelLeadTimes, modelCatalogue]);

  // Daily Trend Items Data
  const dailyReportData = useMemo(() => {
    if (monthFilter === 'All') return [];
    const [yearStr, monthStr] = monthFilter.split('-');
    const year = parseInt(yearStr);
    const month = parseInt(monthStr);
    if (isNaN(year) || isNaN(month)) return [];

    const daysInMonth = new Date(year, month, 0).getDate();
    const result = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${yearStr}-${monthStr.padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      result.push({ dateStr, dayNum: day });
    }
    return result;
  }, [monthFilter]);

  // Main Dedicated Line 1 vs Line 2 vs Line 3 Comparison Computation
  const lineComparison = useMemo(() => {
    const todayStr = formatLocalDate(new Date());

    const getMetricsForLine = (lineName: string) => {
      const filteredOrders = orders.filter(o => {
        if (stageFilter === 'cutting' && isCmtOrder(o, modelLeadTimes, modelCatalogue)) {
          return false;
        }
        if (monthFilter !== 'All') {
          const dueInMonth = o.dueDate && o.dueDate.substring(0, 7) === monthFilter;
          let actInMonth = false;
          if (stageFilter === 'cutting' && o.actualCuttingStart) {
            actInMonth = o.actualCuttingStart.substring(0, 7) === monthFilter;
          } else if (stageFilter === 'sewing' && o.actualSewingStart) {
            actInMonth = o.actualSewingStart.substring(0, 7) === monthFilter;
          } else if (stageFilter === 'fg' && o.actualFGFinishDate) {
            actInMonth = o.actualFGFinishDate.substring(0, 7) === monthFilter;
          }
          if (!dueInMonth && !actInMonth) return false;
        }
        const orderLine = o.line || 'Line 2';
        return orderLine.toLowerCase() === lineName.toLowerCase();
      });

      let strictCount = 0;
      let earlyCount = 0;
      let lateCount = 0;
      let deliveredCount = 0;
      let plannedCount = 0;
      let missedCount = 0;

      filteredOrders.forEach(order => {
        const stages = calculateStageDueDates(order.dueDate, offDays, ovtDays);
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

        let isMissed = false;
        if (stageFilter === 'fg') {
          if (order.isMissed) {
            isMissed = true;
          } else if (planDate) {
            const planMonth = planDate.substring(0, 7);
            if (actDate) {
              const actMonth = actDate.substring(0, 7);
              if (actDate > planDate && actMonth > planMonth) isMissed = true;
            } else {
              const currentMonthStr = todayStr.substring(0, 7);
              if (planMonth < currentMonthStr) isMissed = true;
            }
          }
        } else {
          const isAutoMissed = !actDate && planDate && planDate < todayStr;
          isMissed = !!order.isMissed || !!isAutoMissed;
        }

        if (isMissed) missedCount++;
        if (order.isMissed) return;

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

    // Daily accuracy trend comparison
    const dailyTrend = dailyReportData.map(day => {
      const dStr = day.dateStr;
      const dayLabel = dStr.split('-').slice(1).join('/');

      const getLineDaily = (lName: string) => {
        const lOrders = orders.filter(o => {
          if (stageFilter === 'cutting' && isCmtOrder(o, modelLeadTimes, modelCatalogue)) return false;
          return (o.line || 'Line 2').toLowerCase() === lName.toLowerCase();
        });
        let pCount = 0;
        let sCount = 0;
        let aCount = 0;

        lOrders.forEach(o => {
          const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays);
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

          if (planDate === dStr) {
            pCount++;
            if (actDate) {
              if (actDate <= planDate) {
                aCount++;
                if (actDate === planDate) sCount++;
              }
            }
          }
        });

        const denom = Math.max(pCount, 1);
        return {
          strict: Math.round((sCount / denom) * 100),
          acceptable: Math.round((aCount / denom) * 100),
          plannedCount: pCount
        };
      };

      const l1Daily = getLineDaily('Line 1');
      const l2Daily = getLineDaily('Line 2');
      const l3Daily = getLineDaily('Line 3');

      return {
        dateStr: dStr,
        dayLabel,
        line1Strict: l1Daily.strict,
        line1Acceptable: l1Daily.acceptable,
        line2Strict: l2Daily.strict,
        line2Acceptable: l2Daily.acceptable,
        line3Strict: l3Daily.strict,
        line3Acceptable: l3Daily.acceptable,
      };
    });

    return { line1, line2, line3, dailyTrend };
  }, [orders, monthFilter, stageFilter, offDays, ovtDays, dailyReportData, modelLeadTimes, modelCatalogue]);

  // Overall Leader Calculations
  const l1OverallScore = useMemo(() => {
    return Math.round((lineComparison.line1.strictAccuracy + lineComparison.line1.acceptableAccuracy + (100 - lineComparison.line1.lateRate) + lineComparison.line1.deliveredRate) / 4);
  }, [lineComparison]);

  const l2OverallScore = useMemo(() => {
    return Math.round((lineComparison.line2.strictAccuracy + lineComparison.line2.acceptableAccuracy + (100 - lineComparison.line2.lateRate) + lineComparison.line2.deliveredRate) / 4);
  }, [lineComparison]);

  const l3OverallScore = useMemo(() => {
    return Math.round((lineComparison.line3.strictAccuracy + lineComparison.line3.acceptableAccuracy + (100 - lineComparison.line3.lateRate) + lineComparison.line3.deliveredRate) / 4);
  }, [lineComparison]);

  const getThreeLineLeader = (v1: number, v2: number, v3: number, lowerIsBetter = false) => {
    const entries = [
      { label: 'Line 1', val: v1, color: '#38bdf8', textCls: 'text-sky-500' },
      { label: 'Line 2', val: v2, color: '#34d399', textCls: 'text-emerald-500' },
      { label: 'Line 3', val: v3, color: '#f59e0b', textCls: 'text-amber-500' },
    ];
    if (v1 === v2 && v2 === v3) {
      return { text: 'Tied', color: '#94a3b8', textCls: 'text-slate-400', isTied: true };
    }
    const sorted = [...entries].sort((a, b) => (lowerIsBetter ? a.val - b.val : b.val - a.val));
    const top = sorted[0];
    const second = sorted[1];
    if (top.val === second.val) {
      return {
        text: `${top.label} & ${second.label} Tied`,
        color: '#818cf8',
        textCls: 'text-indigo-500',
        isTied: true,
      };
    }
    const diff = lowerIsBetter ? second.val - top.val : top.val - second.val;
    return {
      text: lowerIsBetter ? `${top.label} (-${diff}% delays)` : `${top.label} (+${diff}%)`,
      color: top.color,
      textCls: top.textCls,
      isTied: false,
      top,
      second,
      diff,
    };
  };

  // Export PNG Handler
  const handleExportPNG = async () => {
    if (!reportRef.current) return;
    try {
      setIsExporting(true);
      setExportProgress('Generating high-resolution PNG image...');
      await new Promise(r => setTimeout(r, 250));
      const dataUrl = await toPng(reportRef.current, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: theme === 'dark-slate' ? '#020617' : '#ffffff'
      });
      const link = document.createElement('a');
      link.download = `Line_Performance_Comparison_${stageFilter}_${monthFilter}_${exportSize}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Export PNG failed:', err);
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  // Export JPG Handler
  const handleExportJPEG = async (targetSize?: ExportSizeOption) => {
    if (!reportRef.current) return;
    const currentSize = targetSize || exportSize;
    try {
      setIsExporting(true);
      setExportProgress(`Generating ${currentSize === '16:9' ? '16:9 Widescreen' : 'Standard'} JPG image...`);
      await new Promise(r => setTimeout(r, 250));
      const dataUrl = await toJpeg(reportRef.current, {
        quality: 0.95,
        pixelRatio: 2,
        backgroundColor: theme === 'dark-slate' ? '#020617' : '#ffffff'
      });
      const link = document.createElement('a');
      link.download = `Line_Performance_Comparison_${stageFilter}_${monthFilter}_${currentSize}.jpg`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Export JPG failed:', err);
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  // Export Print PDF Handler
  const handlePrintPDF = async () => {
    if (!reportRef.current) return;
    try {
      setIsExporting(true);
      setExportProgress('Rendering PDF document...');
      await new Promise(r => setTimeout(r, 250));
      const imgData = await toJpeg(reportRef.current, {
        quality: 0.95,
        pixelRatio: 2,
        backgroundColor: '#ffffff'
      });
      const pdf = new jsPDF({
        orientation: exportSize === '16:9' ? 'landscape' : 'portrait',
        unit: 'mm',
        format: 'a4'
      });
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();
      pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`Line_Performance_Comparison_${stageFilter}_${monthFilter}.pdf`);
    } catch (err) {
      console.error('Print PDF failed:', err);
      window.print();
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 md:p-6 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-7xl max-h-[95vh] rounded-3xl border shadow-2xl overflow-hidden flex flex-col my-auto ${
          theme === 'dark-slate' ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Modal Top Control Bar */}
        <div className={`px-6 py-4 border-b flex flex-wrap items-center justify-between gap-4 shrink-0 ${
          theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}>
          <div className="flex items-center space-x-3">
            <span className="p-2.5 rounded-2xl bg-indigo-600 text-white shadow-md">
              <TrendingUp className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-black flex items-center gap-2">
                Line 1, Line 2 &amp; Line 3 Performance Comparison Report
                <span className="px-2 py-0.5 bg-emerald-600 text-white text-[9px] rounded-full font-black tracking-widest leading-none uppercase">3 LINES</span>
              </h2>
              <p className="text-xs font-semibold text-slate-500">Comparative accuracy matrices, efficiency leads & stage performance</p>
            </div>
          </div>

          <div className="flex items-center space-x-2.5 flex-wrap">
            {/* Theme Toggle */}
            <div className={`p-1 rounded-xl border flex text-xs font-bold ${
              theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-slate-200/70 border-slate-300/80'
            }`}>
              <button
                onClick={() => setTheme('dark-slate')}
                className={`px-3 py-1 rounded-lg transition-all select-none ${
                  theme === 'dark-slate'
                    ? 'bg-indigo-600 text-white shadow-xs font-black ring-2 ring-indigo-400/30 cursor-pointer'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer active:scale-95'
                }`}
              >
                Dark View
              </button>
              <button
                onClick={() => setTheme('light-print')}
                className={`px-3 py-1 rounded-lg transition-all select-none ${
                  theme === 'light-print'
                    ? 'bg-white text-slate-900 shadow-xs font-black ring-2 ring-slate-300 cursor-pointer'
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-300/60 cursor-pointer active:scale-95'
                }`}
              >
                Print Light
              </button>
            </div>

            {/* Layout Aspect Ratio Toggle */}
            <div className={`p-1 rounded-xl border flex text-xs font-bold ${
              theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-slate-200/70 border-slate-300/80'
            }`}>
              <button
                onClick={() => setExportSize('standard')}
                className={`px-3 py-1 rounded-lg transition-all select-none ${
                  exportSize === 'standard'
                    ? 'bg-indigo-600 text-white shadow-xs font-black ring-2 ring-indigo-400/30 cursor-pointer'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer active:scale-95'
                }`}
              >
                Standard
              </button>
              <button
                onClick={() => setExportSize('16:9')}
                className={`px-3 py-1 rounded-lg transition-all flex items-center gap-1 select-none ${
                  exportSize === '16:9'
                    ? 'bg-indigo-600 text-white shadow-xs font-black ring-2 ring-indigo-400/30 cursor-pointer'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer active:scale-95'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>16:9</span>
              </button>
            </div>

            {/* Export Buttons */}
            <button
              onClick={handleExportPNG}
              disabled={isExporting}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 hover:scale-105 active:scale-95 text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs select-none disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none disabled:transform-none disabled:shadow-none"
            >
              <Image className="w-3.5 h-3.5 text-sky-400" />
              <span>PNG</span>
            </button>

            <button
              onClick={() => handleExportJPEG()}
              disabled={isExporting}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 hover:scale-105 active:scale-95 text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs select-none disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none disabled:transform-none disabled:shadow-none"
            >
              <Image className="w-3.5 h-3.5 text-amber-400" />
              <span>JPG</span>
            </button>

            <button
              onClick={handlePrintPDF}
              disabled={isExporting}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 hover:scale-105 active:scale-95 text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm select-none disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none disabled:transform-none disabled:shadow-none"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>PDF / Print</span>
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 hover:scale-105 active:scale-95 transition-all cursor-pointer select-none"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Interactive Filters Bar */}
        <div className={`px-6 py-3 border-b flex flex-wrap items-center justify-between gap-4 shrink-0 ${
          theme === 'dark-slate' ? 'bg-slate-900/60 border-slate-800/80' : 'bg-slate-100/70 border-slate-200'
        }`}>
          {/* Stage Pills */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-black uppercase text-slate-500 tracking-wider flex items-center gap-1 select-none">
              <Filter className="w-3.5 h-3.5" /> STAGE:
            </span>
            {(['cutting', 'sewing', 'fg'] as ReportStage[]).map(stg => (
              <button
                key={stg}
                onClick={() => setStageFilter(stg)}
                className={`px-3 py-1 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer select-none ${
                  stageFilter === stg
                    ? 'bg-indigo-600 text-white shadow-md ring-2 ring-indigo-400/30 scale-100 font-black'
                    : theme === 'dark-slate'
                    ? 'bg-slate-800/80 text-slate-300 hover:bg-indigo-600/20 hover:text-indigo-300 hover:border-indigo-500/40 hover:scale-[1.02] active:scale-95 border border-slate-700/60'
                    : 'bg-white text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 hover:scale-[1.02] active:scale-95 border border-slate-200'
                }`}
              >
                {stg === 'fg' ? 'FG Warehouse' : `${stg} Stage`}
              </button>
            ))}
          </div>

          {/* Month Selector */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-black uppercase text-slate-500 tracking-wider flex items-center gap-1 select-none">
              <Calendar className="w-3.5 h-3.5" /> MONTH:
            </span>
            <YearMonthPicker
              value={monthFilter}
              onChange={setMonthFilter}
              availableMonths={availableMonths}
              variant="split"
              theme={theme}
              className="w-48"
            />
          </div>
        </div>

        {/* Exporting Progress Overlay */}
        {isExporting && (
          <div className="bg-indigo-600 text-white text-xs font-bold py-1.5 px-4 text-center animate-pulse flex items-center justify-center gap-2 shrink-0">
            <Sparkles className="w-4 h-4 animate-spin" />
            <span>{exportProgress || 'Processing export...'}</span>
          </div>
        )}

        {/* Report Printable Document Wrapper */}
        <div className="p-3 sm:p-6 overflow-auto flex-1 min-h-0">
          <div
            ref={reportRef}
            className={`p-8 rounded-3xl border shadow-lg flex flex-col gap-6 mx-auto transition-all ${
              exportSize === '16:9' ? 'w-[1100px] min-h-[618px]' : 'w-full max-w-5xl'
            } ${
              theme === 'dark-slate' ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            {/* Printable Report Header */}
            <div className="flex justify-between items-start border-b border-slate-800/15 pb-6">
              <div className="flex items-center space-x-4">
                <img src={farrasiLogo} alt="ISA Logo" className="h-12 w-auto object-contain rounded-xl" />
                <div>
                  <h1 className="text-xl font-black uppercase tracking-wide flex items-center gap-2">
                    Line 1 vs Line 2 vs Line 3 Comparative Report
                    <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-500 text-[10px] font-black tracking-widest border border-indigo-500/20">
                      OFFICIAL AUDIT
                    </span>
                  </h1>
                  <p className="text-xs font-extrabold text-slate-500 mt-0.5">
                    Workspace: {activeBoardName} • Stage Scope: <span className="uppercase text-indigo-500">{stageFilter}</span> • Period: {monthFilter}
                  </p>
                </div>
              </div>

              <div className="text-right text-xs font-bold text-slate-400">
                <span className="block font-black text-slate-600">Report Date: {formatLocalDate(new Date())}</span>
                <span className="text-[10px] text-slate-400 block mt-0.5">Automated Line Efficiency Matrix</span>
              </div>
            </div>

            {/* Top Score Comparison Banner */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
              <div className={`p-4 rounded-2xl border flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-sky-50/70 border-sky-100'
              }`}>
                <span className="text-[10px] font-black uppercase tracking-wider text-sky-600">Line 1 Overall Score</span>
                <div className="flex items-baseline justify-between mt-2">
                  <span className="text-2xl font-black text-sky-500">{l1OverallScore}%</span>
                  <span className="text-xs font-extrabold text-slate-500">{lineComparison.line1.deliveredCount} Delivered</span>
                </div>
              </div>

              <div className={`p-4 rounded-2xl border flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-emerald-50/70 border-emerald-100'
              }`}>
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600">Line 2 Overall Score</span>
                <div className="flex items-baseline justify-between mt-2">
                  <span className="text-2xl font-black text-emerald-500">{l2OverallScore}%</span>
                  <span className="text-xs font-extrabold text-slate-500">{lineComparison.line2.deliveredCount} Delivered</span>
                </div>
              </div>

              <div className={`p-4 rounded-2xl border flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-amber-50/70 border-amber-200'
              }`}>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-600">Line 3 Overall Score</span>
                <div className="flex items-baseline justify-between mt-2">
                  <span className="text-2xl font-black text-amber-500">{l3OverallScore}%</span>
                  <span className="text-xs font-extrabold text-slate-500">{lineComparison.line3.deliveredCount} Delivered</span>
                </div>
              </div>

              <div className={`p-4 rounded-2xl border flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-amber-50/70 border-amber-100'
              }`}>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700">Overall Leader</span>
                <div className="flex items-center gap-2 mt-2">
                  <span className="text-lg">🏆</span>
                  <span className="text-sm font-black text-amber-800">
                    {(() => {
                      const lead = getThreeLineLeader(l1OverallScore, l2OverallScore, l3OverallScore);
                      return lead.isTied ? (lead.text === 'Tied' ? 'Lines Tied' : lead.text) : lead.text;
                    })()}
                  </span>
                </div>
              </div>

              <div className={`p-4 rounded-2xl border flex flex-col justify-between ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-indigo-50/70 border-indigo-100'
              }`}>
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600">Strict Accuracy Lead</span>
                <div className="flex flex-col gap-0.5 mt-2">
                  <span className="text-base font-black text-indigo-700">
                    {getThreeLineLeader(
                      lineComparison.line1.strictAccuracy,
                      lineComparison.line2.strictAccuracy,
                      lineComparison.line3.strictAccuracy
                    ).text}
                  </span>
                  <span className="text-[10px] font-bold text-slate-500">
                    L1: {lineComparison.line1.strictAccuracy}% · L2: {lineComparison.line2.strictAccuracy}% · L3: {lineComparison.line3.strictAccuracy}%
                  </span>
                </div>
              </div>
            </div>

            {/* Performance Summary & Daily Trend Section */}
            <div className={`p-6 rounded-3xl border shadow-3xs flex flex-col gap-4 ${
              theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-slate-50/70 border-slate-200'
            }`}>
              {/* Header & Mode Toggles */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div className="flex items-center gap-2">
                  <BarChart2 className="w-5 h-5 text-indigo-500" />
                  <h3 className="text-sm font-black uppercase tracking-wider text-indigo-600">
                    Line Performance Metrics Comparison
                  </h3>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className={`p-1 rounded-xl border flex items-center gap-1 text-xs font-bold ${
                    theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
                  }`}>
                    <button
                      type="button"
                      onClick={() => setGraphViewMode('summary')}
                      className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer select-none ${
                        graphViewMode === 'summary'
                          ? 'bg-indigo-600 text-white shadow-xs font-black ring-2 ring-indigo-400/30'
                          : theme === 'dark-slate'
                          ? 'text-slate-400 hover:text-white hover:bg-slate-800/80 active:scale-95'
                          : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 active:scale-95'
                      }`}
                    >
                      <span>📊</span> Performance Summary
                    </button>
                    <button
                      type="button"
                      onClick={() => setGraphViewMode('trend')}
                      className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer select-none ${
                        graphViewMode === 'trend'
                          ? 'bg-indigo-600 text-white shadow-xs font-black ring-2 ring-indigo-400/30'
                          : theme === 'dark-slate'
                          ? 'text-slate-400 hover:text-white hover:bg-slate-800/80 active:scale-95'
                          : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 active:scale-95'
                      }`}
                    >
                      <span>📈</span> Daily Trend
                    </button>
                  </div>

                  {graphViewMode === 'trend' && (
                    <div className={`p-1 rounded-xl border flex items-center gap-1 text-xs font-bold ${
                      theme === 'dark-slate' ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-200'
                    }`}>
                      <button
                        type="button"
                        onClick={() => setGraphMetric('acceptable')}
                        className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer select-none ${
                          graphMetric === 'acceptable'
                            ? 'bg-indigo-600 text-white shadow-xs font-black ring-2 ring-indigo-400/30'
                            : theme === 'dark-slate'
                            ? 'text-slate-400 hover:text-white hover:bg-slate-800/80 active:scale-95'
                            : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 active:scale-95'
                        }`}
                      >
                        Acceptable
                      </button>
                      <button
                        type="button"
                        onClick={() => setGraphMetric('strict')}
                        className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer select-none ${
                          graphMetric === 'strict'
                            ? 'bg-indigo-600 text-white shadow-xs font-black ring-2 ring-indigo-400/30'
                            : theme === 'dark-slate'
                            ? 'text-slate-400 hover:text-white hover:bg-slate-800/80 active:scale-95'
                            : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 active:scale-95'
                        }`}
                      >
                        Strict
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Chart Legend & Callout */}
              <div className="flex justify-between items-center flex-wrap gap-2 text-xs font-bold">
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded-full bg-sky-500 inline-block shadow-2xs"></span>
                    <span className={theme === 'dark-slate' ? 'text-sky-300' : 'text-sky-700'}>Line 1</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded-full bg-emerald-500 inline-block shadow-2xs"></span>
                    <span className={theme === 'dark-slate' ? 'text-emerald-300' : 'text-emerald-700'}>Line 2</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded-full bg-amber-500 inline-block shadow-2xs"></span>
                    <span className={theme === 'dark-slate' ? 'text-amber-300' : 'text-amber-700'}>Line 3</span>
                  </div>
                </div>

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
                        const lead = getThreeLineLeader(m.l1, m.l2, m.l3);
                        return `${m.label}: L1 (${m.l1}%) · L2 (${m.l2}%) · L3 (${m.l3}%) • ${lead.text}`;
                      })()}
                    </div>
                  ) : (
                    <div className="text-xs font-extrabold px-3 py-1 rounded-lg bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 flex items-center gap-1.5">
                      <span>🏆</span>
                      <span>
                        Overall Leader:{' '}
                        {(() => {
                          const lead = getThreeLineLeader(l1OverallScore, l2OverallScore, l3OverallScore);
                          return lead.isTied
                            ? `${lead.text} (${l1OverallScore}%)`
                            : `${lead.top!.label} (${l1OverallScore}% / ${l2OverallScore}% / ${l3OverallScore}%)`;
                        })()}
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

              {/* Main SVG Bar Chart with PERFECT 22px Clearance Gap */}
              <div className="w-full h-[240px] relative mt-1 overflow-hidden">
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

                    const W = 750;
                    const H = 220;
                    const padL = 45;
                    const padR = 25;
                    const padT = 52; // Spacious 52px top padding
                    const padB = 42;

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
                          <linearGradient id="gradL1BarModal" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#38bdf8" stopOpacity="1" />
                            <stop offset="100%" stopColor="#0284c7" stopOpacity="0.85" />
                          </linearGradient>
                          <linearGradient id="gradL2BarModal" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#34d399" stopOpacity="1" />
                            <stop offset="100%" stopColor="#059669" stopOpacity="0.85" />
                          </linearGradient>
                          <linearGradient id="gradL3BarModal" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#fbbf24" stopOpacity="1" />
                            <stop offset="100%" stopColor="#d97706" stopOpacity="0.85" />
                          </linearGradient>
                        </defs>

                        {/* Gridlines */}
                        {gridTicks.map(gt => {
                          const yPos = getY(gt);
                          return (
                            <g key={`grid-m-${gt}`}>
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

                        {/* Group Bars */}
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

                          const lead = getThreeLineLeader(m.l1Val, m.l2Val, m.l3Val);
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
                                  height={plotH + 52}
                                  fill={theme === 'dark-slate' ? '#334155' : '#e2e8f0'}
                                  fillOpacity="0.3"
                                  rx="8"
                                />
                              )}

                              {/* Leader Badge on Top - Placed at padT - 26 */}
                              <text
                                x={groupCenterX}
                                y={padT - 26}
                                fill={lead.color}
                                fontSize="9.5"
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
                                fill="url(#gradL1BarModal)"
                                className="transition-all hover:opacity-90"
                              />
                              {/* Line 1 Value Text - Placed at y1 - 5 */}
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
                                fill="url(#gradL2BarModal)"
                                className="transition-all hover:opacity-90"
                              />
                              {/* Line 2 Value Text - Placed at y2 - 5 */}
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
                                fill="url(#gradL3BarModal)"
                                className="transition-all hover:opacity-90"
                              />
                              {/* Line 3 Value Text - Placed at y3 - 5 */}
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
                                y={padT + plotH + 18}
                                fill={isHovered ? '#818cf8' : (theme === 'dark-slate' ? '#e2e8f0' : '#334155')}
                                fontSize="10"
                                fontWeight="900"
                                textAnchor="middle"
                              >
                                {m.label}
                              </text>

                              {/* Metric Sub-label */}
                              <text
                                x={groupCenterX}
                                y={padT + plotH + 30}
                                fill={theme === 'dark-slate' ? '#64748b' : '#94a3b8'}
                                fontSize="8.5"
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
                    if (N === 0) return <div className="text-center py-20 text-slate-500 font-bold">No daily data available</div>;

                    const W = 750;
                    const H = 220;
                    const padL = 45;
                    const padR = 25;
                    const padT = 25;
                    const padB = 35;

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

                    const gridTicks = [100, 75, 50, 25, 0];

                    return (
                      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full overflow-visible">
                        {gridTicks.map(gt => {
                          const yPos = getY(gt);
                          return (
                            <g key={`dt-${gt}`}>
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

                        <path d={pathL1} fill="none" stroke="#3b82f6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                        <path d={pathL2} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                        <path d={pathL3} fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

                        {pointsL1.map((p, i) => (
                          <circle
                            key={`dt-l1-${i}`}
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
                            key={`dt-l2-${i}`}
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
                            key={`dt-l3-${i}`}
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

                        {trend.map((d, i) => {
                          if (N > 15 && i % Math.ceil(N / 12) !== 0 && i !== N - 1) return null;
                          return (
                            <text
                              key={`dt-x-${i}`}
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

            {/* Matrix Data Table & Executive Commentary */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              
              {/* Detailed Matrix Table - 7 Cols */}
              <div className={`lg:col-span-7 p-5 rounded-2xl border flex flex-col gap-3 ${
                theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <h4 className="text-xs font-black uppercase text-slate-400 tracking-wider flex items-center justify-between">
                  <span>📋 Matrix Comparison Breakdown</span>
                  <span className="text-[10px] text-indigo-500 font-extrabold">{stageFilter.toUpperCase()} STAGE</span>
                </h4>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left min-w-[520px]">
                    <thead>
                      <tr className={`border-b text-[10px] uppercase font-black tracking-wider ${
                        theme === 'dark-slate' ? 'bg-slate-950 border-slate-800 text-slate-400' : 'bg-slate-200/60 border-slate-300 text-slate-700'
                      }`}>
                        <th className="py-2.5 px-3">Performance Metric</th>
                        <th className="py-2.5 px-3 text-center text-sky-500">Line 1</th>
                        <th className="py-2.5 px-3 text-center text-emerald-500">Line 2</th>
                        <th className="py-2.5 px-3 text-center text-amber-500">Line 3</th>
                        <th className="py-2.5 px-3 text-right">Leading Line</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/10">
                      <tr>
                        <td className="py-2 px-3 font-extrabold">Planned Production Lots</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-sky-600">{lineComparison.line1.plannedCount}</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-emerald-600">{lineComparison.line2.plannedCount}</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-amber-600">{lineComparison.line3.plannedCount}</td>
                        <td className="py-2 px-3 text-right text-slate-500 font-bold">
                          {(() => {
                            const max = Math.max(lineComparison.line1.plannedCount, lineComparison.line2.plannedCount, lineComparison.line3.plannedCount);
                            const tops = [
                              lineComparison.line1.plannedCount === max ? 'Line 1' : null,
                              lineComparison.line2.plannedCount === max ? 'Line 2' : null,
                              lineComparison.line3.plannedCount === max ? 'Line 3' : null,
                            ].filter(Boolean);
                            return tops.length === 3 ? 'Tied' : tops.join(' & ');
                          })()}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-extrabold">Strict Accuracy (Exact On-Time)</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-sky-600">{lineComparison.line1.strictAccuracy}%</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-emerald-600">{lineComparison.line2.strictAccuracy}%</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-amber-600">{lineComparison.line3.strictAccuracy}%</td>
                        <td className="py-2 px-3 text-right font-black">
                          {(() => {
                            const lead = getThreeLineLeader(
                              lineComparison.line1.strictAccuracy,
                              lineComparison.line2.strictAccuracy,
                              lineComparison.line3.strictAccuracy
                            );
                            return <span className={lead.textCls}>{lead.text}</span>;
                          })()}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-extrabold">Acceptable Accuracy (OT + Early)</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-sky-600">{lineComparison.line1.acceptableAccuracy}%</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-emerald-600">{lineComparison.line2.acceptableAccuracy}%</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-amber-600">{lineComparison.line3.acceptableAccuracy}%</td>
                        <td className="py-2 px-3 text-right font-black">
                          {(() => {
                            const lead = getThreeLineLeader(
                              lineComparison.line1.acceptableAccuracy,
                              lineComparison.line2.acceptableAccuracy,
                              lineComparison.line3.acceptableAccuracy
                            );
                            return <span className={lead.textCls}>{lead.text}</span>;
                          })()}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-extrabold">Late Completion Rate</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-rose-500">{lineComparison.line1.lateRate}%</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-rose-500">{lineComparison.line2.lateRate}%</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-rose-500">{lineComparison.line3.lateRate}%</td>
                        <td className="py-2 px-3 text-right font-black">
                          {(() => {
                            const lead = getThreeLineLeader(
                              lineComparison.line1.lateRate,
                              lineComparison.line2.lateRate,
                              lineComparison.line3.lateRate,
                              true
                            );
                            return <span className={lead.textCls}>{lead.text}</span>;
                          })()}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-extrabold">Delivered Items Volume</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-sky-600">{lineComparison.line1.deliveredCount} ({lineComparison.line1.deliveredRate}%)</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-emerald-600">{lineComparison.line2.deliveredCount} ({lineComparison.line2.deliveredRate}%)</td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-amber-600">{lineComparison.line3.deliveredCount} ({lineComparison.line3.deliveredRate}%)</td>
                        <td className="py-2 px-3 text-right font-bold text-slate-500">
                          {(() => {
                            const max = Math.max(lineComparison.line1.deliveredRate, lineComparison.line2.deliveredRate, lineComparison.line3.deliveredRate);
                            const tops = [
                              lineComparison.line1.deliveredRate === max ? 'Line 1' : null,
                              lineComparison.line2.deliveredRate === max ? 'Line 2' : null,
                              lineComparison.line3.deliveredRate === max ? 'Line 3' : null,
                            ].filter(Boolean);
                            return tops.length === 3 ? 'Tied' : tops.join(' & ');
                          })()}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Executive Observations & Rules - 5 Cols */}
              <div className="lg:col-span-5 flex flex-col gap-4">
                <div className={`p-4 rounded-2xl border flex flex-col gap-2 ${
                  theme === 'dark-slate' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}>
                  <h4 className="text-xs font-black uppercase text-indigo-500 tracking-wider flex items-center gap-1.5">
                    <span>💬</span> Executive Notes & Recommendations
                  </h4>
                  <textarea
                    value={executiveNotes}
                    onChange={(e) => handleExecutiveNotesChange(e.target.value)}
                    placeholder="Type executive observations, line efficiency remarks, or shift balance notes..."
                    className={`w-full text-xs p-3 rounded-xl border focus:ring-1 focus:outline-none resize-none h-[100px] font-bold transition-all ${
                      theme === 'dark-slate'
                        ? 'bg-slate-950 border-slate-800 text-slate-200 placeholder-slate-700'
                        : 'bg-slate-50 border-slate-200 text-slate-800 placeholder-slate-400'
                    }`}
                  />
                </div>

                <div className={`p-4 rounded-2xl border text-xs leading-relaxed flex flex-col gap-1.5 ${
                  theme === 'dark-slate' ? 'bg-slate-900/50 border-slate-800 text-slate-400' : 'bg-slate-100/60 border-slate-200 text-slate-600'
                }`}>
                  <h4 className="font-extrabold uppercase tracking-wider flex items-center gap-1 text-slate-700">
                    <span>ℹ️</span> Calculation Rules
                  </h4>
                  <p className="text-[11px] font-medium">
                    • <strong>Strict Accuracy:</strong> Exact match between planned stage finish date and actual completion.
                    <br />
                    • <strong>Acceptable Accuracy:</strong> On-time or early stage completions divided by total planned lots.
                    <br />
                    • <strong>Line Score:</strong> Weighted score combining timeliness, volume, and low delay rates.
                  </p>
                </div>
              </div>

            </div>

          </div>
        </div>

      </div>
    </div>
  );
}
