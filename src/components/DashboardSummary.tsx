import React, { useState, useMemo, useEffect } from 'react';
import { ProductionOrder, ModelLeadTimesMap, ModelCatalogueItem, OvertimeConfigsMap } from '../types';
import { isCantDeliver, isDeliveredNextMonth, isIndonesianBusinessDay, INDONESIAN_HOLIDAY_NAMES, getOrderDisplayReason, getActualDateFromHistory, formatLocalDate, getBusinessDaysAfter } from '../utils/dateHelper';
import { translate, LanguageMode } from '../utils/codex';
import { YearMonthPicker } from './YearMonthPicker';
import BuyerFilterSelect, { ALL_BUYERS_VALUE, getUniqueBuyers, hasOrdersWithoutBuyer, matchesBuyerFilter } from './BuyerFilterSelect';
import OrderMiniDetailModal from './OrderMiniDetailModal';
import * as XLSX from 'xlsx';
import { toUpperCase } from '../utils/textHelper';
import { isCmtOrder } from '../utils/modelHelper';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { 
  Layers, 
  Scissors, 
  CheckCircle2, 
  Sparkles, 
  Calendar, 
  Filter, 
  Tag, 
  AlertTriangle, 
  Activity,
  Info,
  MessageSquare,
  Edit,
  X,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Download,
  ChevronRight,
  Clock,
  LayoutGrid,
  Compass,
  ArrowUpRight
} from 'lucide-react';

// Normalise a line name so "line 1", " Line 1 " and "LINE1" all map to Line 1 (similarly Line 2 & Line 3).
// Anything that is empty or unknown becomes 'other' (shown as a warning, never silently counted).
type LineKey = 'line1' | 'line2' | 'line3' | 'other';
const getLineKey = (line?: string | null): LineKey => {
  const n = (line || '').replace(/\s+/g, '').toLowerCase();
  if (n === 'line1') return 'line1';
  if (n === 'line2') return 'line2';
  if (n === 'line3') return 'line3';
  return 'other';
};

// Can't Deliver this month, but the batch was moved and delivered next month.
const isMovedToNextMonth = (o: ProductionOrder) => isCantDeliver(o) && isDeliveredNextMonth(o);

interface DashboardSummaryProps {
  orders: ProductionOrder[];
  processes: string[];
  isReadOnly?: boolean;
  dashboardRemarksMap?: Record<string, string>;
  onUpdateRemarks?: (remarks: string, monthKey: string) => void;
  langMode?: LanguageMode;
  onNavigateToTrendMatrix?: (quadrant?: 'star' | 'dog' | 'all', periodId?: string) => void;
  onNavigateToFGETA?: () => void;
  onJumpToOrder?: (order: ProductionOrder) => void;
  onEditOrder?: (order: ProductionOrder) => void;
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
}

