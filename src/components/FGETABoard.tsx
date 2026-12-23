import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  TrainFront, 
  Clock, 
  Search, 
  Filter, 
  ArrowUpDown, 
  Maximize2, 
  Minimize2, 
  Calendar, 
  Download, 
  AlertTriangle, 
  CheckCircle2, 
  ExternalLink, 
  Sun, 
  Moon, 
  TrendingDown,
  TrendingUp,
  Tag,
  ArrowRight,
  Check,
  Sparkles,
  Pencil,
  RotateCcw,
  Palette,
  Building2,
  X,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { 
  ProductionOrder, 
  ModelLeadTimesMap, 
  ModelCatalogueItem, 
  OvertimeConfigsMap 
} from '../types';
import { 
  formatLocalDate, 
  getBusinessDaysAfter, 
  countWorkingDaysDifference,
  calculateStageDueDates,
  getActualDateFromHistory
} from '../utils/dateHelper';
import OrderMiniDetailModal from './OrderMiniDetailModal';
import ColorDetailModal from './ColorDetailModal';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { ALL_BUYERS_VALUE, NO_BUYER_VALUE, getUniqueBuyers, hasOrdersWithoutBuyer, matchesBuyerFilter } from './BuyerFilterSelect';

interface FGETABoardProps {
  orders: ProductionOrder[];
  processes: string[];
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  availableLines?: string[];
  selectedMonthFilter?: string;
  onSelectOrder?: (order: ProductionOrder) => void;
  isReadOnly?: boolean;
  isAdmin?: boolean;
  isPublicView?: boolean;
  onUpdateOrder?: (order: ProductionOrder) => void;
}

export interface FGETAItem {
  order: ProductionOrder;
  sewingLeadDays: number;
  isCustomLeadTime: boolean;
  sewingStartDate: string;
  sewingEndDate: string; // Calculated date when sewing ends
  isSewingStarted: boolean;
  isSewingCompleted: boolean;
  sewingStartType: 'actual' | 'scheduled';
  isArrivedFG: boolean;
  isDeliveredToday: boolean;
  actualFGDate?: string;
  fgEtaDate: string; // Date only (YYYY-MM-DD) derived directly from sewing end date, cutting +5d estimate, or admin override
  autoFgEtaDate: string; // System auto-calculated date
  isCustomFGEta: boolean; // True if manually edited/overridden by admin
  plannedDeliveryDate: string; // Contractual planned delivery date (order.dueDate)
  targetDueDate: string; // Date only (YYYY-MM-DD) - alias to plannedDeliveryDate
  color?: string; // Order / garment color
  delayDays: number; // positive = delayed past planned delivery, negative = early, 0 = on time
  varianceDays: number;
  statusType: 'arrived' | 'on_time' | 'delayed' | 'early';
  statusLabel: string;
  currentStage: string;
  progressPercent: number;
  isCuttingEstimate?: boolean; // True if order is in cutting (not yet in sewing), calculated as cutting date + 5 working days
  cuttingStartDate?: string;
}

