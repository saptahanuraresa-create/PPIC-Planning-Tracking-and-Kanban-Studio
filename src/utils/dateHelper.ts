import { ProductionOrder, OvertimeConfigsMap } from '../types';

export const INDONESIAN_HOLIDAY_NAMES: Record<string, string> = {
  // --- 2025 ---
  '2025-01-01': "New Year's Day",
  '2025-01-27': "Isra Mi'raj",
  '2025-01-29': "Chinese New Year",
  '2025-03-29': "Nyepi (Saka New Year)",
  '2025-03-31': "Idul Fitri Day 1",
  '2025-04-01': "Idul Fitri Day 2",
  '2025-04-18': "Good Friday",
  '2025-05-01': "Labor Day",
  '2025-05-12': "Waisak Day",
  '2025-05-29': "Ascension of Jesus",
  '2025-06-01': "Pancasila Day",
  '2025-06-06': "Idul Adha",
  '2025-06-27': "Islamic New Year",
  '2025-08-17': "Independence Day",
  '2025-09-05': "Maulid Nabi",
  '2025-12-25': "Christmas Day",

  // --- 2026 ---
  '2026-01-01': "New Year's Day",
  '2026-02-14': "Isra Mi'raj",
  '2026-02-17': "Chinese New Year",
  '2026-03-18': "Eid Cuti Bersama",
  '2026-03-19': "Nyepi Joint Leave",
  '2026-03-20': "Idul Fitri Day 1",
  '2026-03-21': "Idul Fitri Day 2",
  '2026-03-23': "Eid Cuti Bersama",
  '2026-03-24': "Eid Cuti Bersama",
  '2026-04-03': "Good Friday",
  '2026-05-01': "Labor Day",
  '2026-05-14': "Ascension Day of Jesus",
  '2026-05-27': "Idul Adha",
  '2026-05-28': "Idul Adha Cuti Bersama",
  '2026-05-31': "Waisak Day",
  '2026-06-01': "Pancasila Day",
  '2026-06-17': "Islamic New Year",
  '2026-08-17': "Independence Day",
  '2026-08-25': "Maulid Nabi",
  '2026-12-25': "Christmas Day",

  // --- 2027 ---
  '2027-01-01': "New Year's Day",
  '2027-02-06': "Chinese New Year",
  '2027-02-15': "Isra Mi'raj",
  '2027-03-09': "Nyepi (Saka New Year) / Idul Fitri Day 1",
  '2027-03-10': "Idul Fitri Day 2",
  '2027-03-26': "Good Friday",
  '2027-05-01': "Labor Day",
  '2027-05-06': "Ascension of Jesus",
  '2027-05-16': "Idul Adha",
  '2027-05-20': "Waisak Day",
  '2027-06-01': "Pancasila Day",
  '2027-06-06': "Islamic New Year",
  '2027-08-17': "Independence Day",
  '2027-09-14': "Maulid Nabi",
  '2027-12-25': "Christmas Day",
};

