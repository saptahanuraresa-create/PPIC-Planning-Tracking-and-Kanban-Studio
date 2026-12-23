import {
  ProductionOrder,
  OvertimeConfigsMap,
  ModelLeadTimesMap,
  ModelCatalogueItem,
  DailyConclusionMetricsSnapshot,
  DailyConclusionsMap,
  MonthlyLoadBreakdownItem,
  PreviousDayComparison
} from '../types';
import { isCmtOrder } from './modelHelper';
import {
  formatLocalDate,
  parseLocalDate,
  isIndonesianBusinessDay,
  INDONESIAN_HOLIDAY_NAMES,
  INDONESIAN_HOLIDAYS_SET,
  calculateStageDueDates,
  countWorkingDaysDifference,
  getBusinessDaysAfter,
  getActualDateFromHistory,
  isCantDeliver,
  isOrderDelivered
} from './dateHelper';

export const FACTORY_CONCLUSION_SNAPSHOT_VERSION = 3;

export interface FactoryDailyConditionSnapshot extends DailyConclusionMetricsSnapshot {
  urgentOverduePOs: {
    orderNumber: string;
    styleCode: string;
    line: string;
    status: string;
    qty: number;
    targetDate: string;
    workingDaysLate: number;
    tags?: string[];
  }[];
  dueTodayOrTomorrowPOs: {
    orderNumber: string;
    styleCode: string;
    line: string;
    status: string;
    qty: number;
    targetDate: string;
  }[];
  nearDueBottleneckPOs: {
    orderNumber: string;
    styleCode: string;
    line: string;
    status: string;
    qty: number;
    targetDate: string;
    workingDaysLeft: number;
    tags?: string[];
  }[];
  sewingDeadlineOverdueCount: number;
  specialProcessPressure: {
    tag: string;
    lots: number;
    pcs: number;
  }[];
  heavyUpcomingDays: {
    date: string;
    totalPcs: number;
    lots: number;
  }[];
  recentDelayRemarks: {
    orderNumber: string;
    remark: string;
  }[];
  cantDeliverReasonsSummary: string[];
}

