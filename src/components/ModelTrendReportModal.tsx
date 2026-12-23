import React, { useRef, useState, useMemo } from 'react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { 
  X, 
  Download, 
  FileText, 
  Image as ImageIcon, 
  Printer, 
  Sparkles, 
  TrendingUp, 
  TrendingDown,
  Star, 
  HelpCircle, 
  DollarSign, 
  AlertTriangle,
  Layers, 
  Check, 
  FileSpreadsheet,
  Calendar,
  Maximize2
} from 'lucide-react';
import { formatLocalDate } from '../utils/dateHelper';
import { APP_LOGO as farrasiLogo } from '../constants/logo';
import { useEscapeKey } from '../hooks/useEscapeKey';

export interface ModelTrendReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  basePeriodId: string;
  compPeriodId: string;
  granularity: 'monthly' | 'quarterly' | 'annual';
  granularityConfig: {
    name: string;
    short: string;
    growthLabel: string;
    singular: string;
    selectorLabel: string;
  };
  basis: 'orderQty' | 'deliveredQty';
  lineFilter: string;
  totalBaseVolume: number;
  totalCompVolume: number;
  calculatedGrowthThreshold: number;
  kpiStats: {
    totalActiveModels: number;
    increasingCount: number;
    decreasingCount: number;
    stableCount: number;
    noPriorPOCount: number;
    topGainer: any;
    steepestDrop: any;
    topVolumeModel: any;
    factoryGrowth: number;
    starsCount: number;
    questionMarksCount: number;
    cashCowsCount: number;
    dogsCount: number;
  };
  modelSummaries: any[];
  onExportExcel: () => void;
}

type ReportTheme = 'light-clean' | 'dark-slate';