// Map of official Indonesian national public holidays (including common Cuti Bersama)
export const INDONESIAN_HOLIDAYS_SET = new Set([
  // --- 2025 ---
  '2025-01-01', // New Year
  '2025-01-27', // Isra Mi'raj
  '2025-01-29', // Chinese New Year
  '2025-03-29', // Nyepi
  '2025-03-31', // Eid al-Fitr
  '2025-04-01', // Eid al-Fitr
  '2025-04-18', // Good Friday
  '2025-05-01', // Labor Day
  '2025-05-12', // Waisak
  '2025-05-29', // Ascension of Jesus
  '2025-06-01', // Pancasila Day
  '2025-06-06', // Idul Adha
  '2025-06-27', // Islamic New Year
  '2025-08-17', // Independence Day
  '2025-09-05', // Maulid Nabi
  '2025-12-25', // Christmas

  // --- 2026 ---
  '2026-01-01', // New Year's Day
  '2026-02-14', // Isra Mi'raj
  '2026-02-17', // Chinese New Year
  '2026-03-18', // Eid Cuti Bersama
  '2026-03-19', // Nyepi or Eid Cuti Bersama
  '2026-03-20', // Eid al-Fitr
  '2026-03-21', // Eid al-Fitr
  '2026-03-23', // Eid Cuti Bersama
  '2026-03-24', // Eid Cuti Bersama
  '2026-04-03', // Good Friday
  '2026-05-01', // Labor Day
  '2026-05-14', // Ascension Day of Jesus Christ
  '2026-05-27', // Idul Adha
  '2026-05-28', // Idul Adha Cuti Bersama
  '2026-05-31', // Waisak Day
  '2026-06-01', // Pancasila Day
  '2026-06-17', // Islamic New Year
  '2026-08-17', // Independence Day
  '2026-08-25', // Maulid Nabi
  '2026-12-25', // Christmas Day

  // --- 2027 ---
  '2027-01-01', // New Year
  '2027-02-06', // Chinese New Year
  '2027-02-15', // Isra Mi'raj
  '2027-03-09', // Nyepi
  '2027-03-09', // Eid al-Fitr
  '2027-03-10', // Eid al-Fitr
  '2027-03-26', // Good Friday
  '2027-05-01', // Labor Day
  '2027-05-06', // Ascension of Jesus
  '2027-05-16', // Idul Adha
  '2027-05-20', // Waisak
  '2027-06-01', // Pancasila Day
  '2027-06-06', // Islamic New Year
  '2027-08-17', // Independence Day
  '2027-09-14', // Maulid Nabi
  '2027-12-25', // Christmas
]);

/**
 * Parses YYYY-MM-DD string into a Date object operating in standard local midnight format
 * to avoid greenwich-timezone offset shift anomalies.
 */
export function parseLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.trim().split('-').map(Number);
  if (!year || !month || !day) return new Date();
  return new Date(year, month - 1, day);
}

/**
 * Formats a Date object to standard YYYY-MM-DD.
 */
export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Checks whether a given Date is a standard Indonesian business working day
 * (excl. Saturdays, Sundays & Indonesian holidays, customized by offDays and ovtDays arrays).
 */
export function isIndonesianBusinessDay(date: Date, offDays?: string[], ovtDays?: string[]): boolean {
  const dateStr = formatLocalDate(date);

  // 1. Overtime days (OVT) override weekend & holiday rules
  if (ovtDays && ovtDays.includes(dateStr)) {
    return true;
  }

  // 2. Custom off days are always non-working days
  if (offDays && offDays.includes(dateStr)) {
    return false;
  }

  const dayOfWeek = date.getDay(); // 0 = Sunday, 6 = Saturday
  if (dayOfWeek === 0 || dayOfWeek === 6) {
    return false;
  }
  
  if (INDONESIAN_HOLIDAYS_SET.has(dateStr)) {
    return false;
  }
  
  // Extra safety fallback check for yearly fixed holidays patterns (e.g. Christmas, Independence Day, May Day)
  const md = dateStr.slice(5); // "MM-DD"
  if (md === '01-01' || md === '05-01' || md === '06-01' || md === '08-17' || md === '12-25') {
    return false;
  }
  
  return true;
}

/**
 * Checks whether a date is a PLANNED business working day for a specific manufacturing stage.
 * If an overtime date is configured with `adjustSchedule: true` and targets this stage,
 * it counts as an active planned working day.
 * Otherwise, planned due dates are strictly on Mon-Fri regular working days (excl. holidays and off days).
 */
export function isPlannedBusinessDayForStage(
  date: Date, 
  stage: 'fg' | 'sewing' | 'cutting' = 'cutting', 
  offDays?: string[], 
  ovtConfigs?: OvertimeConfigsMap
): boolean {
  const dateStr = formatLocalDate(date);

  // Custom off days are non-working
  if (offDays && offDays.includes(dateStr)) {
    return false;
  }

  // Check if overtime is configured to adjust schedules for this stage
  if (ovtConfigs && ovtConfigs[dateStr]) {
    const cfg = ovtConfigs[dateStr];
    if (cfg.adjustSchedule) {
      if (cfg.stage === 'all' || cfg.stage === stage) {
        return true;
      }
    }
  }

  const dayOfWeek = date.getDay(); // 0 = Sunday, 6 = Saturday
  if (dayOfWeek === 0 || dayOfWeek === 6) {
    return false;
  }
  
  if (INDONESIAN_HOLIDAYS_SET.has(dateStr)) {
    return false;
  }
  
  const md = dateStr.slice(5);
  if (md === '01-01' || md === '05-01' || md === '06-01' || md === '08-17' || md === '12-25') {
    return false;
  }
  
  return true;
}