export function buildFactoryDailySnapshot(params: {
  orders: ProductionOrder[];
  processes: string[];
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  dashboardRemarksMap?: Record<string, string>;
  dailyConclusions?: DailyConclusionsMap;
  targetDateStr?: string;
}): FactoryDailyConditionSnapshot {
  const {
    orders,
    processes,
    offDays = [],
    ovtDays = [],
    ovtConfigs = {},
    modelLeadTimes = {},
    modelCatalogue = [],
    dashboardRemarksMap = {},
    dailyConclusions = {},
    targetDateStr = formatLocalDate(new Date())
  } = params;

  const todayStr = targetDateStr;
  const monthId = todayStr.slice(0, 7);
  const todayDate = parseLocalDate(todayStr);

  // Determine day operational status
  let dayStatus = 'Active Workday';
  const dayOfWeek = todayDate.getDay();
  const isWknd = dayOfWeek === 0 || dayOfWeek === 6;
  const holName = INDONESIAN_HOLIDAY_NAMES[todayStr];
  const isHol = INDONESIAN_HOLIDAYS_SET.has(todayStr) || Boolean(holName);
  const isCustOff = offDays.includes(todayStr);
  const isCustOvt = ovtDays.includes(todayStr);

  if (isCustOff) {
    dayStatus = 'Custom Off Day';
  } else if (isCustOvt) {
    const cfg = ovtConfigs[todayStr];
    const modeLabel = cfg?.adjustSchedule ? 'Planned Workday' : 'Buffer';
    dayStatus = `Overtime Active (${cfg?.stage || 'cutting'} - ${modeLabel})`;
  } else if (isHol) {
    dayStatus = `Indonesian Holiday (${holName || 'National Holiday'})`;
  } else if (isWknd) {
    dayStatus = 'Weekend (OFF)';
  }

  // Workdays breakdown in current month (total, elapsed up to today, remaining from today inclusive)
  const [yNum, mNum] = monthId.split('-').map(Number);
  const lastDayOfMonth = new Date(yNum, mNum, 0).getDate();
  let totalWorkdaysInMonth = 0;
  let elapsedWorkdaysInMonth = 0;
  let remainingWorkdaysInMonth = 0;
  const todayDayNum = todayDate.getDate();

  for (let d = 1; d <= lastDayOfMonth; d++) {
    const dt = new Date(yNum, mNum - 1, d);
    if (isIndonesianBusinessDay(dt, offDays, ovtDays)) {
      totalWorkdaysInMonth += 1;
      if (d <= todayDayNum) elapsedWorkdaysInMonth += 1;
      if (d >= todayDayNum) remainingWorkdaysInMonth += 1;
    }
  }

  // Live non-archived orders
  const nonArchivedOrders = orders.filter(o => !o.isArchived);
  const currentMonthOrders = nonArchivedOrders.filter(o => (o.dueDate || '').startsWith(monthId));
  const scopeOrders = currentMonthOrders.length > 0 ? currentMonthOrders : nonArchivedOrders;

  const activeScopeOrders = scopeOrders.filter(o => !isCantDeliver(o));
  const cantDeliverOrders = scopeOrders.filter(o => isCantDeliver(o));

  const firstProcess = (processes && processes.length > 0 ? processes[0] : 'Cutting').trim().toLowerCase();
  const lastProcess = (processes && processes.length > 0 ? processes[processes.length - 1] : 'Finish Good').trim().toLowerCase();
  const isOrderDone = (o: ProductionOrder) => {
    const st = (o.status || '').trim().toLowerCase();
    const qty = Number(o.quantity) || 0;
    const compQty = Number(o.completedQty) || 0;
    return (
      st === lastProcess ||
      st.includes('finish') ||
      st.includes('selesai') ||
      st.includes('done') ||
      st.includes('complete') ||
      st === 'fg' ||
      (qty > 0 && compQty >= qty) ||
      isOrderDelivered(o)
    );
  };

  const completedOrders = activeScopeOrders.filter(isOrderDone);
  const activeLots = activeScopeOrders.length;
  const activePcs = activeScopeOrders.reduce((s, o) => s + (Number(o.quantity) || 0), 0);
  const completedLots = completedOrders.length;
  const completedPcs = completedOrders.reduce((s, o) => s + (Number(o.quantity) || 0), 0);
  const completionPctPcs = activePcs > 0 ? Math.round((completedPcs / activePcs) * 100) : 0;

  // Workday pacing metrics for current month
  const remainingPcsToFinish = Math.max(0, activePcs - completedPcs);
  const actualDailyPacePcs =
    elapsedWorkdaysInMonth > 0 ? Math.round(completedPcs / elapsedWorkdaysInMonth) : completedPcs;
  const requiredDailyPacePcs =
    remainingWorkdaysInMonth > 0 ? Math.round(remainingPcsToFinish / remainingWorkdaysInMonth) : remainingPcsToFinish;
  const expectedPctByWorkdays =
    totalWorkdaysInMonth > 0 ? Math.round((elapsedWorkdaysInMonth / totalWorkdaysInMonth) * 100) : 0;
  const paceDeltaPct = completionPctPcs - expectedPctByWorkdays;

  // Scope WIP strictly to current-month open orders so unstarted future-month POs (e.g. Dec/Jan)
  // are never misreported as a Cutting bottleneck today.
  const openCurrentOrders = activeScopeOrders.filter(o => !isOrderDone(o));

  // Track future-month queued orders & prior-month unclosed carryover separately for accurate context
  const futureScheduledOrders = nonArchivedOrders.filter(o => {
    const m = (o.dueDate || '').slice(0, 7);
    return m > monthId && !isCantDeliver(o) && !isOrderDone(o);
  });
  const priorMonthCarryoverOrders = nonArchivedOrders.filter(o => {
    const m = (o.dueDate || '').slice(0, 7);
    return m.length === 7 && m < monthId && !isCantDeliver(o) && !isOrderDone(o);
  });

  const futureScheduledLots = futureScheduledOrders.length;
  const futureScheduledPcs = futureScheduledOrders.reduce((s, o) => s + (Number(o.quantity) || 0), 0);
  const priorMonthCarryoverLots = priorMonthCarryoverOrders.length;

  let cuttingLots = 0;
  let cuttingPcs = 0;
  let sewingLots = 0;
  let sewingPcs = 0;

  openCurrentOrders.forEach(o => {
    const st = (o.status || '').trim().toLowerCase();
    const qty = Number(o.quantity) || 0;
    if (st.includes('sew')) {
      sewingLots += 1;
      sewingPcs += qty;
    } else if (!isCmtOrder(o, modelLeadTimes, modelCatalogue) && (st === firstProcess || st.includes('cut') || !st)) {
      cuttingLots += 1;
      cuttingPcs += qty;
    }
  });

  // Overdue, Due Soon, and Near-Due Bottlenecks for current-month open orders (+ immediate prior carryover)
  const riskEvalOrders = [...openCurrentOrders, ...priorMonthCarryoverOrders];
  const urgentOverduePOs: FactoryDailyConditionSnapshot['urgentOverduePOs'] = [];
  const dueTodayOrTomorrowPOs: FactoryDailyConditionSnapshot['dueTodayOrTomorrowPOs'] = [];
  const nearDueBottleneckPOs: FactoryDailyConditionSnapshot['nearDueBottleneckPOs'] = [];

  let overdueCount = 0;
  let overduePcs = 0;
  let dueTodayOrTomorrowCount = 0;
  let nearDueBottleneckCount = 0;
  let sewingDeadlineOverdueCount = 0;

  const lineStatsMap: Record<string, { lots: number; pcs: number; completedPcs: number; overdueCount: number }> = {};
  activeScopeOrders.forEach(o => {
    const lineName = o.line || 'Line 2';
    if (!lineStatsMap[lineName]) {
      lineStatsMap[lineName] = { lots: 0, pcs: 0, completedPcs: 0, overdueCount: 0 };
    }
    lineStatsMap[lineName].lots += 1;
    lineStatsMap[lineName].pcs += Number(o.quantity) || 0;
    if (isOrderDone(o)) {
      lineStatsMap[lineName].completedPcs += Number(o.quantity) || 0;
    }
  });

  riskEvalOrders.forEach(o => {
    const targetDate = o.fgEtaDate || o.dueDate;
    const qty = Number(o.quantity) || 0;
    const lineName = o.line || 'Line 2';
    const statusLower = (o.status || '').toLowerCase();
    const isPreSewing = !statusLower.includes('sew');

    // Check stage plan delay (Cutting overdue to enter Sewing)
    if (o.dueDate) {
      const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays, o.styleCode, modelLeadTimes, ovtConfigs);
      const sewDue = o.sewingDueDate || stages.sewingDueDate;
      if (isPreSewing && sewDue && sewDue < todayStr) {
        sewingDeadlineOverdueCount += 1;
      }
    }

    if (!targetDate) return;

    // Positive if targetDate > todayStr (working days left); negative if overdue
    const workingDelta = targetDate === todayStr
      ? 0
      : targetDate > todayStr
        ? countWorkingDaysDifference(targetDate, todayStr, offDays, ovtDays)
        : countWorkingDaysDifference(targetDate, todayStr, offDays, ovtDays);

    if (targetDate < todayStr) {
      overdueCount += 1;
      overduePcs += qty;
      if (!lineStatsMap[lineName]) {
        lineStatsMap[lineName] = { lots: 0, pcs: 0, completedPcs: 0, overdueCount: 0 };
      }
      lineStatsMap[lineName].overdueCount += 1;
      urgentOverduePOs.push({
        orderNumber: o.orderNumber,
        styleCode: o.styleCode,
        line: lineName,
        status: o.status,
        qty,
        targetDate,
        workingDaysLate: Math.abs(workingDelta) || 1,
        tags: (o.tags || []).filter(Boolean)
      });
    } else if (workingDelta <= 1) {
      dueTodayOrTomorrowCount += 1;
      dueTodayOrTomorrowPOs.push({
        orderNumber: o.orderNumber,
        styleCode: o.styleCode,
        line: lineName,
        status: o.status,
        qty,
        targetDate
      });
    }

    if (isPreSewing && workingDelta <= 5) {
      nearDueBottleneckCount += 1;
      nearDueBottleneckPOs.push({
        orderNumber: o.orderNumber,
        styleCode: o.styleCode,
        line: lineName,
        status: o.status,
        qty,
        targetDate,
        workingDaysLeft: workingDelta,
        tags: (o.tags || []).filter(Boolean)
      });
    }
  });

  urgentOverduePOs.sort((a, b) => b.workingDaysLate - a.workingDaysLate || b.qty - a.qty);
  dueTodayOrTomorrowPOs.sort((a, b) => a.targetDate.localeCompare(b.targetDate) || b.qty - a.qty);
  nearDueBottleneckPOs.sort((a, b) => a.workingDaysLeft - b.workingDaysLeft || b.qty - a.qty);

  // Special tags pressure (Bordir, Payet, 50%) within current open month orders
  const tagMap: Record<string, { lots: number; pcs: number }> = {};
  openCurrentOrders.forEach(o => {
    (o.tags || []).forEach(tg => {
      const clean = (tg || '').trim();
      if (!clean) return;
      if (!tagMap[clean]) tagMap[clean] = { lots: 0, pcs: 0 };
      tagMap[clean].lots += 1;
      tagMap[clean].pcs += Number(o.quantity) || 0;
    });
  });
  const specialProcessPressure = Object.entries(tagMap)
    .map(([tag, data]) => ({ tag, lots: data.lots, pcs: data.pcs }))
    .sort((a, b) => b.pcs - a.pcs)
    .slice(0, 5);

  // Heavy milestone days in the next 7 calendar days (including early cutting/sewing prep for near-month orders)
  const next7Dates = new Set<string>();
  for (let i = 0; i <= 7; i++) {
    const dt = new Date(todayDate.getTime());
    dt.setDate(todayDate.getDate() + i);
    next7Dates.add(formatLocalDate(dt));
  }
  const dayLoadAccum = new Map<string, { pcs: number; orderIds: Set<string> }>();
  [...openCurrentOrders, ...futureScheduledOrders].forEach(o => {
    if (!o.dueDate) return;
    const stages = calculateStageDueDates(o.dueDate, offDays, ovtDays, o.styleCode, modelLeadTimes, ovtConfigs);
    const datesToCheck = isCmtOrder(o, modelLeadTimes, modelCatalogue)
      ? [stages.sewingDueDate, o.dueDate]
      : [stages.cuttingDueDate, stages.sewingDueDate, o.dueDate];
    datesToCheck.forEach(dtStr => {
      if (!dtStr || !next7Dates.has(dtStr)) return;
      const entry = dayLoadAccum.get(dtStr) || { pcs: 0, orderIds: new Set<string>() };
      if (!entry.orderIds.has(o.id)) {
        entry.orderIds.add(o.id);
        entry.pcs += Number(o.quantity) || 0;
      }
      dayLoadAccum.set(dtStr, entry);
    });
  });
  const heavyUpcomingDays = Array.from(dayLoadAccum.entries())
    .map(([date, info]) => ({ date, totalPcs: info.pcs, lots: info.orderIds.size }))
    .filter(d => d.totalPcs >= 1000)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  // Delay remarks recorded on dashboard
  const recentDelayRemarks: { orderNumber: string; remark: string }[] = [];
  scopeOrders.forEach(o => {
    const remark = (dashboardRemarksMap[o.id] || '').trim();
    if (remark) {
      recentDelayRemarks.push({ orderNumber: o.orderNumber, remark });
    }
  });

  const cantDeliverReasonsSummary = cantDeliverOrders
    .filter(o => o.missedReason)
    .slice(0, 5)
    .map(o => `${o.orderNumber} (${o.quantity} pcs): ${o.missedReason}`);

  const lineSummary = Object.entries(lineStatsMap)
    .map(([line, d]) => ({ line, ...d }))
    .sort((a, b) => a.line.localeCompare(b.line));

  // Month-by-month breakdown across ALL non-archived orders (so multi-month backlog & capacity is exact)
  const monthMap = new Map<string, MonthlyLoadBreakdownItem>();
  nonArchivedOrders.forEach(o => {
    const mKey = (o.dueDate || '').slice(0, 7) || 'Unscheduled';
    const existing = monthMap.get(mKey) || {
      monthId: mKey,
      totalLots: 0,
      totalPcs: 0,
      completedLots: 0,
      completedPcs: 0,
      cuttingLots: 0,
      sewingLots: 0,
      finishedLots: 0,
      cantDeliverLots: 0
    };
    const qty = Number(o.quantity) || 0;
    if (isCantDeliver(o)) {
      existing.cantDeliverLots += 1;
    } else {
      existing.totalLots += 1;
      existing.totalPcs += qty;
      if (isOrderDone(o)) {
        existing.completedLots += 1;
        existing.completedPcs += qty;
        existing.finishedLots += 1;
      } else {
        const st = (o.status || '').trim().toLowerCase();
        if (st.includes('sew')) {
          existing.sewingLots += 1;
        } else if (!isCmtOrder(o, modelLeadTimes, modelCatalogue)) {
          existing.cuttingLots += 1;
        }
      }
    }
    monthMap.set(mKey, existing);
  });
  const monthlyLoadBreakdown = Array.from(monthMap.values()).sort((a, b) =>
    a.monthId.localeCompare(b.monthId)
  );

  // Day-over-day comparison against the most recent saved conclusion strictly prior to todayStr
  let previousDayComparison: PreviousDayComparison | undefined;
  const priorDates = Object.keys(dailyConclusions || {})
    .filter(d => d < todayStr && Boolean(dailyConclusions[d]?.metrics))
    .sort((a, b) => b.localeCompare(a));
  if (priorDates.length > 0) {
    const prevRec = dailyConclusions[priorDates[0]];
    const pm = prevRec.metrics;
    // Compare directly if same month; otherwise compare overdue/WIP deltas safely
    const sameMonth = pm.monthId === monthId;
    previousDayComparison = {
      previousDate: prevRec.date,
      completedPcsDelta: sameMonth ? completedPcs - (pm.completedPcs || 0) : 0,
      completionPctDelta: sameMonth ? completionPctPcs - (pm.completionPctPcs || 0) : 0,
      overdueLotsDelta: overdueCount - (pm.overdueCount || 0),
      cuttingLotsDelta: cuttingLots - (pm.cuttingLots || 0),
      sewingLotsDelta: sewingLots - (pm.sewingLots || 0)
    };
  }

  return {
    date: todayStr,
    monthId,
    dayStatus,
    remainingWorkdaysInMonth,
    totalWorkdaysInMonth,
    elapsedWorkdaysInMonth,
    actualDailyPacePcs,
    requiredDailyPacePcs,
    expectedPctByWorkdays,
    paceDeltaPct,
    activeLots,
    activePcs,
    completedLots,
    completedPcs,
    completionPctPcs,
    overdueCount,
    overduePcs,
    dueTodayOrTomorrowCount,
    nearDueBottleneckCount,
    cuttingLots,
    cuttingPcs,
    sewingLots,
    sewingPcs,
    cantDeliverCount: cantDeliverOrders.length,
    futureScheduledLots,
    futureScheduledPcs,
    priorMonthCarryoverLots,
    previousDayComparison,
    monthlyLoadBreakdown,
    lineSummary,
    urgentOverduePOs: urgentOverduePOs.slice(0, 6),
    dueTodayOrTomorrowPOs: dueTodayOrTomorrowPOs.slice(0, 6),
    nearDueBottleneckPOs: nearDueBottleneckPOs.slice(0, 6),
    sewingDeadlineOverdueCount,
    specialProcessPressure,
    heavyUpcomingDays,
    recentDelayRemarks: recentDelayRemarks.slice(0, 5),
    cantDeliverReasonsSummary
  };
}

