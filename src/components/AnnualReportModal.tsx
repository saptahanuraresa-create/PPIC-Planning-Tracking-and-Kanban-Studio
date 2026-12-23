import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  X, Download, FileText, Image, Check, 
  Calendar, Layers, Activity, TrendingUp, Award,
  CheckCircle2, Printer, BarChart3, ShieldCheck, Clock, AlertTriangle
} from 'lucide-react';
import { ProductionOrder, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import { LanguageMode } from '../utils/codex';
import { parseLocalDate, formatLocalDate, getActualDateFromHistory, isCantDeliver, isDeliveredNextMonth } from '../utils/dateHelper';
import { isCmtOrder } from '../utils/modelHelper';
import * as XLSX from 'xlsx';
import { toUpperCase } from '../utils/textHelper';
import { toJpeg, toPng } from 'html-to-image';
import jsPDF from 'jspdf';
import { APP_LOGO as farrasiLogo } from '../constants/logo';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface AnnualReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: ProductionOrder[];
  offDays?: string[];
  ovtDays?: string[];
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  langMode?: LanguageMode;
}

type ReportTheme = 'navy' | 'emerald' | 'slate';

export default function AnnualReportModal({
  isOpen,
  onClose,
  orders,
  modelLeadTimes,
  modelCatalogue,
  langMode: langModeProp
}: AnnualReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);

  const [lang, setLang] = useState<LanguageMode>(langModeProp || 'id');

  useEffect(() => {
    if (langModeProp) {
      setLang(langModeProp);
    }
  }, [langModeProp]);

  // Available Years extracted from data
  const availableYears = useMemo(() => {
    const yearsSet = new Set<string>();
    orders.forEach(o => {
      const d = o.dueDate || o.startDate || o.actualFGFinishDate;
      if (d && d.length >= 4) {
        const y = d.substring(0, 4);
        if (/^\d{4}$/.test(y)) {
          yearsSet.add(y);
        }
      }
    });
    if (!yearsSet.has('2026')) yearsSet.add('2026');
    return Array.from(yearsSet).sort();
  }, [orders]);

  const [selectedYear, setSelectedYear] = useState<string>(() => {
    const currentY = new Date().getFullYear().toString();
    return availableYears.includes(currentY) ? currentY : (availableYears[availableYears.length - 1] || '2026');
  });

  const [reportTheme, setReportTheme] = useState<ReportTheme>('navy');
  const [reportTitle, setReportTitle] = useState<string>('Laporan Tahunan Akurasi Jadwal & Ketepatan Waktu Produksi');
  const [reportSubtitle, setReportSubtitle] = useState<string>('Annual Schedule Accuracy & Milestone Deadline Compliance Audit');
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isCustomizingTitle, setIsCustomizingTitle] = useState<boolean>(false);

  // Filter orders for selected year
  const yearOrders = useMemo(() => {
    return orders.filter(o => {
      const yDate = o.dueDate || o.startDate || '';
      return yDate.startsWith(selectedYear);
    });
  }, [orders, selectedYear]);

  // Overall Annual Metrics (Focused on Schedule Accuracy aligned with Analysis Report)
  const annualMetrics = useMemo(() => {
    const totalOrders = yearOrders.length;
    const todayStr = formatLocalDate(new Date());

    let cuttingTotal = 0;
    let cuttingOnTimeCount = 0;
    let sewingOnTimeCount = 0;
    let fgOnTimeCount = 0;
    let delayedOrdersCount = 0;

    let totalLeadMs = 0;
    let leadCount = 0;

    yearOrders.forEach(o => {
      const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);

      // 1. Cutting Schedule Accuracy (On-time or early; skip pure CMT buyer-cut orders)
      if (!isCmt) {
        cuttingTotal++;
        const actualCutting = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
        const cutTarget = o.cuttingDueDate || o.startDate;
        if (actualCutting) {
          if (actualCutting <= cutTarget) cuttingOnTimeCount++;
        } else if (cutTarget && todayStr <= cutTarget) {
          cuttingOnTimeCount++;
        }
      }

      // 2. Sewing Schedule Accuracy (On-time or early)
      const actualSewing = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
      const sewTarget = o.sewingDueDate || o.dueDate;
      if (actualSewing) {
        if (actualSewing <= sewTarget) sewingOnTimeCount++;
      } else if (sewTarget && todayStr <= sewTarget) {
        sewingOnTimeCount++;
      }

      // 3. FG Delivery Schedule Accuracy (Aligned with Analysis Report Acceptable Standard)
      // Exclude "Can't Deliver" / moved next month orders from lot failures
      if (isCantDeliver(o) || o.isMissed || o.isDeliveredNextMonth) {
        // Handled as excluded or special status
        return;
      }

      const planDate = o.dueDate ? o.dueDate.split('T')[0] : undefined;
      const actualFGDate = o.actualFGFinishDate ? o.actualFGFinishDate.split('T')[0] : getActualDateFromHistory(o, 'fg');

      if (planDate) {
        if (actualFGDate) {
          if (actualFGDate <= planDate) {
            fgOnTimeCount++;
          } else {
            delayedOrdersCount++;
          }
        } else {
          if (planDate < todayStr) {
            delayedOrdersCount++;
          } else {
            // Still in progress within due window -> on-track / on-time
            fgOnTimeCount++;
          }
        }
      } else if (actualFGDate) {
        fgOnTimeCount++;
      }

      // Cycle lead time calculation for FG items
      const isFG = o.status === 'Finish Good';
      if (isFG && o.startDate) {
        const startMs = parseLocalDate(o.startDate).getTime();
        const finishStr = actualFGDate || o.dueDate;
        const finishMs = parseLocalDate(finishStr).getTime();
        if (finishMs >= startMs) {
          totalLeadMs += (finishMs - startMs);
          leadCount++;
        }
      }
    });

    const cuttingAccuracyRate = cuttingTotal > 0 ? (cuttingOnTimeCount / cuttingTotal) * 100 : 0;
    const sewingAccuracyRate = totalOrders > 0 ? (sewingOnTimeCount / totalOrders) * 100 : 0;
    const fgAccuracyRate = totalOrders > 0 ? (fgOnTimeCount / totalOrders) * 100 : 0;

    // Overall Average Schedule Compliance (average over active stages)
    const activeStagesSum = (cuttingTotal > 0 ? cuttingAccuracyRate : 0) + sewingAccuracyRate + fgAccuracyRate;
    const activeStagesDivisor = cuttingTotal > 0 ? 3 : 2;
    const overallAccuracyRate = totalOrders > 0 
      ? Math.round(activeStagesSum / activeStagesDivisor) 
      : 0;

    const avgCycleDays = leadCount > 0 ? Math.round((totalLeadMs / leadCount) / (1000 * 60 * 60 * 24)) : 0;

    return {
      totalOrders,
      cuttingTotal,
      cuttingOnTimeCount,
      cuttingAccuracyRate,
      sewingOnTimeCount,
      sewingAccuracyRate,
      fgOnTimeCount,
      fgAccuracyRate,
      delayedOrdersCount,
      overallAccuracyRate,
      avgCycleDays
    };
  }, [yearOrders, modelLeadTimes, modelCatalogue]);

  // Monthly Breakdown (Jan - Dec) focused on Schedule Accuracy
  const monthlyData = useMemo(() => {
    const months = [
      { num: '01', nameId: 'Januari', nameEn: 'January' },
      { num: '02', nameId: 'Februari', nameEn: 'February' },
      { num: '03', nameId: 'Maret', nameEn: 'March' },
      { num: '04', nameId: 'April', nameEn: 'April' },
      { num: '05', nameId: 'Mei', nameEn: 'May' },
      { num: '06', nameId: 'Juni', nameEn: 'June' },
      { num: '07', nameId: 'Juli', nameEn: 'July' },
      { num: '08', nameId: 'Agustus', nameEn: 'August' },
      { num: '09', nameId: 'September', nameEn: 'September' },
      { num: '10', nameId: 'Oktober', nameEn: 'October' },
      { num: '11', nameId: 'November', nameEn: 'November' },
      { num: '12', nameId: 'Desember', nameEn: 'December' },
    ];

    const todayStr = formatLocalDate(new Date());

    return months.map(m => {
      const monthPrefix = `${selectedYear}-${m.num}`;
      const monthOrders = yearOrders.filter(o => (o.dueDate || o.startDate || '').startsWith(monthPrefix));
      
      let cuttingTotal = 0;
      let cutOnTime = 0;
      let sewOnTime = 0;
      let fgOnTime = 0;
      let lateCount = 0;

      monthOrders.forEach(o => {
        const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);

        // Cutting (skip pure CMT buyer-cut orders)
        if (!isCmt) {
          cuttingTotal++;
          const actualCut = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
          const cutDue = o.cuttingDueDate || o.startDate;
          if ((actualCut && actualCut <= cutDue) || (!actualCut && cutDue && todayStr <= cutDue)) {
            cutOnTime++;
          }
        }

        // Sewing
        const actualSew = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
        const sewDue = o.sewingDueDate || o.dueDate;
        if ((actualSew && actualSew <= sewDue) || (!actualSew && sewDue && todayStr <= sewDue)) {
          sewOnTime++;
        }

        // FG (Aligned with Analysis Report Acceptable Standard)
        if (isCantDeliver(o) || o.isMissed || o.isDeliveredNextMonth) {
          return;
        }

        const planDate = o.dueDate ? o.dueDate.split('T')[0] : undefined;
        const actualFG = o.actualFGFinishDate ? o.actualFGFinishDate.split('T')[0] : getActualDateFromHistory(o, 'fg');

        if (planDate) {
          if (actualFG) {
            if (actualFG <= planDate) {
              fgOnTime++;
            } else {
              lateCount++;
            }
          } else {
            if (planDate < todayStr) {
              lateCount++;
            } else {
              fgOnTime++;
            }
          }
        } else if (actualFG) {
          fgOnTime++;
        }
      });

      const totalM = monthOrders.length;
      const cuttingPct = cuttingTotal > 0 ? Math.round((cutOnTime / cuttingTotal) * 100) : 0;
      const sewingPct = totalM > 0 ? Math.round((sewOnTime / totalM) * 100) : 0;
      const fgPct = totalM > 0 ? Math.round((fgOnTime / totalM) * 100) : 0;
      const activeStageDivisor = cuttingTotal > 0 ? 3 : 2;
      const activeStageSum = (cuttingTotal > 0 ? cuttingPct : 0) + sewingPct + fgPct;
      const overallPct = totalM > 0 ? Math.round(activeStageSum / activeStageDivisor) : 0;

      return {
        monthKey: monthPrefix,
        name: lang === 'id' ? m.nameId : m.nameEn,
        orderCount: totalM,
        cuttingTotal,
        cutOnTime,
        cuttingPct,
        sewOnTime,
        sewingPct,
        fgOnTime,
        fgPct,
        lateCount,
        overallPct
      };
    });
  }, [yearOrders, selectedYear, lang, modelLeadTimes, modelCatalogue]);

  // Production Line Schedule Compliance (Line 1, Line 2 & Line 3)
  const lineMetrics = useMemo(() => {
    const lines = ['Line 1', 'Line 2', 'Line 3'];
    const todayStr = formatLocalDate(new Date());

    return lines.map(lineName => {
      const lOrders = yearOrders.filter(o => (o.line || 'Line 2') === lineName);
      const totalM = lOrders.length;

      let cuttingTotal = 0;
      let cutOnTime = 0;
      let sewOnTime = 0;
      let fgOnTime = 0;
      let lateCount = 0;

      lOrders.forEach(o => {
        const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);

        // Cutting (skip pure CMT buyer-cut orders)
        if (!isCmt) {
          cuttingTotal++;
          const actualCut = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
          const cutDue = o.cuttingDueDate || o.startDate;
          if ((actualCut && actualCut <= cutDue) || (!actualCut && cutDue && todayStr <= cutDue)) {
            cutOnTime++;
          }
        }

        // Sewing
        const actualSew = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
        const sewDue = o.sewingDueDate || o.dueDate;
        if ((actualSew && actualSew <= sewDue) || (!actualSew && sewDue && todayStr <= sewDue)) {
          sewOnTime++;
        }

        // FG (Aligned with Analysis Report Acceptable Standard)
        if (isCantDeliver(o) || o.isMissed || o.isDeliveredNextMonth) {
          return;
        }

        const planDate = o.dueDate ? o.dueDate.split('T')[0] : undefined;
        const actualFG = o.actualFGFinishDate ? o.actualFGFinishDate.split('T')[0] : getActualDateFromHistory(o, 'fg');

        if (planDate) {
          if (actualFG) {
            if (actualFG <= planDate) {
              fgOnTime++;
            } else {
              lateCount++;
            }
          } else {
            if (planDate < todayStr) {
              lateCount++;
            } else {
              fgOnTime++;
            }
          }
        } else if (actualFG) {
          fgOnTime++;
        }
      });

      const cuttingPct = cuttingTotal > 0 ? Math.round((cutOnTime / cuttingTotal) * 100) : 0;
      const sewingPct = totalM > 0 ? Math.round((sewOnTime / totalM) * 100) : 0;
      const fgPct = totalM > 0 ? Math.round((fgOnTime / totalM) * 100) : 0;
      const activeStageDivisor = cuttingTotal > 0 ? 3 : 2;
      const activeStageSum = (cuttingTotal > 0 ? cuttingPct : 0) + sewingPct + fgPct;
      const overallAccuracy = totalM > 0 ? Math.round(activeStageSum / activeStageDivisor) : 0;

      return {
        lineName,
        totalOrders: totalM,
        cuttingTotal,
        cutOnTime,
        cuttingPct,
        sewOnTime,
        sewingPct,
        fgOnTime,
        fgPct,
        lateCount,
        overallAccuracy
      };
    });
  }, [yearOrders, modelLeadTimes, modelCatalogue]);

  // Top 5 Styles Schedule Performance
  const topStyles = useMemo(() => {
    const map: Record<string, { styleCode: string; orderCount: number; fgOnTimeCount: number; totalDays: number; leadCount: number }> = {};
    const todayStr = formatLocalDate(new Date());

    yearOrders.forEach(o => {
      const code = o.styleCode || 'UNKNOWN';
      if (!map[code]) {
        map[code] = { styleCode: code, orderCount: 0, fgOnTimeCount: 0, totalDays: 0, leadCount: 0 };
      }
      map[code].orderCount += 1;

      if (!isCantDeliver(o) && !o.isMissed && !o.isDeliveredNextMonth) {
        const planDate = o.dueDate ? o.dueDate.split('T')[0] : undefined;
        const actualFG = o.actualFGFinishDate ? o.actualFGFinishDate.split('T')[0] : getActualDateFromHistory(o, 'fg');

        if (planDate) {
          if (actualFG) {
            if (actualFG <= planDate) {
              map[code].fgOnTimeCount += 1;
            }
          } else if (planDate >= todayStr) {
            map[code].fgOnTimeCount += 1;
          }
        } else if (actualFG) {
          map[code].fgOnTimeCount += 1;
        }
      }

      const actualFGForLead = o.actualFGFinishDate ? o.actualFGFinishDate.split('T')[0] : getActualDateFromHistory(o, 'fg');
      if (o.startDate) {
        const startMs = parseLocalDate(o.startDate).getTime();
        const finishStr = actualFGForLead || o.dueDate;
        const finishMs = parseLocalDate(finishStr).getTime();
        if (finishMs >= startMs) {
          map[code].totalDays += Math.round((finishMs - startMs) / (1000 * 60 * 60 * 24));
          map[code].leadCount += 1;
        }
      }
    });

    return Object.values(map)
      .map(s => {
        const onTimeRate = s.orderCount > 0 ? Math.round((s.fgOnTimeCount / s.orderCount) * 100) : 0;
        const avgLeadDays = s.leadCount > 0 ? Math.round(s.totalDays / s.leadCount) : 0;
        return {
          styleCode: s.styleCode,
          orderCount: s.orderCount,
          fgOnTimeCount: s.fgOnTimeCount,
          onTimeRate,
          avgLeadDays
        };
      })
      .sort((a, b) => b.orderCount - a.orderCount)
      .slice(0, 5);
  }, [yearOrders]);

  // Export to Excel
  const handleExportExcel = () => {
    try {
      const wb = XLSX.utils.book_new();

      const getRating = (pct: number, count: number) => {
        if (count === 0) return '-';
        return pct >= 90 ? 'High' : pct >= 75 ? 'Moderate' : 'Low';
      };

      // Sheet 1: Annual Summary
      const summaryRows = [
        ['ISA PRODUCTION STUDIO'],
        [`ANNUAL SCHEDULE ACCURACY REPORT - YEAR ${selectedYear}`],
        [`Generated: ${new Date().toLocaleString('id-ID')}`],
        [''],
        ['ANNUAL SCHEDULE METRICS SUMMARY'],
        ['Metric', 'Value'],
        ['Total Orders Processed', annualMetrics.totalOrders],
        ['Overall Schedule Compliance Rate', `${annualMetrics.overallAccuracyRate}%`],
        ['Cutting Schedule Accuracy Rate', `${annualMetrics.cuttingAccuracyRate.toFixed(1)}%`],
        ['Sewing Schedule Accuracy Rate', `${annualMetrics.sewingAccuracyRate.toFixed(1)}%`],
        ['FG On-Time Delivery Rate', `${annualMetrics.fgAccuracyRate.toFixed(1)}%`],
        ['Delayed Orders Audit Count', annualMetrics.delayedOrdersCount],
        ['Avg Cycle Lead Time (Days)', `${annualMetrics.avgCycleDays} days`],
        [''],
        ['PRODUCTION LINE SCHEDULE ACCURACY'],
        ['Line', 'Orders', 'Cutting On-Time %', 'Sewing On-Time %', 'FG On-Time %', 'Overall Schedule Compliance %'],
        ...lineMetrics.map(l => [
          l.lineName, l.totalOrders, `${l.cuttingPct}%`, `${l.sewingPct}%`, `${l.fgPct}%`, `${l.overallAccuracy}%`
        ]),
        [''],
        ['MONTHLY SCHEDULE ACCURACY BREAKDOWN'],
        ['Month', 'Total Orders', 'Cutting On-Time %', 'Cutting Status', 'Sewing On-Time %', 'Sewing Status', 'FG On-Time %', 'FG Status', 'Overall Accuracy %', 'Overall Status', 'Delayed POs'],
        ...monthlyData.map(m => [
          m.name,
          m.orderCount,
          `${m.cuttingPct}%`,
          getRating(m.cuttingPct, m.orderCount),
          `${m.sewingPct}%`,
          getRating(m.sewingPct, m.orderCount),
          `${m.fgPct}%`,
          getRating(m.fgPct, m.orderCount),
          `${m.overallPct}%`,
          getRating(m.overallPct, m.orderCount),
          m.lateCount
        ]),
        [''],
        ['TOP 5 STYLES SCHEDULE ACCURACY'],
        ['Style Code', 'Total Orders', 'Avg Cycle Days', 'FG On-Time Orders', 'On-Time Compliance Rate %'],
        ...topStyles.map(s => [
          s.styleCode, s.orderCount, `${s.avgLeadDays} days`, s.fgOnTimeCount, `${s.onTimeRate}%`
        ])
      ];

      const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
      XLSX.utils.book_append_sheet(wb, wsSummary, `Schedule Audit ${selectedYear}`);

      // Sheet 2: Master Order List
      const todayStr = formatLocalDate(new Date());
      const orderRows = yearOrders.map(o => {
        const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);
        const actualCut = isCmt ? 'CMT (Buyer Cut)' : (o.actualCuttingStart || getActualDateFromHistory(o, 'cutting') || '-');
        const actualSew = o.actualSewingStart || getActualDateFromHistory(o, 'sewing') || '-';
        const actualFG = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg') || '-';

        const isFG = o.status === 'Finish Good';
        const fgOnTimeStatus = isFG 
          ? (actualFG !== '-' && actualFG <= o.dueDate ? 'On Time' : 'Overdue / Delayed')
          : (todayStr <= o.dueDate ? 'On Schedule' : 'Overdue');

        return {
          'PO Number': toUpperCase(o.orderNumber),
          'Style Code': toUpperCase(o.styleCode),
          'Customer': o.customer || '-',
          'Line': o.line || '-',
          'Quantity': o.quantity,
          'Status': o.status,
          'Start Date': o.startDate,
          'Cutting Due': isCmt ? 'CMT' : (o.cuttingDueDate || '-'),
          'Actual Cutting': actualCut,
          'Sewing Due': o.sewingDueDate || '-',
          'Actual Sewing': actualSew,
          'FG Due Date': o.dueDate,
          'Actual FG Date': actualFG,
          'Schedule Status': fgOnTimeStatus
        };
      });
      const wsOrders = XLSX.utils.json_to_sheet(orderRows);
      XLSX.utils.book_append_sheet(wb, wsOrders, `Order Master ${selectedYear}`);

      XLSX.writeFile(wb, `ISA_Schedule_Accuracy_Report_${selectedYear}.xlsx`);
    } catch (err) {
      console.error('Failed to export annual Excel report:', err);
    }
  };

  // Export to Image / JPG
  const handleExportImage = async () => {
    if (!reportRef.current) return;
    setIsExporting(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 350));
      const element = reportRef.current;
      const captureWidth = Math.max(element.scrollWidth, element.offsetWidth);
      const captureHeight = Math.max(element.scrollHeight, element.offsetHeight);

      const dataUrl = await toJpeg(element, {
        quality: 0.98,
        backgroundColor: '#ffffff',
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
      link.download = `ISA_Schedule_Accuracy_${selectedYear}.jpg`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Failed to export JPG:', err);
    } finally {
      setIsExporting(false);
    }
  };

  // Export to PDF
  const handleExportPDF = async () => {
    if (!reportRef.current) return;
    setIsExporting(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 350));
      const element = reportRef.current;
      const captureWidth = Math.max(element.scrollWidth, element.offsetWidth);
      const captureHeight = Math.max(element.scrollHeight, element.offsetHeight);

      const dataUrl = await toPng(element, {
        quality: 0.98,
        backgroundColor: '#ffffff',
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

      const pdfWidth = 297; // A4 Landscape width in mm
      const pdfHeight = (captureHeight * pdfWidth) / captureWidth;

      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: pdfHeight > 210 ? [pdfWidth, pdfHeight] : 'a4'
      });

      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
      pdf.save(`ISA_Schedule_Accuracy_${selectedYear}.pdf`);
    } catch (err) {
      console.error('Failed to export PDF:', err);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // Helper to get status rating badge for stage accuracy
  const getAccuracyBadge = (pct: number, orderCount: number) => {
    if (orderCount === 0) {
      return {
        label: '-',
        className: 'text-slate-400 font-normal',
      };
    }
    if (pct >= 90) {
      return {
        label: lang === 'id' ? 'Tinggi' : 'High',
        className: 'bg-emerald-100 text-emerald-800 border border-emerald-200/80',
      };
    }
    if (pct >= 75) {
      return {
        label: lang === 'id' ? 'Sedang' : 'Moderate',
        className: 'bg-amber-100 text-amber-800 border border-amber-200/80',
      };
    }
    return {
      label: lang === 'id' ? 'Rendah' : 'Low',
      className: 'bg-rose-100 text-rose-800 border border-rose-200/80',
    };
  };

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  // Visual Theme Classes
  const themeStyles = {
    navy: {
      headerBg: 'bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white',
      accentColor: 'text-indigo-400',
      badgeBg: 'bg-indigo-900/60 text-indigo-200 border-indigo-700/50',
      barColor: 'bg-gradient-to-r from-indigo-600 to-blue-500',
      kpiBorder: 'border-slate-800 bg-slate-900/90 text-white',
      tableHeaderBg: 'bg-slate-900 text-slate-200',
    },
    emerald: {
      headerBg: 'bg-gradient-to-r from-emerald-950 via-teal-900 to-slate-900 text-white',
      accentColor: 'text-emerald-400',
      badgeBg: 'bg-emerald-900/60 text-emerald-200 border-emerald-700/50',
      barColor: 'bg-gradient-to-r from-emerald-600 to-teal-500',
      kpiBorder: 'border-slate-800 bg-slate-900/90 text-white',
      tableHeaderBg: 'bg-emerald-950 text-emerald-100',
    },
    slate: {
      headerBg: 'bg-gradient-to-r from-slate-800 via-slate-900 to-slate-800 text-white',
      accentColor: 'text-sky-400',
      badgeBg: 'bg-slate-700/60 text-slate-200 border-slate-600',
      barColor: 'bg-gradient-to-r from-slate-600 to-sky-600',
      kpiBorder: 'border-slate-800 bg-slate-900 text-white',
      tableHeaderBg: 'bg-slate-900 text-slate-200',
    }
  }[reportTheme];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-2 md:p-6 animate-fade-in print:p-0 print:bg-white print:static print:inset-auto"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl w-full max-w-[1300px] flex flex-col max-h-[96vh] overflow-hidden text-slate-100 print:max-h-none print:shadow-none print:border-none print:bg-white print:text-slate-900 print:w-full print:max-w-none"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* MODAL CONTROL HEADER */}
        <div className="px-5 py-3.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 select-none print:hidden">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Clock size={20} />
            </div>
            <div>
              <h2 className="text-sm font-black text-white flex items-center gap-2">
                {lang === 'id' ? 'Laporan Akurasi Jadwal Tahunan' : 'Annual Schedule Accuracy Report'}
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-extrabold border border-amber-500/30 uppercase tracking-widest">
                  {selectedYear}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'id' ? 'Audit tahunan ketepatan waktu, milestone cutting/sewing & performa line' : 'Annual schedule accuracy, milestone deadlines & delay audit metrics'}
              </p>
            </div>
          </div>

          {/* CONTROLS BAR */}
          <div className="flex items-center flex-wrap gap-2 text-xs">
            
            {/* Year Selector */}
            <div className="flex items-center space-x-1.5 bg-slate-800/90 px-3 py-1.5 rounded-xl border border-slate-700">
              <Calendar size={13} className="text-slate-400" />
              <span className="text-[11px] font-bold text-slate-300 uppercase">{lang === 'id' ? 'Tahun:' : 'Year:'}</span>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="bg-transparent text-xs font-black text-amber-300 focus:outline-hidden cursor-pointer"
              >
                {availableYears.map(y => (
                  <option key={y} value={y} className="bg-slate-900 text-white font-bold">{y}</option>
                ))}
              </select>
            </div>

            {/* Theme Selector */}
            <div className="flex items-center bg-slate-800 rounded-xl p-0.5 border border-slate-700">
              {(['navy', 'emerald', 'slate'] as ReportTheme[]).map((t) => (
                <button
                  key={t}
                  onClick={() => setReportTheme(t)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-extrabold capitalize transition-all ${reportTheme === t ? 'bg-slate-700 text-white shadow-xs' : 'text-slate-400 hover:text-white'}`}
                >
                  {t}
                </button>
              ))}
            </div>

            {/* Custom Header Edit Toggle */}
            <button
              onClick={() => setIsCustomizingTitle(!isCustomizingTitle)}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all flex items-center space-x-1 ${isCustomizingTitle ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'}`}
              title="Edit Report Header Title"
            >
              <span>✏️</span>
              <span>{lang === 'id' ? 'Edit Judul' : 'Edit Title'}</span>
            </button>

            {/* Export Excel */}
            <button
              onClick={handleExportExcel}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition-all flex items-center space-x-1.5 cursor-pointer shadow-xs"
            >
              <FileText size={13} />
              <span>Excel</span>
            </button>

            {/* Export Image JPG */}
            <button
              onClick={handleExportImage}
              disabled={isExporting}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold transition-all flex items-center space-x-1.5 cursor-pointer shadow-xs disabled:opacity-50"
            >
              <Image size={13} />
              <span>JPG</span>
            </button>

            {/* Export PDF */}
            <button
              onClick={handleExportPDF}
              disabled={isExporting}
              className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold transition-all flex items-center space-x-1.5 cursor-pointer shadow-xs disabled:opacity-50"
            >
              <Download size={13} />
              <span>PDF</span>
            </button>

            {/* Print */}
            <button
              onClick={handlePrint}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold transition-all flex items-center space-x-1.5 cursor-pointer border border-slate-700"
            >
              <Printer size={13} />
              <span>{lang === 'id' ? 'Cetak' : 'Print'}</span>
            </button>

            {/* Close */}
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-all cursor-pointer ml-1"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* CUSTOM TITLE FORM (Expandable) */}
        {isCustomizingTitle && (
          <div className="px-6 py-3 bg-slate-950 border-b border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs animate-fade-in shrink-0">
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                {lang === 'id' ? 'Judul Utama Laporan' : 'Main Report Title'}
              </label>
              <input
                type="text"
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-white font-bold focus:outline-hidden focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                {lang === 'id' ? 'Subjudul Laporan' : 'Report Subtitle'}
              </label>
              <input
                type="text"
                value={reportSubtitle}
                onChange={(e) => setReportSubtitle(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-white font-bold focus:outline-hidden focus:border-amber-500"
              />
            </div>
          </div>
        )}

        {/* MAIN DISPLAY SCROLL AREA */}
        <div className="flex-1 bg-slate-950 p-4 md:p-8 pb-16 md:pb-20 overflow-y-auto flex flex-col items-center justify-start min-h-0 print:p-0 print:bg-white print:overflow-visible">
          
          {/* PRINTABLE / EXPORTABLE CANVAS SHEET (A4 Landscape aspect) */}
          <div 
            ref={reportRef}
            className="w-full max-w-[1150px] bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden border border-slate-200 p-6 md:p-8 select-none transition-all my-2 shrink-0 print:shadow-none print:border-none print:p-0 print:m-0 print:max-w-none"
            style={{ minHeight: '800px' }}
          >
            {/* 1. REPORT HEADER BANNER */}
            <div className={`p-6 rounded-2xl ${themeStyles.headerBg} flex flex-col md:flex-row items-center justify-between gap-4 mb-6 shadow-md`}>
              <div className="flex items-center space-x-4">
                <div className="w-14 h-14 rounded-2xl bg-white p-2 shadow-inner flex items-center justify-center shrink-0 border border-slate-200">
                  <img src={farrasiLogo} alt="ISA Logo" className="w-full h-full object-contain" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="text-[10px] font-black tracking-widest text-amber-300 uppercase">ISA PRODUCTION STUDIO</span>
                    <span className="h-1 w-1 rounded-full bg-slate-500" />
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase">SCHEDULE AUDIT</span>
                  </div>
                  <h1 className="text-xl md:text-2xl font-black tracking-tight text-white mt-0.5">
                    {reportTitle}
                  </h1>
                  <p className="text-xs font-semibold text-slate-300 mt-0.5">
                    {reportSubtitle}
                  </p>
                </div>
              </div>

              <div className="flex flex-col items-end shrink-0 text-right">
                <div className="flex items-center space-x-2 bg-white/10 backdrop-blur-md px-3.5 py-1.5 rounded-xl border border-white/15">
                  <Calendar size={14} className="text-amber-400" />
                  <span className="text-xs font-black uppercase tracking-wider text-white">
                    {lang === 'id' ? 'PERIODE TAHUN' : 'ANNUAL YEAR'}: <b className="text-amber-300 text-sm">{selectedYear}</b>
                  </span>
                </div>
                <div className="text-[10px] font-semibold text-slate-400 mt-1.5">
                  {lang === 'id' ? 'Tanggal Cetak:' : 'Generated Date:'} {new Date().toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' })}
                </div>
              </div>
            </div>

            {/* 2. ANNUAL KPI SUMMARY CARDS (FOCUSED ON SCHEDULE ACCURACY) */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
              
              {/* Total Orders */}
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col justify-between">
                <div className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                  {lang === 'id' ? 'Total Order Processed' : 'Total Orders'}
                </div>
                <div className="text-2xl font-black text-slate-900 my-1">
                  {annualMetrics.totalOrders} <span className="text-xs font-bold text-slate-400">PO</span>
                </div>
                <div className="text-[10px] font-bold text-slate-500 flex items-center">
                  <Layers size={11} className="mr-1 text-indigo-600" />
                  {selectedYear} Master Schedule
                </div>
              </div>

              {/* FG Accuracy */}
              <div className="p-3.5 bg-emerald-50/80 rounded-2xl border border-emerald-200 flex flex-col justify-between">
                <div className="text-[10px] font-black uppercase text-emerald-800 tracking-wider">
                  {lang === 'id' ? 'Akurasi FG Overall' : 'Overall FG Accuracy'}
                </div>
                <div className="text-2xl font-black text-emerald-950 my-1">
                  {annualMetrics.overallAccuracyRate}%
                </div>
                <div className="text-[10px] font-extrabold text-emerald-700 flex items-center">
                  <CheckCircle2 size={11} className="mr-1 text-emerald-600" />
                  {annualMetrics.fgOnTimeCount} / {annualMetrics.totalOrders} PO {lang === 'id' ? 'Tepat Waktu' : 'On-Time'}
                </div>
              </div>

              {/* Cutting Schedule Accuracy */}
              <div className="p-3.5 bg-blue-50/70 rounded-2xl border border-blue-200 flex flex-col justify-between">
                <div className="text-[10px] font-black uppercase text-blue-900 tracking-wider">
                  {lang === 'id' ? 'Akurasi Cutting' : 'Cutting Schedule Accuracy'}
                </div>
                <div className="text-2xl font-black text-blue-950 my-1">
                  {annualMetrics.cuttingAccuracyRate.toFixed(1)}%
                </div>
                <div className="text-[10px] font-extrabold text-blue-800 flex items-center">
                  <Clock size={11} className="mr-1 text-blue-600" />
                  {annualMetrics.cuttingOnTimeCount} PO {lang === 'id' ? 'On-Time Cutting' : 'On-Time Cut'}
                </div>
              </div>

              {/* Sewing Schedule Accuracy */}
              <div className="p-3.5 bg-amber-50/80 rounded-2xl border border-amber-200 flex flex-col justify-between">
                <div className="text-[10px] font-black uppercase text-amber-900 tracking-wider">
                  {lang === 'id' ? 'Akurasi Sewing' : 'Sewing Schedule Accuracy'}
                </div>
                <div className="text-2xl font-black text-amber-950 my-1">
                  {annualMetrics.sewingAccuracyRate.toFixed(1)}%
                </div>
                <div className="text-[10px] font-extrabold text-amber-800 flex items-center">
                  <Activity size={11} className="mr-1 text-amber-600" />
                  {annualMetrics.sewingOnTimeCount} PO {lang === 'id' ? 'On-Time Sewing' : 'On-Time Sew'}
                </div>
              </div>

              {/* Avg Cycle Lead Time */}
              <div className="p-3.5 bg-purple-50/70 rounded-2xl border border-purple-200 flex flex-col justify-between col-span-2 md:col-span-1">
                <div className="text-[10px] font-black uppercase text-purple-900 tracking-wider">
                  {lang === 'id' ? 'Rata Lead Time' : 'Avg Cycle Lead Time'}
                </div>
                <div className="text-2xl font-black text-purple-950 my-1">
                  {annualMetrics.avgCycleDays} <span className="text-xs font-bold text-purple-700">{lang === 'id' ? 'hari' : 'days'}</span>
                </div>
                <div className="text-[10px] font-extrabold text-purple-800 flex items-center">
                  <TrendingUp size={11} className="mr-1 text-purple-600" />
                  {lang === 'id' ? 'Awal Start ke FG' : 'Start to FG Finish'}
                </div>
              </div>

            </div>

            {/* 3. MONTHLY SCHEDULE ACCURACY BREAKDOWN (TABLE & CHARTS) */}
            <div className="mb-6 border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className={`px-4 py-3 ${themeStyles.tableHeaderBg} flex items-center justify-between`}>
                <div className="flex items-center space-x-2">
                  <BarChart3 size={15} className={themeStyles.accentColor} />
                  <span className="text-xs font-black uppercase tracking-wider">
                    {lang === 'id' ? 'Rincian Akurasi Jadwal Bulanan (Januari - Desember)' : 'Monthly Schedule Accuracy & On-Time Performance (Jan - Dec)'}
                  </span>
                </div>
                <span className="text-[10px] font-bold opacity-80 uppercase tracking-widest">
                  {lang === 'id' ? 'PETA AKURASI JADWAL' : 'SCHEDULE ACCURACY MATRIX'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse min-w-[680px]">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-[10px] font-black uppercase text-slate-600">
                      <th className="py-2.5 px-3.5 border-r border-slate-200">{lang === 'id' ? 'Bulan' : 'Month'}</th>
                      <th className="py-2.5 px-3 border-r border-slate-200 text-center">{lang === 'id' ? 'Total PO' : 'Orders'}</th>
                      <th className="py-2.5 px-3 border-r border-slate-200 text-center">{lang === 'id' ? 'Akurasi Cutting' : 'Cutting Accuracy'}</th>
                      <th className="py-2.5 px-3 border-r border-slate-200 text-center">{lang === 'id' ? 'Akurasi Sewing' : 'Sewing Accuracy'}</th>
                      <th className="py-2.5 px-3 border-r border-slate-200 text-center">{lang === 'id' ? 'Akurasi FG Delivery' : 'FG Delivery Accuracy'}</th>
                      <th className="py-2.5 px-3 border-r border-slate-200 text-center">{lang === 'id' ? 'Akurasi Total' : 'Overall Accuracy'}</th>
                      <th className="py-2.5 px-3 text-center">{lang === 'id' ? 'Keterlambatan' : 'Delayed POs'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-semibold text-slate-700">
                    {monthlyData.map((m) => {
                      const accRate = m.overallPct;
                      const cutBadge = getAccuracyBadge(m.cuttingPct, m.cuttingTotal);
                      const sewBadge = getAccuracyBadge(m.sewingPct, m.orderCount);
                      const fgBadge = getAccuracyBadge(m.fgPct, m.orderCount);
                      const overallBadge = getAccuracyBadge(accRate, m.orderCount);

                      return (
                        <tr key={m.monthKey} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 px-3.5 border-r border-slate-200 font-bold text-slate-900">
                            {m.name}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200 text-center font-extrabold text-slate-800">
                            {m.orderCount}
                          </td>

                          {/* Cutting Accuracy & Badge */}
                          <td className="py-2.5 px-3 border-r border-slate-200 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <span className="font-mono font-bold text-blue-700">
                                {m.cuttingTotal > 0 ? `${m.cuttingPct}%` : '-'}
                              </span>
                              {m.cuttingTotal > 0 && (
                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-black tracking-tight ${cutBadge.className}`}>
                                  {cutBadge.label}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Sewing Accuracy & Badge */}
                          <td className="py-2.5 px-3 border-r border-slate-200 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <span className="font-mono font-bold text-amber-700">
                                {m.orderCount > 0 ? `${m.sewingPct}%` : '0%'}
                              </span>
                              {m.orderCount > 0 && (
                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-black tracking-tight ${sewBadge.className}`}>
                                  {sewBadge.label}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* FG Delivery Accuracy & Badge */}
                          <td className="py-2.5 px-3 border-r border-slate-200 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <span className="font-mono font-black text-emerald-700">
                                {m.orderCount > 0 ? `${m.fgPct}%` : '0%'}
                              </span>
                              {m.orderCount > 0 && (
                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-black tracking-tight ${fgBadge.className}`}>
                                  {fgBadge.label}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Overall Accuracy & Badge */}
                          <td className="py-2.5 px-3 border-r border-slate-200 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <span className="font-mono font-black text-slate-800">
                                {m.orderCount > 0 ? `${accRate}%` : '0%'}
                              </span>
                              {m.orderCount > 0 && (
                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-black tracking-tight ${overallBadge.className}`}>
                                  {overallBadge.label}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Delayed Orders Audit */}
                          <td className="py-2.5 px-3 text-center">
                            {m.lateCount > 0 ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-800 flex items-center justify-center gap-1 w-fit mx-auto">
                                <AlertTriangle size={10} />
                                {m.lateCount} PO
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-slate-400">0 PO</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-100/95 border-t-2 border-slate-300 font-bold text-slate-800">
                    <tr>
                      <td className="py-2.5 px-3.5 border-r border-slate-200 font-black uppercase text-[10px] text-slate-900">
                        {lang === 'id' ? 'Rata-rata Tahunan' : 'Annual Average'}
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 text-center font-black text-slate-900">
                        {annualMetrics.totalOrders}
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="font-mono font-black text-blue-900">
                            {annualMetrics.cuttingTotal > 0 ? `${Math.round(annualMetrics.cuttingAccuracyRate)}%` : '-'}
                          </span>
                          {annualMetrics.cuttingTotal > 0 && (
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black tracking-tight ${getAccuracyBadge(Math.round(annualMetrics.cuttingAccuracyRate), annualMetrics.cuttingTotal).className}`}>
                              {getAccuracyBadge(Math.round(annualMetrics.cuttingAccuracyRate), annualMetrics.cuttingTotal).label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="font-mono font-black text-amber-900">
                            {Math.round(annualMetrics.sewingAccuracyRate)}%
                          </span>
                          {annualMetrics.totalOrders > 0 && (
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black tracking-tight ${getAccuracyBadge(Math.round(annualMetrics.sewingAccuracyRate), annualMetrics.totalOrders).className}`}>
                              {getAccuracyBadge(Math.round(annualMetrics.sewingAccuracyRate), annualMetrics.totalOrders).label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="font-mono font-black text-emerald-900">
                            {Math.round(annualMetrics.fgAccuracyRate)}%
                          </span>
                          {annualMetrics.totalOrders > 0 && (
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black tracking-tight ${getAccuracyBadge(Math.round(annualMetrics.fgAccuracyRate), annualMetrics.totalOrders).className}`}>
                              {getAccuracyBadge(Math.round(annualMetrics.fgAccuracyRate), annualMetrics.totalOrders).label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="font-mono font-black text-slate-900">
                            {annualMetrics.overallAccuracyRate}%
                          </span>
                          {annualMetrics.totalOrders > 0 && (
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black tracking-tight ${getAccuracyBadge(annualMetrics.overallAccuracyRate, annualMetrics.totalOrders).className}`}>
                              {getAccuracyBadge(annualMetrics.overallAccuracyRate, annualMetrics.totalOrders).label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {annualMetrics.delayedOrdersCount > 0 ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 flex items-center justify-center gap-1 w-fit mx-auto">
                            <AlertTriangle size={10} />
                            {annualMetrics.delayedOrdersCount} PO
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-slate-400">0 PO</span>
                        )}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* 4. LINE COMPARISON & TOP STYLES SCHEDULE ACCURACY (TWO COLUMN GRID) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              
              {/* Left Column: Production Line Schedule Compliance */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs flex flex-col">
                <div className={`px-4 py-2.5 ${themeStyles.tableHeaderBg} flex items-center justify-between`}>
                  <div className="flex items-center space-x-2">
                    <Layers size={14} className={themeStyles.accentColor} />
                    <span className="text-xs font-black uppercase tracking-wider">
                      {lang === 'id' ? 'Akurasi Jadwal per Jalur Produksi' : 'Line Schedule Compliance Comparison'}
                    </span>
                  </div>
                </div>
                <div className="p-4 bg-slate-50 flex-1 flex flex-col justify-between gap-3">
                  {lineMetrics.map((l) => (
                    <div key={l.lineName} className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-black text-slate-900 uppercase tracking-tight">{l.lineName}</span>
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {l.totalOrders} PO Total
                        </span>
                      </div>
                      
                      {/* Metric Stage Accuracy Pills */}
                      <div className="grid grid-cols-3 gap-2 text-[10px] font-bold">
                        <div className="p-2 bg-blue-50 rounded-lg border border-blue-100">
                          <span className="text-blue-800 block text-[9px] uppercase font-black">{lang === 'id' ? 'Cutting On-Time' : 'Cutting On-Time'}</span>
                          <span className="text-sm font-black text-blue-950">{l.cuttingPct}%</span>
                          <span className="text-[9px] text-blue-700 block mt-0.5 font-semibold">{l.cutOnTime} POs</span>
                        </div>
                        <div className="p-2 bg-amber-50 rounded-lg border border-amber-100">
                          <span className="text-amber-800 block text-[9px] uppercase font-black">{lang === 'id' ? 'Sewing On-Time' : 'Sewing On-Time'}</span>
                          <span className="text-sm font-black text-amber-950">{l.sewingPct}%</span>
                          <span className="text-[9px] text-amber-700 block mt-0.5 font-semibold">{l.sewOnTime} POs</span>
                        </div>
                        <div className="p-2 bg-emerald-50 rounded-lg border border-emerald-100">
                          <span className="text-emerald-800 block text-[9px] uppercase font-black">{lang === 'id' ? 'FG Delivery' : 'FG On-Time'}</span>
                          <span className="text-sm font-black text-emerald-950">{l.fgPct}%</span>
                          <span className="text-[9px] text-emerald-700 block mt-0.5 font-semibold">{l.fgOnTime} POs</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Column: Top 5 Styles Schedule Accuracy */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs flex flex-col">
                <div className={`px-4 py-2.5 ${themeStyles.tableHeaderBg} flex items-center justify-between`}>
                  <div className="flex items-center space-x-2">
                    <Award size={14} className={themeStyles.accentColor} />
                    <span className="text-xs font-black uppercase tracking-wider">
                      {lang === 'id' ? 'Akurasi Jadwal Style / Model Utama' : 'Top Styles Schedule Performance'}
                    </span>
                  </div>
                </div>
                <div className="p-3 bg-white flex-1 overflow-x-auto">
                  <table className="w-full text-left text-xs min-w-[440px]">
                    <thead>
                      <tr className="border-b border-slate-200 text-[9.5px] font-black uppercase text-slate-400">
                        <th className="py-2 px-2">#</th>
                        <th className="py-2 px-2">{lang === 'id' ? 'Kode Style' : 'Style Code'}</th>
                        <th className="py-2 px-2 text-center">PO</th>
                        <th className="py-2 px-2 text-center">{lang === 'id' ? 'Rata Lead Time' : 'Avg Cycle'}</th>
                        <th className="py-2 px-2 text-right">{lang === 'id' ? 'Ketepatan Waktu' : 'On-Time Rate'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-semibold text-slate-700">
                      {topStyles.map((s, idx) => (
                        <tr key={s.styleCode} className="hover:bg-slate-50">
                          <td className="py-2 px-2 text-[10px] font-black text-slate-400">0{idx + 1}</td>
                          <td className="py-2 px-2 font-extrabold text-slate-900">{s.styleCode}</td>
                          <td className="py-2 px-2 text-center font-bold text-slate-600">{s.orderCount}</td>
                          <td className="py-2 px-2 text-center font-mono font-semibold text-slate-600">{s.avgLeadDays} {lang === 'id' ? 'hr' : 'days'}</td>
                          <td className="py-2 px-2 text-right font-mono font-black">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                              s.onTimeRate >= 90 ? 'bg-emerald-100 text-emerald-800' :
                              s.onTimeRate >= 75 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {s.onTimeRate}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>

            {/* 5. FORMAL EXECUTIVE SIGNATURE FOOTER */}
            <div className="pt-6 border-t-2 border-dashed border-slate-200 flex flex-col md:flex-row items-center justify-between gap-6 text-slate-700 text-xs select-none">
              <div className="flex items-center space-x-3 text-[10px] text-slate-500">
                <ShieldCheck size={18} className="text-emerald-600 shrink-0" />
                <div>
                  <span className="font-extrabold text-slate-800 block">ISA PRODUCTION SCHEDULE ACCURACY AUDIT</span>
                  <span>Verified System Record • Ref ID: SCHEDULE-AUDIT-{selectedYear}-{Math.random().toString(36).substring(2, 8).toUpperCase()}</span>
                </div>
              </div>

              {/* Signatures */}
              <div className="flex items-center space-x-8 text-center text-[10px] font-bold">
                <div>
                  <div className="h-10 border-b border-slate-300 w-32 mb-1"></div>
                  <span className="block text-slate-900 font-black">{lang === 'id' ? 'SPV PPIC / Produksi' : 'PPIC Supervisor'}</span>
                  <span className="text-[9px] text-slate-400">{lang === 'id' ? 'Dibuat Oleh' : 'Prepared By'}</span>
                </div>
                <div>
                  <div className="h-10 border-b border-slate-300 w-32 mb-1"></div>
                  <span className="block text-slate-900 font-black">{lang === 'id' ? 'Factory Manager' : 'Factory Manager'}</span>
                  <span className="text-[9px] text-slate-400">{lang === 'id' ? 'Diverifikasi Oleh' : 'Verified By'}</span>
                </div>
                <div>
                  <div className="h-10 border-b border-slate-300 w-32 mb-1"></div>
                  <span className="block text-slate-900 font-black">{lang === 'id' ? 'Direktur / Manajemen' : 'Director / Management'}</span>
                  <span className="text-[9px] text-slate-400">{lang === 'id' ? 'Disetujui Oleh' : 'Approved By'}</span>
                </div>
              </div>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
}
