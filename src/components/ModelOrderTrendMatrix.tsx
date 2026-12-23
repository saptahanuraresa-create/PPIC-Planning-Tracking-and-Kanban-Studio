import React, { useState, useMemo, useEffect } from 'react';
import { ProductionOrder, ModelCatalogueItem, ModelLeadTimesMap } from '../types';
import { 
  TrendingUp, 
  TrendingDown, 
  Minus, 
  Sparkles, 
  Star, 
  HelpCircle, 
  DollarSign, 
  AlertTriangle, 
  ArrowUpRight, 
  ArrowDownRight, 
  Layers, 
  Search, 
  Filter, 
  Download, 
  Maximize2, 
  Calendar, 
  Zap, 
  Activity, 
  Package, 
  CheckCircle2, 
  ChevronRight, 
  Info, 
  ArrowUpDown,
  BarChart3,
  Compass,
  X,
  Plus,
  SlidersHorizontal,
  RefreshCw,
  FlaskConical,
  FileText,
  Image as ImageIcon,
  FileSpreadsheet,
  ShieldAlert,
  Target,
  ArrowRightLeft,
  Sliders,
  LineChart,
  ScrollText
} from 'lucide-react';
import { getModelTags, getModelTagBadgeStyle, findMatchingCatalogueModel } from '../utils/modelHelper';
import { ALL_BUYERS_VALUE, NO_BUYER_VALUE, getUniqueBuyers, hasOrdersWithoutBuyer, matchesBuyerFilter } from './BuyerFilterSelect';
import * as XLSX from 'xlsx';
import { toPng } from 'html-to-image';
import ModelTrendReportModal from './ModelTrendReportModal';
import OrderTrendForecastTab from './OrderTrendForecastTab';
import OrderTrendFabricTab from './OrderTrendFabricTab';
import {
  computeDemandForecast,
  resolveDefaultAnchorMonthFromPeriod,
  ForecastLookbackWindow,
  ForecastHorizon,
  ForecastMethod,
  TargetSnapMode,
  ModelDemandForecast,
} from '../utils/forecastHelper';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { 
  fetchAllArchivedMonths, 
  getAllCachedArchivedOrders, 
  getArchiveCutoffMonth 
} from '../utils/archiveHelper';

export interface ModelOrderTrendMatrixProps {
  orders: ProductionOrder[];
  catalogue: ModelCatalogueItem[];
  modelLeadTimes?: ModelLeadTimesMap;
  offDays?: string[];
  ovtDays?: string[];
  onAddNewOrderWithModel?: (model: ModelCatalogueItem) => void;
  isReadOnly?: boolean;
  initialQuadrantFilter?: string;
  initialPeriodId?: string;
}

export type PeriodGranularity = 'monthly' | 'quarterly' | 'annual';

export interface PeriodInfo {
  periodId: string; // e.g. '2026-06', '2026-Q2', '2026'
  type: PeriodGranularity;
  year: number;
  month?: number; // 1-12
  quarterNum?: number; // 1-4
  label: string; // e.g. 'Jun 2026', 'Q2 2026', 'FY 2026'
  subLabel: string; // e.g. 'June 2026', 'Apr - Jun 2026', 'Full Year 2026'
  shortLabel: string;
}

export type TrendDirection = 'surging' | 'increasing' | 'stable' | 'decreasing' | 'sharp_decline' | 'new_entry' | 'inactive';
export type BCGQuadrant = 'star' | 'question_mark' | 'cash_cow' | 'dog';
export type OrderTrendSubmenu = 'matrix' | 'table' | 'graph' | 'health' | 'migration' | 'forecast' | 'fabric_est';

export type LifecycleMigrationType =
  | 'promoted_star'      // 🚀 Promoted to Star (from Question Mark, Dog, or New)
  | 'graduated_cow'      // 🐄 Graduated to Cash Cow (from Star or Question Mark)
  | 'slipped_dog'        // 🔻 Slipped to Dog (from Star or Cash Cow)
  | 'turnaround'         // 🔄 Turnaround / Rebounding (Dog ➔ Star/Question Mark)
  | 'new_entry'          // ✨ New Market Entry (No prior PO)
  | 'retained_star'      // ⭐ Sustained Star (Star in both periods)
  | 'retained_cow'       // 🐄 Evergreen Core (Cash Cow in both periods)
  | 'retained_dog'       // 🐕 Persistent Dog (Dog in both periods)
  | 'dropped_inactive';  // 💤 Dropped Inactive (Volume 0 in base period)

export interface ModelLifecycleMigration {
  modelName: string;
  fromQuadrant: BCGQuadrant | 'none';
  toQuadrant: BCGQuadrant | 'inactive';
  migrationType: LifecycleMigrationType;
  migrationLabel: string;
  migrationBadgeClass: string;
  migrationIcon: string;
  compVolume: number;
  baseVolume: number;
  volumeDelta: number;
  growthRate: number;
  isNoPriorPO: boolean;
  customers: string[];
  tags: string[];
}

export const GRANULARITY_CONFIG: Record<PeriodGranularity, {
  name: string;
  short: string;
  singular: string;
  growthLabel: string;
  selectorLabel: string;
  vsLabel: string;
}> = {
  monthly: {
    name: 'Monthly',
    short: 'MoM',
    singular: 'Month',
    growthLabel: 'MoM Growth',
    selectorLabel: 'Month',
    vsLabel: 'vs Prior Month'
  },
  quarterly: {
    name: 'Quarterly',
    short: 'QoQ',
    singular: 'Quarter',
    growthLabel: 'QoQ Growth',
    selectorLabel: 'Quarter',
    vsLabel: 'vs Prior Quarter'
  },
  annual: {
    name: 'Annual',
    short: 'YoY',
    singular: 'Year',
    growthLabel: 'YoY Growth',
    selectorLabel: 'Year',
    vsLabel: 'vs Prior Year'
  }
};

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function parsePeriodFromDate(dateStr: string | undefined, granularity: PeriodGranularity): PeriodInfo | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const clean = dateStr.trim();
  const match = clean.match(/^(\d{4})-(\d{2})/);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) return null;

  if (granularity === 'monthly') {
    const monthStr = month < 10 ? `0${month}` : `${month}`;
    const periodId = `${year}-${monthStr}`;
    return {
      periodId,
      type: 'monthly',
      year,
      month,
      label: `${MONTH_NAMES[month - 1]} ${year}`,
      subLabel: `${MONTH_FULL_NAMES[month - 1]} ${year}`,
      shortLabel: `${MONTH_NAMES[month - 1]} '${String(year).slice(-2)}`
    };
  }

  if (granularity === 'quarterly') {
    const quarterNum = Math.ceil(month / 3);
    const periodId = `${year}-Q${quarterNum}`;
    const quarterMonths: Record<number, string> = {
      1: 'Jan - Mar',
      2: 'Apr - Jun',
      3: 'Jul - Sep',
      4: 'Oct - Dec'
    };
    return {
      periodId,
      type: 'quarterly',
      year,
      quarterNum,
      label: `Q${quarterNum} ${year}`,
      subLabel: `${quarterMonths[quarterNum]} ${year}`,
      shortLabel: `Q${quarterNum} '${String(year).slice(-2)}`
    };
  }

  // annual
  const periodId = `${year}`;
  return {
    periodId,
    type: 'annual',
    year,
    label: `FY ${year}`,
    subLabel: `Full Year ${year}`,
    shortLabel: `${year}`
  };
}

export interface ModelQuarterSummary {
  modelName: string;
  catalogueItem?: ModelCatalogueItem;
  tags: string[];
  baseQuarterVolume: number;
  baseQuarterRuns: number;
  compQuarterVolume: number;
  compQuarterRuns: number;
  volumeDelta: number;
  growthRate: number; // percentage (0 when no prior PO)
  isNoPriorPO: boolean; // true when compQuarterVolume === 0 && baseQuarterVolume > 0
  trendDirection: TrendDirection;
  shareOfQuarter: number; // percentage of total factory output in base period
  bcgQuadrant: BCGQuadrant;
  avgBatchSize: number;
  allQuartersVolume: Record<string, number>;
  lines: string[];
  customers: string[];
  orders: ProductionOrder[];
  baseOrders: ProductionOrder[];
  compOrders: ProductionOrder[];
  allHistoricalOrders: ProductionOrder[];
}

export type VelocityTrajectory = 
  | 'accelerating'  // 🚀 Surging / Accelerating (> +30% vs prior)
  | 'rising'        // 📈 Rising (+5% to +30%)
  | 'steady'        // ⚖️ Steady (-5% to +5%)
  | 'softening'     // 📉 Softening (-5% to -25%)
  | 'plummeting'    // 🔻 Steep Drop (< -25%)
  | 'new_entry'     // ✨ New Entry
  | 'inactive';     // 💤 Inactive

export interface ModelSparklinePoint {
  periodId: string;
  label: string;
  volume: number;
}

export function getModelTrajectoryAndPoints(
  item: ModelQuarterSummary,
  availablePeriods: PeriodInfo[],
  basePeriodId: string
): {
  points: ModelSparklinePoint[];
  trajectory: VelocityTrajectory;
  trajectoryLabel: string;
  trajectoryBadgeClass: string;
  trajectoryIcon: string;
  peakPeriod: string;
  peakVolume: number;
  net6PeriodDelta: number;
  total6PeriodVolume: number;
} {
  const baseIdx = availablePeriods.findIndex(p => p.periodId === basePeriodId);
  const endIdx = baseIdx >= 0 ? baseIdx : availablePeriods.length - 1;
  const startIdx = Math.max(0, endIdx - 5);
  const slice = availablePeriods.slice(startIdx, endIdx + 1);

  const points: ModelSparklinePoint[] = slice.map(p => ({
    periodId: p.periodId,
    label: p.shortLabel || p.periodId,
    volume: item.allQuartersVolume[p.periodId] || 0
  }));

  const volumes = points.map(p => p.volume);
  const maxVol = Math.max(...volumes, 0);
  const peakIdx = volumes.lastIndexOf(maxVol);
  const peakPeriod = points[peakIdx]?.label || '';
  
  const currentVol = points[points.length - 1]?.volume || 0;
  const prevVol = points.length >= 2 ? points[points.length - 2]?.volume || 0 : 0;
  const firstNonZero = points.find(p => p.volume > 0);
  const isAllZero = volumes.every(v => v === 0);

  let trajectory: VelocityTrajectory = 'steady';
  if (isAllZero || (currentVol === 0 && prevVol === 0)) {
    trajectory = 'inactive';
  } else if (item.isNoPriorPO || (firstNonZero && firstNonZero.periodId === basePeriodId && prevVol === 0)) {
    trajectory = 'new_entry';
  } else if (prevVol === 0 && currentVol > 0) {
    trajectory = 'accelerating';
  } else if (prevVol > 0) {
    const change = (currentVol - prevVol) / prevVol;
    if (change >= 0.30) {
      trajectory = 'accelerating';
    } else if (change >= 0.05) {
      trajectory = 'rising';
    } else if (change <= -0.25) {
      trajectory = 'plummeting';
    } else if (change <= -0.05) {
      trajectory = 'softening';
    } else {
      trajectory = 'steady';
    }
  }

  const net6PeriodDelta = points.length >= 2 ? currentVol - (points[0]?.volume || 0) : 0;
  const total6PeriodVolume = volumes.reduce((acc, v) => acc + v, 0);

  let trajectoryLabel = 'Steady';
  let trajectoryBadgeClass = 'bg-slate-100 text-slate-700 border-slate-200';
  let trajectoryIcon = '⚖️';

  switch (trajectory) {
    case 'accelerating':
      trajectoryLabel = 'Accelerating';
      trajectoryBadgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-300';
      trajectoryIcon = '🚀';
      break;
    case 'rising':
      trajectoryLabel = 'Rising';
      trajectoryBadgeClass = 'bg-emerald-50 text-emerald-700 border-emerald-200';
      trajectoryIcon = '📈';
      break;
    case 'steady':
      trajectoryLabel = 'Steady';
      trajectoryBadgeClass = 'bg-slate-100 text-slate-700 border-slate-200';
      trajectoryIcon = '⚖️';
      break;
    case 'softening':
      trajectoryLabel = 'Softening';
      trajectoryBadgeClass = 'bg-amber-50 text-amber-800 border-amber-200';
      trajectoryIcon = '📉';
      break;
    case 'plummeting':
      trajectoryLabel = 'Plummeting';
      trajectoryBadgeClass = 'bg-rose-100 text-rose-800 border-rose-300';
      trajectoryIcon = '🔻';
      break;
    case 'new_entry':
      trajectoryLabel = 'New Entry';
      trajectoryBadgeClass = 'bg-purple-100 text-purple-800 border-purple-300';
      trajectoryIcon = '✨';
      break;
    case 'inactive':
      trajectoryLabel = 'Inactive';
      trajectoryBadgeClass = 'bg-slate-100 text-slate-400 border-slate-200';
      trajectoryIcon = '💤';
      break;
  }

  return {
    points,
    trajectory,
    trajectoryLabel,
    trajectoryBadgeClass,
    trajectoryIcon,
    peakPeriod,
    peakVolume: maxVol,
    net6PeriodDelta,
    total6PeriodVolume
  };
}

export function MicroSparkline({
  points,
  trajectory,
  width = 72,
  height = 22,
  showDots = false
}: {
  points: ModelSparklinePoint[];
  trajectory: VelocityTrajectory;
  width?: number;
  height?: number;
  showDots?: boolean;
}) {
  if (!points || points.length === 0) {
    return <div style={{ width, height }} className="bg-slate-100 rounded" />;
  }

  const paddingX = 4;
  const paddingY = 3;
  const innerW = width - paddingX * 2;
  const innerH = height - paddingY * 2;

  const maxVal = Math.max(...points.map(p => p.volume), 1);
  const minVal = Math.min(...points.map(p => p.volume), 0);
  const range = maxVal - minVal || 1;

  const coords = points.map((p, idx) => {
    const x = points.length <= 1 ? width / 2 : paddingX + (idx / (points.length - 1)) * innerW;
    const y = height - paddingY - ((p.volume - minVal) / range) * innerH;
    return { x, y, ...p };
  });

  let strokeColor = '#059669';
  let fillColor = 'rgba(16, 185, 129, 0.22)';
  let dotColor = '#059669';

  switch (trajectory) {
    case 'accelerating':
      strokeColor = '#059669';
      fillColor = 'rgba(16, 185, 129, 0.32)';
      dotColor = '#047857';
      break;
    case 'rising':
      strokeColor = '#10b981';
      fillColor = 'rgba(16, 185, 129, 0.22)';
      dotColor = '#059669';
      break;
    case 'steady':
      strokeColor = '#64748b';
      fillColor = 'rgba(100, 116, 139, 0.16)';
      dotColor = '#475569';
      break;
    case 'softening':
      strokeColor = '#d97706';
      fillColor = 'rgba(217, 119, 6, 0.22)';
      dotColor = '#b45309';
      break;
    case 'plummeting':
      strokeColor = '#e11d48';
      fillColor = 'rgba(225, 29, 72, 0.26)';
      dotColor = '#be123c';
      break;
    case 'new_entry':
      strokeColor = '#8b5cf6';
      fillColor = 'rgba(139, 92, 246, 0.26)';
      dotColor = '#7c3aed';
      break;
    case 'inactive':
      strokeColor = '#94a3b8';
      fillColor = 'transparent';
      dotColor = '#94a3b8';
      break;
  }

  const polylinePoints = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const areaPath = `M ${first.x.toFixed(1)},${height - paddingY} L ` +
    coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' L ') +
    ` L ${last.x.toFixed(1)},${height - paddingY} Z`;

  const tooltipText = points.map(p => `${p.label}: ${p.volume.toLocaleString()} pcs`).join(' → ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible select-none inline-block align-middle"
      aria-label={tooltipText}
    >
      <title>{tooltipText}</title>

      {/* Baseline */}
      <line
        x1={paddingX}
        y1={height - paddingY}
        x2={width - paddingX}
        y2={height - paddingY}
        stroke="#e2e8f0"
        strokeWidth="0.8"
        strokeDasharray="2 2"
      />

      {/* Area fill */}
      {trajectory !== 'inactive' && coords.length > 1 && (
        <path d={areaPath} fill={fillColor} />
      )}

      {/* Stroke line */}
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polylinePoints}
      />

      {/* Dots if showDots */}
      {showDots && coords.map((c, i) => (
        <circle
          key={i}
          cx={c.x}
          cy={c.y}
          r={2}
          fill={i === coords.length - 1 ? dotColor : '#ffffff'}
          stroke={strokeColor}
          strokeWidth="1.2"
        />
      ))}

      {/* Current period marker (last point) */}
      {!showDots && last && (
        <circle
          cx={last.x}
          cy={last.y}
          r={2.4}
          fill={dotColor}
          stroke="#ffffff"
          strokeWidth="1"
        />
      )}
    </svg>
  );
}