/**
 * Checks whether a date is a standard planned business working day (Mon-Fri excl. holidays and off days).
 */
export function isPlannedBusinessDay(date: Date, offDays?: string[]): boolean {
  return isPlannedBusinessDayForStage(date, 'cutting', offDays, undefined);
}

/**
 * Calculates the adjusted date for a given original due date based on custom off days
 * and active planning workdays.
 * If the target date is already an active planned working day (e.g. 2026-12-31, which is a Thursday
 * and not an off day or holiday), it is preserved exactly as the intended due date.
 * If it falls on a non-working day (weekend, official holiday, or off day), it advances to the
 * next available active planned business working day.
 */
export function getAdjustedDueDate(
  originalDueDateStr: string,
  offDays: string[],
  _ovtDays?: string[],
  ovtConfigs?: OvertimeConfigsMap
): string {
  if (!originalDueDateStr) return originalDueDateStr;

  try {
    const targetDate = parseLocalDate(originalDueDateStr);
    
    // If the targetDate is already an active planned business day for FG, keep it intact!
    if (isPlannedBusinessDayForStage(targetDate, 'fg', offDays, ovtConfigs)) {
      return originalDueDateStr;
    }

    // If it falls on a non-working day (weekend, official public holiday, or custom off day),
    // advance it to the next available planned business working day.
    let safeguard = 30;
    let curr = new Date(targetDate);
    while (!isPlannedBusinessDayForStage(curr, 'fg', offDays, ovtConfigs) && safeguard > 0) {
      safeguard--;
      curr.setDate(curr.getDate() + 1);
    }

    return formatLocalDate(curr);
  } catch (e) {
    console.error("Error in getAdjustedDueDate:", e);
    return originalDueDateStr;
  }
}

/**
 * Calculates a date that is N planned business days BEFORE standard initial date.
 */
export function getBusinessDaysBefore(
  startDateStr: string, 
  businessDaysCount: number, 
  offDays?: string[], 
  _ovtDays?: string[],
  stage: 'sewing' | 'cutting' = 'cutting',
  ovtConfigs?: OvertimeConfigsMap
): string {
  let curr = parseLocalDate(startDateStr);
  let count = 0;
  
  // Guard for safety to prevent infinite loops
  let maxSafeguard = 100;
  
  while (count < businessDaysCount && maxSafeguard > 0) {
    maxSafeguard--;
    curr.setDate(curr.getDate() - 1);
    
    if (isPlannedBusinessDayForStage(curr, stage, offDays, ovtConfigs)) {
      count++;
    }
  }

  // Ensure the target date is strictly a planned business working day (rewind past weekends/off-days)
  while (!isPlannedBusinessDayForStage(curr, stage, offDays, ovtConfigs) && maxSafeguard > 0) {
    maxSafeguard--;
    curr.setDate(curr.getDate() - 1);
  }
  
  return formatLocalDate(curr);
}

/**
 * Calculates a date that is N planned business working days AFTER standard initial date.
 */
export function getBusinessDaysAfter(
  startDateStr: string,
  businessDaysCount: number,
  offDays?: string[],
  _ovtDays?: string[],
  stage: 'sewing' | 'cutting' | 'fg' = 'sewing',
  ovtConfigs?: OvertimeConfigsMap
): string {
  if (!startDateStr) return startDateStr;
  let curr = parseLocalDate(startDateStr);
  let count = 0;
  let maxSafeguard = 100;

  while (count < businessDaysCount && maxSafeguard > 0) {
    maxSafeguard--;
    curr.setDate(curr.getDate() + 1);

    if (isPlannedBusinessDayForStage(curr, stage, offDays, ovtConfigs)) {
      count++;
    }
  }

  // Ensure the target date is strictly a planned business working day (forward past weekends/off-days)
  while (!isPlannedBusinessDayForStage(curr, stage, offDays, ovtConfigs) && maxSafeguard > 0) {
    maxSafeguard--;
    curr.setDate(curr.getDate() + 1);
  }

  return formatLocalDate(curr);
}

