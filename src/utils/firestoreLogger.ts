/**
 * Firestore Write Audit Logger
 * Tracks every single write, update, delete, throttle, and duplicate-skip
 * to Google Cloud Firestore with comprehensive diagnostic metadata,
 * payload previews, stack traces, and one-click JSON/TXT download.
 */

import LZString from 'lz-string';
import { Checkpoint } from '../types';

export interface Step0CheckpointSizeInfo {
  id: string;
  name: string;
  timestamp: string;
  isAutoDaily?: boolean;
  backupDate?: string;
  orderCount: number;
  rawJsonKiB: number;
  compressedKiB: number;
}

export interface Step0BoardBreakdown {
  fieldSizesKiB: {
    orders: number;
    checkpoints: number;
    dailyConclusions: number;
    modelCatalogue: number;
    materialList: number;
    pantoneOverrides: number;
    otherCompressed: number;
  };
  totalDocBytes: number;
  totalDocKiB: number;
  oversizeWarning: boolean;
  checkpointCount: number;
  checkpointSizes: Step0CheckpointSizeInfo[];
}

export interface FirebaseWriteLogEntry {
  id: string;
  timestamp: string; // ISO 8601
  timeString: string; // e.g. "15:23:45.678"
  type: 'setDoc' | 'updateDoc' | 'deleteDoc' | 'throttled' | 'skipped_duplicate' | 'error';
  path: string; // e.g. "boards/default" or "users/{uid}"
  caller: string; // Trigger source, e.g. "safePersistBoardToFirestore", "auth_sync", "manual_sync"
  status: 'pending' | 'success' | 'throttled' | 'skipped' | 'error';
  durationMs?: number;
  payloadSizeBytes?: number;
  summary: string;
  details?: Record<string, any>;
  errorMessage?: string;
  errorCode?: string;
  stackSnippet?: string;
}

export interface FirebaseWriteStats {
  totalAttempts: number;
  totalSuccess: number;
  totalThrottled: number;
  totalSkipped: number;
  totalErrors: number;
  sessionStartTime: string;
  lastWriteTimestamp?: string;
}

const STORAGE_KEY = 'farrasi_firebase_write_audit_v1';
const MAX_STORED_LOGS = 300;

// In-memory buffer
let memoryLogs: FirebaseWriteLogEntry[] = [];
let listeners: Array<(logs: FirebaseWriteLogEntry[]) => void> = [];
const sessionStartTime = new Date().toISOString();

// Initialize from localStorage safely
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed)) {
      memoryLogs = parsed.slice(0, MAX_STORED_LOGS);
    }
  }
} catch (e) {
  memoryLogs = [];
}

function persistLogs() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryLogs.slice(0, MAX_STORED_LOGS)));
  } catch (e) {
    // If quota full, prune to 50
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryLogs.slice(0, 50)));
    } catch (_) {}
  }
  notifyListeners();
}

function notifyListeners() {
  listeners.forEach(fn => {
    try {
      fn([...memoryLogs]);
    } catch (e) {}
  });
}

function getCallerStack(): string {
  try {
    const stack = new Error().stack;
    if (!stack) return '';
    const lines = stack.split('\n').slice(3, 7);
    return lines.map(l => l.trim()).join(' -> ');
  } catch (e) {
    return '';
  }
}

export const DOC_OVERSIZE_WARN_BYTES = 800 * 1024;

function utf8ByteLength(val: unknown): number {
  if (typeof val !== 'string' || !val) return 0;
  try {
    return new Blob([val]).size;
  } catch {
    return val.length;
  }
}

function toKiB(bytes: number): number {
  return Math.round((bytes / 1024) * 100) / 100;
}

/**
 * Step 0 Diagnostic: Measure compressed KiB of each board field, total doc size,
 * checkpoint count, and individual checkpoint sizes.
 */
