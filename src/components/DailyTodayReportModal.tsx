import React, { useState, useRef, useMemo } from 'react';
import { ProductionOrder, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import { toPng, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { APP_LOGO } from '../constants/logo';
import { 
  Calendar, 
  Download, 
  Printer, 
  X, 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  TrendingUp, 
  Layers, 
  Scissors, 
  CheckSquare, 
  Clock, 
  FileText, 
  ChevronLeft, 
  ChevronRight, 
  Edit3, 
  Sparkles,
  Building2,
  Info,
  ShieldCheck
} from 'lucide-react';
import { formatLocalDate, parseLocalDate, INDONESIAN_HOLIDAY_NAMES, INDONESIAN_HOLIDAYS_SET, calculateStageDueDates, getActualDateFromHistory, isCantDeliver } from '../utils/dateHelper';
import { isCmtOrder } from '../utils/modelHelper';
import { LanguageMode } from '../utils/codex';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface DailyTodayReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: ProductionOrder[];
  processes?: string[];
  offDays?: string[];
  ovtDays?: string[];
  activeBoardName?: string;
  selectedLineFilter?: string;
  langMode?: LanguageMode;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
}

export default function DailyTodayReportModal({
  isOpen,
  onClose,
  orders = [],
  processes = ['Cutting', 'Sewing', 'Finish Good'],
  offDays = [],
  ovtDays = [],
  activeBoardName = 'Production Workspace',
  selectedLineFilter = 'All',
  modelLeadTimes,
  modelCatalogue
}: DailyTodayReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);

  // Default date to today (or local system date YYYY-MM-DD)
  const todayStr = useMemo(() => formatLocalDate(new Date()), []);
  const [selectedDateStr, setSelectedDateStr] = useState<string>(todayStr);

  // Editable Manager Remarks
  const [managerNotes, setManagerNotes] = useState<string>(
    'Semua proses produksi hari ini berjalan sesuai jadwal. Tidak ada kendala mesin yang signifikan.'
  );

  // Export & UI states
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportType, setExportType] = useState<'JPG' | 'PDF' | null>(null);
  const [reportTheme, setReportTheme] = useState<'slate' | 'emerald' | 'navy'>('emerald');

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  // Date manipulation helpers
  const handlePrevDay = () => {
    const d = parseLocalDate(selectedDateStr);
    d.setDate(d.getDate() - 1);
    setSelectedDateStr(formatLocalDate(d));
  };

  const handleNextDay = () => {
    const d = parseLocalDate(selectedDateStr);
    d.setDate(d.getDate() + 1);
    setSelectedDateStr(formatLocalDate(d));
  };

  const handleTodayClick = () => {
    setSelectedDateStr(todayStr);
  };

  // Date metadata
  const selectedDateObj = parseLocalDate(selectedDateStr);
  const dayOfWeek = selectedDateObj.getDay(); // 0 = Sunday
  const isSunday = dayOfWeek === 0;
  const isOffDay = offDays.includes(selectedDateStr) || isSunday || INDONESIAN_HOLIDAYS_SET.has(selectedDateStr);
  const isOvertimeDay = ovtDays.includes(selectedDateStr);
  const holidayName = INDONESIAN_HOLIDAY_NAMES[selectedDateStr];

  const formattedDateNice = selectedDateObj.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  const formattedDateIndo = selectedDateObj.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  // Calculate Today's Production Metrics & Status (Excluding Can't Deliver / Missed Orders)
  const filteredOrders = useMemo(() => {
    const activeList = orders.filter(o => !isCantDeliver(o));
    if (selectedLineFilter === 'All') return activeList;
    return activeList.filter(o => o.line === selectedLineFilter);
  }, [orders, selectedLineFilter]);

  const dailyAnalysis = useMemo(() => {
    // Stage-by-stage planned orders for today
    const plannedCutting = filteredOrders.filter(o => {
      if (isCmtOrder(o, modelLeadTimes, modelCatalogue)) return false;
      const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays);
      const planCut = o.cuttingDueDate || stages.cuttingDueDate;
      return planCut === selectedDateStr;
    });

    const plannedSewing = filteredOrders.filter(o => {
      const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays);
      const planSew = o.sewingDueDate || stages.sewingDueDate;
      return planSew === selectedDateStr;
    });

    const plannedFG = filteredOrders.filter(o => {
      return o.dueDate === selectedDateStr;
    });

    // Actual completed/active orders logged for today
    const actualCutting = filteredOrders.filter(o => {
      if (isCmtOrder(o, modelLeadTimes, modelCatalogue)) return false;
      const statusLower = (o.status || '').toLowerCase();
      const isAtLeastCutting = statusLower.includes('cut') || statusLower.includes('sew') || statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good') || statusLower.includes('done') || statusLower.includes('complete');
      if (!isAtLeastCutting) return false;

      const actCutRaw = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
      const actCut = actCutRaw ? actCutRaw.split('T')[0] : null;

      const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays);
      const planCut = o.cuttingDueDate || stages.cuttingDueDate;

      if (actCut) {
        return actCut === selectedDateStr;
      }

      const isCurrentlyCutting = statusLower.includes('cut');
      return planCut === selectedDateStr && isCurrentlyCutting;
    });

    const actualSewing = filteredOrders.filter(o => {
      const statusLower = (o.status || '').toLowerCase();
      const isAtLeastSewing = statusLower.includes('sew') || statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good') || statusLower.includes('done') || statusLower.includes('complete');
      if (!isAtLeastSewing) return false;

      const actSewRaw = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
      const actSew = actSewRaw ? actSewRaw.split('T')[0] : null;

      const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays);
      const planSew = o.sewingDueDate || stages.sewingDueDate;

      if (actSew) {
        return actSew === selectedDateStr;
      }

      const isCurrentlySewing = statusLower.includes('sew');
      return planSew === selectedDateStr && isCurrentlySewing;
    });

    const actualFG = filteredOrders.filter(o => {
      const statusLower = (o.status || '').toLowerCase();
      const isAtLeastFG = statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good') || statusLower.includes('done') || statusLower.includes('complete');
      if (!isAtLeastFG) return false;

      const actFGRaw = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg');
      const actFG = actFGRaw ? actFGRaw.split('T')[0] : null;

      if (actFG) {
        return actFG === selectedDateStr;
      }

      const isCurrentlyFG = statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good');
      return o.dueDate === selectedDateStr && isCurrentlyFG;
    });

    // Combined planned & actual POs for today
    const allTodayPOIds = new Set<string>([
      ...plannedCutting.map(o => o.id),
      ...plannedSewing.map(o => o.id),
      ...plannedFG.map(o => o.id),
      ...actualCutting.map(o => o.id),
      ...actualSewing.map(o => o.id),
      ...actualFG.map(o => o.id)
    ]);

    const todayPOs = filteredOrders.filter(o => allTodayPOIds.has(o.id));

    const totalPlannedStageTargets = plannedCutting.length + plannedSewing.length + plannedFG.length;
    const totalActualStageTargets = actualCutting.length + actualSewing.length + actualFG.length;

    // Line breakdown
    const line1PlannedPOs = todayPOs.filter(o => o.line === 'Line 1');
    const line2PlannedPOs = todayPOs.filter(o => o.line === 'Line 2' || !o.line);
    const line3PlannedPOs = todayPOs.filter(o => o.line === 'Line 3');

    const line1ActualPOs = line1PlannedPOs.filter(o => {
      if (o.dueDate === selectedDateStr) return o.status === 'Finish Good';
      if (o.sewingDueDate === selectedDateStr) return o.status === 'Sewing' || o.status === 'Finish Good';
      if (!isCmtOrder(o, modelLeadTimes, modelCatalogue) && o.cuttingDueDate === selectedDateStr) return o.status !== 'Waiting';
      return false;
    });

    const line2ActualPOs = line2PlannedPOs.filter(o => {
      if (o.dueDate === selectedDateStr) return o.status === 'Finish Good';
      if (o.sewingDueDate === selectedDateStr) return o.status === 'Sewing' || o.status === 'Finish Good';
      if (!isCmtOrder(o, modelLeadTimes, modelCatalogue) && o.cuttingDueDate === selectedDateStr) return o.status !== 'Waiting';
      return false;
    });

    const line3ActualPOs = line3PlannedPOs.filter(o => {
      if (o.dueDate === selectedDateStr) return o.status === 'Finish Good';
      if (o.sewingDueDate === selectedDateStr) return o.status === 'Sewing' || o.status === 'Finish Good';
      if (!isCmtOrder(o, modelLeadTimes, modelCatalogue) && o.cuttingDueDate === selectedDateStr) return o.status !== 'Waiting';
      return false;
    });

    // Cutting & Sewing process breakdown by Line (Active POs currently in Cutting or Sewing stage on Kanban board)
    const cuttingMap = new Map<string, ProductionOrder>();
    filteredOrders.filter(po => !isCmtOrder(po, modelLeadTimes, modelCatalogue) && (po.status || '').toLowerCase().includes('cut')).forEach(po => cuttingMap.set(po.id, po));

    const cuttingPOs = Array.from(cuttingMap.values());
    const cuttingLine1 = cuttingPOs.filter(po => po.line === 'Line 1');
    const cuttingLine2 = cuttingPOs.filter(po => po.line === 'Line 2' || !po.line);
    const cuttingLine3 = cuttingPOs.filter(po => po.line === 'Line 3');

    const sewingMap = new Map<string, ProductionOrder>();
    filteredOrders.filter(po => (po.status || '').toLowerCase().includes('sew')).forEach(po => sewingMap.set(po.id, po));

    const sewingPOs = Array.from(sewingMap.values());
    const sewingLine1 = sewingPOs.filter(po => po.line === 'Line 1');
    const sewingLine2 = sewingPOs.filter(po => po.line === 'Line 2' || !po.line);
    const sewingLine3 = sewingPOs.filter(po => po.line === 'Line 3');

    // Delayed POs today (Planned for today or earlier, but target stage not reached)
    const delayedTodayPOs = todayPOs.filter(o => {
      if (o.dueDate === selectedDateStr && o.status !== 'Finish Good') return true;
      if (o.sewingDueDate === selectedDateStr && o.status === 'Cutting') return true;
      return false;
    });

    // Achievement Percentage
    let achievementRate = 100;
    if (totalPlannedStageTargets > 0) {
      achievementRate = Math.min(100, Math.round((totalActualStageTargets / totalPlannedStageTargets) * 100));
    } else if (todayPOs.length > 0) {
      const completedCount = todayPOs.filter(o => o.status === 'Finish Good').length;
      achievementRate = Math.round((completedCount / todayPOs.length) * 100);
    }

    // Verdict: ON PLAN vs OFF PLAN (Dynamic color strictly driven by achievement rate)
    let verdict: 'ON_PLAN' | 'OFF_PLAN' | 'PARTIAL' | 'NO_PLANS' = 'ON_PLAN';
    let verdictTitle = 'ON PLAN (REALISASI SESUAI TARGET)';
    let verdictSub = 'Semua target produksi hari ini tercapai sesuai dengan jadwal yang direncanakan.';
    let verdictColor = 'bg-emerald-600 text-white border-emerald-700';

    if (isOvertimeDay && todayPOs.length === 0) {
      verdict = 'ON_PLAN';
      verdictTitle = 'CUTTING OVERTIME (IMPROVEMENT BUFFER)';
      verdictSub = 'Overtime aktif untuk divisi Cutting sebagai waktu improvement buffer (tanpa kuota rencana terjadwal).';
      verdictColor = 'bg-amber-600 text-white border-amber-700';
    } else if (isOffDay && !isOvertimeDay && todayPOs.length === 0) {
      verdict = 'NO_PLANS';
      verdictTitle = 'HARI LIBUR / NON-OPERASIONAL';
      verdictSub = holidayName ? `Libur Nasional: ${holidayName}` : 'Tidak ada jadwal produksi yang direncanakan untuk hari ini.';
      verdictColor = 'bg-slate-700 text-white border-slate-800';
    } else if (achievementRate >= 100) {
      verdict = 'ON_PLAN';
      verdictTitle = 'ON PLAN (REALISASI 100% TERCAPAI)';
      verdictSub = delayedTodayPOs.length > 0 
        ? `Target volume harian tercapai 100%. Terdapat ${delayedTodayPOs.length} PO dengan catatan keterlambatan.`
        : 'Semua target produksi hari ini tercapai 100% sesuai dengan jadwal yang direncanakan.';
      verdictColor = 'bg-emerald-600 text-white border-emerald-700';
    } else if (achievementRate >= 80) {
      verdict = 'PARTIAL';
      verdictTitle = `HAMPIR TERCAPAI (${achievementRate}% TERCAPAI)`;
      verdictSub = `Realisasi produksi hari ini mencapai ${achievementRate}%. Sebagian kecil target membutuhkan perhatian.`;
      verdictColor = 'bg-amber-600 text-white border-amber-700';
    } else {
      verdict = 'OFF_PLAN';
      verdictTitle = `OFF PLAN (${achievementRate}% TERCAPAI)`;
      verdictSub = `Realisasi produksi hari ini sebesar ${achievementRate}%. Terdapat ${delayedTodayPOs.length} PO yang belum mencapai target. Diperlukan penyesuaian/overtime.`;
      verdictColor = 'bg-rose-600 text-white border-rose-700';
    }

    return {
      todayPOs,
      plannedCutting,
      plannedSewing,
      plannedFG,
      actualCutting,
      actualSewing,
      actualFG,
      totalPlannedStageTargets,
      totalActualStageTargets,
      line1PlannedPOs,
      line1ActualPOs,
      line2PlannedPOs,
      line2ActualPOs,
      line3PlannedPOs,
      line3ActualPOs,
      cuttingLine1,
      cuttingLine2,
      cuttingLine3,
      sewingLine1,
      sewingLine2,
      sewingLine3,
      delayedTodayPOs,
      achievementRate,
      verdict,
      verdictTitle,
      verdictSub,
      verdictColor
    };
  }, [filteredOrders, selectedDateStr, isOffDay, isOvertimeDay, holidayName, modelLeadTimes, modelCatalogue]);

  // Helper to determine stage status for Current Process (Cutting & Sewing per Line)
  const getPOStageStatusInfo = (po: ProductionOrder, stage: 'cutting' | 'sewing', dateStr: string) => {
    const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    const formatDateMonth = (raw: string | undefined) => {
      if (!raw) return '-';
      try {
        const parts = raw.split('T')[0].split('-');
        if (parts.length === 3) {
          const d = parseInt(parts[2], 10);
          const mIdx = parseInt(parts[1], 10) - 1;
          if (mIdx >= 0 && mIdx < 12) {
            return `${d} ${MONTH_NAMES[mIdx]}`;
          }
        }
      } catch {
        // fallback
      }
      return raw.split('T')[0];
    };

    const stages = calculateStageDueDates(po.dueDate, offDays, ovtDays);
    const plannedDateRaw = stage === 'cutting' 
      ? (po.cuttingDueDate || stages.cuttingDueDate)
      : (po.sewingDueDate || stages.sewingDueDate);
    
    const plannedDateStr = plannedDateRaw ? plannedDateRaw.split('T')[0] : '';
    const formattedPlannedDate = formatDateMonth(plannedDateStr);

    const actRaw = stage === 'cutting' 
      ? (po.actualCuttingStart || getActualDateFromHistory(po, 'cutting'))
      : (po.actualSewingStart || getActualDateFromHistory(po, 'sewing'));
    
    const actDateStr = actRaw ? actRaw.split('T')[0] : null;
    const formattedActualDate = actDateStr ? formatDateMonth(actDateStr) : null;

    const statusLower = (po.status || '').toLowerCase();

    // Check if stage has been reached / executed
    let isStagePassedOrActive = false;
    if (stage === 'cutting') {
      isStagePassedOrActive = statusLower.includes('cut') || statusLower.includes('sew') || statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good');
    } else if (stage === 'sewing') {
      isStagePassedOrActive = statusLower.includes('sew') || statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good');
    }

    // 1. If actual execution date is logged
    if (actDateStr) {
      if (actDateStr < plannedDateStr) {
        return {
          label: 'Early',
          plannedDate: formattedPlannedDate,
          actualDate: formattedActualDate,
          color: 'bg-purple-100 text-purple-800 border-purple-300 font-bold'
        };
      } else if (actDateStr === plannedDateStr) {
        return {
          label: 'On Time',
          plannedDate: formattedPlannedDate,
          actualDate: formattedActualDate,
          color: 'bg-emerald-100 text-emerald-800 border-emerald-300 font-bold'
        };
      } else {
        return {
          label: 'Late',
          plannedDate: formattedPlannedDate,
          actualDate: formattedActualDate,
          color: 'bg-rose-100 text-rose-800 border-rose-300 font-bold'
        };
      }
    }

    // 2. If stage is already reached / active
    if (isStagePassedOrActive) {
      if (plannedDateStr > dateStr) {
        return {
          label: 'Early',
          plannedDate: formattedPlannedDate,
          actualDate: formattedActualDate,
          color: 'bg-purple-100 text-purple-800 border-purple-300 font-bold'
        };
      } else if (plannedDateStr === dateStr) {
        return {
          label: 'On Time',
          plannedDate: formattedPlannedDate,
          actualDate: formattedActualDate,
          color: 'bg-emerald-100 text-emerald-800 border-emerald-300 font-bold'
        };
      } else {
        return {
          label: 'Late',
          plannedDate: formattedPlannedDate,
          actualDate: formattedActualDate,
          color: 'bg-rose-100 text-rose-800 border-rose-300 font-bold'
        };
      }
    }

    // 3. Stage not reached yet
    if (plannedDateStr && plannedDateStr <= dateStr) {
      return {
        label: 'Late',
        plannedDate: formattedPlannedDate,
        actualDate: formattedActualDate,
        color: 'bg-rose-100 text-rose-800 border-rose-300 font-bold'
      };
    } else {
      return {
        label: 'On Time',
        plannedDate: formattedPlannedDate,
        actualDate: formattedActualDate,
        color: 'bg-emerald-100 text-emerald-800 border-emerald-300 font-bold'
      };
    }
  };

  // Helper to determine item completion status for Planned Item Table
  const getItemStatusInfo = (po: ProductionOrder, stage: 'cutting' | 'sewing' | 'fg', dateStr: string, isActualTodayTable = false) => {
    const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    const formatDateMonth = (raw: string) => {
      try {
        const parts = raw.split('T')[0].split('-');
        if (parts.length === 3) {
          const d = parseInt(parts[2], 10);
          const mIdx = parseInt(parts[1], 10) - 1;
          if (mIdx >= 0 && mIdx < 12) {
            return `${d} ${MONTH_NAMES[mIdx]}`;
          }
        }
      } catch {
        // fallback
      }
      return raw;
    };

    const statusLower = (po.status || '').toLowerCase();
    
    let isStagePassedOrActive = false;
    let isStagePassed = false;
    if (stage === 'cutting') {
      isStagePassedOrActive = statusLower.includes('cut') || statusLower.includes('sew') || statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good');
      isStagePassed = statusLower.includes('sew') || statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good');
    } else if (stage === 'sewing') {
      isStagePassedOrActive = statusLower.includes('sew') || statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good');
      isStagePassed = statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good');
    } else if (stage === 'fg') {
      isStagePassedOrActive = statusLower.includes('fg') || statusLower.includes('finish') || statusLower.includes('good') || po.completedQty >= po.quantity;
      isStagePassed = isStagePassedOrActive;
    }

    let actRaw: string | null = null;
    if (stage === 'cutting') actRaw = po.actualCuttingStart || getActualDateFromHistory(po, 'cutting');
    if (stage === 'sewing') actRaw = po.actualSewingStart || getActualDateFromHistory(po, 'sewing');
    if (stage === 'fg') actRaw = po.actualFGFinishDate || getActualDateFromHistory(po, 'fg');

    let actDateStr = actRaw ? actRaw.split('T')[0] : null;

    if (!actDateStr && (isActualTodayTable || isStagePassedOrActive)) {
      actDateStr = dateStr;
    }

    const stages = calculateStageDueDates(po.dueDate, offDays, ovtDays);
    const plannedDateRaw = stage === 'cutting' 
      ? (po.cuttingDueDate || stages.cuttingDueDate)
      : stage === 'sewing'
      ? (po.sewingDueDate || stages.sewingDueDate)
      : (po.dueDate);
    
    const plannedDateStr = plannedDateRaw ? plannedDateRaw.split('T')[0] : '';
    const formattedPlannedDate = plannedDateStr ? formatDateMonth(plannedDateStr) : '-';
    const formattedActualDate = actDateStr ? formatDateMonth(actDateStr) : null;

    if (actDateStr) {
      if (plannedDateStr && actDateStr < plannedDateStr) {
        return {
          label: isActualTodayTable ? 'EARLY' : `Early (${formatDateMonth(actDateStr)})`,
          plannedDate: formattedPlannedDate,
          actualDate: formattedActualDate,
          color: 'bg-purple-50 text-purple-700 border-purple-200'
        };
      } else if (plannedDateStr && actDateStr > plannedDateStr) {
        return {
          label: isActualTodayTable ? 'LATE' : `Late (${formatDateMonth(actDateStr)})`,
          plannedDate: formattedPlannedDate,
          actualDate: formattedActualDate,
          color: 'bg-rose-50 text-rose-700 border-rose-200'
        };
      } else {
        return {
          label: isActualTodayTable ? 'ON TIME' : 'On Time',
          plannedDate: formattedPlannedDate,
          actualDate: formattedActualDate,
          color: 'bg-emerald-50 text-emerald-700 border-emerald-200'
        };
      }
    }

    if (isStagePassed) {
      return {
        label: 'Early',
        plannedDate: formattedPlannedDate,
        actualDate: formattedActualDate,
        color: 'bg-purple-50 text-purple-700 border-purple-200'
      };
    }

    if (isStagePassedOrActive) {
      return {
        label: 'On Time',
        plannedDate: formattedPlannedDate,
        actualDate: formattedActualDate,
        color: 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
    }

    // If stage not started or completed yet, check planned date vs report date
    if (plannedDateStr && plannedDateStr <= dateStr) {
      return {
        label: 'Late',
        plannedDate: formattedPlannedDate,
        actualDate: formattedActualDate,
        color: 'bg-rose-50 text-rose-700 border-rose-200'
      };
    }

    return {
      label: 'On Time',
      plannedDate: formattedPlannedDate,
      actualDate: formattedActualDate,
      color: 'bg-emerald-50 text-emerald-700 border-emerald-200'
    };
  };

  // Target Table Score Calculations (Strict vs Acceptable)
  const targetTableStatusItems = [
    ...dailyAnalysis.plannedCutting.map(po => getItemStatusInfo(po, 'cutting', selectedDateStr)),
    ...dailyAnalysis.plannedSewing.map(po => getItemStatusInfo(po, 'sewing', selectedDateStr)),
    ...dailyAnalysis.plannedFG.map(po => getItemStatusInfo(po, 'fg', selectedDateStr)),
  ];

  const totalTargetTableItems = targetTableStatusItems.length;

  const strictScoreCount = targetTableStatusItems.filter(item => 
    item.label === 'On Time' || item.label.startsWith('On Time')
  ).length;

  const acceptableScoreCount = targetTableStatusItems.filter(item => 
    item.label.includes('On Time') || item.label.includes('Early')
  ).length;

  const strictScorePct = totalTargetTableItems > 0 
    ? Math.round((strictScoreCount / totalTargetTableItems) * 100) 
    : 0;

  const acceptableScorePct = totalTargetTableItems > 0 
    ? Math.round((acceptableScoreCount / totalTargetTableItems) * 100) 
    : 0;

  // Color grading helper for achievement score (100% Green -> 0% Red)
  const getScoreColorTheme = (pct: number) => {
    if (pct >= 100) {
      return {
        cardBg: 'bg-emerald-50/80 border-emerald-300',
        titleText: 'text-emerald-900',
        numText: 'text-emerald-950',
        pctText: 'text-emerald-600',
        subText: 'text-emerald-700',
      };
    }
    if (pct >= 75) {
      return {
        cardBg: 'bg-teal-50/80 border-teal-300',
        titleText: 'text-teal-900',
        numText: 'text-teal-950',
        pctText: 'text-teal-600',
        subText: 'text-teal-700',
      };
    }
    if (pct >= 50) {
      return {
        cardBg: 'bg-amber-50/80 border-amber-300',
        titleText: 'text-amber-900',
        numText: 'text-amber-950',
        pctText: 'text-amber-600',
        subText: 'text-amber-700',
      };
    }
    return {
      cardBg: 'bg-rose-50/80 border-rose-300',
      titleText: 'text-rose-900',
      numText: 'text-rose-950',
      pctText: 'text-rose-600',
      subText: 'text-rose-700',
    };
  };

  const strictTheme = getScoreColorTheme(strictScorePct);
  const acceptableTheme = getScoreColorTheme(acceptableScorePct);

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
      link.download = `Daily_Report_${selectedDateStr}_${activeBoardName.replace(/[^a-z0-9]+/gi, '_')}.jpg`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Error exporting JPG:', err);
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

      const pdfWidth = 210; // A4 size in mm
      const pdfHeight = (captureHeight * pdfWidth) / captureWidth;

      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
      pdf.save(`Daily_Report_${selectedDateStr}_${activeBoardName.replace(/[^a-z0-9]+/gi, '_')}.pdf`);
    } catch (err) {
      console.error('Error exporting PDF:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // Theme styling
  const themeStyles = {
    emerald: {
      headerBg: 'bg-emerald-900 text-white',
      badgeBg: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      accentColor: 'text-emerald-700',
      cardBorder: 'border-slate-200'
    },
    slate: {
      headerBg: 'bg-slate-900 text-white',
      badgeBg: 'bg-slate-100 text-slate-800 border-slate-200',
      accentColor: 'text-slate-800',
      cardBorder: 'border-slate-200'
    },
    navy: {
      headerBg: 'bg-indigo-950 text-white',
      badgeBg: 'bg-indigo-100 text-indigo-800 border-indigo-200',
      accentColor: 'text-indigo-800',
      cardBorder: 'border-slate-200'
    }
  }[reportTheme];

  return (
    <div
      className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center z-50 p-2 md:p-4 animate-fade-in print:p-0 print:bg-white print:static print:inset-auto"
      onClick={onClose}
    >
      <div
        className="bg-slate-100 rounded-3xl w-full max-w-5xl h-[95vh] max-h-[95vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden print:h-auto print:max-h-none print:max-w-none print:shadow-none print:border-none print:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Top Control Bar (Hidden on Print & Captured Export) */}
        <div className="bg-slate-900 text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 shrink-0 print:hidden">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl border border-emerald-500/30">
              <FileText size={18} />
            </div>
            <div>
              <h2 className="text-sm font-black tracking-wide uppercase flex items-center gap-2">
                Daily Operations Executive Report
                <span className="px-2 py-0.5 bg-emerald-500 text-slate-950 text-[9px] rounded-full font-black uppercase tracking-widest">
                  1-Page PDF/JPG
                </span>
              </h2>
              <p className="text-[10.5px] text-slate-400 font-medium">
                Single-sheet daily executive summary with Plan vs Actual verdict & production metrics
              </p>
            </div>
          </div>

          {/* Date Selector Controls */}
          <div className="flex items-center space-x-2 bg-slate-800/80 p-1 rounded-xl border border-slate-700">
            <button
              onClick={handlePrevDay}
              className="p-1.5 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg transition-colors cursor-pointer"
              title="Previous Day"
            >
              <ChevronLeft size={16} />
            </button>

            <div className="flex items-center space-x-1.5 px-2">
              <Calendar size={14} className="text-emerald-400" />
              <input
                type="date"
                value={selectedDateStr}
                onChange={(e) => setSelectedDateStr(e.target.value)}
                className="bg-slate-900 text-white font-bold text-xs px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <button
              onClick={handleNextDay}
              className="p-1.5 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg transition-colors cursor-pointer"
              title="Next Day"
            >
              <ChevronRight size={16} />
            </button>

            <button
              onClick={handleTodayClick}
              className={`px-2.5 py-1 text-[11px] font-extrabold rounded-lg transition-colors cursor-pointer ${
                selectedDateStr === todayStr
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
              }`}
            >
              Today
            </button>
          </div>

          {/* Export Action Buttons */}
          <div className="flex items-center space-x-2">
            <button
              onClick={handleExportJpg}
              disabled={isExporting}
              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl transition-all shadow-sm flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download size={14} />
              <span>{isExporting && exportType === 'JPG' ? 'Rendering...' : 'Export JPG'}</span>
            </button>

            <button
              onClick={handleExportPdf}
              disabled={isExporting}
              className="px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl transition-all shadow-sm flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download size={14} />
              <span>{isExporting && exportType === 'PDF' ? 'Generating PDF...' : 'Export PDF'}</span>
            </button>

            <button
              onClick={handlePrint}
              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl border border-slate-700 transition-colors cursor-pointer"
              title="Print Report"
            >
              <Printer size={16} />
            </button>

            <button
              onClick={onClose}
              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-xl border border-slate-700 transition-colors cursor-pointer ml-1"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable View Container */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-5 md:p-6 bg-slate-200/60 flex flex-col items-center print:p-0 print:overflow-visible print:bg-white">
          
          {/* CAPTURE DOCUMENT CONTAINER (Fits content dynamically & cleanly for export) */}
          <div 
            ref={reportRef}
            className="bg-white text-slate-900 rounded-2xl border border-slate-300 shadow-xl p-4 sm:p-5 md:p-6 w-full max-w-4xl space-y-4 shrink-0 box-border print:shadow-none print:border-none print:p-0"
          >
            
            {/* 1. DOCUMENT HEADER */}
            <div className={`rounded-2xl p-4 sm:p-5 ${themeStyles.headerBg} flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-md max-w-full overflow-hidden`}>
              <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                {/* Logo Badge */}
                <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white p-1 border border-white/20 flex items-center justify-center shrink-0 shadow-xs">
                  <img 
                    src={APP_LOGO} 
                    alt="Logo" 
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center space-x-2">
                    <span className="font-black text-[10px] sm:text-xs tracking-wider uppercase opacity-80 truncate block">
                      {activeBoardName} • FACTORY PRODUCTION DEPT
                    </span>
                  </div>
                  <h1 className="text-base sm:text-lg md:text-xl font-black tracking-tight uppercase leading-snug break-words">
                    DAILY PRODUCTION PLAN VS ACTUAL REPORT
                  </h1>
                  <p className="text-[11px] sm:text-xs font-medium text-slate-300">
                    Laporan Harian Status & Realisasi Produksi
                  </p>
                </div>
              </div>

              <div className="bg-white/10 backdrop-blur-md rounded-xl p-2.5 sm:p-3 border border-white/15 text-left sm:text-right shrink-0 w-full sm:w-auto">
                <div className="text-[10px] font-black uppercase tracking-widest opacity-70">LAPORAN TANGGAL</div>
                <div className="text-xs sm:text-sm font-black text-white mt-0.5">{formattedDateIndo}</div>
                <div className="mt-1 flex items-center sm:justify-end space-x-1.5 text-[9.5px]">
                  {isOffDay ? (
                    <span className="px-2 py-0.5 rounded-full bg-rose-500/80 text-white font-bold uppercase">
                      {holidayName || 'OFF DAY / LIBUR'}
                    </span>
                  ) : isOvertimeDay ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-bold uppercase">
                      CUTTING OVERTIME (IMPROVEMENT)
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-400 text-slate-950 font-bold uppercase">
                      REGULAR WORKDAY
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* 2. EXECUTIVE VERDICT HERO BANNER (ON PLAN VS OFF PLAN) */}
            {/* KEY METRICS GRID (STRICT & ACCEPTABLE SCORES WITH ACH COLOR GRADING) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className={`${strictTheme.cardBg} border rounded-xl p-3.5 shadow-2xs transition-colors duration-200`}>
                <span className={`text-[9.5px] font-black uppercase tracking-wider ${strictTheme.titleText} block`}>
                  STRICT SCORE (ON TIME ONLY)
                </span>
                <div className={`text-xl font-black ${strictTheme.numText} mt-1 flex items-baseline gap-1.5`}>
                  <span>{strictScoreCount} / {totalTargetTableItems}</span>
                  <span className={`text-xs font-extrabold ${strictTheme.pctText}`}>({strictScorePct}%)</span>
                </div>
                <span className={`text-[10px] font-medium ${strictTheme.subText} mt-0.5 block`}>
                  On-Time Target Stage
                </span>
              </div>

              <div className={`${acceptableTheme.cardBg} border rounded-xl p-3.5 shadow-2xs transition-colors duration-200`}>
                <span className={`text-[9.5px] font-black uppercase tracking-wider ${acceptableTheme.titleText} block`}>
                  ACCEPTABLE SCORE (ON TIME & EARLY)
                </span>
                <div className={`text-xl font-black ${acceptableTheme.numText} mt-1 flex items-baseline gap-1.5`}>
                  <span>{acceptableScoreCount} / {totalTargetTableItems}</span>
                  <span className={`text-xs font-extrabold ${acceptableTheme.pctText}`}>({acceptableScorePct}%)</span>
                </div>
                <span className={`text-[10px] font-medium ${acceptableTheme.subText} mt-0.5 block`}>
                  On-Time + Early Target Stage
                </span>
              </div>
            </div>

            {/* 1. TODAY PLANNED MODEL */}
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
              <div className="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center space-x-2">
                  <FileText size={14} className="text-indigo-600" />
                  <span>1. Today Planned Model (Rencana Model Hari ini)</span>
                </h3>
                <span className="text-[9.5px] font-bold text-slate-500 uppercase">
                  TOTAL: {dailyAnalysis.totalPlannedStageTargets} TARGET STAGE
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse min-w-[550px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-extrabold uppercase text-[9.5px]">
                      <th className="py-2 px-3 border-r border-slate-200">Target Stage Today</th>
                      <th className="py-2 px-3 border-r border-slate-200">Line</th>
                      <th className="py-2 px-3 border-r border-slate-200">PO Number</th>
                      <th className="py-2 px-3 border-r border-slate-200">Model / Style</th>
                      <th className="py-2 px-3 border-r border-slate-200 text-center">Plan Date</th>
                      <th className="py-2 px-3 border-r border-slate-200 text-center">Actual Date</th>
                      <th className="py-2 px-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {/* CUTTING TARGETS */}
                    {dailyAnalysis.plannedCutting.map((po, idx) => {
                      const statusInfo = getItemStatusInfo(po, 'cutting', selectedDateStr);
                      return (
                        <tr key={`plan-cut-${po.id}-${idx}`} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 border-r border-slate-200 font-extrabold">
                            <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-300 text-[9.5px] inline-flex items-center gap-1">
                              ✂️ Cutting Stage
                            </span>
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-700">{po.line || 'Line 2'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-black text-indigo-900">{po.orderNumber}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-800">{po.styleCode || '-'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-semibold text-slate-700">{statusInfo.plannedDate}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-bold text-indigo-900">{statusInfo.actualDate || '-'}</td>
                          <td className="py-2 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-black inline-block uppercase tracking-tight ${statusInfo.color}`}>
                              {statusInfo.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}

                    {/* SEWING TARGETS */}
                    {dailyAnalysis.plannedSewing.map((po, idx) => {
                      const statusInfo = getItemStatusInfo(po, 'sewing', selectedDateStr);
                      return (
                        <tr key={`plan-sew-${po.id}-${idx}`} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 border-r border-slate-200 font-extrabold">
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[9.5px] inline-flex items-center gap-1">
                              🧵 Sewing Stage
                            </span>
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-700">{po.line || 'Line 2'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-black text-indigo-900">{po.orderNumber}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-800">{po.styleCode || '-'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-semibold text-slate-700">{statusInfo.plannedDate}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-bold text-indigo-900">{statusInfo.actualDate || '-'}</td>
                          <td className="py-2 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-black inline-block uppercase tracking-tight ${statusInfo.color}`}>
                              {statusInfo.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}

                    {/* FINISH GOOD TARGETS */}
                    {dailyAnalysis.plannedFG.map((po, idx) => {
                      const statusInfo = getItemStatusInfo(po, 'fg', selectedDateStr);
                      return (
                        <tr key={`plan-fg-${po.id}-${idx}`} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 border-r border-slate-200 font-extrabold">
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[9.5px] inline-flex items-center gap-1">
                              🏁 Finish Goods
                            </span>
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-700">{po.line || 'Line 2'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-black text-indigo-900">{po.orderNumber}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-800">{po.styleCode || '-'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-semibold text-slate-700">{statusInfo.plannedDate}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-bold text-indigo-900">{statusInfo.actualDate || '-'}</td>
                          <td className="py-2 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-black inline-block uppercase tracking-tight ${statusInfo.color}`}>
                              {statusInfo.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}

                    {dailyAnalysis.totalPlannedStageTargets === 0 && (
                      <tr>
                        <td colSpan={7} className="py-4 text-center text-slate-400 italic">
                          Tidak ada target planned item produksi yang dijadwalkan untuk hari ini.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. TODAY ACTUAL MODEL */}
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
              <div className="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center space-x-2">
                  <CheckCircle2 size={14} className="text-emerald-600" />
                  <span>2. Today Actual Model (Aktual Model Hari ini)</span>
                </h3>
                <span className="text-[9.5px] font-bold text-slate-500 uppercase">
                  TOTAL: {dailyAnalysis.totalActualStageTargets} AKTIVITAS AKTUAL
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse min-w-[550px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-extrabold uppercase text-[9.5px]">
                      <th className="py-2 px-3 border-r border-slate-200">Actual Stage Today</th>
                      <th className="py-2 px-3 border-r border-slate-200">Line</th>
                      <th className="py-2 px-3 border-r border-slate-200">PO Number</th>
                      <th className="py-2 px-3 border-r border-slate-200">Model / Style</th>
                      <th className="py-2 px-3 border-r border-slate-200 text-center">Plan Date</th>
                      <th className="py-2 px-3 border-r border-slate-200 text-center">Actual Date</th>
                      <th className="py-2 px-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {/* CUTTING ACTUALS */}
                    {dailyAnalysis.actualCutting.map((po, idx) => {
                      const statusInfo = getItemStatusInfo(po, 'cutting', selectedDateStr, true);
                      return (
                        <tr key={`act-cut-${po.id}-${idx}`} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 border-r border-slate-200 font-extrabold">
                            <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-300 text-[9.5px] inline-flex items-center gap-1">
                              ✂️ Cutting Stage
                            </span>
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-700">{po.line || 'Line 2'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-black text-indigo-900">{po.orderNumber}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-800">{po.styleCode || '-'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-semibold text-slate-700">{statusInfo.plannedDate}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-bold text-indigo-900">{statusInfo.actualDate || '-'}</td>
                          <td className="py-2 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-black inline-block uppercase tracking-tight ${statusInfo.color}`}>
                              {statusInfo.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}

                    {/* SEWING ACTUALS */}
                    {dailyAnalysis.actualSewing.map((po, idx) => {
                      const statusInfo = getItemStatusInfo(po, 'sewing', selectedDateStr, true);
                      return (
                        <tr key={`act-sew-${po.id}-${idx}`} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 border-r border-slate-200 font-extrabold">
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[9.5px] inline-flex items-center gap-1">
                              🧵 Sewing Stage
                            </span>
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-700">{po.line || 'Line 2'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-black text-indigo-900">{po.orderNumber}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-800">{po.styleCode || '-'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-semibold text-slate-700">{statusInfo.plannedDate}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-bold text-indigo-900">{statusInfo.actualDate || '-'}</td>
                          <td className="py-2 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-black inline-block uppercase tracking-tight ${statusInfo.color}`}>
                              {statusInfo.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}

                    {/* FINISH GOOD ACTUALS */}
                    {dailyAnalysis.actualFG.map((po, idx) => {
                      const statusInfo = getItemStatusInfo(po, 'fg', selectedDateStr, true);
                      return (
                        <tr key={`act-fg-${po.id}-${idx}`} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 border-r border-slate-200 font-extrabold">
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[9.5px] inline-flex items-center gap-1">
                              🏁 Finish Goods
                            </span>
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-700">{po.line || 'Line 2'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-black text-indigo-900">{po.orderNumber}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-800">{po.styleCode || '-'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-semibold text-slate-700">{statusInfo.plannedDate}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-center font-bold text-indigo-900">{statusInfo.actualDate || '-'}</td>
                          <td className="py-2 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-black inline-block uppercase tracking-tight ${statusInfo.color}`}>
                              {statusInfo.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}

                    {dailyAnalysis.totalActualStageTargets === 0 && (
                      <tr>
                        <td colSpan={7} className="py-4 text-center text-slate-400 italic">
                          Tidak ada realisasi aktivitas produksi yang tercatat untuk hari ini.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 3. CURRENT MODEL STATUS */}
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
              <div className="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center space-x-2">
                  <TrendingUp size={14} className="text-emerald-600" />
                  <span>3. Current Model Status (Status Model Saat ini)</span>
                </h3>
                <span className="text-[9.5px] font-bold text-slate-500 uppercase">CUTTING &amp; SEWING • LINE 1, 2 &amp; 3</span>
              </div>

              <div className="bg-white divide-y divide-slate-200">
                {/* --- CUTTING STAGE PROCESS --- */}
                <div className="p-3.5 bg-slate-50/50">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="px-2.5 py-1 rounded-md bg-sky-100 text-sky-900 border border-sky-300 font-black text-xs inline-flex items-center gap-1.5 uppercase tracking-wide">
                      ✂️ CUTTING PROCESS
                    </span>
                    <span className="text-[10px] text-slate-500 font-bold">
                      Total: {dailyAnalysis.cuttingLine1.length + dailyAnalysis.cuttingLine2.length + dailyAnalysis.cuttingLine3.length} PO
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {/* LINE 1 CUTTING */}
                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                        <span className="font-extrabold text-[10.5px] text-slate-900 uppercase tracking-wide bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                          LINE 1
                        </span>
                        <span className="text-[9.5px] font-bold text-slate-500">
                          {dailyAnalysis.cuttingLine1.length} PO
                        </span>
                      </div>

                      {dailyAnalysis.cuttingLine1.length === 0 ? (
                        <div className="text-[10.5px] text-slate-400 italic py-1">Tidak ada PO cutting di Line 1</div>
                      ) : (
                        <div className="space-y-1.5">
                          {dailyAnalysis.cuttingLine1.map((po, idx) => {
                            const info = getPOStageStatusInfo(po, 'cutting', selectedDateStr);
                            return (
                              <div key={`cut-l1-${po.id}-${idx}`} className="flex items-center justify-between p-2 rounded-md bg-slate-50 border border-slate-200/80 text-xs">
                                <div className="space-y-0.5">
                                  <div className="font-black text-indigo-900 flex items-center gap-1.5">
                                    <span>PO: {po.orderNumber}</span>
                                    {po.styleCode && <span className="text-[10px] text-slate-500 font-medium">({po.styleCode})</span>}
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5 flex-wrap">
                                    <span>Plan: <strong className="text-slate-700">{info.plannedDate}</strong></span>
                                    <span className="text-slate-300">•</span>
                                    <span>Act: <strong className={info.actualDate ? 'text-indigo-900 font-bold' : 'text-slate-400 font-normal'}>{info.actualDate || '-'}</strong></span>
                                  </div>
                                </div>
                                <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold uppercase tracking-tight ${info.color}`}>
                                  {info.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* LINE 2 CUTTING */}
                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                        <span className="font-extrabold text-[10.5px] text-slate-900 uppercase tracking-wide bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                          LINE 2
                        </span>
                        <span className="text-[9.5px] font-bold text-slate-500">
                          {dailyAnalysis.cuttingLine2.length} PO
                        </span>
                      </div>

                      {dailyAnalysis.cuttingLine2.length === 0 ? (
                        <div className="text-[10.5px] text-slate-400 italic py-1">Tidak ada PO cutting di Line 2</div>
                      ) : (
                        <div className="space-y-1.5">
                          {dailyAnalysis.cuttingLine2.map((po, idx) => {
                            const info = getPOStageStatusInfo(po, 'cutting', selectedDateStr);
                            return (
                              <div key={`cut-l2-${po.id}-${idx}`} className="flex items-center justify-between p-2 rounded-md bg-slate-50 border border-slate-200/80 text-xs">
                                <div className="space-y-0.5">
                                  <div className="font-black text-indigo-900 flex items-center gap-1.5">
                                    <span>PO: {po.orderNumber}</span>
                                    {po.styleCode && <span className="text-[10px] text-slate-500 font-medium">({po.styleCode})</span>}
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5 flex-wrap">
                                    <span>Plan: <strong className="text-slate-700">{info.plannedDate}</strong></span>
                                    <span className="text-slate-300">•</span>
                                    <span>Act: <strong className={info.actualDate ? 'text-indigo-900 font-bold' : 'text-slate-400 font-normal'}>{info.actualDate || '-'}</strong></span>
                                  </div>
                                </div>
                                <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold uppercase tracking-tight ${info.color}`}>
                                  {info.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* LINE 3 CUTTING */}
                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                        <span className="font-extrabold text-[10.5px] text-slate-900 uppercase tracking-wide bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                          LINE 3
                        </span>
                        <span className="text-[9.5px] font-bold text-slate-500">
                          {dailyAnalysis.cuttingLine3.length} PO
                        </span>
                      </div>

                      {dailyAnalysis.cuttingLine3.length === 0 ? (
                        <div className="text-[10.5px] text-slate-400 italic py-1">Tidak ada PO cutting di Line 3</div>
                      ) : (
                        <div className="space-y-1.5">
                          {dailyAnalysis.cuttingLine3.map((po, idx) => {
                            const info = getPOStageStatusInfo(po, 'cutting', selectedDateStr);
                            return (
                              <div key={`cut-l3-${po.id}-${idx}`} className="flex items-center justify-between p-2 rounded-md bg-slate-50 border border-slate-200/80 text-xs">
                                <div className="space-y-0.5">
                                  <div className="font-black text-indigo-900 flex items-center gap-1.5">
                                    <span>PO: {po.orderNumber}</span>
                                    {po.styleCode && <span className="text-[10px] text-slate-500 font-medium">({po.styleCode})</span>}
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5 flex-wrap">
                                    <span>Plan: <strong className="text-slate-700">{info.plannedDate}</strong></span>
                                    <span className="text-slate-300">•</span>
                                    <span>Act: <strong className={info.actualDate ? 'text-indigo-900 font-bold' : 'text-slate-400 font-normal'}>{info.actualDate || '-'}</strong></span>
                                  </div>
                                </div>
                                <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold uppercase tracking-tight ${info.color}`}>
                                  {info.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* --- SEWING STAGE PROCESS --- */}
                <div className="p-3.5 bg-slate-50/50">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 border border-amber-300 font-black text-xs inline-flex items-center gap-1.5 uppercase tracking-wide">
                      🧵 SEWING PROCESS
                    </span>
                    <span className="text-[10px] text-slate-500 font-bold">
                      Total: {dailyAnalysis.sewingLine1.length + dailyAnalysis.sewingLine2.length + dailyAnalysis.sewingLine3.length} PO
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {/* LINE 1 SEWING */}
                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                        <span className="font-extrabold text-[10.5px] text-slate-900 uppercase tracking-wide bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                          LINE 1
                        </span>
                        <span className="text-[9.5px] font-bold text-slate-500">
                          {dailyAnalysis.sewingLine1.length} PO
                        </span>
                      </div>

                      {dailyAnalysis.sewingLine1.length === 0 ? (
                        <div className="text-[10.5px] text-slate-400 italic py-1">Tidak ada PO sewing di Line 1</div>
                      ) : (
                        <div className="space-y-1.5">
                          {dailyAnalysis.sewingLine1.map((po, idx) => {
                            const info = getPOStageStatusInfo(po, 'sewing', selectedDateStr);
                            return (
                              <div key={`sew-l1-${po.id}-${idx}`} className="flex items-center justify-between p-2 rounded-md bg-slate-50 border border-slate-200/80 text-xs">
                                <div className="space-y-0.5">
                                  <div className="font-black text-indigo-900 flex items-center gap-1.5">
                                    <span>PO: {po.orderNumber}</span>
                                    {po.styleCode && <span className="text-[10px] text-slate-500 font-medium">({po.styleCode})</span>}
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5 flex-wrap">
                                    <span>Plan: <strong className="text-slate-700">{info.plannedDate}</strong></span>
                                    <span className="text-slate-300">•</span>
                                    <span>Act: <strong className={info.actualDate ? 'text-indigo-900 font-bold' : 'text-slate-400 font-normal'}>{info.actualDate || '-'}</strong></span>
                                  </div>
                                </div>
                                <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold uppercase tracking-tight ${info.color}`}>
                                  {info.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* LINE 2 SEWING */}
                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                        <span className="font-extrabold text-[10.5px] text-slate-900 uppercase tracking-wide bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                          LINE 2
                        </span>
                        <span className="text-[9.5px] font-bold text-slate-500">
                          {dailyAnalysis.sewingLine2.length} PO
                        </span>
                      </div>

                      {dailyAnalysis.sewingLine2.length === 0 ? (
                        <div className="text-[10.5px] text-slate-400 italic py-1">Tidak ada PO sewing di Line 2</div>
                      ) : (
                        <div className="space-y-1.5">
                          {dailyAnalysis.sewingLine2.map((po, idx) => {
                            const info = getPOStageStatusInfo(po, 'sewing', selectedDateStr);
                            return (
                              <div key={`sew-l2-${po.id}-${idx}`} className="flex items-center justify-between p-2 rounded-md bg-slate-50 border border-slate-200/80 text-xs">
                                <div className="space-y-0.5">
                                  <div className="font-black text-indigo-900 flex items-center gap-1.5">
                                    <span>PO: {po.orderNumber}</span>
                                    {po.styleCode && <span className="text-[10px] text-slate-500 font-medium">({po.styleCode})</span>}
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5 flex-wrap">
                                    <span>Plan: <strong className="text-slate-700">{info.plannedDate}</strong></span>
                                    <span className="text-slate-300">•</span>
                                    <span>Act: <strong className={info.actualDate ? 'text-indigo-900 font-bold' : 'text-slate-400 font-normal'}>{info.actualDate || '-'}</strong></span>
                                  </div>
                                </div>
                                <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold uppercase tracking-tight ${info.color}`}>
                                  {info.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* LINE 3 SEWING */}
                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                        <span className="font-extrabold text-[10.5px] text-slate-900 uppercase tracking-wide bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                          LINE 3
                        </span>
                        <span className="text-[9.5px] font-bold text-slate-500">
                          {dailyAnalysis.sewingLine3.length} PO
                        </span>
                      </div>

                      {dailyAnalysis.sewingLine3.length === 0 ? (
                        <div className="text-[10.5px] text-slate-400 italic py-1">Tidak ada PO sewing di Line 3</div>
                      ) : (
                        <div className="space-y-1.5">
                          {dailyAnalysis.sewingLine3.map((po, idx) => {
                            const info = getPOStageStatusInfo(po, 'sewing', selectedDateStr);
                            return (
                              <div key={`sew-l3-${po.id}-${idx}`} className="flex items-center justify-between p-2 rounded-md bg-slate-50 border border-slate-200/80 text-xs">
                                <div className="space-y-0.5">
                                  <div className="font-black text-indigo-900 flex items-center gap-1.5">
                                    <span>PO: {po.orderNumber}</span>
                                    {po.styleCode && <span className="text-[10px] text-slate-500 font-medium">({po.styleCode})</span>}
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5 flex-wrap">
                                    <span>Plan: <strong className="text-slate-700">{info.plannedDate}</strong></span>
                                    <span className="text-slate-300">•</span>
                                    <span>Act: <strong className={info.actualDate ? 'text-indigo-900 font-bold' : 'text-slate-400 font-normal'}>{info.actualDate || '-'}</strong></span>
                                  </div>
                                </div>
                                <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold uppercase tracking-tight ${info.color}`}>
                                  {info.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>







            {/* 8. FOOTER DOCUMENT STAMP (CREATED BY PPIC - NO SIGNATURE BOX) */}
            <div className="pt-4 border-t border-slate-200 flex flex-col md:flex-row items-center justify-between gap-2 text-slate-600 text-[10.5px]">
              <div className="flex items-center space-x-2">
                <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
                <div>
                  <span className="font-extrabold text-slate-900">REPORT CREATED BY PPIC</span>
                  <span className="text-slate-500 ml-1.5">(Production Planning & Inventory Control)</span>
                </div>
              </div>

              <div className="text-right text-[10px] text-slate-500">
                <span>Generated on {new Date().toLocaleString('id-ID')} • Board: {activeBoardName}</span>
              </div>
            </div>

          </div>

        </div>

      </div>
    </div>
  );
}