/**
 * Derives Cutting and Sewing phase due dates from the ultimate Finish Good due date
 * based on the production pipeline rule:
 * - Finish Good is on target date
 * - Sewing is defaulted to 2 working days before FG (or custom per model)
 * - Cutting is defaulted to 3 working days before Sewing (or custom per model)
 */
export function calculateStageDueDates(
  finishGoodDateStr: string, 
  offDays?: string[], 
  ovtDays?: string[],
  styleCode?: string,
  modelLeadTimes?: Record<string, { cuttingLeadDays: number; sewingLeadDays: number; notes?: string; excludedMonths?: string[] }>,
  ovtConfigs?: OvertimeConfigsMap
): {
  cuttingDueDate: string;
  sewingDueDate: string;
} {
  if (!finishGoodDateStr) {
    const todayStr = formatLocalDate(new Date());
    return { cuttingDueDate: todayStr, sewingDueDate: todayStr };
  }
  
  let sewingDays = 2; // Days before FG
  let cutToSewDays = 3; // Days before Sewing

  if (styleCode && modelLeadTimes) {
    const normalize = (str: string) => str.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const normStyle = normalize(styleCode);
    const entryKey = Object.keys(modelLeadTimes).find(k => normalize(k) === normStyle);
    const entry = entryKey ? modelLeadTimes[entryKey] : undefined;

    if (entry) {
      // Check if order's due month (YYYY-MM) is excluded from this custom lead time exception
      const orderMonth = finishGoodDateStr.substring(0, 7);
      const isExcluded = Array.isArray(entry.excludedMonths) && (
        entry.excludedMonths.includes(orderMonth) || 
        entry.excludedMonths.includes(orderMonth.substring(5))
      );

      if (!isExcluded) {
        if (typeof entry.sewingLeadDays === 'number' && entry.sewingLeadDays >= 0) {
          sewingDays = entry.sewingLeadDays;
        }
        if (typeof entry.cuttingLeadDays === 'number' && entry.cuttingLeadDays >= 0) {
          cutToSewDays = entry.cuttingLeadDays === 5 ? 3 : entry.cuttingLeadDays;
        }
      }
    }
  }

  const sewingDueDate = getBusinessDaysBefore(finishGoodDateStr, sewingDays, offDays, ovtDays, 'sewing', ovtConfigs);
  const cuttingDueDate = getBusinessDaysBefore(sewingDueDate, cutToSewDays, offDays, ovtDays, 'cutting', ovtConfigs);
  
  return { cuttingDueDate, sewingDueDate };
}

/**
 * Gets a human list of any Indonesian public holidays between start and end date (inclusive)
 */
export function getHolidaysInPeriod(startStr: string, endStr: string): string[] {
  const list: string[] = [];
  try {
    let curr = parseLocalDate(startStr);
    const end = parseLocalDate(endStr);
    
    // Safety guard
    let limit = 180;
    while (curr <= end && limit > 0) {
      limit--;
      const formatted = formatLocalDate(curr);
      if (INDONESIAN_HOLIDAYS_SET.has(formatted)) {
        list.push(formatted);
      }
      curr.setDate(curr.getDate() + 1);
    }
  } catch (e) {}
  return list;
}

/**
 * Calculates the exact duration in working milliseconds between two timestamps,
 * excluding weekends, official Indonesian public holidays, and custom off days,
 * and including custom overtime days.
 */