// Helper to determine sewing lead days for a specific order
export const getSewingLeadDaysForOrder = (
  order: ProductionOrder,
  modelLeadTimes?: ModelLeadTimesMap,
  modelCatalogue?: ModelCatalogueItem[]
): { leadDays: number; isCustom: boolean } => {
  const normStyle = (order.styleCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  
  // Check modelLeadTimes exceptions first
  if (modelLeadTimes) {
    const entryKey = Object.keys(modelLeadTimes).find(k => k.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === normStyle);
    if (entryKey) {
      const entry = modelLeadTimes[entryKey];
      const orderMonth = (order.dueDate || '').substring(0, 7);
      const isExcluded = Array.isArray(entry.excludedMonths) && (
        entry.excludedMonths.includes(orderMonth) || 
        entry.excludedMonths.includes(orderMonth.substring(5))
      );

      if (!isExcluded && typeof entry.sewingLeadDays === 'number' && entry.sewingLeadDays >= 0) {
        return { leadDays: entry.sewingLeadDays, isCustom: entry.sewingLeadDays !== 2 };
      }
    }
  }

  // Check modelCatalogue standard setting
  if (modelCatalogue && modelCatalogue.length > 0) {
    const catItem = modelCatalogue.find(m => m.name.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === normStyle);
    if (catItem && typeof catItem.standardSewingLeadDays === 'number' && catItem.standardSewingLeadDays >= 0) {
      return { leadDays: catItem.standardSewingLeadDays, isCustom: catItem.standardSewingLeadDays !== 2 };
    }
  }

  // Standard factory default: 2 business days before FG
  return { leadDays: 2, isCustom: false };
};

// Calculate ETA items for orders in Cutting (Cutting + 7 business days prelim estimate), in Sewing (sewing rules), or arrived at FG
export const computeFGETAItems = (
  orders: ProductionOrder[],
  offDays: string[] = [],
  ovtDays: string[] = [],
  ovtConfigs: OvertimeConfigsMap = {},
  modelLeadTimes: ModelLeadTimesMap = {},
  modelCatalogue: ModelCatalogueItem[] = [],
  todayStr: string = formatLocalDate(new Date())
): FGETAItem[] => {
  // Orders in cutting, in sewing, or arrived at FG appear on this ETA board
  const eligibleOrders = orders.filter(order => {
    if (order.isArchived) return false;

    const statusLower = (order.status || '').toLowerCase();
    const isArrivedFG = !!order.actualFGFinishDate || 
      statusLower.includes('finish') || 
      statusLower.includes('good') || 
      statusLower.includes('complete') || 
      statusLower.includes('done') ||
      statusLower.includes('fg');

    const histSewingDate = getActualDateFromHistory(order, 'sewing');
    const isInSewing = !!order.actualSewingStart || !!histSewingDate || statusLower.includes('sew');

    const histCuttingDate = getActualDateFromHistory(order, 'cutting');
    const isInCutting = !!order.actualCuttingStart || !!histCuttingDate || statusLower.includes('cut');

    return isArrivedFG || isInSewing || isInCutting;
  });

  return eligibleOrders.map(order => {
    const { leadDays: sewingLeadDays, isCustom: isCustomLeadTime } = getSewingLeadDaysForOrder(order, modelLeadTimes, modelCatalogue);

    const statusLower = (order.status || '').toLowerCase();
    const isArrivedFG = !!order.actualFGFinishDate || 
      statusLower.includes('finish') || 
      statusLower.includes('good') || 
      statusLower.includes('complete') || 
      statusLower.includes('done') ||
      statusLower.includes('fg');

    const histSewingDate = getActualDateFromHistory(order, 'sewing');
    const isInSewing = !isArrivedFG && (!!order.actualSewingStart || !!histSewingDate || statusLower.includes('sew'));

    const histCuttingDate = getActualDateFromHistory(order, 'cutting');
    const isInCutting = !isArrivedFG && !isInSewing && (!!order.actualCuttingStart || !!histCuttingDate || statusLower.includes('cut'));

    // Detect actual FG date and whether delivered today
    const actualFgRaw = order.actualFGFinishDate || getActualDateFromHistory(order, 'fg');
    let actualFgFormatted = '';
    if (actualFgRaw) {
      if (actualFgRaw.includes('T')) {
        try {
          const d = new Date(actualFgRaw);
          if (!isNaN(d.getTime())) {
            actualFgFormatted = formatLocalDate(d);
          }
        } catch {
          actualFgFormatted = actualFgRaw.substring(0, 10);
        }
      }
      if (!actualFgFormatted) {
        actualFgFormatted = actualFgRaw.substring(0, 10);
      }
    }

    // Cutting date calculation
    const cutStartRaw = order.actualCuttingStart || histCuttingDate;
    let cuttingStartDate = '';
    if (cutStartRaw) {
      if (cutStartRaw.includes('T')) {
        try {
          const cd = new Date(cutStartRaw);
          if (!isNaN(cd.getTime())) {
            cuttingStartDate = formatLocalDate(cd);
          }
        } catch {}
      }
      if (!cuttingStartDate) {
        cuttingStartDate = cutStartRaw.substring(0, 10);
      }
    } else if (order.cuttingDueDate) {
      cuttingStartDate = order.cuttingDueDate.substring(0, 10);
    } else if (order.startDate) {
      cuttingStartDate = order.startDate.substring(0, 10);
    } else {
      cuttingStartDate = todayStr;
    }

    let sewingStartDate = '';
    let sewingEndDate = '';
    let fgEtaDate = '';
    let isSewingStarted = false;
    let isSewingCompleted = false;
    let sewingStartType: 'actual' | 'scheduled' = 'scheduled';
    let isCuttingEstimate = false;

    if (isArrivedFG) {
      isSewingStarted = true;
      isSewingCompleted = true;
      sewingStartType = 'actual';
      const actualFg = (actualFgFormatted || (order.actualFGFinishDate ? order.actualFGFinishDate.substring(0, 10) : '') || order.dueDate || todayStr).substring(0, 10);
      const actualSew = order.actualSewingStart || getActualDateFromHistory(order, 'sewing');
      sewingStartDate = actualSew ? actualSew.substring(0, 10) : actualFg;
      sewingEndDate = actualFg;
      fgEtaDate = actualFg;
      isCuttingEstimate = false;
    } else if (isInSewing) {
      // Order reached sewing: sewing rules supersede cutting +5d rule!
      isSewingStarted = true;
      isSewingCompleted = false;
      isCuttingEstimate = false;
      const sewStartRaw = order.actualSewingStart || histSewingDate;
      sewingStartType = sewStartRaw ? 'actual' : 'scheduled';
      sewingStartDate = sewStartRaw 
        ? sewStartRaw.substring(0, 10) 
        : (order.sewingDueDate || todayStr).substring(0, 10);
      
      const hasRealSewStartTimestamp = !!(order.actualSewingStart || histSewingDate);
      let effectiveSewingLeadDays = sewingLeadDays;
      if (hasRealSewStartTimestamp && sewStartRaw) {
        const sewStartUtcMs = new Date(sewStartRaw).getTime();
        if (!isNaN(sewStartUtcMs)) {
          const wibHour = new Date(sewStartUtcMs + 7 * 60 * 60 * 1000).getUTCHours();
          if (wibHour >= 12) {
            effectiveSewingLeadDays += 1;
          }
        }
      }

      sewingEndDate = getBusinessDaysAfter(
        sewingStartDate,
        effectiveSewingLeadDays,
        offDays,
        ovtDays,
        'sewing',
        ovtConfigs
      );
      fgEtaDate = sewingEndDate;
    } else {
      // Order is in cutting: FG ETA = Cutting Date + 5 working days (preliminary estimate)
      isCuttingEstimate = true;
      isSewingStarted = false;
      isSewingCompleted = false;
      sewingStartType = 'scheduled';
      sewingStartDate = (order.sewingDueDate || getBusinessDaysAfter(cuttingStartDate, 2, offDays, ovtDays, 'cutting', ovtConfigs)).substring(0, 10);

      const cuttingFgEta = getBusinessDaysAfter(
        cuttingStartDate,
        5,
        offDays,
        ovtDays,
        'cutting',
        ovtConfigs
      );
      sewingEndDate = cuttingFgEta;
      fgEtaDate = cuttingFgEta;
    }

    const autoFgEtaDate = fgEtaDate;
    const isCustomFGEta = Boolean(order.fgEtaDate && order.fgEtaDate.trim());
    if (isCustomFGEta && order.fgEtaDate) {
      fgEtaDate = order.fgEtaDate.trim().substring(0, 10);
    } else {
      fgEtaDate = autoFgEtaDate;
    }

    // Check if order was delivered today: strictly requires an actual completion date matching today
    const hasActualFgToday = Boolean(
      (actualFgFormatted && actualFgFormatted === todayStr) ||
      (actualFgRaw && actualFgRaw.substring(0, 10) === todayStr) ||
      (order.actualFGFinishDate && order.actualFGFinishDate.substring(0, 10) === todayStr)
    );
    const isDeliveredToday = isArrivedFG && hasActualFgToday;

    // Planned Delivery Date (Customer Contract Date) - NOT the same as FG ETA
    const plannedDeliveryDate = (order.dueDate || fgEtaDate).substring(0, 10);
    const targetDueDate = plannedDeliveryDate;

    // Variance calculation: difference between Planned Delivery and FG ETA (Sewing End)
    const rawDiff = countWorkingDaysDifference(plannedDeliveryDate, fgEtaDate, offDays, ovtDays);
    const delayDays = -rawDiff; // positive = late, negative = early, 0 = on time
    const varianceDays = delayDays;

    let statusType: 'arrived' | 'on_time' | 'delayed' | 'early';
    let statusLabel: string;

    if (isArrivedFG) {
      statusType = 'arrived';
      statusLabel = delayDays > 0 ? `ARRIVED (+${delayDays}D)` : delayDays < 0 ? `ARRIVED (-${Math.abs(delayDays)}D)` : 'ARRIVED';
    } else if (delayDays > 0) {
      statusType = 'delayed';
      statusLabel = `DELAYED +${delayDays}D`;
    } else if (delayDays < 0) {
      statusType = 'early';
      statusLabel = `EARLY -${Math.abs(delayDays)}D`;
    } else {
      statusType = 'on_time';
      statusLabel = 'ON TIME';
    }

    const progressPercent = isArrivedFG ? 100 : isInSewing ? 70 : 35;

    return {
      order,
      sewingLeadDays,
      isCustomLeadTime,
      sewingStartDate: sewingStartDate.substring(0, 10),
      sewingEndDate: sewingEndDate.substring(0, 10),
      isSewingStarted,
      isSewingCompleted,
      sewingStartType,
      isArrivedFG,
      isDeliveredToday,
      actualFGDate: actualFgFormatted || (order.actualFGFinishDate ? order.actualFGFinishDate.substring(0, 10) : undefined),
      fgEtaDate: fgEtaDate.substring(0, 10),
      autoFgEtaDate,
      isCustomFGEta,
      plannedDeliveryDate,
      targetDueDate,
      color: order.color || '',
      delayDays,
      varianceDays,
      statusType,
      statusLabel,
      currentStage: order.status,
      progressPercent,
      isCuttingEstimate,
      cuttingStartDate: cuttingStartDate.substring(0, 10)
    };
  });
};

export const FGETABoard: React.FC<FGETABoardProps> = ({
  orders,
  processes,
  offDays = [],
  ovtDays = [],
  ovtConfigs = {},
  modelLeadTimes = {},
  modelCatalogue = [],
  availableLines = ['Line 1', 'Line 2', 'Line 3', 'Line 4', 'Line 5'],
  selectedMonthFilter = 'All',
  onSelectOrder,
  isReadOnly = false,
  isAdmin = false,
  isPublicView = false,
  onUpdateOrder,
}) => {
  // Admin Editing FG ETA Modal State
  const [editingFGEtaItem, setEditingFGEtaItem] = useState<FGETAItem | null>(null);
  const [editEtaDateValue, setEditEtaDateValue] = useState<string>('');
  const [editEtaNoteValue, setEditEtaNoteValue] = useState<string>('');

  useEffect(() => {
    if (editingFGEtaItem) {
      setEditEtaDateValue(editingFGEtaItem.fgEtaDate);
      setEditEtaNoteValue('');
    }
  }, [editingFGEtaItem]);

  const handleSaveFGEta = () => {
    if (!editingFGEtaItem || !onUpdateOrder || !editEtaDateValue) return;
    const item = editingFGEtaItem;
    const noteText = editEtaNoteValue.trim();
    const updatedOrder: ProductionOrder = {
      ...item.order,
      fgEtaDate: editEtaDateValue,
      notes: noteText ? `${item.order.notes ? item.order.notes + '\n' : ''}[FG ETA set to ${editEtaDateValue} by Admin: ${noteText}]` : item.order.notes,
      history: [
        ...(item.order.history || []),
        {
          timestamp: new Date().toISOString(),
          fromStatus: item.order.status,
          toStatus: item.order.status,
          notes: `FG ETA set to ${editEtaDateValue}${noteText ? ` (${noteText})` : ''} by Admin`
        }
      ]
    };
    onUpdateOrder(updatedOrder);
    setEditingFGEtaItem(null);
  };

  const handleResetFGEtaToAuto = () => {
    if (!editingFGEtaItem || !onUpdateOrder) return;
    const item = editingFGEtaItem;
    const updatedOrder: ProductionOrder = {
      ...item.order,
      fgEtaDate: undefined,
      history: [
        ...(item.order.history || []),
        {
          timestamp: new Date().toISOString(),
          fromStatus: item.order.status,
          toStatus: item.order.status,
          notes: `FG ETA reset to system auto-calculation (${item.autoFgEtaDate}) by Admin`
        }
      ]
    };
    onUpdateOrder(updatedOrder);
    setEditingFGEtaItem(null);
  };
  // State
  // Day mode as default ('light') with optional terminal dark mode
  const [themeMode, setThemeMode] = useState<'terminal' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('fg_eta_board_theme');
      if (saved === 'terminal' || saved === 'light') return saved;
    } catch {}
    return 'light'; // Default to Day Mode as requested
  });

  // Time horizon filter: default to strictly '8days' ahead
  const [timeHorizon, setTimeHorizon] = useState<'8days' | '14days' | 'all' | '5days'>('8days');
  const [includeOverdue, setIncludeOverdue] = useState<boolean>(true);

  // Delivered filter: by default do NOT show already delivered orders
  const [showDelivered, setShowDelivered] = useState<boolean>(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [lineFilter, setLineFilter] = useState<string>('All');
  const [buyerFilter, setBuyerFilter] = useState<string>(ALL_BUYERS_VALUE);
  const [stageFilter, setStageFilter] = useState<'all' | 'cutting' | 'sewing' | 'fg'>('all');

  const buyerOptions = useMemo(() => ({
    buyers: getUniqueBuyers(orders),
    includeNoBuyer: hasOrdersWithoutBuyer(orders),
  }), [orders]);

  // Cutting stage is only visible to Admin; reset filter if user is not admin
  useEffect(() => {
    if (!isAdmin && stageFilter === 'cutting') {
      setStageFilter('all');
    }
  }, [isAdmin, stageFilter]);

  const [sortBy, setSortBy] = useState<'etaAsc' | 'etaDesc' | 'delayDesc' | 'poAsc' | 'qtyDesc'>('etaAsc');
  const [showSecondaryFilters, setShowSecondaryFilters] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [detailOrder, setDetailOrder] = useState<ProductionOrder | null>(null);
  const [selectedColorForDetail, setSelectedColorForDetail] = useState<{ colorName: string; order: ProductionOrder } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEscapeKey(() => setEditingFGEtaItem(null), Boolean(editingFGEtaItem));
  useEscapeKey(() => setIsFullscreen(false), isFullscreen);

  // Date references for Horizon Filtering
  const today = useMemo(() => new Date(), []);
  const todayStr = useMemo(() => formatLocalDate(today), [today]);

  // Calendar 8 days ahead (Default horizon)
  const cal8DaysStr = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + 8);
    return formatLocalDate(d);
  }, [today]);

  // Working shifts 8 days ahead (accounting for factory offDays & ovtDays)
  const bus8DaysStr = useMemo(() => {
    return getBusinessDaysAfter(todayStr, 8, offDays, ovtDays, 'fg', ovtConfigs);
  }, [todayStr, offDays, ovtDays, ovtConfigs]);

  // Max of calendar or working shifts for full 8-day horizon coverage
  const eightDaysAheadStr = useMemo(() => {
    return bus8DaysStr > cal8DaysStr ? bus8DaysStr : cal8DaysStr;
  }, [bus8DaysStr, cal8DaysStr]);

  // Calendar 5 days ahead
  const cal5DaysStr = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + 5);
    return formatLocalDate(d);
  }, [today]);

  // Working shifts 5 days ahead (accounting for factory offDays & ovtDays)
  const bus5DaysStr = useMemo(() => {
    return getBusinessDaysAfter(todayStr, 5, offDays, ovtDays, 'fg', ovtConfigs);
  }, [todayStr, offDays, ovtDays, ovtConfigs]);

  // Max of calendar or working shifts for full 5-day horizon coverage
  const fiveDaysAheadStr = useMemo(() => {
    return bus5DaysStr > cal5DaysStr ? bus5DaysStr : cal5DaysStr;
  }, [bus5DaysStr, cal5DaysStr]);


  // 14 days ahead
  const fourteenDaysAheadStr = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + 14);
    const c14 = formatLocalDate(d);
    const b14 = getBusinessDaysAfter(todayStr, 14, offDays, ovtDays, 'fg', ovtConfigs);
    return b14 > c14 ? b14 : c14;
  }, [today, todayStr, offDays, ovtDays, ovtConfigs]);

  // Toggle fullscreen
  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().then(() => {
        setIsFullscreen(true);
      }).catch(() => {
        setIsFullscreen(!isFullscreen);
      });
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => {
          setIsFullscreen(false);
        }).catch(() => {
          setIsFullscreen(false);
        });
      } else {
        setIsFullscreen(false);
      }
    }
  };

  // Sync fullscreen state with browser events (e.g. Esc key)
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Calculate ETA items (Cutting stage is only visible to Admin)
  const etaItems = useMemo<FGETAItem[]>(() => {
    const raw = computeFGETAItems(
      orders,
      offDays,
      ovtDays,
      ovtConfigs,
      modelLeadTimes,
      modelCatalogue,
      todayStr
    );
    // Cutting stage is only visible to Admin
    if (!isAdmin) {
      return raw.filter(item => !item.isCuttingEstimate);
    }
    return raw;
  }, [orders, offDays, ovtDays, ovtConfigs, modelLeadTimes, modelCatalogue, todayStr, isAdmin]);

  // Filter and sort items
  const filteredAndSortedItems = useMemo(() => {
    let result = [...etaItems];

    // Ensure cutting stage is strictly hidden for non-admin
    if (!isAdmin) {
      result = result.filter(item => !item.isCuttingEstimate);
    }

    // 1. "dont hide the delivered if it delivered today":
    // Exclude finished goods unless explicitly toggled on OR delivered today
    if (!showDelivered) {
      result = result.filter(item => !item.isArrivedFG || item.isDeliveredToday);
    }

    // 2. Time horizon filtering (always include items delivered today)
    if (timeHorizon === '8days') {
      result = result.filter(item => {
        if (item.isDeliveredToday) return true;
        if (includeOverdue && item.fgEtaDate < todayStr && !item.isArrivedFG) {
          return true;
        }
        return item.fgEtaDate >= todayStr && item.fgEtaDate <= eightDaysAheadStr;
      });
    } else if (timeHorizon === '5days') {
      result = result.filter(item => {
        if (item.isDeliveredToday) return true;
        if (includeOverdue && item.fgEtaDate < todayStr && !item.isArrivedFG) {
          return true;
        }
        return item.fgEtaDate >= todayStr && item.fgEtaDate <= fiveDaysAheadStr;
      });
    } else if (timeHorizon === '14days') {
      result = result.filter(item => {
        if (item.isDeliveredToday) return true;
        if (includeOverdue && item.fgEtaDate < todayStr && !item.isArrivedFG) {
          return true;
        }
        return item.fgEtaDate >= todayStr && item.fgEtaDate <= fourteenDaysAheadStr;
      });
    } else {
      // Global Month Filter (applicable in 'all' view)
      if (selectedMonthFilter && selectedMonthFilter !== 'All') {
        result = result.filter(item => {
          if (item.isDeliveredToday) return true;
          const m = (item.targetDueDate || item.fgEtaDate).substring(0, 7);
          return m === selectedMonthFilter;
        });
      }
    }

    // Line Filter
    if (lineFilter !== 'All') {
      result = result.filter(item => (item.order.line || 'Line 2') === lineFilter);
    }

    // Buyer Filter
    if (buyerFilter !== ALL_BUYERS_VALUE) {
      result = result.filter(item => matchesBuyerFilter(item.order, buyerFilter));
    }

    // Stage Filter
    if (stageFilter === 'cutting') {
      result = result.filter(item => item.isCuttingEstimate);
    } else if (stageFilter === 'sewing') {
      result = result.filter(item => (!item.isArrivedFG && !item.isCuttingEstimate) || item.isDeliveredToday);
    } else if (stageFilter === 'fg') {
      result = result.filter(item => item.isArrivedFG);
    }

    // Search Term
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      result = result.filter(item => 
        item.order.orderNumber.toLowerCase().includes(q) ||
        (item.order.styleCode || '').toLowerCase().includes(q) ||
        (item.order.customer || '').toLowerCase().includes(q) ||
        (item.order.line || '').toLowerCase().includes(q) ||
        (item.order.color || '').toLowerCase().includes(q)
      );
    }

    // Sorting: all sew stage orders & delivered today first (in their natural date place), then cutting stage, then past delivered
    result.sort((a, b) => {
      const getStageRank = (item: FGETAItem) => {
        // 0 = Active in Sewing stage OR Delivered Today (keeps Delivered Today in its chronological date place)
        if (item.isDeliveredToday || (!item.isArrivedFG && !item.isCuttingEstimate)) return 0;
        // 1 = Active in Cutting stage
        if (!item.isArrivedFG && item.isCuttingEstimate) return 1;
        // 2 = Past delivered (if shown)
        return 2;
      };

      const rankA = getStageRank(a);
      const rankB = getStageRank(b);
      if (rankA !== rankB) {
        return rankA - rankB;
      }

      if (sortBy === 'etaAsc') {
        const cmp = a.fgEtaDate.localeCompare(b.fgEtaDate);
        if (cmp !== 0) return cmp;
        if (a.isDeliveredToday !== b.isDeliveredToday) {
          return a.isDeliveredToday ? 1 : -1;
        }
        return a.order.orderNumber.localeCompare(b.order.orderNumber);
      } else if (sortBy === 'etaDesc') {
        const cmp = b.fgEtaDate.localeCompare(a.fgEtaDate);
        if (cmp !== 0) return cmp;
        if (a.isDeliveredToday !== b.isDeliveredToday) {
          return a.isDeliveredToday ? 1 : -1;
        }
        return a.order.orderNumber.localeCompare(b.order.orderNumber);
      } else if (sortBy === 'delayDesc') {
        const cmp = b.delayDays - a.delayDays;
        if (cmp !== 0) return cmp;
        return a.fgEtaDate.localeCompare(b.fgEtaDate);
      } else if (sortBy === 'poAsc') {
        return a.order.orderNumber.localeCompare(b.order.orderNumber);
      } else if (sortBy === 'qtyDesc') {
        return (b.order.quantity || 0) - (a.order.quantity || 0);
      }
      return 0;
    });

    return result;
  }, [
    etaItems, 
    showDelivered, 
    timeHorizon, 
    includeOverdue, 
    todayStr, 
    eightDaysAheadStr,
    fiveDaysAheadStr, 
    fourteenDaysAheadStr, 
    selectedMonthFilter, 
    lineFilter, 
    buyerFilter,
    stageFilter, 
    searchTerm, 
    sortBy,
    isAdmin
  ]);

  // Global KPI summary counts
  const summary = useMemo(() => {
    const totalVisible = filteredAndSortedItems.length;
    const allActive = etaItems.filter(i => !i.isArrivedFG);
    const totalDelivered = etaItems.filter(i => i.isArrivedFG).length;
    const deliveredTodayCount = etaItems.filter(i => i.isDeliveredToday).length;
    const pastDeliveredCount = Math.max(0, totalDelivered - deliveredTodayCount);
    const overdueCount = allActive.filter(i => i.fgEtaDate < todayStr).length;

    const inCutting = filteredAndSortedItems.filter(i => i.isCuttingEstimate).length;
    const inSewing = filteredAndSortedItems.filter(i => !i.isArrivedFG && !i.isCuttingEstimate).length;
    const delayed = filteredAndSortedItems.filter(i => i.statusType === 'delayed').length;
    const onTime = filteredAndSortedItems.filter(i => i.statusType === 'on_time' || (i.statusType === 'arrived' && i.delayDays <= 0)).length;
    const onTimeRate = totalVisible > 0 ? Math.round((onTime / totalVisible) * 100) : 100;
    
    // Average sewing lead days of visible orders
    const totalLeadDays = filteredAndSortedItems.reduce((acc, curr) => acc + curr.sewingLeadDays, 0);
    const avgLeadDays = totalVisible > 0 ? (totalLeadDays / totalVisible).toFixed(1) : '2.0';

    return { 
      total: totalVisible, 
      arrived: totalDelivered,
      inCutting,
      inSewing, 
      delayed, 
      onTime, 
      onTimeRate, 
      avgLeadDays,
      totalPipeline: allActive.length,
      totalDelivered,
      deliveredTodayCount,
      pastDeliveredCount,
      overdueCount
    };
  }, [filteredAndSortedItems, etaItems, todayStr]);

  // Export to CSV
  const exportToCSV = () => {
    const headers = [
      'FG ETA (Date Only)',
      'ETA Calculation Source',
      'ETA vs Plan (Status)',
      'PO Number',
      'Model / Style',
      'Color',
      'Customer',
      'Line',
      'Unit (Quantity)',
      'Stage Start Date',
      'Planned Delivery Date',
      'Variance (Working Days)'
    ];

    const rows = filteredAndSortedItems.map(item => [
      item.fgEtaDate,
      item.isCuttingEstimate ? '"Cutting (Preliminary Estimate)"' : item.isArrivedFG ? '"Delivered / Arrived"' : '"Sewing Rule Lead Time"',
      `"${item.statusLabel}"`,
      `"${item.order.orderNumber.toUpperCase()}"`,
      `"${(item.order.styleCode || '').replace(/"/g, '""')}"`,
      `"${(item.order.color || '').replace(/"/g, '""')}"`,
      `"${(item.order.customer || '').replace(/"/g, '""')}"`,
      `"${item.order.line || 'Line 2'}"`,
      item.order.quantity || 0,
      item.isCuttingEstimate ? item.cuttingStartDate || '-' : item.sewingStartDate,
      item.plannedDeliveryDate,
      item.delayDays
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `FG_ETA_Board_${formatLocalDate(new Date())}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const isDark = themeMode === 'terminal';

  return (
    <div 
      ref={containerRef}
      className={`rounded-3xl transition-colors duration-300 font-sans antialiased ${
        isDark 
          ? 'bg-[#090d16] text-slate-100 border border-slate-800 shadow-2xl' 
          : 'bg-white text-slate-800 border border-slate-200 shadow-sm'
      } ${isFullscreen ? 'fixed inset-0 z-50 rounded-none overflow-y-auto p-4 sm:p-6' : 'p-4 sm:p-6 w-full'}`}
    >
      {/* Top Banner */}
      {isFullscreen ? (
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-200/20">
          <div className="flex items-center space-x-3">
            <div className={`h-11 w-11 rounded-2xl flex items-center justify-center shrink-0 border ${
              isDark 
                ? 'bg-amber-500/10 text-amber-400 border-amber-500/30 shadow-[0_0_20px_rgba(245,158,11,0.2)]' 
                : 'bg-indigo-50 text-indigo-700 border-indigo-200'
            }`}>
              <TrainFront size={22} className="stroke-[2.5]" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight uppercase">
                {isDark ? 'Terminal Schedule: FG ETA Board' : 'Finished Goods ETA Board'}
              </h2>
            </div>
          </div>

          <button
            onClick={toggleFullscreen}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition-all border cursor-pointer ${
              isDark 
                ? 'bg-slate-800/80 hover:bg-slate-800 text-slate-300 border-slate-700' 
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
            }`}
            title="Exit Kiosk Display"
          >
            <Minimize2 size={13} className="stroke-[2.5]" />
            <span>Exit Kiosk</span>
          </button>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 mb-3.5 border-b border-slate-200/20">
          <div className="flex items-center space-x-3">
            <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border ${
              isDark 
                ? 'bg-amber-500/10 text-amber-400 border-amber-500/30 shadow-[0_0_20px_rgba(245,158,11,0.2)]' 
                : 'bg-indigo-50 text-indigo-700 border-indigo-200'
            }`}>
              <TrainFront size={20} className="stroke-[2.5]" />
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-black tracking-tight uppercase">
                {isDark ? 'Terminal Schedule: FG ETA Board' : 'Finished Goods ETA Board'}
              </h2>
              <span className={`text-[11px] font-bold font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {filteredAndSortedItems.length} Orders
              </span>
            </div>
          </div>

          {/* Action buttons & mode switcher */}
          <div className="flex items-center flex-wrap gap-2 self-end sm:self-auto">
            {/* Theme switcher */}
            <button
              onClick={() => setThemeMode(isDark ? 'light' : 'terminal')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all border cursor-pointer ${
                isDark 
                  ? 'bg-slate-800/80 hover:bg-slate-800 text-amber-400 border-slate-700' 
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
              }`}
              title="Toggle between Flight Terminal Dark Mode & Light Mode"
            >
              {isDark ? <Sun size={13} className="stroke-[2.5]" /> : <Moon size={13} className="stroke-[2.5]" />}
              <span>{isDark ? 'Day Mode' : 'Terminal Board'}</span>
            </button>

            {/* Export CSV button */}
            <button
              onClick={exportToCSV}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all border cursor-pointer ${
                isDark 
                  ? 'bg-emerald-950/40 hover:bg-emerald-900/60 text-emerald-400 border-emerald-800/60' 
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
              }`}
              title="Export FG ETA table to CSV"
            >
              <Download size={13} className="stroke-[2.5]" />
              <span>Export CSV</span>
            </button>

            {/* Fullscreen Kiosk toggle */}
            <button
              onClick={toggleFullscreen}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all border cursor-pointer ${
                isDark 
                  ? 'bg-indigo-950/40 hover:bg-indigo-900/60 text-indigo-300 border-indigo-800/60' 
                  : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
              }`}
              title="Toggle Fullscreen / Kiosk display mode for TV screens"
            >
              {isFullscreen ? <Minimize2 size={13} className="stroke-[2.5]" /> : <Maximize2 size={13} className="stroke-[2.5]" />}
              <span>{isFullscreen ? 'Exit Kiosk' : 'Kiosk Display'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Unified Action & Filter Control Bar (Hidden in Kiosk Display) */}
      {!isFullscreen && (
        <div className={`p-3 rounded-2xl mb-4 border transition-all shadow-3xs space-y-2.5 ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}>
          {/* Tier 1: Search PO/Style/Customer on Left | Stage Segment & Sort on Right */}
          <div className="flex items-center justify-between flex-wrap gap-2.5">
            {/* Search Input */}
            <div className={`flex items-center space-x-2 px-3 h-8.5 rounded-xl border text-xs w-full sm:w-72 transition-all ${
              isDark 
                ? 'bg-slate-800/80 border-slate-700 text-white focus-within:border-amber-400/60 focus-within:bg-slate-800' 
                : 'bg-slate-50 border-slate-200 text-slate-800 focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-100'
            }`}>
              <Search size={13} className="text-slate-400 shrink-0" />
              <input
                type="text"
                placeholder="Search PO, style, customer..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="bg-transparent outline-hidden w-full text-xs font-semibold placeholder:text-slate-400"
              />
              {searchTerm && (
                <button 
                  onClick={() => setSearchTerm('')} 
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs cursor-pointer p-0.5"
                  title="Clear search"
                >
                  ×
                </button>
              )}
            </div>

            {/* Stage Selector & Sort Dropdown (Hidden on Public FG ETA) */}
            {!isPublicView && (
            <div className="flex items-center flex-wrap gap-2">
              {/* Stage Segmented Control */}
              <div className={`flex items-center p-0.5 h-8.5 rounded-xl border text-xs overflow-x-auto ${
                isDark ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-100 border-slate-200/80'
              }`}>
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 px-2 shrink-0">Stage:</span>
                {[
                  { id: 'all', label: 'All Stages' },
                  ...(isAdmin ? [{ id: 'cutting', label: '✂️ Cutting' }] : []),
                  { id: 'sewing', label: '🧵 Sewing' },
                  ...(showDelivered ? [{ id: 'fg', label: '📦 FG' }] : []),
                ].map(st => (
                  <button
                    key={st.id}
                    onClick={() => setStageFilter(st.id as any)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                      stageFilter === st.id
                        ? isDark 
                          ? 'bg-amber-400 text-slate-950 font-black shadow-xs' 
                          : 'bg-white text-slate-900 font-extrabold shadow-3xs'
                        : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              {/* Sort Dropdown */}
              <div className={`flex items-center space-x-1.5 px-2.5 h-8.5 rounded-xl border text-xs ${
                isDark ? 'bg-slate-800/80 border-slate-700 hover:bg-slate-800' : 'bg-slate-50 border-slate-200 hover:bg-white'
              }`}>
                <ArrowUpDown size={12} className="text-slate-400 shrink-0" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  className={`bg-transparent outline-hidden text-[10px] font-bold uppercase cursor-pointer ${
                    isDark ? 'text-slate-300' : 'text-slate-800'
                  }`}
                >
                  <option value="etaAsc" className={isDark ? 'bg-slate-900' : 'bg-white text-slate-900'}>ETA Date (Earliest)</option>
                  <option value="etaDesc" className={isDark ? 'bg-slate-900' : 'bg-white text-slate-900'}>ETA Date (Latest)</option>
                  <option value="delayDesc" className={isDark ? 'bg-slate-900' : 'bg-white text-slate-900'}>Most Delayed First</option>
                  <option value="poAsc" className={isDark ? 'bg-slate-900' : 'bg-white text-slate-900'}>PO Number A-Z</option>
                  <option value="qtyDesc" className={isDark ? 'bg-slate-900' : 'bg-white text-slate-900'}>Quantity (High-Low)</option>
                </select>
              </div>

              {/* More Filters Toggle (Horizon, Line, Overdue, Delivered) */}
              <button
                type="button"
                onClick={() => setShowSecondaryFilters(prev => !prev)}
                className={`flex items-center space-x-1.5 px-2.5 h-8.5 rounded-xl border text-[10px] font-extrabold uppercase transition-all cursor-pointer ${
                  showSecondaryFilters
                    ? isDark
                      ? 'bg-amber-400/20 text-amber-300 border-amber-400/40'
                      : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : isDark
                      ? 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white'
                }`}
                title="Show or hide Horizon, Line, Overdue, and Delivered filters"
              >
                <Filter size={11} />
                <span>{timeHorizon === '8days' ? '8d' : timeHorizon === '14days' ? '14d' : 'All'} • {lineFilter}{buyerFilter !== ALL_BUYERS_VALUE ? ` • ${buyerFilter === NO_BUYER_VALUE ? 'No Buyer' : buyerFilter}` : ''}</span>
                {showSecondaryFilters ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            </div>
            )}
          </div>

          {!isPublicView && showSecondaryFilters && (
          <>
          {/* Divider between Tier 1 (Search & Filters) and Tier 2 (Scope & Toggles) */}
          <div className={`h-px w-full ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`} />

          {/* Tier 2: Horizon & Line Scopes on Left | Overdue & Delivered Toggles on Right */}
          <div className="flex items-center justify-between flex-wrap gap-2.5">
            {/* Left: Horizon & Line Slicers */}
            <div className="flex items-center flex-wrap gap-2">
              {/* Horizon Selector */}
              <div className={`flex items-center p-0.5 h-8.5 rounded-xl border text-xs overflow-x-auto ${
                isDark ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-100 border-slate-200/80'
              }`}>
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 px-2 flex items-center gap-1 shrink-0">
                  <Calendar size={11} />
                  Horizon:
                </span>
                {[
                  { id: '8days', label: '8 Days Ahead', range: `${todayStr.slice(5)} → ${eightDaysAheadStr.slice(5)}` },
                  { id: '14days', label: '14 Days', range: `${todayStr.slice(5)} → ${fourteenDaysAheadStr.slice(5)}` },
                  { id: 'all', label: 'All Active Pipeline', range: 'All' },
                ].map(h => (
                  <button
                    key={h.id}
                    onClick={() => setTimeHorizon(h.id as any)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer flex items-center space-x-1.5 whitespace-nowrap ${
                      timeHorizon === h.id
                        ? isDark 
                          ? 'bg-amber-400 text-slate-950 font-black shadow-xs' 
                          : 'bg-indigo-600 text-white font-extrabold shadow-3xs'
                        : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{h.label}</span>
                    {timeHorizon === h.id && h.id !== 'all' && (
                      <span className={`text-[8.5px] font-mono px-1.5 py-0.2 rounded-md ${
                        isDark ? 'bg-amber-300 text-slate-950 font-black' : 'bg-indigo-700 text-white font-bold'
                      }`}>
                        {h.range}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Line Selector */}
              <div className={`flex items-center p-0.5 h-8.5 rounded-xl border text-xs ${
                isDark ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-100 border-slate-200/80'
              }`}>
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 px-2">Line:</span>
                {['All', ...availableLines.slice(0, 3)].map(ln => (
                  <button
                    key={ln}
                    onClick={() => setLineFilter(ln)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase transition-all cursor-pointer ${
                      lineFilter === ln
                        ? isDark 
                          ? 'bg-amber-500 text-slate-950 font-black shadow-xs' 
                          : 'bg-white text-slate-900 font-extrabold shadow-3xs'
                        : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ln}
                  </button>
                ))}
              </div>

              {/* Buyer Selector */}
              <div className={`flex items-center gap-1.5 px-2.5 h-8.5 rounded-xl border text-xs ${
                buyerFilter !== ALL_BUYERS_VALUE
                  ? isDark
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                    : 'bg-indigo-50 border-indigo-300 text-indigo-800'
                  : isDark
                    ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                    : 'bg-slate-100 border-slate-200/80 text-slate-700'
              }`}>
                <Building2 size={12} className="shrink-0 opacity-75" />
                <span className="text-[9px] font-black uppercase tracking-wider opacity-70">Buyer:</span>
                <select
                  value={buyerFilter}
                  onChange={(e) => setBuyerFilter(e.target.value)}
                  className="bg-transparent text-[10.5px] font-bold outline-none cursor-pointer max-w-[140px]"
                  title="Filter orders by buyer"
                >
                  <option value={ALL_BUYERS_VALUE} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>All</option>
                  {buyerOptions.buyers.map((b) => (
                    <option key={b} value={b} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                      {b}
                    </option>
                  ))}
                  {buyerOptions.includeNoBuyer && (
                    <option value={NO_BUYER_VALUE} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>(No Buyer)</option>
                  )}
                </select>
              </div>
            </div>

            {/* Right: Overdue and Delivered status toggles */}
            <div className="flex items-center flex-wrap gap-2">
              {/* Overdue items toggle */}
              {summary.overdueCount > 0 && (
                <button
                  onClick={() => setIncludeOverdue(!includeOverdue)}
                  className={`flex items-center space-x-1.5 px-3 h-8.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                    includeOverdue
                      ? isDark 
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/50 shadow-3xs' 
                        : 'bg-rose-50 text-rose-700 border-rose-200 font-extrabold shadow-3xs'
                      : isDark 
                        ? 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-rose-400' 
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-rose-800'
                  }`}
                  title="Toggle overdue active orders whose projected ETA was before today"
                >
                  <AlertTriangle size={12} className={includeOverdue ? 'text-rose-500' : 'text-slate-400'} />
                  <span>{includeOverdue ? 'Overdue Included' : '+ Include Overdue'}</span>
                  <span className="font-mono text-[10px] opacity-80">({summary.overdueCount})</span>
                </button>
              )}

              {/* Delivered items toggle */}
              <button
                onClick={() => setShowDelivered(!showDelivered)}
                className={`flex items-center space-x-1.5 px-3 h-8.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                  showDelivered
                    ? isDark 
                      ? 'bg-emerald-950/40 text-emerald-300 border-emerald-700 shadow-3xs' 
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 font-extrabold shadow-3xs'
                    : isDark 
                      ? 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-emerald-400' 
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-emerald-800'
                }`}
                title={showDelivered ? "Click to hide past delivered orders (orders delivered today remain visible)" : "Delivered today is visible. Click to show all past delivered orders as well."}
              >
                <span>{showDelivered ? '📦 All Delivered Shown' : '📦 Past Delivered Hidden'}</span>
                <span className="font-mono text-[10px] opacity-80">
                  {showDelivered ? `(${summary.totalDelivered})` : `(${summary.pastDeliveredCount} hidden)`}
                </span>
              </button>
            </div>
          </div>
          </>
          )}
        </div>
      )}

      {/* Main Timetable Board Container */}
      <div className={`rounded-2xl border overflow-hidden shadow-inner ${
        isDark ? 'bg-[#0b101e] border-slate-800' : 'bg-white border-slate-200'
      }`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[880px]">
            <thead>
              <tr className={`text-[9.5px] uppercase font-black tracking-wider border-b ${
                isDark 
                  ? 'bg-slate-900/90 text-slate-400 border-slate-800' 
                  : 'bg-slate-100/90 text-slate-600 border-slate-200'
              }`}>
                {/* 1. FG ETA (Fixed 165px single row) */}
                <th className="py-3.5 px-3 text-center w-[165px] min-w-[165px] whitespace-nowrap">
                  <div className="flex flex-col items-center whitespace-nowrap">
                    <div className="flex items-center space-x-1.5 whitespace-nowrap">
                      <span className={`inline-block px-2.5 py-0.5 rounded-md font-black tracking-wider text-[10px] whitespace-nowrap ${
                        isDark 
                          ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30' 
                          : 'bg-indigo-100 text-indigo-900 border border-indigo-200'
                      }`}>
                        FG ETA
                      </span>
                      {isAdmin && (
                        <span className="px-1.5 py-0.2 rounded text-[8px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25 whitespace-nowrap">
                          Admin
                        </span>
                      )}
                    </div>
                    <span className="text-[7.5px] opacity-70 font-bold lowercase tracking-normal mt-0.5 whitespace-nowrap">
                      arrival date
                    </span>
                  </div>
                </th>
                {/* 2. ETA vs Plan (Fixed 130px) */}
                <th className="py-3.5 px-3 text-center w-[130px] min-w-[130px] whitespace-nowrap">ETA vs Plan</th>
                {/* 3. PO # (Fixed 130px) */}
                <th className="py-3.5 px-3 w-[130px] min-w-[130px] whitespace-nowrap">PO #</th>
                {/* 4. Model & Spec (Compact: w-[260px] max-w-[320px]) */}
                <th className="py-3.5 px-3 w-[260px] max-w-[320px]">Model & Spec</th>
                {/* 5. Line (Fixed 90px) */}
                <th className="py-3.5 px-3 text-center w-[90px] min-w-[90px] whitespace-nowrap">Line</th>
                {/* 6. Unit (Fixed 100px) */}
                <th className="py-3.5 px-3 text-right w-[100px] min-w-[100px] whitespace-nowrap">Unit</th>
                {/* 7. Stage Start (Fixed 140px) */}
                <th className="py-3.5 px-4 w-[140px] min-w-[140px] whitespace-nowrap">
                  <div className="flex flex-col whitespace-nowrap">
                    <span>Stage Start</span>
                    <span className="text-[7.5px] text-slate-400 lowercase font-bold tracking-normal mt-0.5 whitespace-nowrap">
                      cut / sew date
                    </span>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-800/70' : 'divide-slate-100'}`}>
              {filteredAndSortedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center">
                    <div className="flex flex-col items-center justify-center space-y-3 px-4">
                      <div className={`h-12 w-12 rounded-full flex items-center justify-center ${
                        isDark ? 'bg-slate-800/80 text-slate-500' : 'bg-slate-100 text-slate-400'
                      }`}>
                        <TrainFront size={24} />
                      </div>
                      <span className={`text-sm font-black uppercase tracking-wider ${
                        isDark ? 'text-slate-300' : 'text-slate-700'
                      }`}>
                        No Orders Arriving in {timeHorizon === '8days' ? 'the Next 8 Days' : timeHorizon === '14days' ? 'the Next 14 Days' : 'Current Selection'}
                      </span>
                      <p className="text-xs text-slate-500 max-w-md">
                        {timeHorizon === '8days' ? (
                          <>
                            There are currently no active orders with projected FG ETA between{' '}
                            <span className="font-mono font-bold text-slate-700 dark:text-slate-300">{todayStr}</span> and{' '}
                            <span className="font-mono font-bold text-slate-700 dark:text-slate-300">{eightDaysAheadStr}</span>.
                          </>
                        ) : timeHorizon === '5days' ? (
                          <>
                            There are currently no active orders with projected FG ETA between{' '}
                            <span className="font-mono font-bold text-slate-700 dark:text-slate-300">{todayStr}</span> and{' '}
                            <span className="font-mono font-bold text-slate-700 dark:text-slate-300">{fiveDaysAheadStr}</span>.
                          </>
                        ) : (
                          'No orders match the current filters.'
                        )}
                      </p>
                      <div className="flex items-center gap-2 pt-2 flex-wrap justify-center">
                        {(timeHorizon === '8days' || timeHorizon === '5days') && (
                          <>
                            <button
                              onClick={() => setTimeHorizon('14days')}
                              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs cursor-pointer shadow-xs transition-all"
                            >
                              Expand to 14 Days Ahead
                            </button>
                            <button
                              onClick={() => setTimeHorizon('all')}
                              className={`px-3 py-1.5 font-bold rounded-xl text-xs cursor-pointer transition-all ${
                                isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                              }`}
                            >
                              View All Orders ({summary.totalPipeline})
                            </button>
                          </>
                        )}
                        {summary.overdueCount > 0 && !includeOverdue && (
                          <button
                            onClick={() => setIncludeOverdue(true)}
                            className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-bold rounded-xl text-xs cursor-pointer transition-all"
                          >
                            Include {summary.overdueCount} Overdue Orders
                          </button>
                        )}
                        {summary.pastDeliveredCount > 0 && !showDelivered && (
                          <button
                            onClick={() => setShowDelivered(true)}
                            className="px-3 py-1.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border border-emerald-300 font-bold rounded-xl text-xs cursor-pointer transition-all"
                          >
                            Show Past Delivered Orders ({summary.pastDeliveredCount})
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setSearchTerm('');
                            setLineFilter('All');
                            setBuyerFilter(ALL_BUYERS_VALUE);
                            setStageFilter('all');
                            setTimeHorizon('5days');
                            setIncludeOverdue(true);
                          }}
                          className={`px-3 py-1.5 font-bold rounded-xl text-xs cursor-pointer border transition-all ${
                            isDark ? 'border-slate-700 text-slate-400 hover:text-white' : 'border-slate-300 text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Reset Filters
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredAndSortedItems.map((item, idx) => {
                  const isDelayed = item.statusType === 'delayed';
                  const isEarly = item.statusType === 'early';
                  const isArrived = item.statusType === 'arrived';
                  const isOnTime = item.statusType === 'on_time';
                  const isDeliveredRow = item.isArrivedFG;

                  return (
                    <tr 
                      key={item.order.id || idx}
                      onClick={() => {
                        setDetailOrder(item.order);
                        if (onSelectOrder) onSelectOrder(item.order);
                      }}
                      title={`Click to view production order info for PO #${item.order.orderNumber}`}
                      className={`group transition-colors cursor-pointer ${
                        item.isArrivedFG
                          ? item.isDeliveredToday
                            ? isDark
                              ? 'bg-emerald-950/35 hover:bg-emerald-950/50 border-l-4 border-l-emerald-500' 
                              : 'bg-emerald-50/50 hover:bg-emerald-50/80 border-l-4 border-l-emerald-500'
                            : isDark
                              ? 'bg-emerald-950/15 hover:bg-emerald-950/30 border-l-4 border-l-emerald-600/40' 
                              : 'bg-emerald-50/20 hover:bg-emerald-50/40 border-l-4 border-l-emerald-400/50'
                          : isDark 
                            ? idx % 2 === 0 
                              ? 'bg-slate-900/30 hover:bg-slate-800/60' 
                              : 'bg-transparent hover:bg-slate-800/60'
                            : idx % 2 === 0 
                              ? 'bg-white hover:bg-indigo-50/35' 
                              : 'bg-slate-50/35 hover:bg-indigo-50/35'
                      }`}
                    >
                      {/* 1. FG ETA (Fixed 165px, guaranteed single line) */}
                      <td className="py-3 px-3 text-center w-[165px] min-w-[165px] whitespace-nowrap">
                        {(() => {
                          const isOverdue = !isArrived && item.fgEtaDate < todayStr;
                          const isToday = !isArrived && item.fgEtaDate === todayStr;

                          // Normal calendar days difference for FG ETA countdown
                          const [y1, m1, d1] = item.fgEtaDate.split('-').map(Number);
                          const [y2, m2, d2] = todayStr.split('-').map(Number);
                          const normalDiff = Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / (1000 * 60 * 60 * 24));
                          const isTomorrow = !isArrived && normalDiff === 1;
                          const isInTwoDays = !isArrived && normalDiff === 2;

                          let relativeBadge = '';

                          if (isArrived) {
                            relativeBadge = item.isDeliveredToday ? 'Delivered Today' : 'Delivered';
                          } else if (normalDiff < 0) {
                            const overdueNormalDays = Math.abs(normalDiff);
                            relativeBadge = overdueNormalDays === 1 ? '1D Overdue' : `${overdueNormalDays}D Overdue`;
                          } else if (normalDiff === 0) {
                            relativeBadge = 'Today';
                          } else if (normalDiff === 1) {
                            relativeBadge = 'Tomorrow';
                          } else {
                            relativeBadge = `In ${normalDiff} Days`;
                          }

                          const pillColorClass = item.isCuttingEstimate
                            ? isDark
                              ? 'bg-slate-900/50 border-slate-700/60 opacity-60 hover:opacity-100 shadow-xs'
                              : 'bg-slate-50 border-slate-300 opacity-60 hover:opacity-100 shadow-xs'
                            : isArrived
                              ? isDark
                                ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-300'
                                : 'bg-emerald-50/80 border-emerald-300/80 text-emerald-900 font-bold'
                              : isOverdue
                                ? isDark
                                  ? 'bg-rose-950/50 border-rose-500/50 text-rose-300'
                                  : 'bg-rose-50 border-rose-300/90 text-rose-800 font-bold'
                                : isToday
                                  ? isDark
                                    ? 'bg-amber-950/50 border-amber-500/50 text-amber-300'
                                    : 'bg-amber-50 border-amber-300 text-amber-900 font-bold'
                                  : isTomorrow
                                    ? isDark
                                      ? 'bg-sky-950/50 border-sky-500/50 text-sky-300'
                                      : 'bg-sky-50 border-sky-300/90 text-sky-900 font-bold'
                                    : isInTwoDays
                                      ? isDark
                                        ? 'bg-violet-950/50 border-violet-500/50 text-violet-300'
                                        : 'bg-violet-50 border-violet-300/90 text-violet-900 font-bold'
                                      : isDark
                                        ? 'bg-slate-800/70 border-slate-600/60 text-slate-200'
                                        : 'bg-slate-100/80 border-slate-300/80 text-slate-800 font-bold';

                          const subLabelColorClass = item.isCuttingEstimate
                            ? isDark ? 'text-slate-400 font-bold' : 'text-slate-500 font-bold'
                            : isArrived
                              ? item.isDeliveredToday
                                ? isDark ? 'text-emerald-300 font-extrabold' : 'text-emerald-700 font-black'
                                : 'text-emerald-600'
                              : isOverdue
                                ? isDark ? 'text-rose-300 font-black' : 'text-rose-600 font-black'
                                : isToday
                                  ? isDark ? 'text-amber-300 font-extrabold' : 'text-amber-700 font-extrabold'
                                  : isTomorrow
                                    ? isDark ? 'text-sky-300 font-extrabold' : 'text-sky-700 font-extrabold'
                                    : isInTwoDays
                                      ? isDark ? 'text-violet-300 font-extrabold' : 'text-violet-700 font-extrabold'
                                      : isDark ? 'text-slate-400 font-bold' : 'text-slate-500 font-bold';

                          return (
                            <div className="flex flex-col items-center whitespace-nowrap">
                              <div className={`inline-block px-3 py-1 rounded-xl border transition-all whitespace-nowrap ${pillColorClass}`}>
                                <div className="flex items-center justify-center space-x-1 whitespace-nowrap">
                                  <span className={`font-mono font-bold text-xs sm:text-[13px] tracking-normal whitespace-nowrap tabular-nums ${
                                    item.isCuttingEstimate
                                      ? isDark ? 'text-slate-300 opacity-70 italic' : 'text-slate-600 opacity-70 italic'
                                      : ''
                                  }`}>
                                    {item.fgEtaDate}
                                  </span>
                                  {isAdmin && !isReadOnly && onUpdateOrder && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setEditingFGEtaItem(item);
                                      }}
                                      title="Edit FG ETA Date (Admin)"
                                      className={`p-0.5 rounded-md transition-all cursor-pointer opacity-0 group-hover:opacity-100 ${
                                        isDark 
                                          ? 'hover:bg-amber-400/20 text-amber-400 hover:text-amber-200' 
                                          : 'hover:bg-indigo-100 text-indigo-600 hover:text-indigo-900'
                                      }`}
                                    >
                                      <Pencil size={11} className="stroke-[2.5]" />
                                    </button>
                                  )}
                                </div>
                                <span className={`block text-[8px] font-extrabold uppercase tracking-wider mt-0.5 whitespace-nowrap ${subLabelColorClass}`}>
                                  {relativeBadge}
                                </span>
                              </div>
                              {item.isCustomFGEta && (
                                <span className={`inline-flex items-center gap-0.5 mt-1 px-1.5 py-0.2 rounded text-[7.5px] font-black uppercase tracking-wider whitespace-nowrap ${
                                  isDark 
                                    ? 'bg-amber-400/15 text-amber-300 border border-amber-400/30' 
                                    : 'bg-amber-100 text-amber-900 border border-amber-300'
                                }`}>
                                  <Pencil size={8} />
                                  <span>Admin ETA</span>
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* 2. ETA vs Plan (Fixed 130px) */}
                      <td className="py-3 px-3 text-center w-[130px] min-w-[130px] whitespace-nowrap">
                        <span className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-lg text-[9.5px] font-bold uppercase tracking-wider border whitespace-nowrap ${
                          isArrived
                            ? isDark 
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' 
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : isDelayed
                              ? isDark 
                                ? 'bg-rose-500/20 text-rose-300 border-rose-500/30 font-black' 
                                : 'bg-rose-50 text-rose-700 border-rose-200 font-black'
                              : isEarly
                                ? isDark 
                                  ? 'bg-purple-500/20 text-purple-300 border-purple-500/30' 
                                  : 'bg-purple-50 text-purple-700 border-purple-200'
                                : isDark 
                                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' 
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}>
                          {isDelayed && <AlertTriangle size={10} className="mr-0.5 text-rose-500" />}
                          {isOnTime && <CheckCircle2 size={10} className="mr-0.5 text-emerald-500" />}
                          <span>{item.statusLabel}</span>
                        </span>
                      </td>

                      {/* 3. PO Number (Fixed 130px) */}
                      <td className="py-3 px-3 font-mono w-[130px] min-w-[130px] whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded-md font-bold text-xs tracking-wider border whitespace-nowrap ${
                          item.isArrivedFG
                            ? isDark
                              ? 'bg-emerald-900/40 text-emerald-200 border-emerald-700/40'
                              : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                            : isDark 
                              ? 'bg-slate-800 text-amber-300 border-slate-700' 
                              : 'bg-slate-100 text-slate-800 border-slate-200/80 group-hover:border-indigo-200'
                        }`}>
                          {item.order.orderNumber.toUpperCase()}
                        </span>
                      </td>

                      {/* 4. Model & Spec (Compact: w-[260px] max-w-[320px]) */}
                      <td className="py-3 px-3 w-[260px] max-w-[320px]">
                        <div className="flex flex-col max-w-[320px]">
                          <div className="flex items-center space-x-2 flex-wrap gap-y-0.5">
                            <span className={`font-extrabold text-xs sm:text-[13px] leading-tight truncate ${
                              isDark ? 'text-white' : 'text-slate-900'
                            }`}>
                              {item.order.styleCode || 'Standard Style'}
                            </span>
                            {item.isDeliveredToday && (
                              <span className={`inline-flex items-center space-x-1 px-1.5 py-0.2 rounded text-[8px] font-black uppercase tracking-wider shrink-0 ${
                                isDark 
                                  ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40' 
                                  : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                              }`}>
                                <CheckCircle2 size={9} className="stroke-[2.5]" />
                                <span>Delivered Today</span>
                              </span>
                            )}
                          </div>
                          <div className="flex items-center space-x-1.5 mt-1 text-[10px] flex-wrap gap-y-0.5">
                            <span className="text-slate-500 font-semibold truncate max-w-[120px]">
                              {item.order.customer || 'Standard Customer'}
                            </span>
                            {item.order.tags && item.order.tags.length > 0 && (
                              <span className={`px-1.5 py-0.2 rounded text-[8px] font-bold uppercase border shrink-0 ${
                                isDark ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-200/80'
                              }`}>
                                {item.order.tags[0]}
                              </span>
                            )}
                            {item.order.color && (
                              <>
                                <span className="text-slate-300 shrink-0">•</span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const firstCol = item.order.color ? item.order.color.split(/[,/]/)[0].trim() : '';
                                    if (firstCol) {
                                      setSelectedColorForDetail({ colorName: firstCol, order: item.order });
                                    }
                                  }}
                                  className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[8.5px] font-mono border cursor-pointer hover:border-indigo-400 transition-all truncate max-w-[140px] ${
                                    isDark 
                                      ? 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white' 
                                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-indigo-700 hover:bg-indigo-50/50'
                                  }`}
                                  title={`Click to open full color details for "${item.order.color}"`}
                                >
                                  <Palette size={8} className="shrink-0 text-slate-400" />
                                  <span className="truncate font-medium">{item.order.color}</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 5. Line (Fixed 90px) */}
                      <td className="py-3 px-3 text-center w-[90px] min-w-[90px] whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded-md text-[9.5px] font-bold uppercase tracking-wider ${
                          isDark 
                            ? 'bg-slate-800 text-slate-300 border border-slate-700' 
                            : 'bg-slate-100 text-slate-700 border border-slate-200/70'
                        }`}>
                          {item.order.line || 'Line 2'}
                        </span>
                      </td>

                      {/* 6. Unit (Fixed 100px) */}
                      <td className="py-3 px-3 text-right font-mono text-xs w-[100px] min-w-[100px] whitespace-nowrap">
                        <div className="whitespace-nowrap">
                          <span className={`font-bold ${isDark ? 'text-slate-200' : 'text-slate-900'}`}>
                            {(item.order.quantity || 0).toLocaleString()}
                          </span>
                          <span className="text-[9.5px] text-slate-400 ml-1 font-normal">pcs</span>
                        </div>
                      </td>

                      {/* 7. Stage Start (Fixed 140px) */}
                      <td className="py-3 px-4 font-mono text-xs w-[140px] min-w-[140px] whitespace-nowrap">
                        <div className="flex flex-col whitespace-nowrap">
                          <span className={`font-bold ${isDark ? 'text-slate-300' : 'text-slate-700'} ${item.isCuttingEstimate ? 'opacity-70' : ''}`}>
                            {item.isCuttingEstimate ? (item.cuttingStartDate || '-') : item.sewingStartDate}
                          </span>
                          <span className={`text-[8.5px] font-bold uppercase tracking-tight mt-0.5 ${
                            item.isArrivedFG
                              ? 'text-emerald-600'
                              : item.isCuttingEstimate
                              ? isDark ? 'text-blue-400 font-bold' : 'text-blue-600 font-bold'
                              : isDark ? 'text-sky-400 font-bold' : 'text-sky-600 font-bold'
                          }`}>
                            {item.isArrivedFG ? 'Completed' : item.isCuttingEstimate ? 'In Cutting' : 'In Sewing'}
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

        {/* Board Footer status bar */}
        <div className={`py-3 px-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[10px] font-bold border-t ${
          isDark ? 'bg-slate-900/80 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-500 border-slate-200'
        }`}>
          <div className="flex items-center space-x-3">
            <span>Showing <span className={isDark ? 'text-white font-mono' : 'text-slate-900 font-mono'}>{filteredAndSortedItems.length}</span> of {etaItems.length} orders</span>
            <span>•</span>
            <span>{isAdmin ? 'Cutting: Workday Estimate | Sewing: Start + Working-Day Lead Time' : 'Sewing: Start + Working-Day Lead Time'}</span>
          </div>
          <div className="flex items-center space-x-3 text-[9px] uppercase tracking-wider font-black">
            <span className="flex items-center space-x-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
              <span>On Time</span>
            </span>
            <span className="flex items-center space-x-1">
              <span className="h-2 w-2 rounded-full bg-rose-500"></span>
              <span>Delayed</span>
            </span>
            {isAdmin && (
              <span className="flex items-center space-x-1">
                <span className="h-2 w-2 rounded-full bg-blue-500"></span>
                <span>Cutting</span>
              </span>
            )}
            <span className="flex items-center space-x-1">
              <span className="h-2 w-2 rounded-full bg-sky-500"></span>
              <span>In Sewing</span>
            </span>
          </div>
        </div>
      </div>

      {/* Production Order Info Mini Detail Modal */}
      {detailOrder && (
        <OrderMiniDetailModal
          order={detailOrder}
          onClose={() => setDetailOrder(null)}
          offDays={offDays}
          ovtDays={ovtDays}
          ovtConfigs={ovtConfigs}
          modelLeadTimes={modelLeadTimes}
          modelCatalogue={modelCatalogue}
        />
      )}

      {/* Larger Color Inspection Window */}
      {selectedColorForDetail && (
        <ColorDetailModal
          colorName={selectedColorForDetail.colorName}
          order={{
            id: selectedColorForDetail.order.id,
            orderNumber: selectedColorForDetail.order.orderNumber,
            styleCode: selectedColorForDetail.order.styleCode,
            customer: selectedColorForDetail.order.customer,
            quantity: selectedColorForDetail.order.quantity,
            line: selectedColorForDetail.order.line,
          }}
          onClose={() => setSelectedColorForDetail(null)}
        />
      )}

      {/* Admin Edit FG ETA Modal */}
      {editingFGEtaItem && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setEditingFGEtaItem(null)}
        >
          <div 
            className={`w-full max-w-md max-h-[90vh] flex flex-col rounded-2xl shadow-2xl border overflow-hidden animate-in zoom-in-95 duration-150 ${
              isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-850'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className={`p-4 sm:p-5 flex items-center justify-between border-b shrink-0 ${
              isDark ? 'border-slate-800 bg-slate-800/50' : 'border-slate-100 bg-slate-50/70'
            }`}>
              <div className="flex items-center space-x-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  isDark ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'bg-amber-100 text-amber-700 border border-amber-200'
                }`}>
                  <Calendar size={20} className="stroke-[2.5]" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-sm sm:text-base font-black tracking-tight">Edit FG ETA Date</h3>
                    <span className="px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider bg-amber-500 text-white">
                      Admin
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <span>PO #{editingFGEtaItem.order.orderNumber.toUpperCase()} • {editingFGEtaItem.order.styleCode}</span>
                    {editingFGEtaItem.order.color && (
                      <span className="inline-flex items-center space-x-1 px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase font-mono bg-purple-100 text-purple-900 dark:bg-purple-900/40 dark:text-purple-200 border border-purple-200 dark:border-purple-700/60">
                        <Palette size={8} className="shrink-0" />
                        <span>{editingFGEtaItem.order.color}</span>
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingFGEtaItem(null)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/60'
                }`}
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto flex-1 min-h-0">
              {/* Order Context Details */}
              <div className={`p-3 rounded-xl border grid grid-cols-2 gap-2 text-[11px] ${
                isDark ? 'bg-slate-800/40 border-slate-700/60' : 'bg-slate-50 border-slate-200/80'
              }`}>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block uppercase">Customer</span>
                  <span className="font-semibold block truncate">{editingFGEtaItem.order.customer || 'Standard Customer'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block uppercase">Production Line</span>
                  <span className="font-semibold block">{editingFGEtaItem.order.line || 'Line 2'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block uppercase">Quantity</span>
                  <span className="font-mono font-bold">{(editingFGEtaItem.order.quantity || 0).toLocaleString()} pcs</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block uppercase">Contract Due Date</span>
                  <span className="font-mono font-bold">{editingFGEtaItem.plannedDeliveryDate}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block uppercase">
                    {editingFGEtaItem.isCuttingEstimate ? 'Cutting Start' : 'Sewing Start'}
                  </span>
                  <span className="font-mono font-semibold">
                    {editingFGEtaItem.isCuttingEstimate ? (editingFGEtaItem.cuttingStartDate || '-') : editingFGEtaItem.sewingStartDate}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block uppercase">Auto-Calculated ETA</span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {editingFGEtaItem.autoFgEtaDate}
                  </span>
                </div>
                {editingFGEtaItem.order.color && (
                  <div className="col-span-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between">
                    <span className="text-[10px] text-slate-400 font-bold uppercase flex items-center space-x-1">
                      <Palette size={10} className="text-purple-400" />
                      <span>Garment Color</span>
                    </span>
                    <span className="font-mono font-bold text-[11px] text-purple-700 dark:text-purple-300">
                      {editingFGEtaItem.order.color}
                    </span>
                  </div>
                )}
              </div>

              {/* Date Input */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Finished Good Arrival ETA Date (YYYY-MM-DD) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  value={editEtaDateValue}
                  onChange={(e) => setEditEtaDateValue(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border font-mono font-bold text-sm tracking-wider focus:outline-hidden focus:ring-2 focus:ring-indigo-500/30 ${
                    isDark 
                      ? 'bg-slate-800 border-slate-700 text-white focus:border-amber-400' 
                      : 'bg-white border-slate-300 text-slate-900 focus:border-indigo-500 shadow-3xs'
                  }`}
                />
              </div>

              {/* Quick Presets */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold text-slate-400 block uppercase tracking-wider">
                  Quick Helper Presets:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditEtaDateValue(editingFGEtaItem.autoFgEtaDate)}
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition-colors cursor-pointer ${
                      editEtaDateValue === editingFGEtaItem.autoFgEtaDate
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : isDark ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Auto ({editingFGEtaItem.autoFgEtaDate})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditEtaDateValue(editingFGEtaItem.plannedDeliveryDate)}
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition-colors cursor-pointer ${
                      editEtaDateValue === editingFGEtaItem.plannedDeliveryDate
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : isDark ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Match Contract Due ({editingFGEtaItem.plannedDeliveryDate})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditEtaDateValue(todayStr)}
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition-colors cursor-pointer ${
                      editEtaDateValue === todayStr
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : isDark ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Today
                  </button>
                </div>
              </div>

              {/* Status Comparison Preview */}
              {editEtaDateValue && (
                <div className={`p-2.5 rounded-xl border flex items-center justify-between text-[11px] ${
                  editEtaDateValue > editingFGEtaItem.plannedDeliveryDate
                    ? isDark ? 'bg-rose-950/30 border-rose-800/50 text-rose-300' : 'bg-rose-50 border-rose-200 text-rose-800'
                    : editEtaDateValue < editingFGEtaItem.plannedDeliveryDate
                    ? isDark ? 'bg-sky-950/30 border-sky-800/50 text-sky-300' : 'bg-sky-50 border-sky-200 text-sky-800'
                    : isDark ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-300' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}>
                  <span className="font-bold">Projected Schedule Status:</span>
                  <span className="font-black uppercase tracking-wider">
                    {editEtaDateValue > editingFGEtaItem.plannedDeliveryDate
                      ? 'Delayed vs Contract Due Date'
                      : editEtaDateValue < editingFGEtaItem.plannedDeliveryDate
                      ? 'Early vs Contract Due Date'
                      : 'Exact On Time'}
                  </span>
                </div>
              )}

              {/* Reason / Admin Note */}
              <div className="space-y-1">
                <label className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
                  Adjustment Reason / Note (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Line prioritized, fabric arrival rescheduled"
                  value={editEtaNoteValue}
                  onChange={(e) => setEditEtaNoteValue(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500/30 ${
                    isDark 
                      ? 'bg-slate-800 border-slate-700 text-white' 
                      : 'bg-white border-slate-300 text-slate-800 shadow-3xs'
                  }`}
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className={`p-4 sm:p-5 flex items-center justify-between gap-2 border-t shrink-0 ${
              isDark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-100 bg-slate-50/70'
            }`}>
              <div>
                {editingFGEtaItem.isCustomFGEta && (
                  <button
                    type="button"
                    onClick={handleResetFGEtaToAuto}
                    className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors cursor-pointer"
                    title="Clear admin override and restore auto-calculation"
                  >
                    <RotateCcw size={13} />
                    <span>Reset to Auto</span>
                  </button>
                )}
              </div>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setEditingFGEtaItem(null)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveFGEta}
                  disabled={!editEtaDateValue}
                  className="flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  <Check size={14} className="stroke-[3]" />
                  <span>Save FG ETA</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