export default function DashboardSummary({ 
  orders: rawOrders, 
  processes, 
  isReadOnly = false,
  dashboardRemarksMap = {},
  onUpdateRemarks,
  langMode = 'en',
  onNavigateToTrendMatrix,
  onNavigateToFGETA,
  onJumpToOrder,
  onEditOrder,
  offDays = [],
  ovtDays = [],
  ovtConfigs = {},
  modelLeadTimes = {},
  modelCatalogue = [],
}: DashboardSummaryProps) {
  const t = (key: string, defaultText?: string) => {
    const res = translate(key, langMode);
    return res !== key ? res : (defaultText || key);
  };

  const [selectedBuyer, setSelectedBuyer] = useState<string>(ALL_BUYERS_VALUE);
  const buyerOptions = useMemo(() => ({
    buyers: getUniqueBuyers(rawOrders),
    includeNoBuyer: hasOrdersWithoutBuyer(rawOrders),
  }), [rawOrders]);

  const orders = useMemo(() => {
    if (selectedBuyer === ALL_BUYERS_VALUE) return rawOrders;
    return rawOrders.filter(o => matchesBuyerFilter(o, selectedBuyer));
  }, [rawOrders, selectedBuyer]);

  // 1. Get list of unique months present in the orders
  const ordersMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    rawOrders.forEach(o => {
      if (o.dueDate) {
        const m = o.dueDate.substring(0, 7); // YYYY-MM
        if (m && m.length === 7 && m.includes('-')) {
          monthsSet.add(m);
        }
      }
    });
    return Array.from(monthsSet).sort();
  }, [rawOrders]);

  // Unique months found in order data formatted chronologically
  const monthOptions = useMemo(() => {
    const list: { id: string; name: string }[] = [];
    ordersMonths.forEach(mId => {
      const [year, month] = mId.split('-');
      const date = new Date(parseInt(year), parseInt(month) - 1, 1);
      const name = date.toLocaleString('en-US', { month: 'long', year: 'numeric' });
      list.push({ id: mId, name });
    });

    // Sort by ID descending (newest first)
    return list.sort((a, b) => b.id.localeCompare(a.id));
  }, [ordersMonths]);

  // Local active month filter state
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  });

  const currentRemark = useMemo(() => {
    return dashboardRemarksMap[selectedMonth] || '';
  }, [dashboardRemarksMap, selectedMonth]);

  const [isEditingRemarks, setIsEditingRemarks] = useState(false);
  const [remarksText, setRemarksText] = useState('');

  // Sync remarks when selectedMonth or currentRemark changes
  useEffect(() => {
    setRemarksText(currentRemark);
    setIsEditingRemarks(false);
  }, [selectedMonth, currentRemark]);

  const handleSaveRemarks = () => {
    if (onUpdateRemarks) {
      onUpdateRemarks(remarksText, selectedMonth);
    }
    setIsEditingRemarks(false);
  };

  // Modal state for viewing order lists when clicking pills
  const [modalConfig, setModalConfig] = useState<{
    isOpen: boolean;
    title: string;
    orders: ProductionOrder[];
  }>({
    isOpen: false,
    title: '',
    orders: []
  });
  const [modalSearchTerm, setModalSearchTerm] = useState('');
  type ModalSortColumn = 'orderId' | 'styleCode' | 'line' | 'quantity' | 'dueDate' | 'notes';
  type SortDirection = 'asc' | 'desc';
  const [modalSortColumn, setModalSortColumn] = useState<ModalSortColumn>('orderId');
  const [modalSortDirection, setModalSortDirection] = useState<SortDirection>('asc');
  const [showHolidaysDetail, setShowHolidaysDetail] = useState(false);
  const [showScheduledRecapModal, setShowScheduledRecapModal] = useState(false);
  const [scheduledModalFilter, setScheduledModalFilter] = useState<'all' | 'open' | 'line1' | 'line2' | 'line3'>('all');
  const [scheduledModalSearch, setScheduledModalSearch] = useState('');
  const [styleRankMode, setStyleRankMode] = useState<'planned' | 'completed'>('planned');
  const [selectedMiniOrder, setSelectedMiniOrder] = useState<ProductionOrder | null>(null);
  const [exceptionTab, setExceptionTab] = useState<'delays' | 'bottlenecks'>('delays');
  const [hoveredBcgStyle, setHoveredBcgStyle] = useState<string | null>(null);

  const handleOpenOrderModal = (title: string, ordersList: ProductionOrder[]) => {
    setModalConfig({
      isOpen: true,
      title,
      orders: ordersList
    });
    setModalSearchTerm('');
    setModalSortColumn('orderId');
    setModalSortDirection('asc');
  };

  const handleCloseOrderModal = () => {
    setModalConfig(prev => ({ ...prev, isOpen: false }));
  };

  useEscapeKey(handleCloseOrderModal, modalConfig.isOpen);
  useEscapeKey(() => setShowHolidaysDetail(false), showHolidaysDetail);
  useEscapeKey(() => setShowScheduledRecapModal(false), showScheduledRecapModal);

  const handleSortModal = (col: ModalSortColumn) => {
    if (modalSortColumn === col) {
      setModalSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setModalSortColumn(col);
      setModalSortDirection('asc');
    }
  };

  const isCantDeliverModal = useMemo(() => {
    const t = (modalConfig.title || '').toLowerCase();
    return t.includes("can't deliver") || t.includes("cant deliver") || t.includes("cannot deliver") || t.includes("tidak dapat dikirim");
  }, [modalConfig.title]);

  const getOrderActualDate = (o: ProductionOrder, modalTitle: string): string => {
    const titleLower = (modalTitle || '').toLowerCase();
    const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);
    let actRaw: string | null = null;
    
    if (titleLower.includes('cut')) {
      actRaw = isCmt ? null : (o.actualCuttingStart || getActualDateFromHistory(o, 'cutting'));
    } else if (titleLower.includes('sew')) {
      actRaw = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
    } else if (
      titleLower.includes('good') || 
      titleLower.includes('finish') || 
      titleLower.includes('fg') || 
      titleLower.includes('early') || 
      titleLower.includes('on-time') || 
      titleLower.includes('tepat') ||
      titleLower.includes('awal') ||
      titleLower.includes('late') ||
      titleLower.includes('terlambat')
    ) {
      actRaw = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg');
    } else {
      const statusLower = (o.status || '').toLowerCase();
      if (statusLower.includes('good') || statusLower.includes('finish') || statusLower.includes('fg')) {
        actRaw = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg');
      } else if (statusLower.includes('sew')) {
        actRaw = o.actualSewingStart || getActualDateFromHistory(o, 'sewing');
      } else if (statusLower.includes('cut') && !isCmt) {
        actRaw = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting');
      } else {
        actRaw = o.actualFGFinishDate || o.actualSewingStart || (isCmt ? null : o.actualCuttingStart) || getActualDateFromHistory(o, 'fg');
      }
    }

    if (!actRaw) return '-';
    return actRaw.substring(0, 10);
  };

  const filteredModalOrders = useMemo(() => {
    let list = modalConfig.orders;

    if (modalSearchTerm.trim()) {
      const term = modalSearchTerm.toLowerCase();
      list = list.filter(o => 
        (o.orderNumber && o.orderNumber.toLowerCase().includes(term)) ||
        (o.id && o.id.toLowerCase().includes(term)) ||
        (o.styleCode && o.styleCode.toLowerCase().includes(term)) ||
        (o.line && o.line.toLowerCase().includes(term)) ||
        (o.customer && o.customer.toLowerCase().includes(term)) ||
        (o.missedReason && o.missedReason.toLowerCase().includes(term)) ||
        getOrderDisplayReason(o, langMode).toLowerCase().includes(term) ||
        (o.notes && o.notes.toLowerCase().includes(term)) ||
        (!isCantDeliverModal && getOrderActualDate(o, modalConfig.title).toLowerCase().includes(term))
      );
    }

    const cleanNoteText = (notes?: string | null): string => {
      if (!notes) return '';
      return notes
        .replace(/^uploaded from\s+[^\r\n]+/i, '')
        .replace(/\(?uploaded from\s+[^)\r\n]+\)?/gi, '')
        .trim();
    };

    const getReasonNotesStr = (o: ProductionOrder) => {
      const reason = getOrderDisplayReason(o, langMode);
      const notes = cleanNoteText(o.notes);
      return [reason, notes].filter(Boolean).join(' ');
    };

    return [...list].sort((a, b) => {
      let valA: string | number = '';
      let valB: string | number = '';

      switch (modalSortColumn) {
        case 'orderId':
          valA = (a.orderNumber || a.id || '').toLowerCase();
          valB = (b.orderNumber || b.id || '').toLowerCase();
          break;
        case 'styleCode':
          valA = (a.styleCode || '').toLowerCase();
          valB = (b.styleCode || '').toLowerCase();
          break;
        case 'line':
          valA = (a.line || a.customer || '').toLowerCase();
          valB = (b.line || b.customer || '').toLowerCase();
          break;
        case 'quantity':
          valA = a.quantity || 0;
          valB = b.quantity || 0;
          break;
        case 'dueDate':
          valA = a.dueDate || a.originalDueDate || '';
          valB = b.dueDate || b.originalDueDate || '';
          break;
        case 'notes':
          if (isCantDeliverModal) {
            valA = getReasonNotesStr(a).toLowerCase();
            valB = getReasonNotesStr(b).toLowerCase();
          } else {
            valA = getOrderActualDate(a, modalConfig.title).toLowerCase();
            valB = getOrderActualDate(b, modalConfig.title).toLowerCase();
          }
          break;
      }

      if (valA < valB) return modalSortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return modalSortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [modalConfig.orders, modalConfig.title, modalSearchTerm, modalSortColumn, modalSortDirection, langMode, isCantDeliverModal]);

  // Export popup modal order list to Excel (.xlsx)
  const handleExportModalExcel = () => {
    if (!filteredModalOrders || filteredModalOrders.length === 0) return;
    
    const cleanNoteText = (notes?: string | null): string => {
      if (!notes) return '';
      return notes
        .replace(/^uploaded from\s+[^\r\n]+/i, '')
        .replace(/\(?uploaded from\s+[^)\r\n]+\)?/gi, '')
        .trim();
    };

    const wb = XLSX.utils.book_new();
    const dataRows = filteredModalOrders.map((o, index) => {
      const orderId = toUpperCase(o.orderNumber || o.id);
      const model = toUpperCase(o.styleCode) || '-';
      const lineVal = o.line || '-';
      const customer = o.customer || '-';
      const planDate = o.dueDate || o.originalDueDate || '-';
      const reason = getOrderDisplayReason(o, langMode);
      const notes = cleanNoteText(o.notes);
      const reasonNotesText = [reason, notes].filter(Boolean).join(' - ') || '-';
      const actualDate = getOrderActualDate(o, modalConfig.title);

      const row: Record<string, any> = {
        'No': index + 1,
        'Order ID (PO #)': orderId,
        'Model (Style)': model,
        'Customer': customer,
        'Line': lineVal,
        'Quantity (pcs)': o.quantity || 0,
        'Plan Date': planDate,
      };

      if (isCantDeliverModal) {
        row['Reason / Notes'] = reasonNotesText;
      } else {
        row['Actual Date'] = actualDate;
      }

      row['Status'] = (o.status === 'Completed' || o.completedQty >= o.quantity || o.status === 'Finish Goods' || o.status === 'Finish Good') 
        ? 'Finish Good' 
        : (o.status || 'Finish Good');

      return row;
    });

    // Add total row
    const totalQty = filteredModalOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);
    const totalRow: Record<string, any> = {
      'No': '' as any,
      'Order ID (PO #)': 'TOTAL',
      'Model (Style)': `${filteredModalOrders.length} orders`,
      'Customer': '-',
      'Line': '-',
      'Quantity (pcs)': totalQty,
      'Plan Date': '-',
    };
    if (isCantDeliverModal) {
      totalRow['Reason / Notes'] = '-';
    } else {
      totalRow['Actual Date'] = '-';
    }
    totalRow['Status'] = '-';
    dataRows.push(totalRow);

    const ws = XLSX.utils.json_to_sheet(dataRows);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 20 },
      { wch: 22 },
      { wch: 22 },
      { wch: 14 },
      { wch: 18 },
      { wch: 16 },
      { wch: 32 },
      { wch: 16 }
    ];

    const safeTitle = (modalConfig.title || 'Orders_Report').replace(/[^a-zA-Z0-9_\-]/g, '_').substring(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, safeTitle || 'Orders');
    const datestamp = new Date().toISOString().split('T')[0];
    const fileName = `${(modalConfig.title || 'Orders_Export').replace(/[^a-zA-Z0-9_\-]/g, '_')}_${datestamp}.xlsx`;
    XLSX.writeFile(wb, fileName);
  };

  // Filter orders by month
  const filteredOrders = useMemo(() => {
    if (selectedMonth === 'All') return orders;
    return orders.filter(o => o.dueDate && o.dueDate.startsWith(selectedMonth));
  }, [orders, selectedMonth]);

  // 2. Compute KPI Metrics for filtered orders
  const metrics = useMemo(() => {
    const activeOrders = filteredOrders.filter(o => !isCantDeliver(o));
    const totalOrders = filteredOrders.length;
    const totalQty = activeOrders.reduce((sum, o) => sum + o.quantity, 0);
    const totalCompleted = activeOrders.reduce((sum, o) => sum + (o.completedQty || 0), 0);
    const completionRate = totalQty > 0 ? Math.round((totalCompleted / totalQty) * 100) : 0;
    
    const unplannedOrders = filteredOrders.filter(o => o.isUnplanned);
    const totalUnplannedQty = unplannedOrders.filter(o => !isCantDeliver(o)).reduce((sum, o) => sum + o.quantity, 0);

    const missedOrders = filteredOrders.filter(o => isCantDeliver(o));
    const totalMissedQty = missedOrders.reduce((sum, o) => sum + o.quantity, 0);

    // Group by Priority
    const highPriorityOrders = filteredOrders.filter(o => o.priority === 'High');

    // Group by Line
    const line1Orders = filteredOrders.filter(o => o.line === 'Line 1');
    const line2Orders = filteredOrders.filter(o => o.line === 'Line 2' || !o.line); // Default to Line 2 if unspecified
    const line3Orders = filteredOrders.filter(o => o.line === 'Line 3');

    const line1Qty = line1Orders.filter(o => !isCantDeliver(o)).reduce((sum, o) => sum + o.quantity, 0);
    const line1Completed = line1Orders.filter(o => !isCantDeliver(o)).reduce((sum, o) => sum + (o.completedQty || 0), 0);
    const line1Rate = line1Qty > 0 ? Math.round((line1Completed / line1Qty) * 100) : 0;

    const line2Qty = line2Orders.filter(o => !isCantDeliver(o)).reduce((sum, o) => sum + o.quantity, 0);
    const line2Completed = line2Orders.filter(o => !isCantDeliver(o)).reduce((sum, o) => sum + (o.completedQty || 0), 0);
    const line2Rate = line2Qty > 0 ? Math.round((line2Completed / line2Qty) * 100) : 0;

    const line3Qty = line3Orders.filter(o => !isCantDeliver(o)).reduce((sum, o) => sum + o.quantity, 0);
    const line3Completed = line3Orders.filter(o => !isCantDeliver(o)).reduce((sum, o) => sum + (o.completedQty || 0), 0);
    const line3Rate = line3Qty > 0 ? Math.round((line3Completed / line3Qty) * 100) : 0;

    return {
      totalOrders,
      totalQty,
      totalCompleted,
      completionRate,
      unplannedCount: unplannedOrders.length,
      totalUnplannedQty,
      unplannedOrdersList: unplannedOrders,
      missedCount: missedOrders.length,
      totalMissedQty,
      missedOrdersList: missedOrders,
      highPriorityCount: highPriorityOrders.length,
      line1Count: line1Orders.filter(o => !isCantDeliver(o)).length,
      line1Qty,
      line1Completed,
      line1Rate,
      line2Count: line2Orders.filter(o => !isCantDeliver(o)).length,
      line2Qty,
      line2Completed,
      line2Rate,
      line3Count: line3Orders.filter(o => !isCantDeliver(o)).length,
      line3Qty,
      line3Completed,
      line3Rate,
    };
  }, [filteredOrders]);

  // 3. Working days and operational pace statistics
  const workingDaysStats = useMemo(() => {
    const targetMonths = selectedMonth === 'All' 
      ? (ordersMonths.length > 0 ? ordersMonths : [`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`])
      : [selectedMonth];

    let totalCalendarDays = 0;
    let totalWorkingDays = 0;
    let totalWeekendDays = 0;
    let totalHolidays = 0;
    let totalCustomOff = 0;
    let totalOvertimeDays = 0;
    const holidaysList: { date: string; name: string }[] = [];
    const holidaysSeen = new Set<string>();
    const workingDatesList: string[] = [];

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    let workDaysElapsed = 0;
    let workDaysRemaining = 0;

    targetMonths.forEach(ym => {
      if (!ym || !ym.includes('-')) return;
      const [year, month] = ym.split('-').map(Number);
      if (isNaN(year) || isNaN(month)) return;

      const daysCount = new Date(year, month, 0).getDate();
      totalCalendarDays += daysCount;

      for (let day = 1; day <= daysCount; day++) {
        const dObj = new Date(year, month - 1, day);
        const dStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dayOfWeek = dObj.getDay();
        const isWknd = dayOfWeek === 0 || dayOfWeek === 6;
        const isOvt = ovtDays?.includes(dStr);
        const isOff = offDays?.includes(dStr);
        const isWork = isIndonesianBusinessDay(dObj, offDays, ovtDays);

        if (isWork) {
          totalWorkingDays++;
          workingDatesList.push(dStr);
          if (dStr <= todayStr) {
            workDaysElapsed++;
          } else {
            workDaysRemaining++;
          }
        }
        if (isWknd && !isOvt) {
          totalWeekendDays++;
        }
        if (isOff) {
          totalCustomOff++;
        }
        if (isOvt) {
          totalOvertimeDays++;
        }
        if (!isWork && !isWknd && !isOff) {
          totalHolidays++;
          if (!holidaysSeen.has(dStr)) {
            holidaysSeen.add(dStr);
            const holidayName = INDONESIAN_HOLIDAY_NAMES[dStr] || (langMode === 'id' ? 'Hari Libur Nasional' : 'National Holiday');
            holidaysList.push({ date: dStr, name: holidayName });
          }
        }
      }
    });

    // If viewing past or future months specifically
    const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (selectedMonth !== 'All') {
      if (selectedMonth < currentMonthStr) {
        workDaysElapsed = totalWorkingDays;
        workDaysRemaining = 0;
      } else if (selectedMonth > currentMonthStr) {
        workDaysElapsed = 0;
        workDaysRemaining = totalWorkingDays;
      }
    }

    const dailyTargetPace = totalWorkingDays > 0 
      ? Math.round(metrics.totalQty / totalWorkingDays) 
      : 0;

    const dailyCompletedPace = totalWorkingDays > 0
      ? Math.round(metrics.totalCompleted / totalWorkingDays)
      : 0;

    const line1DailyPace = totalWorkingDays > 0
      ? Math.round(metrics.line1Qty / totalWorkingDays)
      : 0;

    const line2DailyPace = totalWorkingDays > 0
      ? Math.round(metrics.line2Qty / totalWorkingDays)
      : 0;

    const line3DailyPace = totalWorkingDays > 0
      ? Math.round(metrics.line3Qty / totalWorkingDays)
      : 0;

    return {
      selectedMonth,
      isAllMonths: selectedMonth === 'All',
      totalCalendarDays,
      totalWorkingDays,
      totalWeekendDays,
      totalHolidays,
      totalCustomOff,
      totalOvertimeDays,
      holidaysList,
      workingDatesList,
      workDaysElapsed,
      workDaysRemaining,
      dailyTargetPace,
      dailyCompletedPace,
      line1DailyPace,
      line2DailyPace,
      line3DailyPace
    };
  }, [selectedMonth, ordersMonths, offDays, ovtDays, metrics.totalQty, metrics.totalCompleted, metrics.line1Qty, metrics.line2Qty, metrics.line3Qty, langMode]);

  // 4. Monthly Scheduled Models Recap per Production Line (based on FG Due Date)
  // Occupancy rules for a working day on a line:
  //   - normal (deliverable) order ........................ occupies its FG due-date day  -> counts 1
  //   - Can't Deliver order ............................... counts 0
  //   - Can't Deliver but moved/delivered next month ...... still occupies the day        -> counts 1
  const scheduledRecap = useMemo(() => {
    const totalWorkDays = workingDaysStats.totalWorkingDays;
    const workingDates = workingDaysStats.workingDatesList || [];
    const workingSet = new Set(workingDates);
    const dueKey = (o: ProductionOrder) => (o.dueDate ? o.dueDate.substring(0, 10) : '');

    const deliverableOrders = filteredOrders.filter(o => !isCantDeliver(o));
    const movedNextMonthOrders = filteredOrders.filter(o => isMovedToNextMonth(o));
    const cantDeliverOrders = filteredOrders.filter(o => isCantDeliver(o) && !isDeliveredNextMonth(o));

    // Orders that take up a day on the line
    const occupyingOrders = [...deliverableOrders, ...movedNextMonthOrders];

    const line1Orders: ProductionOrder[] = [];
    const line2Orders: ProductionOrder[] = [];
    const line3Orders: ProductionOrder[] = [];
    const unmappedOrders: ProductionOrder[] = []; // no line / unknown line -> not counted in any line
    occupyingOrders.forEach(o => {
      const k = getLineKey(o.line);
      if (k === 'line1') line1Orders.push(o);
      else if (k === 'line2') line2Orders.push(o);
      else if (k === 'line3') line3Orders.push(o);
      else unmappedOrders.push(o);
    });

    // Orders due on weekends / holidays / off days: they cannot fill a working day
    const offCalendarOrders = occupyingOrders.filter(o => {
      const d = dueKey(o);
      return !!d && !workingSet.has(d);
    });

    const line1ByDate: Record<string, ProductionOrder[]> = {};
    const line2ByDate: Record<string, ProductionOrder[]> = {};
    const line3ByDate: Record<string, ProductionOrder[]> = {};
    const cantDeliverByDate: Record<string, ProductionOrder[]> = {};

    const addByDate = (map: Record<string, ProductionOrder[]>, o: ProductionOrder) => {
      const d = dueKey(o);
      if (!d) return;
      if (!map[d]) map[d] = [];
      map[d].push(o);
    };
    line1Orders.forEach(o => addByDate(line1ByDate, o));
    line2Orders.forEach(o => addByDate(line2ByDate, o));
    line3Orders.forEach(o => addByDate(line3ByDate, o));
    cantDeliverOrders.forEach(o => addByDate(cantDeliverByDate, o));

    // Working days with at least one occupying order
    const line1WorkDaysCovered = workingDates.filter(d => (line1ByDate[d]?.length || 0) > 0).length;
    const line2WorkDaysCovered = workingDates.filter(d => (line2ByDate[d]?.length || 0) > 0).length;
    const line3WorkDaysCovered = workingDates.filter(d => (line3ByDate[d]?.length || 0) > 0).length;

    const line1OpenDates = workingDates.filter(d => !line1ByDate[d] || line1ByDate[d].length === 0);
    const line2OpenDates = workingDates.filter(d => !line2ByDate[d] || line2ByDate[d].length === 0);
    const line3OpenDates = workingDates.filter(d => !line3ByDate[d] || line3ByDate[d].length === 0);
    const line1OpenDays = line1OpenDates.length;
    const line2OpenDays = line2OpenDates.length;
    const line3OpenDays = line3OpenDates.length;

    const line1LoadPct = totalWorkDays > 0 ? Math.round((line1WorkDaysCovered / totalWorkDays) * 100) : 0;
    const line2LoadPct = totalWorkDays > 0 ? Math.round((line2WorkDaysCovered / totalWorkDays) * 100) : 0;
    const line3LoadPct = totalWorkDays > 0 ? Math.round((line3WorkDaysCovered / totalWorkDays) * 100) : 0;

    const line1UniqueModels = Array.from(new Set(line1Orders.map(o => o.styleCode).filter(Boolean)));
    const line2UniqueModels = Array.from(new Set(line2Orders.map(o => o.styleCode).filter(Boolean)));
    const line3UniqueModels = Array.from(new Set(line3Orders.map(o => o.styleCode).filter(Boolean)));

    // Day-by-day calendar matrix
    const dailyScheduleRows = workingDates.map(dateStr => {
      const dObj = new Date(dateStr + 'T00:00:00');
      const dayName = dObj.toLocaleDateString(langMode === 'id' ? 'id-ID' : 'en-US', { weekday: 'short' });
      const formattedDate = dObj.toLocaleDateString(langMode === 'id' ? 'id-ID' : 'en-US', { day: '2-digit', month: 'short' });
      const l1 = line1ByDate[dateStr] || [];
      const l2 = line2ByDate[dateStr] || [];
      const l3 = line3ByDate[dateStr] || [];
      const cdList = cantDeliverByDate[dateStr] || [];
      // Quantity only counts deliverable orders (moved-to-next-month orders occupy the day but add no qty)
      const totalDayQty = [...l1, ...l2, ...l3]
        .filter(o => !isCantDeliver(o))
        .reduce((sum, o) => sum + (o.quantity || 0), 0);
      return {
        dateStr,
        dayName,
        formattedDate,
        line1Orders: l1,
        line2Orders: l2,
        line3Orders: l3,
        cantDeliverOrders: cdList,
        isLine1Open: l1.length === 0,
        isLine2Open: l2.length === 0,
        isLine3Open: l3.length === 0,
        totalDayQty
      };
    });

    // Days where at least one line is free (matches the "Open Slots Only" table filter)
    const daysWithOpenSlot = dailyScheduleRows.filter(r => r.isLine1Open || r.isLine2Open || r.isLine3Open).length;

    return {
      totalWorkDays,
      workingDates,
      line1Orders,
      line1Count: line1Orders.filter(o => !isCantDeliver(o)).length,
      line1WorkDaysCovered,
      line1OpenDays,
      line1OpenDates,
      line1LoadPct,
      line1UniqueModels,
      line1ByDate,
      line2Orders,
      line2Count: line2Orders.filter(o => !isCantDeliver(o)).length,
      line2WorkDaysCovered,
      line2OpenDays,
      line2OpenDates,
      line2LoadPct,
      line2UniqueModels,
      line2ByDate,
      line3Orders,
      line3Count: line3Orders.filter(o => !isCantDeliver(o)).length,
      line3WorkDaysCovered,
      line3OpenDays,
      line3OpenDates,
      line3LoadPct,
      line3UniqueModels,
      line3ByDate,
      dailyScheduleRows,
      daysWithOpenSlot,
      offCalendarOrders,
      unmappedOrders,
      totalScheduledCount: deliverableOrders.length,
      totalScheduledQty: deliverableOrders.reduce((sum, o) => sum + (o.quantity || 0), 0),
      cantDeliverCount: cantDeliverOrders.length,
      movedNextMonthCount: movedNextMonthOrders.length
    };
  }, [workingDaysStats.totalWorkingDays, workingDaysStats.workingDatesList, filteredOrders, langMode]);

  // Export monthly line schedule to Excel (.xlsx)
  const handleExportScheduleExcel = () => {
    if (!scheduledRecap.dailyScheduleRows || scheduledRecap.dailyScheduleRows.length === 0) return;
    const wb = XLSX.utils.book_new();
    const openText = langMode === 'id' ? 'TERSEDIA / KOSONG' : 'OPEN / AVAILABLE';
    const movedTag = langMode === 'id' ? ' [BULAN DEPAN]' : ' [NEXT MONTH]';
    const fmt = (o: ProductionOrder) =>
      `${toUpperCase(o.orderNumber || o.id)} (${toUpperCase(o.styleCode)}) - ${o.quantity}pcs${isMovedToNextMonth(o) ? movedTag : ''}`;
    const rows = scheduledRecap.dailyScheduleRows.map(row => {
      const l1Models = row.line1Orders.map(fmt).join('; ') || openText;
      const l2Models = row.line2Orders.map(fmt).join('; ') || openText;
      const l3Models = row.line3Orders.map(fmt).join('; ') || openText;
      return {
        [langMode === 'id' ? 'Tanggal' : 'Date']: row.dateStr,
        [langMode === 'id' ? 'Hari' : 'Day']: row.dayName,
        [langMode === 'id' ? 'Line 1 Model Terjadwal' : 'Line 1 Scheduled Models']: l1Models,
        [langMode === 'id' ? 'Status Line 1' : 'Line 1 Status']: row.isLine1Open ? (langMode === 'id' ? 'KOSONG' : 'OPEN') : (langMode === 'id' ? 'TERJADWAL' : 'SCHEDULED'),
        [langMode === 'id' ? 'Line 2 Model Terjadwal' : 'Line 2 Scheduled Models']: l2Models,
        [langMode === 'id' ? 'Status Line 2' : 'Line 2 Status']: row.isLine2Open ? (langMode === 'id' ? 'KOSONG' : 'OPEN') : (langMode === 'id' ? 'TERJADWAL' : 'SCHEDULED'),
        [langMode === 'id' ? 'Line 3 Model Terjadwal' : 'Line 3 Scheduled Models']: l3Models,
        [langMode === 'id' ? 'Status Line 3' : 'Line 3 Status']: row.isLine3Open ? (langMode === 'id' ? 'KOSONG' : 'OPEN') : (langMode === 'id' ? 'TERJADWAL' : 'SCHEDULED'),
        [langMode === 'id' ? 'Total Qty (pcs)' : 'Total Qty (pcs)']: row.totalDayQty
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 14 }, { wch: 10 }, { wch: 45 }, { wch: 15 }, { wch: 45 }, { wch: 15 }, { wch: 45 }, { wch: 15 }, { wch: 15 }];
    const sheetName = `Schedule_${(selectedMonth || 'Month').replace(/[^a-zA-Z0-9_\-]/g, '_')}`.substring(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);

    // Orders that are NOT part of the day matrix (weekend/holiday due date, or no valid line)
    const offSet = new Set(scheduledRecap.offCalendarOrders.map(o => o.id));
    const unmappedSet = new Set(scheduledRecap.unmappedOrders.map(o => o.id));
    const flagged = [...scheduledRecap.offCalendarOrders, ...scheduledRecap.unmappedOrders.filter(o => !offSet.has(o.id))];
    if (flagged.length > 0) {
      const issueRows = flagged.map(o => ({
        'Order ID (PO #)': toUpperCase(o.orderNumber || o.id),
        'Model (Style)': toUpperCase(o.styleCode) || '-',
        'Line': o.line || '-',
        'Due Date': o.dueDate || '-',
        'Qty (pcs)': o.quantity || 0,
        'Issue': [
          offSet.has(o.id) ? (langMode === 'id' ? 'Jatuh tempo di hari non-kerja' : 'Due on non-working day') : '',
          unmappedSet.has(o.id) ? (langMode === 'id' ? 'Line kosong / tidak dikenal' : 'Missing / unknown line') : ''
        ].filter(Boolean).join(' + ')
      }));
      const ws2 = XLSX.utils.json_to_sheet(issueRows);
      ws2['!cols'] = [{ wch: 20 }, { wch: 22 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 40 }];
      XLSX.utils.book_append_sheet(wb, ws2, 'Not_In_Occupancy');
    }

    const datestamp = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `Line_Schedule_${selectedMonth}_${datestamp}.xlsx`);
  };

  // Orders identified as carryovers for the selected month
  const carryoverOrders = useMemo(() => {
    return orders.filter(o => {
      const dueMonth = (o.dueDate || '').substring(0, 7);
      const origDueMonth = (o.originalDueDate || '').substring(0, 7);
      const actFGMonth = (o.actualFGFinishDate || '').substring(0, 7);

      if (selectedMonth === 'All') {
        // Across all months, an order is a carryover if it moved across months or was flagged
        if (origDueMonth && dueMonth && origDueMonth < dueMonth) return true;
        if (actFGMonth && dueMonth && actFGMonth > dueMonth) return true;
        if (o.isCarryover) return true;
        return false;
      }

      // If the order's actual finish was in a LATER month than selectedMonth,
      // it cannot be a carryover in selectedMonth (in selectedMonth it was delayed / delivered next month)
      if (actFGMonth && actFGMonth > selectedMonth && dueMonth <= selectedMonth) {
        return false;
      }

      // Case 1: The order's due date was in an EARLIER month (e.g. July) and carried over into selectedMonth (e.g. August)
      if (dueMonth && dueMonth < selectedMonth) {
        // Finished in selectedMonth (e.g. QamYar0724 due 2026-07-29, finished 2026-08-03)
        if (actFGMonth === selectedMonth) return true;
        // Or explicitly tagged as carryover and active/completed in selectedMonth
        if (o.isCarryover && (!actFGMonth || actFGMonth === selectedMonth)) return true;
        // Or was marked delivered next month in the immediately preceding month
        if (isDeliveredNextMonth(o)) {
          const [dY, dM] = dueMonth.split('-').map(Number);
          const nextDate = new Date(dY, dM, 1);
          const nextMonthStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`;
          if (nextMonthStr === selectedMonth) return true;
        }
      }

      // Case 2: The order's due date is in selectedMonth (e.g. August), but it originated from an earlier month (e.g. July)
      if (dueMonth === selectedMonth) {
        // Originated in an earlier month
        if (origDueMonth && origDueMonth < selectedMonth) return true;
        if (o.isCarryover && origDueMonth && origDueMonth < selectedMonth) return true;
      }

      return false;
    });
  }, [orders, selectedMonth]);

  const carryoverQty = useMemo(() => {
    return carryoverOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);
  }, [carryoverOrders]);

  // Orders due within the next 5 business days (or past due) that have NOT entered Sewing yet
  const nearDueBottleneckOrders = useMemo(() => {
    const todayStr = formatLocalDate(new Date());
    const fiveBizDaysAheadStr = getBusinessDaysAfter(todayStr, 5, offDays, ovtDays, 'fg', ovtConfigs);

    return filteredOrders
      .filter(o => {
        if (isCantDeliver(o)) return false;
        if (!o.dueDate) return false;
        const dueStr = o.dueDate.substring(0, 10);
        if (dueStr > fiveBizDaysAheadStr) return false;
        if (o.actualSewingStart || o.actualFGFinishDate) return false;
        const s = (o.status || '').toLowerCase();
        if (
          s.includes('sew') ||
          s.includes('finish') ||
          s.includes('good') ||
          s.includes('complete') ||
          s.includes('done') ||
          s.includes('fg')
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  }, [filteredOrders, offDays, ovtDays, ovtConfigs]);

  const nearDueBottleneckQty = useMemo(() => {
    return nearDueBottleneckOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);
  }, [nearDueBottleneckOrders]);

  // 3. Stage-wise breakdown (excluding missed/cannot deliver orders)
  const stagesStats = useMemo(() => {
    return processes.map(proc => {
      const procLower = proc.toLowerCase();
      const isFGStage = procLower.includes('good') || procLower.includes('finish') || procLower.includes('complete') || procLower.includes('fg');
      const ordersInStage = filteredOrders.filter(o => o.status === proc && !isCantDeliver(o));
      // Unplanned rules apply ONLY to FG (Finish Good), not to Cutting or Sewing
      const unplannedCount = isFGStage ? ordersInStage.filter(o => o.isUnplanned).length : 0;
      const totalQty = ordersInStage.reduce((sum, o) => sum + (o.quantity || 0), 0);
      return {
        stage: proc,
        count: ordersInStage.length,
        unplannedCount,
        totalQty,
        orders: ordersInStage
      };
    });
  }, [filteredOrders, processes]);

  const missedUnplannedCount = useMemo(() => {
    return filteredOrders.filter(o => isCantDeliver(o) && o.isUnplanned).length;
  }, [filteredOrders]);

  // Calculation of Finish Good timeliness breakdown (Early, On-Time, Late, Can't Deliver)
  const fgTimeliness = useMemo(() => {
    const finalStage = processes[processes.length - 1] || 'Finish Good';
    const fgOrders = filteredOrders.filter(o => (o.status || '').trim().toLowerCase() === finalStage.trim().toLowerCase());
    
    let early = 0;
    let onTime = 0;
    let late = 0;
    const earlyOrders: ProductionOrder[] = [];
    const onTimeOrders: ProductionOrder[] = [];
    const lateOrders: ProductionOrder[] = [];
    const cantDeliverOrders = filteredOrders.filter(o => isCantDeliver(o));
    const cantDeliver = cantDeliverOrders.length;
    
    const d = new Date();
    const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    fgOrders.forEach(o => {
      if (isCantDeliver(o)) {
        return;
      }
      
      const finishDate = o.actualFGFinishDate ? o.actualFGFinishDate.substring(0, 10) : null;
      const dueDate = o.dueDate;
      
      if (finishDate && dueDate) {
        if (finishDate < dueDate) {
          early++;
          earlyOrders.push(o);
        } else if (finishDate === dueDate) {
          onTime++;
          onTimeOrders.push(o);
        } else {
          late++;
          lateOrders.push(o);
        }
      } else if (dueDate) {
        if (dueDate < todayStr) {
          late++;
          lateOrders.push(o);
        } else {
          onTime++;
          onTimeOrders.push(o);
        }
      } else {
        onTime++;
        onTimeOrders.push(o);
      }
    });

    return { 
      early, 
      onTime, 
      late, 
      cantDeliver, 
      total: fgOrders.length,
      earlyOrders,
      onTimeOrders,
      lateOrders,
      cantDeliverOrders
    };
  }, [filteredOrders, processes]);

  // 4. Group by Customer (Top 5)
  const customerStats = useMemo(() => {
    const customerMap: Record<string, { planned: number; completed: number; ordersCount: number }> = {};
    
    filteredOrders.forEach(o => {
      const cust = o.customer || 'Unknown';
      if (!customerMap[cust]) {
        customerMap[cust] = { planned: 0, completed: 0, ordersCount: 0 };
      }
      customerMap[cust].planned += isCantDeliver(o) ? 0 : o.quantity;
      customerMap[cust].completed += isCantDeliver(o) ? 0 : (o.completedQty || 0);
      customerMap[cust].ordersCount += 1;
    });

    return Object.entries(customerMap)
      .map(([name, data]) => ({
        name,
        planned: data.planned,
        completed: data.completed,
        ordersCount: data.ordersCount,
        rate: data.planned > 0 ? Math.round((data.completed / data.planned) * 100) : 0
      }))
      .sort((a, b) => b.planned - a.planned)
      .slice(0, 5);
  }, [filteredOrders]);

  // 5. Group by Style Code (Top 5)
  const styleStats = useMemo(() => {
    const styleMap: Record<string, { planned: number; completed: number; ordersCount: number }> = {};
    
    filteredOrders.forEach(o => {
      const style = o.styleCode || 'N/A';
      if (!styleMap[style]) {
        styleMap[style] = { planned: 0, completed: 0, ordersCount: 0 };
      }
      styleMap[style].planned += isCantDeliver(o) ? 0 : o.quantity;
      styleMap[style].completed += isCantDeliver(o) ? 0 : (o.completedQty || 0);
      styleMap[style].ordersCount += 1;
    });

    return Object.entries(styleMap)
      .map(([code, data]) => ({
        code,
        planned: data.planned,
        completed: data.completed,
        ordersCount: data.ordersCount,
        rate: data.planned > 0 ? Math.round((data.completed / data.planned) * 100) : 0
      }))
      .sort((a, b) => b.planned - a.planned)
      .slice(0, 5);
  }, [filteredOrders]);

  // 6. Group by Style Code (Top 5 by Completed Qty)
  const styleCompletedStats = useMemo(() => {
    const styleMap: Record<string, { planned: number; completed: number; ordersCount: number }> = {};
    
    filteredOrders.forEach(o => {
      const style = o.styleCode || 'N/A';
      if (!styleMap[style]) {
        styleMap[style] = { planned: 0, completed: 0, ordersCount: 0 };
      }
      styleMap[style].planned += isCantDeliver(o) ? 0 : o.quantity;
      styleMap[style].completed += isCantDeliver(o) ? 0 : (o.completedQty || 0);
      styleMap[style].ordersCount += 1;
    });

    return Object.entries(styleMap)
      .map(([code, data]) => ({
        code,
        planned: data.planned,
        completed: data.completed,
        ordersCount: data.ordersCount,
        rate: data.planned > 0 ? Math.round((data.completed / data.planned) * 100) : 0
      }))
      .sort((a, b) => b.completed - a.completed)
      .slice(0, 5);
  }, [filteredOrders]);

  // 7. BCG Portfolio Matrix Snapshot (MoM comparison aligned with Order Trend & BCG Matrix)
  const bcgMatrixData = useMemo(() => {
    const fallbackNow = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const baseMonth = selectedMonth !== 'All'
      ? selectedMonth
      : (ordersMonths[ordersMonths.length - 1] || fallbackNow);

    const [bY, bM] = baseMonth.split('-').map(Number);
    const prevDate = !isNaN(bY) && !isNaN(bM) ? new Date(bY, bM - 2, 1) : new Date();
    const compMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    const fmtMonthShort = (ym: string) => {
      const [y, m] = ym.split('-').map(Number);
      if (isNaN(y) || isNaN(m)) return ym;
      return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'short', year: '2-digit' });
    };

    const styleMap = new Map<string, {
      styleCode: string;
      baseVol: number;
      compVol: number;
      baseOrders: ProductionOrder[];
      allOrders: ProductionOrder[];
    }>();

    orders.forEach(o => {
      const style = (o.styleCode || '').trim();
      if (!style) return;
      const dStr = (o.dueDate || o.startDate || '').substring(0, 7);
      if (dStr !== baseMonth && dStr !== compMonth) return;

      const key = style.toUpperCase();
      if (!styleMap.has(key)) {
        styleMap.set(key, {
          styleCode: style,
          baseVol: 0,
          compVol: 0,
          baseOrders: [],
          allOrders: []
        });
      }
      const entry = styleMap.get(key)!;
      entry.allOrders.push(o);
      if (dStr === baseMonth) {
        entry.baseVol += (o.quantity || 0);
        entry.baseOrders.push(o);
      } else if (dStr === compMonth) {
        entry.compVol += (o.quantity || 0);
      }
    });

    type QuadKey = 'star' | 'question_mark' | 'cash_cow' | 'dog';
    interface BcgNode {
      styleCode: string;
      baseVol: number;
      compVol: number;
      growth: number;
      isNew: boolean;
      quadrant: QuadKey;
      orders: ProductionOrder[];
      x: number;
      y: number;
      r: number;
    }

    const rawNodes: Omit<BcgNode, 'x' | 'y' | 'r'>[] = [];
    let totalBaseVol = 0;

    styleMap.forEach(entry => {
      if (entry.baseVol === 0 && entry.compVol === 0) return;
      totalBaseVol += entry.baseVol;
      const isNew = entry.compVol === 0 && entry.baseVol > 0;
      let growth = 0;
      if (entry.compVol > 0 && entry.baseVol > 0) {
        growth = Math.round(((entry.baseVol - entry.compVol) / entry.compVol) * 1000) / 10;
      } else if (entry.compVol > 0 && entry.baseVol === 0) {
        growth = -100;
      }

      let quadrant: QuadKey = 'dog';
      if (isNew) quadrant = 'question_mark';
      else if (growth > 0) quadrant = 'star';
      else if (growth >= -5 && growth <= 0) quadrant = 'cash_cow';
      else quadrant = 'dog';

      rawNodes.push({
        styleCode: entry.styleCode,
        baseVol: entry.baseVol,
        compVol: entry.compVol,
        growth,
        isNew,
        quadrant,
        orders: entry.baseOrders.length > 0 ? entry.baseOrders : entry.allOrders
      });
    });

    const maxVol = Math.max(1, ...rawNodes.map(n => Math.max(n.baseVol, n.compVol * 0.6)));
    const quadGroups: Record<QuadKey, typeof rawNodes> = {
      star: [],
      question_mark: [],
      cash_cow: [],
      dog: []
    };
    rawNodes
      .sort((a, b) => (b.baseVol || b.compVol) - (a.baseVol || a.compVol))
      .forEach(n => quadGroups[n.quadrant].push(n));

    // Safe inner bounding boxes inside a 680x280 viewBox (leaves top 28px of each quadrant free for header)
    const quadBounds: Record<QuadKey, { x1: number; x2: number; y1: number; y2: number }> = {
      star: { x1: 28, x2: 312, y1: 38, y2: 122 },
      question_mark: { x1: 368, x2: 652, y1: 38, y2: 122 },
      cash_cow: { x1: 28, x2: 312, y1: 178, y2: 262 },
      dog: { x1: 368, x2: 652, y1: 178, y2: 262 }
    };

    const nodes: BcgNode[] = [];

    (Object.keys(quadGroups) as QuadKey[]).forEach(q => {
      const items = quadGroups[q];
      const b = quadBounds[q];
      const spanX = b.x2 - b.x1;
      const spanY = b.y2 - b.y1;

      const placed: BcgNode[] = items.map((node, idx) => {
        const effVol = Math.max(node.baseVol, node.compVol * 0.35);
        const volRatio = Math.pow(effVol / maxVol, 0.45);
        const r = Math.max(5.5, Math.min(16, 5.5 + volRatio * 10.5));

        // Base coordinate from data + golden-angle grid spread so ties don't stack
        const rankRatio = items.length > 1 ? idx / (items.length - 1) : 0.5;
        let xFrac = 0.25 + volRatio * 0.55;
        let yFrac = 0.5;

        if (q === 'star') {
          const gNorm = Math.min(1, Math.max(0, node.growth / 120));
          xFrac = 0.14 + (1 - rankRatio * 0.45) * 0.35 + volRatio * 0.42;
          yFrac = 0.78 - gNorm * 0.55 + ((idx % 3) - 1) * 0.12;
        } else if (q === 'question_mark') {
          xFrac = 0.14 + (1 - rankRatio * 0.5) * 0.35 + volRatio * 0.42;
          yFrac = 0.28 + ((idx % 4) / 3) * 0.52;
        } else if (q === 'cash_cow') {
          const gNorm = Math.min(1, Math.max(0, (node.growth + 5) / 5));
          xFrac = 0.14 + (1 - rankRatio * 0.45) * 0.35 + volRatio * 0.42;
          yFrac = 0.72 - gNorm * 0.45 + ((idx % 3) - 1) * 0.12;
        } else {
          const dropNorm = Math.min(1, Math.max(0, Math.abs(node.growth + 5) / 95));
          xFrac = 0.1 + (1 - rankRatio) * 0.72;
          yFrac = 0.24 + dropNorm * 0.42 + ((idx % 4) - 1.5) * 0.12;
        }

        const x = Math.max(b.x1 + r, Math.min(b.x2 - r, b.x1 + Math.max(0.05, Math.min(0.95, xFrac)) * spanX));
        const y = Math.max(b.y1 + r, Math.min(b.y2 - r, b.y1 + Math.max(0.08, Math.min(0.92, yFrac)) * spanY));
        return { ...node, x, y, r };
      });

      // Lightweight repulsion pass so circles separate cleanly and stay within quadrant safe bounds
      for (let iter = 0; iter < 14; iter++) {
        for (let i = 0; i < placed.length; i++) {
          for (let j = i + 1; j < placed.length; j++) {
            const a = placed[i];
            const c = placed[j];
            const dx = c.x - a.x;
            const dy = c.y - a.y;
            const dist = Math.hypot(dx, dy) || 0.01;
            const minDist = a.r + c.r + 4;
            if (dist < minDist) {
              const push = (minDist - dist) * 0.52;
              const ux = dx / dist;
              const uy = dy / dist;
              a.x -= ux * push;
              a.y -= uy * push;
              c.x += ux * push;
              c.y += uy * push;
            }
          }
        }
        // Clamp every node back inside safe quadrant padding
        for (let i = 0; i < placed.length; i++) {
          const p = placed[i];
          p.x = Math.max(b.x1 + p.r, Math.min(b.x2 - p.r, p.x));
          p.y = Math.max(b.y1 + p.r, Math.min(b.y2 - p.r, p.y));
        }
      }

      nodes.push(...placed);
    });

    const summarize = (q: QuadKey) => {
      const items = nodes.filter(n => n.quadrant === q);
      const vol = items.reduce((s, n) => s + n.baseVol, 0);
      return {
        key: q,
        count: items.length,
        volume: vol,
        sharePct: totalBaseVol > 0 ? Math.round((vol / totalBaseVol) * 100) : 0,
        items
      };
    };

    return {
      baseMonth,
      compMonth,
      baseLabel: fmtMonthShort(baseMonth),
      compLabel: fmtMonthShort(compMonth),
      totalBaseVol,
      nodes,
      quads: {
        star: summarize('star'),
        question_mark: summarize('question_mark'),
        cash_cow: summarize('cash_cow'),
        dog: summarize('dog')
      }
    };
  }, [orders, selectedMonth, ordersMonths]);

  // Filtered rows for the Scheduled Models Recap Modal
  const filteredDailyScheduleRows = useMemo(() => {
    let rows = scheduledRecap.dailyScheduleRows || [];
    if (scheduledModalFilter === 'open') {
      rows = rows.filter(r => r.isLine1Open || r.isLine2Open || r.isLine3Open);
    } else if (scheduledModalFilter === 'line1') {
      rows = rows.filter(r => !r.isLine1Open);
    } else if (scheduledModalFilter === 'line2') {
      rows = rows.filter(r => !r.isLine2Open);
    } else if (scheduledModalFilter === 'line3') {
      rows = rows.filter(r => !r.isLine3Open);
    }
    if (scheduledModalSearch.trim()) {
      const q = scheduledModalSearch.toLowerCase();
      rows = rows.filter(r => {
        if (r.dateStr.includes(q) || r.dayName.toLowerCase().includes(q)) return true;
        const l1Match = r.line1Orders.some(o => 
          (o.orderNumber && o.orderNumber.toLowerCase().includes(q)) ||
          (o.styleCode && o.styleCode.toLowerCase().includes(q)) ||
          (o.customer && o.customer.toLowerCase().includes(q))
        );
        if (l1Match) return true;
        const l2Match = r.line2Orders.some(o => 
          (o.orderNumber && o.orderNumber.toLowerCase().includes(q)) ||
          (o.styleCode && o.styleCode.toLowerCase().includes(q)) ||
          (o.customer && o.customer.toLowerCase().includes(q))
        );
        if (l2Match) return true;
        const l3Match = r.line3Orders.some(o => 
          (o.orderNumber && o.orderNumber.toLowerCase().includes(q)) ||
          (o.styleCode && o.styleCode.toLowerCase().includes(q)) ||
          (o.customer && o.customer.toLowerCase().includes(q))
        );
        return l3Match;
      });
    }
    return rows;
  }, [scheduledRecap.dailyScheduleRows, scheduledModalFilter, scheduledModalSearch]);

  return (
    <div className="space-y-4" id="operations-dashboard-main">
      
      {/* Title & Filter Control Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-3.5 shadow-3xs flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <h2 className="text-sm font-black text-slate-900 tracking-tight flex items-center space-x-2">
          <span className="h-4.5 w-1.5 rounded-full bg-indigo-600 inline-block"></span>
          <span>{t('ops_dashboard_summary', 'Operations Dashboard & Performance Summary')}</span>
        </h2>

        {/* Month Filter & Working Days Selector Bar */}
        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          {/* Working Days Pill in Header Bar */}
          <div 
            onClick={() => {
              if (workingDaysStats.holidaysList.length > 0) {
                setShowHolidaysDetail(true);
              }
            }}
            className={`flex items-center space-x-2 bg-indigo-50/80 border border-indigo-200/80 px-3 py-1.5 rounded-xl text-[11px] font-bold text-indigo-900 shadow-3xs transition-all ${
              workingDaysStats.holidaysList.length > 0 ? 'cursor-pointer hover:bg-indigo-100/80 hover:border-indigo-300' : ''
            }`}
            title={
              workingDaysStats.holidaysList.length > 0
                ? (langMode === 'id' ? 'Klik untuk melihat kalender hari libur & jam kerja' : 'Click to view holiday breakdown & working calendar')
                : (langMode === 'id' ? 'Total hari kerja efektif dan target laju produksi harian' : 'Effective manufacturing working days and daily required target pace')
            }
          >
            <Calendar size={13} className="text-indigo-600 shrink-0" />
            <span>
              <strong className="text-indigo-950 font-black">{workingDaysStats.totalWorkingDays}</strong>{' '}
              <span className="text-[10px] text-indigo-700 uppercase font-semibold">
                {langMode === 'id' ? 'Hari Kerja' : 'Working Days'}
              </span>
            </span>
            <span className="text-indigo-300">|</span>
            <span className="text-[10px] text-indigo-700 font-mono font-black">
              {workingDaysStats.dailyTargetPace.toLocaleString()} pcs/{langMode === 'id' ? 'hari' : 'day'}
            </span>
          </div>

          <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 px-2 py-1 rounded-xl text-[11px] font-bold text-slate-600">
            <Filter size={12} className="text-slate-400 shrink-0" />
            <span className="shrink-0">{langMode === 'id' ? 'Bulan:' : 'Month:'}</span>
            <YearMonthPicker
              value={selectedMonth}
              onChange={setSelectedMonth}
              availableMonths={monthOptions.map(opt => opt.id)}
              variant="dropdown"
              langMode={langMode}
              triggerClassName="bg-transparent border-0 py-0.5 px-1 shadow-none text-slate-800 font-extrabold"
            />
          </div>

          <BuyerFilterSelect
            id="dashboard-buyer-filter"
            value={selectedBuyer}
            onChange={setSelectedBuyer}
            buyers={buyerOptions.buyers}
            includeNoBuyer={buyerOptions.includeNoBuyer}
            variant="inline"
          />

          {(selectedMonth !== 'All' || selectedBuyer !== ALL_BUYERS_VALUE) && (
            <button
              onClick={() => {
                setSelectedMonth('All');
                setSelectedBuyer(ALL_BUYERS_VALUE);
              }}
              className="text-[10px] font-extrabold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-xl border border-indigo-100 cursor-pointer transition-colors"
            >
              {langMode === 'id' ? 'Riset Filter' : 'Reset Filter'}
            </button>
          )}
        </div>
      </div>

      {/* KPI Overview Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        
        {/* Total Production Batches */}
        <div
          onClick={() => handleOpenOrderModal(langMode === 'id' ? `Semua Batch (${selectedMonth})` : `All Batches (${selectedMonth})`, filteredOrders)}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-3xs flex flex-col justify-between hover:border-indigo-300 hover:shadow-xs transition-all group cursor-pointer"
          title={langMode === 'id' ? 'Klik untuk melihat semua daftar pesanan' : 'Click to inspect all orders in this period'}
        >
          <div className="flex justify-between items-start">
            <div className="space-y-0.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">{t('total_batches', 'Total Batches')}</span>
              <span className="text-2xl font-black text-slate-900 tracking-tight group-hover:text-indigo-600 transition-colors">
                {metrics.totalOrders}
              </span>
            </div>
            <div className="h-8 w-8 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <Activity size={15} className="stroke-[2.2]" />
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
            <span className="text-slate-500">{langMode === 'id' ? 'Prioritas Tinggi Aktif:' : 'High Priority:'}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleOpenOrderModal(
                  langMode === 'id' ? `Pesanan Prioritas Tinggi (${selectedMonth})` : `High Priority Orders (${selectedMonth})`,
                  filteredOrders.filter(o => o.priority === 'High')
                );
              }}
              className="bg-rose-50 hover:bg-rose-100 text-rose-600 font-extrabold px-1.5 py-0.5 rounded border border-rose-150 transition-colors cursor-pointer"
              title={langMode === 'id' ? 'Klik untuk melihat pesanan prioritas tinggi' : 'Click to inspect high priority orders'}
            >
              {metrics.highPriorityCount} {langMode === 'id' ? 'Order' : 'Orders'}
            </button>
          </div>
        </div>

        {/* Total Target Quantity */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-3xs flex flex-col justify-between hover:border-slate-350 transition-all">
          <div className="flex justify-between items-start">
            <div className="space-y-0.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">{t('planned_target_qty', 'Planned Target Qty')}</span>
              <span className="text-2xl font-black text-slate-900 tracking-tight">
                {metrics.totalQty.toLocaleString()} <span className="text-[10px] text-slate-450 font-semibold">pcs</span>
              </span>
            </div>
            <div className="h-8 w-8 rounded-xl bg-sky-50 border border-sky-100/70 flex items-center justify-center text-sky-600 shrink-0">
              <Scissors size={15} className="stroke-[2.2]" />
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
            <span className="text-slate-500">{langMode === 'id' ? 'Selesai:' : 'Completed:'}</span>
            <span className="text-slate-800 font-bold">
              {metrics.totalCompleted.toLocaleString()} pcs
            </span>
          </div>
        </div>

        {/* Overall Completion Rate */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-3xs flex flex-col justify-between hover:border-slate-350 transition-all">
          <div className="flex justify-between items-start">
            <div className="space-y-0.5 w-full mr-2">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">{t('overall_completion_rate', 'Overall Completion')}</span>
              <div className="flex items-baseline space-x-1.5">
                <span className="text-2xl font-black text-slate-900 tracking-tight">
                  {metrics.completionRate}%
                </span>
                <span className="text-[10px] text-slate-400 font-semibold">{langMode === 'id' ? 'selesai' : 'completed'}</span>
              </div>
            </div>
            <div className="h-8 w-8 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
              <CheckCircle2 size={15} className="stroke-[2.2]" />
            </div>
          </div>
          
          <div className="mt-3">
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden p-0.5">
              <div 
                className="bg-emerald-500 h-full rounded-full transition-all duration-500 ease-out" 
                style={{ width: `${metrics.completionRate}%` }}
              />
            </div>
          </div>
        </div>

        {/* Unplanned / Cannot Deliver Categories */}
        <div
          onClick={() => handleOpenOrderModal(langMode === 'id' ? `Pesanan Sisipan / Unplanned (${selectedMonth})` : `Unplanned Orders (${selectedMonth})`, metrics.unplannedOrdersList)}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-3xs flex flex-col justify-between hover:border-purple-300 hover:shadow-xs transition-all cursor-pointer group"
          title={langMode === 'id' ? 'Klik untuk melihat daftar pesanan sisipan' : 'Click to inspect unplanned orders'}
        >
          <div className="flex justify-between items-start">
            <div className="space-y-0.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">{t('unplanned_orders', 'Unplanned Orders')}</span>
              <span className="text-2xl font-black text-purple-750 tracking-tight group-hover:text-purple-700 transition-colors">
                {metrics.unplannedCount} <span className="text-xs font-semibold text-slate-400">{langMode === 'id' ? 'batch' : 'batches'}</span>
              </span>
            </div>
            <div className="h-8 w-8 rounded-xl bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-600 shrink-0">
              <Sparkles size={15} className="stroke-[2.2]" />
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
            <span className="text-slate-500">{langMode === 'id' ? 'Jumlah Sisipan:' : 'Unplanned Qty:'}</span>
            <span className="bg-purple-50 text-purple-700 font-extrabold px-1.5 py-0.5 rounded border border-purple-100">
              {metrics.totalUnplannedQty.toLocaleString()} pcs
            </span>
          </div>
        </div>

      </div>
      {/* Main Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        
        {/* Stage-wise Active Batches / Current Cards on Each Stage */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-4 shadow-3xs flex flex-col justify-between">
          <div className="flex-1 flex flex-col">
            <div className="flex justify-between items-center mb-3 gap-2">
              <h3 className="text-xs font-black text-slate-900 uppercase tracking-tight">{t('active_cards_by_stage', 'Active Cards by Stage')}</h3>
              <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                {stagesStats.reduce((s, x) => s + x.count, 0)} {langMode === 'id' ? 'Kartu' : 'Cards'} · {stagesStats.reduce((s, x) => s + x.totalQty, 0).toLocaleString()} pcs
              </span>
            </div>

            {/* Top Row: 4 Primary Workflow Stages */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
              {stagesStats.map((item) => {
                let statusBadge = 'bg-slate-100 text-slate-700 border-slate-200';
                let barColor = '#4f46e5';
                let stageLabel = item.stage;
                const procLower = item.stage.toLowerCase();
                if (procLower.includes('cut')) {
                  statusBadge = 'bg-sky-50 text-sky-700 border-sky-200/80';
                  barColor = '#0284c7';
                  if (langMode === 'id') stageLabel = 'CUTTING';
                } else if (procLower.includes('sew')) {
                  statusBadge = 'bg-amber-50 text-amber-700 border-amber-200/80';
                  barColor = '#d97706';
                  if (langMode === 'id') stageLabel = 'SEWING';
                } else if (procLower.includes('good') || procLower.includes('finish') || procLower.includes('complete')) {
                  statusBadge = 'bg-emerald-50 text-emerald-700 border-emerald-200/80';
                  barColor = '#059669';
                  if (langMode === 'id') stageLabel = 'FINISH GOOD';
                } else if (procLower.includes('start')) {
                  statusBadge = 'bg-indigo-50 text-indigo-700 border-indigo-200/80';
                  barColor = '#4f46e5';
                  if (langMode === 'id') stageLabel = 'START';
                } else {
                  statusBadge = 'bg-indigo-50 text-indigo-700 border-indigo-200/80';
                  barColor = '#4f46e5';
                }

                const stagePct = metrics.totalOrders > 0 ? Math.round((item.count / metrics.totalOrders) * 100) : 0;

                return (
                  <div
                    key={item.stage}
                    onClick={() => handleOpenOrderModal(`${item.stage} Orders`, item.orders)}
                    className="bg-slate-50/75 rounded-xl border border-slate-200/90 p-3.5 sm:p-4 flex flex-col justify-between hover:border-indigo-300 hover:bg-white hover:shadow-xs transition-all cursor-pointer group"
                    title={`Click to view list of ${item.stage} orders`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-black uppercase tracking-wider whitespace-nowrap ${statusBadge}`}>
                        {stageLabel}
                      </span>
                      <span className="text-[11px] font-extrabold text-slate-400 tabular-nums shrink-0">
                        {stagePct}%
                      </span>
                    </div>

                    <div className="my-3">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight tabular-nums leading-none group-hover:text-indigo-600 transition-colors">
                          {item.count}
                        </span>
                        <span className="text-[11px] text-slate-400 font-bold uppercase tracking-wider">
                          {langMode === 'id' ? 'Kartu' : (item.count === 1 ? 'Card' : 'Cards')}
                        </span>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-1.5 flex-wrap">
                        <span className="text-xs font-mono font-bold text-slate-700 tabular-nums">
                          {item.totalQty.toLocaleString()} pcs
                        </span>
                        {!procLower.includes('start') && item.unplannedCount > 0 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenOrderModal(`Unplanned Orders (${item.stage})`, item.orders.filter(o => o.isUnplanned));
                            }}
                            title="Click to view list of unplanned orders"
                            className="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold border inline-flex items-center gap-1 whitespace-nowrap bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100 transition-colors cursor-pointer"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-purple-500" />
                            <span>{langMode === 'id' ? `Sisipan ${item.unplannedCount}` : `Unplan ${item.unplannedCount}`}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${metrics.totalOrders > 0 ? (item.count / metrics.totalOrders) * 100 : 0}%`,
                          backgroundColor: barColor
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Row: Finish Good Timeliness & Can't Deliver */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mt-3">
              {/* Finish Good Timeliness Breakdown */}
              <div className="md:col-span-7 bg-slate-50/75 rounded-xl border border-slate-200/90 p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10.5px] font-black text-slate-600 uppercase tracking-wider">
                    {langMode === 'id' ? 'Ketepatan Finish Good' : 'Finish Good Delivery Mix'}
                  </span>
                  <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                    {fgTimeliness.early + fgTimeliness.onTime + fgTimeliness.late} {langMode === 'id' ? 'Batch' : 'Completed'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => handleOpenOrderModal('Early Finish Orders', fgTimeliness.earlyOrders)}
                    title="Click to view list of early finish orders"
                    className="bg-white rounded-lg border border-indigo-200/80 px-2.5 py-2 flex items-center justify-between gap-1 hover:border-indigo-400 hover:bg-indigo-50/50 transition-all cursor-pointer"
                  >
                    <span className="text-[10.5px] font-extrabold text-indigo-600 uppercase tracking-wide whitespace-nowrap">
                      {langMode === 'id' ? 'Awal' : 'Early'}
                    </span>
                    <span className="text-lg font-black text-slate-900 tabular-nums leading-none">
                      {fgTimeliness.early}
                    </span>
                  </button>
                  <button
                    onClick={() => handleOpenOrderModal('On-Time Finish Orders', fgTimeliness.onTimeOrders)}
                    title="Click to view list of on-time finish orders"
                    className="bg-white rounded-lg border border-emerald-200/80 px-2.5 py-2 flex items-center justify-between gap-1 hover:border-emerald-400 hover:bg-emerald-50/50 transition-all cursor-pointer"
                  >
                    <span className="text-[10.5px] font-extrabold text-emerald-600 uppercase tracking-wide whitespace-nowrap">
                      {langMode === 'id' ? 'Tepat' : 'On-Time'}
                    </span>
                    <span className="text-lg font-black text-slate-900 tabular-nums leading-none">
                      {fgTimeliness.onTime}
                    </span>
                  </button>
                  <button
                    onClick={() => handleOpenOrderModal('Late Finish Orders', fgTimeliness.lateOrders)}
                    title="Click to view list of late finish orders"
                    className="bg-white rounded-lg border border-rose-200/80 px-2.5 py-2 flex items-center justify-between gap-1 hover:border-rose-400 hover:bg-rose-50/50 transition-all cursor-pointer"
                  >
                    <span className="text-[10.5px] font-extrabold text-rose-600 uppercase tracking-wide whitespace-nowrap">
                      {langMode === 'id' ? 'Telat' : 'Late'}
                    </span>
                    <span className="text-lg font-black text-slate-900 tabular-nums leading-none">
                      {fgTimeliness.late}
                    </span>
                  </button>
                </div>
              </div>

              {/* Dedicated Horizontal Card for "Can't Deliver" */}
              <div
                onClick={() => handleOpenOrderModal("Can't Deliver Orders", fgTimeliness.cantDeliverOrders)}
                className="md:col-span-5 bg-rose-50/35 rounded-xl border border-rose-200/80 p-3.5 flex flex-col justify-between hover:border-rose-300 hover:bg-rose-50/60 hover:shadow-xs transition-all cursor-pointer group"
                title="Click to view list of Can't Deliver orders"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-md border text-[10px] font-black uppercase tracking-wider bg-rose-50 text-rose-700 border-rose-200 whitespace-nowrap">
                    {langMode === 'id' ? 'TIDAK DAPAT DIKIRIM' : "CAN'T DELIVER"}
                  </span>
                  <span className="text-[11px] font-extrabold text-rose-400 tabular-nums">
                    {metrics.totalOrders > 0 ? Math.round((metrics.missedCount / metrics.totalOrders) * 100) : 0}%
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2 my-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl sm:text-3xl font-black text-rose-600 tracking-tight tabular-nums leading-none group-hover:text-rose-700 transition-colors">
                      {metrics.missedCount}
                    </span>
                    <span className="text-[11px] text-rose-400 font-bold uppercase tracking-wider">
                      {langMode === 'id' ? 'Terlewat' : 'Missed'}
                    </span>
                  </div>
                  <span className="text-xs font-mono font-bold text-slate-700 bg-white px-2 py-0.5 rounded-md border border-rose-200/80 tabular-nums">
                    {metrics.totalMissedQty.toLocaleString()} pcs
                  </span>
                </div>

                <div className="w-full bg-rose-100 h-1.5 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500 bg-rose-500"
                    style={{
                      width: `${metrics.totalOrders > 0 ? (metrics.missedCount / metrics.totalOrders) * 100 : 0}%`
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Line 1 vs Line 2 Comparative Performance */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-3xs flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-tight mb-2.5 flex items-center space-x-1.5">
              <span>{t('line_comparison', 'Production Line Comparison')}</span>
            </h3>
            
            <div className="space-y-2">
              
              {/* Line 1 */}
              <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-3 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-extrabold text-slate-800 text-[11px] flex items-center space-x-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-600"></span>
                    <span>{langMode === 'id' ? 'Kinerja Line 1' : 'Line 1 Performance'}</span>
                  </span>
                  <span className="text-[10px] bg-indigo-50 text-indigo-700 font-extrabold px-1.5 py-0.5 rounded-md">
                    {metrics.line1Count} {langMode === 'id' ? 'Batch' : 'Batches'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-500">
                  <div>
                    <span className="block text-[8px] uppercase font-bold text-slate-400">{langMode === 'id' ? 'Total Rencana' : 'Total Planned'}</span>
                    <span className="text-xs font-mono font-bold text-slate-800">{metrics.line1Qty.toLocaleString()} pcs</span>
                  </div>
                  <div>
                    <span className="block text-[8px] uppercase font-bold text-slate-400">{langMode === 'id' ? 'Jumlah Selesai' : 'Completed Qty'}</span>
                    <span className="text-xs font-mono font-bold text-emerald-600">{metrics.line1Completed.toLocaleString()} pcs</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-bold text-slate-600">
                    <span>{langMode === 'id' ? 'Tingkat Penyelesaian' : 'Completion Rate'}</span>
                    <span className="text-indigo-600 font-black">{metrics.line1Rate}%</span>
                  </div>
                  <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                    <div 
                      className="bg-indigo-600 h-full rounded-full transition-all duration-300" 
                      style={{ width: `${metrics.line1Rate}%` }}
                    />
                  </div>
                </div>
                <div className="pt-0.5 flex items-center justify-between text-[9px] text-slate-400 font-medium">
                  <span>{langMode === 'id' ? 'Laju Harian Diperlukan:' : 'Daily Required Pace:'}</span>
                  <span className="font-mono font-bold text-slate-700">~{workingDaysStats.line1DailyPace.toLocaleString()} pcs/{langMode === 'id' ? 'hari' : 'day'}</span>
                </div>
              </div>

              {/* Line 2 */}
              <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-3 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-extrabold text-slate-800 text-[11px] flex items-center space-x-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-purple-600"></span>
                    <span>{langMode === 'id' ? 'Kinerja Line 2' : 'Line 2 Performance'}</span>
                  </span>
                  <span className="text-[10px] bg-purple-50 text-purple-700 font-extrabold px-1.5 py-0.5 rounded-md">
                    {metrics.line2Count} {langMode === 'id' ? 'Batch' : 'Batches'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-500">
                  <div>
                    <span className="block text-[8px] uppercase font-bold text-slate-400">{langMode === 'id' ? 'Total Rencana' : 'Total Planned'}</span>
                    <span className="text-xs font-mono font-bold text-slate-800">{metrics.line2Qty.toLocaleString()} pcs</span>
                  </div>
                  <div>
                    <span className="block text-[8px] uppercase font-bold text-slate-400">{langMode === 'id' ? 'Jumlah Selesai' : 'Completed Qty'}</span>
                    <span className="text-xs font-mono font-bold text-emerald-600">{metrics.line2Completed.toLocaleString()} pcs</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-bold text-slate-600">
                    <span>{langMode === 'id' ? 'Tingkat Penyelesaian' : 'Completion Rate'}</span>
                    <span className="text-purple-600 font-black">{metrics.line2Rate}%</span>
                  </div>
                  <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                    <div 
                      className="bg-purple-600 h-full rounded-full transition-all duration-300" 
                      style={{ width: `${metrics.line2Rate}%` }}
                    />
                  </div>
                </div>
                <div className="pt-0.5 flex items-center justify-between text-[9px] text-slate-400 font-medium">
                  <span>{langMode === 'id' ? 'Laju Harian Diperlukan:' : 'Daily Required Pace:'}</span>
                  <span className="font-mono font-bold text-slate-700">~{workingDaysStats.line2DailyPace.toLocaleString()} pcs/{langMode === 'id' ? 'hari' : 'day'}</span>
                </div>
              </div>

              {/* Line 3 */}
              <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-3 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-extrabold text-slate-800 text-[11px] flex items-center space-x-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-600"></span>
                    <span>{langMode === 'id' ? 'Kinerja Line 3' : 'Line 3 Performance'}</span>
                  </span>
                  <span className="text-[10px] bg-amber-50 text-amber-700 font-extrabold px-1.5 py-0.5 rounded-md">
                    {metrics.line3Count} {langMode === 'id' ? 'Batch' : 'Batches'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-500">
                  <div>
                    <span className="block text-[8px] uppercase font-bold text-slate-400">{langMode === 'id' ? 'Total Rencana' : 'Total Planned'}</span>
                    <span className="text-xs font-mono font-bold text-slate-800">{metrics.line3Qty.toLocaleString()} pcs</span>
                  </div>
                  <div>
                    <span className="block text-[8px] uppercase font-bold text-slate-400">{langMode === 'id' ? 'Jumlah Selesai' : 'Completed Qty'}</span>
                    <span className="text-xs font-mono font-bold text-emerald-600">{metrics.line3Completed.toLocaleString()} pcs</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-bold text-slate-600">
                    <span>{langMode === 'id' ? 'Tingkat Penyelesaian' : 'Completion Rate'}</span>
                    <span className="text-amber-600 font-black">{metrics.line3Rate}%</span>
                  </div>
                  <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                    <div 
                      className="bg-amber-600 h-full rounded-full transition-all duration-300" 
                      style={{ width: `${metrics.line3Rate}%` }}
                    />
                  </div>
                </div>
                <div className="pt-0.5 flex items-center justify-between text-[9px] text-slate-400 font-medium">
                  <span>{langMode === 'id' ? 'Laju Harian Diperlukan:' : 'Daily Required Pace:'}</span>
                  <span className="font-mono font-bold text-slate-700">~{workingDaysStats.line3DailyPace.toLocaleString()} pcs/{langMode === 'id' ? 'hari' : 'day'}</span>
                </div>
              </div>

            </div>
          </div>

          {/* Simple distribution ratio */}
          <div className="mt-3 pt-3 border-t border-slate-100 space-y-1.5">
            <span className="text-[10px] font-extrabold text-slate-450 uppercase tracking-wider block">{langMode === 'id' ? 'Rasio Alokasi Kuantitas' : 'Quantity Allocation Ratio'}</span>
            {(() => {
              const totalLinesQty = metrics.line1Qty + metrics.line2Qty + metrics.line3Qty;
              const line1Ratio = totalLinesQty > 0 ? Math.round((metrics.line1Qty / totalLinesQty) * 100) : 34;
              const line2Ratio = totalLinesQty > 0 ? Math.round((metrics.line2Qty / totalLinesQty) * 100) : 33;
              const line3Ratio = Math.max(0, 100 - line1Ratio - line2Ratio);
              return (
                <div className="h-3.5 w-full rounded-md overflow-hidden flex font-mono text-[9px] font-black text-white">
                  {metrics.line1Qty > 0 && (
                    <div 
                      className="bg-indigo-600 h-full flex items-center justify-center transition-all" 
                      style={{ width: `${line1Ratio}%` }}
                      title={`Line 1: ${line1Ratio}% (${metrics.line1Qty.toLocaleString()} pcs)`}
                    >
                      {line1Ratio >= 10 ? `L1 ${line1Ratio}%` : `${line1Ratio}%`}
                    </div>
                  )}
                  {metrics.line2Qty > 0 && (
                    <div 
                      className="bg-purple-600 h-full flex items-center justify-center transition-all" 
                      style={{ width: `${line2Ratio}%` }}
                      title={`Line 2: ${line2Ratio}% (${metrics.line2Qty.toLocaleString()} pcs)`}
                    >
                      {line2Ratio >= 10 ? `L2 ${line2Ratio}%` : `${line2Ratio}%`}
                    </div>
                  )}
                  {metrics.line3Qty > 0 && (
                    <div 
                      className="bg-amber-600 h-full flex items-center justify-center transition-all" 
                      style={{ width: `${line3Ratio}%` }}
                      title={`Line 3: ${line3Ratio}% (${metrics.line3Qty.toLocaleString()} pcs)`}
                    >
                      {line3Ratio >= 10 ? `L3 ${line3Ratio}%` : `${line3Ratio}%`}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Line Schedule & Capacity Recap Link */}
          <div className="mt-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setScheduledModalFilter('all');
                setShowScheduledRecapModal(true);
              }}
              className="w-full flex flex-wrap items-center justify-between gap-2 bg-purple-50/70 hover:bg-purple-100/90 border border-purple-200/80 px-3 py-2 rounded-xl text-[10.5px] font-bold text-purple-900 shadow-3xs transition-all cursor-pointer group"
              title={langMode === 'id' ? 'Klik untuk melihat rincian hari terisi & hari kosong ketiga line' : 'Click to inspect occupied and empty workdays for all 3 lines'}
            >
              <div className="flex items-center space-x-2 min-w-0">
                <Layers size={13} className="text-purple-600 shrink-0 group-hover:scale-110 transition-transform" />
                <span className="font-extrabold text-slate-800 truncate">{langMode === 'id' ? 'Jadwal & Kapasitas Line:' : 'Line Schedule & Capacity:'}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] shrink-0 font-medium">
                <span><strong className="text-indigo-700 font-extrabold">L1:</strong> {scheduledRecap.line1WorkDaysCovered} {langMode === 'id' ? 'Terisi' : 'Occ'} • <strong className={scheduledRecap.line1OpenDays > 0 ? "text-rose-600 font-black" : "text-emerald-700"}>{scheduledRecap.line1OpenDays} {langMode === 'id' ? 'Kosong' : 'Empty'}</strong></span>
                <span className="text-purple-300">|</span>
                <span><strong className="text-purple-700 font-extrabold">L2:</strong> {scheduledRecap.line2WorkDaysCovered} {langMode === 'id' ? 'Terisi' : 'Occ'} • <strong className={scheduledRecap.line2OpenDays > 0 ? "text-rose-600 font-black" : "text-emerald-700"}>{scheduledRecap.line2OpenDays} {langMode === 'id' ? 'Kosong' : 'Empty'}</strong></span>
                <span className="text-purple-300">|</span>
                <span><strong className="text-amber-700 font-extrabold">L3:</strong> {scheduledRecap.line3WorkDaysCovered} {langMode === 'id' ? 'Terisi' : 'Occ'} • <strong className={scheduledRecap.line3OpenDays > 0 ? "text-rose-600 font-black" : "text-emerald-700"}>{scheduledRecap.line3OpenDays} {langMode === 'id' ? 'Kosong' : 'Empty'}</strong></span>
              </div>
            </button>
          </div>

        </div>

      </div>

      {/* Operational Exceptions & Top Styles Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        
        {/* Production Schedule Alerts & Exceptions */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-3xs flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-tight flex items-center space-x-1.5">
              <AlertTriangle size={14} className="text-amber-500" />
              <span>{t('schedule_alerts', 'Schedule Exceptions & Critical Alerts')}</span>
            </h3>
            <span className="text-[10px] font-bold text-slate-400">
              {metrics.missedCount + carryoverOrders.length + nearDueBottleneckOrders.length} {langMode === 'id' ? 'item' : 'flagged'}
            </span>
          </div>

          {/* 3-Card Critical Exception Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-3">
            {/* Can't Deliver */}
            <div 
              onClick={() => handleOpenOrderModal(langMode === 'id' ? 'Daftar Pesanan Tidak Dapat Dikirim' : "Can't Deliver Orders", metrics.missedOrdersList)}
              className="bg-rose-50/70 hover:bg-rose-100/80 transition-all cursor-pointer rounded-xl border border-rose-200/90 p-2.5 flex flex-col justify-between group shadow-3xs"
              title={langMode === 'id' ? 'Klik untuk melihat daftar pesanan gagal kirim' : "Click to inspect can't deliver orders"}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-black uppercase text-rose-700 tracking-wider flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-rose-500 shrink-0 group-hover:scale-125 transition-transform" />
                  {t('cant_deliver', "Can't Deliver")}
                </span>
                <span className="text-base font-black text-rose-700 leading-none">{metrics.missedCount}</span>
              </div>
              <div className="mt-1.5 text-[11px] font-extrabold text-rose-600/90 font-mono">
                {metrics.totalMissedQty.toLocaleString()} pcs
              </div>
            </div>

            {/* Carryovers */}
            <div 
              onClick={() => handleOpenOrderModal(langMode === 'id' ? 'Daftar Pesanan Limpahan (Carryover)' : 'Carryover Orders', carryoverOrders)}
              className="bg-amber-50/70 hover:bg-amber-100/80 transition-all cursor-pointer rounded-xl border border-amber-200/90 p-2.5 flex flex-col justify-between group shadow-3xs"
              title={langMode === 'id' ? 'Klik untuk melihat daftar pesanan limpahan' : 'Click to inspect carryover orders'}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-black uppercase text-amber-700 tracking-wider flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0 group-hover:scale-125 transition-transform" />
                  {langMode === 'id' ? 'Limpahan' : 'Carryovers'}
                </span>
                <span className="text-base font-black text-amber-700 leading-none">{carryoverOrders.length}</span>
              </div>
              <div className="mt-1.5 text-[11px] font-extrabold text-amber-600/90 font-mono">
                {carryoverQty.toLocaleString()} pcs
              </div>
            </div>

            {/* Near-Due Bottleneck (≤5 Working Days & Not in Sewing) */}
            <div 
              onClick={() => handleOpenOrderModal(langMode === 'id' ? 'Bottleneck ≤5 Hari Kerja (Belum Sewing)' : 'Near-Due Bottleneck (≤5d · Not in Sewing)', nearDueBottleneckOrders)}
              className="bg-indigo-50/70 hover:bg-indigo-100/80 transition-all cursor-pointer rounded-xl border border-indigo-200/90 p-2.5 flex flex-col justify-between group shadow-3xs"
              title={langMode === 'id' ? 'Pesanan jatuh tempo ≤5 hari kerja yang belum masuk tahap Sewing' : 'Orders due within 5 working days (or past due) not yet in Sewing'}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-black uppercase text-indigo-700 tracking-wider flex items-center gap-1.5">
                  <Clock size={11} className="text-indigo-600 shrink-0" />
                  {langMode === 'id' ? 'Bottleneck ≤5d' : 'Bottleneck ≤5d'}
                </span>
                <span className="text-base font-black text-indigo-700 leading-none">{nearDueBottleneckOrders.length}</span>
              </div>
              <div className="mt-1.5 text-[11px] font-extrabold text-indigo-600/90 font-mono">
                {nearDueBottleneckQty.toLocaleString()} pcs
              </div>
            </div>
          </div>

          <div className="flex-1 flex flex-col min-h-0">
            {(() => {
              const missedWithReason = filteredOrders.filter(o => isCantDeliver(o) && (o.missedReason || isDeliveredNextMonth(o)));
              const todayStr = formatLocalDate(new Date());
              return (
                <>
                  <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                    <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/70 text-[10px] font-extrabold">
                      <button
                        type="button"
                        onClick={() => setExceptionTab('delays')}
                        className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                          exceptionTab === 'delays' ? 'bg-white text-rose-700 shadow-3xs' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {langMode === 'id' ? 'Alasan Gagal Kirim' : 'Delay Remarks'} ({missedWithReason.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setExceptionTab('bottlenecks')}
                        className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                          exceptionTab === 'bottlenecks' ? 'bg-white text-indigo-700 shadow-3xs' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {langMode === 'id' ? 'Watchlist Bottleneck' : 'Bottleneck Watchlist'} ({nearDueBottleneckOrders.length})
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-thin max-h-[250px]">
                    {exceptionTab === 'delays' ? (
                      missedWithReason.length === 0 ? (
                        <div className="text-center py-8 text-[10.5px] text-slate-400 font-semibold bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                          {langMode === 'id' ? 'Tidak ada catatan keterlambatan kritis untuk bulan ini.' : 'No critical delay remarks logged for this month.'}
                        </div>
                      ) : (
                        missedWithReason.map(o => {
                          const isDelivNext = isDeliveredNextMonth(o);
                          const reasonText = getOrderDisplayReason(o, langMode) || (langMode === 'id' ? 'Tidak Dapat Dikirim' : 'Cannot Deliver');
                          return (
                            <button
                              key={o.id}
                              type="button"
                              onClick={() => setSelectedMiniOrder(o)}
                              className="w-full text-left bg-slate-50/70 hover:bg-indigo-50/50 border border-slate-200/70 hover:border-indigo-300 rounded-xl p-2.5 flex items-start gap-2.5 transition-all cursor-pointer group"
                            >
                              <span className={`px-2 py-0.5 rounded-md font-black text-[8.5px] font-mono shrink-0 border ${
                                isDelivNext 
                                  ? 'bg-amber-100 text-amber-900 border-amber-300' 
                                  : 'bg-rose-50 border-rose-200 text-rose-700'
                              }`}>
                                {o.orderNumber || o.id}
                              </span>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center space-x-1.5 flex-wrap gap-y-0.5">
                                  <span className="text-[11px] font-black text-slate-800 truncate">{o.styleCode}</span>
                                  <span className="text-[10px] text-slate-400 font-medium truncate">({o.customer})</span>
                                  {isDelivNext && (
                                    <span className="bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.2 text-[7.5px] font-black rounded uppercase">
                                      {langMode === 'id' ? 'Bulan Depan' : 'Next Month'}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[9.5px] text-slate-600 font-medium leading-relaxed mt-0.5">{reasonText}</p>
                              </div>
                              <ChevronRight size={13} className="text-slate-300 group-hover:text-indigo-500 shrink-0 mt-0.5 transition-colors" />
                            </button>
                          );
                        })
                      )
                    ) : nearDueBottleneckOrders.length === 0 ? (
                      <div className="text-center py-8 text-[10.5px] text-emerald-600 font-semibold bg-emerald-50/40 rounded-xl border border-dashed border-emerald-200">
                        {langMode === 'id' ? 'Semua PO yang mendekati jatuh tempo (≤5 hari) sudah masuk tahap Sewing atau FG.' : 'All POs due within 5 business days have already entered Sewing or Finish Good.'}
                      </div>
                    ) : (
                      nearDueBottleneckOrders.map(o => {
                        const dueStr = (o.dueDate || '').substring(0, 10);
                        const isOverdue = dueStr < todayStr;
                        return (
                          <button
                            key={o.id}
                            type="button"
                            onClick={() => setSelectedMiniOrder(o)}
                            className="w-full text-left bg-slate-50/70 hover:bg-indigo-50/60 border border-slate-200/70 hover:border-indigo-300 rounded-xl p-2.5 flex items-center justify-between gap-2.5 transition-all cursor-pointer group"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`px-2 py-0.5 rounded-md font-black text-[9px] font-mono shrink-0 border ${
                                isOverdue
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              }`}>
                                {toUpperCase(o.orderNumber || o.id)}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[11px] font-black text-slate-800 truncate">{o.styleCode}</span>
                                  <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 text-[9px] font-bold">{o.status}</span>
                                  <span className="text-[9.5px] font-bold text-slate-500">{o.line || 'Line 2'}</span>
                                </div>
                                <span className="text-[9.5px] text-slate-400 font-medium block truncate">
                                  {o.customer} · {o.quantity.toLocaleString()} pcs
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className={`text-[10px] font-mono font-black px-2 py-0.5 rounded-lg border ${
                                isOverdue
                                  ? 'bg-rose-100 text-rose-800 border-rose-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}>
                                {isOverdue ? 'OVERDUE ' : 'Due '}{dueStr}
                              </span>
                              <ChevronRight size={13} className="text-slate-300 group-hover:text-indigo-500 transition-colors" />
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>

        {/* Unified Top Styles Performance Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-3xs flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
              <h3 className="text-xs font-black text-slate-900 uppercase tracking-tight flex items-center space-x-1.5">
                <Tag size={14} className={styleRankMode === 'planned' ? "text-indigo-600" : "text-emerald-600"} />
                <span>{langMode === 'id' ? 'Peringkat Model Utama (Top Styles)' : 'Top Styles Performance'}</span>
              </h3>

              {/* Segmented Toggle for Planned vs Completed */}
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl self-start sm:self-auto border border-slate-200/60">
                <button
                  type="button"
                  onClick={() => setStyleRankMode('planned')}
                  className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                    styleRankMode === 'planned'
                      ? 'bg-white text-indigo-700 shadow-3xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {langMode === 'id' ? 'Target Rencana' : 'By Planned'}
                </button>
                <button
                  type="button"
                  onClick={() => setStyleRankMode('completed')}
                  className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                    styleRankMode === 'completed'
                      ? 'bg-white text-emerald-700 shadow-3xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {langMode === 'id' ? 'Kuantitas Selesai' : 'By Completed'}
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {(() => {
                const activeList = styleRankMode === 'planned' ? styleStats : styleCompletedStats;
                if (activeList.length === 0) {
                  return (
                    <div className="text-center py-10 text-slate-400 text-[11px] font-semibold">
                      {langMode === 'id' ? 'Tidak ada data model untuk bulan ini.' : 'No style data available for this month.'}
                    </div>
                  );
                }
                return activeList.map((style, idx) => (
                  <button
                    key={style.code}
                    type="button"
                    onClick={() => {
                      const styleOrders = filteredOrders.filter(o => (o.styleCode || 'N/A') === style.code);
                      handleOpenOrderModal(`Style: ${style.code}`, styleOrders);
                    }}
                    className="w-full text-left py-2.5 px-2 -mx-2 rounded-xl hover:bg-slate-50/90 flex items-center justify-between gap-4 transition-colors cursor-pointer group"
                    title={langMode === 'id' ? `Klik untuk melihat semua PO model ${style.code}` : `Click to inspect all POs for ${style.code}`}
                  >
                    <div className="flex items-center space-x-3 flex-1 min-w-0">
                      <span className={`h-6.5 w-6.5 rounded-lg border flex items-center justify-center text-[10.5px] font-black shrink-0 ${
                        styleRankMode === 'planned'
                          ? 'bg-indigo-50 border-indigo-100 text-indigo-700'
                          : 'bg-emerald-50 border-emerald-100 text-emerald-700'
                      }`}>
                        #{idx + 1}
                      </span>
                      <div className="flex-1 min-w-0">
                        <span className="text-[11.5px] font-black text-slate-800 group-hover:text-indigo-700 block truncate transition-colors">{style.code}</span>
                        <span className="text-[9.5px] text-slate-400 font-semibold">{style.ordersCount} {langMode === 'id' ? 'Batch' : 'Batches'}</span>
                      </div>
                    </div>
                    
                    <div className="text-right shrink-0">
                      <span className="text-[11.5px] font-mono font-bold text-slate-800 block">
                        {styleRankMode === 'planned' ? (
                          <>
                            <span className="text-indigo-600 font-black">{style.planned.toLocaleString()}</span>
                            <span className="text-[9.5px] text-slate-400 font-normal"> pcs target · {style.completed.toLocaleString()} done</span>
                          </>
                        ) : (
                          <>
                            <span className="text-emerald-600 font-black">{style.completed.toLocaleString()}</span>
                            <span className="text-[9.5px] text-slate-400 font-normal"> pcs done / {style.planned.toLocaleString()} planned</span>
                          </>
                        )}
                      </span>
                      
                      {/* Micro progress bar */}
                      <div className="flex items-center space-x-2 justify-end mt-1">
                        <div className="w-24 bg-slate-100 h-1.5 rounded-full overflow-hidden shrink-0">
                          <div 
                            className={`h-full rounded-full transition-all duration-300 ${
                              styleRankMode === 'planned' ? 'bg-indigo-600' : 'bg-emerald-600'
                            }`}
                            style={{ width: `${Math.min(100, style.rate)}%` }}
                          />
                        </div>
                        <span className={`text-[9.5px] font-black font-mono w-10 text-right shrink-0 ${
                          styleRankMode === 'planned' ? 'text-indigo-600' : 'text-emerald-600'
                        }`}>
                          {style.rate}%
                        </span>
                      </div>
                    </div>
                  </button>
                ));
              })()}
            </div>
          </div>
        </div>

      </div>

      {/* BCG Portfolio Matrix Graph (MoM Model Growth vs Volume) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-3xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center space-x-2">
            <div className="h-7 w-7 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <Compass size={14} className="stroke-[2.2]" />
            </div>
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-tight">
              {langMode === 'id' ? 'Grafik Matriks BCG Model' : 'BCG Portfolio Matrix Graph'}
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold font-mono">
              {bcgMatrixData.baseLabel} vs {bcgMatrixData.compLabel}
            </span>
          </div>

          {onNavigateToTrendMatrix && (
            <button
              type="button"
              onClick={() => onNavigateToTrendMatrix('all', bcgMatrixData.baseMonth)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors cursor-pointer"
            >
              <span>{langMode === 'id' ? 'Buka Matriks Penuh' : 'Full BCG Matrix'}</span>
              <ArrowUpRight size={12} />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* 2x2 BCG Scatter Bubble Chart */}
          <div className="lg:col-span-7 relative bg-slate-50/40 rounded-xl border border-slate-200/80 p-2.5 flex flex-col justify-center overflow-hidden">
            {bcgMatrixData.nodes.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-xs text-slate-400 font-semibold">
                {langMode === 'id' ? 'Belum ada data tren model untuk periode ini.' : 'No model trend data available for this period.'}
              </div>
            ) : (() => {
              // Select up to 3 largest nodes per quadrant whose labels don't overlap each other or quadrant headers
              const placedLabels: { x: number; y: number }[] = [];
              const visibleLabelSet = new Set<string>();
              (['star', 'question_mark', 'cash_cow', 'dog'] as const).forEach(q => {
                const items = bcgMatrixData.quads[q].items;
                let count = 0;
                for (const item of items) {
                  if (count >= 3) break;
                  const ly = item.y - item.r - 4;
                  const isLeftHalf = q === 'star' || q === 'cash_cow';
                  const headerFloor = (q === 'star' || q === 'question_mark') ? 26 : 166;
                  if (ly < headerFloor) continue;
                  const lx = Math.max(isLeftHalf ? 36 : 376, Math.min(isLeftHalf ? 304 : 644, item.x));
                  const collides = placedLabels.some(p => Math.abs(p.x - lx) < 58 && Math.abs(p.y - ly) < 15);
                  if (!collides) {
                    placedLabels.push({ x: lx, y: ly });
                    visibleLabelSet.add(item.styleCode);
                    count++;
                  }
                }
              });

              const orderedNodes = [...bcgMatrixData.nodes].sort((a, b) => {
                if (a.styleCode === hoveredBcgStyle) return 1;
                if (b.styleCode === hoveredBcgStyle) return -1;
                return b.r - a.r;
              });

              return (
                <svg viewBox="0 0 680 280" className="w-full h-auto block select-none">
                  {/* 4 Quadrant Backgrounds */}
                  <rect x="2" y="2" width="335" height="135" fill="#ecfdf5" fillOpacity="0.72" rx="8" />
                  <rect x="343" y="2" width="335" height="135" fill="#f0f9ff" fillOpacity="0.72" rx="8" />
                  <rect x="2" y="143" width="335" height="135" fill="#fffbeb" fillOpacity="0.72" rx="8" />
                  <rect x="343" y="143" width="335" height="135" fill="#fff1f2" fillOpacity="0.72" rx="8" />

                  {/* Axis Dividers */}
                  <line x1="340" y1="6" x2="340" y2="274" stroke="#cbd5e1" strokeWidth="1.2" strokeDasharray="4 4" />
                  <line x1="6" y1="140" x2="674" y2="140" stroke="#cbd5e1" strokeWidth="1.2" strokeDasharray="4 4" />

                  {/* Quadrant Headers (strictly in top safe strip) */}
                  <text x="14" y="20" fontSize="10.5" fontWeight="900" fill="#047857" letterSpacing="0.3">
                    ⭐ STARS (&gt;0% MoM)
                  </text>
                  <text x="355" y="20" fontSize="10.5" fontWeight="900" fill="#0369a1" letterSpacing="0.3">
                    ❓ RISING (NEW PO)
                  </text>
                  <text x="14" y="161" fontSize="10.5" fontWeight="900" fill="#b45309" letterSpacing="0.3">
                    🐄 CASH COWS (-5%..0%)
                  </text>
                  <text x="355" y="161" fontSize="10.5" fontWeight="900" fill="#be123c" letterSpacing="0.3">
                    🐕 DOGS (&lt;-5% MoM)
                  </text>

                  {/* Model Bubbles */}
                  {orderedNodes.map((node) => {
                    const isHovered = hoveredBcgStyle === node.styleCode;
                    const fill =
                      node.quadrant === 'star' ? '#10b981' :
                      node.quadrant === 'question_mark' ? '#0ea5e9' :
                      node.quadrant === 'cash_cow' ? '#f59e0b' : '#f43f5e';
                    const stroke =
                      node.quadrant === 'star' ? '#065f46' :
                      node.quadrant === 'question_mark' ? '#075985' :
                      node.quadrant === 'cash_cow' ? '#92400e' : '#9f1239';
                    const showLabel = isHovered || visibleLabelSet.has(node.styleCode);
                    const labelY = Math.max(
                      (node.quadrant === 'star' || node.quadrant === 'question_mark') ? 28 : 168,
                      node.y - node.r - 4
                    );

                    return (
                      <g
                        key={node.styleCode}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredBcgStyle(node.styleCode)}
                        onMouseLeave={() => setHoveredBcgStyle(null)}
                        onClick={() => handleOpenOrderModal(`BCG: ${node.styleCode} (${bcgMatrixData.baseLabel})`, node.orders)}
                      >
                        <circle
                          cx={node.x}
                          cy={node.y}
                          r={isHovered ? node.r + 2.5 : node.r}
                          fill={fill}
                          fillOpacity={isHovered ? 0.96 : 0.74}
                          stroke={isHovered ? '#0f172a' : stroke}
                          strokeWidth={isHovered ? 2 : 1.1}
                          className="transition-all duration-150"
                        />
                        {showLabel && (
                          <text
                            x={node.x}
                            y={labelY}
                            textAnchor="middle"
                            fontSize={isHovered ? '10.5' : '9'}
                            fontWeight="800"
                            fill="#0f172a"
                            paintOrder="stroke"
                            stroke="#ffffff"
                            strokeWidth="3"
                            strokeLinejoin="round"
                          >
                            {node.styleCode}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              );
            })()}

            {/* Hover Tooltip Overlay */}
            {hoveredBcgStyle && (() => {
              const found = bcgMatrixData.nodes.find(n => n.styleCode === hoveredBcgStyle);
              if (!found) return null;
              return (
                <div className="absolute bottom-2.5 left-2.5 right-2.5 sm:right-auto bg-slate-900/95 text-white px-3 py-1.5 rounded-lg text-[10.5px] font-bold flex items-center gap-2.5 shadow-lg pointer-events-none">
                  <span className="font-black text-indigo-300">{found.styleCode}</span>
                  <span>{bcgMatrixData.baseLabel}: {found.baseVol.toLocaleString()} pcs</span>
                  <span className="text-slate-400">({bcgMatrixData.compLabel}: {found.compVol.toLocaleString()})</span>
                  <span className={`font-mono font-black ${
                    found.isNew ? 'text-sky-300' : found.growth > 0 ? 'text-emerald-300' : found.growth >= -5 ? 'text-amber-300' : 'text-rose-300'
                  }`}>
                    {found.isNew ? 'NEW' : `${found.growth > 0 ? '+' : ''}${found.growth}%`}
                  </span>
                </div>
              );
            })()}
          </div>

          {/* Right Side: 4-Quadrant Volume Share & Count Bars */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-2.5">
            {[
              { q: bcgMatrixData.quads.star, label: 'Stars', icon: '⭐', nav: 'star' as const, bar: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
              { q: bcgMatrixData.quads.question_mark, label: 'Rising (New PO)', icon: '❓', nav: 'all' as const, bar: 'bg-sky-500', badge: 'bg-sky-50 text-sky-700 border-sky-200' },
              { q: bcgMatrixData.quads.cash_cow, label: 'Cash Cows', icon: '🐄', nav: 'all' as const, bar: 'bg-amber-500', badge: 'bg-amber-50 text-amber-700 border-amber-200' },
              { q: bcgMatrixData.quads.dog, label: 'Dogs', icon: '🐕', nav: 'dog' as const, bar: 'bg-rose-500', badge: 'bg-rose-50 text-rose-700 border-rose-200' },
            ].map(row => (
              <button
                key={row.label}
                type="button"
                onClick={() => {
                  if (row.q.items.length > 0) {
                    const allQuadOrders = row.q.items.flatMap(i => i.orders);
                    handleOpenOrderModal(`BCG ${row.label} (${bcgMatrixData.baseLabel})`, allQuadOrders);
                  } else if (onNavigateToTrendMatrix) {
                    onNavigateToTrendMatrix(row.nav, bcgMatrixData.baseMonth);
                  }
                }}
                className="w-full flex-1 text-left bg-slate-50/75 hover:bg-white border border-slate-200/80 hover:border-indigo-300 rounded-xl px-3.5 py-2.5 flex flex-col justify-center transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between text-xs mb-1.5 gap-2">
                  <span className="font-black text-slate-800 flex items-center gap-1.5 min-w-0">
                    <span>{row.icon}</span>
                    <span className="truncate">{row.label}</span>
                    <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold border shrink-0 ${row.badge}`}>
                      {row.q.count} {langMode === 'id' ? 'model' : 'styles'}
                    </span>
                  </span>
                  <span className="font-mono font-bold text-slate-800 shrink-0 tabular-nums">
                    {row.q.volume.toLocaleString()} pcs <span className="text-slate-400">({row.q.sharePct}%)</span>
                  </span>
                </div>
                <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
                  <div className={`${row.bar} h-full rounded-full transition-all duration-300`} style={{ width: `${row.q.sharePct}%` }} />
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* FSA PPIC Executive Remarks Panel */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-3xs">
        <div className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${(isEditingRemarks || currentRemark.trim()) ? 'mb-2.5' : ''}`}>
          <div className="flex items-center space-x-2 min-w-0">
            <div className="h-7 w-7 rounded-lg bg-indigo-50 border border-indigo-150 flex items-center justify-center text-indigo-600 shrink-0">
              <MessageSquare size={14} className="stroke-[2.2]" />
            </div>
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-tight shrink-0">
              {t('executive_remarks', 'Executive Remarks')}
            </h3>
            {!isEditingRemarks && !currentRemark.trim() && (
              <span className="text-[11px] text-slate-400 font-medium truncate">
                — {langMode === 'id' ? 'Belum ada catatan' : 'No notes for this period'}
              </span>
            )}
          </div>

          {!isReadOnly && (
            <div className="flex items-center space-x-2 shrink-0">
              {!isEditingRemarks ? (
                <button
                  onClick={() => {
                    setRemarksText(currentRemark);
                    setIsEditingRemarks(true);
                  }}
                  className="text-[10px] font-black uppercase tracking-wider text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-xl border border-indigo-100 transition-colors cursor-pointer flex items-center space-x-1.5"
                >
                  <Edit size={11} />
                  <span>{currentRemark.trim() ? (langMode === 'id' ? 'Edit' : 'Edit') : (langMode === 'id' ? 'Tambah Catatan' : 'Add Remarks')}</span>
                </button>
              ) : (
                <>
                  <button
                    onClick={() => setIsEditingRemarks(false)}
                    className="text-[10px] font-black uppercase tracking-wider text-slate-500 hover:text-slate-700 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    {langMode === 'id' ? 'Batal' : 'Cancel'}
                  </button>
                  <button
                    onClick={handleSaveRemarks}
                    className="text-[10px] font-black uppercase tracking-wider text-white bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 rounded-xl border border-indigo-700 shadow-3xs transition-all cursor-pointer"
                  >
                    {langMode === 'id' ? 'Simpan' : 'Save'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {isEditingRemarks ? (
          <div className="space-y-2">
            <textarea
              value={remarksText}
              onChange={(e) => setRemarksText(e.target.value)}
              placeholder={langMode === 'id' ? 'Ketik catatan operasional, penjadwalan, atau masalah di sini...' : 'Type operational remarks, scheduling notes, or issues here...'}
              rows={3}
              className="w-full text-[11.5px] font-semibold text-slate-700 placeholder-slate-400 bg-slate-50/50 hover:bg-slate-50 focus:bg-white rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 p-3 transition-all focus:outline-hidden leading-relaxed"
            />
          </div>
        ) : currentRemark.trim() ? (
          <div className="bg-slate-50/60 border border-slate-200/80 rounded-xl px-3.5 py-2.5">
            <p className="text-[11.5px] font-medium leading-relaxed text-slate-700 whitespace-pre-wrap">
              {currentRemark}
            </p>
          </div>
        ) : null}
      </div>

      {/* Order List Popup Modal */}
      {modalConfig.isOpen && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4"
          onClick={handleCloseOrderModal}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80 shrink-0">
              <div className="flex items-center space-x-2">
                <span className="h-3 w-1.5 rounded-full bg-indigo-600 inline-block"></span>
                <h3 className="text-sm font-black text-slate-800 tracking-tight">
                  {modalConfig.title} ({modalConfig.orders.length} {langMode === 'id' ? 'Order' : (modalConfig.orders.length === 1 ? 'Order' : 'Orders')})
                </h3>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  onClick={handleExportModalExcel}
                  disabled={filteredModalOrders.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
                  title="Export to Excel (.xlsx)"
                >
                  <Download size={13} className="stroke-[2.5]" />
                  <span>{langMode === 'id' ? 'Ekspor Excel' : 'Export Excel'}</span>
                </button>
                <button
                  onClick={handleCloseOrderModal}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 transition-colors cursor-pointer"
                  title="Close Window"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Search Bar */}
            <div className="px-5 py-3 border-b border-slate-100 bg-white flex items-center space-x-2 shrink-0">
              <div className="relative w-full">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder={langMode === 'id' ? 'Cari berdasarkan ID Pesanan, Model (Style), Line...' : 'Filter by Order ID, Model (Style), Line...'}
                  value={modalSearchTerm}
                  onChange={(e) => setModalSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 focus:outline-none focus:border-indigo-500 font-medium"
                />
              </div>
            </div>

            {/* Modal Content - Order Table */}
            <div className="p-5 overflow-y-auto flex-1 min-h-0">
              {filteredModalOrders.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-xs font-semibold">
                  {langMode === 'id' ? 'Tidak ada pesanan yang sesuai dengan pencarian Anda.' : 'No orders found matching your search.'}
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200/80 rounded-xl">
                  <table className="w-full text-left text-xs min-w-[550px]">
                    <thead className="bg-slate-100/90 text-slate-600 font-bold border-b border-slate-200 select-none">
                      <tr>
                        {[
                          { key: 'orderId' as const, label: langMode === 'id' ? 'ID Pesanan' : 'Order ID' },
                          { key: 'styleCode' as const, label: langMode === 'id' ? 'Model (Style)' : 'Model (Style)' },
                          { key: 'line' as const, label: langMode === 'id' ? 'Line' : 'Line' },
                          { key: 'quantity' as const, label: langMode === 'id' ? 'Qty' : 'Qty', alignRight: true },
                          { key: 'dueDate' as const, label: langMode === 'id' ? 'Tgl Rencana' : 'Plan Date' },
                          { 
                            key: 'notes' as const, 
                            label: isCantDeliverModal 
                              ? (langMode === 'id' ? 'Alasan / Catatan' : 'Reason / Notes') 
                              : (langMode === 'id' ? 'Tgl Aktual' : 'Actual Date') 
                          }
                        ].map((col) => {
                          const isActive = modalSortColumn === col.key;
                          return (
                            <th 
                              key={col.key}
                              onClick={() => handleSortModal(col.key)}
                              className={`px-3.5 py-2.5 cursor-pointer hover:bg-slate-200/80 transition-colors ${col.alignRight ? 'text-right' : 'text-left'}`}
                              title={`Click to sort by ${col.label}`}
                            >
                              <div className={`inline-flex items-center gap-1.5 ${col.alignRight ? 'justify-end w-full' : ''}`}>
                                <span>{col.label}</span>
                                {isActive ? (
                                  modalSortDirection === 'asc' ? (
                                    <ArrowUp size={12} className="text-indigo-600 shrink-0 font-bold" />
                                  ) : (
                                    <ArrowDown size={12} className="text-indigo-600 shrink-0 font-bold" />
                                  )
                                ) : (
                                  <ArrowUpDown size={12} className="text-slate-400 opacity-50 shrink-0" />
                                )}
                              </div>
                            </th>
                          );
                        })}
                        <th className="px-3 py-2.5 text-center w-20">{langMode === 'id' ? 'Aksi' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
                      {filteredModalOrders.map((o) => {
                        const orderId = o.orderNumber || o.id;
                        const model = o.styleCode || '-';
                        const lineVal = o.line || o.customer || '-';
                        const planDate = o.dueDate || o.originalDueDate || '-';
                        const reason = getOrderDisplayReason(o, langMode);
                        const rawNotes = o.notes || '';
                        const notes = rawNotes
                          .replace(/^uploaded from\s+[^\r\n]+/i, '')
                          .replace(/\(?uploaded from\s+[^)\r\n]+\)?/gi, '')
                          .trim();
                        const isDeliveredOrNextReason = reason.toLowerCase().includes('deliver') || 
                          reason.toLowerCase().includes('terkirim') || 
                          reason.toLowerCase().includes('next month') || 
                          reason.toLowerCase().includes('bulan depan');
                        const actualDate = getOrderActualDate(o, modalConfig.title);

                        return (
                          <tr
                            key={o.id}
                            onClick={() => setSelectedMiniOrder(o)}
                            className="hover:bg-indigo-50/40 transition-colors cursor-pointer group"
                            title={langMode === 'id' ? 'Klik baris untuk melihat detail timeline & warna PO' : 'Click row to inspect PO timeline & color details'}
                          >
                            <td className="px-3.5 py-2.5 font-bold text-indigo-700 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span>{orderId}</span>
                                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200/80">
                                  {o.status}
                                </span>
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                              {model}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-600 font-medium whitespace-nowrap">
                              {lineVal}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-bold text-slate-700 whitespace-nowrap">
                              {o.quantity.toLocaleString()} pcs
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                              {planDate}
                            </td>
                            {isCantDeliverModal ? (
                              <td className="px-3.5 py-2.5 text-xs text-slate-700 max-w-[280px]">
                                <div className="flex flex-col gap-1 items-start">
                                  {reason && (
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${
                                      isDeliveredOrNextReason
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : 'bg-rose-50 text-rose-700 border-rose-200'
                                    }`}>
                                      {reason}
                                    </span>
                                  )}
                                  {notes && (
                                    <span className="text-[11px] text-slate-600 line-clamp-2" title={notes}>
                                      {notes}
                                    </span>
                                  )}
                                  {!reason && !notes && (
                                    <span className="text-slate-400 font-mono">-</span>
                                  )}
                                </div>
                              </td>
                            ) : (
                              <td className="px-3.5 py-2.5 font-mono text-[11.5px] text-slate-700 whitespace-nowrap">
                                {actualDate !== '-' ? (
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-md font-bold bg-slate-100 text-slate-800 border border-slate-200/80">
                                    {actualDate}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 font-mono">-</span>
                                )}
                              </td>
                            )}
                            <td className="px-3 py-2.5 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                {onJumpToOrder && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleCloseOrderModal();
                                      onJumpToOrder(o);
                                    }}
                                    className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                                    title="Locate on Kanban Board"
                                  >
                                    <LayoutGrid size={11} />
                                    <span>Kanban</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSelectedMiniOrder(o)}
                                  className="p-1 rounded-lg text-slate-400 hover:text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
                                  title="Inspect PO Details"
                                >
                                  <ChevronRight size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between shrink-0">
              <span className="text-[10px] text-slate-400 font-medium">
                {langMode === 'id' ? `Menampilkan ${filteredModalOrders.length} dari ${modalConfig.orders.length} data` : `Showing ${filteredModalOrders.length} of ${modalConfig.orders.length} entries`}
              </span>
              <div className="flex items-center space-x-2">
                <button
                  onClick={handleExportModalExcel}
                  disabled={filteredModalOrders.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
                  title="Export to Excel (.xlsx)"
                >
                  <Download size={13} className="stroke-[2.5]" />
                  <span>{langMode === 'id' ? 'Ekspor Excel' : 'Export Excel'}</span>
                </button>
                <button
                  onClick={handleCloseOrderModal}
                  className="px-4 py-1.5 bg-slate-800 text-white font-bold text-xs rounded-xl hover:bg-slate-900 transition-colors cursor-pointer"
                >
                  {langMode === 'id' ? 'Tutup' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Holidays & Working Calendar Breakdown Modal */}
      {showHolidaysDetail && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4"
          onClick={() => setShowHolidaysDetail(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80 shrink-0">
              <div className="flex items-center space-x-2">
                <span className="h-3 w-1.5 rounded-full bg-amber-500 inline-block"></span>
                <h3 className="text-sm font-black text-slate-800 tracking-tight">
                  {langMode === 'id' ? 'Rincian Hari Kerja & Hari Libur' : 'Working Days & Holiday Calendar'} ({workingDaysStats.selectedMonth})
                </h3>
              </div>
              <button
                onClick={() => setShowHolidaysDetail(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
              {/* Summary Stats */}
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-100">
                  <span className="text-[9px] font-bold text-emerald-800 uppercase block">{langMode === 'id' ? 'Hari Kerja' : 'Work Days'}</span>
                  <span className="text-xl font-black text-emerald-700 font-mono">{workingDaysStats.totalWorkingDays}</span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-[9px] font-bold text-slate-500 uppercase block">{langMode === 'id' ? 'Hari Kalender' : 'Calendar'}</span>
                  <span className="text-xl font-black text-slate-800 font-mono">{workingDaysStats.totalCalendarDays}</span>
                </div>
                <div className="p-3 bg-amber-50 rounded-xl border border-amber-100">
                  <span className="text-[9px] font-bold text-amber-800 uppercase block">{langMode === 'id' ? 'Libur Nasional' : 'Holidays'}</span>
                  <span className="text-xl font-black text-amber-700 font-mono">{workingDaysStats.totalHolidays}</span>
                </div>
              </div>

              {/* Holiday List */}
              <div>
                <h4 className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2">
                  {langMode === 'id' ? 'Daftar Hari Libur Nasional & Cuti' : 'National Holidays & Observed Leaves'}
                </h4>
                {workingDaysStats.holidaysList.length === 0 ? (
                  <p className="text-xs text-slate-400 italic py-2">{langMode === 'id' ? 'Tidak ada hari libur nasional pada periode ini.' : 'No public holidays in this period.'}</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                    {workingDaysStats.holidaysList.map(h => (
                      <div key={h.date} className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-white hover:bg-slate-50">
                        <div className="flex items-center space-x-2.5">
                          <Calendar size={13} className="text-amber-500 shrink-0" />
                          <span className="font-mono font-bold text-slate-700">{h.date}</span>
                        </div>
                        <span className="font-semibold text-slate-900 text-right">{h.name}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Manufacturing Cadence Note */}
              <div className="p-3 bg-indigo-50/70 border border-indigo-100 rounded-xl text-[11px] text-indigo-900 space-y-1">
                <span className="font-bold block">{langMode === 'id' ? 'Perhitungan Laju Manufaktur:' : 'Manufacturing Pace Formula:'}</span>
                <p className="text-[10px] text-indigo-700 leading-relaxed">
                  {langMode === 'id'
                    ? `Target laju harian dihitung dari Total Target Pesanan (${metrics.totalQty.toLocaleString()} pcs) dibagi ${workingDaysStats.totalWorkingDays} hari kerja efektif = ${workingDaysStats.dailyTargetPace.toLocaleString()} pcs/hari.`
                    : `Daily production pace is calculated from Total Target Qty (${metrics.totalQty.toLocaleString()} pcs) divided by ${workingDaysStats.totalWorkingDays} effective work days = ${workingDaysStats.dailyTargetPace.toLocaleString()} pcs/day.`
                  }
                </p>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/80 flex justify-end shrink-0">
              <button
                onClick={() => setShowHolidaysDetail(false)}
                className="px-4 py-1.5 bg-slate-800 text-white font-bold text-xs rounded-xl hover:bg-slate-900 transition-colors cursor-pointer"
              >
                {langMode === 'id' ? 'Tutup' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Monthly Scheduled Models & Line Load Recap Modal */}
      {showScheduledRecapModal && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-5"
          onClick={() => setShowScheduledRecapModal(false)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/90 shrink-0">
              <div className="flex items-center space-x-3">
                <div className="h-10 w-10 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0 border border-purple-200">
                  <Layers size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
                    <span>{langMode === 'id' ? 'Rekapitulasi Model Terjadwal & Kapasitas Line' : 'Scheduled Models & Line Capacity Recap'}</span>
                    <span className="text-[11px] font-mono font-extrabold bg-purple-100 text-purple-800 px-2 py-0.5 rounded-lg">
                      {selectedMonth}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {langMode === 'id' 
                      ? `Berdasarkan FG Due Date • ${scheduledRecap.totalWorkDays} hari kerja efektif (Can't Deliver = 0, kecuali dipindah ke bulan depan = tetap terisi)` 
                      : `Based on Finished Goods (FG) Due Date • ${scheduledRecap.totalWorkDays} effective working days (Can't Deliver = 0, unless moved to next month = still occupies)`
                    }
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={handleExportScheduleExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
                  title="Export to Excel (.xlsx)"
                >
                  <Download size={13} className="stroke-[2.5]" />
                  <span>{langMode === 'id' ? 'Ekspor Excel' : 'Export Excel'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowScheduledRecapModal(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5 overflow-y-auto flex-1 min-h-0">
              {/* KPI Summary Cards */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
                {/* Working Days */}
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5">
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">
                    {langMode === 'id' ? 'Hari Kerja Bulan Ini' : 'Month Working Days'}
                  </span>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-2xl font-black text-slate-900 font-mono">{scheduledRecap.totalWorkDays}</span>
                    <span className="text-xs text-slate-500 font-semibold">{langMode === 'id' ? 'hari' : 'days'}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 block mt-0.5">
                    {langMode === 'id' ? 'Kapasitas kalender pabrik' : 'Factory calendar target'}
                  </span>
                </div>

                {/* Line 1 Schedule */}
                <div className="bg-indigo-50/60 border border-indigo-200/70 rounded-2xl p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold text-indigo-700 uppercase tracking-wider flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-indigo-600 inline-block"></span>
                      Line 1
                    </span>
                    <span className="text-[10px] font-extrabold text-indigo-800 bg-indigo-100 px-1.5 py-0.2 rounded-md">
                      {scheduledRecap.line1LoadPct}% {langMode === 'id' ? 'beban' : 'load'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-2xl font-black text-indigo-950 font-mono">
                      {scheduledRecap.line1WorkDaysCovered}
                    </span>
                    <span className="text-xs text-indigo-700 font-semibold">
                      / {scheduledRecap.totalWorkDays} {langMode === 'id' ? 'hari' : 'days'}
                    </span>
                  </div>
                  <div className="text-[10px] text-indigo-700 mt-0.5 flex items-center justify-between">
                    <span>{scheduledRecap.line1Count} {langMode === 'id' ? 'Model PO' : 'POs'}</span>
                    <span className={`font-bold ${scheduledRecap.line1OpenDays > 0 ? 'text-rose-600 font-black' : 'text-emerald-700 font-black'}`}>
                      {scheduledRecap.line1OpenDays === 0 
                        ? (langMode === 'id' ? 'Penuh (0 sisa)' : 'Full (0 open)') 
                        : `${scheduledRecap.line1OpenDays} ${langMode === 'id' ? 'hari sisa' : 'days open'}`}
                    </span>
                  </div>
                </div>

                {/* Line 2 Schedule */}
                <div className="bg-purple-50/60 border border-purple-200/70 rounded-2xl p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold text-purple-700 uppercase tracking-wider flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-purple-600 inline-block"></span>
                      Line 2
                    </span>
                    <span className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded-md ${
                      scheduledRecap.line2OpenDays > 0 ? 'bg-rose-100 text-rose-800 font-black' : 'bg-emerald-100 text-emerald-800 font-black'
                    }`}>
                      {scheduledRecap.line2LoadPct}% {langMode === 'id' ? 'beban' : 'load'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-2xl font-black text-purple-950 font-mono">
                      {scheduledRecap.line2WorkDaysCovered}
                    </span>
                    <span className="text-xs text-purple-700 font-semibold">
                      / {scheduledRecap.totalWorkDays} {langMode === 'id' ? 'hari' : 'days'}
                    </span>
                  </div>
                  <div className="text-[10px] text-purple-700 mt-0.5 flex items-center justify-between">
                    <span>{scheduledRecap.line2Count} {langMode === 'id' ? 'Model PO' : 'POs'}</span>
                    <span className={`font-bold ${scheduledRecap.line2OpenDays > 0 ? 'text-rose-600 font-black' : 'text-emerald-700 font-black'}`}>
                      {scheduledRecap.line2OpenDays === 0 
                        ? (langMode === 'id' ? 'Penuh (0 sisa)' : 'Full (0 open)') 
                        : `${scheduledRecap.line2OpenDays} ${langMode === 'id' ? 'hari sisa' : 'days open'}`}
                    </span>
                  </div>
                </div>

                {/* Line 3 Schedule */}
                <div className="bg-amber-50/60 border border-amber-200/70 rounded-2xl p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold text-amber-700 uppercase tracking-wider flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-amber-600 inline-block"></span>
                      Line 3
                    </span>
                    <span className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded-md ${
                      scheduledRecap.line3OpenDays > 0 ? 'bg-rose-100 text-rose-800 font-black' : 'bg-emerald-100 text-emerald-800 font-black'
                    }`}>
                      {scheduledRecap.line3LoadPct}% {langMode === 'id' ? 'beban' : 'load'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-2xl font-black text-amber-950 font-mono">
                      {scheduledRecap.line3WorkDaysCovered}
                    </span>
                    <span className="text-xs text-amber-700 font-semibold">
                      / {scheduledRecap.totalWorkDays} {langMode === 'id' ? 'hari' : 'days'}
                    </span>
                  </div>
                  <div className="text-[10px] text-amber-700 mt-0.5 flex items-center justify-between">
                    <span>{scheduledRecap.line3Count} {langMode === 'id' ? 'Model PO' : 'POs'}</span>
                    <span className={`font-bold ${scheduledRecap.line3OpenDays > 0 ? 'text-rose-600 font-black' : 'text-emerald-700 font-black'}`}>
                      {scheduledRecap.line3OpenDays === 0 
                        ? (langMode === 'id' ? 'Penuh (0 sisa)' : 'Full (0 open)') 
                        : `${scheduledRecap.line3OpenDays} ${langMode === 'id' ? 'hari sisa' : 'days open'}`}
                    </span>
                  </div>
                </div>

                {/* Total Target Qty */}
                <div className="bg-emerald-50/60 border border-emerald-200/70 rounded-2xl p-3.5">
                  <span className="text-[10px] font-extrabold text-emerald-700 uppercase tracking-wider block">
                    {langMode === 'id' ? 'Total Kuantitas Rencana' : 'Total Planned Qty'}
                  </span>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="text-2xl font-black text-emerald-950 font-mono">
                      {scheduledRecap.totalScheduledQty.toLocaleString()}
                    </span>
                    <span className="text-xs text-emerald-700 font-semibold">pcs</span>
                  </div>
                  <span className="text-[10px] text-emerald-700 block mt-0.5">
                    {scheduledRecap.totalScheduledCount} {langMode === 'id' ? 'total batch order' : 'total order batches'}
                    {scheduledRecap.cantDeliverCount > 0 && (
                      <span className="text-rose-600 font-bold block text-[9px] mt-0.5">
                        ({scheduledRecap.cantDeliverCount} {langMode === 'id' ? "Can't Deliver tidak dihitung" : "Can't Deliver excluded"})
                      </span>
                    )}
                    {scheduledRecap.movedNextMonthCount > 0 && (
                      <span className="text-amber-700 font-bold block text-[9px] mt-0.5">
                        ({scheduledRecap.movedNextMonthCount} {langMode === 'id' ? 'pindah bulan depan, tetap menempati hari' : 'moved to next month, still occupy a day'})
                      </span>
                    )}
                  </span>
                </div>
              </div>

              {/* Orders that are not part of the occupancy matrix */}
              {(scheduledRecap.offCalendarOrders.length > 0 || scheduledRecap.unmappedOrders.length > 0) && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 space-y-2.5">
                  {scheduledRecap.offCalendarOrders.length > 0 && (
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-black text-amber-900">
                        <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                        <span>
                          {scheduledRecap.offCalendarOrders.length}{' '}
                          {langMode === 'id' ? 'pesanan jatuh tempo di hari non-kerja (akhir pekan / libur / off) — tidak dihitung di okupansi' : 'orders due on a non-working day (weekend / holiday / off day) — not counted in occupancy'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {scheduledRecap.offCalendarOrders.map(o => (
                          <button
                            key={o.id}
                            type="button"
                            onClick={() => setSelectedMiniOrder(o)}
                            className="text-[10px] font-mono font-bold bg-white hover:bg-amber-100/70 border border-amber-200 text-amber-900 px-2 py-0.5 rounded-lg cursor-pointer transition-colors"
                          >
                            {toUpperCase(o.orderNumber || o.id)} • {(o.dueDate || '').substring(0, 10)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {scheduledRecap.unmappedOrders.length > 0 && (
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-black text-amber-900">
                        <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                        <span>
                          {scheduledRecap.unmappedOrders.length}{' '}
                          {langMode === 'id' ? 'pesanan tanpa Line 1 / Line 2 / Line 3 yang valid — tidak dihitung di okupansi line manapun' : 'orders without a valid Line 1 / Line 2 / Line 3 — not counted in any line occupancy'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {scheduledRecap.unmappedOrders.map(o => (
                          <button
                            key={o.id}
                            type="button"
                            onClick={() => setSelectedMiniOrder(o)}
                            className="text-[10px] font-mono font-bold bg-white hover:bg-amber-100/70 border border-amber-200 text-amber-900 px-2 py-0.5 rounded-lg cursor-pointer transition-colors"
                          >
                            {toUpperCase(o.orderNumber || o.id)} • {o.line || (langMode === 'id' ? 'tanpa line' : 'no line')}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Filtering & Search Bar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl text-xs font-bold text-slate-600">
                  <button
                    type="button"
                    onClick={() => setScheduledModalFilter('all')}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                      scheduledModalFilter === 'all'
                        ? 'bg-white text-slate-900 shadow-3xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {langMode === 'id' ? 'Semua Hari Kerja' : 'All Working Days'} ({scheduledRecap.totalWorkDays})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduledModalFilter('open')}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                      scheduledModalFilter === 'open'
                        ? 'bg-white text-amber-700 shadow-3xs font-extrabold'
                        : 'text-slate-600 hover:text-amber-700'
                    }`}
                  >
                    {langMode === 'id' ? 'Hari Terbuka / Sisa' : 'Open Slots Only'} ({scheduledRecap.daysWithOpenSlot})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduledModalFilter('line1')}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                      scheduledModalFilter === 'line1'
                        ? 'bg-white text-indigo-700 shadow-3xs font-extrabold'
                        : 'text-slate-600 hover:text-indigo-700'
                    }`}
                  >
                    Line 1 ({scheduledRecap.line1WorkDaysCovered})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduledModalFilter('line2')}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                      scheduledModalFilter === 'line2'
                        ? 'bg-white text-purple-700 shadow-3xs font-extrabold'
                        : 'text-slate-600 hover:text-purple-700'
                    }`}
                  >
                    Line 2 ({scheduledRecap.line2WorkDaysCovered})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduledModalFilter('line3')}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                      scheduledModalFilter === 'line3'
                        ? 'bg-white text-amber-700 shadow-3xs font-extrabold'
                        : 'text-slate-600 hover:text-amber-700'
                    }`}
                  >
                    Line 3 ({scheduledRecap.line3WorkDaysCovered})
                  </button>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={scheduledModalSearch}
                    onChange={(e) => setScheduledModalSearch(e.target.value)}
                    placeholder={langMode === 'id' ? 'Cari model, nomor PO...' : 'Search model, PO...'}
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 text-slate-800 placeholder-slate-400 transition-all font-medium"
                  />
                  {scheduledModalSearch && (
                    <button
                      type="button"
                      onClick={() => setScheduledModalSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              {/* Day-by-Day Line Schedule Table */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-3xs">
                <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50/90 sticky top-0 z-10 border-b border-slate-200 text-slate-500 uppercase text-[10px] font-black tracking-wider">
                      <tr>
                        <th className="px-4 py-3 w-36 whitespace-nowrap">{langMode === 'id' ? 'Tanggal & Hari' : 'Date & Day'}</th>
                        <th className="px-4 py-3 whitespace-nowrap bg-indigo-50/30 text-indigo-900 border-l border-slate-200">
                          <span className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-indigo-600"></span>
                            <span>Line 1 {langMode === 'id' ? 'Model Terjadwal' : 'Scheduled Models'}</span>
                          </span>
                        </th>
                        <th className="px-4 py-3 whitespace-nowrap bg-purple-50/30 text-purple-900 border-l border-slate-200">
                          <span className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-purple-600"></span>
                            <span>Line 2 {langMode === 'id' ? 'Model Terjadwal' : 'Scheduled Models'}</span>
                          </span>
                        </th>
                        <th className="px-4 py-3 whitespace-nowrap bg-amber-50/30 text-amber-900 border-l border-slate-200">
                          <span className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-amber-600"></span>
                            <span>Line 3 {langMode === 'id' ? 'Model Terjadwal' : 'Scheduled Models'}</span>
                          </span>
                        </th>
                        <th className="px-4 py-3 text-right w-28 whitespace-nowrap border-l border-slate-200">
                          {langMode === 'id' ? 'Total Qty' : 'Total Qty'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {filteredDailyScheduleRows.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-12 text-center text-slate-400 text-xs italic">
                            {langMode === 'id' ? 'Tidak ada jadwal yang cocok dengan filter / pencarian.' : 'No schedule entries match the filter or search criteria.'}
                          </td>
                        </tr>
                      ) : (
                        filteredDailyScheduleRows.map((row) => (
                          <tr key={row.dateStr} className="hover:bg-slate-50/70 transition-colors">
                            {/* Date Column */}
                            <td className="px-4 py-3 font-mono whitespace-nowrap">
                              <div className="font-bold text-slate-900 text-xs">{row.dateStr}</div>
                              <div className="text-[10px] text-slate-400 font-sans font-semibold uppercase">{row.dayName}</div>
                            </td>

                            {/* Line 1 Schedule */}
                            <td className="px-4 py-3 border-l border-slate-100 bg-indigo-50/10">
                              {row.line1Orders.length > 0 ? (
                                <div className="space-y-1.5">
                                  {row.line1Orders.map(o => (
                                    <button
                                      key={o.id}
                                      type="button"
                                      onClick={() => setSelectedMiniOrder(o)}
                                      className="w-full text-left flex flex-wrap items-center gap-1.5 bg-white hover:bg-indigo-50/60 border border-indigo-200/80 hover:border-indigo-400 rounded-xl p-2 shadow-4xs cursor-pointer transition-all"
                                      title="Click to inspect PO details"
                                    >
                                      <span className="font-mono font-black text-indigo-700 text-xs">
                                        {toUpperCase(o.orderNumber || o.id)}
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-900 font-extrabold text-[11px]">
                                        {toUpperCase(o.styleCode)}
                                      </span>
                                      <span className="text-[10px] text-slate-500 font-medium">
                                        • {o.customer}
                                      </span>
                                      <span className="ml-auto font-mono font-bold text-slate-800 text-[11px]">
                                        {o.quantity.toLocaleString()} pcs
                                      </span>
                                      <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                        {o.status}
                                      </span>
                                      {isMovedToNextMonth(o) && (
                                        <span
                                          className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 uppercase"
                                          title={langMode === 'id' ? "Can't Deliver bulan ini, dipindah ke bulan depan — tetap menempati hari ini" : "Can't Deliver this month, moved to next month — still occupies this day"}
                                        >
                                          {langMode === 'id' ? 'Bulan Depan' : 'Next Month'}
                                        </span>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-slate-300 text-slate-400 bg-slate-50/50 text-[11px] font-semibold">
                                    <span>⚡</span>
                                    <span>{langMode === 'id' ? 'Slot Tersedia / Kosong' : 'Open / Available Slot'}</span>
                                  </div>
                                  {row.cantDeliverOrders && row.cantDeliverOrders.some(o => getLineKey(o.line) === 'line1') && (
                                    <span className="text-[9px] font-bold text-rose-600 bg-rose-50 border border-rose-200/70 px-2 py-0.5 rounded-lg" title={langMode === 'id' ? "Pesanan Can't Deliver tidak dihitung ke jadwal" : "Can't Deliver order excluded from schedule"}>
                                      {langMode === 'id' ? "Can't Deliver tidak dihitung" : "Can't Deliver excluded"}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Line 2 Schedule */}
                            <td className="px-4 py-3 border-l border-slate-100 bg-purple-50/10">
                              {row.line2Orders.length > 0 ? (
                                <div className="space-y-1.5">
                                  {row.line2Orders.map(o => (
                                    <button
                                      key={o.id}
                                      type="button"
                                      onClick={() => setSelectedMiniOrder(o)}
                                      className="w-full text-left flex flex-wrap items-center gap-1.5 bg-white hover:bg-purple-50/60 border border-purple-200/80 hover:border-purple-400 rounded-xl p-2 shadow-4xs cursor-pointer transition-all"
                                      title="Click to inspect PO details"
                                    >
                                      <span className="font-mono font-black text-purple-700 text-xs">
                                        {toUpperCase(o.orderNumber || o.id)}
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-900 font-extrabold text-[11px]">
                                        {toUpperCase(o.styleCode)}
                                      </span>
                                      <span className="text-[10px] text-slate-500 font-medium">
                                        • {o.customer}
                                      </span>
                                      <span className="ml-auto font-mono font-bold text-slate-800 text-[11px]">
                                        {o.quantity.toLocaleString()} pcs
                                      </span>
                                      <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                        {o.status}
                                      </span>
                                      {isMovedToNextMonth(o) && (
                                        <span
                                          className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 uppercase"
                                          title={langMode === 'id' ? "Can't Deliver bulan ini, dipindah ke bulan depan — tetap menempati hari ini" : "Can't Deliver this month, moved to next month — still occupies this day"}
                                        >
                                          {langMode === 'id' ? 'Bulan Depan' : 'Next Month'}
                                        </span>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-amber-300/80 text-amber-700 bg-amber-50/40 text-[11px] font-semibold">
                                    <span>⚡</span>
                                    <span>{langMode === 'id' ? 'Slot Tersedia / Kosong' : 'Open / Available Slot'}</span>
                                  </div>
                                  {row.cantDeliverOrders && row.cantDeliverOrders.some(o => getLineKey(o.line) === 'line2') && (
                                    <span className="text-[9px] font-bold text-rose-600 bg-rose-50 border border-rose-200/70 px-2 py-0.5 rounded-lg" title={langMode === 'id' ? "Pesanan Can't Deliver tidak dihitung ke jadwal" : "Can't Deliver order excluded from schedule"}>
                                      {langMode === 'id' ? "Can't Deliver tidak dihitung" : "Can't Deliver excluded"}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Line 3 Schedule */}
                            <td className="px-4 py-3 border-l border-slate-100 bg-amber-50/10">
                              {row.line3Orders.length > 0 ? (
                                <div className="space-y-1.5">
                                  {row.line3Orders.map(o => (
                                    <button
                                      key={o.id}
                                      type="button"
                                      onClick={() => setSelectedMiniOrder(o)}
                                      className="w-full text-left flex flex-wrap items-center gap-1.5 bg-white hover:bg-amber-50/60 border border-amber-200/80 hover:border-amber-400 rounded-xl p-2 shadow-4xs cursor-pointer transition-all"
                                      title="Click to inspect PO details"
                                    >
                                      <span className="font-mono font-black text-amber-700 text-xs">
                                        {toUpperCase(o.orderNumber || o.id)}
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 font-extrabold text-[11px]">
                                        {toUpperCase(o.styleCode)}
                                      </span>
                                      <span className="text-[10px] text-slate-500 font-medium">
                                        • {o.customer}
                                      </span>
                                      <span className="ml-auto font-mono font-bold text-slate-800 text-[11px]">
                                        {o.quantity.toLocaleString()} pcs
                                      </span>
                                      <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                        {o.status}
                                      </span>
                                      {isMovedToNextMonth(o) && (
                                        <span
                                          className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 uppercase"
                                          title={langMode === 'id' ? "Can't Deliver bulan ini, dipindah ke bulan depan — tetap menempati hari ini" : "Can't Deliver this month, moved to next month — still occupies this day"}
                                        >
                                          {langMode === 'id' ? 'Bulan Depan' : 'Next Month'}
                                        </span>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-amber-300/80 text-amber-700 bg-amber-50/40 text-[11px] font-semibold">
                                    <span>⚡</span>
                                    <span>{langMode === 'id' ? 'Slot Tersedia / Kosong' : 'Open / Available Slot'}</span>
                                  </div>
                                  {row.cantDeliverOrders && row.cantDeliverOrders.some(o => getLineKey(o.line) === 'line3') && (
                                    <span className="text-[9px] font-bold text-rose-600 bg-rose-50 border border-rose-200/70 px-2 py-0.5 rounded-lg" title={langMode === 'id' ? "Pesanan Can't Deliver tidak dihitung ke jadwal" : "Can't Deliver order excluded from schedule"}>
                                      {langMode === 'id' ? "Can't Deliver tidak dihitung" : "Can't Deliver excluded"}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Total Qty */}
                            <td className="px-4 py-3 text-right font-mono font-bold text-slate-800 border-l border-slate-100 whitespace-nowrap">
                              {row.totalDayQty > 0 ? `${row.totalDayQty.toLocaleString()} pcs` : '-'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <span className="text-xs text-slate-500 font-medium">
                {langMode === 'id' 
                  ? `Menampilkan ${filteredDailyScheduleRows.length} dari ${scheduledRecap.totalWorkDays} hari kerja efektif.` 
                  : `Showing ${filteredDailyScheduleRows.length} of ${scheduledRecap.totalWorkDays} effective factory working days.`
                }
              </span>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={handleExportScheduleExcel}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
                >
                  <Download size={13} className="stroke-[2.5]" />
                  <span>{langMode === 'id' ? 'Ekspor Excel' : 'Export Excel'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowScheduledRecapModal(false)}
                  className="px-4 py-1.5 bg-slate-800 text-white font-bold text-xs rounded-xl hover:bg-slate-900 transition-colors cursor-pointer"
                >
                  {langMode === 'id' ? 'Tutup' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Order Mini Detail Inspection Modal */}
      {selectedMiniOrder && (
        <OrderMiniDetailModal
          order={selectedMiniOrder}
          onClose={() => setSelectedMiniOrder(null)}
          offDays={offDays}
          ovtDays={ovtDays}
          ovtConfigs={ovtConfigs}
          modelLeadTimes={modelLeadTimes}
          modelCatalogue={modelCatalogue}
          onJumpToKanban={onJumpToOrder ? (o) => {
            handleCloseOrderModal();
            setShowScheduledRecapModal(false);
            onJumpToOrder(o);
          } : undefined}
          onEditOrder={onEditOrder ? (o) => {
            handleCloseOrderModal();
            setShowScheduledRecapModal(false);
            onEditOrder(o);
          } : undefined}
        />
      )}

    </div>
  );
}