export interface BotEtaConfig {
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  todayStr?: string;
}

export interface CompactChatOrderItem {
  po: string;
  style: string;
  color?: string;
  customer: string;
  line: string;
  status: string;
  qty: number;
  doneQty: number;
  due: string;
  fgEta?: string;
  etaStage?: 'fg' | 'sewing' | 'cutting' | 'start';
  isCustomEta?: boolean;
  tags?: string[];
  cantDeliver?: boolean;
  reason?: string;
  remark?: string;
}

export interface FgEtaBotItem {
  po: string;
  style: string;
  color?: string;
  line: string;
  stage: string;
  qty: number;
  doneQty: number;
  fgPlan: string;
  fgEta: string;
  etaStage: 'fg' | 'sewing' | 'cutting' | 'start';
  isCustomEta?: boolean;
}

export interface FgEtaBotSummary {
  date: string;
  nextWorkday: string;
  inSewingCount: number;
  inSewingPcs: number;
  inCuttingCount: number;
  inCuttingPcs: number;
  deliveredTodayCount: number;
  deliveredTodayPcs: number;
  overdueCount: number;
  overduePcs: number;
  overduePOs: FgEtaBotItem[];
  todayCount: number;
  todayPcs: number;
  todayPOs: FgEtaBotItem[];
  nextWorkdayCount: number;
  nextWorkdayPcs: number;
  nextWorkdayPOs: FgEtaBotItem[];
  upcomingSewingPOs: FgEtaBotItem[];
}