export default function ModelOrderTrendMatrix({
  orders = [],
  catalogue = [],
  modelLeadTimes = {},
  offDays = [],
  ovtDays = [],
  onAddNewOrderWithModel,
  isReadOnly = false,
  initialQuadrantFilter,
  initialPeriodId
}: ModelOrderTrendMatrixProps) {
  // Period Granularity state: 'monthly' | 'quarterly' | 'annual' - Default to 'monthly'
  const [granularity, setGranularity] = useState<PeriodGranularity>('monthly');

  // On-demand fetch of all historical archived orders so past months are always fully discoverable & selectable
  const [archivedOrders, setArchivedOrders] = useState<ProductionOrder[]>(() => {
    const cached = getAllCachedArchivedOrders();
    const list: ProductionOrder[] = [];
    Object.values(cached).forEach(arr => {
      if (Array.isArray(arr)) list.push(...arr);
    });
    return list;
  });

  useEffect(() => {
    fetchAllArchivedMonths().then(allMonths => {
      if (allMonths && Object.keys(allMonths).length > 0) {
        const list: ProductionOrder[] = [];
        Object.values(allMonths).forEach(arr => {
          if (Array.isArray(arr)) list.push(...arr);
        });
        setArchivedOrders(list);
      }
    }).catch(() => {});
  }, []);

  const [selectedBuyerFilter, setSelectedBuyerFilter] = useState<string>(ALL_BUYERS_VALUE);

  // Merge live orders with archived orders (deduplicating by ID)
  const unfilteredAllOrders = useMemo(() => {
    if (!archivedOrders || archivedOrders.length === 0) return orders;
    const liveIds = new Set(orders.map(o => o.id));
    const uniqueArchived = archivedOrders.filter(o => !liveIds.has(o.id));
    if (uniqueArchived.length === 0) return orders;
    return [...orders, ...uniqueArchived];
  }, [orders, archivedOrders]);

  const buyerOptions = useMemo(() => ({
    buyers: getUniqueBuyers(unfilteredAllOrders),
    includeNoBuyer: hasOrdersWithoutBuyer(unfilteredAllOrders),
  }), [unfilteredAllOrders]);

  const allOrders = useMemo(() => {
    if (selectedBuyerFilter === ALL_BUYERS_VALUE) return unfilteredAllOrders;
    return unfilteredAllOrders.filter(o => matchesBuyerFilter(o, selectedBuyerFilter));
  }, [unfilteredAllOrders, selectedBuyerFilter]);

  // Discover all distinct periods present across all orders (live + archived) for current granularity
  const availablePeriods = useMemo(() => {
    const periodMap = new Map<string, PeriodInfo>();

    unfilteredAllOrders.forEach(order => {
      const dateToUse = order.dueDate || order.startDate;
      const p = parsePeriodFromDate(dateToUse, granularity);
      if (p && !periodMap.has(p.periodId)) {
        periodMap.set(p.periodId, p);
      }
    });

    // If no periods found in orders, synthesize defaults
    if (periodMap.size === 0) {
      if (granularity === 'monthly') {
        for (let m = 1; m <= 12; m++) {
          const dummyDate = `2026-${m < 10 ? '0' + m : m}-01`;
          const p = parsePeriodFromDate(dummyDate, 'monthly');
          if (p) periodMap.set(p.periodId, p);
        }
      } else if (granularity === 'quarterly') {
        const defaults: PeriodInfo[] = [
          { periodId: '2026-Q1', type: 'quarterly', year: 2026, quarterNum: 1, label: 'Q1 2026', subLabel: 'Jan - Mar 2026', shortLabel: "Q1 '26" },
          { periodId: '2026-Q2', type: 'quarterly', year: 2026, quarterNum: 2, label: 'Q2 2026', subLabel: 'Apr - Jun 2026', shortLabel: "Q2 '26" },
          { periodId: '2026-Q3', type: 'quarterly', year: 2026, quarterNum: 3, label: 'Q3 2026', subLabel: 'Jul - Sep 2026', shortLabel: "Q3 '26" },
          { periodId: '2026-Q4', type: 'quarterly', year: 2026, quarterNum: 4, label: 'Q4 2026', subLabel: 'Oct - Dec 2026', shortLabel: "Q4 '26" },
        ];
        defaults.forEach(d => periodMap.set(d.periodId, d));
      } else {
        [2024, 2025, 2026].forEach(y => {
          const dummyDate = `${y}-01-01`;
          const p = parsePeriodFromDate(dummyDate, 'annual');
          if (p) periodMap.set(p.periodId, p);
        });
      }
    }

    // Sort chronologically
    return Array.from(periodMap.values()).sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      if (granularity === 'monthly') return (a.month || 0) - (b.month || 0);
      if (granularity === 'quarterly') return (a.quarterNum || 0) - (b.quarterNum || 0);
      return 0;
    });
  }, [allOrders, granularity]);

  // Set of period IDs that belong to the past archived window
  const archivedPeriodIds = useMemo(() => {
    const set = new Set<string>();
    const cutoffMonth = getArchiveCutoffMonth();
    availablePeriods.forEach(p => {
      if (granularity === 'monthly' && p.periodId <= cutoffMonth) {
        set.add(p.periodId);
      } else if (granularity === 'quarterly') {
        const qEndMonth = p.quarterNum ? (p.quarterNum * 3) : 12;
        const qEndPeriod = `${p.year}-${String(qEndMonth).padStart(2, '0')}`;
        if (qEndPeriod <= cutoffMonth) {
          set.add(p.periodId);
        }
      } else if (granularity === 'annual') {
        const currentYear = new Date().getFullYear();
        if (p.year < currentYear) {
          set.add(p.periodId);
        }
      }
    });
    return set;
  }, [availablePeriods, granularity]);

  // Selected base period and comparison period (defaults to monthly)
  const [basePeriodId, setBasePeriodId] = useState<string>(() => {
    if (initialPeriodId) return initialPeriodId;
    const tempMap = new Map<string, PeriodInfo>();
    orders.forEach(order => {
      const dateToUse = order.dueDate || order.startDate;
      const p = parsePeriodFromDate(dateToUse, 'monthly');
      if (p && !tempMap.has(p.periodId)) {
        tempMap.set(p.periodId, p);
      }
    });
    const sorted = Array.from(tempMap.values()).sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      return (a.month || 0) - (b.month || 0);
    });
    if (sorted.length > 0) {
      return sorted[sorted.length - 1].periodId;
    }
    return '2026-06';
  });

  const [compPeriodId, setCompPeriodId] = useState<string>(() => {
    const tempMap = new Map<string, PeriodInfo>();
    orders.forEach(order => {
      const dateToUse = order.dueDate || order.startDate;
      const p = parsePeriodFromDate(dateToUse, 'monthly');
      if (p && !tempMap.has(p.periodId)) {
        tempMap.set(p.periodId, p);
      }
    });
    const sorted = Array.from(tempMap.values()).sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      return (a.month || 0) - (b.month || 0);
    });
    if (sorted.length > 1) {
      return sorted[sorted.length - 2].periodId;
    }
    return '2026-05';
  });

  // Automatically validate and synchronize period IDs when available periods change
  useEffect(() => {
    if (availablePeriods.length === 0) return;
    const isBaseValid = availablePeriods.some(p => p.periodId === basePeriodId);
    const isCompValid = availablePeriods.some(p => p.periodId === compPeriodId);

    const lastIdx = availablePeriods.length - 1;
    if (!isBaseValid) {
      const targetBase = availablePeriods[lastIdx]?.periodId || '';
      if (targetBase && targetBase !== basePeriodId) {
        setBasePeriodId(targetBase);
      }
    }
    if (!isCompValid) {
      const targetComp = availablePeriods[Math.max(0, lastIdx - 1)]?.periodId || '';
      if (targetComp && targetComp !== compPeriodId) {
        setCompPeriodId(targetComp);
      }
    }
  }, [availablePeriods, basePeriodId, compPeriodId]);

  // Handle Granularity switch with smooth default period selection
  const handleGranularityChange = (newGran: PeriodGranularity) => {
    setGranularity(newGran);

    const tempMap = new Map<string, PeriodInfo>();
    allOrders.forEach(order => {
      const dateToUse = order.dueDate || order.startDate;
      const p = parsePeriodFromDate(dateToUse, newGran);
      if (p && !tempMap.has(p.periodId)) {
        tempMap.set(p.periodId, p);
      }
    });

    let periodsList = Array.from(tempMap.values()).sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      if (newGran === 'monthly') return (a.month || 0) - (b.month || 0);
      if (newGran === 'quarterly') return (a.quarterNum || 0) - (b.quarterNum || 0);
      return 0;
    });

    if (periodsList.length === 0) {
      if (newGran === 'monthly') {
        for (let m = 1; m <= 12; m++) {
          const dummyDate = `2026-${m < 10 ? '0' + m : m}-01`;
          const p = parsePeriodFromDate(dummyDate, 'monthly');
          if (p && !tempMap.has(p.periodId)) tempMap.set(p.periodId, p);
        }
      } else if (newGran === 'quarterly') {
        [1, 2, 3, 4].forEach(q => {
          const dummyDate = `2026-0${(q - 1) * 3 + 1}-01`;
          const p = parsePeriodFromDate(dummyDate, 'quarterly');
          if (p && !tempMap.has(p.periodId)) tempMap.set(p.periodId, p);
        });
      } else {
        [2024, 2025, 2026].forEach(y => {
          const dummyDate = `${y}-01-01`;
          const p = parsePeriodFromDate(dummyDate, 'annual');
          if (p && !tempMap.has(p.periodId)) tempMap.set(p.periodId, p);
        });
      }
      periodsList = Array.from(tempMap.values()).sort((a, b) => {
        if (a.year !== b.year) return a.year - b.year;
        if (newGran === 'monthly') return (a.month || 0) - (b.month || 0);
        if (newGran === 'quarterly') return (a.quarterNum || 0) - (b.quarterNum || 0);
        return 0;
      });
    }

    const lastIdx = periodsList.length - 1;
    const newBase = periodsList[lastIdx]?.periodId || '';
    const newComp = periodsList[Math.max(0, lastIdx - 1)]?.periodId || '';
    setBasePeriodId(newBase);
    setCompPeriodId(newComp);
  };

  // Keep comparison period in sync if base period changes
  const handleSelectBasePeriod = (newBaseId: string) => {
    setBasePeriodId(newBaseId);
    const baseIdx = availablePeriods.findIndex(p => p.periodId === newBaseId);
    if (baseIdx > 0) {
      setCompPeriodId(availablePeriods[baseIdx - 1].periodId);
    } else if (availablePeriods.length > 1) {
      setCompPeriodId(availablePeriods[1].periodId);
    }
  };

  // UI State
  const [activeSubmenu, setActiveSubmenu] = useState<OrderTrendSubmenu>('matrix');
  const [showMatrixFilters, setShowMatrixFilters] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedLineFilter, setSelectedLineFilter] = useState<'All' | 'Line 1' | 'Line 2' | 'Line 3'>('All');
  const [selectedQtyFilter, setSelectedQtyFilter] = useState<'order_qty' | 'fg_delivered'>('order_qty');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('All');
  const [quadrantFilter, setQuadrantFilter] = useState<string>(() => initialQuadrantFilter || 'All');
  const [trendFilter, setTrendFilter] = useState<string>('All');
  const [selectedModelDetail, setSelectedModelDetail] = useState<ModelQuarterSummary | null>(null);
  const [modalPoFilter, setModalPoFilter] = useState<'all_compared' | 'base' | 'comp' | 'all_history'>('all_compared');
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [diagnosticFilter, setDiagnosticFilter] = useState<'all' | 'top3' | 'top5' | 'sku_drag' | 'growth_engines'>('all');
  const [migrationFilter, setMigrationFilter] = useState<string>('all');

  // Unified Multi-Model Performance Graph State
  const [graphWindowMode, setGraphWindowMode] = useState<'6p' | '12p' | 'all'>('6p');
  const [graphMetricMode, setGraphMetricMode] = useState<'volume' | 'target_pct'>('volume');
  const [graphQuadrantFilter, setGraphQuadrantFilter] = useState<'all' | BCGQuadrant>('all');
  const [graphSearch, setGraphSearch] = useState<string>('');
  const [graphHiddenModels, setGraphHiddenModels] = useState<Set<string>>(() => new Set());
  const [graphHoveredModel, setGraphHoveredModel] = useState<string | null>(null);
  const [graphCompareModels, setGraphCompareModels] = useState<Set<string>>(() => new Set());
  const [graphIsolateCompare, setGraphIsolateCompare] = useState<boolean>(false);
  const [graphHoverPeriodIdx, setGraphHoverPeriodIdx] = useState<number | null>(null);
  const [isExportingGraphPng, setIsExportingGraphPng] = useState<boolean>(false);
  const unifiedGraphRef = React.useRef<HTMLDivElement | null>(null);

  // Synchronized Forecast & Fabric Estimation State
  const [forecastLookback, setForecastLookback] = useState<ForecastLookbackWindow>('6m');
  const [forecastHorizon, setForecastHorizon] = useState<ForecastHorizon>('1m');
  const [forecastMethod, setForecastMethod] = useState<ForecastMethod>('adaptive');
  const [forecastTargetSnapMode, setForecastTargetSnapMode] = useState<TargetSnapMode>('smart_half');
  const [forecastAdjustForWorkdays, setForecastAdjustForWorkdays] = useState<boolean>(true);
  const [forecastWorkdayOverrides, setForecastWorkdayOverrides] = useState<Record<string, number>>({});
  const [forecastCustomAnchorMonthId, setForecastCustomAnchorMonthId] = useState<string>('');

  useEffect(() => {
    setForecastCustomAnchorMonthId('');
  }, [basePeriodId]);

  const preliminaryForecastResult = useMemo(() => {
    if (activeSubmenu !== 'forecast' && activeSubmenu !== 'fabric_est') return null;
    return computeDemandForecast({
      allOrders,
      catalogue,
      modelLeadTimes,
      offDays,
      ovtDays,
      adjustForWorkdays: forecastAdjustForWorkdays,
      workdayOverrides: forecastWorkdayOverrides,
      lookbackWindow: forecastLookback,
      horizon: forecastHorizon,
      method: forecastMethod,
      targetSnapMode: forecastTargetSnapMode,
      lineFilter: selectedLineFilter,
      qtyBasis: selectedQtyFilter,
    });
  }, [
    activeSubmenu,
    allOrders,
    catalogue,
    modelLeadTimes,
    offDays,
    ovtDays,
    forecastAdjustForWorkdays,
    forecastWorkdayOverrides,
    forecastLookback,
    forecastHorizon,
    forecastMethod,
    forecastTargetSnapMode,
    selectedLineFilter,
    selectedQtyFilter,
  ]);

  const resolvedForecastAnchorMonthId = useMemo(() => {
    if (!preliminaryForecastResult) return '';
    if (
      forecastCustomAnchorMonthId &&
      preliminaryForecastResult.availableAnchorMonths.some(
        m => m.monthId === forecastCustomAnchorMonthId
      )
    ) {
      return forecastCustomAnchorMonthId;
    }
    return resolveDefaultAnchorMonthFromPeriod(
      basePeriodId,
      preliminaryForecastResult.availableAnchorMonths
    );
  }, [forecastCustomAnchorMonthId, basePeriodId, preliminaryForecastResult]);

  const sharedForecastResult = useMemo(() => {
    if (!preliminaryForecastResult) return null;
    if (resolvedForecastAnchorMonthId === preliminaryForecastResult.anchorMonth.monthId) {
      return preliminaryForecastResult;
    }
    return computeDemandForecast({
      allOrders,
      catalogue,
      modelLeadTimes,
      offDays,
      ovtDays,
      adjustForWorkdays: forecastAdjustForWorkdays,
      workdayOverrides: forecastWorkdayOverrides,
      lookbackWindow: forecastLookback,
      horizon: forecastHorizon,
      method: forecastMethod,
      targetSnapMode: forecastTargetSnapMode,
      anchorMonthId: resolvedForecastAnchorMonthId,
      lineFilter: selectedLineFilter,
      qtyBasis: selectedQtyFilter,
    });
  }, [
    preliminaryForecastResult,
    resolvedForecastAnchorMonthId,
    allOrders,
    catalogue,
    modelLeadTimes,
    offDays,
    ovtDays,
    forecastAdjustForWorkdays,
    forecastWorkdayOverrides,
    forecastLookback,
    forecastHorizon,
    forecastMethod,
    forecastTargetSnapMode,
    selectedLineFilter,
    selectedQtyFilter,
  ]);

  const lastAppliedQuadrantFilterRef = React.useRef<string | undefined>(undefined);
  useEffect(() => {
    if (initialQuadrantFilter && lastAppliedQuadrantFilterRef.current !== initialQuadrantFilter) {
      lastAppliedQuadrantFilterRef.current = initialQuadrantFilter;
      setQuadrantFilter(initialQuadrantFilter);
      setActiveSubmenu('matrix');
    }
  }, [initialQuadrantFilter]);

  const lastAppliedPeriodIdRef = React.useRef<string | undefined>(undefined);
  useEffect(() => {
    if (initialPeriodId && lastAppliedPeriodIdRef.current !== initialPeriodId) {
      if (availablePeriods.some(p => p.periodId === initialPeriodId)) {
        lastAppliedPeriodIdRef.current = initialPeriodId;
        handleSelectBasePeriod(initialPeriodId);
      }
    }
  }, [initialPeriodId, availablePeriods]);

  // Trend details breakdown modal for Increasing/Decreasing cards
  const [trendDetailsModal, setTrendDetailsModal] = useState<'increasing' | 'decreasing' | null>(null);
  const [trendSearchTerm, setTrendSearchTerm] = useState('');
  const [trendSortBy, setTrendSortBy] = useState<'growthRate' | 'volumeDelta' | 'baseQuarterVolume' | 'modelName'>('growthRate');

  useEffect(() => {
    setModalPoFilter('all_compared');
  }, [selectedModelDetail?.modelName]);
  const [isExplanationOpen, setIsExplanationOpen] = useState<boolean>(false);

  useEscapeKey(() => setSelectedModelDetail(null), Boolean(selectedModelDetail));
  useEscapeKey(() => setTrendDetailsModal(null), Boolean(trendDetailsModal));
  useEscapeKey(() => setIsExplanationOpen(false), isExplanationOpen);
  
  // Table sorting (Default: Star -> Question Mark -> Cash Cow -> Dog)
  const [sortField, setSortField] = useState<'quadrant' | 'growthRate' | 'baseQuarterVolume' | 'compQuarterVolume' | 'volumeDelta' | 'baseQuarterRuns' | 'modelName' | 'avgBatchSize'>('quadrant');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const renderTagBadge = (tag: string) => {
    const styleObj = getModelTagBadgeStyle(tag);
    return (
      <span key={tag} className={`px-2 py-0.5 rounded-full text-[9px] font-black border uppercase tracking-wider whitespace-nowrap shrink-0 ${styleObj.idle}`}>
        {tag}
      </span>
    );
  };

  // Available tags across catalogue and models
  const availableTags = useMemo(() => {
    const set = new Set<string>();
    catalogue.forEach(c => c.tags?.forEach(t => set.add(t)));
    allOrders.forEach(o => o.tags?.forEach(t => set.add(t)));
    return Array.from(set).filter(t => t && t !== '50%');
  }, [catalogue, allOrders]);

  // Aggregate model data across quarters
  const { 
    modelSummaries, 
    totalBaseVolume, 
    totalCompVolume, 
    factoryOverallGrowth,
    calculatedGrowthThreshold
  } = useMemo(() => {
    // 1. Group all orders by normalized model name
    const modelDataMap = new Map<string, {
      modelName: string;
      orders: ProductionOrder[];
      ordersByPeriod: Record<string, ProductionOrder[]>;
      quarterVols: Record<string, number>;
      quarterRuns: Record<string, number>;
      lines: Set<string>;
      customers: Set<string>;
    }>();

    // Include styles from catalogue first so masterlist models appear even with 0 orders
    catalogue.forEach(catItem => {
      const cleanName = catItem.name.trim();
      const normKey = cleanName.toUpperCase();
      if (!modelDataMap.has(normKey)) {
        modelDataMap.set(normKey, {
          modelName: cleanName,
          orders: [],
          ordersByPeriod: {},
          quarterVols: {},
          quarterRuns: {},
          lines: new Set<string>(),
          customers: new Set<string>(),
        });
      }
    });

    const getOrderFgQty = (o: ProductionOrder): number => {
      if (o.completedQty != null && o.completedQty > 0) return o.completedQty;
      if (o.status === 'Finish Good' || o.status === 'Completed') return o.quantity || 0;
      return 0;
    };

    // Populate from orders (live + archived)
    allOrders.forEach(order => {
      // Filter by Line if selected
      if (selectedLineFilter !== 'All') {
        const oLine = order.line || 'Line 2';
        if (oLine !== selectedLineFilter) return;
      }

      const style = (order.styleCode || '').trim();
      if (!style) return;
      const normKey = style.toUpperCase();

      const orderVol = selectedQtyFilter === 'fg_delivered'
        ? getOrderFgQty(order)
        : (order.quantity || 0);

      // In FG Delivered Qty mode, if this order has delivered 0 FG, do not count it as a finished goods run
      if (selectedQtyFilter === 'fg_delivered' && orderVol <= 0) {
        return;
      }

      if (!modelDataMap.has(normKey)) {
        modelDataMap.set(normKey, {
          modelName: style,
          orders: [],
          ordersByPeriod: {},
          quarterVols: {},
          quarterRuns: {},
          lines: new Set<string>(),
          customers: new Set<string>(),
        });
      }

      const entry = modelDataMap.get(normKey)!;
      entry.orders.push(order);
      if (order.line) entry.lines.add(order.line);
      if (order.customer) entry.customers.add(order.customer);

      const pInfo = parsePeriodFromDate(order.dueDate || order.startDate, granularity);
      if (pInfo) {
        const pId = pInfo.periodId;
        if (!entry.ordersByPeriod[pId]) entry.ordersByPeriod[pId] = [];
        entry.ordersByPeriod[pId].push(order);
        entry.quarterVols[pId] = (entry.quarterVols[pId] || 0) + orderVol;
        entry.quarterRuns[pId] = (entry.quarterRuns[pId] || 0) + 1;
      }
    });

    // 2. Compute factory totals for base and comp periods
    let totalBase = 0;
    let totalComp = 0;

    modelDataMap.forEach(entry => {
      const baseV = entry.quarterVols[basePeriodId] || 0;
      const compV = entry.quarterVols[compPeriodId] || 0;

      totalBase += baseV;
      totalComp += compV;
    });

    // 3. Overall factory average growth between comp and base periods
    const factoryOverallGrowth = totalComp > 0
      ? Math.round(((totalBase - totalComp) / totalComp) * 1000) / 10
      : (totalBase > 0 ? 100 : 0);

    const activeGrowthThreshold = Math.max(0, factoryOverallGrowth);

    // 4. Transform into ModelQuarterSummary array
    const summaries: ModelQuarterSummary[] = [];

    modelDataMap.forEach((entry, normKey) => {
      const baseV = entry.quarterVols[basePeriodId] || 0;
      const compV = entry.quarterVols[compPeriodId] || 0;
      const baseR = entry.quarterRuns[basePeriodId] || 0;
      const compR = entry.quarterRuns[compPeriodId] || 0;
      const delta = baseV - compV;

      // Only include styles that had production volume in at least one of the two compared periods.
      // Excludes completely inactive styles (0 pcs in comp, 0 pcs in base) from cluttering the matrix with 0-0 and 0%.
      if (baseV === 0 && compV === 0) {
        return;
      }

      // Calculate growth rate %
      let growth = 0;
      let trendDir: TrendDirection = 'stable';
      const isNoPriorPO = compV === 0 && baseV > 0;

      if (compV > 0 && baseV > 0) {
        growth = Math.round(((baseV - compV) / compV) * 1000) / 10;
        if (growth >= 50) trendDir = 'surging';
        else if (growth >= activeGrowthThreshold && growth > 0) trendDir = 'increasing';
        else if (growth <= -40) trendDir = 'sharp_decline';
        else if (growth <= -5) trendDir = 'decreasing';
        else trendDir = 'stable';
      } else if (isNoPriorPO) {
        // Models with no PO in previous month: do NOT mark as 100% growth.
        // It has no baseline comparison period.
        growth = 0;
        trendDir = 'new_entry';
      } else if (compV > 0 && baseV === 0) {
        growth = -100;
        trendDir = 'inactive';
      } else {
        growth = 0;
        trendDir = 'stable';
      }

      // BCG Quadrant (Pure Growth Trajectory):
      // - Question Marks: New styles without baseline comparison PO (isNoPriorPO)
      // - Stars: Increasing styles with positive growth (growth > 0)
      // - Cash Cows: Stable styles with flat repeat orders (-5% <= growth <= 0%)
      // - Dogs: Declining styles with negative growth (growth < -5%)
      let bcgQuad: BCGQuadrant = 'dog';
      if (isNoPriorPO) {
        bcgQuad = 'question_mark';
      } else if (growth > 0) {
        bcgQuad = 'star';
      } else if (growth === 0 || (growth >= -5 && growth <= 0)) {
        bcgQuad = 'cash_cow';
      } else {
        bcgQuad = 'dog';
      }

      const avgBatch = baseR > 0 ? Math.round(baseV / baseR) : 0;

      // Find matching catalogue item and tags
      const catItem =
        catalogue.find(c => c.name.toUpperCase().trim() === normKey) ||
        findMatchingCatalogueModel({ styleCode: entry.modelName, orderNumber: '' }, catalogue);
      const tags = getModelTags(entry.modelName, modelLeadTimes, catalogue);

      const shareOfQuarter = totalBase > 0 ? Math.round((baseV / totalBase) * 1000) / 10 : 0;

      const baseOrders = entry.ordersByPeriod[basePeriodId] || [];
      const compOrders = entry.ordersByPeriod[compPeriodId] || [];
      const comparedOrders = [...baseOrders, ...compOrders];

      summaries.push({
        modelName: entry.modelName,
        catalogueItem: catItem,
        tags,
        baseQuarterVolume: baseV,
        baseQuarterRuns: baseR,
        compQuarterVolume: compV,
        compQuarterRuns: compR,
        volumeDelta: delta,
        growthRate: growth,
        isNoPriorPO,
        trendDirection: trendDir,
        shareOfQuarter,
        bcgQuadrant: bcgQuad,
        avgBatchSize: avgBatch,
        allQuartersVolume: entry.quarterVols,
        lines: Array.from(entry.lines),
        customers: Array.from(entry.customers),
        orders: comparedOrders,
        baseOrders,
        compOrders,
        allHistoricalOrders: entry.orders,
      });
    });

    return {
      modelSummaries: summaries,
      totalBaseVolume: totalBase,
      totalCompVolume: totalComp,
      factoryOverallGrowth,
      calculatedGrowthThreshold: activeGrowthThreshold
    };
  }, [
    allOrders, 
    catalogue, 
    modelLeadTimes, 
    basePeriodId, 
    compPeriodId, 
    granularity,
    selectedLineFilter, 
    selectedQtyFilter
  ]);

  // Portfolio Health & Concentration Risk Diagnostics Computation
  const portfolioHealth = useMemo(() => {
    // Active styles in base period
    const activeStyles = modelSummaries
      .filter(m => m.baseQuarterVolume > 0)
      .sort((a, b) => b.baseQuarterVolume - a.baseQuarterVolume);

    const totalBase = totalBaseVolume;
    const top1Model = activeStyles[0] || null;
    const top1SharePct = totalBase > 0 && top1Model ? Math.round((top1Model.baseQuarterVolume / totalBase) * 1000) / 10 : 0;

    const top3Styles = activeStyles.slice(0, 3);
    const top3Volume = top3Styles.reduce((acc, m) => acc + m.baseQuarterVolume, 0);
    const top3SharePct = totalBase > 0 ? Math.round((top3Volume / totalBase) * 1000) / 10 : 0;

    const top5Styles = activeStyles.slice(0, 5);
    const top5Volume = top5Styles.reduce((acc, m) => acc + m.baseQuarterVolume, 0);
    const top5SharePct = totalBase > 0 ? Math.round((top5Volume / totalBase) * 1000) / 10 : 0;

    // Concentration Tier
    let concentrationTier: 'High' | 'Moderate' | 'Diversified' = 'Moderate';
    if (top3SharePct > 65) {
      concentrationTier = 'High';
    } else if (top3SharePct < 45) {
      concentrationTier = 'Diversified';
    }

    // SKU Drag Ratio (< 2% of factory output)
    const skuDragThresholdQty = totalBase * 0.02;
    const skuDragStyles = activeStyles.filter(m => m.baseQuarterVolume < skuDragThresholdQty);
    const skuDragCount = skuDragStyles.length;
    const skuDragVolume = skuDragStyles.reduce((acc, m) => acc + m.baseQuarterVolume, 0);
    const skuDragPct = activeStyles.length > 0 ? Math.round((skuDragCount / activeStyles.length) * 1000) / 10 : 0;
    const skuDragSharePct = totalBase > 0 ? Math.round((skuDragVolume / totalBase) * 1000) / 10 : 0;

    // Pipeline Growth Vitality (Stars + Question Marks vs Cash Cows vs Dogs)
    const growthEngineStyles = modelSummaries.filter(m => m.bcgQuadrant === 'star' || m.bcgQuadrant === 'question_mark');
    const growthEngineVolume = growthEngineStyles.reduce((acc, m) => acc + m.baseQuarterVolume, 0);
    const growthEngineSharePct = totalBase > 0 ? Math.round((growthEngineVolume / totalBase) * 1000) / 10 : 0;

    const cashCowStyles = modelSummaries.filter(m => m.bcgQuadrant === 'cash_cow');
    const cashCowVolume = cashCowStyles.reduce((acc, m) => acc + m.baseQuarterVolume, 0);
    const cashCowSharePct = totalBase > 0 ? Math.round((cashCowVolume / totalBase) * 1000) / 10 : 0;

    const dogStyles = modelSummaries.filter(m => m.bcgQuadrant === 'dog');
    const dogVolume = dogStyles.reduce((acc, m) => acc + m.baseQuarterVolume, 0);
    const dogSharePct = totalBase > 0 ? Math.round((dogVolume / totalBase) * 1000) / 10 : 0;

    // Overall Health Verdict and Actionable Diagnostic
    let healthVerdict = 'Balanced Portfolio';
    let healthScore: 'resilient' | 'moderate' | 'vulnerable' = 'resilient';
    let diagnosticRecommendation = '';

    if (top3SharePct > 65) {
      healthVerdict = 'High Concentration Risk';
      healthScore = 'vulnerable';
      diagnosticRecommendation = `Top 3 models control ${top3SharePct}% of production (${top3Styles.map(s => s.modelName).join(', ')}). High line vulnerability if buyers adjust orders; cultivate rising Question Marks to insulate sewing capacity.`;
    } else if (skuDragPct > 40 && skuDragSharePct < 10) {
      healthVerdict = 'Elevated SKU Drag Overhead';
      healthScore = 'moderate';
      diagnosticRecommendation = `${skuDragCount} long-tail styles (${skuDragPct}% of active models) yield only ${skuDragSharePct}% of output. Evaluate minimum batch runs to minimize sewing line changeover friction.`;
    } else if (growthEngineSharePct < 25) {
      healthVerdict = 'Aging Production Pipeline';
      healthScore = 'moderate';
      diagnosticRecommendation = `Growth styles account for only ${growthEngineSharePct}% of volume, heavily reliant on mature Cash Cows (${cashCowSharePct}%). Merchandising should seed new entries before staple volumes taper.`;
    } else {
      healthVerdict = 'Resilient & Diversified Pipeline';
      healthScore = 'resilient';
      diagnosticRecommendation = `Healthy volume distribution across top models (${top3SharePct}% in Top 3), with ${growthEngineSharePct}% powered by growth engines (Stars & Emerging styles). Low single-model bottleneck risk.`;
    }

    return {
      activeStylesCount: activeStyles.length,
      top1Model,
      top1SharePct,
      top3Styles,
      top3Volume,
      top3SharePct,
      top5Styles,
      top5Volume,
      top5SharePct,
      concentrationTier,
      skuDragStyles,
      skuDragCount,
      skuDragVolume,
      skuDragPct,
      skuDragSharePct,
      growthEngineCount: growthEngineStyles.length,
      growthEngineVolume,
      growthEngineSharePct,
      cashCowCount: cashCowStyles.length,
      cashCowVolume,
      cashCowSharePct,
      dogCount: dogStyles.length,
      dogVolume,
      dogSharePct,
      healthVerdict,
      healthScore,
      diagnosticRecommendation
    };
  }, [modelSummaries, totalBaseVolume]);

  // Feature 4: Model Lifecycle Migration & Quadrant Transitions Computation
  const lifecycleMigrations = useMemo(() => {
    // Find period preceding compPeriodId to determine style status in comp period
    const compIdx = availablePeriods.findIndex(p => p.periodId === compPeriodId);
    const priorCompPeriod = compIdx > 0 ? availablePeriods[compIdx - 1] : null;

    const list: ModelLifecycleMigration[] = modelSummaries.map(item => {
      const compV = item.compQuarterVolume;
      const baseV = item.baseQuarterVolume;
      const priorV = priorCompPeriod ? (item.allQuartersVolume[priorCompPeriod.periodId] || 0) : 0;

      let fromQuad: BCGQuadrant | 'none' = 'none';
      if (compV === 0) {
        fromQuad = 'none';
      } else if (priorV === 0) {
        fromQuad = 'question_mark';
      } else {
        const compGrowth = Math.round(((compV - priorV) / priorV) * 1000) / 10;
        if (compGrowth > 0) fromQuad = 'star';
        else if (compGrowth >= -5) fromQuad = 'cash_cow';
        else fromQuad = 'dog';
      }

      let toQuad: BCGQuadrant | 'inactive' = 'inactive';
      if (baseV === 0) {
        toQuad = 'inactive';
      } else {
        toQuad = item.bcgQuadrant;
      }

      let migrationType: LifecycleMigrationType = 'retained_dog';
      let migrationLabel = 'Retained';
      let migrationBadgeClass = 'bg-slate-100 text-slate-700 border-slate-200';
      let migrationIcon = '⚖️';

      if (fromQuad === 'none') {
        migrationType = 'new_entry';
        migrationLabel = 'New Entry';
        migrationBadgeClass = 'bg-purple-100 text-purple-800 border-purple-300';
        migrationIcon = '✨';
      } else if (toQuad === 'inactive') {
        migrationType = 'dropped_inactive';
        migrationLabel = 'Dropped Inactive';
        migrationBadgeClass = 'bg-slate-100 text-slate-400 border-slate-200';
        migrationIcon = '💤';
      } else if (fromQuad !== 'star' && toQuad === 'star') {
        migrationType = 'promoted_star';
        migrationLabel = 'Promoted to Star';
        migrationBadgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-300';
        migrationIcon = '🚀';
      } else if (fromQuad !== 'cash_cow' && toQuad === 'cash_cow') {
        migrationType = 'graduated_cow';
        migrationLabel = 'Graduated to Core';
        migrationBadgeClass = 'bg-amber-100 text-amber-800 border-amber-300';
        migrationIcon = '🐄';
      } else if ((fromQuad === 'star' || fromQuad === 'cash_cow') && toQuad === 'dog') {
        migrationType = 'slipped_dog';
        migrationLabel = 'Slipped to Declining';
        migrationBadgeClass = 'bg-rose-100 text-rose-800 border-rose-300';
        migrationIcon = '🔻';
      } else if (fromQuad === 'dog' && (toQuad === 'star' || toQuad === 'question_mark')) {
        migrationType = 'turnaround';
        migrationLabel = 'Turnaround Rebound';
        migrationBadgeClass = 'bg-teal-100 text-teal-800 border-teal-300';
        migrationIcon = '🔄';
      } else if (fromQuad === 'star' && toQuad === 'star') {
        migrationType = 'retained_star';
        migrationLabel = 'Sustained Star';
        migrationBadgeClass = 'bg-emerald-50 text-emerald-700 border-emerald-200';
        migrationIcon = '⭐';
      } else if (fromQuad === 'cash_cow' && toQuad === 'cash_cow') {
        migrationType = 'retained_cow';
        migrationLabel = 'Evergreen Staple';
        migrationBadgeClass = 'bg-amber-50 text-amber-700 border-amber-200';
        migrationIcon = '🐄';
      } else {
        migrationType = 'retained_dog';
        migrationLabel = 'Declining Hold';
        migrationBadgeClass = 'bg-rose-50 text-rose-700 border-rose-200';
        migrationIcon = '🐕';
      }

      return {
        modelName: item.modelName,
        fromQuadrant: fromQuad,
        toQuadrant: toQuad,
        migrationType,
        migrationLabel,
        migrationBadgeClass,
        migrationIcon,
        compVolume: compV,
        baseVolume: baseV,
        volumeDelta: item.volumeDelta,
        growthRate: item.growthRate,
        isNoPriorPO: item.isNoPriorPO,
        customers: item.customers,
        tags: item.tags
      };
    });

    const promoted = list.filter(m => m.migrationType === 'promoted_star');
    const graduated = list.filter(m => m.migrationType === 'graduated_cow');
    const slipped = list.filter(m => m.migrationType === 'slipped_dog');
    const newEntrants = list.filter(m => m.migrationType === 'new_entry');
    const turnaround = list.filter(m => m.migrationType === 'turnaround');
    const retained = list.filter(m => m.migrationType.startsWith('retained_'));

    return {
      list,
      promoted,
      graduated,
      slipped,
      newEntrants,
      turnaround,
      retained,
      mapByName: new Map(list.map(m => [m.modelName, m]))
    };
  }, [modelSummaries, availablePeriods, compPeriodId]);

  // Unified Multi-Model Performance Graph Computation
  const unifiedGraphData = useMemo(() => {
    const palette = [
      '#4f46e5', '#059669', '#e11d48', '#d97706', '#0284c7', '#7c3aed',
      '#0d9488', '#ea580c', '#db2777', '#2563eb', '#65a30d', '#9333ea',
      '#0891b2', '#dc2626', '#ca8a04', '#4338ca', '#16a34a', '#be185d'
    ];

    const baseIdx = availablePeriods.findIndex(p => p.periodId === basePeriodId);
    const endIdx = baseIdx >= 0 ? baseIdx : availablePeriods.length - 1;
    const periodsUpToBase = endIdx >= 0 ? availablePeriods.slice(0, endIdx + 1) : availablePeriods;
    const periods =
      graphWindowMode === '6p'
        ? periodsUpToBase.slice(-6)
        : graphWindowMode === '12p'
          ? periodsUpToBase.slice(-12)
          : periodsUpToBase;

    const quadOrder: Record<BCGQuadrant, number> = {
      star: 0,
      question_mark: 1,
      cash_cow: 2,
      dog: 3
    };

    const sortedModels = [...modelSummaries].sort((a, b) => {
      if (quadOrder[a.bcgQuadrant] !== quadOrder[b.bcgQuadrant]) {
        return quadOrder[a.bcgQuadrant] - quadOrder[b.bcgQuadrant];
      }
      if (b.baseQuarterVolume !== a.baseQuarterVolume) {
        return b.baseQuarterVolume - a.baseQuarterVolume;
      }
      return a.modelName.localeCompare(b.modelName);
    });

    const filteredModels = sortedModels.filter(item => {
      if (graphQuadrantFilter !== 'all' && item.bcgQuadrant !== graphQuadrantFilter) return false;
      if (selectedTagFilter !== 'All' && !item.tags.includes(selectedTagFilter)) return false;
      if (graphSearch.trim() && !item.modelName.toLowerCase().includes(graphSearch.trim().toLowerCase())) {
        return false;
      }
      return true;
    });

    const isIsolationActive = graphIsolateCompare && graphCompareModels.size > 0;

    const seriesList = filteredModels.map((item, idx) => {
      const targetQty =
        item.catalogueItem && item.catalogueItem.targetQty > 0
          ? item.catalogueItem.targetQty
          : item.avgBatchSize > 0
            ? item.avgBatchSize
            : item.baseQuarterVolume;

      const points = periods.map(p => {
        const rawVol = item.allQuartersVolume[p.periodId] || 0;
        const val =
          graphMetricMode === 'target_pct'
            ? (targetQty > 0 ? Math.round((rawVol / targetQty) * 100) : 0)
            : rawVol;
        return {
          periodId: p.periodId,
          label: p.shortLabel || p.label,
          rawVol,
          value: val
        };
      });

      const windowTotal = points.reduce((sum, pt) => sum + pt.rawVol, 0);
      const peakVal = points.reduce((mx, pt) => Math.max(mx, pt.value), 0);

      const isVisible =
        !graphHiddenModels.has(item.modelName) &&
        (!isIsolationActive || graphCompareModels.has(item.modelName));

      return {
        item,
        color: palette[idx % palette.length],
        targetQty,
        points,
        windowTotal,
        peakVal,
        isVisible
      };
    });

    const visibleSeries = seriesList.filter(s => s.isVisible);
    const rawMax = visibleSeries.reduce((mx, s) => Math.max(mx, s.peakVal), 0);

    // Nice rounded Y-axis ceiling
    let yMax = rawMax > 0 ? rawMax : (graphMetricMode === 'target_pct' ? 100 : 500);
    if (yMax > 0) {
      const magnitude = Math.pow(10, Math.floor(Math.log10(yMax)));
      const norm = yMax / magnitude;
      const niceNorm = norm <= 1 ? 1 : norm <= 1.2 ? 1.2 : norm <= 1.5 ? 1.5 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 3 ? 3 : norm <= 4 ? 4 : norm <= 5 ? 5 : norm <= 6 ? 6 : norm <= 8 ? 8 : 10;
      yMax = Math.ceil(niceNorm * magnitude);
    }

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map(ratio => Math.round(yMax * ratio));

    return {
      periods,
      seriesList,
      visibleSeries,
      yMax,
      yTicks
    };
  }, [
    availablePeriods,
    basePeriodId,
    modelSummaries,
    graphWindowMode,
    graphMetricMode,
    graphQuadrantFilter,
    selectedTagFilter,
    graphSearch,
    graphHiddenModels,
    graphCompareModels,
    graphIsolateCompare
  ]);

  // Base filtered summaries without the quadrant-exclusive restriction
  // (applies global filters: search, line, tag, trend, diagnostic, migration)
  const baseFilteredSummaries = useMemo(() => {
    return modelSummaries.filter(item => {
      // Migration Filter (Feature 4)
      if (migrationFilter !== 'all') {
        const mig = lifecycleMigrations.mapByName.get(item.modelName);
        if (!mig) return false;
        if (migrationFilter === 'retained') {
          if (!mig.migrationType.startsWith('retained_')) return false;
        } else if (mig.migrationType !== migrationFilter) {
          return false;
        }
      }

      // Diagnostic Quick Drill Filter
      if (diagnosticFilter !== 'all') {
        if (diagnosticFilter === 'top3') {
          const top3Names = new Set(portfolioHealth.top3Styles.map(s => s.modelName));
          if (!top3Names.has(item.modelName)) return false;
        } else if (diagnosticFilter === 'top5') {
          const top5Names = new Set(portfolioHealth.top5Styles.map(s => s.modelName));
          if (!top5Names.has(item.modelName)) return false;
        } else if (diagnosticFilter === 'sku_drag') {
          const dragNames = new Set(portfolioHealth.skuDragStyles.map(s => s.modelName));
          if (!dragNames.has(item.modelName)) return false;
        } else if (diagnosticFilter === 'growth_engines') {
          if (item.bcgQuadrant !== 'star' && item.bcgQuadrant !== 'question_mark') return false;
        }
      }

      // Search
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matchesName = item.modelName.toLowerCase().includes(q);
        const matchesCustomer = item.customers.some(c => c.toLowerCase().includes(q));
        if (!matchesName && !matchesCustomer) return false;
      }

      // Tag filter
      if (selectedTagFilter !== 'All') {
        if (!item.tags.includes(selectedTagFilter)) return false;
      }

      // Trend filter
      if (trendFilter !== 'All') {
        if (trendFilter === 'increasing' && !(!item.isNoPriorPO && item.growthRate >= 5)) return false;
        if (trendFilter === 'decreasing' && !(item.growthRate <= -5 || item.trendDirection === 'inactive')) return false;
        if (trendFilter === 'surging' && item.trendDirection !== 'surging') return false;
        if (trendFilter === 'stable' && item.trendDirection !== 'stable') return false;
        if (trendFilter === 'new_entry' && !(item.isNoPriorPO || item.trendDirection === 'new_entry')) return false;
      }

      return true;
    });
  }, [modelSummaries, searchTerm, selectedTagFilter, trendFilter, diagnosticFilter, portfolioHealth, migrationFilter, lifecycleMigrations]);

  // Filter and sort the model summaries for the performance ranking table
  const filteredSummaries = useMemo(() => {
    return baseFilteredSummaries.filter(item => {
      if (quadrantFilter !== 'All' && item.bcgQuadrant !== quadrantFilter) {
        return false;
      }
      return true;
    }).sort((a, b) => {
      if (sortField === 'quadrant') {
        const bcgOrder: Record<BCGQuadrant, number> = {
          star: 0,
          question_mark: 1,
          cash_cow: 2,
          dog: 3
        };
        const rankA = bcgOrder[a.bcgQuadrant];
        const rankB = bcgOrder[b.bcgQuadrant];
        if (rankA !== rankB) {
          return sortDir === 'asc' ? rankA - rankB : rankB - rankA;
        }
        if (a.bcgQuadrant === 'star') {
          if (b.growthRate !== a.growthRate) return b.growthRate - a.growthRate;
          return b.baseQuarterVolume - a.baseQuarterVolume;
        }
        if (a.bcgQuadrant === 'question_mark') {
          if (!a.isNoPriorPO && b.isNoPriorPO) return -1;
          if (a.isNoPriorPO && !b.isNoPriorPO) return 1;
          if (!a.isNoPriorPO && !b.isNoPriorPO && b.growthRate !== a.growthRate) return b.growthRate - a.growthRate;
          return b.baseQuarterVolume - a.baseQuarterVolume;
        }
        if (b.baseQuarterVolume !== a.baseQuarterVolume) return b.baseQuarterVolume - a.baseQuarterVolume;
        return b.growthRate - a.growthRate;
      }

      let aVal: number | string = a[sortField];
      let bVal: number | string = b[sortField];

      if (sortField === 'modelName') {
        return sortDir === 'asc' 
          ? (aVal as string).localeCompare(bVal as string)
          : (bVal as string).localeCompare(aVal as string);
      }

      if (sortField === 'growthRate') {
        if (!a.isNoPriorPO && b.isNoPriorPO) return -1;
        if (a.isNoPriorPO && !b.isNoPriorPO) return 1;
        if (a.isNoPriorPO && b.isNoPriorPO) {
          return sortDir === 'asc' 
            ? a.baseQuarterVolume - b.baseQuarterVolume 
            : b.baseQuarterVolume - a.baseQuarterVolume;
        }
      }

      return sortDir === 'asc' 
        ? (aVal as number) - (bVal as number) 
        : (bVal as number) - (aVal as number);
    });
  }, [baseFilteredSummaries, quadrantFilter, sortField, sortDir]);

  // Fixed presentation sorting for BCG quadrants
  // Derived from baseFilteredSummaries so each quadrant card ALWAYS displays its styles and never shows empty!
  const sortedStars = useMemo(() => {
    return baseFilteredSummaries
      .filter(m => m.bcgQuadrant === 'star')
      .sort((a, b) => {
        if (b.growthRate !== a.growthRate) return b.growthRate - a.growthRate;
        return b.baseQuarterVolume - a.baseQuarterVolume;
      });
  }, [baseFilteredSummaries]);

  const sortedQuestionMarks = useMemo(() => {
    return baseFilteredSummaries
      .filter(m => m.bcgQuadrant === 'question_mark')
      .sort((a, b) => {
        // High to low percentage first, then No Prior PO
        if (!a.isNoPriorPO && b.isNoPriorPO) return -1;
        if (a.isNoPriorPO && !b.isNoPriorPO) return 1;
        if (!a.isNoPriorPO && !b.isNoPriorPO) {
          if (b.growthRate !== a.growthRate) return b.growthRate - a.growthRate;
          return b.baseQuarterVolume - a.baseQuarterVolume;
        }
        // Both are No Prior PO: sort by current base volume descending (largest new order first)
        return b.baseQuarterVolume - a.baseQuarterVolume;
      });
  }, [baseFilteredSummaries]);

  const sortedCashCows = useMemo(() => {
    return baseFilteredSummaries
      .filter(m => m.bcgQuadrant === 'cash_cow')
      .sort((a, b) => {
        // Low to high percentage
        if (a.growthRate !== b.growthRate) return a.growthRate - b.growthRate;
        return b.baseQuarterVolume - a.baseQuarterVolume;
      });
  }, [baseFilteredSummaries]);

  const sortedDogs = useMemo(() => {
    return baseFilteredSummaries
      .filter(m => m.bcgQuadrant === 'dog')
      .sort((a, b) => {
        // Low to high percentage (e.g. -100%, -75%, -20%)
        if (a.growthRate !== b.growthRate) return a.growthRate - b.growthRate;
        if (b.compQuarterVolume !== a.compQuarterVolume) return b.compQuarterVolume - a.compQuarterVolume;
        return a.modelName.localeCompare(b.modelName);
      });
  }, [baseFilteredSummaries]);

  // Top KPI aggregate calculations
  const topStats = useMemo(() => {
    const totalActiveModels = modelSummaries.filter(m => m.baseQuarterVolume > 0).length;
    // Consistent with BCG and Trend tiers: genuine growth exceeding factory average qualifies as increasing.
    // Models with no prior PO are distinct emerging entries (in Question Marks) and not counted as increasing.
    const increasingModels = modelSummaries.filter(m => !m.isNoPriorPO && m.growthRate >= calculatedGrowthThreshold && (calculatedGrowthThreshold > 0 ? true : m.growthRate > 0) && m.baseQuarterVolume > 0);
    const decreasingModels = modelSummaries.filter(m => (m.growthRate <= -5 || m.trendDirection === 'inactive') && (m.baseQuarterVolume > 0 || m.compQuarterVolume > 0));
    const stableModels = modelSummaries.filter(m => !m.isNoPriorPO && m.growthRate > -5 && m.growthRate < calculatedGrowthThreshold && m.baseQuarterVolume > 0);
    const noPriorPOModels = modelSummaries.filter(m => m.isNoPriorPO);

    // Top gainer (strictly models with genuine historical comparison)
    const sortedByGrowth = [...increasingModels].sort((a, b) => b.growthRate - a.growthRate);
    const topGainer = sortedByGrowth[0] || null;

    // Largest drop
    const sortedByDecline = [...decreasingModels].sort((a, b) => a.growthRate - b.growthRate);
    const steepestDrop = sortedByDecline[0] || null;

    // Top volume leader
    const sortedByVol = [...modelSummaries].sort((a, b) => b.baseQuarterVolume - a.baseQuarterVolume);
    const topVolumeModel = sortedByVol[0] || null;

    // Overall factory growth rate
    let factoryGrowth = 0;
    if (totalCompVolume > 0) {
      factoryGrowth = Math.round(((totalBaseVolume - totalCompVolume) / totalCompVolume) * 1000) / 10;
    } else if (totalBaseVolume > 0) {
      factoryGrowth = 100;
    }

    // Quadrant counts (BCG)
    const starsCount = modelSummaries.filter(m => m.bcgQuadrant === 'star').length;
    const questionMarksCount = modelSummaries.filter(m => m.bcgQuadrant === 'question_mark').length;
    const cashCowsCount = modelSummaries.filter(m => m.bcgQuadrant === 'cash_cow').length;
    const dogsCount = modelSummaries.filter(m => m.bcgQuadrant === 'dog').length;

    return {
      totalActiveModels,
      increasingCount: increasingModels.length,
      decreasingCount: decreasingModels.length,
      stableCount: stableModels.length,
      noPriorPOCount: noPriorPOModels.length,
      increasingModels: sortedByGrowth,
      decreasingModels: sortedByDecline,
      topGainer,
      steepestDrop,
      topVolumeModel,
      factoryGrowth,
      starsCount,
      questionMarksCount,
      cashCowsCount,
      dogsCount
    };
  }, [modelSummaries, totalBaseVolume, totalCompVolume, calculatedGrowthThreshold]);

  const cfg = GRANULARITY_CONFIG[granularity];

  // Handle Export to Excel
  const handleExportTrendExcel = () => {
    const data = filteredSummaries.map(item => ({
      'Model Style': item.modelName,
      'Tags': item.tags.join(', ') || '-',
      'BCG Quadrant': item.bcgQuadrant.toUpperCase(),
      'Trend Direction': item.trendDirection.toUpperCase(),
      [`${basePeriodId} Volume (pcs)`]: item.baseQuarterVolume,
      [`${basePeriodId} PO Runs`]: item.baseQuarterRuns,
      [`${compPeriodId} Volume (pcs)`]: item.compQuarterVolume,
      [`${compPeriodId} PO Runs`]: item.compQuarterRuns,
      'Volume Change (pcs)': item.volumeDelta,
      [`${cfg.growthLabel} (%)`]: item.isNoPriorPO ? 'No Prior PO' : `${item.growthRate > 0 ? '+' : ''}${item.growthRate}%`,
      [`${cfg.singular} Share (%)`]: `${item.shareOfQuarter}%`,
      'Avg Batch Size': item.avgBatchSize,
      'Lines': item.lines.join(', ') || '-',
      'Customers': item.customers.join(', ') || '-'
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `${cfg.name} Order Trend`);
    XLSX.writeFile(wb, `ISA_Model_Order_Trend_${granularity}_${basePeriodId}_vs_${compPeriodId}.xlsx`);
  };

  const renderCardSparkline = (item: ModelQuarterSummary) => {
    const sp = getModelTrajectoryAndPoints(item, availablePeriods, basePeriodId);
    return (
      <div className="hidden sm:flex flex-col items-end shrink-0 mx-2 text-right">
        <MicroSparkline points={sp.points} trajectory={sp.trajectory} width={64} height={20} />
        <span className="text-[8px] font-mono text-slate-400 font-bold mt-0.5">
          {sp.trajectoryIcon} {sp.trajectoryLabel}
        </span>
      </div>
    );
  };

  const handleSelectSubmenu = (nextSubmenu: OrderTrendSubmenu) => {
    if (nextSubmenu === activeSubmenu) return;
    setSearchTerm('');
    setSelectedLineFilter('All');
    setSelectedQtyFilter('order_qty');
    setSelectedTagFilter('All');
    setQuadrantFilter('All');
    setTrendFilter('All');
    setDiagnosticFilter('all');
    setMigrationFilter('all');
    setShowMatrixFilters(false);
    setSortField('quadrant');
    setSortDir('asc');
    setGraphWindowMode('6p');
    setGraphMetricMode('volume');
    setGraphQuadrantFilter('all');
    setGraphSearch('');
    setGraphHiddenModels(new Set());
    setGraphHoveredModel(null);
    setGraphCompareModels(new Set());
    setGraphIsolateCompare(false);
    setGraphHoverPeriodIdx(null);
    setForecastLookback('6m');
    setForecastHorizon('1m');
    setForecastMethod('adaptive');
    setForecastTargetSnapMode('smart_half');
    setActiveSubmenu(nextSubmenu);
  };

  const handleInspectForecastModel = (fm: ModelDemandForecast) => {
    const existing = modelSummaries.find(
      m => m.modelName.toUpperCase() === fm.modelName.toUpperCase()
    );
    if (existing) {
      setSelectedModelDetail(existing);
      return;
    }
    const baseV = fm.lastMonthVolume;
    const compV = fm.prevMonthVolume;
    setSelectedModelDetail({
      modelName: fm.modelName,
      catalogueItem: fm.catalogueItem,
      tags: fm.tags,
      baseQuarterVolume: baseV,
      baseQuarterRuns: fm.windowMonths[fm.windowMonths.length - 1]?.runs || 0,
      compQuarterVolume: compV,
      compQuarterRuns: fm.windowMonths[fm.windowMonths.length - 2]?.runs || 0,
      volumeDelta: baseV - compV,
      growthRate: compV > 0 ? Math.round(((baseV - compV) / compV) * 1000) / 10 : 0,
      isNoPriorPO: compV === 0 && baseV > 0,
      trendDirection:
        fm.signal === 'rising'
          ? 'increasing'
          : fm.signal === 'cooling' || fm.signal === 'dormant'
            ? 'decreasing'
            : 'stable',
      shareOfQuarter: 0,
      bcgQuadrant:
        fm.signal === 'rising'
          ? 'star'
          : fm.signal === 'new_style'
            ? 'question_mark'
            : fm.signal === 'cooling' || fm.signal === 'dormant'
              ? 'dog'
              : 'cash_cow',
      avgBatchSize: fm.avgBatchSize,
      allQuartersVolume: fm.monthlyVolumesMap,
      lines: fm.lines,
      customers: fm.customers,
      orders: fm.windowOrders,
      baseOrders: [],
      compOrders: [],
      allHistoricalOrders: fm.allHistoricalOrders,
    });
  };

  const handleDownloadUnifiedGraphPng = async () => {
    if (!unifiedGraphRef.current || isExportingGraphPng) return;
    setIsExportingGraphPng(true);
    try {
      const dataUrl = await toPng(unifiedGraphRef.current, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        filter: (node) => {
          return !(node instanceof HTMLElement && node.classList.contains('no-export'));
        }
      });
      const link = document.createElement('a');
      link.download = `ISA_Unified_Model_Performance_${granularity}_${basePeriodId}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Failed to export unified graph PNG:', err);
    } finally {
      setIsExportingGraphPng(false);
    }
  };

  const activeAdvancedFilterCount =
    (searchTerm ? 1 : 0) +
    (selectedLineFilter !== 'All' ? 1 : 0) +
    (selectedBuyerFilter !== ALL_BUYERS_VALUE ? 1 : 0) +
    (selectedQtyFilter !== 'order_qty' ? 1 : 0) +
    (selectedTagFilter !== 'All' ? 1 : 0) +
    (trendFilter !== 'All' ? 1 : 0);

  const isForecastSubmenu = activeSubmenu === 'forecast' || activeSubmenu === 'fabric_est';
  const isComparisonSubmenu =
    activeSubmenu === 'matrix' || activeSubmenu === 'table' || activeSubmenu === 'migration';

  return (
    <div id="model-order-trend-matrix-root" className="space-y-4 animate-fade-in font-sans antialiased text-slate-800">
      {/* Compact Top Header Card: Title, Granularity, Period Comparison & Export */}
      <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-3 shadow-3xs space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-150 flex items-center justify-center text-indigo-600 shadow-3xs shrink-0">
              <Compass size={18} className="stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[15px] font-black text-slate-900 tracking-tight leading-snug whitespace-nowrap">
                  {activeSubmenu === 'fabric_est'
                    ? 'Forecast Fabric & Material Estimation'
                    : isForecastSubmenu
                      ? 'Order Demand Forecast & Capacity'
                      : `${cfg.name} Order Trend & BCG Matrix`}
                </h2>
                {!isForecastSubmenu &&
                  (archivedPeriodIds.has(basePeriodId) ||
                    (isComparisonSubmenu && archivedPeriodIds.has(compPeriodId))) && (
                    <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-black uppercase tracking-wider shrink-0">
                      <span>📁</span>
                      <span>Archived</span>
                    </span>
                  )}
              </div>
              <p className="text-[11px] text-slate-500 font-medium leading-snug mt-0.5 truncate">
                {activeSubmenu === 'fabric_est' ? (
                  <span>
                    Estimated fabric &amp; material purchasing quantities based on style-level demand forecasts
                  </span>
                ) : isForecastSubmenu ? (
                  <span>
                    Target-aligned demand prediction &amp; workday line capacity planner
                  </span>
                ) : isComparisonSubmenu ? (
                  <>
                    <span className="font-bold font-mono text-slate-600">
                      {basePeriodId} vs {compPeriodId} ({cfg.short})
                    </span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>{topStats.totalActiveModels} active styles</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>
                      {totalBaseVolume.toLocaleString()} pcs (
                      {topStats.factoryGrowth >= 0
                        ? `+${topStats.factoryGrowth}%`
                        : `${topStats.factoryGrowth}%`}{' '}
                      vs prior)
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-bold font-mono text-slate-600">
                      {basePeriodId} ({cfg.name})
                    </span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>{topStats.totalActiveModels} active styles</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>{totalBaseVolume.toLocaleString()} pcs</span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Granularity Switcher, Period Selectors, Report & Export */}
          {!isForecastSubmenu && (
            <div className="flex items-center flex-wrap lg:flex-nowrap justify-start lg:justify-end gap-1.5 shrink-0">
              {/* Period Granularity Selector: Monthly, Quarterly, Annual */}
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/90 shadow-3xs shrink-0">
                {(['monthly', 'quarterly', 'annual'] as const).map(g => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => handleGranularityChange(g)}
                    className={`flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize transition-all cursor-pointer whitespace-nowrap ${
                      granularity === g
                        ? 'bg-white text-slate-900 shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {g === 'monthly' && <Calendar size={11} className="stroke-[2.5]" />}
                    {g === 'quarterly' && <TrendingUp size={11} className="stroke-[2.5]" />}
                    {g === 'annual' && <Layers size={11} className="stroke-[2.5]" />}
                    <span>{g}</span>
                  </button>
                ))}
              </div>

              {/* Period Selector (Base Period + optional Comparison Period for Matrix/Table/Migration) */}
              <div className="inline-flex items-center bg-white border border-slate-200/90 rounded-xl px-2.5 py-1 text-[11px] shadow-3xs shrink-0">
                <span className="text-[10px] font-bold uppercase text-slate-400 mr-1.5 whitespace-nowrap hidden 2xl:inline">
                  {cfg.selectorLabel}:
                </span>
                <select
                  value={basePeriodId}
                  onChange={(e) => handleSelectBasePeriod(e.target.value)}
                  className="bg-transparent text-[11px] font-bold text-slate-800 outline-hidden cursor-pointer"
                >
                  {archivedPeriodIds.size > 0 ? (
                    <>
                      <optgroup label="Live / Active Periods">
                        {availablePeriods.filter(p => !archivedPeriodIds.has(p.periodId)).map(p => (
                          <option key={p.periodId} value={p.periodId}>
                            {p.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="📁 Archived Historical Periods">
                        {availablePeriods.filter(p => archivedPeriodIds.has(p.periodId)).map(p => (
                          <option key={p.periodId} value={p.periodId}>
                            📁 {p.label} (Archived)
                          </option>
                        ))}
                      </optgroup>
                    </>
                  ) : (
                    availablePeriods.map(p => (
                      <option key={p.periodId} value={p.periodId}>
                        {p.label}
                      </option>
                    ))
                  )}
                </select>

                {isComparisonSubmenu && (
                  <>
                    <span className="text-[10px] font-extrabold text-slate-400 mx-1.5 uppercase">vs</span>
                    <select
                      value={compPeriodId}
                      onChange={(e) => setCompPeriodId(e.target.value)}
                      className="bg-transparent text-[11px] font-bold text-slate-800 outline-hidden cursor-pointer"
                    >
                      {archivedPeriodIds.size > 0 ? (
                        <>
                          <optgroup label="Live / Active Periods">
                            {availablePeriods.filter(p => !archivedPeriodIds.has(p.periodId)).map(p => (
                              <option key={p.periodId} value={p.periodId}>
                                {p.label}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="📁 Archived Historical Periods">
                            {availablePeriods.filter(p => archivedPeriodIds.has(p.periodId)).map(p => (
                              <option key={p.periodId} value={p.periodId}>
                                📁 {p.label} (Archived)
                              </option>
                            ))}
                          </optgroup>
                        </>
                      ) : (
                        availablePeriods.map(p => (
                          <option key={p.periodId} value={p.periodId}>
                            {p.label}
                          </option>
                        ))
                      )}
                    </select>
                  </>
                )}
              </div>

              {/* 16:9 Stylized Report Button */}
              <button
                type="button"
                id="btn-open-16-9-trend-report"
                onClick={() => setIsReportModalOpen(true)}
                className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-700 shadow-3xs transition-all cursor-pointer whitespace-nowrap shrink-0"
                title="Open 16:9 Widescreen Landscape Presentation & Export"
              >
                <Sparkles size={12} className="text-amber-400 stroke-[2.5]" />
                <span>16:9 Report</span>
              </button>

              {/* Export Dropdown with 16:9 PDF, 16:9 Image, and Excel */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  id="btn-export-trend-dropdown"
                  onClick={() => setShowExportMenu(prev => !prev)}
                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-white hover:bg-slate-50 border border-slate-200/90 text-slate-700 shadow-3xs transition-all cursor-pointer whitespace-nowrap"
                  title={`Export ${cfg.name} Trend Matrix (PDF, Image, Excel)`}
                >
                  <Download size={12} className="text-indigo-600 stroke-[2.5]" />
                  <span>Export</span>
                  <ChevronRight size={11} className={`stroke-[2.5] transition-transform ${showExportMenu ? 'rotate-90' : ''}`} />
                </button>

                {showExportMenu && (
                  <div 
                    className="absolute right-0 top-full mt-1.5 w-64 bg-white rounded-2xl border border-slate-200 shadow-2xl p-1.5 z-40 flex flex-col space-y-1 animate-in fade-in zoom-in-95 duration-100"
                    onClick={() => setShowExportMenu(false)}
                  >
                    <button
                      type="button"
                      onClick={() => setIsReportModalOpen(true)}
                      className="w-full flex items-center space-x-2.5 px-3 py-2 text-left text-xs font-extrabold text-slate-800 hover:bg-indigo-50 hover:text-indigo-900 rounded-xl transition-colors cursor-pointer"
                    >
                      <FileText size={14} className="text-indigo-600 shrink-0 stroke-[2.5]" />
                      <div>
                        <span className="block font-black">16:9 Landscape PDF</span>
                        <span className="block text-[10px] text-slate-450 font-normal">Presentation slide document</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsReportModalOpen(true)}
                      className="w-full flex items-center space-x-2.5 px-3 py-2 text-left text-xs font-extrabold text-slate-800 hover:bg-amber-50 hover:text-amber-900 rounded-xl transition-colors cursor-pointer"
                    >
                      <ImageIcon size={14} className="text-amber-500 shrink-0 stroke-[2.5]" />
                      <div>
                        <span className="block font-black">16:9 Landscape Image (PNG)</span>
                        <span className="block text-[10px] text-slate-450 font-normal">High-resolution slide graphic</span>
                      </div>
                    </button>

                    <div className="border-t border-slate-100 my-1"></div>

                    <button
                      type="button"
                      onClick={handleExportTrendExcel}
                      className="w-full flex items-center space-x-2.5 px-3 py-2 text-left text-xs font-extrabold text-slate-800 hover:bg-emerald-50 hover:text-emerald-900 rounded-xl transition-colors cursor-pointer"
                    >
                      <FileSpreadsheet size={14} className="text-emerald-600 shrink-0 stroke-[2.5]" />
                      <div>
                        <span className="block font-black">Excel Workbook</span>
                        <span className="block text-[10px] text-slate-450 font-normal">Raw matrix data (.xlsx)</span>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Clean 5-Submenu Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-slate-100">
          <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80 shadow-3xs overflow-x-auto max-w-full">
            <button
              id="trend-subtab-matrix"
              type="button"
              onClick={() => handleSelectSubmenu('matrix')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap select-none ${
                activeSubmenu === 'matrix'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-white/40'
              }`}
            >
              <Layers size={13} className="stroke-[2.5] text-indigo-600" />
              <span>BCG Matrix</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-mono font-bold ${
                activeSubmenu === 'matrix' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-200/70 text-slate-600'
              }`}>
                {filteredSummaries.length}
              </span>
            </button>

            <button
              id="trend-subtab-table"
              type="button"
              onClick={() => handleSelectSubmenu('table')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap select-none ${
                activeSubmenu === 'table'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-white/40'
              }`}
            >
              <BarChart3 size={13} className="stroke-[2.5] text-emerald-600" />
              <span>Trend Table</span>
            </button>

            <button
              id="trend-subtab-graph"
              type="button"
              onClick={() => handleSelectSubmenu('graph')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap select-none ${
                activeSubmenu === 'graph'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-white/40'
              }`}
            >
              <TrendingUp size={13} className="stroke-[2.5] text-rose-600" />
              <span>Unified Graph</span>
            </button>

            <button
              id="trend-subtab-health"
              type="button"
              onClick={() => handleSelectSubmenu('health')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap select-none ${
                activeSubmenu === 'health'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-white/40'
              }`}
            >
              <Activity size={13} className="stroke-[2.5] text-amber-600" />
              <span>Health &amp; Risk</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                portfolioHealth.healthScore === 'resilient'
                  ? 'bg-emerald-50 text-emerald-700'
                  : portfolioHealth.healthScore === 'moderate'
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-rose-50 text-rose-700'
              }`}>
                {portfolioHealth.concentrationTier}
              </span>
            </button>

            <button
              id="trend-subtab-migration"
              type="button"
              onClick={() => handleSelectSubmenu('migration')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap select-none ${
                activeSubmenu === 'migration'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-white/40'
              }`}
            >
              <ArrowRightLeft size={13} className="stroke-[2.5] text-sky-600" />
              <span>Migration</span>
            </button>

            <button
              id="trend-subtab-forecast"
              type="button"
              onClick={() => handleSelectSubmenu('forecast')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap select-none ${
                activeSubmenu === 'forecast'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-white/40'
              }`}
            >
              <LineChart size={13} className="stroke-[2.5] text-indigo-600" />
              <span>Forecast</span>
            </button>

            <button
              id="trend-subtab-fabric"
              type="button"
              onClick={() => handleSelectSubmenu('fabric_est')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap select-none ${
                activeSubmenu === 'fabric_est'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-white/40'
              }`}
            >
              <ScrollText size={13} className="stroke-[2.5] text-purple-600" />
              <span>Fabric Est.</span>
            </button>
          </div>

          <div className="hidden xl:flex items-center text-[11px] text-slate-400 font-semibold">
            {activeSubmenu === 'matrix' && '2×2 Pure Growth BCG portfolio quadrant map'}
            {activeSubmenu === 'table' && 'Style-by-style velocity ranking with 6-period micro-sparklines'}
            {activeSubmenu === 'graph' && 'All model trajectories compared together on one unified chart'}
            {activeSubmenu === 'health' && 'Executive KPIs, concentration risk, and SKU long-tail diagnostics'}
            {activeSubmenu === 'migration' && 'Cross-period quadrant shifts and lifecycle transition ledger'}
            {activeSubmenu === 'forecast' && 'Historical 3M / 6M / 12M demand prediction, trend slope & confidence range'}
            {activeSubmenu === 'fabric_est' && 'Consolidated fabric purchasing estimation derived from demand forecasts'}
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SUBMENU 1: BCG MATRIX CONTROLS (2x2 Board - Pure Growth)               */}
      {/* ===================================================================== */}
      {activeSubmenu === 'matrix' && (
        <div className="space-y-3">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-3xs space-y-2.5">
            {/* Row 1: Quadrant Category Chips & Filters Toggle & Rules */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center flex-wrap gap-1.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-1 shrink-0 select-none">
                  Quadrant:
                </span>
                <button
                  type="button"
                  onClick={() => setQuadrantFilter('All')}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap border ${
                    quadrantFilter === 'All'
                      ? 'bg-slate-900 text-white border-slate-900 shadow-3xs'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  All ({baseFilteredSummaries.length})
                </button>

                <button
                  type="button"
                  onClick={() => setQuadrantFilter(prev => prev === 'star' ? 'All' : 'star')}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 border ${
                    quadrantFilter === 'star'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-3xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40'
                  }`}
                >
                  <span>⭐</span>
                  <span>Stars</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${quadrantFilter === 'star' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                    {sortedStars.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setQuadrantFilter(prev => prev === 'question_mark' ? 'All' : 'question_mark')}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 border ${
                    quadrantFilter === 'question_mark'
                      ? 'bg-sky-600 text-white border-sky-600 shadow-3xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-sky-300 hover:bg-sky-50/40'
                  }`}
                >
                  <span>❓</span>
                  <span>Question Marks</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${quadrantFilter === 'question_mark' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                    {sortedQuestionMarks.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setQuadrantFilter(prev => prev === 'cash_cow' ? 'All' : 'cash_cow')}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 border ${
                    quadrantFilter === 'cash_cow'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-3xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-amber-300 hover:bg-amber-50/40'
                  }`}
                >
                  <span>🐄</span>
                  <span>Cash Cows</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${quadrantFilter === 'cash_cow' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                    {sortedCashCows.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setQuadrantFilter(prev => prev === 'dog' ? 'All' : 'dog')}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 border ${
                    quadrantFilter === 'dog'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-3xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300 hover:bg-rose-50/40'
                  }`}
                >
                  <span>🐕</span>
                  <span>Dogs</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${quadrantFilter === 'dog' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                    {sortedDogs.length}
                  </span>
                </button>

                {diagnosticFilter !== 'all' && (
                  <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-bold">
                    <span>🔬 Drill:</span>
                    <span className="font-extrabold font-mono">
                      {diagnosticFilter === 'top3' && `Top 3 (${portfolioHealth.top3SharePct}%)`}
                      {diagnosticFilter === 'top5' && `Top 5 (${portfolioHealth.top5SharePct}%)`}
                      {diagnosticFilter === 'sku_drag' && `SKU Drag (${portfolioHealth.skuDragCount})`}
                      {diagnosticFilter === 'growth_engines' && `Growth Engines (${portfolioHealth.growthEngineSharePct}%)`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDiagnosticFilter('all')}
                      className="p-0.5 hover:bg-indigo-200 rounded-md transition-colors cursor-pointer text-indigo-600"
                      title="Clear drill filter"
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}

                {migrationFilter !== 'all' && (
                  <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-xl bg-purple-50 border border-purple-200 text-purple-800 text-xs font-bold">
                    <span>🔄 Migration:</span>
                    <span className="font-extrabold font-mono">
                      {migrationFilter.replace('_', ' ').toUpperCase()}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMigrationFilter('all')}
                      className="p-0.5 hover:bg-purple-200 rounded-md transition-colors cursor-pointer text-purple-600"
                      title="Clear migration filter"
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/* Collapsible Filters Toggle */}
                <button
                  type="button"
                  onClick={() => setShowMatrixFilters(prev => !prev)}
                  className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer whitespace-nowrap ${
                    showMatrixFilters || activeAdvancedFilterCount > 0
                      ? 'bg-indigo-50 text-indigo-800 border-indigo-200 shadow-3xs'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  <Filter size={13} className="stroke-[2.5]" />
                  <span>Filters</span>
                  {activeAdvancedFilterCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[10px] font-black">
                      {activeAdvancedFilterCount}
                    </span>
                  )}
                </button>

                {/* Categorization Criteria Button */}
                <button
                  type="button"
                  id="btn-matrix-explanation-filter"
                  onClick={() => setIsExplanationOpen(true)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-50 hover:bg-indigo-50/70 border border-slate-200 hover:border-indigo-300 rounded-xl text-xs font-bold text-slate-700 hover:text-indigo-900 transition-all cursor-pointer shadow-3xs whitespace-nowrap"
                  title="Click to view Pure Growth BCG categorization criteria guide"
                >
                  <HelpCircle size={13} className="text-indigo-600 stroke-[2.5] shrink-0" />
                  <span>Rules &amp; Thresholds</span>
                </button>
              </div>
            </div>

            {/* Expandable Advanced Search & Filter Strip */}
            {(showMatrixFilters || activeAdvancedFilterCount > 0) && (
              <div className="flex items-center flex-wrap gap-2 pt-2.5 border-t border-slate-100">
                <div className="relative flex-1 min-w-[180px]">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search style or customer..."
                    className="w-full pl-8 pr-7 py-1.5 bg-slate-50/80 hover:bg-white focus:bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 outline-hidden transition-all"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5 text-xs">
                  <span className="text-[10px] font-black uppercase text-slate-400 px-2 select-none">Basis:</span>
                  {[
                    { id: 'order_qty', label: 'Order Qty' },
                    { id: 'fg_delivered', label: 'Delivered Qty' }
                  ].map(st => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSelectedQtyFilter(st.id as 'order_qty' | 'fg_delivered')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        selectedQtyFilter === st.id
                          ? (st.id === 'fg_delivered' ? 'bg-emerald-600 text-white shadow-3xs' : 'bg-indigo-600 text-white shadow-3xs')
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5 text-xs">
                  <span className="text-[10px] font-black uppercase text-slate-400 px-2 select-none">Line:</span>
                  {(['All', 'Line 1', 'Line 2', 'Line 3'] as const).map(ln => (
                    <button
                      key={ln}
                      type="button"
                      onClick={() => setSelectedLineFilter(ln)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        selectedLineFilter === ln ? 'bg-slate-900 text-white shadow-3xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {ln}
                    </button>
                  ))}
                </div>

                <div className={`inline-flex items-center border rounded-xl px-2.5 py-1 text-xs ${
                  selectedBuyerFilter !== ALL_BUYERS_VALUE
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}>
                  <span className="text-[10px] font-black uppercase text-slate-400 mr-1.5 select-none">Buyer:</span>
                  <select
                    value={selectedBuyerFilter}
                    onChange={(e) => setSelectedBuyerFilter(e.target.value)}
                    className="bg-transparent text-xs font-bold outline-hidden cursor-pointer max-w-[145px]"
                    title="Filter by buyer"
                  >
                    <option value={ALL_BUYERS_VALUE}>All Buyers</option>
                    {buyerOptions.buyers.map(b => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                    {buyerOptions.includeNoBuyer && <option value={NO_BUYER_VALUE}>(No Buyer)</option>}
                  </select>
                </div>

                <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs">
                  <span className="text-[10px] font-black uppercase text-slate-400 mr-1.5 select-none">Trend:</span>
                  <select
                    value={trendFilter}
                    onChange={(e) => setTrendFilter(e.target.value)}
                    className="bg-transparent text-xs font-bold text-slate-800 outline-hidden cursor-pointer"
                  >
                    <option value="All">All Trends</option>
                    <option value="increasing">📈 Increasing (+)</option>
                    <option value="decreasing">📉 Decreasing (-)</option>
                    <option value="surging">🚀 Surging (+50%+)</option>
                    <option value="stable">⚖️ Stable (-5% to +5%)</option>
                    <option value="new_entry">🆕 New / No Prior PO</option>
                  </select>
                </div>

                {availableTags.length > 0 && (
                  <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs">
                    <span className="text-[10px] font-black uppercase text-slate-400 mr-1.5 select-none">Tag:</span>
                    <select
                      value={selectedTagFilter}
                      onChange={(e) => setSelectedTagFilter(e.target.value)}
                      className="bg-transparent text-xs font-bold text-slate-800 outline-hidden cursor-pointer"
                    >
                      <option value="All">All Tags</option>
                      {availableTags.map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                )}

                {(activeAdvancedFilterCount > 0 || quadrantFilter !== 'All') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setSelectedLineFilter('All');
                      setSelectedQtyFilter('order_qty');
                      setSelectedTagFilter('All');
                      setTrendFilter('All');
                      setQuadrantFilter('All');
                      setDiagnosticFilter('all');
                      setMigrationFilter('all');
                    }}
                    className="inline-flex items-center space-x-1 text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1 rounded-xl transition-all cursor-pointer"
                  >
                    <RefreshCw size={11} className="stroke-[2.5]" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Concise Contextual Guidance Strip */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-indigo-50/70 border border-indigo-100 rounded-xl px-4 py-2 text-xs text-slate-600 shadow-3xs">
            <div className="flex items-center space-x-2 min-w-0">
              <Info size={14} className="text-indigo-600 shrink-0 stroke-[2.2]" />
              <div className="text-xs text-slate-700 font-medium truncate">
                <strong className="text-indigo-950 font-bold">BCG Pure Growth (2×2):</strong>{' '}
                <span className="font-bold text-emerald-700">Stars (&gt;0%)</span> ·{' '}
                <span className="font-bold text-sky-700">Question Marks (New / No Prior PO)</span> ·{' '}
                <span className="font-bold text-amber-700">Cash Cows (-5% to 0%)</span> ·{' '}
                <span className="font-bold text-rose-700">Dogs (&lt;-5%)</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsExplanationOpen(true)}
              className="inline-flex items-center space-x-1 text-xs font-bold text-indigo-700 hover:text-indigo-900 shrink-0 cursor-pointer hover:underline"
            >
              <span>Detailed Guide</span>
              <span aria-hidden="true">&rarr;</span>
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUBMENU 2: TREND TABLE FILTER BAR                                     */}
      {/* ===================================================================== */}
      {activeSubmenu === 'table' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-3xs flex items-center flex-wrap gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search style or customer..."
              className="w-full pl-8.5 pr-8 py-1.5 bg-slate-50/80 hover:bg-white focus:bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 outline-hidden transition-all"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5 text-xs">
            <span className="text-[10px] font-black uppercase text-slate-400 px-2 select-none">Basis:</span>
            {[
              { id: 'order_qty', label: 'Order Qty' },
              { id: 'fg_delivered', label: 'Delivered Qty' }
            ].map(st => (
              <button
                key={st.id}
                type="button"
                onClick={() => setSelectedQtyFilter(st.id as 'order_qty' | 'fg_delivered')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  selectedQtyFilter === st.id
                    ? (st.id === 'fg_delivered' ? 'bg-emerald-600 text-white shadow-3xs' : 'bg-indigo-600 text-white shadow-3xs')
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5 text-xs">
            <span className="text-[10px] font-black uppercase text-slate-400 px-2 select-none">Line:</span>
            {(['All', 'Line 1', 'Line 2', 'Line 3'] as const).map(ln => (
              <button
                key={ln}
                type="button"
                onClick={() => setSelectedLineFilter(ln)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  selectedLineFilter === ln ? 'bg-slate-900 text-white shadow-3xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ln}
              </button>
            ))}
          </div>

          <div className={`inline-flex items-center border rounded-xl px-2.5 py-1 text-xs ${
            selectedBuyerFilter !== ALL_BUYERS_VALUE
              ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}>
            <span className="text-[10px] font-black uppercase text-slate-400 mr-1.5 select-none">Buyer:</span>
            <select
              value={selectedBuyerFilter}
              onChange={(e) => setSelectedBuyerFilter(e.target.value)}
              className="bg-transparent text-xs font-bold outline-hidden cursor-pointer max-w-[145px]"
              title="Filter by buyer"
            >
              <option value={ALL_BUYERS_VALUE}>All Buyers</option>
              {buyerOptions.buyers.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
              {buyerOptions.includeNoBuyer && <option value={NO_BUYER_VALUE}>(No Buyer)</option>}
            </select>
          </div>

          <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs">
            <span className="text-[10px] font-black uppercase text-slate-400 mr-1.5 select-none">Trend:</span>
            <select
              value={trendFilter}
              onChange={(e) => setTrendFilter(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 outline-hidden cursor-pointer"
            >
              <option value="All">All Trends</option>
              <option value="increasing">📈 Increasing (+)</option>
              <option value="decreasing">📉 Decreasing (-)</option>
              <option value="surging">🚀 Surging (+50%+)</option>
              <option value="stable">⚖️ Stable (-5% to +5%)</option>
              <option value="new_entry">🆕 New / No Prior PO</option>
            </select>
          </div>

          {availableTags.length > 0 && (
            <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs">
              <span className="text-[10px] font-black uppercase text-slate-400 mr-1.5 select-none">Tag:</span>
              <select
                value={selectedTagFilter}
                onChange={(e) => setSelectedTagFilter(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 outline-hidden cursor-pointer"
              >
                <option value="All">All Tags</option>
                {availableTags.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          )}

          {(activeAdvancedFilterCount > 0 || quadrantFilter !== 'All' || diagnosticFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSelectedLineFilter('All');
                setSelectedQtyFilter('order_qty');
                setSelectedTagFilter('All');
                setTrendFilter('All');
                setQuadrantFilter('All');
                setDiagnosticFilter('all');
                setMigrationFilter('all');
              }}
              className="inline-flex items-center space-x-1 text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-3 py-1.5 rounded-xl transition-all cursor-pointer whitespace-nowrap"
            >
              <RefreshCw size={11} className="stroke-[2.5]" />
              <span>Reset</span>
            </button>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUBMENU 3: HEALTH & RISK DIAGNOSTICS VIEW                             */}
      {/* ===================================================================== */}
      {activeSubmenu === 'health' && (
        <div className="space-y-4">
          {/* Top 4 KPI Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Card 1: Increasing Styles (BCG) - Clickable */}
            <button
              type="button"
              onClick={() => {
                setTrendDetailsModal('increasing');
                setTrendSearchTerm('');
              }}
              className="bg-white hover:bg-emerald-50/50 border border-slate-200/90 hover:border-emerald-300 rounded-2xl p-4 shadow-3xs hover:shadow-xs transition-all cursor-pointer group text-left"
              title="Click to view all increasing models and % growth breakdown"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 group-hover:text-emerald-900">
                  Increasing Models
                </span>
                <span className="p-1.5 bg-emerald-100 text-emerald-700 rounded-lg group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                  <TrendingUp size={13} className="stroke-[2.5]" />
                </span>
              </div>
              <div className="flex items-baseline space-x-1.5 mt-2">
                <span className="text-2xl font-black text-slate-900 font-mono">{topStats.increasingCount}</span>
                <span className="text-xs font-bold text-slate-400">/ {topStats.totalActiveModels} active styles</span>
              </div>
              <p className="text-[11px] text-emerald-700 font-semibold truncate mt-1">
                {topStats.topGainer ? `Top: ${topStats.topGainer.modelName} (+${topStats.topGainer.growthRate}%)` : 'No growing models'}
              </p>
            </button>

            {/* Card 2: Decreasing Styles (BCG) - Clickable */}
            <button
              type="button"
              onClick={() => {
                setTrendDetailsModal('decreasing');
                setTrendSearchTerm('');
              }}
              className="bg-white hover:bg-rose-50/50 border border-slate-200/90 hover:border-rose-300 rounded-2xl p-4 shadow-3xs hover:shadow-xs transition-all cursor-pointer group text-left"
              title="Click to view all decreasing models and % drop breakdown"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 group-hover:text-rose-900">
                  Decreasing Models
                </span>
                <span className="p-1.5 bg-rose-100 text-rose-700 rounded-lg group-hover:bg-rose-600 group-hover:text-white transition-colors">
                  <TrendingDown size={13} className="stroke-[2.5]" />
                </span>
              </div>
              <div className="flex items-baseline space-x-1.5 mt-2">
                <span className="text-2xl font-black text-slate-900 font-mono">{topStats.decreasingCount}</span>
                <span className="text-xs font-bold text-slate-400">declining styles</span>
              </div>
              <p className="text-[11px] text-rose-700 font-semibold truncate mt-1">
                {topStats.steepestDrop ? `Drop: ${topStats.steepestDrop.modelName} (${topStats.steepestDrop.growthRate}%)` : 'No declining models'}
              </p>
            </button>

            {/* Card 3: Factory Output */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-3xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                  {basePeriodId} {selectedQtyFilter === 'fg_delivered' ? 'FG Delivered Qty' : 'Total Order Qty'}
                </span>
                <span className={`p-1.5 rounded-lg ${selectedQtyFilter === 'fg_delivered' ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-100 text-indigo-700'}`}>
                  <Package size={13} className="stroke-[2.5]" />
                </span>
              </div>
              <div className="flex items-baseline space-x-1.5 mt-2">
                <span className="text-2xl font-black text-slate-900 font-mono">{totalBaseVolume.toLocaleString()}</span>
                <span className="text-xs font-bold text-slate-400">pcs</span>
              </div>
              <div className="flex items-center space-x-1.5 mt-1 text-[11px] font-bold">
                <span className={topStats.factoryGrowth >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                  {topStats.factoryGrowth >= 0 ? `+${topStats.factoryGrowth}%` : `${topStats.factoryGrowth}%`}
                </span>
                <span className="text-slate-400">vs prior ({totalCompVolume.toLocaleString()} pcs)</span>
              </div>
            </div>

            {/* Card 4: Volume Leader */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-3xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">{cfg.singular} Volume Leader</span>
                <span className="p-1.5 bg-purple-100 text-purple-700 rounded-lg">
                  <Star size={13} className="stroke-[2.5]" />
                </span>
              </div>
              <div className="flex items-baseline space-x-1.5 mt-2">
                <span className="text-xl font-black text-slate-900 truncate">
                  {topStats.topVolumeModel ? topStats.topVolumeModel.modelName : '--'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-semibold mt-1">
                {topStats.topVolumeModel ? `${topStats.topVolumeModel.baseQuarterVolume.toLocaleString()} pcs (${topStats.topVolumeModel.shareOfQuarter}% share)` : 'No order data'}
              </p>
            </div>
          </div>

          {/* Portfolio Health & Concentration Risk Diagnostics Card */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-3xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div className="flex items-start sm:items-center space-x-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold shadow-3xs shrink-0 ${
                  portfolioHealth.healthScore === 'resilient' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                  portfolioHealth.healthScore === 'moderate' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                  'bg-rose-50 text-rose-700 border border-rose-200'
                }`}>
                  <Activity size={18} className="stroke-[2.5]" />
                </div>
                <div>
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    <h3 className="text-sm font-black text-slate-900">
                      Portfolio Health &amp; Concentration Risk Diagnostics
                    </h3>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border shadow-3xs ${
                      portfolioHealth.healthScore === 'resilient' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                      portfolioHealth.healthScore === 'moderate' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                      'bg-rose-50 text-rose-800 border-rose-200'
                    }`}>
                      {portfolioHealth.healthVerdict}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-medium mt-0.5 max-w-3xl">
                    {portfolioHealth.diagnosticRecommendation}
                  </p>
                </div>
              </div>

              {/* Quick Drill Filter buttons */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">Cohort Drill:</span>
                <button
                  type="button"
                  onClick={() => setDiagnosticFilter(prev => prev === 'top3' ? 'all' : 'top3')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all border cursor-pointer ${
                    diagnosticFilter === 'top3'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-3xs'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  Top 3 ({portfolioHealth.top3SharePct}%)
                </button>
                <button
                  type="button"
                  onClick={() => setDiagnosticFilter(prev => prev === 'top5' ? 'all' : 'top5')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all border cursor-pointer ${
                    diagnosticFilter === 'top5'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-3xs'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  Top 5 ({portfolioHealth.top5SharePct}%)
                </button>
                <button
                  type="button"
                  onClick={() => setDiagnosticFilter(prev => prev === 'sku_drag' ? 'all' : 'sku_drag')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all border cursor-pointer ${
                    diagnosticFilter === 'sku_drag'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-3xs'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  SKU Drag ({portfolioHealth.skuDragCount})
                </button>
                <button
                  type="button"
                  onClick={() => setDiagnosticFilter(prev => prev === 'growth_engines' ? 'all' : 'growth_engines')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all border cursor-pointer ${
                    diagnosticFilter === 'growth_engines'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-3xs'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  Growth Engines ({portfolioHealth.growthEngineSharePct}%)
                </button>
                {diagnosticFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setDiagnosticFilter('all')}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer"
                  >
                    Show All
                  </button>
                )}
              </div>
            </div>

            {/* 3 Pillars Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Pillar 1: Model Volume Concentration */}
              <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Volume Concentration</span>
                  <span className={`px-2 py-0.5 rounded text-[9px] font-black border ${
                    portfolioHealth.concentrationTier === 'High' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                    portfolioHealth.concentrationTier === 'Moderate' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                    'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}>
                    {portfolioHealth.concentrationTier} ({portfolioHealth.top3SharePct}% in Top 3)
                  </span>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-600 font-medium truncate max-w-[150px]">
                      #1 {portfolioHealth.top1Model?.modelName || 'N/A'}:
                    </span>
                    <span className="font-black text-slate-900">{portfolioHealth.top1SharePct}%</span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-600 font-medium">Top 3 Models Total:</span>
                    <span className="font-black text-slate-900">
                      {portfolioHealth.top3SharePct}% <span className="text-[10px] text-slate-400 font-normal font-sans">({portfolioHealth.top3Volume.toLocaleString()} pcs)</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-600 font-medium">Top 5 Models Total:</span>
                    <span className="font-black text-slate-900">
                      {portfolioHealth.top5SharePct}% <span className="text-[10px] text-slate-400 font-normal font-sans">({portfolioHealth.top5Volume.toLocaleString()} pcs)</span>
                    </span>
                  </div>

                  <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden flex mt-2">
                    <div style={{ width: `${portfolioHealth.top1SharePct}%` }} className="bg-indigo-600 h-full" />
                    <div style={{ width: `${Math.max(0, portfolioHealth.top3SharePct - portfolioHealth.top1SharePct)}%` }} className="bg-indigo-400 h-full" />
                    <div style={{ width: `${Math.max(0, portfolioHealth.top5SharePct - portfolioHealth.top3SharePct)}%` }} className="bg-indigo-200 h-full" />
                  </div>
                  <div className="flex items-center justify-between text-[9px] text-slate-400 font-medium">
                    <span>Top 1 ({portfolioHealth.top1SharePct}%)</span>
                    <span>Top 3 ({portfolioHealth.top3SharePct}%)</span>
                    <span>Remaining ({Math.max(0, 100 - portfolioHealth.top5SharePct).toFixed(1)}%)</span>
                  </div>
                </div>
              </div>

              {/* Pillar 2: SKU Long-Tail Drag Ratio */}
              <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">SKU Long-Tail Drag</span>
                  <span className="px-2 py-0.5 rounded text-[9px] font-black bg-slate-200 text-slate-700">
                    Threshold &lt; 2% Vol
                  </span>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-baseline space-x-2">
                    <span className="text-xl font-black text-slate-900 font-mono">{portfolioHealth.skuDragCount}</span>
                    <span className="text-xs font-bold text-slate-500">
                      styles ({portfolioHealth.skuDragPct}% of active catalog)
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 font-mono">
                    Total Volume: <strong className="text-slate-900">{portfolioHealth.skuDragVolume.toLocaleString()} pcs</strong> ({portfolioHealth.skuDragSharePct}% of factory output)
                  </div>
                  <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden flex mt-2">
                    <div style={{ width: `${Math.min(100, portfolioHealth.skuDragSharePct * 3)}%` }} className="bg-amber-500 h-full" />
                  </div>
                  <p className="text-[10px] text-slate-400 font-medium leading-tight">
                    {portfolioHealth.skuDragCount > 0 
                      ? 'Low-volume styles increase setup overhead & sewing line changeover friction.'
                      : 'Clean catalog discipline with zero low-yield tail SKUs.'}
                  </p>
                </div>
              </div>

              {/* Pillar 3: Pipeline Growth Vitality */}
              <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Pipeline Growth Vitality</span>
                  <span className="px-2 py-0.5 rounded text-[9px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
                    {portfolioHealth.growthEngineSharePct}% Growth Engine
                  </span>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-emerald-700 font-bold">⭐ Stars &amp; ❓ Emerging:</span>
                    <span className="font-mono font-black text-slate-900">
                      {portfolioHealth.growthEngineSharePct}% <span className="text-[10px] text-slate-400 font-normal">({portfolioHealth.growthEngineVolume.toLocaleString()} pcs)</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-amber-700 font-bold">🐄 Cash Cows (Mature):</span>
                    <span className="font-mono font-black text-slate-900">
                      {portfolioHealth.cashCowSharePct}% <span className="text-[10px] text-slate-400 font-normal">({portfolioHealth.cashCowVolume.toLocaleString()} pcs)</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-rose-700 font-bold">🐕 Dogs (Declining):</span>
                    <span className="font-mono font-black text-slate-900">
                      {portfolioHealth.dogSharePct}% <span className="text-[10px] text-slate-400 font-normal">({portfolioHealth.dogVolume.toLocaleString()} pcs)</span>
                    </span>
                  </div>

                  <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden flex mt-2">
                    <div style={{ width: `${portfolioHealth.growthEngineSharePct}%` }} className="bg-emerald-500 h-full" />
                    <div style={{ width: `${portfolioHealth.cashCowSharePct}%` }} className="bg-amber-400 h-full" />
                    <div style={{ width: `${portfolioHealth.dogSharePct}%` }} className="bg-rose-400 h-full" />
                  </div>
                  <div className="flex items-center justify-between text-[9px] text-slate-400 font-medium">
                    <span className="text-emerald-600 font-bold">Growth ({portfolioHealth.growthEngineSharePct}%)</span>
                    <span className="text-amber-600 font-bold">Mature ({portfolioHealth.cashCowSharePct}%)</span>
                    <span className="text-rose-600 font-bold">Declining ({portfolioHealth.dogSharePct}%)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Cohort Drill Style Breakdown Table */}
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-3xs">
            <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-black text-slate-900">
                  {diagnosticFilter === 'top3' ? 'Top 3 Concentration Styles' :
                   diagnosticFilter === 'top5' ? 'Top 5 Concentration Styles' :
                   diagnosticFilter === 'sku_drag' ? 'Long-Tail Drag Styles (<2% Volume Share)' :
                   diagnosticFilter === 'growth_engines' ? 'Growth Engine Styles (Stars & Question Marks)' :
                   'All Active Styles Ranked by Volume Share'}
                </h4>
                <p className="text-xs text-slate-500 font-medium">
                  Showing {baseFilteredSummaries.length} models · Click a style to inspect history or jump to Matrix view
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSubmenu('matrix')}
                  className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-all cursor-pointer"
                >
                  <span>Inspect in Matrix</span>
                  <ChevronRight size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubmenu('table')}
                  className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition-all cursor-pointer"
                >
                  <span>Open Full Table</span>
                  <ChevronRight size={12} />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[650px]">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-black text-[10px] uppercase tracking-wider">
                    <th className="py-2.5 px-4">Model / Style</th>
                    <th className="py-2.5 px-3 text-center">Quadrant</th>
                    <th className="py-2.5 px-3 text-right">{basePeriodId} Vol</th>
                    <th className="py-2.5 px-3 text-right">Portfolio Share</th>
                    <th className="py-2.5 px-3 text-right">{cfg.short} Growth</th>
                    <th className="py-2.5 px-3 text-center">Trajectory</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...baseFilteredSummaries]
                    .sort((a, b) => {
                      if (diagnosticFilter === 'top3' || diagnosticFilter === 'top5') {
                        return b.baseQuarterVolume - a.baseQuarterVolume;
                      }
                      const quadOrder: Record<BCGQuadrant, number> = {
                        star: 0,
                        question_mark: 1,
                        cash_cow: 2,
                        dog: 3
                      };
                      if (quadOrder[a.bcgQuadrant] !== quadOrder[b.bcgQuadrant]) {
                        return quadOrder[a.bcgQuadrant] - quadOrder[b.bcgQuadrant];
                      }
                      return b.baseQuarterVolume - a.baseQuarterVolume;
                    })
                    .slice(0, 25)
                    .map(item => (
                      <tr
                        key={item.modelName}
                        onClick={() => {
                          setSelectedModelDetail(item);
                          setModalPoFilter('all_compared');
                        }}
                        className="hover:bg-indigo-50/30 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-bold text-slate-900">
                          <div className="flex items-center space-x-2">
                            <span className="font-extrabold">{item.modelName}</span>
                            {item.tags.map(renderTagBadge)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                            item.bcgQuadrant === 'star' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                            item.bcgQuadrant === 'question_mark' ? 'bg-sky-50 text-sky-700 border-sky-200' :
                            item.bcgQuadrant === 'cash_cow' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                            'bg-rose-50 text-rose-700 border-rose-200'
                          }`}>
                            {item.bcgQuadrant === 'star' ? '⭐ Star' :
                             item.bcgQuadrant === 'question_mark' ? '❓ Rising' :
                             item.bcgQuadrant === 'cash_cow' ? '🐄 Cash Cow' : '🐕 Dog'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900">
                          {item.baseQuarterVolume.toLocaleString()} <span className="text-[10px] text-slate-400 font-normal">pcs</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-700">
                          {item.shareOfQuarter}%
                        </td>
                        <td className={`py-2.5 px-3 text-right font-mono font-bold ${
                          item.isNoPriorPO ? 'text-sky-600' :
                          item.growthRate > 0 ? 'text-emerald-600' :
                          item.growthRate < 0 ? 'text-rose-600' : 'text-slate-500'
                        }`}>
                          {item.isNoPriorPO ? 'NEW' : item.growthRate > 0 ? `+${item.growthRate}%` : `${item.growthRate}%`}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="inline-flex justify-center">
                            {renderCardSparkline(item)}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 1: 2x2 QUADRANT MATRIX BOARD (BCG Growth-Share - Pure Growth) */}
      {activeSubmenu === 'matrix' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              
              {/* QUADRANT 1: STARS ⭐ (Positive Growth > 0%) */}
              <div className={`bg-white rounded-3xl border-2 p-5 shadow-3xs flex flex-col min-h-[380px] relative overflow-hidden group transition-all ${
                quadrantFilter === 'star'
                  ? 'border-emerald-500 ring-4 ring-emerald-300/60 bg-emerald-50/15'
                  : 'border-emerald-200 hover:border-emerald-300'
              }`}>
                <div 
                  onClick={() => setQuadrantFilter(prev => prev === 'star' ? 'All' : 'star')}
                  className="flex items-center justify-between border-b border-emerald-100 pb-3 mb-3.5 cursor-pointer group/hdr"
                  title="Click to toggle filter to Star models"
                >
                  <div className="flex items-center space-x-2.5">
                    <span className="p-2 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100 font-bold group-hover/hdr:scale-110 transition-transform">
                      ⭐
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-emerald-950 tracking-tight flex items-center gap-1.5">
                        Stars
                        {quadrantFilter === 'star' ? (
                          <span className="text-[10px] font-black text-emerald-800 bg-emerald-200/80 px-2 py-0.5 rounded-full border border-emerald-300 shadow-3xs">
                            Active Filter
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.2 rounded-full border border-emerald-200">
                            Positive Growth (&gt; 0%)
                          </span>
                        )}
                      </h3>
                      <p className="text-[10px] text-slate-500 font-medium">
                        Core growth drivers. Demand is expanding rapidly in large batch volumes.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className={`text-xs font-black font-mono px-2 py-0.5 rounded-lg ${
                      quadrantFilter === 'star' ? 'bg-emerald-600 text-white shadow-3xs' : 'bg-emerald-100/70 text-emerald-800'
                    }`}>
                      {sortedStars.length} styles
                    </span>
                    <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 font-mono">
                      High → Low %
                    </span>
                  </div>
                </div>

                {/* Action Recommendation */}
                <div className="bg-emerald-50/60 rounded-xl p-2.5 mb-3 border border-emerald-100/70 text-[10px] text-emerald-900 font-medium">
                  💡 <strong>Factory Action:</strong> Prioritize line scheduling & bulk fabric reserves. Protect on-time delivery.
                </div>

                {/* Model Cards in this quadrant */}
                <div className="space-y-2 overflow-y-auto max-h-[340px] pr-1 flex-1">
                  {sortedStars.length === 0 ? (
                    <div className="h-40 flex flex-col items-center justify-center text-slate-400 text-xs text-center">
                      <span className="text-2xl mb-1">⭐</span>
                      <span>No styles in Stars quadrant for this period</span>
                    </div>
                  ) : (
                    sortedStars.map(item => (
                        <button
                          key={item.modelName}
                          onClick={() => setSelectedModelDetail(item)}
                          className="w-full text-left p-3 rounded-2xl bg-slate-50 hover:bg-emerald-50/70 border border-slate-200 hover:border-emerald-300 transition-all cursor-pointer flex items-center justify-between group/card shadow-3xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center space-x-2">
                              <span className="font-black text-xs text-slate-900 truncate">{item.modelName}</span>
                              {item.tags.map(renderTagBadge)}
                            </div>
                            <div className="flex items-center space-x-3 text-[10px] text-slate-500 mt-1 font-medium">
                              <span>Vol: <strong className="text-slate-800 font-mono">{item.baseQuarterVolume.toLocaleString()}</strong> pcs</span>
                              <span>Runs: <strong className="text-slate-800 font-mono">{item.baseQuarterRuns}</strong> POs</span>
                            </div>
                          </div>

                          {renderCardSparkline(item)}

                          <div className="text-right shrink-0 ml-3">
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-black font-mono">
                              <ArrowUpRight size={13} className="stroke-[3]" />
                              <span>+{item.growthRate}%</span>
                            </span>
                            <span className="block text-[9px] text-slate-400 font-semibold mt-0.5">
                              +{item.volumeDelta.toLocaleString()} pcs
                            </span>
                          </div>
                        </button>
                      ))
                  )}
                </div>
              </div>

              {/* QUADRANT 2: QUESTION MARKS ❓ (Top-Left: Low Volume + High Growth / Rising) */}
              <div className={`bg-white rounded-3xl border-2 p-5 shadow-3xs flex flex-col min-h-[380px] relative overflow-hidden group transition-all ${
                quadrantFilter === 'question_mark'
                  ? 'border-sky-500 ring-4 ring-sky-300/60 bg-sky-50/15'
                  : 'border-sky-200 hover:border-sky-300'
              }`}>
                <div 
                  onClick={() => setQuadrantFilter(prev => prev === 'question_mark' ? 'All' : 'question_mark')}
                  className="flex items-center justify-between border-b border-sky-100 pb-3 mb-3.5 cursor-pointer group/hdr"
                  title="Click to toggle table filter to Question Mark models"
                >
                  <div className="flex items-center space-x-2.5">
                    <span className="p-2 bg-sky-50 text-sky-600 rounded-xl border border-sky-100 font-bold group-hover/hdr:scale-110 transition-transform">
                      ❓
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-sky-950 tracking-tight flex items-center gap-1.5">
                        Question Marks / Emerging
                        {quadrantFilter === 'question_mark' ? (
                          <span className="text-[10px] font-black text-sky-800 bg-sky-200/80 px-2 py-0.5 rounded-full border border-sky-300 shadow-3xs">
                            Active Filter
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-sky-700 bg-sky-50 px-2 py-0.2 rounded-full border border-sky-200">
                            New Style (No Prior PO)
                          </span>
                        )}
                      </h3>
                      <p className="text-[10px] text-slate-500 font-medium">
                        Fast-trending or newly ordered styles with no prior {cfg.singular.toLowerCase()} order baseline.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className={`text-xs font-black font-mono px-2 py-0.5 rounded-lg ${
                      quadrantFilter === 'question_mark' ? 'bg-sky-600 text-white shadow-3xs' : 'bg-sky-100/70 text-sky-800'
                    }`}>
                      {sortedQuestionMarks.length} styles
                    </span>
                    <span className="text-[9px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200 font-mono">
                      High → Low % → No PO
                    </span>
                  </div>
                </div>

                {/* Action Recommendation */}
                <div className="bg-sky-50/60 rounded-xl p-2.5 mb-3 border border-sky-100/70 text-[10px] text-sky-900 font-medium">
                  💡 <strong>Factory Action:</strong> Test scaling batch quantities and verify reorder momentum for new entries.
                </div>

                {/* Model Cards */}
                <div className="space-y-2 overflow-y-auto max-h-[340px] pr-1 flex-1">
                  {sortedQuestionMarks.length === 0 ? (
                    <div className="h-40 flex flex-col items-center justify-center text-slate-400 text-xs text-center">
                      <span className="text-2xl mb-1">❓</span>
                      <span>No styles in Question Marks quadrant</span>
                    </div>
                  ) : (
                    sortedQuestionMarks.map(item => (
                        <button
                          key={item.modelName}
                          onClick={() => setSelectedModelDetail(item)}
                          className="w-full text-left p-3 rounded-2xl bg-slate-50 hover:bg-sky-50/70 border border-slate-200 hover:border-sky-300 transition-all cursor-pointer flex items-center justify-between group/card shadow-3xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center space-x-2">
                              <span className="font-black text-xs text-slate-900 truncate">{item.modelName}</span>
                              {item.tags.map(renderTagBadge)}
                            </div>
                            <div className="flex items-center space-x-3 text-[10px] text-slate-500 mt-1 font-medium">
                              <span>Vol: <strong className="text-slate-800 font-mono">{item.baseQuarterVolume.toLocaleString()}</strong> pcs</span>
                              <span>Runs: <strong className="text-slate-800 font-mono">{item.baseQuarterRuns}</strong> POs</span>
                            </div>
                          </div>

                          {renderCardSparkline(item)}

                          <div className="text-right shrink-0 ml-3">
                            {item.isNoPriorPO ? (
                              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-200 text-xs font-black font-mono">
                                <span>No Prior PO</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-sky-100 text-sky-800 text-xs font-black font-mono">
                                <ArrowUpRight size={13} className="stroke-[3]" />
                                <span>+{item.growthRate}%</span>
                              </span>
                            )}
                            <span className="block text-[9px] text-slate-400 font-semibold mt-0.5">
                              {item.isNoPriorPO ? `No PO in ${compPeriodId}` : `+${item.volumeDelta.toLocaleString()} pcs`}
                            </span>
                          </div>
                        </button>
                      ))
                  )}
                </div>
              </div>

              {/* QUADRANT 3: CASH COWS 🐄 (Bottom-Right: High Volume + Low/Negative Growth) */}
              <div className={`bg-white rounded-3xl border-2 p-5 shadow-3xs flex flex-col min-h-[380px] relative overflow-hidden group transition-all ${
                quadrantFilter === 'cash_cow'
                  ? 'border-amber-500 ring-4 ring-amber-300/60 bg-amber-50/15'
                  : 'border-amber-200 hover:border-amber-300'
              }`}>
                <div 
                  onClick={() => setQuadrantFilter(prev => prev === 'cash_cow' ? 'All' : 'cash_cow')}
                  className="flex items-center justify-between border-b border-amber-100 pb-3 mb-3.5 cursor-pointer group/hdr"
                  title="Click to toggle table filter to Cash Cow models"
                >
                  <div className="flex items-center space-x-2.5">
                    <span className="p-2 bg-amber-50 text-amber-600 rounded-xl border border-amber-100 font-bold group-hover/hdr:scale-110 transition-transform">
                      🐄
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-amber-950 tracking-tight flex items-center gap-1.5">
                        Cash Cows / Core Staples
                        {quadrantFilter === 'cash_cow' ? (
                          <span className="text-[10px] font-black text-amber-800 bg-amber-200/80 px-2 py-0.5 rounded-full border border-amber-300 shadow-3xs">
                            Active Filter
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.2 rounded-full border border-amber-200">
                            Stable Orders (-5% to 0%)
                          </span>
                        )}
                      </h3>
                      <p className="text-[10px] text-slate-500 font-medium">
                        High-volume evergreen styles. Stable repeat runs that provide steady line utilization.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className={`text-xs font-black font-mono px-2 py-0.5 rounded-lg ${
                      quadrantFilter === 'cash_cow' ? 'bg-amber-600 text-white shadow-3xs' : 'bg-amber-100/70 text-amber-800'
                    }`}>
                      {sortedCashCows.length} styles
                    </span>
                    <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 font-mono">
                      Low → High %
                    </span>
                  </div>
                </div>

                {/* Action Recommendation */}
                <div className="bg-amber-50/60 rounded-xl p-2.5 mb-3 border border-amber-100/70 text-[10px] text-amber-900 font-medium">
                  💡 <strong>Factory Action:</strong> Maintain sewing efficiency & standard operating times. Maximize line speed.
                </div>

                {/* Model Cards */}
                <div className="space-y-2 overflow-y-auto max-h-[340px] pr-1 flex-1">
                  {sortedCashCows.length === 0 ? (
                    <div className="h-40 flex flex-col items-center justify-center text-slate-400 text-xs text-center">
                      <span className="text-2xl mb-1">🐄</span>
                      <span>No styles in Cash Cows quadrant</span>
                    </div>
                  ) : (
                    sortedCashCows.map(item => (
                        <button
                          key={item.modelName}
                          onClick={() => setSelectedModelDetail(item)}
                          className="w-full text-left p-3 rounded-2xl bg-slate-50 hover:bg-amber-50/70 border border-slate-200 hover:border-amber-300 transition-all cursor-pointer flex items-center justify-between group/card shadow-3xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center space-x-2">
                              <span className="font-black text-xs text-slate-900 truncate">{item.modelName}</span>
                              {item.tags.map(renderTagBadge)}
                            </div>
                            <div className="flex items-center space-x-3 text-[10px] text-slate-500 mt-1 font-medium">
                              <span>Vol: <strong className="text-slate-800 font-mono">{item.baseQuarterVolume.toLocaleString()}</strong> pcs</span>
                              <span>Runs: <strong className="text-slate-800 font-mono">{item.baseQuarterRuns}</strong> POs</span>
                            </div>
                          </div>

                          {renderCardSparkline(item)}

                          <div className="text-right shrink-0 ml-3">
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 text-xs font-black font-mono">
                              {item.growthRate === 0 ? (
                                <Minus size={13} className="stroke-[3]" />
                              ) : (
                                <ArrowDownRight size={13} className="stroke-[3]" />
                              )}
                              <span>{item.growthRate}%</span>
                            </span>
                            <span className="block text-[9px] text-slate-400 font-semibold mt-0.5">
                              {item.volumeDelta >= 0 ? `+${item.volumeDelta.toLocaleString()}` : `${item.volumeDelta.toLocaleString()}`} pcs
                            </span>
                          </div>
                        </button>
                      ))
                  )}
                </div>
              </div>

              {/* QUADRANT 4: DOGS / DECLINING 🐕 (Bottom-Left: Low Volume + Low/Negative Growth) */}
              <div className={`bg-white rounded-3xl border-2 p-5 shadow-3xs flex flex-col min-h-[380px] relative overflow-hidden group transition-all ${
                quadrantFilter === 'dog'
                  ? 'border-rose-500 ring-4 ring-rose-300/60 bg-rose-50/15'
                  : 'border-rose-200 hover:border-rose-300'
              }`}>
                <div 
                  onClick={() => setQuadrantFilter(prev => prev === 'dog' ? 'All' : 'dog')}
                  className="flex items-center justify-between border-b border-rose-100 pb-3 mb-3.5 cursor-pointer group/hdr"
                  title="Click to toggle table filter to Dog models"
                >
                  <div className="flex items-center space-x-2.5">
                    <span className="p-2 bg-rose-50 text-rose-600 rounded-xl border border-rose-100 font-bold group-hover/hdr:scale-110 transition-transform">
                      🐕
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-rose-950 tracking-tight flex items-center gap-1.5">
                        Dogs / Declining
                        {quadrantFilter === 'dog' ? (
                          <span className="text-[10px] font-black text-rose-800 bg-rose-200/80 px-2 py-0.5 rounded-full border border-rose-300 shadow-3xs">
                            Active Filter
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.2 rounded-full border border-rose-200">
                            Declining Orders (&lt; -5%)
                          </span>
                        )}
                      </h3>
                      <p className="text-[10px] text-slate-500 font-medium">
                        Low volume and diminishing demand. Candidates for phase-out or production consolidation.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className={`text-xs font-black font-mono px-2 py-0.5 rounded-lg ${
                      quadrantFilter === 'dog' ? 'bg-rose-600 text-white shadow-3xs' : 'bg-rose-100/70 text-rose-800'
                    }`}>
                      {sortedDogs.length} styles
                    </span>
                    <span className="text-[9px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 font-mono">
                      Low → High %
                    </span>
                  </div>
                </div>

                {/* Action Recommendation */}
                <div className="bg-rose-50/60 rounded-xl p-2.5 mb-3 border border-rose-100/70 text-[10px] text-rose-900 font-medium">
                  💡 <strong>Factory Action:</strong> Avoid holding excess raw trims or fabrics. Review style with merchandising.
                </div>

                {/* Model Cards */}
                <div className="space-y-2 overflow-y-auto max-h-[340px] pr-1 flex-1">
                  {sortedDogs.length === 0 ? (
                    <div className="h-40 flex flex-col items-center justify-center text-slate-400 text-xs text-center">
                      <span className="text-2xl mb-1">🐕</span>
                      <span>No styles in Dogs quadrant</span>
                    </div>
                  ) : (
                    sortedDogs.map(item => (
                        <button
                          key={item.modelName}
                          onClick={() => setSelectedModelDetail(item)}
                          className="w-full text-left p-3 rounded-2xl bg-slate-50 hover:bg-rose-50/70 border border-slate-200 hover:border-rose-300 transition-all cursor-pointer flex items-center justify-between group/card shadow-3xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center space-x-2">
                              <span className="font-black text-xs text-slate-900 truncate">{item.modelName}</span>
                              {item.tags.map(renderTagBadge)}
                            </div>
                            <div className="flex items-center space-x-3 text-[10px] text-slate-500 mt-1 font-medium">
                              <span>Vol: <strong className="text-slate-800 font-mono">{item.baseQuarterVolume.toLocaleString()}</strong> pcs</span>
                              <span>Runs: <strong className="text-slate-800 font-mono">{item.baseQuarterRuns}</strong> POs</span>
                            </div>
                          </div>

                          {renderCardSparkline(item)}

                          <div className="text-right shrink-0 ml-3">
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 text-xs font-black font-mono">
                              <ArrowDownRight size={13} className="stroke-[3]" />
                              <span>{item.growthRate}%</span>
                            </span>
                            <span className="block text-[9px] text-slate-400 font-semibold mt-0.5">
                              {item.trendDirection === 'inactive' ? `💤 No Runs This ${cfg.singular}` : `${item.volumeDelta.toLocaleString()} pcs`}
                            </span>
                          </div>
                        </button>
                      ))
                  )}
                </div>
              </div>

            </div>
        </div>
      )}

      {/* VIEW 3: COMPREHENSIVE QUARTERLY TREND TABLE */}
      {activeSubmenu === 'table' && (
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-3xs">
          <div className="p-5 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-black text-slate-900 tracking-tight">
                {cfg.name} Order Trend Performance Ranking
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Detailed comparison of volume, percentage growth, and trajectory across {cfg.singular.toLowerCase()} periods.
              </p>
            </div>
            <span className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-xl">
              Showing {filteredSummaries.length} models
            </span>
          </div>

          {/* Active Quadrant Filter Indicator Banner */}
          {quadrantFilter !== 'All' && (
            <div className="mx-5 my-3 p-3 bg-indigo-50/80 border border-indigo-200/90 rounded-2xl flex items-center justify-between gap-3 text-xs shadow-3xs flex-wrap">
              <div className="flex items-center space-x-2.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-pulse shrink-0" />
                <span className="font-bold text-indigo-950">Active Filter:</span>
                <span className="px-2.5 py-0.5 rounded-lg bg-white font-black text-indigo-800 border border-indigo-200 shadow-3xs">
                  {quadrantFilter === 'star' ? '⭐ Stars Only' :
                   quadrantFilter === 'question_mark' ? '❓ Question Marks Only' :
                   quadrantFilter === 'cash_cow' ? '🐄 Cash Cows Only' : '🐕 Dogs Only'}
                </span>
                <span className="text-slate-500 font-medium">
                  Showing <strong>{filteredSummaries.length}</strong> of <strong>{baseFilteredSummaries.length}</strong> total styles for {basePeriodId}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setQuadrantFilter('All')}
                className="shrink-0 px-3 py-1 bg-white hover:bg-indigo-100 text-indigo-700 font-black rounded-xl border border-indigo-200 transition-all cursor-pointer shadow-3xs text-xs"
              >
                Clear Filter (Show All {baseFilteredSummaries.length} Models)
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-black text-[10px] uppercase tracking-wider select-none">
                  <th className="py-3 px-4">
                    <button onClick={() => { setSortField('modelName'); setSortDir(prev => prev === 'asc' ? 'desc' : 'asc'); }} className="flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                      <span>Model Style</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSortField('quadrant');
                        setSortDir(prev => (sortField === 'quadrant' ? (prev === 'asc' ? 'desc' : 'asc') : 'asc'));
                      }}
                      className="inline-flex items-center space-x-1 cursor-pointer hover:text-indigo-600"
                    >
                      <span>BCG Quadrant</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-center">Trend Status</th>
                  <th className="py-3 px-3 text-center">
                    <span>Velocity (6p)</span>
                  </th>
                  <th className="py-3 px-3 text-right">
                    <button onClick={() => { setSortField('avgBatchSize'); setSortDir(prev => prev === 'asc' ? 'desc' : 'asc'); }} className="inline-flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                      <span>Avg Batch</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right">
                    <button onClick={() => { setSortField('compQuarterVolume'); setSortDir(prev => prev === 'asc' ? 'desc' : 'asc'); }} className="inline-flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                      <span>{compPeriodId} Vol</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right font-bold text-slate-900">
                    <button onClick={() => { setSortField('baseQuarterVolume'); setSortDir(prev => prev === 'asc' ? 'desc' : 'asc'); }} className="inline-flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                      <span>{basePeriodId} Vol</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right">
                    <button onClick={() => { setSortField('volumeDelta'); setSortDir(prev => prev === 'asc' ? 'desc' : 'asc'); }} className="inline-flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                      <span>Delta (pcs)</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right">
                    <button onClick={() => { setSortField('growthRate'); setSortDir(prev => prev === 'asc' ? 'desc' : 'asc'); }} className="inline-flex items-center space-x-1 cursor-pointer hover:text-indigo-600">
                      <span>{cfg.growthLabel}</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-center">
                    <button onClick={() => { setSortField('baseQuarterRuns'); setSortDir(prev => prev === 'asc' ? 'desc' : 'asc'); }} className="inline-flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                      <span>PO Runs</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-center">Lines</th>
                  <th className="py-3 px-4 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSummaries.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-12 text-center text-slate-400 font-semibold text-xs">
                      No models matching current filters for this {cfg.singular.toLowerCase()} period.
                    </td>
                  </tr>
                ) : (
                  filteredSummaries.map((item, idx) => {
                    const isPositive = item.growthRate > 0;
                    const isZero = item.growthRate === 0;

                    return (
                      <tr 
                        key={item.modelName} 
                        onClick={() => setSelectedModelDetail(item)}
                        className={`hover:bg-indigo-50/50 cursor-pointer transition-colors ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/30'}`}
                        title="Click row to inspect model trend details"
                      >
                        {/* Model Style Name & Tags */}
                        <td className="py-3 px-4 font-bold text-slate-900">
                          <div className="flex items-center space-x-2 flex-nowrap whitespace-nowrap">
                            <span className="font-extrabold text-xs shrink-0">{item.modelName}</span>
                            <div className="flex items-center gap-1 flex-nowrap shrink-0">
                              {item.tags.map(renderTagBadge)}
                            </div>
                          </div>
                          {item.customers.length > 0 && (
                            <span className="text-[10px] text-slate-400 font-medium block mt-0.5 truncate max-w-[180px]">
                              {item.customers.join(', ')}
                            </span>
                          )}
                        </td>

                        {/* Quadrant Badge */}
                        <td className="py-3 px-3 text-center">
                          {item.bcgQuadrant === 'star' && (
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-black border border-emerald-200">
                              <span>⭐</span>
                              <span>Star</span>
                            </span>
                          )}
                          {item.bcgQuadrant === 'question_mark' && (
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[10px] font-black border border-sky-200">
                              <span>❓</span>
                              <span>Question Mark</span>
                            </span>
                          )}
                          {item.bcgQuadrant === 'cash_cow' && (
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-black border border-amber-200">
                              <span>🐄</span>
                              <span>Cash Cow</span>
                            </span>
                          )}
                          {item.bcgQuadrant === 'dog' && (
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10px] font-black border border-rose-200">
                              <span>🐕</span>
                              <span>Dog</span>
                            </span>
                          )}
                        </td>

                        {/* Trend Status */}
                        <td className="py-3 px-3 text-center">
                          {item.trendDirection === 'surging' && (
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-black">
                              🚀 Surging
                            </span>
                          )}
                          {item.trendDirection === 'increasing' && (
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 text-[10px] font-black">
                              📈 Increasing
                            </span>
                          )}
                          {item.trendDirection === 'stable' && (
                            <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-black">
                              ⚖️ Stable
                            </span>
                          )}
                          {item.trendDirection === 'decreasing' && (
                            <span className="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 text-[10px] font-black">
                              📉 Decreasing
                            </span>
                          )}
                          {item.trendDirection === 'sharp_decline' && (
                            <span className="px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 text-[10px] font-black">
                              🔻 Steep Drop
                            </span>
                          )}
                          {item.trendDirection === 'new_entry' && (
                            <span className="px-2 py-0.5 rounded-lg bg-purple-100 text-purple-800 text-[10px] font-black">
                              🆕 New Style
                            </span>
                          )}
                          {item.trendDirection === 'inactive' && (
                            <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-400 text-[10px] font-medium">
                              💤 Inactive
                            </span>
                          )}
                        </td>

                        {/* 6-Period Velocity Trajectory & Sparkline */}
                        <td className="py-3 px-3 text-center">
                          {(() => {
                            const sp = getModelTrajectoryAndPoints(item, availablePeriods, basePeriodId);
                            return (
                              <div className="inline-flex flex-col items-center justify-center">
                                <div className="flex items-center space-x-1.5">
                                  <MicroSparkline points={sp.points} trajectory={sp.trajectory} width={74} height={22} />
                                  <span className={`px-1.5 py-0.2 rounded text-[9px] font-black border ${sp.trajectoryBadgeClass}`}>
                                    {sp.trajectoryIcon} {sp.trajectoryLabel}
                                  </span>
                                </div>
                                <div className="text-[8px] font-mono text-slate-400 mt-0.5">
                                  Peak: {sp.peakPeriod} ({sp.peakVolume.toLocaleString()} pcs)
                                </div>
                              </div>
                            );
                          })()}
                        </td>

                        {/* Average Batch Size */}
                        <td className="py-3 px-3 text-right font-mono font-bold text-slate-800">
                          {item.avgBatchSize.toLocaleString()} <span className="text-[9px] text-slate-400 font-medium">pcs/PO</span>
                        </td>

                        {/* Comparison Quarter Volume */}
                        <td className="py-3 px-3 text-right font-mono text-slate-500 font-medium">
                          {item.compQuarterVolume > 0 ? item.compQuarterVolume.toLocaleString() : '--'}
                        </td>

                        {/* Base Quarter Volume */}
                        <td className="py-3 px-3 text-right font-mono font-black text-slate-900">
                          {item.baseQuarterVolume > 0 ? item.baseQuarterVolume.toLocaleString() : '--'}
                        </td>

                        {/* Delta Volume */}
                        <td className={`py-3 px-3 text-right font-mono font-bold ${
                          item.volumeDelta > 0 ? 'text-emerald-700' : item.volumeDelta < 0 ? 'text-rose-700' : 'text-slate-400'
                        }`}>
                          {item.volumeDelta > 0 ? `+${item.volumeDelta.toLocaleString()}` : item.volumeDelta.toLocaleString()}
                        </td>

                        {/* Quarterly Growth % */}
                        <td className="py-3 px-3 text-right">
                          {item.isNoPriorPO ? (
                            <span 
                              className="inline-flex items-center px-2 py-0.5 rounded-lg font-mono font-bold text-[10px] bg-amber-50 text-amber-800 border border-amber-200 shadow-3xs"
                              title={`No order placed in previous comparison period (${compPeriodId})`}
                            >
                              No Prior PO
                            </span>
                          ) : (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-lg font-mono font-black text-xs ${
                              isPositive ? 'bg-emerald-50 text-emerald-700' : isZero ? 'bg-slate-100 text-slate-500' : 'bg-rose-50 text-rose-700'
                            }`}>
                              {isPositive ? `+${item.growthRate}%` : `${item.growthRate}%`}
                            </span>
                          )}
                        </td>

                        {/* PO Runs */}
                        <td className="py-3 px-3 text-center font-mono font-bold text-slate-700">
                          {item.baseQuarterRuns} POs
                        </td>

                        {/* Lines */}
                        <td className="py-3 px-3 text-center">
                          {item.lines.length > 0 ? (
                            <div className="flex items-center justify-center gap-1">
                              {item.lines.map(l => (
                                <span key={l} className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 text-[9px] font-black">
                                  {l.replace('Line ', 'L')}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-300">--</span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-center">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedModelDetail(item);
                            }}
                            className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-[10px] font-bold transition-all cursor-pointer inline-flex items-center space-x-1"
                          >
                            <span>Inspect</span>
                            <ChevronRight size={11} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredSummaries.length > 0 && (() => {
                const totalComp = filteredSummaries.reduce((sum, item) => sum + item.compQuarterVolume, 0);
                const totalBase = filteredSummaries.reduce((sum, item) => sum + item.baseQuarterVolume, 0);
                const totalDelta = totalBase - totalComp;
                const totalRuns = filteredSummaries.reduce((sum, item) => sum + item.baseQuarterRuns, 0);
                const overallGrowth = totalComp > 0 ? Math.round((totalDelta / totalComp) * 1000) / 10 : (totalBase > 0 ? 100 : 0);
                const avgBatchOverall = totalRuns > 0 ? Math.round(totalBase / totalRuns) : 0;

                return (
                  <tfoot className="bg-slate-100/90 border-t-2 border-slate-300 text-slate-900 font-mono text-xs">
                    <tr>
                      <td className="py-3 px-4 font-sans font-black text-slate-900">
                        Total ({filteredSummaries.length} styles)
                      </td>
                      <td className="py-3 px-3 text-center text-[10px] font-sans font-bold text-slate-500">
                        --
                      </td>
                      <td className="py-3 px-3 text-center text-[10px] font-sans font-bold text-slate-500">
                        --
                      </td>
                      <td className="py-3 px-3 text-center text-[10px] font-sans font-bold text-slate-500">
                        --
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-slate-700">
                        {avgBatchOverall.toLocaleString()} <span className="text-[9px] text-slate-400 font-medium">avg</span>
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-slate-700">
                        {totalComp.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right font-black text-slate-950">
                        {totalBase.toLocaleString()}
                      </td>
                      <td className={`py-3 px-3 text-right font-black ${
                        totalDelta > 0 ? 'text-emerald-700' : totalDelta < 0 ? 'text-rose-700' : 'text-slate-600'
                      }`}>
                        {totalDelta > 0 ? `+${totalDelta.toLocaleString()}` : totalDelta.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-lg font-black text-xs ${
                          overallGrowth > 0 ? 'bg-emerald-100 text-emerald-800' : overallGrowth < 0 ? 'bg-rose-100 text-rose-800' : 'bg-slate-200 text-slate-700'
                        }`}>
                          {overallGrowth > 0 ? `+${overallGrowth}%` : `${overallGrowth}%`}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center font-black text-slate-900">
                        {totalRuns.toLocaleString()} POs
                      </td>
                      <td className="py-3 px-3 text-center text-[10px] font-sans font-bold text-slate-500">
                        {selectedLineFilter}
                      </td>
                      <td className="py-3 px-4 text-center text-[10px] font-sans font-bold text-slate-400">
                        --
                      </td>
                    </tr>
                  </tfoot>
                );
              })()}
            </table>
          </div>
        </div>
      )}

      {/* VIEW 4: MODEL LIFECYCLE MIGRATION & QUADRANT TRANSITIONS */}
      {activeSubmenu === 'migration' && (
        <div className="space-y-5">
          {/* Header & KPI Flow Strip */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-3xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shrink-0">
                  <ArrowRightLeft size={18} className="stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 tracking-tight">
                    Model Lifecycle Migration &amp; Quadrant Transitions
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Tracking how every style shifted across BCG lifecycle quadrants from <strong>{compPeriodId}</strong> to <strong>{basePeriodId}</strong>.
                  </p>
                </div>
              </div>

              {migrationFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setMigrationFilter('all')}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition-all"
                >
                  Show All Transitions ({lifecycleMigrations.list.length})
                </button>
              )}
            </div>

            {/* 6 Interactive Migration Flow Filter Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {[
                {
                  id: 'promoted_star',
                  label: 'Promoted to Star',
                  icon: '🚀',
                  count: lifecycleMigrations.promoted.length,
                  vol: lifecycleMigrations.promoted.reduce((a, b) => a + b.baseVolume, 0),
                  activeCls: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
                  idleCls: 'bg-emerald-50/70 hover:bg-emerald-50 text-emerald-900 border-emerald-200'
                },
                {
                  id: 'graduated_cow',
                  label: 'Graduated to Core',
                  icon: '🐄',
                  count: lifecycleMigrations.graduated.length,
                  vol: lifecycleMigrations.graduated.reduce((a, b) => a + b.baseVolume, 0),
                  activeCls: 'bg-amber-600 text-white border-amber-600 shadow-sm',
                  idleCls: 'bg-amber-50/70 hover:bg-amber-50 text-amber-900 border-amber-200'
                },
                {
                  id: 'turnaround',
                  label: 'Turnaround Rebound',
                  icon: '🔄',
                  count: lifecycleMigrations.turnaround.length,
                  vol: lifecycleMigrations.turnaround.reduce((a, b) => a + b.baseVolume, 0),
                  activeCls: 'bg-teal-600 text-white border-teal-600 shadow-sm',
                  idleCls: 'bg-teal-50/70 hover:bg-teal-50 text-teal-900 border-teal-200'
                },
                {
                  id: 'new_entry',
                  label: 'New Market Entry',
                  icon: '✨',
                  count: lifecycleMigrations.newEntrants.length,
                  vol: lifecycleMigrations.newEntrants.reduce((a, b) => a + b.baseVolume, 0),
                  activeCls: 'bg-purple-600 text-white border-purple-600 shadow-sm',
                  idleCls: 'bg-purple-50/70 hover:bg-purple-50 text-purple-900 border-purple-200'
                },
                {
                  id: 'slipped_dog',
                  label: 'Slipped to Declining',
                  icon: '🔻',
                  count: lifecycleMigrations.slipped.length,
                  vol: lifecycleMigrations.slipped.reduce((a, b) => a + b.baseVolume, 0),
                  activeCls: 'bg-rose-600 text-white border-rose-600 shadow-sm',
                  idleCls: 'bg-rose-50/70 hover:bg-rose-50 text-rose-900 border-rose-200'
                },
                {
                  id: 'retained',
                  label: 'Retained Same Tier',
                  icon: '⚖️',
                  count: lifecycleMigrations.retained.length,
                  vol: lifecycleMigrations.retained.reduce((a, b) => a + b.baseVolume, 0),
                  activeCls: 'bg-slate-800 text-white border-slate-800 shadow-sm',
                  idleCls: 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                }
              ].map(card => {
                const isActive = migrationFilter === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setMigrationFilter(prev => prev === card.id ? 'all' : card.id)}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${isActive ? card.activeCls : card.idleCls}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-base">{card.icon}</span>
                      <span className={`text-lg font-black font-mono ${isActive ? 'text-white' : ''}`}>
                        {card.count}
                      </span>
                    </div>
                    <div className={`text-[11px] font-black mt-1 truncate ${isActive ? 'text-white' : ''}`}>
                      {card.label}
                    </div>
                    <div className={`text-[10px] font-mono mt-0.5 ${isActive ? 'text-white/80' : 'opacity-70'}`}>
                      {card.vol.toLocaleString()} pcs
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 5x5 Quadrant Transition Matrix Heatmap */}
            {(() => {
              const fromStages: Array<{ key: BCGQuadrant | 'none'; label: string }> = [
                { key: 'star', label: '⭐ Star' },
                { key: 'question_mark', label: '❓ Rising' },
                { key: 'cash_cow', label: '🐄 Cash Cow' },
                { key: 'dog', label: '🐕 Dog' },
                { key: 'none', label: '✨ No Prior' }
              ];
              const toStages: Array<{ key: BCGQuadrant | 'inactive'; label: string }> = [
                { key: 'star', label: '⭐ Star' },
                { key: 'question_mark', label: '❓ Rising' },
                { key: 'cash_cow', label: '🐄 Cash Cow' },
                { key: 'dog', label: '🐕 Dog' },
                { key: 'inactive', label: '💤 Inactive' }
              ];

              return (
                <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-3.5 space-y-2.5 overflow-x-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      Quadrant Flow Matrix ({compPeriodId} Row ➔ {basePeriodId} Column)
                    </span>
                    <span className="text-[10px] text-slate-400 font-medium">
                      Diagonal cells indicate stable retention • Off-diagonal cells show lifecycle shifts
                    </span>
                  </div>
                  <table className="w-full text-xs border-collapse min-w-[540px]">
                    <thead>
                      <tr className="text-[10px] font-black uppercase text-slate-500 border-b border-slate-200">
                        <th className="py-2 px-3 text-left">From ({compPeriodId}) \ To ({basePeriodId})</th>
                        {toStages.map(col => (
                          <th key={col.key} className="py-2 px-2 text-center">{col.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {fromStages.map(row => (
                        <tr key={row.key}>
                          <td className="py-2 px-3 font-black text-slate-700 bg-white/80 whitespace-nowrap">
                            {row.label}
                          </td>
                          {toStages.map(col => {
                            const matches = lifecycleMigrations.list.filter(
                              m => m.fromQuadrant === row.key && m.toQuadrant === col.key
                            );
                            const count = matches.length;
                            const isDiagonal = (row.key as string) === (col.key as string);
                            const isUpgrade = (col.key === 'star' && row.key !== 'star') || (row.key === 'dog' && col.key === 'question_mark');
                            const isDowngrade = (row.key === 'star' || row.key === 'cash_cow') && (col.key === 'dog' || col.key === 'inactive');

                            let cellCls = 'bg-white text-slate-300';
                            if (count > 0) {
                              if (isDiagonal) cellCls = 'bg-slate-200/80 text-slate-900 font-black';
                              else if (isUpgrade) cellCls = 'bg-emerald-100 text-emerald-900 font-black border border-emerald-200';
                              else if (isDowngrade) cellCls = 'bg-rose-100 text-rose-900 font-black border border-rose-200';
                              else cellCls = 'bg-amber-50 text-amber-900 font-black border border-amber-200';
                            }

                            return (
                              <td key={col.key} className="p-1 text-center">
                                <div
                                  className={`py-1.5 px-2 rounded-lg font-mono text-xs ${cellCls}`}
                                  title={matches.map(m => m.modelName).join(', ') || 'No models'}
                                >
                                  {count > 0 ? `${count} ${count === 1 ? 'style' : 'styles'}` : '·'}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>

          {/* Detailed Transition Table */}
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-3xs">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2 bg-slate-50/50">
              <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                Style-by-Style Lifecycle Migration Ledger ({filteredSummaries.length} shown)
              </span>
              <span className="text-[11px] text-slate-400 font-medium">
                Click any row to inspect 6-period sparkline &amp; PO history
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[740px]">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-black text-[10px] uppercase tracking-wider">
                    <th className="py-3 px-4">Model Style</th>
                    <th className="py-3 px-3 text-center">From ({compPeriodId})</th>
                    <th className="py-3 px-2 text-center">➔</th>
                    <th className="py-3 px-3 text-center">To ({basePeriodId})</th>
                    <th className="py-3 px-3 text-center">Migration Class</th>
                    <th className="py-3 px-3 text-right">{compPeriodId} Vol</th>
                    <th className="py-3 px-3 text-right">{basePeriodId} Vol</th>
                    <th className="py-3 px-3 text-right">Volume Shift</th>
                    <th className="py-3 px-4 text-center">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSummaries.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400 font-semibold text-xs">
                        No model transitions match the active filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredSummaries.map((item, idx) => {
                      const mig = lifecycleMigrations.mapByName.get(item.modelName);
                      if (!mig) return null;
                      const quadLabel = (q: BCGQuadrant | 'none' | 'inactive') => {
                        if (q === 'star') return '⭐ Star';
                        if (q === 'question_mark') return '❓ Rising';
                        if (q === 'cash_cow') return '🐄 Cash Cow';
                        if (q === 'dog') return '🐕 Dog';
                        if (q === 'inactive') return '💤 Inactive';
                        return '✨ No Prior';
                      };
                      const quadBadgeCls = (q: BCGQuadrant | 'none' | 'inactive') => {
                        if (q === 'star') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
                        if (q === 'question_mark') return 'bg-sky-50 text-sky-800 border-sky-200';
                        if (q === 'cash_cow') return 'bg-amber-50 text-amber-800 border-amber-200';
                        if (q === 'dog') return 'bg-rose-50 text-rose-800 border-rose-200';
                        if (q === 'inactive') return 'bg-slate-100 text-slate-400 border-slate-200';
                        return 'bg-purple-50 text-purple-800 border-purple-200';
                      };

                      return (
                        <tr
                          key={item.modelName}
                          onClick={() => setSelectedModelDetail(item)}
                          className={`hover:bg-indigo-50/50 cursor-pointer transition-colors ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/30'}`}
                        >
                          <td className="py-3 px-4 font-bold text-slate-900">
                            <div className="flex items-center space-x-2">
                              <span className="font-extrabold text-xs">{item.modelName}</span>
                              {item.tags.map(renderTagBadge)}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${quadBadgeCls(mig.fromQuadrant)}`}>
                              {quadLabel(mig.fromQuadrant)}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-center text-slate-400 font-black">➔</td>
                          <td className="py-3 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${quadBadgeCls(mig.toQuadrant)}`}>
                              {quadLabel(mig.toQuadrant)}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${mig.migrationBadgeClass}`}>
                              {mig.migrationIcon} {mig.migrationLabel}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-slate-500">
                            {mig.compVolume > 0 ? mig.compVolume.toLocaleString() : '--'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-black text-slate-900">
                            {mig.baseVolume > 0 ? mig.baseVolume.toLocaleString() : '--'}
                          </td>
                          <td className={`py-3 px-3 text-right font-mono font-bold ${
                            mig.volumeDelta > 0 ? 'text-emerald-700' : mig.volumeDelta < 0 ? 'text-rose-700' : 'text-slate-400'
                          }`}>
                            {mig.volumeDelta > 0 ? `+${mig.volumeDelta.toLocaleString()}` : mig.volumeDelta.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedModelDetail(item);
                              }}
                              className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-[10px] font-bold transition-all cursor-pointer inline-flex items-center space-x-1"
                            >
                              <span>Inspect</span>
                              <ChevronRight size={11} />
                            </button>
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

      {/* VIEW 5: HISTORICAL DATA-DRIVEN ORDER DEMAND FORECAST */}
      {activeSubmenu === 'forecast' && sharedForecastResult && (
        <OrderTrendForecastTab
          forecastResult={sharedForecastResult}
          lookbackWindow={forecastLookback}
          horizon={forecastHorizon}
          method={forecastMethod}
          targetSnapMode={forecastTargetSnapMode}
          adjustForWorkdays={forecastAdjustForWorkdays}
          workdayOverrides={forecastWorkdayOverrides}
          selectedLineFilter={selectedLineFilter}
          selectedQtyFilter={selectedQtyFilter}
          onChangeLookbackWindow={setForecastLookback}
          onChangeHorizon={setForecastHorizon}
          onChangeMethod={setForecastMethod}
          onChangeTargetSnapMode={setForecastTargetSnapMode}
          onChangeAdjustForWorkdays={setForecastAdjustForWorkdays}
          onChangeWorkdayOverrides={setForecastWorkdayOverrides}
          onChangeCustomAnchorMonthId={setForecastCustomAnchorMonthId}
          onChangeLineFilter={setSelectedLineFilter}
          onChangeQtyFilter={setSelectedQtyFilter}
          onInspectModel={handleInspectForecastModel}
          onAddNewOrderWithModel={onAddNewOrderWithModel}
          onOpenFabricSubmenu={() => handleSelectSubmenu('fabric_est')}
          isReadOnly={isReadOnly}
        />
      )}

      {/* VIEW 6: FORECAST-BASED FABRIC & MATERIAL ESTIMATION */}
      {activeSubmenu === 'fabric_est' && sharedForecastResult && (
        <OrderTrendFabricTab
          allOrders={allOrders}
          catalogue={catalogue}
          forecastResult={sharedForecastResult}
          lookbackWindow={forecastLookback}
          horizon={forecastHorizon}
          method={forecastMethod}
          targetSnapMode={forecastTargetSnapMode}
          adjustForWorkdays={forecastAdjustForWorkdays}
          selectedLineFilter={selectedLineFilter}
          selectedQtyFilter={selectedQtyFilter}
          onChangeLookbackWindow={setForecastLookback}
          onChangeHorizon={setForecastHorizon}
          onChangeMethod={setForecastMethod}
          onChangeTargetSnapMode={setForecastTargetSnapMode}
          onChangeAdjustForWorkdays={setForecastAdjustForWorkdays}
          onChangeCustomAnchorMonthId={setForecastCustomAnchorMonthId}
          onChangeLineFilter={setSelectedLineFilter}
          onChangeQtyFilter={setSelectedQtyFilter}
          onInspectModel={handleInspectForecastModel}
          onOpenForecastSubmenu={() => handleSelectSubmenu('forecast')}
        />
      )}

      {/* VIEW 6: UNIFIED MULTI-MODEL PERFORMANCE GRAPH */}
      {activeSubmenu === 'graph' && (() => {
        const activeCompareSet = new Set<string>(graphCompareModels);
        if (graphHoveredModel) activeCompareSet.add(graphHoveredModel);
        const hasSpotlight = activeCompareSet.size > 0;

        const chartW = 980;
        const chartH = 400;
        const padL = 62;
        const padR = 24;
        const padT = 24;
        const padB = 42;
        const innerW = chartW - padL - padR;
        const innerH = chartH - padT - padB;
        const periods = unifiedGraphData.periods;
        const getX = (idx: number) =>
          periods.length <= 1
            ? padL + innerW / 2
            : padL + (idx / (periods.length - 1)) * innerW;
        const getY = (val: number) =>
          padT + innerH - (unifiedGraphData.yMax > 0 ? Math.min(1, val / unifiedGraphData.yMax) * innerH : 0);

        const hoveredPeriod = graphHoverPeriodIdx !== null ? periods[graphHoverPeriodIdx] : null;
        const compareEntries = unifiedGraphData.seriesList.filter(s => graphCompareModels.has(s.item.modelName));

        const toggleCompareModel = (modelName: string) => {
          setGraphCompareModels(prev => {
            const next = new Set(prev);
            if (next.has(modelName)) {
              next.delete(modelName);
            } else {
              next.add(modelName);
            }
            if (next.size === 0) {
              setGraphIsolateCompare(false);
            }
            return next;
          });
        };

        return (
          <div className="space-y-4">
            {/* Controls & Exportable Unified Graph Card */}
            <div ref={unifiedGraphRef} className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-3xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                    <TrendingUp size={18} className="stroke-[2.5]" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 tracking-tight">
                      Unified Multi-Model Performance Graph
                    </h3>
                    <p className="text-xs text-slate-500 font-medium">
                      Compare {unifiedGraphData.visibleSeries.length} visible styles on 1 timeline ({periods[0]?.label || basePeriodId} → {periods[periods.length - 1]?.label || basePeriodId}). Click lines or chips to compare multiple styles side-by-side.
                    </p>
                  </div>
                </div>

                {/* Window, Metric & PNG Download Switches */}
                <div className="flex flex-wrap items-center gap-2 no-export">
                  <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                    {([
                      { id: '6p', label: 'Last 6' },
                      { id: '12p', label: 'Last 12' },
                      { id: 'all', label: 'All Periods' }
                    ] as const).map(w => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => {
                          setGraphWindowMode(w.id);
                          setGraphHoverPeriodIdx(null);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black transition-all cursor-pointer ${
                          graphWindowMode === w.id
                            ? 'bg-white text-slate-900 shadow-3xs'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setGraphMetricMode('volume')}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black transition-all cursor-pointer ${
                        graphMetricMode === 'volume'
                          ? 'bg-white text-indigo-700 shadow-3xs'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Volume (pcs)
                    </button>
                    <button
                      type="button"
                      onClick={() => setGraphMetricMode('target_pct')}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black transition-all cursor-pointer ${
                        graphMetricMode === 'target_pct'
                          ? 'bg-white text-indigo-700 shadow-3xs'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      % of 1 Target
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadUnifiedGraphPng}
                    disabled={isExportingGraphPng}
                    className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-[10.5px] font-black bg-slate-900 hover:bg-slate-800 text-white shadow-3xs transition-all cursor-pointer disabled:opacity-50"
                    title="Download Unified Graph as PNG image"
                  >
                    <ImageIcon size={12} className="text-amber-300" />
                    <span>{isExportingGraphPng ? 'Exporting...' : 'Download PNG'}</span>
                  </button>
                </div>
              </div>

              {/* Filter & Multi-Select Comparison Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 no-export">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="relative">
                    <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={graphSearch}
                      onChange={(e) => setGraphSearch(e.target.value)}
                      placeholder="Filter styles..."
                      className="pl-7 pr-2.5 py-1 text-[11px] font-semibold bg-slate-50 border border-slate-200 rounded-xl w-32 sm:w-36 outline-hidden focus:border-indigo-400 focus:bg-white"
                    />
                  </div>

                  {/* Consistent Line Filter */}
                  <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                    {(['All', 'Line 1', 'Line 2', 'Line 3'] as const).map(lineOpt => (
                      <button
                        key={lineOpt}
                        type="button"
                        onClick={() => setSelectedLineFilter(lineOpt)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                          selectedLineFilter === lineOpt
                            ? 'bg-white text-indigo-700 shadow-3xs'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        {lineOpt === 'All' ? 'All Lines' : lineOpt}
                      </button>
                    ))}
                  </div>

                  {/* Consistent Qty Filter */}
                  <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setSelectedQtyFilter('order_qty')}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                        selectedQtyFilter === 'order_qty'
                          ? 'bg-white text-indigo-700 shadow-3xs'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Order Qty
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedQtyFilter('fg_delivered')}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                        selectedQtyFilter === 'fg_delivered'
                          ? 'bg-white text-emerald-700 shadow-3xs'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      FG Delivered
                    </button>
                  </div>

                  {/* Consistent Tag Filter */}
                  {availableTags.length > 0 && (
                    <select
                      value={selectedTagFilter}
                      onChange={(e) => setSelectedTagFilter(e.target.value)}
                      aria-label="Filter graph by tag"
                      className="px-2 py-1 rounded-xl text-[10.5px] font-bold bg-slate-50 border border-slate-200 text-slate-700 outline-hidden focus:border-indigo-400 cursor-pointer"
                    >
                      <option value="All">All Tags</option>
                      {availableTags.map(tag => (
                        <option key={tag} value={tag}>{tag}</option>
                      ))}
                    </select>
                  )}

                  {([
                    { id: 'all', label: 'All Quadrants' },
                    { id: 'star', label: '⭐ Stars' },
                    { id: 'question_mark', label: '❓ Rising' },
                    { id: 'cash_cow', label: '🐄 Cows' },
                    { id: 'dog', label: '🐕 Dogs' }
                  ] as const).map(q => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setGraphQuadrantFilter(q.id)}
                      className={`px-2.5 py-1 rounded-xl text-[10.5px] font-bold border transition-all cursor-pointer ${
                        graphQuadrantFilter === q.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {compareEntries.length > 0 && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-[10.5px] font-bold text-indigo-800">
                      <span>
                        Comparing {compareEntries.length}: {compareEntries.slice(0, 2).map(c => c.item.modelName).join(', ')}
                        {compareEntries.length > 2 ? ` +${compareEntries.length - 2}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => setGraphIsolateCompare(prev => !prev)}
                        className={`px-1.5 py-0.5 rounded-lg text-[10px] font-black border cursor-pointer transition-colors ${
                          graphIsolateCompare
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                        }`}
                        title="Scale chart exclusively to selected comparison styles"
                      >
                        {graphIsolateCompare ? 'Showing Selected Only' : 'Isolate Selected'}
                      </button>
                      {compareEntries.length === 1 && (
                        <button
                          type="button"
                          onClick={() => setSelectedModelDetail(compareEntries[0].item)}
                          className="underline hover:text-indigo-950 cursor-pointer"
                        >
                          Details
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setGraphCompareModels(new Set());
                          setGraphIsolateCompare(false);
                        }}
                        className="p-0.5 hover:bg-indigo-100 rounded cursor-pointer"
                        title="Clear comparison selection"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setGraphHiddenModels(new Set());
                      setGraphIsolateCompare(false);
                    }}
                    className="px-2.5 py-1 rounded-xl text-[10.5px] font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 cursor-pointer"
                  >
                    Show All ({unifiedGraphData.seriesList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGraphIsolateCompare(false);
                      const top10 = new Set(
                        [...unifiedGraphData.seriesList]
                          .sort((a, b) => b.item.baseQuarterVolume - a.item.baseQuarterVolume)
                          .slice(0, 10)
                          .map(s => s.item.modelName)
                      );
                      setGraphHiddenModels(
                        new Set(
                          unifiedGraphData.seriesList
                            .filter(s => !top10.has(s.item.modelName))
                            .map(s => s.item.modelName)
                        )
                      );
                    }}
                    className="px-2.5 py-1 rounded-xl text-[10.5px] font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 cursor-pointer"
                  >
                    Top 10 Only
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGraphHiddenModels(new Set(unifiedGraphData.seriesList.map(s => s.item.modelName)));
                      setGraphCompareModels(new Set());
                      setGraphIsolateCompare(false);
                    }}
                    className="px-2.5 py-1 rounded-xl text-[10.5px] font-bold bg-slate-50 hover:bg-rose-50 hover:text-rose-700 text-slate-600 border border-slate-200 cursor-pointer"
                  >
                    Hide All
                  </button>
                </div>
              </div>

              {/* Unified SVG Chart Area */}
              <div className="relative bg-slate-50/70 rounded-2xl border border-slate-200/80 p-3">
                {unifiedGraphData.visibleSeries.length === 0 || periods.length === 0 ? (
                  <div className="h-[320px] flex flex-col items-center justify-center text-slate-400 space-y-2">
                    <TrendingUp size={28} className="opacity-40" />
                    <p className="text-xs font-bold">
                      No styles selected to display. Click &ldquo;Show All&rdquo; or toggle styles below.
                    </p>
                  </div>
                ) : (
                  <div className="relative">
                    <svg
                      viewBox={`0 0 ${chartW} ${chartH}`}
                      className="w-full h-auto max-h-[440px] select-none overflow-visible"
                      onMouseLeave={() => {
                        setGraphHoverPeriodIdx(null);
                        setGraphHoveredModel(null);
                      }}
                    >
                      {/* Y-Axis Gridlines & Labels */}
                      {unifiedGraphData.yTicks.map((tick, tIdx) => {
                        const y = getY(tick);
                        return (
                          <g key={`ytick-${tIdx}`}>
                            <line
                              x1={padL}
                              x2={chartW - padR}
                              y1={y}
                              y2={y}
                              stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                              strokeWidth={tick === 0 ? 1.5 : 1}
                              strokeDasharray={tick === 0 ? undefined : '4 4'}
                            />
                            <text
                              x={padL - 10}
                              y={y + 3.5}
                              textAnchor="end"
                              className="fill-slate-400 text-[10px] font-mono font-bold"
                            >
                              {graphMetricMode === 'target_pct' ? `${tick}%` : tick.toLocaleString()}
                            </text>
                          </g>
                        );
                      })}

                      {/* 100% Target Reference Line when in % of 1 Target mode */}
                      {graphMetricMode === 'target_pct' && unifiedGraphData.yMax >= 100 && (
                        <g>
                          <line
                            x1={padL}
                            x2={chartW - padR}
                            y1={getY(100)}
                            y2={getY(100)}
                            stroke="#6366f1"
                            strokeWidth={1.25}
                            strokeDasharray="6 3"
                          />
                          <text
                            x={chartW - padR}
                            y={getY(100) - 5}
                            textAnchor="end"
                            className="fill-indigo-600 text-[9.5px] font-black"
                          >
                            1× Target (100%)
                          </text>
                        </g>
                      )}

                      {/* Vertical Period Guide Lines & X Labels */}
                      {periods.map((p, pIdx) => {
                        const x = getX(pIdx);
                        const isBase = p.periodId === basePeriodId;
                        const isHovered = graphHoverPeriodIdx === pIdx;
                        return (
                          <g key={p.periodId}>
                            {isHovered && (
                              <line
                                x1={x}
                                x2={x}
                                y1={padT}
                                y2={chartH - padB}
                                stroke="#6366f1"
                                strokeWidth={1.5}
                                strokeDasharray="3 3"
                              />
                            )}
                            {isBase && !isHovered && (
                              <line
                                x1={x}
                                x2={x}
                                y1={padT}
                                y2={chartH - padB}
                                stroke="#cbd5e1"
                                strokeWidth={1}
                              />
                            )}
                            <text
                              x={x}
                              y={chartH - padB + 18}
                              textAnchor="middle"
                              className={`text-[10.5px] font-mono font-bold ${
                                isHovered || isBase ? 'fill-indigo-700' : 'fill-slate-500'
                              }`}
                            >
                              {p.shortLabel || p.label}
                            </text>
                          </g>
                        );
                      })}

                      {/* Invisible Period Hover Hit Zones */}
                      {periods.map((p, pIdx) => {
                        const colW = periods.length <= 1 ? innerW : innerW / (periods.length - 1);
                        const xStart = Math.max(padL, getX(pIdx) - colW / 2);
                        const xEnd = Math.min(chartW - padR, getX(pIdx) + colW / 2);
                        return (
                          <rect
                            key={`hit-${p.periodId}`}
                            x={xStart}
                            y={padT}
                            width={Math.max(8, xEnd - xStart)}
                            height={innerH}
                            fill="transparent"
                            onMouseEnter={() => setGraphHoverPeriodIdx(pIdx)}
                          />
                        );
                      })}

                      {/* Model Polylines & Data Points (render dimmed lines first, highlighted lines last) */}
                      {[...unifiedGraphData.visibleSeries]
                        .sort((a, b) => {
                          const aSpot = activeCompareSet.has(a.item.modelName) ? 1 : 0;
                          const bSpot = activeCompareSet.has(b.item.modelName) ? 1 : 0;
                          return aSpot - bSpot;
                        })
                        .map(series => {
                          const isSpotlight = activeCompareSet.has(series.item.modelName);
                          const isDimmed = hasSpotlight && !isSpotlight;
                          const pathD = series.points
                            .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx)} ${getY(pt.value)}`)
                            .join(' ');

                          return (
                            <g
                              key={series.item.modelName}
                              className="cursor-pointer"
                              onMouseEnter={() => setGraphHoveredModel(series.item.modelName)}
                              onMouseLeave={() => setGraphHoveredModel(null)}
                              onClick={() => toggleCompareModel(series.item.modelName)}
                            >
                              {/* Invisible wider stroke for effortless hovering */}
                              {periods.length > 1 && (
                                <path
                                  d={pathD}
                                  fill="none"
                                  stroke="transparent"
                                  strokeWidth={12}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              )}
                              {periods.length > 1 && (
                                <path
                                  d={pathD}
                                  fill="none"
                                  stroke={series.color}
                                  strokeWidth={isSpotlight ? 3.25 : 2}
                                  strokeOpacity={isDimmed ? 0.14 : isSpotlight ? 1 : 0.78}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              )}
                              {series.points.map((pt, pIdx) => {
                                const showDot =
                                  periods.length === 1 ||
                                  isSpotlight ||
                                  graphHoverPeriodIdx === pIdx;
                                if (!showDot) return null;
                                return (
                                  <circle
                                    key={`${series.item.modelName}-${pt.periodId}`}
                                    cx={getX(pIdx)}
                                    cy={getY(pt.value)}
                                    r={isSpotlight ? 4.25 : graphHoverPeriodIdx === pIdx ? 3.5 : 3}
                                    fill={series.color}
                                    fillOpacity={isDimmed ? 0.15 : 1}
                                    stroke="#ffffff"
                                    strokeWidth={1.5}
                                  />
                                );
                              })}
                              {/* Direct end label when spotlighted/comparing (capped to avoid overlap if >6) */}
                              {isSpotlight && activeCompareSet.size <= 6 && series.points.length > 0 && (() => {
                                const lastIdx = series.points.length - 1;
                                const lastPt = series.points[lastIdx];
                                return (
                                  <text
                                    x={Math.min(chartW - padR - 4, getX(lastIdx) + 6)}
                                    y={getY(lastPt.value) - 8}
                                    textAnchor={lastIdx === series.points.length - 1 ? 'end' : 'start'}
                                    className="text-[10px] font-black fill-slate-900"
                                  >
                                    {series.item.modelName} ({graphMetricMode === 'target_pct' ? `${lastPt.value}%` : `${lastPt.rawVol.toLocaleString()}`})
                                  </text>
                                );
                              })()}
                            </g>
                          );
                        })}
                    </svg>

                    {/* Floating Period Crosshair Tooltip with Combined Period Total */}
                    {hoveredPeriod && graphHoverPeriodIdx !== null && (() => {
                      const periodRows = [...unifiedGraphData.visibleSeries].map(s => ({
                        name: s.item.modelName,
                        color: s.color,
                        pt: s.points[graphHoverPeriodIdx],
                        isSpot: activeCompareSet.has(s.item.modelName)
                      }));
                      const combinedPeriodTotal = periodRows.reduce((sum, r) => sum + (r.pt?.rawVol ?? 0), 0);
                      const comparedPeriodTotal = graphCompareModels.size > 0
                        ? periodRows.filter(r => graphCompareModels.has(r.name)).reduce((sum, r) => sum + (r.pt?.rawVol ?? 0), 0)
                        : null;

                      return (
                        <div
                          className={`pointer-events-none absolute top-3 z-20 w-72 bg-slate-900/95 text-white rounded-2xl border border-slate-700 p-3 shadow-xl space-y-1.5 backdrop-blur-xs ${
                            graphHoverPeriodIdx > periods.length / 2 ? 'left-3' : 'right-3'
                          }`}
                        >
                          <div className="flex items-center justify-between border-b border-slate-700/80 pb-1.5">
                            <div>
                              <span className="text-[11px] font-black uppercase tracking-wider text-indigo-300 block">
                                {hoveredPeriod.label}
                              </span>
                              {comparedPeriodTotal !== null && !graphIsolateCompare && (
                                <span className="text-[9.5px] font-mono text-amber-300 font-bold block">
                                  Selected: {comparedPeriodTotal.toLocaleString()} pcs
                                </span>
                              )}
                            </div>
                            <div className="text-right">
                              <span className="text-[11px] font-mono font-black text-white block">
                                {combinedPeriodTotal.toLocaleString()} pcs
                              </span>
                              <span className="text-[9.5px] font-mono text-slate-400">
                                Combined ({unifiedGraphData.visibleSeries.length} styles)
                              </span>
                            </div>
                          </div>
                          <div className="space-y-1 max-h-56 overflow-hidden">
                            {periodRows
                              .sort((a, b) => {
                                if (a.isSpot !== b.isSpot) return a.isSpot ? -1 : 1;
                                return (b.pt?.value || 0) - (a.pt?.value || 0);
                              })
                              .slice(0, 10)
                              .map(row => (
                                <div
                                  key={row.name}
                                  className={`flex items-center justify-between text-[10.5px] ${
                                    row.isSpot ? 'font-black text-amber-300' : 'text-slate-200'
                                  }`}
                                >
                                  <div className="flex items-center space-x-1.5 min-w-0 pr-2">
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{ backgroundColor: row.color }}
                                    />
                                    <span className="truncate">{row.name}</span>
                                  </div>
                                  <span className="font-mono font-bold shrink-0">
                                    {graphMetricMode === 'target_pct'
                                      ? `${row.pt?.value ?? 0}% (${(row.pt?.rawVol ?? 0).toLocaleString()})`
                                      : `${(row.pt?.rawVol ?? 0).toLocaleString()} pcs`}
                                  </span>
                                </div>
                              ))}
                            {unifiedGraphData.visibleSeries.length > 10 && (
                              <div className="text-[9.5px] text-slate-400 font-semibold pt-1 border-t border-slate-800">
                                +{unifiedGraphData.visibleSeries.length - 10} more styles plotted
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {/* Interactive All-Models Legend Strip */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                    All Styles Legend ({unifiedGraphData.visibleSeries.length}/{unifiedGraphData.seriesList.length} shown) · Click chips to compare multiple styles, click −/+ to hide/show
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
                  {unifiedGraphData.seriesList.map(series => {
                    const isSpot = activeCompareSet.has(series.item.modelName);
                    const isSelected = graphCompareModels.has(series.item.modelName);
                    return (
                      <div
                        key={series.item.modelName}
                        onMouseEnter={() => series.isVisible && setGraphHoveredModel(series.item.modelName)}
                        onMouseLeave={() => setGraphHoveredModel(null)}
                        className={`inline-flex items-center rounded-xl border text-[11px] font-bold transition-all ${
                          !series.isVisible
                            ? 'bg-slate-50 text-slate-400 border-slate-200 opacity-60'
                            : isSelected
                              ? 'bg-indigo-50 text-indigo-950 border-indigo-400 ring-1 ring-indigo-300 shadow-3xs'
                              : isSpot
                                ? 'bg-white text-slate-900 border-slate-400 shadow-3xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (!series.isVisible) {
                              setGraphHiddenModels(prev => {
                                const next = new Set(prev);
                                next.delete(series.item.modelName);
                                return next;
                              });
                            }
                            toggleCompareModel(series.item.modelName);
                          }}
                          className="inline-flex items-center space-x-1.5 px-2.5 py-1 cursor-pointer"
                          title="Click to add/remove style from multi-style comparison"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: series.isVisible ? series.color : '#cbd5e1' }}
                          />
                          <span>{series.item.modelName}</span>
                          <span className="text-[10px] font-mono text-slate-400">
                            {series.item.baseQuarterVolume.toLocaleString()}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGraphHiddenModels(prev => {
                              const next = new Set(prev);
                              if (next.has(series.item.modelName)) {
                                next.delete(series.item.modelName);
                              } else {
                                next.add(series.item.modelName);
                                if (graphCompareModels.has(series.item.modelName)) {
                                  setGraphCompareModels(cPrev => {
                                    const cNext = new Set(cPrev);
                                    cNext.delete(series.item.modelName);
                                    if (cNext.size === 0) setGraphIsolateCompare(false);
                                    return cNext;
                                  });
                                }
                              }
                              return next;
                            });
                          }}
                          className="pr-2 pl-1 py-1 text-slate-400 hover:text-slate-700 border-l border-slate-100 cursor-pointer text-[10px] font-black no-export"
                          title={series.isVisible ? 'Hide style line' : 'Show style line'}
                        >
                          {series.isVisible ? '−' : '+'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* DETAIL MODAL FOR SELECTED MODEL */}
      {selectedModelDetail && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in"
          onClick={() => setSelectedModelDetail(null)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full animate-in zoom-in-95 duration-150 max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between px-4 sm:px-6 pt-4 sm:pt-5 pb-4 border-b border-slate-150 bg-slate-50/60 shrink-0">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-lg">
                  {selectedModelDetail.modelName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    <h3 className="text-base font-black text-slate-900">{selectedModelDetail.modelName}</h3>
                    {selectedModelDetail.tags.map(renderTagBadge)}
                    {(() => {
                      const mig = lifecycleMigrations.mapByName.get(selectedModelDetail.modelName);
                      if (!mig) return null;
                      return (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${mig.migrationBadgeClass}`}>
                          {mig.migrationIcon} {mig.migrationLabel}
                        </span>
                      );
                    })()}
                  </div>
                  <span className="text-xs text-slate-500 font-medium">
                    {cfg.name} Production Trend Analysis
                  </span>
                </div>
              </div>

              <button
                onClick={() => setSelectedModelDetail(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1 min-h-0">

            {/* Modal Metrics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-center">
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">Base Vol ({basePeriodId})</span>
                <span className="text-lg font-black text-slate-900 font-mono">
                  {selectedModelDetail.baseQuarterVolume.toLocaleString()}
                </span>
                <span className="text-[10px] text-slate-400 block">pcs across {selectedModelDetail.baseQuarterRuns} POs</span>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-center">
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">Prior Vol ({compPeriodId})</span>
                <span className="text-lg font-black text-slate-700 font-mono">
                  {selectedModelDetail.compQuarterVolume.toLocaleString()}
                </span>
                <span className="text-[10px] text-slate-400 block">pcs across {selectedModelDetail.compQuarterRuns} POs</span>
              </div>

              <div className={`p-3 rounded-2xl text-center border ${
                selectedModelDetail.isNoPriorPO
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : selectedModelDetail.growthRate > 0 
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
                    : selectedModelDetail.growthRate < 0 
                      ? 'bg-rose-50 border-rose-200 text-rose-900' 
                      : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}>
                <span className="text-[9px] font-black uppercase tracking-wider opacity-75 block mb-1">{cfg.growthLabel}</span>
                <span className={`font-black font-mono whitespace-nowrap block ${
                  selectedModelDetail.isNoPriorPO ? 'text-sm sm:text-base leading-7' : 'text-lg'
                }`}>
                  {selectedModelDetail.isNoPriorPO ? 'No Prior PO' : (selectedModelDetail.growthRate > 0 ? `+${selectedModelDetail.growthRate}%` : `${selectedModelDetail.growthRate}%`)}
                </span>
                <span className="text-[10px] font-bold block opacity-75 whitespace-nowrap">
                  {selectedModelDetail.isNoPriorPO ? `No PO in ${compPeriodId}` : `${selectedModelDetail.volumeDelta >= 0 ? `+${selectedModelDetail.volumeDelta}` : selectedModelDetail.volumeDelta} pcs`}
                </span>
              </div>

              <div className="p-3 bg-purple-50/60 border border-purple-200 rounded-2xl text-center">
                <span className="text-[9px] font-black uppercase tracking-wider text-purple-600 block mb-1">Avg Batch Size</span>
                <span className="text-lg font-black text-purple-900 font-mono">
                  {selectedModelDetail.avgBatchSize.toLocaleString()}
                </span>
                <span className="text-[10px] text-purple-600 font-semibold block">pcs per PO run</span>
              </div>
            </div>

            {/* Multi-Period Production Velocity & Trajectory Card */}
            {(() => {
              const modalSpark = getModelTrajectoryAndPoints(selectedModelDetail, availablePeriods, basePeriodId);
              return (
                <div className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center space-x-2">
                      <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                        Multi-Period Production Velocity Trajectory
                      </span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${modalSpark.trajectoryBadgeClass}`}>
                        {modalSpark.trajectoryIcon} {modalSpark.trajectoryLabel}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 font-mono">
                      Window: {modalSpark.points[0]?.label} → {modalSpark.points[modalSpark.points.length - 1]?.label}
                    </span>
                  </div>

                  {/* Sparkline & Period progression bars */}
                  <div className="bg-white rounded-xl p-3 border border-slate-200/70 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          6-Period Trendline
                        </span>
                        <div className="flex items-baseline space-x-2">
                          <span className="text-sm font-black text-slate-900 font-mono">
                            {modalSpark.total6PeriodVolume.toLocaleString()} pcs
                          </span>
                          <span className="text-[10px] text-slate-400">
                            cumulative output across window
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          Peak Output
                        </span>
                        <span className="text-xs font-black text-indigo-700 font-mono">
                          {modalSpark.peakPeriod}: {modalSpark.peakVolume.toLocaleString()} pcs
                        </span>
                      </div>
                    </div>

                    {/* Interactive MicroSparkline Banner */}
                    <div className="h-10 w-full flex items-center justify-center bg-slate-50/60 rounded-lg px-2 border border-slate-100">
                      <MicroSparkline points={modalSpark.points} trajectory={modalSpark.trajectory} width={340} height={32} showDots={true} />
                    </div>

                    {/* Step-by-Step Period Progression Bars */}
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 pt-1">
                      {modalSpark.points.map((pt) => {
                        const isCurrent = pt.periodId === basePeriodId;
                        const isPrior = pt.periodId === compPeriodId;
                        const heightPct = modalSpark.peakVolume > 0 ? Math.round((pt.volume / modalSpark.peakVolume) * 100) : 0;
                        return (
                          <div
                            key={pt.periodId}
                            className={`p-2 rounded-xl border text-center transition-all ${
                              isCurrent 
                                ? 'bg-indigo-50 border-indigo-300 ring-1 ring-indigo-200' 
                                : isPrior
                                  ? 'bg-slate-100/90 border-slate-300'
                                  : 'bg-slate-50 border-slate-200/60'
                            }`}
                          >
                            <span className={`text-[9px] font-black uppercase block truncate ${isCurrent ? 'text-indigo-900' : 'text-slate-500'}`}>
                              {pt.label}
                            </span>
                            <div className="h-10 flex items-end justify-center my-1">
                              <div
                                style={{ height: `${Math.max(6, heightPct)}%` }}
                                className={`w-3.5 rounded-t-sm transition-all ${
                                  isCurrent ? 'bg-indigo-600' : isPrior ? 'bg-slate-500' : 'bg-slate-300'
                                }`}
                                title={`${pt.label}: ${pt.volume.toLocaleString()} pcs`}
                              />
                            </div>
                            <span className={`text-[10px] font-black font-mono block ${isCurrent ? 'text-indigo-900' : 'text-slate-800'}`}>
                              {pt.volume > 0 ? pt.volume.toLocaleString() : '--'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Strategic Recommendation */}
            <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200 space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                BCG Pure Growth Classification
              </span>
              <p className="text-xs font-semibold text-slate-700 leading-relaxed">
                {selectedModelDetail.bcgQuadrant === 'star' && '⭐ Assigned to Stars. Positive order growth (> 0%) compared to prior period. Prioritize fabric supply and preserve line commitments.'}
                {selectedModelDetail.bcgQuadrant === 'question_mark' && `❓ Assigned to Question Marks (No Prior PO). Style had no PO in previous comparison period (${compPeriodId}); monitor repeat reorder pace and momentum.`}
                {selectedModelDetail.bcgQuadrant === 'cash_cow' && '🐄 Assigned to Cash Cows. Stable repeat order trajectory (-5% to 0%). Maintain high line efficiency and standardized sewing.'}
                {selectedModelDetail.bcgQuadrant === 'dog' && '🐕 Assigned to Dogs. Declining order volume (< -5% vs prior period or inactive). Review with merchandising for consolidation.'}
              </p>
            </div>

            {/* Orders list for this model */}
            <div className="space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                    Recorded POs ({basePeriodId} vs {compPeriodId})
                  </span>
                  <span className="text-[10px] text-slate-400">
                    Showing orders for the 2 compared periods ({selectedModelDetail.orders.length} total)
                  </span>
                </div>

                {/* Period Filter Tabs */}
                <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-[10px] font-bold">
                  <button
                    onClick={() => setModalPoFilter('all_compared')}
                    className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                      modalPoFilter === 'all_compared'
                        ? 'bg-white text-slate-900 shadow-3xs font-black'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Both Periods ({selectedModelDetail.orders.length})
                  </button>
                  <button
                    onClick={() => setModalPoFilter('base')}
                    className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                      modalPoFilter === 'base'
                        ? 'bg-white text-indigo-700 shadow-3xs font-black'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Base: {basePeriodId} ({selectedModelDetail.baseOrders?.length || 0})
                  </button>
                  <button
                    onClick={() => setModalPoFilter('comp')}
                    className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                      modalPoFilter === 'comp'
                        ? 'bg-white text-slate-700 shadow-3xs font-black'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Prior: {compPeriodId} ({selectedModelDetail.compOrders?.length || 0})
                  </button>
                  {selectedModelDetail.allHistoricalOrders && selectedModelDetail.allHistoricalOrders.length > selectedModelDetail.orders.length && (
                    <button
                      onClick={() => setModalPoFilter('all_history')}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        modalPoFilter === 'all_history'
                          ? 'bg-white text-amber-900 shadow-3xs font-black'
                          : 'text-slate-400 hover:text-slate-600'
                      }`}
                      title="View full historical order log across all other months"
                    >
                      All History ({selectedModelDetail.allHistoricalOrders.length})
                    </button>
                  )}
                </div>
              </div>

              {/* Order items list */}
              {(() => {
                const orderList = modalPoFilter === 'base' 
                  ? (selectedModelDetail.baseOrders || [])
                  : modalPoFilter === 'comp'
                    ? (selectedModelDetail.compOrders || [])
                    : modalPoFilter === 'all_history'
                      ? (selectedModelDetail.allHistoricalOrders || selectedModelDetail.orders)
                      : selectedModelDetail.orders;

                return (
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-slate-50/50">
                    {orderList.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        No individual order records found for {modalPoFilter === 'base' ? basePeriodId : modalPoFilter === 'comp' ? compPeriodId : `${basePeriodId} vs ${compPeriodId}`}.
                      </div>
                    ) : (
                      orderList.map(o => {
                        const pInfo = parsePeriodFromDate(o.dueDate || o.startDate, granularity);
                        const pId = pInfo?.periodId;
                        const isBase = pId === basePeriodId;
                        const isComp = pId === compPeriodId;

                        return (
                          <div key={o.id} className="p-2.5 flex items-center justify-between text-xs hover:bg-white/80 transition-colors">
                            <div className="flex items-center space-x-2">
                              {isBase ? (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase font-mono bg-indigo-100 text-indigo-800 border border-indigo-200 shrink-0">
                                  {basePeriodId}
                                </span>
                              ) : isComp ? (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase font-mono bg-slate-200 text-slate-700 border border-slate-300 shrink-0">
                                  {compPeriodId}
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase font-mono bg-amber-100 text-amber-800 border border-amber-200 shrink-0">
                                  {pId || 'Other'}
                                </span>
                              )}
                              <div>
                                <span className="font-extrabold text-slate-850">{o.orderNumber}</span>
                                <span className="text-[10px] text-slate-400 ml-2 font-mono">Due: {o.dueDate || o.startDate}</span>
                              </div>
                            </div>
                            <div className="flex items-center space-x-2">
                              {selectedQtyFilter === 'fg_delivered' ? (
                                <span className="font-mono font-bold text-emerald-700">
                                  {((o.completedQty != null && o.completedQty > 0) ? o.completedQty : (o.status === 'Finish Good' || o.status === 'Completed' ? o.quantity : 0) || 0).toLocaleString()} / {(o.quantity || 0).toLocaleString()} <span className="text-[10px] text-slate-450 font-normal">FG pcs</span>
                                </span>
                              ) : (
                                <span className="font-mono font-bold text-indigo-700">{(o.quantity || 0).toLocaleString()} pcs</span>
                              )}
                              <span className="px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 text-[9px] font-extrabold">
                                {o.status}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })()}
            </div>
            </div>

            {/* Footer Buttons */}
            <div className="flex items-center justify-end px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/80 shrink-0">
              <button
                onClick={() => setSelectedModelDetail(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TREND DETAILS BREAKDOWN MODAL (Increasing / Decreasing Models) */}
      {trendDetailsModal && (() => {
        const isInc = trendDetailsModal === 'increasing';
        const sourceList = isInc ? (topStats.increasingModels || []) : (topStats.decreasingModels || []);

        // Filter by search term
        const searchedList = sourceList.filter(item => {
          if (!trendSearchTerm.trim()) return true;
          const q = trendSearchTerm.toLowerCase();
          return item.modelName.toLowerCase().includes(q) || item.customers.some(c => c.toLowerCase().includes(q));
        });

        // Sort based on active sort selector
        const sortedList = [...searchedList].sort((a, b) => {
          if (trendSortBy === 'growthRate') {
            return isInc ? b.growthRate - a.growthRate : a.growthRate - b.growthRate;
          }
          if (trendSortBy === 'volumeDelta') {
            return isInc ? b.volumeDelta - a.volumeDelta : a.volumeDelta - b.volumeDelta;
          }
          if (trendSortBy === 'baseQuarterVolume') {
            return b.baseQuarterVolume - a.baseQuarterVolume;
          }
          if (trendSortBy === 'modelName') {
            return a.modelName.localeCompare(b.modelName);
          }
          return 0;
        });

        const totalBaseVol = sourceList.reduce((acc, m) => acc + m.baseQuarterVolume, 0);
        const totalCompVol = sourceList.reduce((acc, m) => acc + m.compQuarterVolume, 0);
        const netDelta = totalBaseVol - totalCompVol;
        const netDeltaPct = totalCompVol > 0 
          ? Math.round(((totalBaseVol - totalCompVol) / totalCompVol) * 1000) / 10 
          : (totalBaseVol > 0 ? 100 : 0);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/60 backdrop-blur-xs animate-fade-in"
            onClick={() => setTrendDetailsModal(null)}
          >
            <div
              className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="p-4 sm:p-5 border-b border-slate-150 bg-slate-50/80 shrink-0">
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-3">
                    <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-white shadow-3xs ${
                      isInc ? 'bg-emerald-600' : 'bg-rose-600'
                    }`}>
                      {isInc ? (
                        <TrendingUp size={20} className="stroke-[2.5]" />
                      ) : (
                        <TrendingDown size={20} className="stroke-[2.5]" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center space-x-2 flex-wrap">
                        <h3 className="text-base font-black text-slate-900 tracking-tight">
                          {isInc ? 'Increasing Models Breakdown' : 'Decreasing Models Breakdown'}
                        </h3>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase font-mono ${
                          isInc ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {sourceList.length} styles
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-medium">
                        Comparing <strong>{basePeriodId}</strong> vs <strong>{compPeriodId}</strong> ({cfg.name} analysis)
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setTrendDetailsModal(null)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl transition-all cursor-pointer"
                    title="Close"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Tab Switcher: Toggle between Increasing and Decreasing seamlessly */}
                <div className="flex items-center space-x-2 mt-3.5 pt-3 border-t border-slate-200/70">
                  <button
                    type="button"
                    onClick={() => {
                      setTrendDetailsModal('increasing');
                      setTrendSearchTerm('');
                    }}
                    className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      isInc 
                        ? 'bg-emerald-600 text-white shadow-3xs' 
                        : 'bg-white text-slate-600 hover:bg-emerald-50 hover:text-emerald-900 border border-slate-200'
                    }`}
                  >
                    <TrendingUp size={13} className="stroke-[2.5]" />
                    <span>Increasing Models ({topStats.increasingCount})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTrendDetailsModal('decreasing');
                      setTrendSearchTerm('');
                    }}
                    className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      !isInc 
                        ? 'bg-rose-600 text-white shadow-3xs' 
                        : 'bg-white text-slate-600 hover:bg-rose-50 hover:text-rose-900 border border-slate-200'
                    }`}
                  >
                    <TrendingDown size={13} className="stroke-[2.5]" />
                    <span>Decreasing Models ({topStats.decreasingCount})</span>
                  </button>
                </div>
              </div>

              {/* Summary Metrics Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-4 bg-slate-50/50 border-b border-slate-150 text-xs shrink-0">
                <div className="p-2.5 bg-white rounded-xl border border-slate-200/80 shadow-3xs">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Segment Styles</span>
                  <span className="text-sm font-black text-slate-900 font-mono">
                    {sourceList.length} <span className="text-[10px] text-slate-400 font-normal">/ {topStats.totalActiveModels} active</span>
                  </span>
                </div>
                <div className="p-2.5 bg-white rounded-xl border border-slate-200/80 shadow-3xs">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">{basePeriodId} Volume</span>
                  <span className="text-sm font-black text-slate-900 font-mono">
                    {totalBaseVol.toLocaleString()} <span className="text-[10px] text-slate-400 font-normal">pcs</span>
                  </span>
                </div>
                <div className="p-2.5 bg-white rounded-xl border border-slate-200/80 shadow-3xs">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">{compPeriodId} Volume</span>
                  <span className="text-sm font-black text-slate-900 font-mono">
                    {totalCompVol.toLocaleString()} <span className="text-[10px] text-slate-400 font-normal">pcs</span>
                  </span>
                </div>
                <div className="p-2.5 bg-white rounded-xl border border-slate-200/80 shadow-3xs">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Net Volume Delta</span>
                  <span className={`text-sm font-black font-mono ${netDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {netDelta >= 0 ? `+${netDelta.toLocaleString()}` : netDelta.toLocaleString()} pcs
                    <span className="text-[10px] ml-1 font-bold">({netDeltaPct >= 0 ? `+${netDeltaPct}%` : `${netDeltaPct}%`})</span>
                  </span>
                </div>
              </div>

              {/* Search & Sort Controls */}
              <div className="p-3 border-b border-slate-150 flex items-center justify-between gap-3 bg-white shrink-0">
                <div className="relative flex-1 max-w-xs">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search model or customer..."
                    value={trendSearchTerm}
                    onChange={(e) => setTrendSearchTerm(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 outline-hidden transition-all"
                  />
                  {trendSearchTerm && (
                    <button
                      onClick={() => setTrendSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="flex items-center space-x-1.5 text-xs">
                  <span className="text-[10px] text-slate-400 font-bold uppercase whitespace-nowrap">Sort by:</span>
                  <select
                    value={trendSortBy}
                    onChange={(e) => setTrendSortBy(e.target.value as any)}
                    className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-hidden"
                  >
                    <option value="growthRate">{isInc ? 'Highest % Growth' : 'Steepest % Drop'}</option>
                    <option value="volumeDelta">{isInc ? 'Largest Volume Gain' : 'Largest Volume Drop'}</option>
                    <option value="baseQuarterVolume">Highest {basePeriodId} Volume</option>
                    <option value="modelName">Model Name (A-Z)</option>
                  </select>
                </div>
              </div>

              {/* Model Cards / List */}
              <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1 min-h-0">
                {sortedList.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 text-xs">
                    No models found matching your search.
                  </div>
                ) : (
                  sortedList.map((item, index) => {
                    const isGainer = item.growthRate >= 0;
                    const maxVol = Math.max(item.baseQuarterVolume, item.compQuarterVolume, 1);
                    const baseWidth = Math.max(8, Math.round((item.baseQuarterVolume / maxVol) * 100));
                    const compWidth = Math.max(8, Math.round((item.compQuarterVolume / maxVol) * 100));

                    return (
                      <div
                        key={item.modelName}
                        onClick={() => setSelectedModelDetail(item)}
                        className={`border rounded-2xl p-3.5 transition-all cursor-pointer group hover:shadow-md ${
                          isInc
                            ? 'bg-white hover:bg-emerald-50/30 border-slate-200/90 hover:border-emerald-300'
                            : 'bg-white hover:bg-rose-50/30 border-slate-200/90 hover:border-rose-300'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          {/* Left: Model Name, Rank, and Tags */}
                          <div className="flex items-start space-x-3">
                            <span className="w-6 h-6 rounded-lg bg-slate-100 group-hover:bg-indigo-50 text-slate-600 group-hover:text-indigo-700 font-mono font-black text-xs flex items-center justify-center shrink-0">
                              #{index + 1}
                            </span>
                            <div>
                              <div className="flex items-center space-x-2 flex-wrap">
                                <h4 className="text-sm font-black text-slate-900 group-hover:text-indigo-950 transition-colors">
                                  {item.modelName}
                                </h4>
                                {item.tags.map(renderTagBadge)}
                                {item.customers.length > 0 && (
                                  <span className="text-[10px] text-slate-500 font-medium">
                                    • {item.customers.join(', ')}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center space-x-2 mt-1 text-[11px] text-slate-500">
                                <span className="font-semibold">
                                  BCG: <strong className="capitalize text-slate-700">{item.bcgQuadrant.replace('_', ' ')}</strong>
                                </span>
                                <span>•</span>
                                <span>
                                  {item.baseQuarterRuns} POs in {basePeriodId}
                                </span>
                                {item.lines.length > 0 && (
                                  <>
                                    <span>•</span>
                                    <span>Line: {item.lines.join(', ')}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Right: Percentage Pill & Volume Breakdown */}
                          <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-150">
                            {/* Visual Volume Comparison */}
                            <div className="text-right">
                              <div className="flex items-center justify-end space-x-1.5 text-xs font-mono">
                                <span className="text-slate-500 font-sans text-[10px] uppercase font-bold">{basePeriodId}:</span>
                                <strong className="text-slate-900 font-black">{item.baseQuarterVolume.toLocaleString()} pcs</strong>
                              </div>
                              <div className="flex items-center justify-end space-x-1.5 text-[10px] text-slate-400 font-mono mt-0.5">
                                <span className="font-sans uppercase">Prior ({compPeriodId}):</span>
                                <span>{item.compQuarterVolume.toLocaleString()} pcs</span>
                              </div>
                              <div className={`text-[10px] font-black font-mono mt-0.5 ${item.volumeDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                {item.volumeDelta >= 0 ? `+${item.volumeDelta.toLocaleString()}` : item.volumeDelta.toLocaleString()} pcs
                              </div>
                            </div>

                            {/* Prominent % Badge */}
                            <div className="flex flex-col items-end">
                              <div className={`px-2.5 py-1 rounded-xl text-xs font-black font-mono flex items-center space-x-1 shadow-3xs ${
                                isGainer 
                                  ? 'bg-emerald-600 text-white' 
                                  : 'bg-rose-600 text-white'
                              }`}>
                                {isGainer ? (
                                  <ArrowUpRight size={13} className="stroke-[3]" />
                                ) : (
                                  <ArrowDownRight size={13} className="stroke-[3]" />
                                )}
                                <span>{item.growthRate > 0 ? `+${item.growthRate}%` : `${item.growthRate}%`}</span>
                              </div>
                              <span className={`text-[9.5px] font-bold mt-0.5 ${
                                isGainer ? 'text-emerald-700' : 'text-rose-700'
                              }`}>
                                {item.trendDirection.replace('_', ' ').toUpperCase()}
                              </span>
                            </div>

                            {/* View Action Chevron */}
                            <div className="p-1.5 rounded-lg bg-slate-100 group-hover:bg-indigo-600 text-slate-500 group-hover:text-white transition-all">
                              <ChevronRight size={14} className="stroke-[2.5]" />
                            </div>
                          </div>
                        </div>

                        {/* Relative Volume Progress Bar */}
                        <div className="mt-3 pt-2.5 border-t border-slate-150/70 flex items-center gap-2 text-[10px] text-slate-400">
                          <span className="w-16 shrink-0 font-medium">Shift Ratio:</span>
                          <div className="flex-1 bg-slate-100 rounded-full h-2 overflow-hidden flex">
                            <div
                              className="bg-slate-300 h-full rounded-l-full transition-all"
                              style={{ width: `${compWidth}%` }}
                              title={`Prior: ${item.compQuarterVolume} pcs`}
                            />
                            <div
                              className={`h-full rounded-r-full transition-all ${isGainer ? 'bg-emerald-500' : 'bg-rose-500'}`}
                              style={{ width: `${baseWidth}%` }}
                              title={`Current: ${item.baseQuarterVolume} pcs`}
                            />
                          </div>
                          <span className="font-mono text-slate-600 font-bold shrink-0">
                            {item.compQuarterVolume.toLocaleString()} → {item.baseQuarterVolume.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-slate-150 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setTrendFilter(isInc ? 'increasing' : 'decreasing');
                    setTrendDetailsModal(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5"
                >
                  <Filter size={13} />
                  <span>Filter Matrix Table to These {sourceList.length} Models</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTrendDetailsModal(null)}
                  className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition-all cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* CATEGORIZATION LOGIC & THRESHOLD NUMBERS EXPLANATION MODAL */}
      {isExplanationOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/60 backdrop-blur-xs animate-fade-in"
          onClick={() => setIsExplanationOpen(false)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between p-5 border-b border-slate-150 bg-slate-50/70 shrink-0">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-3xs">
                  <HelpCircle size={20} className="stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
                    How Models are Categorized
                    <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                      Active Thresholds & Logic
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Analysis for {cfg.name}: <strong>{basePeriodId}</strong> vs <strong>{compPeriodId}</strong>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsExplanationOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl transition-all cursor-pointer"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-6">
              {/* SECTION 1: Active Pure Growth Rules Overview */}
              <div className="bg-indigo-50/60 border border-indigo-200/80 rounded-2xl p-4 shadow-3xs space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-black uppercase tracking-wide text-indigo-950 flex items-center gap-1.5">
                    <Compass size={14} className="text-indigo-600 stroke-[2.5]" />
                    BCG Pure Growth Logic (Default Standard)
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">
                    Computed from <strong className="text-slate-800 font-mono">{allOrders.length}</strong> orders · Factory Growth: <strong className="font-mono text-indigo-800">{factoryOverallGrowth >= 0 ? `+${factoryOverallGrowth}%` : `${factoryOverallGrowth}%`}</strong>
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed font-medium">
                  Every active style is classified strictly by its <strong>order volume trajectory (%)</strong> from <strong>{compPeriodId}</strong> to <strong>{basePeriodId}</strong>—without piece-count volume cutoffs masking high-momentum or declining styles.
                </p>
              </div>

              {/* SECTION 2: The 4 BCG Quadrants Detailed */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                    BCG Growth-Share Classification (Pure Growth)
                  </span>
                  <span className="text-[11px] font-medium text-slate-400">
                    2×2 Strategic Decision Framework
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Stars */}
                  <div className="bg-white border-2 border-emerald-200/90 rounded-2xl p-4.5 shadow-3xs space-y-3 flex flex-col justify-between">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2.5">
                          <span className="w-8 h-8 rounded-xl bg-emerald-100/80 flex items-center justify-center text-base">⭐</span>
                          <div>
                            <h4 className="text-sm font-black text-emerald-950 tracking-tight">Stars</h4>
                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">Positive Growth</span>
                          </div>
                        </div>
                        <span className="text-xs font-black font-mono px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {sortedStars.length} styles
                        </span>
                      </div>

                      <div className="bg-emerald-50/70 rounded-xl px-3 py-2 border border-emerald-100 text-xs flex items-center justify-between flex-wrap gap-1">
                        <span className="font-bold text-emerald-900">Criteria:</span>
                        <span className="bg-white px-2 py-0.5 rounded border border-emerald-200 font-bold font-mono text-[11px] text-emerald-800">
                          Growth &gt; 0% (with prior PO)
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 font-medium leading-relaxed">
                        <strong className="text-slate-900">Factory Role:</strong> Expanding demand drivers compared to the previous comparison period.
                      </p>
                    </div>

                    <div className="text-[11px] text-emerald-950 font-medium bg-emerald-50/90 border border-emerald-200/80 p-2.5 rounded-xl leading-snug">
                      💡 <strong>Factory Action:</strong> Prioritize line loading, reserve bulk fabrics &amp; trims early, and prevent delivery delays.
                    </div>
                  </div>

                  {/* Question Marks */}
                  <div className="bg-white border-2 border-sky-200/90 rounded-2xl p-4.5 shadow-3xs space-y-3 flex flex-col justify-between">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2.5">
                          <span className="w-8 h-8 rounded-xl bg-sky-100/80 flex items-center justify-center text-base">❓</span>
                          <div>
                            <h4 className="text-sm font-black text-sky-950 tracking-tight">Question Marks</h4>
                            <span className="text-[10px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded">New Style / Emerging</span>
                          </div>
                        </div>
                        <span className="text-xs font-black font-mono px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-200">
                          {sortedQuestionMarks.length} styles
                        </span>
                      </div>

                      <div className="bg-sky-50/70 rounded-xl px-3 py-2 border border-sky-100 text-xs flex items-center justify-between flex-wrap gap-1">
                        <span className="font-bold text-sky-900">Criteria:</span>
                        <span className="bg-white px-2 py-0.5 rounded border border-amber-300 font-bold font-mono text-[11px] text-amber-800">
                          No Prior PO in {compPeriodId}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 font-medium leading-relaxed">
                        <strong className="text-slate-900">Factory Role:</strong> Newly ordered styles with no previous {cfg.singular.toLowerCase()} PO baseline (not artificially marked as +100% growth).
                      </p>
                    </div>

                    <div className="text-[11px] text-sky-950 font-medium bg-sky-50/90 border border-sky-200/80 p-2.5 rounded-xl leading-snug">
                      💡 <strong>Factory Action:</strong> Test expanding batch sizes, verify subsequent reorders, and monitor if style graduates into a Star or Cash Cow.
                    </div>
                  </div>

                  {/* Cash Cows */}
                  <div className="bg-white border-2 border-amber-200/90 rounded-2xl p-4.5 shadow-3xs space-y-3 flex flex-col justify-between">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2.5">
                          <span className="w-8 h-8 rounded-xl bg-amber-100/80 flex items-center justify-center text-base">🐄</span>
                          <div>
                            <h4 className="text-sm font-black text-amber-950 tracking-tight">Cash Cows</h4>
                            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">Stable / Flat Orders</span>
                          </div>
                        </div>
                        <span className="text-xs font-black font-mono px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                          {sortedCashCows.length} styles
                        </span>
                      </div>

                      <div className="bg-amber-50/70 rounded-xl px-3 py-2 border border-amber-100 text-xs flex items-center justify-between flex-wrap gap-1">
                        <span className="font-bold text-amber-900">Criteria:</span>
                        <span className="bg-white px-2 py-0.5 rounded border border-amber-200 font-bold font-mono text-[11px] text-amber-800">
                          -5% ≤ Growth ≤ 0%
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 font-medium leading-relaxed">
                        <strong className="text-slate-900">Factory Role:</strong> Evergreen staple styles that maintain steady repeat volume and dependable line utilization.
                      </p>
                    </div>

                    <div className="text-[11px] text-amber-950 font-medium bg-amber-50/90 border border-amber-200/80 p-2.5 rounded-xl leading-snug">
                      💡 <strong>Factory Action:</strong> Maximize sewing standard time (SMV) efficiency, keep lines running consistently, and control overhead.
                    </div>
                  </div>

                  {/* Dogs */}
                  <div className="bg-white border-2 border-rose-200/90 rounded-2xl p-4.5 shadow-3xs space-y-3 flex flex-col justify-between">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2.5">
                          <span className="w-8 h-8 rounded-xl bg-rose-100/80 flex items-center justify-center text-base">🐕</span>
                          <div>
                            <h4 className="text-sm font-black text-rose-950 tracking-tight">Dogs</h4>
                            <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded">Declining / Inactive</span>
                          </div>
                        </div>
                        <span className="text-xs font-black font-mono px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200">
                          {sortedDogs.length} styles
                        </span>
                      </div>

                      <div className="bg-rose-50/70 rounded-xl px-3 py-2 border border-rose-100 text-xs flex items-center justify-between flex-wrap gap-1">
                        <span className="font-bold text-rose-900">Criteria:</span>
                        <span className="bg-white px-2 py-0.5 rounded border border-rose-200 font-bold font-mono text-[11px] text-rose-800">
                          Growth &lt; -5% (or 0 pcs)
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 font-medium leading-relaxed">
                        <strong className="text-slate-900">Factory Role:</strong> Styles with diminishing order quantities or dropped runs compared to the prior period.
                      </p>
                    </div>

                    <div className="text-[11px] text-rose-950 font-medium bg-rose-50/90 border border-rose-200/80 p-2.5 rounded-xl leading-snug">
                      💡 <strong>Factory Action:</strong> Review with merchandising/sales for discontinuation, or schedule as off-peak filler only.
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 3: Trend Direction Breakdown */}
              <div className="space-y-2.5">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                  Trend Direction Percentage Tiers
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="p-2.5 bg-white border border-emerald-200/80 rounded-xl shadow-3xs flex items-center justify-between">
                    <div>
                      <span className="font-bold text-emerald-800 block text-xs">🚀 Surging</span>
                      <span className="text-[10px] text-slate-500">Rapid expansion</span>
                    </div>
                    <span className="text-[10px] font-black font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">≥ +50%</span>
                  </div>
                  <div className="p-2.5 bg-white border border-emerald-100 rounded-xl shadow-3xs flex items-center justify-between">
                    <div>
                      <span className="font-bold text-emerald-700 block text-xs">📈 Increasing</span>
                      <span className="text-[10px] text-slate-500">Moderate growth</span>
                    </div>
                    <span className="text-[10px] font-black font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">+5% to +49%</span>
                  </div>
                  <div className="p-2.5 bg-white border border-slate-200 rounded-xl shadow-3xs flex items-center justify-between">
                    <div>
                      <span className="font-bold text-slate-700 block text-xs">⚖️ Stable / Flat</span>
                      <span className="text-[10px] text-slate-500">Consistent demand</span>
                    </div>
                    <span className="text-[10px] font-bold font-mono text-slate-600 bg-slate-100 px-2 py-0.5 rounded">±4.9%</span>
                  </div>
                  <div className="p-2.5 bg-white border border-amber-200/80 rounded-xl shadow-3xs flex items-center justify-between">
                    <div>
                      <span className="font-bold text-amber-700 block text-xs">📉 Decreasing</span>
                      <span className="text-[10px] text-slate-500">Mild contraction</span>
                    </div>
                    <span className="text-[10px] font-bold font-mono text-amber-800 bg-amber-50 px-2 py-0.5 rounded">-5% to -39%</span>
                  </div>
                  <div className="p-2.5 bg-white border border-rose-200 rounded-xl shadow-3xs flex items-center justify-between">
                    <div>
                      <span className="font-bold text-rose-700 block text-xs">🔻 Sharp Decline</span>
                      <span className="text-[10px] text-slate-500">Heavy reduction</span>
                    </div>
                    <span className="text-[10px] font-black font-mono text-rose-700 bg-rose-50 px-2 py-0.5 rounded">≤ -40%</span>
                  </div>
                  <div className="p-2.5 bg-white border border-amber-300 rounded-xl shadow-3xs flex items-center justify-between">
                    <div>
                      <span className="font-bold text-amber-900 block text-xs">🆕 No Prior PO</span>
                      <span className="text-[10px] text-slate-500">New / trial style</span>
                    </div>
                    <span className="text-[10px] font-bold font-mono text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded">0 prior pcs</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between p-4 border-t border-slate-150 bg-slate-50/70 shrink-0">
              <span className="text-[11px] text-slate-500 font-medium">
                Period: <strong className="text-slate-800">{basePeriodId}</strong> vs <strong className="text-slate-800">{compPeriodId}</strong>
              </span>
              <button
                type="button"
                onClick={() => setIsExplanationOpen(false)}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-all cursor-pointer shadow-3xs"
              >
                Close Guide
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 16:9 Widescreen Landscape Presentation & Export Modal */}
      <ModelTrendReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        basePeriodId={basePeriodId}
        compPeriodId={compPeriodId}
        granularity={granularity}
        granularityConfig={cfg}
        basis={selectedQtyFilter === 'order_qty' ? 'orderQty' : 'deliveredQty'}
        lineFilter={selectedLineFilter}
        totalBaseVolume={totalBaseVolume}
        totalCompVolume={totalCompVolume}
        calculatedGrowthThreshold={calculatedGrowthThreshold}
        kpiStats={topStats}
        modelSummaries={modelSummaries}
        onExportExcel={handleExportTrendExcel}
      />
    </div>
  );
}