export default function ModelTrendReportModal({
  isOpen,
  onClose,
  basePeriodId,
  compPeriodId,
  granularity,
  granularityConfig,
  basis,
  lineFilter,
  totalBaseVolume,
  totalCompVolume,
  calculatedGrowthThreshold,
  kpiStats,
  modelSummaries,
  onExportExcel
}: ModelTrendReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState<ReportTheme>('light-clean');
  const [density, setDensity] = useState<'pills' | 'cards'>('pills');
  const [showQtyOnPills, setShowQtyOnPills] = useState<boolean>(true);
  const [showTargetOnPills, setShowTargetOnPills] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<string | null>(null);

  // Compact quantity formatter for before-and-after on pills
  const formatCompactQty = (qty: number): string => {
    if (!qty || qty === 0) return '0';
    if (qty >= 1000000) {
      return `${(qty / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
    }
    if (qty >= 10000) {
      return `${(qty / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    }
    return qty.toLocaleString();
  };

  // Resolve 1 Target unit anchor (prefer Catalogue targetQty; fallback to avg batch size)
  const getUnitTargetQty = (m: any): number => {
    if (m?.catalogueItem && typeof m.catalogueItem.targetQty === 'number' && m.catalogueItem.targetQty > 0) {
      return m.catalogueItem.targetQty;
    }
    if (typeof m?.avgBatchSize === 'number' && m.avgBatchSize > 0) {
      return m.avgBatchSize;
    }
    if ((m?.compQuarterRuns || 0) > 0 && (m?.compQuarterVolume || 0) > 0) {
      return Math.round(m.compQuarterVolume / m.compQuarterRuns);
    }
    return Math.max(m?.baseQuarterVolume || 0, m?.compQuarterVolume || 0);
  };

  const formatTargetNum = (val: number): string => {
    const rounded = Math.round(val * 10) / 10;
    const safe = Math.abs(rounded) < 0.05 ? 0 : rounded;
    return Number.isInteger(safe) ? String(safe) : safe.toFixed(1);
  };

  const formatTargetDelta = (val: number): string => {
    const rounded = Math.round(val * 10) / 10;
    const safe = Math.abs(rounded) < 0.05 ? 0 : rounded;
    if (safe === 0) return '0T';
    const numStr = Number.isInteger(safe) ? String(safe) : safe.toFixed(1);
    return safe > 0 ? `+${numStr}T` : `${numStr}T`;
  };

  // Executive remarks for report
  const [executiveNotes, setExecutiveNotes] = useState<string>(() => {
    try {
      return localStorage.getItem('model_trend_report_notes') || 
        'Recommendation: Prioritize material reserves for Star styles with surge demand. Align Line 1 capacity to maintain Cash Cow volume consistency. Review Dog styles with persistent decline for potential phase-out.';
    } catch {
      return 'Recommendation: Prioritize material reserves for Star styles with surge demand. Align Line 1 capacity to maintain Cash Cow volume consistency. Review Dog styles with persistent decline for potential phase-out.';
    }
  });

  const handleNotesChange = (text: string) => {
    setExecutiveNotes(text);
    try {
      localStorage.setItem('model_trend_report_notes', text);
    } catch {}
  };

  // Group models by BCG quadrant (excluding inactive 0-0 and 0% models)
  const quadrantModels = useMemo(() => {
    // Only include models with actual production in base or comparison period
    const activeModels = modelSummaries
      .filter(m => (m.baseQuarterVolume || 0) > 0 || (m.compQuarterVolume || 0) > 0)
      .map(m => {
        const unitTargetQty = getUnitTargetQty(m);
        const compVol = m.compQuarterVolume || 0;
        const baseVol = m.baseQuarterVolume || 0;
        const pcsDelta = baseVol - compVol;
        const compTargets = unitTargetQty > 0 ? compVol / unitTargetQty : 0;
        const baseTargets = unitTargetQty > 0 ? baseVol / unitTargetQty : 0;
        const targetDelta = unitTargetQty > 0 ? pcsDelta / unitTargetQty : 0;
        return {
          ...m,
          unitTargetQty,
          pcsDelta,
          compTargets,
          baseTargets,
          targetDelta,
        };
      });

    const stars = activeModels
      .filter(m => m.bcgQuadrant === 'star')
      .sort((a, b) => b.baseQuarterVolume - a.baseQuarterVolume);

    const questionMarks = activeModels
      .filter(m => m.bcgQuadrant === 'question_mark')
      .sort((a, b) => (b.isNoPriorPO ? 1 : 0) - (a.isNoPriorPO ? 1 : 0) || b.baseQuarterVolume - a.baseQuarterVolume);

    const cashCows = activeModels
      .filter(m => m.bcgQuadrant === 'cash_cow')
      .sort((a, b) => b.baseQuarterVolume - a.baseQuarterVolume);

    const dogs = activeModels
      .filter(m => m.bcgQuadrant === 'dog')
      .sort((a, b) => a.growthRate - b.growthRate);

    return { stars, questionMarks, cashCows, dogs };
  }, [modelSummaries]);

  // Aggregate stats per quadrant (volume, volume share, count, target change)
  const quadrantStats = useMemo(() => {
    const calc = (models: any[]) => {
      const count = models.length;
      const baseVol = models.reduce((acc, m) => acc + (m.baseQuarterVolume || 0), 0);
      const compVol = models.reduce((acc, m) => acc + (m.compQuarterVolume || 0), 0);
      const deltaVol = baseVol - compVol;
      const baseTargetsSum = models.reduce((acc, m) => acc + (m.baseTargets || 0), 0);
      const compTargetsSum = models.reduce((acc, m) => acc + (m.compTargets || 0), 0);
      const targetDeltaSum = models.reduce((acc, m) => acc + (m.targetDelta || 0), 0);
      const volShare = totalBaseVolume > 0 ? (baseVol / totalBaseVolume) * 100 : 0;
      const growth = compVol > 0 ? ((baseVol - compVol) / compVol) * 100 : (baseVol > 0 ? 100 : 0);
      return { count, baseVol, compVol, deltaVol, baseTargetsSum, compTargetsSum, targetDeltaSum, volShare, growth };
    };

    const stars = calc(quadrantModels.stars);
    const questionMarks = calc(quadrantModels.questionMarks);
    const cashCows = calc(quadrantModels.cashCows);
    const dogs = calc(quadrantModels.dogs);

    return {
      stars,
      questionMarks,
      cashCows,
      dogs,
      netTargetDelta: stars.targetDeltaSum + questionMarks.targetDeltaSum + cashCows.targetDeltaSum + dogs.targetDeltaSum,
      netPcsDelta: totalBaseVolume - totalCompVolume,
    };
  }, [quadrantModels, totalBaseVolume, totalCompVolume]);

  // Export 16:9 Landscape PDF
  const handleExportPDF = async () => {
    if (!reportRef.current) return;
    setIsExporting(true);
    setExportProgress('Rendering 16:9 Landscape PDF...');

    try {
      const element = reportRef.current;
      const dataUrl = await toPng(element, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: theme === 'dark-slate' ? '#0f172a' : '#ffffff'
      });

      // 16:9 Aspect Ratio Landscape PDF in mm
      // Width: 297mm (A4 landscape width), Height: (297 * 9) / 16 = 167.0625 mm
      const pdfWidth = 297;
      const pdfHeight = (297 * 9) / 16;

      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: [pdfWidth, pdfHeight]
      });

      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`ISA_Order_Trend_BCG_Matrix_16x9_${granularity}_${basePeriodId}_vs_${compPeriodId}.pdf`);
    } catch (err) {
      console.error('Failed to export PDF:', err);
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  // Export 16:9 Image (PNG)
  const handleExportPNG = async () => {
    if (!reportRef.current) return;
    setIsExporting(true);
    setExportProgress('Generating 16:9 High-Res PNG Image...');

    try {
      const element = reportRef.current;
      const dataUrl = await toPng(element, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: theme === 'dark-slate' ? '#0f172a' : '#ffffff'
      });

      const link = document.createElement('a');
      link.download = `ISA_Order_Trend_BCG_Matrix_16x9_${granularity}_${basePeriodId}_vs_${compPeriodId}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Failed to export PNG:', err);
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  // Print function
  const handlePrint = () => {
    window.print();
  };

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex flex-col justify-start items-center overflow-y-auto p-3 sm:p-5"
      onClick={onClose}
    >
      {/* Top Modal Navigation & Action Bar */}
      <div
        className="w-full max-w-7xl bg-white rounded-2xl border border-slate-200/90 shadow-2xl p-3 sm:p-4 mb-4 flex flex-wrap items-center justify-between gap-3 shrink-0 sticky top-0 z-20"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center space-x-3">
          <div className="p-2 bg-indigo-50 border border-indigo-100 rounded-xl text-indigo-600 shadow-3xs">
            <Sparkles size={18} className="stroke-[2.2]" />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-2">
              <span>Order Trend & BCG Growth Matrix Report</span>
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-mono font-extrabold uppercase border border-indigo-150">
                16:9 Landscape
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 font-medium">
              {basePeriodId} vs {compPeriodId} ({granularityConfig.name}) • Strategic Product Lifecycle Presentation
            </p>
          </div>
        </div>

        {/* Action Controls & Theme Toggle */}
        <div className="flex items-center flex-wrap gap-2">
          {/* Theme switcher */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/90 text-xs font-bold">
            <button
              type="button"
              onClick={() => setTheme('light-clean')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                theme === 'light-clean'
                  ? 'bg-white text-slate-900 shadow-3xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Light Clean
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark-slate')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                theme === 'dark-slate'
                  ? 'bg-slate-900 text-white shadow-3xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Dark Slate
            </button>
          </div>

          {/* Density switcher: Small Pills (Model + %) vs Detailed Cards */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/90 text-xs font-bold">
            <button
              type="button"
              onClick={() => setDensity('pills')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                density === 'pills'
                  ? 'bg-white text-indigo-700 shadow-3xs font-black'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Compact Pills: Fits more models showing only style name, before/after quantity, and percentage"
            >
              Small Pills
            </button>
            <button
              type="button"
              onClick={() => setDensity('cards')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                density === 'cards'
                  ? 'bg-white text-slate-900 shadow-3xs font-black'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Detailed Cards: Shows volume, growth rate, and PO count"
            >
              Detailed Cards
            </button>
          </div>

          {/* Pill Qty & Target Δ Toggles */}
          {density === 'pills' && (
            <>
              <button
                type="button"
                onClick={() => setShowQtyOnPills(prev => !prev)}
                className={`px-2.5 py-1 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                  showQtyOnPills
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700 shadow-3xs font-black'
                    : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                }`}
                title="Toggle Before → After quantity display on pills"
              >
                <span className="text-[10px]">📦</span>
                <span>Qty (Before → After): <strong className={showQtyOnPills ? 'text-indigo-900' : 'text-slate-400'}>{showQtyOnPills ? 'ON' : 'OFF'}</strong></span>
              </button>
              <button
                type="button"
                onClick={() => setShowTargetOnPills(prev => !prev)}
                className={`px-2.5 py-1 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                  showTargetOnPills
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 shadow-3xs font-black'
                    : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                }`}
                title="Toggle Target (T) increase/decrease badge on pills (based on Model Catalogue Target Qty)"
              >
                <span className="text-[10px]">🎯</span>
                <span>Target Δ: <strong className={showTargetOnPills ? 'text-emerald-900' : 'text-slate-400'}>{showTargetOnPills ? 'ON' : 'OFF'}</strong></span>
              </button>
            </>
          )}

          {/* Download 16:9 PDF */}
          <button
            type="button"
            onClick={handleExportPDF}
            disabled={isExporting}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 shadow-sm border border-indigo-700 transition-all cursor-pointer disabled:opacity-50"
            title="Download 16:9 Landscape PDF Report"
          >
            <FileText size={14} className="stroke-[2.5]" />
            <span>Download 16:9 PDF</span>
          </button>

          {/* Download 16:9 PNG Image */}
          <button
            type="button"
            onClick={handleExportPNG}
            disabled={isExporting}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200/90 shadow-3xs transition-all cursor-pointer disabled:opacity-50"
            title="Download 16:9 High-Res Image (PNG)"
          >
            <ImageIcon size={14} className="stroke-[2.5] text-amber-500" />
            <span>Download 16:9 Image</span>
          </button>

          {/* Excel Export */}
          <button
            type="button"
            onClick={onExportExcel}
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200/90 shadow-3xs transition-all cursor-pointer"
            title="Export full raw data to Excel"
          >
            <FileSpreadsheet size={14} className="stroke-[2.5] text-emerald-600" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          {/* Print */}
          <button
            type="button"
            onClick={handlePrint}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200/80 transition-colors cursor-pointer"
            title="Print Slide"
          >
            <Printer size={16} />
          </button>

          {/* Close button */}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200/80 transition-colors cursor-pointer"
            title="Close Report Modal"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Export progress toast */}
      {exportProgress && (
        <div className="fixed top-20 z-50 px-4 py-2 bg-indigo-600 text-white text-xs font-black rounded-xl shadow-xl flex items-center space-x-2 animate-bounce">
          <div className="h-3 w-3 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
          <span>{exportProgress}</span>
        </div>
      )}

      {/* Main Presentation Canvas Container */}
      <div className="w-full flex-1 flex justify-center items-start overflow-x-auto pb-8">
        {/* Exact 16:9 Landscape Aspect Ratio Presentation Slide */}
        <div
          ref={reportRef}
          id="farrasi-bcg-trend-16-9-slide"
          onClick={(e) => e.stopPropagation()}
          className={`w-[1280px] h-[720px] rounded-2xl border shadow-2xl p-5 flex flex-col justify-between overflow-hidden select-text shrink-0 transition-all ${
            theme === 'dark-slate'
              ? 'bg-slate-900 border-slate-800 text-slate-100'
              : 'bg-white border-slate-200/90 text-slate-800'
          }`}
          style={{ width: '1280px', height: '720px', minWidth: '1280px', minHeight: '720px' }}
        >
          {/* Slide Header: Brand, Title, & Metadata Badges */}
          <div className="flex items-center justify-between pb-2 border-b border-slate-200/80">
            <div className="flex items-center space-x-3.5">
              <div className="w-11 h-11 bg-white rounded-xl p-1.5 shadow-xs border border-slate-200/80 flex items-center justify-center shrink-0">
                <img 
                  src={farrasiLogo} 
                  alt="ISA Logo" 
                  className="w-full h-full object-contain"
                  crossOrigin="anonymous"
                />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-500">
                    ISA APPAREL MANUFACTURING • PPIC OPERATIONS
                  </span>
                  <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-bold border border-indigo-150">
                    CONFIDENTIAL
                  </span>
                </div>
                <h1 className={`text-lg font-black tracking-tight uppercase leading-none mt-0.5 ${
                  theme === 'dark-slate' ? 'text-white' : 'text-slate-900'
                }`}>
                  Order Trend & BCG Growth Matrix
                </h1>
                <p className="text-[11px] text-slate-450 font-semibold mt-0.5">
                  Portfolio Analysis: <span className="font-mono font-bold text-indigo-600">{basePeriodId}</span> vs <span className="font-mono font-bold text-slate-500">{compPeriodId}</span> ({granularityConfig.name})
                </p>
              </div>
            </div>

            {/* Badges / Metrics Pills */}
            <div className="flex items-center space-x-2">
              <div className={`px-3 py-1.5 rounded-xl border text-right ${
                theme === 'dark-slate' ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-50 border-slate-200/80'
              }`}>
                <span className="text-[9px] uppercase font-bold text-slate-450 block">Basis & Line</span>
                <span className="text-[11px] font-extrabold text-slate-700 font-mono">
                  {basis === 'orderQty' ? 'Order Qty' : 'FG Delivered'} • Line: {lineFilter}
                </span>
              </div>
              <div className={`px-3 py-1.5 rounded-xl border text-right ${
                theme === 'dark-slate' ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-50 border-slate-200/80'
              }`}>
                <span className="text-[9px] uppercase font-bold text-slate-450 block">Generated Date</span>
                <span className="text-[11px] font-extrabold text-slate-700 font-mono">
                  {formatLocalDate(new Date())}
                </span>
              </div>
            </div>
          </div>

          {/* Executive Portfolio Summary KPI Strip */}
          <div className="grid grid-cols-4 gap-2.5 my-2 shrink-0">
            {/* Stars Summary */}
            <div className={`px-3 py-1.5 rounded-xl border flex items-center justify-between ${
              theme === 'dark-slate' ? 'bg-slate-800/60 border-emerald-900/60' : 'bg-emerald-50/50 border-emerald-200/80'
            }`}>
              <div className="flex items-center space-x-2">
                <span className="p-1 rounded-md bg-emerald-100 text-emerald-700">
                  <Star size={12} className="stroke-[2.5]" />
                </span>
                <div>
                  <span className="text-[10px] font-black uppercase text-emerald-800 block leading-tight">Stars</span>
                  <span className="text-[9px] text-slate-450 font-bold">
                    Positive Growth (&gt; 0%)
                  </span>
                </div>
              </div>
              <div className="text-right">
                <div className="flex items-center justify-end space-x-1.5">
                  <span className="text-xs font-black font-mono text-emerald-700 leading-tight">
                    {formatCompactQty(quadrantStats.stars.baseVol)} pcs
                  </span>
                  <span className={`text-[9.5px] font-black font-mono px-1.5 py-0.2 rounded border ${
                    theme === 'dark-slate' ? 'bg-emerald-950/80 border-emerald-800 text-emerald-300' : 'bg-emerald-100 border-emerald-200 text-emerald-800'
                  }`}>
                    {formatTargetDelta(quadrantStats.stars.targetDeltaSum)}
                  </span>
                </div>
                <span className="text-[9px] font-bold text-slate-500 font-mono">
                  {quadrantStats.stars.count} styles • {quadrantStats.stars.volShare.toFixed(1)}%
                </span>
              </div>
            </div>

            {/* Question Marks Summary */}
            <div className={`px-3 py-1.5 rounded-xl border flex items-center justify-between ${
              theme === 'dark-slate' ? 'bg-slate-800/60 border-purple-900/60' : 'bg-purple-50/50 border-purple-200/80'
            }`}>
              <div className="flex items-center space-x-2">
                <span className="p-1 rounded-md bg-purple-100 text-purple-700">
                  <HelpCircle size={12} className="stroke-[2.5]" />
                </span>
                <div>
                  <span className="text-[10px] font-black uppercase text-purple-800 block leading-tight">Question Marks</span>
                  <span className="text-[9px] text-slate-450 font-bold">
                    New Styles (No Prior PO)
                  </span>
                </div>
              </div>
              <div className="text-right">
                <div className="flex items-center justify-end space-x-1.5">
                  <span className="text-xs font-black font-mono text-purple-700 leading-tight">
                    {formatCompactQty(quadrantStats.questionMarks.baseVol)} pcs
                  </span>
                  <span className={`text-[9.5px] font-black font-mono px-1.5 py-0.2 rounded border ${
                    theme === 'dark-slate' ? 'bg-purple-950/80 border-purple-800 text-purple-300' : 'bg-purple-100 border-purple-200 text-purple-800'
                  }`}>
                    {formatTargetDelta(quadrantStats.questionMarks.targetDeltaSum)}
                  </span>
                </div>
                <span className="text-[9px] font-bold text-slate-500 font-mono">
                  {quadrantStats.questionMarks.count} styles • {quadrantStats.questionMarks.volShare.toFixed(1)}%
                </span>
              </div>
            </div>

            {/* Cash Cows Summary */}
            <div className={`px-3 py-1.5 rounded-xl border flex items-center justify-between ${
              theme === 'dark-slate' ? 'bg-slate-800/60 border-sky-900/60' : 'bg-sky-50/50 border-sky-200/80'
            }`}>
              <div className="flex items-center space-x-2">
                <span className="p-1 rounded-md bg-sky-100 text-sky-700">
                  <DollarSign size={12} className="stroke-[2.5]" />
                </span>
                <div>
                  <span className="text-[10px] font-black uppercase text-sky-800 block leading-tight">Cash Cows</span>
                  <span className="text-[9px] text-slate-450 font-bold">
                    Stable Orders (~0%)
                  </span>
                </div>
              </div>
              <div className="text-right">
                <div className="flex items-center justify-end space-x-1.5">
                  <span className="text-xs font-black font-mono text-sky-700 leading-tight">
                    {formatCompactQty(quadrantStats.cashCows.baseVol)} pcs
                  </span>
                  <span className={`text-[9.5px] font-black font-mono px-1.5 py-0.2 rounded border ${
                    theme === 'dark-slate' ? 'bg-sky-950/80 border-sky-800 text-sky-300' : 'bg-sky-100 border-sky-200 text-sky-800'
                  }`}>
                    {formatTargetDelta(quadrantStats.cashCows.targetDeltaSum)}
                  </span>
                </div>
                <span className="text-[9px] font-bold text-slate-500 font-mono">
                  {quadrantStats.cashCows.count} styles • {quadrantStats.cashCows.volShare.toFixed(1)}%
                </span>
              </div>
            </div>

            {/* Dogs Summary */}
            <div className={`px-3 py-1.5 rounded-xl border flex items-center justify-between ${
              theme === 'dark-slate' ? 'bg-slate-800/60 border-rose-900/60' : 'bg-rose-50/50 border-rose-200/80'
            }`}>
              <div className="flex items-center space-x-2">
                <span className="p-1 rounded-md bg-rose-100 text-rose-700">
                  <AlertTriangle size={12} className="stroke-[2.5]" />
                </span>
                <div>
                  <span className="text-[10px] font-black uppercase text-rose-800 block leading-tight">Dogs</span>
                  <span className="text-[9px] text-slate-450 font-bold">
                    Decreasing Orders (&lt; -5%)
                  </span>
                </div>
              </div>
              <div className="text-right">
                <div className="flex items-center justify-end space-x-1.5">
                  <span className="text-xs font-black font-mono text-rose-700 leading-tight">
                    {formatCompactQty(quadrantStats.dogs.baseVol)} pcs
                  </span>
                  <span className={`text-[9.5px] font-black font-mono px-1.5 py-0.2 rounded border ${
                    theme === 'dark-slate' ? 'bg-rose-950/80 border-rose-800 text-rose-300' : 'bg-rose-100 border-rose-200 text-rose-800'
                  }`}>
                    {formatTargetDelta(quadrantStats.dogs.targetDeltaSum)}
                  </span>
                </div>
                <span className="text-[9px] font-bold text-slate-500 font-mono">
                  {quadrantStats.dogs.count} styles • {quadrantStats.dogs.volShare.toFixed(1)}%
                </span>
              </div>
            </div>
          </div>

          {/* BCG 2x2 Strategic Quadrants Grid (Balanced 1fr 1fr Grid) */}
          <div className="grid grid-cols-2 grid-rows-2 gap-2.5 flex-1 min-h-0 my-1">
            {/* Quadrant 1: STARS */}
            <div className={`p-3 rounded-xl border flex flex-col justify-between h-full min-h-0 ${
              theme === 'dark-slate' ? 'bg-slate-800/40 border-emerald-900/60' : 'bg-emerald-50/30 border-emerald-200'
            }`}>
              <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex items-center justify-between border-b border-emerald-200/60 pb-1.5 mb-1.5 shrink-0">
                  <div className="flex items-center space-x-1.5">
                    <span className="p-1 rounded-md bg-emerald-100 text-emerald-700">
                      <Star size={12} className="stroke-[2.5]" />
                    </span>
                    <span className="font-black text-xs text-emerald-800 tracking-tight uppercase">
                      Stars
                    </span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-extrabold">
                      Positive Growth (&gt; 0%)
                    </span>
                  </div>
                  <div className="flex items-center space-x-1.5 font-mono text-[10px]">
                    <span className="font-extrabold text-emerald-700 bg-white px-2 py-0.5 rounded border border-emerald-200">
                      {quadrantStats.stars.count} styles
                    </span>
                    <span className="font-bold text-emerald-800 bg-emerald-100/70 px-1.5 py-0.5 rounded">
                      {formatCompactQty(quadrantStats.stars.baseVol)} pcs ({quadrantStats.stars.volShare.toFixed(1)}%)
                    </span>
                    <span className="font-black text-emerald-800 bg-white px-1.5 py-0.5 rounded border border-emerald-200">
                      {formatTargetDelta(quadrantStats.stars.targetDeltaSum)}
                    </span>
                  </div>
                </div>

                {density === 'pills' ? (
                  <div className={`flex flex-wrap ${showTargetOnPills ? 'gap-1' : 'gap-1.5'} overflow-y-auto flex-1 min-h-0 content-start pr-0.5 my-0.5`}>
                    {quadrantModels.stars.map((m: any) => (
                      <div 
                        key={m.modelName}
                        title={`${m.modelName}: ${formatCompactQty(m.compQuarterVolume || 0)} → ${formatCompactQty(m.baseQuarterVolume)} pcs (+${m.pcsDelta.toLocaleString()} pcs, +${m.growthRate}%) | Target (${m.unitTargetQty.toLocaleString()} pcs/T): ${formatTargetNum(m.compTargets)}T → ${formatTargetNum(m.baseTargets)}T (${formatTargetDelta(m.targetDelta)}) • ${m.baseQuarterRuns} POs`}
                        className={`inline-flex items-center ${showTargetOnPills ? 'space-x-1 px-1.5 py-0.5 text-[9.5px]' : 'space-x-1.5 px-2 py-1 text-[10px]'} rounded-lg border font-bold shadow-3xs transition-all ${
                          theme === 'dark-slate'
                            ? 'bg-slate-800/90 border-emerald-800 text-slate-100'
                            : 'bg-white/95 border-emerald-200 text-slate-800'
                        }`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                        <span className={`font-extrabold truncate ${showTargetOnPills && showQtyOnPills ? 'max-w-[84px]' : 'max-w-[95px]'}`}>{m.modelName}</span>
                        {showQtyOnPills && (
                          <span className={`inline-flex items-center space-x-0.5 font-mono ${showTargetOnPills ? 'text-[8px] px-1' : 'text-[8.5px] px-1.5'} py-0.2 rounded border shrink-0 ${
                            theme === 'dark-slate'
                              ? 'bg-slate-900/80 border-slate-700 text-slate-300'
                              : 'bg-slate-100/90 border-slate-200 text-slate-600'
                          }`}>
                            <span className={theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-450'}>
                              {formatCompactQty(m.compQuarterVolume || 0)}
                            </span>
                            <span className="text-slate-400 text-[8px] mx-0.5">→</span>
                            <span className={`font-black ${theme === 'dark-slate' ? 'text-white' : 'text-slate-900'}`}>
                              {formatCompactQty(m.baseQuarterVolume)}
                            </span>
                          </span>
                        )}
                        <span className={`font-mono ${showTargetOnPills ? 'text-[8.5px] px-1' : 'text-[9px] px-1.5'} font-black py-0.2 rounded shrink-0 ${
                          theme === 'dark-slate' ? 'bg-emerald-950/80 text-emerald-300' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          +{m.growthRate}%
                        </span>
                        {showTargetOnPills && (
                          <span className={`font-mono text-[8.5px] font-black px-1 py-0.2 rounded border shrink-0 ${
                            theme === 'dark-slate' ? 'bg-emerald-900/50 border-emerald-700 text-emerald-200' : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          }`}>
                            {formatTargetDelta(m.targetDelta)}
                          </span>
                        )}
                      </div>
                    ))}
                    {quadrantModels.stars.length === 0 && (
                      <div className="text-center py-6 w-full text-slate-400 italic text-[10px]">
                        No styles currently in Stars quadrant
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5 overflow-y-auto flex-1 min-h-0 pr-0.5 my-0.5">
                    {quadrantModels.stars.map((m: any) => (
                      <div key={m.modelName} className="flex items-center justify-between text-[10.5px] bg-white/90 p-1.5 rounded-lg border border-emerald-100 shadow-3xs">
                        <div className="flex items-center space-x-1.5 truncate max-w-[180px]">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                          <span className="font-black text-slate-800 truncate">{m.modelName}</span>
                        </div>
                        <div className="flex items-center space-x-2 font-mono text-[10px]">
                          <span className="text-slate-600 font-bold">{m.baseQuarterVolume.toLocaleString()} pcs</span>
                          <span className="text-[9px] text-slate-500 bg-slate-100 px-1 rounded">
                            {formatTargetNum(m.compTargets)}→{formatTargetNum(m.baseTargets)}T
                          </span>
                          <span className="font-black text-emerald-800 bg-emerald-100 px-1 rounded border border-emerald-200">
                            {formatTargetDelta(m.targetDelta)}
                          </span>
                          <span className="font-extrabold text-emerald-600 bg-emerald-50 px-1 rounded">+{m.growthRate}%</span>
                          <span className="text-slate-400 text-[9px]">{m.baseQuarterRuns} POs</span>
                        </div>
                      </div>
                    ))}
                    {quadrantModels.stars.length === 0 && (
                      <div className="text-center py-6 text-slate-400 italic text-[10px]">
                        No styles currently in Stars quadrant
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-1.5 mt-auto border-t border-emerald-200/50 text-[9px] font-semibold text-emerald-800 flex items-center space-x-1 shrink-0">
                <span className="font-extrabold uppercase text-emerald-700">Strategic Priority:</span>
                <span className="truncate">Secure fabric supplies, reserve line capacity & protect on-time fulfillment.</span>
              </div>
            </div>

            {/* Quadrant 2: QUESTION MARKS */}
            <div className={`p-3 rounded-xl border flex flex-col justify-between h-full min-h-0 ${
              theme === 'dark-slate' ? 'bg-slate-800/40 border-purple-900/60' : 'bg-purple-50/30 border-purple-200'
            }`}>
              <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex items-center justify-between border-b border-purple-200/60 pb-1.5 mb-1.5 shrink-0">
                  <div className="flex items-center space-x-1.5">
                    <span className="p-1 rounded-md bg-purple-100 text-purple-700">
                      <HelpCircle size={12} className="stroke-[2.5]" />
                    </span>
                    <span className="font-black text-xs text-purple-800 tracking-tight uppercase">
                      Question Marks / Emerging
                    </span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 font-extrabold">
                      New Styles (No Prior PO)
                    </span>
                  </div>
                  <div className="flex items-center space-x-1.5 font-mono text-[10px]">
                    <span className="font-extrabold text-purple-700 bg-white px-2 py-0.5 rounded border border-purple-200">
                      {quadrantStats.questionMarks.count} styles
                    </span>
                    <span className="font-bold text-purple-800 bg-purple-100/70 px-1.5 py-0.5 rounded">
                      {formatCompactQty(quadrantStats.questionMarks.baseVol)} pcs ({quadrantStats.questionMarks.volShare.toFixed(1)}%)
                    </span>
                    <span className="font-black text-purple-800 bg-white px-1.5 py-0.5 rounded border border-purple-200">
                      {formatTargetDelta(quadrantStats.questionMarks.targetDeltaSum)}
                    </span>
                  </div>
                </div>

                {density === 'pills' ? (
                  <div className={`flex flex-wrap ${showTargetOnPills ? 'gap-1' : 'gap-1.5'} overflow-y-auto flex-1 min-h-0 content-start pr-0.5 my-0.5`}>
                    {quadrantModels.questionMarks.map((m: any) => (
                      <div 
                        key={m.modelName}
                        title={`${m.modelName}: ${formatCompactQty(m.compQuarterVolume || 0)} → ${formatCompactQty(m.baseQuarterVolume)} pcs (+${m.pcsDelta.toLocaleString()} pcs, ${m.isNoPriorPO ? 'New Style' : `${m.growthRate}%`}) | Target (${m.unitTargetQty.toLocaleString()} pcs/T): ${formatTargetNum(m.compTargets)}T → ${formatTargetNum(m.baseTargets)}T (${formatTargetDelta(m.targetDelta)}) • ${m.baseQuarterRuns} POs`}
                        className={`inline-flex items-center ${showTargetOnPills ? 'space-x-1 px-1.5 py-0.5 text-[9.5px]' : 'space-x-1.5 px-2 py-1 text-[10px]'} rounded-lg border font-bold shadow-3xs transition-all ${
                          theme === 'dark-slate'
                            ? 'bg-slate-800/90 border-purple-800 text-slate-100'
                            : 'bg-white/95 border-purple-200 text-slate-800'
                        }`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-purple-500 shrink-0"></span>
                        <span className={`font-black truncate ${showTargetOnPills && showQtyOnPills ? 'max-w-[84px]' : 'max-w-[95px]'}`}>{m.modelName}</span>
                        {showQtyOnPills && (
                          <span className={`inline-flex items-center space-x-0.5 font-mono ${showTargetOnPills ? 'text-[8px] px-1' : 'text-[8.5px] px-1.5'} py-0.2 rounded border shrink-0 ${
                            theme === 'dark-slate'
                              ? 'bg-slate-900/80 border-slate-700 text-slate-300'
                              : 'bg-slate-100/90 border-slate-200 text-slate-600'
                          }`}>
                            <span className={theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-450'}>
                              {formatCompactQty(m.compQuarterVolume || 0)}
                            </span>
                            <span className="text-slate-400 text-[8px] mx-0.5">→</span>
                            <span className={`font-black ${theme === 'dark-slate' ? 'text-white' : 'text-slate-900'}`}>
                              {formatCompactQty(m.baseQuarterVolume)}
                            </span>
                          </span>
                        )}
                        {!m.isNoPriorPO && (
                          <span className={`font-mono ${showTargetOnPills ? 'text-[8.5px] px-1' : 'text-[9px] px-1.5'} font-black py-0.2 rounded shrink-0 ${
                            theme === 'dark-slate' ? 'bg-purple-950/80 text-purple-300' : 'bg-purple-100 text-purple-800'
                          }`}>
                            +{m.growthRate}%
                          </span>
                        )}
                        {showTargetOnPills && (
                          <span className={`font-mono text-[8.5px] font-black px-1 py-0.2 rounded border shrink-0 ${
                            theme === 'dark-slate' ? 'bg-purple-950/80 border-purple-700 text-purple-200' : 'bg-purple-100/90 border-purple-200 text-purple-800'
                          }`}>
                            {formatTargetDelta(m.targetDelta)}
                          </span>
                        )}
                      </div>
                    ))}
                    {quadrantModels.questionMarks.length === 0 && (
                      <div className="text-center py-6 w-full text-slate-400 italic text-[10px]">
                        No styles in Question Marks quadrant
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5 overflow-y-auto flex-1 min-h-0 pr-0.5 my-0.5">
                    {quadrantModels.questionMarks.map((m: any) => (
                      <div key={m.modelName} className="flex items-center justify-between text-[10.5px] bg-white/90 p-1.5 rounded-lg border border-purple-100 shadow-3xs">
                        <div className="flex items-center space-x-1.5 truncate max-w-[180px]">
                          <span className="h-1.5 w-1.5 rounded-full bg-purple-500"></span>
                          <span className="font-black text-slate-800 truncate">{m.modelName}</span>
                        </div>
                        <div className="flex items-center space-x-2 font-mono text-[10px]">
                          <span className="text-slate-600 font-bold">{m.baseQuarterVolume.toLocaleString()} pcs</span>
                          <span className="text-[9px] text-slate-500 bg-slate-100 px-1 rounded">
                            {formatTargetNum(m.compTargets)}→{formatTargetNum(m.baseTargets)}T
                          </span>
                          <span className="font-black text-purple-800 bg-purple-100 px-1 rounded border border-purple-200">
                            {formatTargetDelta(m.targetDelta)}
                          </span>
                          {m.isNoPriorPO ? (
                            <span className="font-bold text-amber-700 bg-amber-50 px-1 rounded text-[8.5px]">No Prior PO</span>
                          ) : (
                            <span className="font-extrabold text-purple-600 bg-purple-50 px-1 rounded">+{m.growthRate}%</span>
                          )}
                          <span className="text-slate-400 text-[9px]">{m.baseQuarterRuns} POs</span>
                        </div>
                      </div>
                    ))}
                    {quadrantModels.questionMarks.length === 0 && (
                      <div className="text-center py-6 text-slate-400 italic text-[10px]">
                        No styles in Question Marks quadrant
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-1.5 mt-auto border-t border-purple-200/50 text-[9px] font-semibold text-purple-800 flex items-center space-x-1 shrink-0">
                <span className="font-extrabold uppercase text-purple-700">Strategic Priority:</span>
                <span className="truncate">Validate customer reorders, scale production in trial batches & monitor velocity.</span>
              </div>
            </div>

            {/* Quadrant 3: CASH COWS */}
            <div className={`p-3 rounded-xl border flex flex-col justify-between h-full min-h-0 ${
              theme === 'dark-slate' ? 'bg-slate-800/40 border-sky-900/60' : 'bg-sky-50/30 border-sky-200'
            }`}>
              <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex items-center justify-between border-b border-sky-200/60 pb-1.5 mb-1.5 shrink-0">
                  <div className="flex items-center space-x-1.5">
                    <span className="p-1 rounded-md bg-sky-100 text-sky-700">
                      <DollarSign size={12} className="stroke-[2.5]" />
                    </span>
                    <span className="font-black text-xs text-sky-800 tracking-tight uppercase">
                      Cash Cows
                    </span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 font-extrabold">
                      Stable Orders (Flat ~0%)
                    </span>
                  </div>
                  <div className="flex items-center space-x-1.5 font-mono text-[10px]">
                    <span className="font-extrabold text-sky-700 bg-white px-2 py-0.5 rounded border border-sky-200">
                      {quadrantStats.cashCows.count} styles
                    </span>
                    <span className="font-bold text-sky-800 bg-sky-100/70 px-1.5 py-0.5 rounded">
                      {formatCompactQty(quadrantStats.cashCows.baseVol)} pcs ({quadrantStats.cashCows.volShare.toFixed(1)}%)
                    </span>
                    <span className="font-black text-sky-800 bg-white px-1.5 py-0.5 rounded border border-sky-200">
                      {formatTargetDelta(quadrantStats.cashCows.targetDeltaSum)}
                    </span>
                  </div>
                </div>

                {density === 'pills' ? (
                  <div className={`flex flex-wrap ${showTargetOnPills ? 'gap-1' : 'gap-1.5'} overflow-y-auto flex-1 min-h-0 content-start pr-0.5 my-0.5`}>
                    {quadrantModels.cashCows.map((m: any) => (
                      <div 
                        key={m.modelName}
                        title={`${m.modelName}: ${formatCompactQty(m.compQuarterVolume || 0)} → ${formatCompactQty(m.baseQuarterVolume)} pcs (${m.pcsDelta >= 0 ? '+' : ''}${m.pcsDelta.toLocaleString()} pcs, ${m.growthRate}%) | Target (${m.unitTargetQty.toLocaleString()} pcs/T): ${formatTargetNum(m.compTargets)}T → ${formatTargetNum(m.baseTargets)}T (${formatTargetDelta(m.targetDelta)}) • ${m.baseQuarterRuns} POs`}
                        className={`inline-flex items-center ${showTargetOnPills ? 'space-x-1 px-1.5 py-0.5 text-[9.5px]' : 'space-x-1.5 px-2 py-1 text-[10px]'} rounded-lg border font-bold shadow-3xs transition-all ${
                          theme === 'dark-slate'
                            ? 'bg-slate-800/90 border-sky-800 text-slate-100'
                            : 'bg-white/95 border-sky-200 text-slate-800'
                        }`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-sky-500 shrink-0"></span>
                        <span className={`font-extrabold truncate ${showTargetOnPills && showQtyOnPills ? 'max-w-[84px]' : 'max-w-[95px]'}`}>{m.modelName}</span>
                        {showQtyOnPills && (
                          <span className={`inline-flex items-center space-x-0.5 font-mono ${showTargetOnPills ? 'text-[8px] px-1' : 'text-[8.5px] px-1.5'} py-0.2 rounded border shrink-0 ${
                            theme === 'dark-slate'
                              ? 'bg-slate-900/80 border-slate-700 text-slate-300'
                              : 'bg-slate-100/90 border-slate-200 text-slate-600'
                          }`}>
                            <span className={theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-450'}>
                              {formatCompactQty(m.compQuarterVolume || 0)}
                            </span>
                            <span className="text-slate-400 text-[8px] mx-0.5">→</span>
                            <span className={`font-black ${theme === 'dark-slate' ? 'text-white' : 'text-slate-900'}`}>
                              {formatCompactQty(m.baseQuarterVolume)}
                            </span>
                          </span>
                        )}
                        <span className={`font-mono ${showTargetOnPills ? 'text-[8.5px] px-1' : 'text-[9px] px-1.5'} font-black py-0.2 rounded shrink-0 ${
                          theme === 'dark-slate' ? 'bg-sky-950/80 text-sky-300' : 'bg-sky-100 text-sky-800'
                        }`}>
                          {m.growthRate >= 0 ? `+${m.growthRate}%` : `${m.growthRate}%`}
                        </span>
                        {showTargetOnPills && (
                          <span className={`font-mono text-[8.5px] font-black px-1 py-0.2 rounded border shrink-0 ${
                            theme === 'dark-slate' ? 'bg-sky-900/50 border-sky-700 text-sky-200' : 'bg-sky-50 border-sky-200 text-sky-800'
                          }`}>
                            {formatTargetDelta(m.targetDelta)}
                          </span>
                        )}
                      </div>
                    ))}
                    {quadrantModels.cashCows.length === 0 && (
                      <div className="text-center py-6 w-full text-slate-400 italic text-[10px]">
                        No styles in Cash Cows quadrant
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5 overflow-y-auto flex-1 min-h-0 pr-0.5 my-0.5">
                    {quadrantModels.cashCows.map((m: any) => (
                      <div key={m.modelName} className="flex items-center justify-between text-[10.5px] bg-white/90 p-1.5 rounded-lg border border-sky-100 shadow-3xs">
                        <div className="flex items-center space-x-1.5 truncate max-w-[180px]">
                          <span className="h-1.5 w-1.5 rounded-full bg-sky-500"></span>
                          <span className="font-black text-slate-800 truncate">{m.modelName}</span>
                        </div>
                        <div className="flex items-center space-x-2 font-mono text-[10px]">
                          <span className="text-slate-600 font-bold">{m.baseQuarterVolume.toLocaleString()} pcs</span>
                          <span className="text-[9px] text-slate-500 bg-slate-100 px-1 rounded">
                            {formatTargetNum(m.compTargets)}→{formatTargetNum(m.baseTargets)}T
                          </span>
                          <span className="font-black text-sky-800 bg-sky-100 px-1 rounded border border-sky-200">
                            {formatTargetDelta(m.targetDelta)}
                          </span>
                          <span className="font-extrabold text-sky-700 bg-sky-50 px-1 rounded">{m.growthRate}%</span>
                          <span className="text-slate-400 text-[9px]">{m.baseQuarterRuns} POs</span>
                        </div>
                      </div>
                    ))}
                    {quadrantModels.cashCows.length === 0 && (
                      <div className="text-center py-6 text-slate-400 italic text-[10px]">
                        No styles in Cash Cows quadrant
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-1.5 mt-auto border-t border-sky-200/50 text-[9px] font-semibold text-sky-800 flex items-center space-x-1 shrink-0">
                <span className="font-extrabold uppercase text-sky-700">Strategic Priority:</span>
                <span className="truncate">Maximize line efficiency, optimize run lengths, stabilize supply & preserve margin.</span>
              </div>
            </div>

            {/* Quadrant 4: DOGS */}
            <div className={`p-3 rounded-xl border flex flex-col justify-between h-full min-h-0 ${
              theme === 'dark-slate' ? 'bg-slate-800/40 border-rose-900/60' : 'bg-rose-50/30 border-rose-200'
            }`}>
              <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex items-center justify-between border-b border-rose-200/60 pb-1.5 mb-1.5 shrink-0">
                  <div className="flex items-center space-x-1.5">
                    <span className="p-1 rounded-md bg-rose-100 text-rose-700">
                      <AlertTriangle size={12} className="stroke-[2.5]" />
                    </span>
                    <span className="font-black text-xs text-rose-800 tracking-tight uppercase">
                      Dogs
                    </span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 font-extrabold">
                      Decreasing Orders (&lt; -5%)
                    </span>
                  </div>
                  <div className="flex items-center space-x-1.5 font-mono text-[10px]">
                    <span className="font-extrabold text-rose-700 bg-white px-2 py-0.5 rounded border border-rose-200">
                      {quadrantStats.dogs.count} styles
                    </span>
                    <span className="font-bold text-rose-800 bg-rose-100/70 px-1.5 py-0.5 rounded">
                      {formatCompactQty(quadrantStats.dogs.baseVol)} pcs ({quadrantStats.dogs.volShare.toFixed(1)}%)
                    </span>
                    <span className="font-black text-rose-800 bg-white px-1.5 py-0.5 rounded border border-rose-200">
                      {formatTargetDelta(quadrantStats.dogs.targetDeltaSum)}
                    </span>
                  </div>
                </div>

                {density === 'pills' ? (
                  <div className={`flex flex-wrap ${showTargetOnPills ? 'gap-1' : 'gap-1.5'} overflow-y-auto flex-1 min-h-0 content-start pr-0.5 my-0.5`}>
                    {quadrantModels.dogs.map((m: any) => (
                      <div 
                        key={m.modelName}
                        title={`${m.modelName}: ${formatCompactQty(m.compQuarterVolume || 0)} → ${formatCompactQty(m.baseQuarterVolume)} pcs (${m.pcsDelta.toLocaleString()} pcs, ${m.growthRate}%) | Target (${m.unitTargetQty.toLocaleString()} pcs/T): ${formatTargetNum(m.compTargets)}T → ${formatTargetNum(m.baseTargets)}T (${formatTargetDelta(m.targetDelta)}) • ${m.baseQuarterRuns} POs`}
                        className={`inline-flex items-center ${showTargetOnPills ? 'space-x-1 px-1.5 py-0.5 text-[9.5px]' : 'space-x-1.5 px-2 py-1 text-[10px]'} rounded-lg border font-bold shadow-3xs transition-all ${
                          theme === 'dark-slate'
                            ? 'bg-slate-800/90 border-rose-800 text-slate-100'
                            : 'bg-white/95 border-rose-200 text-slate-800'
                        }`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-500 shrink-0"></span>
                        <span className={`font-extrabold truncate ${showTargetOnPills && showQtyOnPills ? 'max-w-[84px]' : 'max-w-[95px]'}`}>{m.modelName}</span>
                        {showQtyOnPills && (
                          <span className={`inline-flex items-center space-x-0.5 font-mono ${showTargetOnPills ? 'text-[8px] px-1' : 'text-[8.5px] px-1.5'} py-0.2 rounded border shrink-0 ${
                            theme === 'dark-slate'
                              ? 'bg-slate-900/80 border-slate-700 text-slate-300'
                              : 'bg-slate-100/90 border-slate-200 text-slate-600'
                          }`}>
                            <span className={theme === 'dark-slate' ? 'text-slate-400' : 'text-slate-450'}>
                              {formatCompactQty(m.compQuarterVolume || 0)}
                            </span>
                            <span className="text-slate-400 text-[8px] mx-0.5">→</span>
                            <span className={`font-black ${theme === 'dark-slate' ? 'text-white' : 'text-slate-900'}`}>
                              {formatCompactQty(m.baseQuarterVolume)}
                            </span>
                          </span>
                        )}
                        <span className={`font-mono ${showTargetOnPills ? 'text-[8.5px] px-1' : 'text-[9px] px-1.5'} font-black py-0.2 rounded shrink-0 ${
                          theme === 'dark-slate' ? 'bg-rose-950/80 text-rose-300' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {m.growthRate}%
                        </span>
                        {showTargetOnPills && (
                          <span className={`font-mono text-[8.5px] font-black px-1 py-0.2 rounded border shrink-0 ${
                            theme === 'dark-slate' ? 'bg-rose-900/50 border-rose-700 text-rose-200' : 'bg-rose-50 border-rose-300 text-rose-800'
                          }`}>
                            {formatTargetDelta(m.targetDelta)}
                          </span>
                        )}
                      </div>
                    ))}
                    {quadrantModels.dogs.length === 0 && (
                      <div className="text-center py-6 w-full text-slate-400 italic text-[10px]">
                        No styles in Dogs quadrant
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5 overflow-y-auto flex-1 min-h-0 pr-0.5 my-0.5">
                    {quadrantModels.dogs.map((m: any) => (
                      <div key={m.modelName} className="flex items-center justify-between text-[10.5px] bg-white/90 p-1.5 rounded-lg border border-rose-100 shadow-3xs">
                        <div className="flex items-center space-x-1.5 truncate max-w-[180px]">
                          <span className="h-1.5 w-1.5 rounded-full bg-rose-500"></span>
                          <span className="font-black text-slate-800 truncate">{m.modelName}</span>
                        </div>
                        <div className="flex items-center space-x-2 font-mono text-[10px]">
                          <span className="text-slate-600 font-bold">{m.baseQuarterVolume.toLocaleString()} pcs</span>
                          <span className="text-[9px] text-slate-500 bg-slate-100 px-1 rounded">
                            {formatTargetNum(m.compTargets)}→{formatTargetNum(m.baseTargets)}T
                          </span>
                          <span className="font-black text-rose-800 bg-rose-100 px-1 rounded border border-rose-200">
                            {formatTargetDelta(m.targetDelta)}
                          </span>
                          <span className="font-extrabold text-rose-600 bg-rose-50 px-1 rounded">{m.growthRate}%</span>
                          <span className="text-slate-400 text-[9px]">{m.baseQuarterRuns} POs</span>
                        </div>
                      </div>
                    ))}
                    {quadrantModels.dogs.length === 0 && (
                      <div className="text-center py-6 text-slate-400 italic text-[10px]">
                        No styles in Dogs quadrant
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-1.5 mt-auto border-t border-rose-200/50 text-[9px] font-semibold text-rose-800 flex items-center space-x-1 shrink-0">
                <span className="font-extrabold uppercase text-rose-700">Strategic Priority:</span>
                <span className="truncate">Review for phase-out, minimize raw material inventory liabilities & consolidate runs.</span>
              </div>
            </div>
          </div>

          {/* Slide Footer: Executive Remarks & Thresholds */}
          <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-[9px] text-slate-450 shrink-0">
            <div className="flex items-center space-x-2">
              <span className="font-extrabold text-slate-600">BCG Criteria:</span>
              <span className="font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-150">
                Pure Growth (Qty Excluded)
              </span>
              <span>•</span>
              <span>Stars: Growth &gt; 0%</span>
              <span>•</span>
              <span>Cash Cows: Flat (-5% to 0%)</span>
              <span>•</span>
              <span>Dogs: Decline &lt; -5%</span>
              <span>•</span>
              <span>Question Marks: New Styles</span>
              <span>•</span>
              <span className="text-slate-600 font-bold">
                Total: {modelSummaries.length} Styles ({totalBaseVolume.toLocaleString()} pcs •{' '}
                <span className={quadrantStats.netTargetDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                  Net {formatTargetDelta(quadrantStats.netTargetDelta)}
                </span>
                )
              </span>
            </div>

            <div className="text-right text-slate-400 font-mono text-[9px]">
              <span>16:9 Widescreen Landscape Presentation</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