export function calculateWorkingMs(
  startMs: number,
  endMs: number,
  offDays: string[] = [],
  ovtDays: string[] = []
): number {
  if (startMs >= endMs) return 0;

  const startDate = new Date(startMs);
  const endDate = new Date(endMs);

  const startDayStr = formatLocalDate(startDate);
  const endDayStr = formatLocalDate(endDate);

  if (startDayStr === endDayStr) {
    if (isIndonesianBusinessDay(startDate, offDays, ovtDays)) {
      return endMs - startMs;
    }
    return 0;
  }

  let totalWorkingMs = 0;

  // 1. Partial first day if it is a working day
  if (isIndonesianBusinessDay(startDate, offDays, ovtDays)) {
    // End of start day in local time
    const endOfStartDay = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 23, 59, 59, 999).getTime();
    totalWorkingMs += Math.max(0, endOfStartDay - startMs);
  }

  // 2. Middle days
  const current = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 1);
  const endCompare = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());

  let safeguard = 5000;
  while (current < endCompare && safeguard > 0) {
    safeguard--;
    if (isIndonesianBusinessDay(current, offDays, ovtDays)) {
      totalWorkingMs += 24 * 60 * 60 * 1000;
    }
    current.setDate(current.getDate() + 1);
  }

  // 3. Partial last day if it is a working day
  if (isIndonesianBusinessDay(endDate, offDays, ovtDays)) {
    const startOfEndDay = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 0, 0, 0, 0).getTime();
    totalWorkingMs += Math.max(0, endMs - startOfEndDay);
  }

  return totalWorkingMs;
}

/**
 * Calculates the difference in working/business days between planDate and actDate,
 * excluding weekends, Indonesian public holidays, and custom off days (including ovtDays).
 * 
 * Returns:
 *  - 0 if actDate === planDate (On time)
 *  - Positive integer (+N) if actDate < planDate (Early by N working days)
 *  - Negative integer (-N) if actDate > planDate (Late by N working days)
 */
export function countWorkingDaysDifference(
  planDateStr?: string | null,
  actDateStr?: string | null,
  offDays: string[] = [],
  ovtDays: string[] = []
): number {
  if (!planDateStr || !actDateStr) return 0;
  const pStr = planDateStr.substring(0, 10);
  const aStr = actDateStr.substring(0, 10);
  if (pStr === aStr) return 0;

  const isEarly = aStr < pStr;
  const startStr = isEarly ? aStr : pStr;
  const endStr = isEarly ? pStr : aStr;

  const startParts = startStr.split('-').map(Number);
  const endParts = endStr.split('-').map(Number);
  const curr = new Date(startParts[0], startParts[1] - 1, startParts[2]);
  const end = new Date(endParts[0], endParts[1] - 1, endParts[2]);

  let workingDays = 0;
  let safeguard = 500;

  // Step day by day from the day after start up to end
  curr.setDate(curr.getDate() + 1);
  while (curr <= end && safeguard > 0) {
    safeguard--;
    if (isIndonesianBusinessDay(curr, offDays, ovtDays)) {
      workingDays++;
    }
    curr.setDate(curr.getDate() + 1);
  }

  return isEarly ? workingDays : -workingDays;
}

/**
 * Robustly extract actual progress dates for an order using explicit fields,
 * historic status transition logs, or fallback heuristics.
 */
