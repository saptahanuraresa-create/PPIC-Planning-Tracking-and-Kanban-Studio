import { ProductionOrder, ModelCatalogueItem, ModelLeadTimesMap } from '../types';
import { getModelTags, findMatchingCatalogueModel } from './modelHelper';
import { countWorkingDaysInMonth } from './dateHelper';

export type ForecastLookbackWindow = '3m' | '6m' | '12m' | 'all';
export type ForecastHorizon = '1m' | '3m';
export type ForecastMethod = 'adaptive' | 'weighted' | 'simple';
export type TargetSnapMode = 'smart_half' | 'full_only';
export type ForecastConfidence = 'high' | 'medium' | 'low';
export type ForecastSignal = 'rising' | 'steady' | 'cooling' | 'dormant' | 'new_style';

export interface MonthlyBucketInfo {
  monthId: string; // YYYY-MM
  year: number;
  month: number; // 1-12
  label: string; // e.g. 'Jun 2026'
  shortLabel: string; // e.g. "Jun '26"
}

export interface AnchorMonthOption extends MonthlyBucketInfo {
  totalVolume: number;
  orderCount: number;
}

export interface ForecastProjectedMonth {
  monthId: string;
  label: string;
  shortLabel: string;
  workdays: number;
  paceFactor: number;
  rawExpected: number; // Unsnapped statistical baseline (pcs)
  expectedTargets: number; // Target units (e.g. 1, 2, or rare 0.5 / 1.5)
  expected: number; // Target-based qty = Math.round(expectedTargets * unitTargetQty)
  lowTargets: number;
  low: number;
  highTargets: number;
  high: number;
  isHalfTargetStep: boolean;
  stepIndex: number; // 1, 2, 3
}

export interface ModelHistoricalMonthPoint {
  monthId: string;
  label: string;
  shortLabel: string;
  volume: number;
  targets: number;
  runs: number;
}

export interface ModelDemandForecast {
  modelName: string;
  catalogueItem?: ModelCatalogueItem;
  tags: string[];
  customers: string[];
  lines: string[];
  line1SharePct: number;
  line2SharePct: number;
  line3SharePct: number;
  unitTargetQty: number;
  hasCatalogueTarget: boolean;
  hasHistoricalHalfTarget: boolean;
  avgBatchSize: number;
  unitPrice?: number;
  // Historical window metrics
  windowMonths: ModelHistoricalMonthPoint[];
  firstActiveMonthId: string | null;
  totalHistoryMonths: number; // months spanned from first ever order up to anchor
  effectiveMonthsCount: number; // months observed inside lookback window
  activeMonthsCount: number; // months > 0 inside lookback window
  consistencyPct: number; // 0-100
  lastMonthVolume: number;
  lastMonthTargets: number;
  prevMonthVolume: number;
  windowTotalVolume: number;
  simpleAvgMonthly: number;
  simpleAvgTargetsMonthly: number;
  weightedAvgMonthly: number;
  monthlySlope: number; // pcs/month
  slopePctPerMonth: number; // % of avg per month
  cvPct: number; // Coefficient of variation %
  rSquared: number;
  // Target-Based Predictions
  projectedMonths: ForecastProjectedMonth[]; // always 3 future months [M+1, M+2, M+3]
  forecastVolume: number; // sum of Target-aligned pcs over selected horizon (1m or 3m)
  forecastTargets: number; // sum of predicted Targets over selected horizon
  rawForecastVolume: number; // unquantized statistical sum for transparency
  forecastLow: number;
  forecastHigh: number;
  forecastLowTargets: number;
  forecastHighTargets: number;
  hasHalfTargetForecast: boolean;
  baselineComparableVolume: number; // simpleAvgMonthly * horizonMonths
  deltaVsAvg: number;
  deltaVsAvgPct: number;
  deltaVsLastMonth: number;
  recommendedRuns: number;
  estimatedRevenue: number;
  confidence: ForecastConfidence;
  confidenceReason: string;
  signal: ForecastSignal;
  // Raw order history for drill-down inspection
  allHistoricalOrders: ProductionOrder[];
  windowOrders: ProductionOrder[];
  monthlyVolumesMap: Record<string, number>;
}

export interface AggregateTimelinePoint {
  monthId: string;
  label: string;
  shortLabel: string;
  isForecast: boolean;
  workdays: number;
  capacityPOs: number;
  poUtilizationPct: number;
  poGap: number;
  actualVolume: number;
  forecastVolume: number;
  forecastTargets: number;
  lowVolume: number;
  highVolume: number;
  runs: number;
  line1Volume: number;
  line2Volume: number;
  line3Volume: number;
}

export interface ForecastHorizonCapacityMonth {
  monthId: string;
  label: string;
  shortLabel: string;
  workdays: number;
  activeLinesCount: number;
  fullCapacityPOs: number;
  line1CapacityPOs: number;
  line2CapacityPOs: number;
  line3CapacityPOs: number;
  predictedPOs: number;
  predictedLine1POs: number;
  predictedLine2POs: number;
  predictedLine3POs: number;
  forecastVolume: number;
  forecastTargets: number;
  utilizationPct: number;
  gapPOs: number;
}