function getBotSewingLeadDays(
  order: ProductionOrder,
  modelLeadTimes?: ModelLeadTimesMap,
  modelCatalogue?: ModelCatalogueItem[]
): number {
  const normStyle = (order.styleCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (modelLeadTimes) {
    const entryKey = Object.keys(modelLeadTimes).find(
      (k) => k.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === normStyle
    );
    if (entryKey) {
      const entry = modelLeadTimes[entryKey];
      const orderMonth = (order.dueDate || '').substring(0, 7);
      const isExcluded =
        Array.isArray(entry.excludedMonths) &&
        (entry.excludedMonths.includes(orderMonth) ||
          entry.excludedMonths.includes(orderMonth.substring(5)));
      if (!isExcluded && typeof entry.sewingLeadDays === 'number' && entry.sewingLeadDays >= 0) {
        return entry.sewingLeadDays;
      }
    }
  }

  if (modelCatalogue && modelCatalogue.length > 0) {
    const catItem = modelCatalogue.find(
      (m) => m.name.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === normStyle
    );
    if (catItem && typeof catItem.standardSewingLeadDays === 'number' && catItem.standardSewingLeadDays >= 0) {
      return catItem.standardSewingLeadDays;
    }
  }

  return 2;
}

function formatBotDateOnly(raw?: string | null): string {
  if (!raw) return '';
  if (raw.includes('T')) {
    try {
      const d = new Date(raw);
      if (!isNaN(d.getTime())) {
        return formatLocalDate(d);
      }
    } catch {
      // Fallback to substring
    }
  }
  return raw.substring(0, 10);
}

export function computeBotOrderEta(
  order: ProductionOrder,
  cfg?: BotEtaConfig
): {
  etaStage: 'fg' | 'sewing' | 'cutting' | 'start';
  fgEta: string;
  prelimEta: string;
  isCustomEta: boolean;
  isDeliveredToday: boolean;
} {
  const offDays = cfg?.offDays || [];
  const ovtDays = cfg?.ovtDays || [];
  const ovtConfigs = cfg?.ovtConfigs || {};
  const todayStr = cfg?.todayStr || formatLocalDate(new Date());

  const statusLower = (order.status || '').trim().toLowerCase();
  const isArrivedFG =
    Boolean(order.actualFGFinishDate) ||
    statusLower.includes('finish') ||
    statusLower.includes('good') ||
    statusLower.includes('complete') ||
    statusLower.includes('done') ||
    statusLower === 'fg';

  const histSewingDate = getActualDateFromHistory(order, 'sewing');
  const isInSewing = !isArrivedFG && (Boolean(order.actualSewingStart) || Boolean(histSewingDate) || statusLower.includes('sew'));

  const histCuttingDate = getActualDateFromHistory(order, 'cutting');
  const isInCutting = !isArrivedFG && !isInSewing && (Boolean(order.actualCuttingStart) || Boolean(histCuttingDate) || statusLower.includes('cut'));

  const actualFgRaw = order.actualFGFinishDate || getActualDateFromHistory(order, 'fg');
  const actualFgFormatted = formatBotDateOnly(actualFgRaw);

  let etaStage: 'fg' | 'sewing' | 'cutting' | 'start' = 'start';
  let prelimEta = '';

  if (isArrivedFG) {
    etaStage = 'fg';
    prelimEta = (actualFgFormatted || order.dueDate || todayStr).substring(0, 10);
  } else if (isInSewing) {
    etaStage = 'sewing';
    const sewingLeadDays = getBotSewingLeadDays(order, cfg?.modelLeadTimes, cfg?.modelCatalogue);
    const sewStartRaw = order.actualSewingStart || histSewingDate;
    const sewingStartDate = (sewStartRaw ? sewStartRaw.substring(0, 10) : (order.sewingDueDate || todayStr).substring(0, 10));

    let effectiveSewingLeadDays = sewingLeadDays;
    if (sewStartRaw) {
      const sewStartUtcMs = new Date(sewStartRaw).getTime();
      if (!isNaN(sewStartUtcMs)) {
        const wibHour = new Date(sewStartUtcMs + 7 * 60 * 60 * 1000).getUTCHours();
        if (wibHour >= 12) {
          effectiveSewingLeadDays += 1;
        }
      }
    }

    prelimEta = getBusinessDaysAfter(
      sewingStartDate,
      effectiveSewingLeadDays,
      offDays,
      ovtDays,
      'sewing',
      ovtConfigs
    ).substring(0, 10);
  } else if (isInCutting) {
    etaStage = 'cutting';
    const cutStartRaw = order.actualCuttingStart || histCuttingDate;
    const cuttingStartDate =
      formatBotDateOnly(cutStartRaw) ||
      (order.cuttingDueDate ? order.cuttingDueDate.substring(0, 10) : '') ||
      (order.startDate ? order.startDate.substring(0, 10) : '') ||
      todayStr;

    prelimEta = getBusinessDaysAfter(
      cuttingStartDate,
      5,
      offDays,
      ovtDays,
      'cutting',
      ovtConfigs
    ).substring(0, 10);
  }

  const isCustomEta = Boolean(order.fgEtaDate && order.fgEtaDate.trim());
  if (isCustomEta && order.fgEtaDate) {
    prelimEta = order.fgEtaDate.trim().substring(0, 10);
  }

  // Only populate fgEta on chat items when already in Sewing, arrived at FG, or admin-overridden
  const fgEta = etaStage === 'sewing' || etaStage === 'fg' || isCustomEta ? prelimEta : '';
  const isDeliveredToday = isArrivedFG && actualFgFormatted === todayStr;

  return {
    etaStage,
    fgEta,
    prelimEta,
    isCustomEta,
    isDeliveredToday,
  };
}

export function buildFgEtaBotSummary(
  orders: ProductionOrder[],
  cfg?: BotEtaConfig
): FgEtaBotSummary {
  const offDays = cfg?.offDays || [];
  const ovtDays = cfg?.ovtDays || [];
  const todayStr = cfg?.todayStr || formatLocalDate(new Date());
  const todayDt = parseLocalDate(todayStr);
  const tomorrowDt = new Date(todayDt.getTime());
  tomorrowDt.setDate(todayDt.getDate() + 1);
  const tomorrowStr = formatLocalDate(tomorrowDt);

  let nextBizDt = new Date(tomorrowDt.getTime());
  let safeguard = 30;
  while (!isIndonesianBusinessDay(nextBizDt, offDays, ovtDays) && safeguard > 0) {
    nextBizDt.setDate(nextBizDt.getDate() + 1);
    safeguard--;
  }
  const nextWorkday = isIndonesianBusinessDay(tomorrowDt, offDays, ovtDays)
    ? tomorrowStr
    : formatLocalDate(nextBizDt);

  let inSewingCount = 0;
  let inSewingPcs = 0;
  let inCuttingCount = 0;
  let inCuttingPcs = 0;
  let deliveredTodayCount = 0;
  let deliveredTodayPcs = 0;

  const overdueItems: FgEtaBotItem[] = [];
  const todayItems: FgEtaBotItem[] = [];
  const nextWorkdayItems: FgEtaBotItem[] = [];
  const upcomingSewingItems: FgEtaBotItem[] = [];

  for (const o of orders) {
    if (!o || o.isArchived || isCantDeliver(o)) continue;
    const qty = Number(o.quantity) || 0;
    const doneQty = Number(o.completedQty) || 0;
    const etaInfo = computeBotOrderEta(o, cfg);

    if (etaInfo.etaStage === 'sewing') {
      inSewingCount += 1;
      inSewingPcs += qty;
    } else if (etaInfo.etaStage === 'cutting') {
      inCuttingCount += 1;
      inCuttingPcs += qty;
    }

    if (etaInfo.isDeliveredToday) {
      deliveredTodayCount += 1;
      deliveredTodayPcs += qty;
    }

    if (etaInfo.etaStage !== 'sewing' || !etaInfo.fgEta) continue;

    const botItem: FgEtaBotItem = {
      po: o.orderNumber || o.id,
      style: o.styleCode || '-',
      ...(o.color ? { color: o.color.trim() } : {}),
      line: o.line || 'Line 2',
      stage: o.status || 'Sewing',
      qty,
      doneQty,
      fgPlan: (o.dueDate || etaInfo.fgEta).substring(0, 10),
      fgEta: etaInfo.fgEta,
      etaStage: etaInfo.etaStage,
      ...(etaInfo.isCustomEta ? { isCustomEta: true } : {}),
    };

    if (etaInfo.fgEta < todayStr) {
      overdueItems.push(botItem);
    } else if (etaInfo.fgEta === todayStr) {
      todayItems.push(botItem);
    } else if (etaInfo.fgEta === nextWorkday || etaInfo.fgEta === tomorrowStr) {
      nextWorkdayItems.push(botItem);
    } else {
      upcomingSewingItems.push(botItem);
    }
  }

  overdueItems.sort((a, b) => a.fgEta.localeCompare(b.fgEta) || b.qty - a.qty);
  todayItems.sort((a, b) => a.po.localeCompare(b.po));
  nextWorkdayItems.sort((a, b) => a.po.localeCompare(b.po));
  upcomingSewingItems.sort((a, b) => a.fgEta.localeCompare(b.fgEta) || a.po.localeCompare(b.po));

  return {
    date: todayStr,
    nextWorkday,
    inSewingCount,
    inSewingPcs,
    inCuttingCount,
    inCuttingPcs,
    deliveredTodayCount,
    deliveredTodayPcs,
    overdueCount: overdueItems.length,
    overduePcs: overdueItems.reduce((s, i) => s + i.qty, 0),
    overduePOs: overdueItems.slice(0, 10),
    todayCount: todayItems.length,
    todayPcs: todayItems.reduce((s, i) => s + i.qty, 0),
    todayPOs: todayItems.slice(0, 10),
    nextWorkdayCount: nextWorkdayItems.length,
    nextWorkdayPcs: nextWorkdayItems.reduce((s, i) => s + i.qty, 0),
    nextWorkdayPOs: nextWorkdayItems.slice(0, 10),
    upcomingSewingPOs: upcomingSewingItems.slice(0, 10),
  };
}

function toCompactOrderItem(
  o: ProductionOrder,
  dashboardRemarksMap: Record<string, string>,
  etaConfig?: BotEtaConfig
): CompactChatOrderItem {
  const etaInfo = computeBotOrderEta(o, etaConfig);
  const item: CompactChatOrderItem = {
    po: o.orderNumber || o.id,
    style: (o.styleCode || '').trim() || '-',
    customer: (o.customer || '').trim() || '-',
    line: o.line || 'Line 2',
    status: o.status || 'Cutting',
    qty: Number(o.quantity) || 0,
    doneQty: Number(o.completedQty) || 0,
    due: o.dueDate || '',
    etaStage: etaInfo.etaStage,
  };
  const cleanColor = (o.color || '').trim();
  if (cleanColor) item.color = cleanColor;
  if (etaInfo.fgEta) item.fgEta = etaInfo.fgEta;
  if (etaInfo.isCustomEta) item.isCustomEta = true;
  const cleanTags = (o.tags || []).filter(Boolean);
  if (cleanTags.length > 0) item.tags = cleanTags;
  if (isCantDeliver(o)) item.cantDeliver = true;
  if (o.missedReason) item.reason = o.missedReason;
  const remark = (dashboardRemarksMap[o.id] || '').trim();
  if (remark) item.remark = remark;
  return item;
}

export function buildFactoryChatOrdersContext(
  orders: ProductionOrder[],
  monthId: string,
  dashboardRemarksMap: Record<string, string> = {},
  etaConfig?: BotEtaConfig
): CompactChatOrderItem[] {
  const nonArchived = orders.filter(o => !o.isArchived);

  // Prioritize current month orders, then unclosed prior carryover, then nearest upcoming orders
  const sorted = [...nonArchived].sort((a, b) => {
    const am = (a.dueDate || '').slice(0, 7);
    const bm = (b.dueDate || '').slice(0, 7);
    const aScore = am === monthId ? 0 : am < monthId ? 1 : 2;
    const bScore = bm === monthId ? 0 : bm < monthId ? 1 : 2;
    if (aScore !== bScore) return aScore - bScore;
    return (a.dueDate || '').localeCompare(b.dueDate || '');
  });

  return sorted.slice(0, 120).map(o => toCompactOrderItem(o, dashboardRemarksMap, etaConfig));
}

function damerauDistance(a: string, b: string): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 2) return 99;
  const dp: number[][] = Array.from({ length: lenA + 1 }, () => Array(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;
  for (let i = 1; i <= lenA; i++) {
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
    }
  }
  return dp[lenA][lenB];
}