export function getActualDateFromHistory(order: ProductionOrder, stage: 'cutting' | 'sewing' | 'fg'): string | null {
  // 1. If explicit field is populated, prioritize it!
  if (stage === 'cutting' && order.actualCuttingStart) return order.actualCuttingStart;
  if (stage === 'sewing' && order.actualSewingStart) return order.actualSewingStart;
  if (stage === 'fg' && order.actualFGFinishDate) return order.actualFGFinishDate;

  // 2. Scan status transitions history log
  const sortedHistory = [...(order.history || [])].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  let foundDate: string | null = null;

  sortedHistory.forEach(h => {
    const ts = h.timestamp;
    const toStatusNorm = h.toStatus.toLowerCase();
    
    if (stage === 'cutting' && toStatusNorm.includes('cut') && !foundDate) {
      foundDate = ts;
    }
    if (stage === 'sewing' && toStatusNorm.includes('sew') && !foundDate) {
      foundDate = ts;
    }
    if (stage === 'fg' && (toStatusNorm.includes('finish') || toStatusNorm.includes('good') || toStatusNorm.includes('done') || toStatusNorm.includes('complete')) && !foundDate) {
      foundDate = ts;
    }
  });

  if (foundDate) return foundDate;

  // 3. Fallback heuristic matching order status progress
  const statusLower = (order.status || '').toLowerCase();
  if (stage === 'cutting') {
    const hasStarted = statusLower.includes('cut') || statusLower.includes('sew') || statusLower.includes('finish') || statusLower.includes('good') || statusLower.includes('complete') || statusLower.includes('done') || statusLower.includes('fg');
    if (hasStarted) {
      return order.startDate ? new Date(order.startDate + 'T08:00:00.000Z').toISOString() : null;
    }
  } else if (stage === 'sewing') {
    const hasStarted = statusLower.includes('sew') || statusLower.includes('finish') || statusLower.includes('good') || statusLower.includes('complete') || statusLower.includes('done') || statusLower.includes('fg');
    if (hasStarted) {
      return order.startDate ? new Date(new Date(order.startDate).getTime() + 2 * 24 * 60 * 60 * 1000).toISOString() : null;
    }
  } else if (stage === 'fg') {
    const hasFinished = statusLower.includes('finish') || statusLower.includes('good') || statusLower.includes('complete') || statusLower.includes('done') || statusLower.includes('fg');
    if (hasFinished) {
      return order.dueDate ? new Date(order.dueDate + 'T17:00:00.000Z').toISOString() : new Date().toISOString();
    }
  }

  return null;
}

/**
 * Checks if a production order is delivered next month (either manually tagged, or actual FG finish date in next month vs due month)
 */
export function isDeliveredNextMonth(order: ProductionOrder): boolean {
  if (!order) return false;
  if (order.isDeliveredNextMonth) return true;
  if (order.missedReason) {
    const mr = order.missedReason.toLowerCase();
    if (mr === 'delivered next month' || mr.includes('next month') || mr.includes('bulan depan')) return true;
  }
  if (Array.isArray(order.tags)) {
    if (order.tags.some(t => {
      const tl = (t || '').toLowerCase();
      return tl.includes('next month') || tl.includes('bulan depan');
    })) return true;
  }

  if (order.actualFGFinishDate && order.dueDate) {
    const actMonth = order.actualFGFinishDate.substring(0, 7);
    const planMonth = order.dueDate.substring(0, 7);
    if (actMonth > planMonth) return true;
  }
  return false;
}

export function hasDeliveredNextMonthTag(order: ProductionOrder): boolean {
  return isDeliveredNextMonth(order);
}

/**
 * Checks if an order has been completed or delivered (FG reached or completed status)
 */
export function isOrderDelivered(order: ProductionOrder): boolean {
  if (!order) return false;
  if (order.actualFGFinishDate) return true;
  const statusLower = (order.status || '').trim().toLowerCase();
  if (
    statusLower === 'delivered' ||
    statusLower === 'complete' ||
    statusLower === 'completed' ||
    statusLower === 'finish goods' ||
    statusLower === 'finished goods' ||
    statusLower === 'finish good' ||
    statusLower === 'finished good' ||
    statusLower === 'done' ||
    statusLower === 'fg' ||
    statusLower.includes('delivered') ||
    statusLower.includes('terkirim') ||
    statusLower.includes('finish good') ||
    statusLower.includes('finished good')
  ) {
    return true;
  }
  if (Array.isArray(order.tags)) {
    if (order.tags.some(t => {
      const tl = (t || '').toLowerCase();
      return tl === 'delivered' || tl === 'terkirim' || tl.includes('delivered') || tl.includes('terkirim');
    })) {
      return true;
    }
  }
  const histFg = getActualDateFromHistory(order, 'fg');
  if (histFg) return true;

  return false;
}

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

/**
 * Returns the delivery month name for an order (e.g. "November", "December").
 * If the order has an actual FG date, extracts the month of that finish date.
 * If the order is flagged Delivered Next Month, calculates the month following its planned due date.
 */