export interface ForecastEngineResult {
  anchorMonth: MonthlyBucketInfo;
  windowStartMonth: MonthlyBucketInfo;
  windowMonthsList: MonthlyBucketInfo[];
  futureMonthsList: MonthlyBucketInfo[];
  futureMonthsCapacity: ForecastHorizonCapacityMonth[];
  availableAnchorMonths: AnchorMonthOption[];
  models: ModelDemandForecast[];
  aggregateTimeline: AggregateTimelinePoint[];
  summary: {
    totalModelsCount: number;
    totalForecastVolume: number;
    totalForecastTargets: number;
    totalForecastLow: number;
    totalForecastHigh: number;
    totalBaselineComparable: number;
    totalDeltaVsAvg: number;
    totalDeltaVsAvgPct: number;
    trailingMonthlyAvg: number;
    lastMonthActualTotal: number;
    totalRecommendedRuns: number;
    totalRecommendedRunsLow: number;
    totalRecommendedRunsHigh: number;
    trailingMonthlyAvgRuns: number;
    lastMonthActualRuns: number;
    projectedLine1Runs: number;
    projectedLine2Runs: number;
    projectedLine3Runs: number;
    workdayAdjusted: boolean;
    trailingAvgWorkdays: number;
    forecastWorkdays: number;
    activeLinesCount: number;
    fullCapacityPOs: number;
    line1CapacityPOs: number;
    line2CapacityPOs: number;
    line3CapacityPOs: number;
    capacityUtilizationPct: number;
    capacityGapPOs: number;
    predictedActiveStylesCount: number;
    projectedLine1Volume: number;
    projectedLine2Volume: number;
    projectedLine3Volume: number;
    line1SharePct: number;
    line2SharePct: number;
    line3SharePct: number;
    totalEstimatedRevenue: number;
    highConfidenceCount: number;
    mediumConfidenceCount: number;
    lowConfidenceCount: number;
    highMediumVolumeSharePct: number;
    catalogueTargetBackedCount: number;
    signalCounts: Record<ForecastSignal, number>;
  };
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatMonthBucket(year: number, month: number): MonthlyBucketInfo {
  const mm = month < 10 ? `0${month}` : `${month}`;
  const monthId = `${year}-${mm}`;
  const mName = MONTH_SHORT[month - 1] || mm;
  return {
    monthId,
    year,
    month,
    label: `${mName} ${year}`,
    shortLabel: `${mName} '${String(year).slice(-2)}`,
  };
}

export function parseMonthIdFromDate(dateStr?: string): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) return null;
  return `${year}-${month < 10 ? '0' + month : month}`;
}

export function parseMonthBucket(monthId: string): MonthlyBucketInfo | null {
  const match = monthId.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) return null;
  return formatMonthBucket(year, month);
}

export function addMonths(monthId: string, delta: number): MonthlyBucketInfo {
  const parsed = parseMonthBucket(monthId);
  if (!parsed) return formatMonthBucket(2026, 1);
  const totalMonths = parsed.year * 12 + (parsed.month - 1) + delta;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12 + 12) % 12 + 1;
  return formatMonthBucket(targetYear, targetMonth);
}

export function diffMonths(fromMonthId: string, toMonthId: string): number {
  const a = parseMonthBucket(fromMonthId);
  const b = parseMonthBucket(toMonthId);
  if (!a || !b) return 0;
  return (b.year * 12 + (b.month - 1)) - (a.year * 12 + (a.month - 1));
}

export function enumerateCalendarMonths(startMonthId: string, endMonthId: string, maxSpan = 60): MonthlyBucketInfo[] {
  const totalDiff = diffMonths(startMonthId, endMonthId);
  if (totalDiff < 0) return [];
  const clampedStart = totalDiff >= maxSpan ? addMonths(endMonthId, -(maxSpan - 1)).monthId : startMonthId;
  const span = Math.min(maxSpan - 1, Math.max(0, diffMonths(clampedStart, endMonthId)));
  const result: MonthlyBucketInfo[] = [];
  for (let i = 0; i <= span; i++) {
    result.push(addMonths(clampedStart, i));
  }
  return result;
}

function getOrderFgQty(order: ProductionOrder): number {
  if (order.completedQty != null && order.completedQty > 0) return order.completedQty;
  if (order.status === 'Finish Good' || order.status === 'Completed') return order.quantity || 0;
  return 0;
}

/**
 * Snaps a raw continuous Target ratio (e.g. 2.74T or 0.52T) to realistic PO Target steps.
 * - Full Target Only ('full_only'): rounds to integer 0T, 1T, 2T, 3T...
 * - Smart Half ('smart_half'): uses full integer Targets (1T, 2T...) as standard,
 *   and allows rare 0.5T (50%) steps when:
 *     (a) the model sits in the active half-target band (0.35T..0.68T) so small recurring runs aren't dropped to 0 or doubled, OR
 *     (b) the model has historically placed ~50% Target batches and rawTargets is within ±0.18 of a .5 step.
 */
function snapToTargetSteps(
  rawTargets: number,
  snapMode: TargetSnapMode,
  hasHistoricalHalfTarget: boolean,
  bias: 'nearest' | 'floor' | 'ceil' = 'nearest'
): number {
  if (!isFinite(rawTargets) || rawTargets <= 0.15) return 0;

  if (snapMode === 'full_only') {
    if (bias === 'floor') {
      return rawTargets < 0.5 ? 0 : Math.max(0, Math.floor(rawTargets));
    }
    if (bias === 'ceil') {
      return Math.max(1, Math.ceil(rawTargets));
    }
    return Math.max(0, Math.round(rawTargets));
  }

  // Smart Half-Target (Standard full 1T, rare 0.5T)
  if (bias === 'floor') {
    if (hasHistoricalHalfTarget || rawTargets < 1) {
      return Math.max(0, Math.floor(rawTargets * 2) / 2);
    }
    return Math.max(0, Math.floor(rawTargets));
  }
  if (bias === 'ceil') {
    if (hasHistoricalHalfTarget || rawTargets < 1) {
      return Math.max(0.5, Math.ceil(rawTargets * 2) / 2);
    }
    return Math.max(1, Math.ceil(rawTargets));
  }

  // Nearest: check 0.5T eligibility first
  if (rawTargets >= 0.35 && rawTargets < 0.72) {
    return 0.5;
  }
  const nearestHalf = Math.round(rawTargets * 2) / 2;
  const isHalfStep = Math.abs(nearestHalf % 1) === 0.5;
  if (isHalfStep && hasHistoricalHalfTarget && Math.abs(rawTargets - nearestHalf) <= 0.18) {
    return nearestHalf;
  }

  return Math.max(0, Math.round(rawTargets));
}