export function computeStep0BoardBreakdown(
  firestorePayload: Record<string, any>,
  checkpoints: Checkpoint[] = []
): Step0BoardBreakdown {
  const ordersBytes = utf8ByteLength(firestorePayload?.ordersCompressed);
  const checkpointsBytes = utf8ByteLength(firestorePayload?.checkpointsCompressed);
  const dailyConclusionsBytes = utf8ByteLength(firestorePayload?.dailyConclusionsCompressed);
  const modelCatalogueBytes = utf8ByteLength(firestorePayload?.modelCatalogueCompressed);
  const materialListBytes = utf8ByteLength(firestorePayload?.materialListCompressed);
  const pantoneOverridesBytes = utf8ByteLength(firestorePayload?.pantoneOverridesCompressed);

  const otherCompressedBytes =
    utf8ByteLength(firestorePayload?.offDaysCompressed) +
    utf8ByteLength(firestorePayload?.ovtDaysCompressed) +
    utf8ByteLength(firestorePayload?.ovtConfigsCompressed) +
    utf8ByteLength(firestorePayload?.modelLeadTimesCompressed) +
    utf8ByteLength(firestorePayload?.dashboardRemarksMapCompressed) +
    utf8ByteLength(firestorePayload?.deletedOrdersCompressed);

  let totalDocBytes = 0;
  try {
    totalDocBytes = new Blob([JSON.stringify(firestorePayload)]).size;
  } catch {
    totalDocBytes =
      ordersBytes +
      checkpointsBytes +
      dailyConclusionsBytes +
      modelCatalogueBytes +
      materialListBytes +
      pantoneOverridesBytes +
      otherCompressedBytes;
  }

  const checkpointSizes: Step0CheckpointSizeInfo[] = (checkpoints || []).map((cp) => {
    let rawJsonBytes = 0;
    let compressedBytes = 0;
    try {
      const jsonStr = JSON.stringify(cp);
      rawJsonBytes = utf8ByteLength(jsonStr);
      compressedBytes = utf8ByteLength(LZString.compressToBase64(jsonStr));
    } catch {}
    return {
      id: cp.id,
      name: cp.name,
      timestamp: cp.timestamp,
      isAutoDaily: Boolean(cp.isAutoDaily),
      backupDate: cp.backupDate,
      orderCount: Array.isArray(cp.orders) ? cp.orders.length : 0,
      rawJsonKiB: toKiB(rawJsonBytes),
      compressedKiB: toKiB(compressedBytes),
    };
  });

  const totalDocKiB = toKiB(totalDocBytes);
  const oversizeWarning = totalDocBytes > DOC_OVERSIZE_WARN_BYTES;

  return {
    fieldSizesKiB: {
      orders: toKiB(ordersBytes),
      checkpoints: toKiB(checkpointsBytes),
      dailyConclusions: toKiB(dailyConclusionsBytes),
      modelCatalogue: toKiB(modelCatalogueBytes),
      materialList: toKiB(materialListBytes),
      pantoneOverrides: toKiB(pantoneOverridesBytes),
      otherCompressed: toKiB(otherCompressedBytes),
    },
    totalDocBytes,
    totalDocKiB,
    oversizeWarning,
    checkpointCount: checkpointSizes.length,
    checkpointSizes,
  };
}

/**
 * Log when a Firestore write operation begins.
 * Returns the generated log entry ID so it can be marked success/failure when done.
 */