export function getOrderDeliveryMonthName(order: ProductionOrder, langMode: 'en' | 'id' = 'en'): string {
  const monthNames = langMode === 'id' ? MONTH_NAMES_ID : MONTH_NAMES_EN;

  // 1. Explicit actual finish date
  const actFg = order.actualFGFinishDate || getActualDateFromHistory(order, 'fg');
  if (actFg) {
    const cleanDate = actFg.split('T')[0];
    const parts = cleanDate.split('-');
    if (parts.length >= 2) {
      const mIdx = parseInt(parts[1], 10) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        return monthNames[mIdx];
      }
    }
  }

  // 2. If flagged as delivered next month (and not finished yet), next month relative to planned/due date
  if (isDeliveredNextMonth(order)) {
    const baseDate = order.dueDate || order.originalDueDate || order.startDate;
    if (baseDate) {
      const cleanDate = baseDate.split('T')[0];
      const parts = cleanDate.split('-');
      if (parts.length >= 2) {
        const mIdx = parseInt(parts[1], 10) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          return monthNames[(mIdx + 1) % 12];
        }
      }
    }
  }

  // 3. Fallback to planned/due date
  const fallbackDate = order.dueDate || order.originalDueDate || order.startDate;
  if (fallbackDate) {
    const cleanDate = fallbackDate.split('T')[0];
    const parts = cleanDate.split('-');
    if (parts.length >= 2) {
      const mIdx = parseInt(parts[1], 10) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        return monthNames[mIdx];
      }
    }
  }

  return monthNames[new Date().getMonth()];
}

/**
 * Resolves the display reason for an order (in modals, tables, summary cards, and Excel exports).
 * For orders that are delivered or have the delivered next month tag,
 * it formats the reason as "Delivered (Month)" (e.g. "Delivered (November)").
 */
export function getOrderDisplayReason(order: ProductionOrder, langMode: 'en' | 'id' = 'en'): string {
  if (!order) return '';

  const isDelivered = isOrderDelivered(order);
  const isDelivNext = isDeliveredNextMonth(order);

  if (isDelivered || isDelivNext) {
    const month = getOrderDeliveryMonthName(order, langMode);
    return `Delivered (${month})`;
  }

  if (order.missedReason && /^delivered\s*\(/i.test(order.missedReason)) {
    return order.missedReason;
  }

  return order.missedReason || '';
}

/**
 * Checks if a production order is treated as "Can't Deliver" / "Cannot Deliver" / "Missed"
 */
export function isCantDeliver(order: ProductionOrder): boolean {
  if (!order) return false;
  if (order.isMissed) return true;
  if (order.isDeliveredNextMonth) return true;
  const statusLower = (order.status || '').trim().toLowerCase();
  if (
    statusLower === "can't deliver" ||
    statusLower === "cant deliver" ||
    statusLower === "cannot deliver" ||
    statusLower === "tidak dapat dikirim" ||
    statusLower.includes("can't deliver") ||
    statusLower.includes("cant deliver") ||
    statusLower.includes("cannot deliver")
  ) {
    return true;
  }
  if (Array.isArray(order.tags)) {
    for (const t of order.tags) {
      const tagLower = (t || '').trim().toLowerCase();
      if (
        tagLower === "can't deliver" ||
        tagLower === "cant deliver" ||
        tagLower === "cannot deliver" ||
        tagLower === "tidak dapat dikirim" ||
        tagLower.includes("can't deliver") ||
        tagLower.includes("cant deliver") ||
        tagLower.includes("cannot deliver")
      ) {
        return true;
      }
    }
  }
  return isDeliveredNextMonth(order);
}

/**
 * Counts the exact number of factory working days in a calendar month (1-12),
 * respecting Indonesian holidays, weekends, custom offDays, and ovtDays.
 */
export function countWorkingDaysInMonth(
  year: number,
  month: number, // 1-12
  offDays: string[] = [],
  ovtDays: string[] = []
): number {
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return 0;
  }
  const daysInMonth = new Date(year, month, 0).getDate();
  let count = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month - 1, d);
    if (isIndonesianBusinessDay(dt, offDays, ovtDays)) {
      count += 1;
    }
  }
  return count;
}