function isFuzzyTokenMatch(token: string, fieldText: string): boolean {
  if (!token || !fieldText) return false;
  const normTok = token.toLowerCase().replace(/[^a-z0-9]/g, '');
  const normField = fieldText.toLowerCase();
  if (!normTok) return false;
  if (normField.includes(normTok)) return true;
  if (normTok.length < 4) return false;
  const maxDist = normTok.length <= 5 ? 1 : 2;
  const words = normField.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  return words.some((w) => damerauDistance(normTok, w) <= maxDist);
}

export function buildPrioritizedCompactOrders(
  orders: ProductionOrder[],
  queryText: string,
  monthId: string,
  dashboardRemarksMap: Record<string, string> = {},
  etaConfig?: BotEtaConfig
): CompactChatOrderItem[] {
  const nonArchived = orders.filter((o) => !o.isArchived);
  const lowerQuery = queryText.toLowerCase();
  const tokens = lowerQuery
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !['search', 'find', 'cari', 'cek', 'all', 'semua', 'po', 'eta'].includes(t));

  const baseList = buildFactoryChatOrdersContext(nonArchived, monthId, dashboardRemarksMap, etaConfig);
  const byPo = new Map<string, CompactChatOrderItem>();
  baseList.forEach((item) => byPo.set(item.po.toUpperCase(), item));

  const matchedOrders = nonArchived
    .filter((o) => {
      const po = (o.orderNumber || o.id || '').trim();
      const style = (o.styleCode || '').trim();
      const customer = (o.customer || '').trim();
      const poLower = po.toLowerCase();
      const styleLower = style.toLowerCase();

      return (
        (poLower && lowerQuery.includes(poLower)) ||
        (styleLower && styleLower.length >= 3 && lowerQuery.includes(styleLower)) ||
        tokens.some(
          (tok) =>
            isFuzzyTokenMatch(tok, po) ||
            isFuzzyTokenMatch(tok, style) ||
            isFuzzyTokenMatch(tok, customer)
        )
      );
    })
    .sort((a, b) => {
      const am = (a.dueDate || '').slice(0, 7) === monthId ? 0 : 1;
      const bm = (b.dueDate || '').slice(0, 7) === monthId ? 0 : 1;
      if (am !== bm) return am - bm;
      return (a.dueDate || '').localeCompare(b.dueDate || '');
    });

  const matched: CompactChatOrderItem[] = [];
  const seen = new Set<string>();

  for (const o of matchedOrders) {
    const po = (o.orderNumber || o.id || '').trim();
    const key = po.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const existing = byPo.get(key);
    if (existing) {
      matched.push(existing);
    } else {
      matched.push(toCompactOrderItem(o, dashboardRemarksMap, etaConfig));
    }
  }

  const combined = [...matched];
  for (const item of baseList) {
    const key = item.po.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(item);
    }
    if (combined.length >= 350) break;
  }

  return combined.slice(0, 350);
}