export function logFirebaseWriteStart(params: {
  path: string;
  type: 'setDoc' | 'updateDoc' | 'deleteDoc';
  caller: string;
  summary: string;
  payload?: any;
  extraDetails?: Record<string, any>;
}): string {
  const now = new Date();
  const id = `write-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
  
  let payloadSizeBytes = 0;
  let sanitizedDetails: Record<string, any> = {};

  if (params.payload) {
    try {
      const jsonStr = JSON.stringify(params.payload);
      payloadSizeBytes = new Blob([jsonStr]).size;
      const isCompressed = Boolean(params.payload?.ordersCompressed);
      sanitizedDetails = {
        payloadSizeBytes,
        payloadSizeKiB: toKiB(payloadSizeBytes),
        isCompressed,
        compressedLengthBytes: isCompressed ? params.payload.ordersCompressed.length : undefined,
        orderCount: params.payload?.orderCount !== undefined 
          ? params.payload.orderCount 
          : (Array.isArray(params.payload?.orders) ? params.payload.orders.length : undefined),
        boardId: params.payload?.id,
        boardName: params.payload?.name,
        keysWritten: Object.keys(params.payload),
        sampleOrderIds: Array.isArray(params.payload?.orders) 
          ? params.payload.orders.slice(0, 5).map((o: any) => `${o.orderNumber || o.id} (${o.styleCode || ''})`) 
          : undefined
      };
    } catch (e) {
      sanitizedDetails = { rawParseError: String(e) };
    }
  }

  if (params.extraDetails) {
    sanitizedDetails = { ...sanitizedDetails, ...params.extraDetails };
  }

  const oversize = payloadSizeBytes > DOC_OVERSIZE_WARN_BYTES;
  if (oversize) {
    sanitizedDetails.oversizeWarning = true;
    console.warn(
      `[Step0 Size Warning] Document '${params.path}' payload is ${toKiB(payloadSizeBytes)} KiB (> 800 KiB limit threshold)!`
    );
  }

  const entry: FirebaseWriteLogEntry = {
    id,
    timestamp: now.toISOString(),
    timeString: now.toTimeString().split(' ')[0] + '.' + String(now.getMilliseconds()).padStart(3, '0'),
    type: params.type,
    path: params.path,
    caller: params.caller,
    status: 'pending',
    summary: oversize ? `⚠️ [>800 KB] ${params.summary}` : params.summary,
    payloadSizeBytes,
    details: sanitizedDetails,
    stackSnippet: getCallerStack()
  };

  memoryLogs.unshift(entry);
  if (memoryLogs.length > MAX_STORED_LOGS) {
    memoryLogs = memoryLogs.slice(0, MAX_STORED_LOGS);
  }
  persistLogs();

  console.log(`[Firestore Audit] ▶️ START write (${params.type}) on '${params.path}' by ${params.caller} [${id}] (${toKiB(payloadSizeBytes)} KiB)`);
  if (params.extraDetails?.step0Breakdown) {
    const b: Step0BoardBreakdown = params.extraDetails.step0Breakdown;
    console.log(
      `[Step0 Breakdown] '${params.path}' total=${b.totalDocKiB} KiB | fields(KiB): orders=${b.fieldSizesKiB.orders}, checkpoints=${b.fieldSizesKiB.checkpoints}, dailyConclusions=${b.fieldSizesKiB.dailyConclusions}, modelCatalogue=${b.fieldSizesKiB.modelCatalogue}, materialList=${b.fieldSizesKiB.materialList}, pantoneOverrides=${b.fieldSizesKiB.pantoneOverrides}, other=${b.fieldSizesKiB.otherCompressed} | checkpoints=${b.checkpointCount}`,
      b.checkpointSizes
    );
  }
  return id;
}

/**
 * Mark a previously started write operation as successful.
 */
export function logFirebaseWriteSuccess(id: string, extraDetails?: Record<string, any>) {
  const entry = memoryLogs.find(e => e.id === id);
  const now = new Date();
  if (entry) {
    entry.status = 'success';
    entry.durationMs = Date.now() - new Date(entry.timestamp).getTime();
    if (extraDetails) {
      entry.details = { ...entry.details, ...extraDetails };
    }
    persistLogs();
    console.log(`[Firestore Audit]  SUCCESS write [${id}] on '${entry.path}' took ${entry.durationMs}ms`);
  }
}

/**
 * Mark a previously started write operation as failed.
 */
export function logFirebaseWriteError(id: string, error: any) {
  const entry = memoryLogs.find(e => e.id === id);
  if (entry) {
    entry.status = 'error';
    entry.durationMs = Date.now() - new Date(entry.timestamp).getTime();
    entry.errorMessage = error?.message || String(error);
    entry.errorCode = error?.code || 'UNKNOWN';
    persistLogs();
    console.warn(`[Firestore Audit] ❌ ERROR write [${id}] on '${entry.path}':`, entry.errorMessage);
  }
}

/**
 * Log when a write was throttled by the client-side rate limiter / circuit breaker.
 */
export function logFirebaseWriteThrottled(params: {
  path: string;
  caller: string;
  reason: string;
  delayMs?: number;
  currentRate?: number;
}) {
  const now = new Date();
  const id = `throttle-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
  const entry: FirebaseWriteLogEntry = {
    id,
    timestamp: now.toISOString(),
    timeString: now.toTimeString().split(' ')[0] + '.' + String(now.getMilliseconds()).padStart(3, '0'),
    type: 'throttled',
    path: params.path,
    caller: params.caller,
    status: 'throttled',
    summary: `Throttled: ${params.reason} (Delay: ${params.delayMs || 0}ms)`,
    details: {
      reason: params.reason,
      delayMs: params.delayMs,
      currentRateInWindow: params.currentRate
    },
    stackSnippet: getCallerStack()
  };

  memoryLogs.unshift(entry);
  if (memoryLogs.length > MAX_STORED_LOGS) {
    memoryLogs = memoryLogs.slice(0, MAX_STORED_LOGS);
  }
  persistLogs();
  console.warn(`[Firestore Audit] ⏳ THROTTLED write on '${params.path}' by ${params.caller}: ${params.reason}`);
}