export function formatTargetCount(targets: number): string {
  const rounded = Math.round(targets * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}T` : `${rounded}T`;
}

export function resolveDefaultAnchorMonthFromPeriod(
  periodId: string,
  availableAnchorMonths: AnchorMonthOption[]
): string {
  if (availableAnchorMonths.length === 0) {
    const now = new Date();
    return formatMonthBucket(now.getFullYear(), now.getMonth() + 1).monthId;
  }

  if (/^\d{4}-\d{2}$/.test(periodId)) {
    if (availableAnchorMonths.some(m => m.monthId === periodId)) {
      return periodId;
    }
    const prior = availableAnchorMonths.filter(m => m.monthId <= periodId);
    if (prior.length > 0) return prior[prior.length - 1].monthId;
  }

  const qMatch = periodId.match(/^(\d{4})-Q([1-4])$/);
  if (qMatch) {
    const year = Number(qMatch[1]);
    const endMonth = Number(qMatch[2]) * 3;
    const endId = `${year}-${endMonth < 10 ? '0' + endMonth : endMonth}`;
    const inOrBefore = availableAnchorMonths.filter(m => m.monthId <= endId);
    if (inOrBefore.length > 0) return inOrBefore[inOrBefore.length - 1].monthId;
  }

  const yMatch = periodId.match(/^(\d{4})$/);
  if (yMatch) {
    const endId = `${yMatch[1]}-12`;
    const inOrBefore = availableAnchorMonths.filter(m => m.monthId <= endId);
    if (inOrBefore.length > 0) return inOrBefore[inOrBefore.length - 1].monthId;
  }

  return availableAnchorMonths[availableAnchorMonths.length - 1].monthId;
}

export function computeDemandForecast({
  allOrders,
  catalogue,
  modelLeadTimes,
  offDays = [],
  ovtDays = [],
  adjustForWorkdays = true,
  workdayOverrides,
  lookbackWindow,
  horizon,
  method,
  targetSnapMode = 'smart_half',
  anchorMonthId,
  lineFilter,
  qtyBasis,
}: {
  allOrders: ProductionOrder[];
  catalogue: ModelCatalogueItem[];
  modelLeadTimes?: ModelLeadTimesMap;
  offDays?: string[];
  ovtDays?: string[];
  adjustForWorkdays?: boolean;
  workdayOverrides?: Record<string, number>;
  lookbackWindow: ForecastLookbackWindow;
  horizon: ForecastHorizon;
  method: ForecastMethod;
  targetSnapMode?: TargetSnapMode;
  anchorMonthId?: string;
  lineFilter: 'All' | 'Line 1' | 'Line 2' | 'Line 3';
  qtyBasis: 'order_qty' | 'fg_delivered';
}): ForecastEngineResult {
  const anchorMonthTotals = new Map<string, { volume: number; count: number }>();

  interface InternalModelAcc {
    modelName: string;
    orders: ProductionOrder[];
    volByMonth: Record<string, number>;
    runsByMonth: Record<string, number>;
    line1VolByMonth: Record<string, number>;
    line2VolByMonth: Record<string, number>;
    line3VolByMonth: Record<string, number>;
    earliestMonthId: string | null;
    lines: Set<string>;
    customers: Set<string>;
    recentPrices: number[];
  }

  const modelMap = new Map<string, InternalModelAcc>();

  allOrders.forEach(order => {
    const mId = parseMonthIdFromDate(order.dueDate || order.startDate);
    if (!mId) return;

    const oLine = order.line || 'Line 2';
    if (lineFilter !== 'All' && oLine !== lineFilter) return;

    const vol = qtyBasis === 'fg_delivered' ? getOrderFgQty(order) : (order.quantity || 0);
    if (qtyBasis === 'fg_delivered' && vol <= 0) return;
    if (vol <= 0) return;

    const existingM = anchorMonthTotals.get(mId) || { volume: 0, count: 0 };
    existingM.volume += vol;
    existingM.count += 1;
    anchorMonthTotals.set(mId, existingM);

    const style = (order.styleCode || '').trim();
    if (!style) return;
    const normKey = style.toUpperCase();

    let acc = modelMap.get(normKey);
    if (!acc) {
      acc = {
        modelName: style,
        orders: [],
        volByMonth: {},
        runsByMonth: {},
        line1VolByMonth: {},
        line2VolByMonth: {},
        line3VolByMonth: {},
        earliestMonthId: mId,
        lines: new Set<string>(),
        customers: new Set<string>(),
        recentPrices: [],
      };
      modelMap.set(normKey, acc);
    }

    acc.orders.push(order);
    acc.volByMonth[mId] = (acc.volByMonth[mId] || 0) + vol;
    acc.runsByMonth[mId] = (acc.runsByMonth[mId] || 0) + 1;
    if (oLine === 'Line 1') {
      acc.line1VolByMonth[mId] = (acc.line1VolByMonth[mId] || 0) + vol;
    } else if (oLine === 'Line 3') {
      acc.line3VolByMonth[mId] = (acc.line3VolByMonth[mId] || 0) + vol;
    } else {
      acc.line2VolByMonth[mId] = (acc.line2VolByMonth[mId] || 0) + vol;
    }

    if (!acc.earliestMonthId || mId < acc.earliestMonthId) {
      acc.earliestMonthId = mId;
    }
    if (order.line) acc.lines.add(order.line);
    if (order.customer) acc.customers.add(order.customer);
    if (typeof order.price === 'number' && order.price > 0) {
      acc.recentPrices.push(order.price);
    }
  });

  const sortedAnchorMonthIds = Array.from(anchorMonthTotals.keys()).sort();
  const availableAnchorMonths: AnchorMonthOption[] = sortedAnchorMonthIds.map(mId => {
    const b = parseMonthBucket(mId)!;
    const tot = anchorMonthTotals.get(mId)!;
    return {
      ...b,
      totalVolume: tot.volume,
      orderCount: tot.count,
    };
  });

  const effectiveAnchorId =
    anchorMonthId && sortedAnchorMonthIds.includes(anchorMonthId)
      ? anchorMonthId
      : sortedAnchorMonthIds[sortedAnchorMonthIds.length - 1] ||
        formatMonthBucket(new Date().getFullYear(), new Date().getMonth() + 1).monthId;

  const anchorMonth = parseMonthBucket(effectiveAnchorId) || formatMonthBucket(2026, 1);
  const earliestGlobalMonthId = sortedAnchorMonthIds[0] || effectiveAnchorId;

  let windowStartMonthId = effectiveAnchorId;
  if (lookbackWindow === '3m') {
    windowStartMonthId = addMonths(effectiveAnchorId, -2).monthId;
  } else if (lookbackWindow === '6m') {
    windowStartMonthId = addMonths(effectiveAnchorId, -5).monthId;
  } else if (lookbackWindow === '12m') {
    windowStartMonthId = addMonths(effectiveAnchorId, -11).monthId;
  } else {
    windowStartMonthId = earliestGlobalMonthId <= effectiveAnchorId ? earliestGlobalMonthId : effectiveAnchorId;
  }

  if (earliestGlobalMonthId && windowStartMonthId < earliestGlobalMonthId) {
    windowStartMonthId = earliestGlobalMonthId;
  }

  const windowMonthsList = enumerateCalendarMonths(windowStartMonthId, effectiveAnchorId, 48);
  const actualWindowStartMonth = windowMonthsList[0] || anchorMonth;
  const futureMonthsList = [
    addMonths(effectiveAnchorId, 1),
    addMonths(effectiveAnchorId, 2),
    addMonths(effectiveAnchorId, 3),
  ];

  const horizonCount = horizon === '1m' ? 1 : 3;
  const activeLinesCount = lineFilter === 'All' ? 3 : 1;

  const workdaysByMonthId: Record<string, number> = {};
  [...windowMonthsList, ...futureMonthsList].forEach(m => {
    if (workdaysByMonthId[m.monthId] === undefined) {
      const overrideVal = workdayOverrides?.[m.monthId];
      workdaysByMonthId[m.monthId] =
        typeof overrideVal === 'number' && Number.isFinite(overrideVal) && overrideVal > 0
          ? Math.min(31, Math.max(1, Math.round(overrideVal)))
          : countWorkingDaysInMonth(m.year, m.month, offDays, ovtDays);
    }
  });

  const forecasts: ModelDemandForecast[] = [];

  modelMap.forEach((acc, normKey) => {
    // Compute preliminary window metrics & matching catalogue target
    const rawWindowTotal = windowMonthsList.reduce(
      (sum, m) => sum + (acc.volByMonth[m.monthId] || 0),
      0
    );
    if (rawWindowTotal <= 0) return;

    const catItem =
      catalogue.find(c => c.name.toUpperCase().trim() === normKey) ||
      findMatchingCatalogueModel({ styleCode: acc.modelName, orderNumber: '' }, catalogue);
    const tags = getModelTags(acc.modelName, modelLeadTimes, catalogue);

    const hasCatalogueTarget = Boolean(
      catItem && typeof catItem.targetQty === 'number' && catItem.targetQty > 0
    );
    const windowRuns = windowMonthsList.reduce(
      (sum, m) => sum + (acc.runsByMonth[m.monthId] || 0),
      0
    );
    const avgBatchSize = windowRuns > 0 ? Math.round(rawWindowTotal / windowRuns) : 0;

    // 1 Target unit anchor (prefer Catalogue targetQty; fallback to historical avg batch size)
    const unitTargetQty = hasCatalogueTarget
      ? catItem!.targetQty
      : avgBatchSize > 0
        ? avgBatchSize
        : rawWindowTotal;

    const windowMonths: ModelHistoricalMonthPoint[] = windowMonthsList.map(m => {
      const vol = acc.volByMonth[m.monthId] || 0;
      return {
        monthId: m.monthId,
        label: m.label,
        shortLabel: m.shortLabel,
        volume: vol,
        targets: unitTargetQty > 0 ? Math.round((vol / unitTargetQty) * 10) / 10 : 0,
        runs: acc.runsByMonth[m.monthId] || 0,
      };
    });

    const firstOrderUpToAnchor =
      acc.earliestMonthId && acc.earliestMonthId <= effectiveAnchorId
        ? acc.earliestMonthId
        : null;

    let observedStartIdx = 0;
    if (firstOrderUpToAnchor && firstOrderUpToAnchor > actualWindowStartMonth.monthId) {
      const idx = windowMonths.findIndex(m => m.monthId >= firstOrderUpToAnchor);
      if (idx > 0) observedStartIdx = idx;
    }

    const observedSlice = windowMonths.slice(observedStartIdx);
    const k = observedSlice.length;
    const observedVolumes = observedSlice.map(m => m.volume);
    const activeMonthsCount = observedVolumes.filter(v => v > 0).length;
    const consistencyPct = k > 0 ? Math.round((activeMonthsCount / k) * 100) : 0;

    const lastMonthVolume = windowMonths[windowMonths.length - 1]?.volume || 0;
    const lastMonthTargets = windowMonths[windowMonths.length - 1]?.targets || 0;
    const prevMonthVolume =
      windowMonths.length >= 2 ? windowMonths[windowMonths.length - 2]?.volume || 0 : 0;

    // Check if the style historically uses ~50% Target batches (0.4T - 0.6T or 1.4T - 1.6T)
    const windowMonthSet = new Set(windowMonthsList.map(m => m.monthId));
    const windowOrders = acc.orders.filter(o => {
      const mId = parseMonthIdFromDate(o.dueDate || o.startDate);
      return mId ? windowMonthSet.has(mId) : false;
    });

    const hasHistoricalHalfTarget =
      unitTargetQty > 0 &&
      windowOrders.some(o => {
        const qty = qtyBasis === 'fg_delivered' ? getOrderFgQty(o) : (o.quantity || 0);
        if (qty <= 0) return false;
        const ratio = qty / unitTargetQty;
        const frac = ratio % 1;
        return (frac >= 0.38 && frac <= 0.62) || ratio === 0.5;
      });

    let trailingZeroMonths = 0;
    for (let i = observedVolumes.length - 1; i >= 0; i--) {
      if (observedVolumes[i] === 0) trailingZeroMonths += 1;
      else break;
    }

    const simpleAvgMonthly = k > 0 ? rawWindowTotal / k : 0;
    const simpleAvgTargetsMonthly =
      unitTargetQty > 0 ? Math.round((simpleAvgMonthly / unitTargetQty) * 10) / 10 : 0;

    let weightSum = 0;
    let weightedSum = 0;
    observedVolumes.forEach((v, idx) => {
      const w = idx + 1;
      weightSum += w;
      weightedSum += v * w;
    });
    const weightedAvgMonthly = weightSum > 0 ? weightedSum / weightSum : simpleAvgMonthly;

    // OLS linear trend over observedSlice
    let monthlySlope = 0;
    let olsIntercept = simpleAvgMonthly;
    let rSquared = 0;
    let residualStdErr = 0;

    if (k >= 2) {
      const meanT = (k - 1) / 2;
      const meanY = simpleAvgMonthly;
      let ssTT = 0;
      let ssTY = 0;
      let ssYY = 0;
      observedVolumes.forEach((y, t) => {
        const dt = t - meanT;
        const dy = y - meanY;
        ssTT += dt * dt;
        ssTY += dt * dy;
        ssYY += dy * dy;
      });
      if (ssTT > 0) {
        monthlySlope = ssTY / ssTT;
        olsIntercept = meanY - monthlySlope * meanT;
      }
      let ssRes = 0;
      observedVolumes.forEach((y, t) => {
        const yHat = olsIntercept + monthlySlope * t;
        ssRes += Math.pow(y - yHat, 2);
      });
      rSquared = ssYY > 0 ? Math.max(0, Math.min(1, 1 - ssRes / ssYY)) : 1;
      residualStdErr = k > 2 ? Math.sqrt(ssRes / (k - 2)) : Math.sqrt(ssRes / k);
    }

    const variance =
      k > 1
        ? observedVolumes.reduce((sum, v) => sum + Math.pow(v - simpleAvgMonthly, 2), 0) / k
        : 0;
    const stdDev = Math.sqrt(variance);
    const cvPct = simpleAvgMonthly > 0 ? Math.round((stdDev / simpleAvgMonthly) * 100) : 0;
    const slopePctPerMonth =
      simpleAvgMonthly > 0
        ? Math.max(-100, Math.min(150, Math.round((monthlySlope / simpleAvgMonthly) * 1000) / 10))
        : 0;

    const maxAllowedSlope = simpleAvgMonthly * 0.45;
    const clampedSlope = Math.max(-maxAllowedSlope, Math.min(maxAllowedSlope, monthlySlope));

    let activityDecay = 1;
    if (trailingZeroMonths >= 4) activityDecay = 0.08;
    else if (trailingZeroMonths === 3) activityDecay = 0.2;
    else if (trailingZeroMonths === 2) activityDecay = 0.45;
    else if (trailingZeroMonths === 1 && k >= 3 && consistencyPct < 60) activityDecay = 0.72;

    const olsAtEnd = Math.max(0, olsIntercept + clampedSlope * Math.max(0, k - 1));
    const trendTrust = k >= 3 ? Math.min(0.85, Math.max(0.2, rSquared)) : k === 2 ? 0.3 : 0;
    const adaptiveEndLevel = Math.max(0, trendTrust * olsAtEnd + (1 - trendTrust) * weightedAvgMonthly);

    const baseErrorScale =
      k >= 3
        ? Math.max(Math.min(stdDev, residualStdErr * 1.1) * 0.85, weightedAvgMonthly * 0.1)
        : k === 2
          ? Math.max(stdDev * 0.7, weightedAvgMonthly * 0.18)
          : simpleAvgMonthly * 0.35;

    const observedWorkdaysSum = observedSlice.reduce(
      (sum, wm) => sum + (workdaysByMonthId[wm.monthId] ?? 20),
      0
    );
    const avgObservedWorkdays =
      observedSlice.length > 0 && observedWorkdaysSum > 0
        ? observedWorkdaysSum / observedSlice.length
        : 20;

    const damping = 0.65;
    const projectedMonths: ForecastProjectedMonth[] = futureMonthsList.map((fm, idx) => {
      const step = idx + 1;
      let rawExpected = 0;

      if (method === 'simple') {
        rawExpected = simpleAvgMonthly * activityDecay;
      } else if (method === 'weighted') {
        rawExpected = weightedAvgMonthly * activityDecay;
      } else {
        let dampedSlopeSum = 0;
        for (let s = 1; s <= step; s++) {
          dampedSlopeSum += Math.pow(damping, s);
        }
        rawExpected = Math.max(0, adaptiveEndLevel + clampedSlope * dampedSlopeSum) * activityDecay;
      }

      const fmWorkdays = workdaysByMonthId[fm.monthId] ?? 20;
      const rawPaceFactor =
        adjustForWorkdays && avgObservedWorkdays > 0
          ? fmWorkdays / avgObservedWorkdays
          : 1;
      const paceFactor = Math.round(Math.max(0.4, Math.min(1.6, rawPaceFactor)) * 1000) / 1000;

      const pacedRawExpected = rawExpected * paceFactor;
      const rawRounded = Math.max(0, Math.round(pacedRawExpected));
      const pacedErrorScale = baseErrorScale * paceFactor;
      const margin = Math.max(rawRounded * 0.1, pacedErrorScale * Math.sqrt(step));
      const rawLow = rawRounded === 0 ? 0 : Math.max(0, rawRounded - margin);
      const rawHigh = rawRounded === 0 ? pacedErrorScale * 0.35 : rawRounded + margin;

      // Quantize to Target Units (1 Target = unitTargetQty)
      const safeTarget = unitTargetQty > 0 ? unitTargetQty : 1;
      const expectedTargets = snapToTargetSteps(
        rawRounded / safeTarget,
        targetSnapMode,
        hasHistoricalHalfTarget,
        'nearest'
      );
      const expected = Math.round(expectedTargets * safeTarget);

      let lowTargets = snapToTargetSteps(
        rawLow / safeTarget,
        targetSnapMode,
        hasHistoricalHalfTarget,
        'floor'
      );
      if (lowTargets > expectedTargets) lowTargets = expectedTargets;
      const low = Math.round(lowTargets * safeTarget);

      let highTargets = snapToTargetSteps(
        rawHigh / safeTarget,
        targetSnapMode,
        hasHistoricalHalfTarget,
        'ceil'
      );
      if (expectedTargets === 0 && rawHigh / safeTarget < 0.25) {
        highTargets = 0;
      } else if (highTargets < expectedTargets) {
        highTargets = expectedTargets;
      }
      const high = Math.round(highTargets * safeTarget);

      return {
        monthId: fm.monthId,
        label: fm.label,
        shortLabel: fm.shortLabel,
        workdays: fmWorkdays,
        paceFactor,
        rawExpected: rawRounded,
        expectedTargets,
        expected,
        lowTargets,
        low,
        highTargets,
        high,
        isHalfTargetStep: Math.abs(expectedTargets % 1) === 0.5,
        stepIndex: step,
      };
    });

    const selectedProjections = projectedMonths.slice(0, horizonCount);
    const forecastVolume = selectedProjections.reduce((sum, p) => sum + p.expected, 0);
    const forecastTargets =
      Math.round(selectedProjections.reduce((sum, p) => sum + p.expectedTargets, 0) * 10) / 10;
    const rawForecastVolume = selectedProjections.reduce((sum, p) => sum + p.rawExpected, 0);
    const forecastLow = selectedProjections.reduce((sum, p) => sum + p.low, 0);
    const forecastHigh = selectedProjections.reduce((sum, p) => sum + p.high, 0);
    const forecastLowTargets =
      Math.round(selectedProjections.reduce((sum, p) => sum + p.lowTargets, 0) * 10) / 10;
    const forecastHighTargets =
      Math.round(selectedProjections.reduce((sum, p) => sum + p.highTargets, 0) * 10) / 10;
    const hasHalfTargetForecast = selectedProjections.some(p => p.isHalfTargetStep);

    const baselineComparableVolume = Math.round(simpleAvgMonthly * horizonCount);
    const deltaVsAvg = forecastVolume - baselineComparableVolume;
    const deltaVsAvgPct =
      baselineComparableVolume > 0
        ? Math.round((deltaVsAvg / baselineComparableVolume) * 1000) / 10
        : forecastVolume > 0
          ? 100
          : 0;
    const deltaVsLastMonth =
      horizonCount === 1
        ? forecastVolume - lastMonthVolume
        : forecastVolume - lastMonthVolume * horizonCount;

    const totalHistoryMonths = firstOrderUpToAnchor
      ? Math.max(1, diffMonths(firstOrderUpToAnchor, effectiveAnchorId) + 1)
      : k;

    let signal: ForecastSignal = 'steady';
    if (totalHistoryMonths <= 2 && activeMonthsCount <= 2) {
      signal = 'new_style';
    } else if (trailingZeroMonths >= 2 || (trailingZeroMonths === 1 && lastMonthVolume === 0 && k >= 2)) {
      signal = 'dormant';
    } else if (slopePctPerMonth >= 8 && consistencyPct >= 50 && forecastVolume > 0) {
      signal = 'rising';
    } else if (slopePctPerMonth <= -8) {
      signal = 'cooling';
    } else {
      signal = 'steady';
    }

    let confidence: ForecastConfidence = 'medium';
    let confidenceReason = '';
    if (k < 2 || activeMonthsCount <= 1) {
      confidence = 'low';
      confidenceReason = 'Only 1 active month observed';
    } else if (trailingZeroMonths >= 2) {
      confidence = 'low';
      confidenceReason = `Silent for last ${trailingZeroMonths} months`;
    } else if (k >= 3 && consistencyPct >= 75 && cvPct <= 35 && trailingZeroMonths === 0) {
      confidence = 'high';
      confidenceReason = `${activeMonthsCount}/${k} mo consistent · ±${cvPct}% var`;
    } else if (consistencyPct >= 50 && cvPct <= 65) {
      confidence = 'medium';
      confidenceReason = `${activeMonthsCount}/${k} mo active · ±${cvPct}% var`;
    } else {
      confidence = 'low';
      confidenceReason =
        cvPct > 65
          ? `High swing (±${cvPct}% var)`
          : `Sporadic (${activeMonthsCount}/${k} mo active)`;
    }

    // With Target-aligned quantities, each integer 1T corresponds to 1 standard target PO run (and 0.5T -> 1 half-target PO run)
    const recommendedRuns = selectedProjections.reduce(
      (sum, p) => sum + (p.expectedTargets > 0 ? Math.max(1, Math.ceil(p.expectedTargets)) : 0),
      0
    );

    const unitPrice =
      catItem && typeof catItem.price === 'number' && catItem.price > 0
        ? catItem.price
        : acc.recentPrices.length > 0
          ? acc.recentPrices[acc.recentPrices.length - 1]
          : undefined;
    const estimatedRevenue = unitPrice ? Math.round(forecastVolume * unitPrice) : 0;

    let l1Vol = 0;
    let l2Vol = 0;
    let l3Vol = 0;
    windowMonthsList.forEach(m => {
      l1Vol += acc.line1VolByMonth[m.monthId] || 0;
      l2Vol += acc.line2VolByMonth[m.monthId] || 0;
      l3Vol += acc.line3VolByMonth[m.monthId] || 0;
    });
    const totalLineVol = l1Vol + l2Vol + l3Vol;
    const line1SharePct = totalLineVol > 0 ? Math.round((l1Vol / totalLineVol) * 100) : 0;
    const line2SharePct = totalLineVol > 0 ? Math.min(100 - line1SharePct, Math.round((l2Vol / totalLineVol) * 100)) : 0;
    const line3SharePct = totalLineVol > 0 ? Math.max(0, 100 - line1SharePct - line2SharePct) : 0;

    forecasts.push({
      modelName: acc.modelName,
      catalogueItem: catItem,
      tags,
      customers: Array.from(acc.customers),
      lines: Array.from(acc.lines),
      line1SharePct,
      line2SharePct,
      line3SharePct,
      unitTargetQty,
      hasCatalogueTarget,
      hasHistoricalHalfTarget,
      avgBatchSize,
      unitPrice,
      windowMonths,
      firstActiveMonthId: firstOrderUpToAnchor,
      totalHistoryMonths,
      effectiveMonthsCount: k,
      activeMonthsCount,
      consistencyPct,
      lastMonthVolume,
      lastMonthTargets,
      prevMonthVolume,
      windowTotalVolume: rawWindowTotal,
      simpleAvgMonthly: Math.round(simpleAvgMonthly),
      simpleAvgTargetsMonthly,
      weightedAvgMonthly: Math.round(weightedAvgMonthly),
      monthlySlope: Math.round(monthlySlope),
      slopePctPerMonth,
      cvPct,
      rSquared: Math.round(rSquared * 100) / 100,
      projectedMonths,
      forecastVolume,
      forecastTargets,
      rawForecastVolume,
      forecastLow,
      forecastHigh,
      forecastLowTargets,
      forecastHighTargets,
      hasHalfTargetForecast,
      baselineComparableVolume,
      deltaVsAvg,
      deltaVsAvgPct,
      deltaVsLastMonth,
      recommendedRuns,
      estimatedRevenue,
      confidence,
      confidenceReason,
      signal,
      allHistoricalOrders: acc.orders,
      windowOrders,
      monthlyVolumesMap: acc.volByMonth,
    });
  });

  forecasts.sort((a, b) => {
    if (b.forecastVolume !== a.forecastVolume) return b.forecastVolume - a.forecastVolume;
    if (b.windowTotalVolume !== a.windowTotalVolume) return b.windowTotalVolume - a.windowTotalVolume;
    return a.modelName.localeCompare(b.modelName);
  });

  const historicalTimeline: AggregateTimelinePoint[] = windowMonthsList.map(m => {
    let actualVol = 0;
    let runs = 0;
    let l1Vol = 0;
    let l2Vol = 0;
    let l3Vol = 0;

    modelMap.forEach(acc => {
      actualVol += acc.volByMonth[m.monthId] || 0;
      runs += acc.runsByMonth[m.monthId] || 0;
      l1Vol += acc.line1VolByMonth[m.monthId] || 0;
      l2Vol += acc.line2VolByMonth[m.monthId] || 0;
      l3Vol += acc.line3VolByMonth[m.monthId] || 0;
    });

    const workdays = workdaysByMonthId[m.monthId] ?? 20;
    const capacityPOs = workdays * activeLinesCount;
    const poUtilizationPct = capacityPOs > 0 ? Math.round((runs / capacityPOs) * 1000) / 10 : 0;

    return {
      monthId: m.monthId,
      label: m.label,
      shortLabel: m.shortLabel,
      isForecast: false,
      workdays,
      capacityPOs,
      poUtilizationPct,
      poGap: runs - capacityPOs,
      actualVolume: actualVol,
      forecastVolume: 0,
      forecastTargets: 0,
      lowVolume: 0,
      highVolume: 0,
      runs,
      line1Volume: l1Vol,
      line2Volume: l2Vol,
      line3Volume: l3Vol,
    };
  });

  const futureMonthsCapacity: ForecastHorizonCapacityMonth[] = [];

  const projectedTimeline: AggregateTimelinePoint[] = futureMonthsList
    .slice(0, horizonCount)
    .map((fm, idx) => {
      let expected = 0;
      let expectedTargets = 0;
      let low = 0;
      let high = 0;
      let runs = 0;
      let l1Vol = 0;
      let l2Vol = 0;
      let l3Vol = 0;
      let rawL1Runs = 0;
      let rawL2Runs = 0;

      forecasts.forEach(model => {
        const pm = model.projectedMonths[idx];
        if (!pm) return;
        expected += pm.expected;
        expectedTargets += pm.expectedTargets;
        low += pm.low;
        high += pm.high;
        const pmRuns = pm.expectedTargets > 0 ? Math.max(1, Math.ceil(pm.expectedTargets)) : 0;
        runs += pmRuns;
        rawL1Runs += (pmRuns * model.line1SharePct) / 100;
        rawL2Runs += (pmRuns * model.line2SharePct) / 100;
        l1Vol += Math.round((pm.expected * model.line1SharePct) / 100);
        l2Vol += Math.round((pm.expected * model.line2SharePct) / 100);
        l3Vol += Math.round((pm.expected * model.line3SharePct) / 100);
      });

      const workdays = workdaysByMonthId[fm.monthId] ?? 20;
      const capacityPOs = workdays * activeLinesCount;
      const poUtilizationPct = capacityPOs > 0 ? Math.round((runs / capacityPOs) * 1000) / 10 : 0;
      const poGap = runs - capacityPOs;

      const predictedLine1POs =
        lineFilter === 'Line 1' ? runs : lineFilter === 'All' ? Math.round(rawL1Runs) : 0;
      const predictedLine2POs =
        lineFilter === 'Line 2'
          ? runs
          : lineFilter === 'All'
            ? Math.min(Math.round(rawL2Runs), Math.max(0, runs - predictedLine1POs))
            : 0;
      const predictedLine3POs =
        lineFilter === 'Line 3'
          ? runs
          : lineFilter === 'All'
            ? Math.max(0, runs - predictedLine1POs - predictedLine2POs)
            : 0;

      futureMonthsCapacity.push({
        monthId: fm.monthId,
        label: fm.label,
        shortLabel: fm.shortLabel,
        workdays,
        activeLinesCount,
        fullCapacityPOs: capacityPOs,
        line1CapacityPOs: lineFilter === 'All' || lineFilter === 'Line 1' ? workdays : 0,
        line2CapacityPOs: lineFilter === 'All' || lineFilter === 'Line 2' ? workdays : 0,
        line3CapacityPOs: lineFilter === 'All' || lineFilter === 'Line 3' ? workdays : 0,
        predictedPOs: runs,
        predictedLine1POs,
        predictedLine2POs,
        predictedLine3POs,
        forecastVolume: expected,
        forecastTargets: Math.round(expectedTargets * 10) / 10,
        utilizationPct: poUtilizationPct,
        gapPOs: poGap,
      });

      return {
        monthId: fm.monthId,
        label: fm.label,
        shortLabel: fm.shortLabel,
        isForecast: true,
        workdays,
        capacityPOs,
        poUtilizationPct,
        poGap,
        actualVolume: 0,
        forecastVolume: expected,
        forecastTargets: Math.round(expectedTargets * 10) / 10,
        lowVolume: low,
        highVolume: high,
        runs,
        line1Volume: l1Vol,
        line2Volume: l2Vol,
        line3Volume: l3Vol,
      };
    });

  const aggregateTimeline = [...historicalTimeline, ...projectedTimeline];

  const totalForecastVolume = forecasts.reduce((s, m) => s + m.forecastVolume, 0);
  const totalForecastTargets =
    Math.round(forecasts.reduce((s, m) => s + m.forecastTargets, 0) * 10) / 10;
  const totalForecastLow = forecasts.reduce((s, m) => s + m.forecastLow, 0);
  const totalForecastHigh = forecasts.reduce((s, m) => s + m.forecastHigh, 0);
  const totalWindowActual = historicalTimeline.reduce((s, p) => s + p.actualVolume, 0);
  const trailingMonthlyAvg =
    historicalTimeline.length > 0 ? Math.round(totalWindowActual / historicalTimeline.length) : 0;
  const totalBaselineComparable = trailingMonthlyAvg * horizonCount;
  const totalDeltaVsAvg = totalForecastVolume - totalBaselineComparable;
  const totalDeltaVsAvgPct =
    totalBaselineComparable > 0
      ? Math.round((totalDeltaVsAvg / totalBaselineComparable) * 1000) / 10
      : totalForecastVolume > 0
        ? 100
        : 0;
  const lastMonthActualTotal =
    historicalTimeline.length > 0
      ? historicalTimeline[historicalTimeline.length - 1].actualVolume
      : 0;

  const totalWindowRuns = historicalTimeline.reduce((s, p) => s + p.runs, 0);
  const trailingMonthlyAvgRuns =
    historicalTimeline.length > 0
      ? Math.round((totalWindowRuns / historicalTimeline.length) * 10) / 10
      : 0;
  const lastMonthActualRuns =
    historicalTimeline.length > 0
      ? historicalTimeline[historicalTimeline.length - 1].runs
      : 0;

  const trailingAvgWorkdays =
    historicalTimeline.length > 0
      ? Math.round(
          (historicalTimeline.reduce((s, p) => s + p.workdays, 0) / historicalTimeline.length) * 10
        ) / 10
      : 0;
  const forecastWorkdays = futureMonthsCapacity.reduce((s, m) => s + m.workdays, 0);
  const fullCapacityPOs = forecastWorkdays * activeLinesCount;
  const line1CapacityPOs = lineFilter === 'All' || lineFilter === 'Line 1' ? forecastWorkdays : 0;
  const line2CapacityPOs = lineFilter === 'All' || lineFilter === 'Line 2' ? forecastWorkdays : 0;
  const line3CapacityPOs = lineFilter === 'All' || lineFilter === 'Line 3' ? forecastWorkdays : 0;

  const totalRecommendedRuns = forecasts.reduce((s, m) => s + m.recommendedRuns, 0);
  const capacityUtilizationPct =
    fullCapacityPOs > 0 ? Math.round((totalRecommendedRuns / fullCapacityPOs) * 1000) / 10 : 0;
  const capacityGapPOs = totalRecommendedRuns - fullCapacityPOs;

  const totalRecommendedRunsLow = forecasts.reduce((s, m) => {
    const horizonProj = m.projectedMonths.slice(0, horizonCount);
    return (
      s +
      horizonProj.reduce(
        (accR, p) => accR + (p.lowTargets > 0 ? Math.max(1, Math.ceil(p.lowTargets)) : 0),
        0
      )
    );
  }, 0);
  const totalRecommendedRunsHigh = forecasts.reduce((s, m) => {
    const horizonProj = m.projectedMonths.slice(0, horizonCount);
    return (
      s +
      horizonProj.reduce(
        (accR, p) => accR + (p.highTargets > 0 ? Math.max(1, Math.ceil(p.highTargets)) : 0),
        0
      )
    );
  }, 0);
  const predictedActiveStylesCount = forecasts.filter(m => m.recommendedRuns > 0).length;
  const totalEstimatedRevenue = forecasts.reduce((s, m) => s + m.estimatedRevenue, 0);

  let projectedLine1Volume = 0;
  let projectedLine2Volume = 0;
  let projectedLine3Volume = 0;
  let rawLine1Runs = 0;
  let rawLine2Runs = 0;
  forecasts.forEach(m => {
    projectedLine1Volume += Math.round((m.forecastVolume * m.line1SharePct) / 100);
    projectedLine2Volume += Math.round((m.forecastVolume * m.line2SharePct) / 100);
    projectedLine3Volume += Math.round((m.forecastVolume * m.line3SharePct) / 100);
    rawLine1Runs += (m.recommendedRuns * m.line1SharePct) / 100;
    rawLine2Runs += (m.recommendedRuns * m.line2SharePct) / 100;
  });
  const projLineTotal = projectedLine1Volume + projectedLine2Volume + projectedLine3Volume;
  const line1SharePct = projLineTotal > 0 ? Math.round((projectedLine1Volume / projLineTotal) * 100) : 0;
  const line2SharePct = projLineTotal > 0 ? Math.min(100 - line1SharePct, Math.round((projectedLine2Volume / projLineTotal) * 100)) : 0;
  const line3SharePct = projLineTotal > 0 ? Math.max(0, 100 - line1SharePct - line2SharePct) : 0;
  const projectedLine1Runs =
    lineFilter === 'Line 1'
      ? totalRecommendedRuns
      : lineFilter === 'All'
        ? Math.round(rawLine1Runs)
        : 0;
  const projectedLine2Runs =
    lineFilter === 'Line 2'
      ? totalRecommendedRuns
      : lineFilter === 'All'
        ? Math.min(Math.round(rawLine2Runs), Math.max(0, totalRecommendedRuns - projectedLine1Runs))
        : 0;
  const projectedLine3Runs =
    lineFilter === 'Line 3'
      ? totalRecommendedRuns
      : lineFilter === 'All'
        ? Math.max(0, totalRecommendedRuns - projectedLine1Runs - projectedLine2Runs)
        : 0;

  const highConfidenceCount = forecasts.filter(m => m.confidence === 'high').length;
  const mediumConfidenceCount = forecasts.filter(m => m.confidence === 'medium').length;
  const lowConfidenceCount = forecasts.filter(m => m.confidence === 'low').length;
  const catalogueTargetBackedCount = forecasts.filter(m => m.hasCatalogueTarget).length;

  const highMediumVol = forecasts
    .filter(m => m.confidence === 'high' || m.confidence === 'medium')
    .reduce((s, m) => s + m.forecastVolume, 0);
  const highMediumVolumeSharePct =
    totalForecastVolume > 0 ? Math.round((highMediumVol / totalForecastVolume) * 100) : 0;

  const signalCounts: Record<ForecastSignal, number> = {
    rising: 0,
    steady: 0,
    cooling: 0,
    dormant: 0,
    new_style: 0,
  };
  forecasts.forEach(m => {
    signalCounts[m.signal] += 1;
  });

  return {
    anchorMonth,
    windowStartMonth: actualWindowStartMonth,
    windowMonthsList,
    futureMonthsList: futureMonthsList.slice(0, horizonCount),
    futureMonthsCapacity,
    availableAnchorMonths,
    models: forecasts,
    aggregateTimeline,
    summary: {
      totalModelsCount: forecasts.length,
      totalForecastVolume,
      totalForecastTargets,
      totalForecastLow,
      totalForecastHigh,
      totalBaselineComparable,
      totalDeltaVsAvg,
      totalDeltaVsAvgPct,
      trailingMonthlyAvg,
      lastMonthActualTotal,
      totalRecommendedRuns,
      totalRecommendedRunsLow,
      totalRecommendedRunsHigh,
      trailingMonthlyAvgRuns,
      lastMonthActualRuns,
      projectedLine1Runs,
      projectedLine2Runs,
      projectedLine3Runs,
      workdayAdjusted: adjustForWorkdays,
      trailingAvgWorkdays,
      forecastWorkdays,
      activeLinesCount,
      fullCapacityPOs,
      line1CapacityPOs,
      line2CapacityPOs,
      line3CapacityPOs,
      capacityUtilizationPct,
      capacityGapPOs,
      predictedActiveStylesCount,
      projectedLine1Volume,
      projectedLine2Volume,
      projectedLine3Volume,
      line1SharePct,
      line2SharePct,
      line3SharePct,
      totalEstimatedRevenue,
      highConfidenceCount,
      mediumConfidenceCount,
      lowConfidenceCount,
      highMediumVolumeSharePct,
      catalogueTargetBackedCount,
      signalCounts,
    },
  };
}
