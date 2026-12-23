import { Checkpoint, ProductionOrder } from '../types';

export interface UtcPlus7TimeInfo {
  year: number;
  month: string;
  day: string;
  dayOfWeek: number; // 0=Sunday, 1=Monday, ..., 5=Friday, 6=Saturday
  hours: number;
  minutes: number;
  seconds: number;
  dateStr: string; // YYYY-MM-DD
  dayName: string; // 'Monday', 'Tuesday', etc.
  monthName: string; // 'Jan', 'Feb', etc.
  timeStr: string; // '18:00:00'
  isWeekday: boolean; // Monday - Friday
  isPast18: boolean; // hours >= 18
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Returns exact current date & time components in UTC+7 (Western Indonesia Time / WIB).
 * Indonesia does not observe DST, so UTC+7 is constant all year.
 */
export function getUtcPlus7TimeInfo(date = new Date()): UtcPlus7TimeInfo {
  const utcMs = date.getTime();
  const utc7Ms = utcMs + 7 * 60 * 60 * 1000;
  const d = new Date(utc7Ms);

  const year = d.getUTCFullYear();
  const monthNum = d.getUTCMonth();
  const month = String(monthNum + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const dayOfWeek = d.getUTCDay();
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = d.getUTCSeconds();

  const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
  const isPast18 = hours >= 18;

  return {
    year,
    month,
    day,
    dayOfWeek,
    hours,
    minutes,
    seconds,
    dateStr: `${year}-${month}-${day}`,
    dayName: DAYS[dayOfWeek],
    monthName: MONTHS[monthNum],
    timeStr: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`,
    isWeekday,
    isPast18
  };
}

const STORAGE_LAST_AUTO_BACKUP_KEY = 'farrasi_last_daily_auto_backup_date';

/**
 * Checks if a daily automated backup should be triggered right now.
 * Conditions:
 * 1. Current day in UTC+7 is Monday to Friday (not Saturday or Sunday).
 * 2. Current time in UTC+7 is >= 18:00.
 * 3. Today's backup (dateStr in UTC+7) has not yet been created in checkpoints or localStorage.
 */
export function shouldTriggerDailyAutoBackup(
  currentCheckpoints: Checkpoint[],
  now = new Date()
): { shouldRun: boolean; reason: string; dateStr: string; info: UtcPlus7TimeInfo } {
  const info = getUtcPlus7TimeInfo(now);

  if (!info.isWeekday) {
    return {
      shouldRun: false,
      reason: `Weekend (${info.dayName}): Auto-backups only run Monday to Friday.`,
      dateStr: info.dateStr,
      info
    };
  }

  if (!info.isPast18) {
    return {
      shouldRun: false,
      reason: `Before 18:00 UTC+7 (current time is ${info.timeStr} WIB). Scheduled for 18:00 WIB.`,
      dateStr: info.dateStr,
      info
    };
  }

  // Check if existing checkpoints already contain an auto backup for today's date
  const hasTodayInCheckpoints = currentCheckpoints.some(
    cp => (cp.isAutoDaily || cp.id === 'auto_daily') && cp.backupDate === info.dateStr
  );

  let lastSavedDate = '';
  try {
    lastSavedDate = localStorage.getItem(STORAGE_LAST_AUTO_BACKUP_KEY) || '';
  } catch (e) {}

  if (hasTodayInCheckpoints || lastSavedDate === info.dateStr) {
    return {
      shouldRun: false,
      reason: `Daily backup for today (${info.dateStr}) has already been created.`,
      dateStr: info.dateStr,
      info
    };
  }

  return {
    shouldRun: true,
    reason: `Scheduled trigger at 18:00 UTC+7 on ${info.dayName} (${info.dateStr}).`,
    dateStr: info.dateStr,
    info
  };
}

/**
 * Creates the new daily automated backup with fixed ID 'auto_daily' and replaces the previous daily backup.
 * All manual checkpoints saved by users are preserved.
 */
export function generateDailyAutoBackup(
  currentCheckpoints: Checkpoint[],
  orders: ProductionOrder[],
  processes: string[],
  now = new Date()
): { updatedCheckpoints: Checkpoint[]; newCheckpoint: Checkpoint } {
  const info = getUtcPlus7TimeInfo(now);

  const newCheckpoint: Checkpoint = {
    id: 'auto_daily',
    name: `Daily Auto Backup (${info.dayName}, ${info.day} ${info.monthName} ${info.year} 18:00 UTC+7)`,
    timestamp: now.toISOString(),
    orders: JSON.parse(JSON.stringify(orders)),
    processes: [...processes],
    isAutoDaily: true,
    backupDate: info.dateStr
  };

  // Replace previous fixed auto_daily entry (keeping any manual or legacy dated checkpoints intact)
  const otherCheckpoints = currentCheckpoints.filter(
    cp => cp.id !== 'auto_daily'
  );

  const updatedCheckpoints = [newCheckpoint, ...otherCheckpoints];

  try {
    localStorage.setItem(STORAGE_LAST_AUTO_BACKUP_KEY, info.dateStr);
  } catch (e) {}

  console.log(`[AutoBackup] Created daily auto-backup (${newCheckpoint.id}) for ${info.dateStr}`);
  return { updatedCheckpoints, newCheckpoint };
}