/**
 * Log when a write was skipped because the payload hash was identical to what is already in Firestore.
 */
export function logFirebaseWriteSkipped(params: {
  path: string;
  caller: string;
  reason: string;
  hashSnippet?: string;
}) {
  const now = new Date();
  const id = `skip-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
  const entry: FirebaseWriteLogEntry = {
    id,
    timestamp: now.toISOString(),
    timeString: now.toTimeString().split(' ')[0] + '.' + String(now.getMilliseconds()).padStart(3, '0'),
    type: 'skipped_duplicate',
    path: params.path,
    caller: params.caller,
    status: 'skipped',
    summary: `Skipped: Content unchanged (${params.reason})`,
    details: {
      reason: params.reason,
      hashSnippet: params.hashSnippet
    }
  };

  memoryLogs.unshift(entry);
  if (memoryLogs.length > MAX_STORED_LOGS) {
    memoryLogs = memoryLogs.slice(0, MAX_STORED_LOGS);
  }
  persistLogs();
}

/**
 * Get all write log entries.
 */
export function getFirebaseWriteLogs(): FirebaseWriteLogEntry[] {
  return [...memoryLogs];
}

/**
 * Clear all write logs from memory and localStorage.
 */
export function clearFirebaseWriteLogs() {
  memoryLogs = [];
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {}
  notifyListeners();
  console.log('[Firestore Audit] All audit logs cleared.');
}

/**
 * Subscribe to real-time log updates.
 */
export function subscribeToFirebaseWriteLogs(listener: (logs: FirebaseWriteLogEntry[]) => void): () => void {
  listeners.push(listener);
  listener([...memoryLogs]);
  return () => {
    listeners = listeners.filter(l => l !== listener);
  };
}

/**
 * Calculate aggregate session stats.
 */
export function getFirebaseWriteStats(): FirebaseWriteStats {
  const totalAttempts = memoryLogs.filter(e => e.type === 'setDoc' || e.type === 'updateDoc' || e.type === 'deleteDoc').length;
  const totalSuccess = memoryLogs.filter(e => e.status === 'success').length;
  const totalThrottled = memoryLogs.filter(e => e.status === 'throttled').length;
  const totalSkipped = memoryLogs.filter(e => e.status === 'skipped').length;
  const totalErrors = memoryLogs.filter(e => e.status === 'error').length;
  const lastWrite = memoryLogs.find(e => e.status === 'success');

  return {
    totalAttempts,
    totalSuccess,
    totalThrottled,
    totalSkipped,
    totalErrors,
    sessionStartTime,
    lastWriteTimestamp: lastWrite?.timestamp
  };
}

/**
 * Export and trigger browser download of write logs as a comprehensive JSON file.
 */
export function downloadFirebaseWriteLogsJson() {
  const stats = getFirebaseWriteStats();
  const exportData = {
    exportedAt: new Date().toISOString(),
    environment: {
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      url: typeof window !== 'undefined' ? window.location.href : '',
      firestoreProjectId: "imagined-agent-m6ppv",
      firestoreDatabaseId: "ai-studio-3ff468a2-0020-45b8-a854-a92e58653b1f"
    },
    stats,
    totalLogEntries: memoryLogs.length,
    logs: memoryLogs
  };

  const jsonStr = JSON.stringify(exportData, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.href = url;
  a.download = `firebase-write-audit-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Export and trigger browser download of write logs as an easy-to-read text summary.
 */
export function downloadFirebaseWriteLogsTxt() {
  const stats = getFirebaseWriteStats();
  let txt = `========================================================================\n`;
  txt += `           ISA KANBAN - FIREBASE WRITE AUDIT REPORT\n`;
  txt += `========================================================================\n\n`;
  txt += `Generated: ${new Date().toISOString()} (${new Date().toLocaleString()})\n`;
  txt += `Project ID: imagined-agent-m6ppv\n`;
  txt += `Database ID: ai-studio-3ff468a2-0020-45b8-a854-a92e58653b1f\n`;
  txt += `User Agent: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'N/A'}\n\n`;
  txt += `--- AUDIT SUMMARY ---\n`;
  txt += `Total Write Attempts : ${stats.totalAttempts}\n`;
  txt += `Successful Writes    : ${stats.totalSuccess}\n`;
  txt += `Throttled Requests   : ${stats.totalThrottled}\n`;
  txt += `Duplicate Skips      : ${stats.totalSkipped}\n`;
  txt += `Error / Rejected     : ${stats.totalErrors}\n`;
  txt += `Session Start        : ${stats.sessionStartTime}\n`;
  txt += `Last Write At        : ${stats.lastWriteTimestamp || 'None'}\n\n`;
  txt += `--- DETAILED WRITE EVENT LOG (${memoryLogs.length} entries) ---\n`;
  txt += `========================================================================\n\n`;

  memoryLogs.forEach((log, index) => {
    txt += `[#${index + 1}] ${log.timeString} | STATUS: [${log.status.toUpperCase()}] | TYPE: ${log.type}\n`;
    txt += `  Target Path  : ${log.path}\n`;
    txt += `  Trigger Caller: ${log.caller}\n`;
    txt += `  Summary      : ${log.summary}\n`;
    if (log.durationMs !== undefined) {
      txt += `  Duration     : ${log.durationMs} ms\n`;
    }
    if (log.payloadSizeBytes) {
      txt += `  Payload Size : ${(log.payloadSizeBytes / 1024).toFixed(2)} KB (${log.payloadSizeBytes} bytes)\n`;
    }
    if (log.errorMessage) {
      txt += `  Error Message: ${log.errorMessage} [Code: ${log.errorCode || 'N/A'}]\n`;
    }
    if (log.details && Object.keys(log.details).length > 0) {
      txt += `  Details      : ${JSON.stringify(log.details)}\n`;
    }
    if (log.stackSnippet) {
      txt += `  Call Stack   : ${log.stackSnippet}\n`;
    }
    txt += `------------------------------------------------------------------------\n`;
  });

  const blob = new Blob([txt], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.href = url;
  a.download = `firebase-write-audit-${dateStr}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
