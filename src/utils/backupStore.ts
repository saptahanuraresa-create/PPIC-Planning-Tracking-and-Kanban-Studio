import LZString from 'lz-string';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  runTransaction,
  writeBatch
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { Checkpoint } from '../types';
import {
  logFirebaseWriteStart,
  logFirebaseWriteSuccess,
  logFirebaseWriteError,
  DOC_OVERSIZE_WARN_BYTES
} from './firestoreLogger';
import { buildFirestoreErrorInfo, OperationType } from './firestoreErrors';

export const SUPPORTED_BOARD_SCHEMA_VERSION = 2;
export const DAILY_AUTO_BACKUP_DOC_ID = 'auto_daily';
export const MANUAL_BACKUP_RETENTION_LIMIT = 10;
const BACKUP_HARD_LIMIT_BYTES = 980 * 1024; // Safety guard just below Firestore 1 MiB limit

export interface FirestoreBackupPayload {
  id: string;
  name: string;
  timestamp: string;
  processes: string[];
  isAutoDaily: boolean;
  backupDate: string | null;
  ordersCompressed: string;
  orderCount: number;
  updatedAt: string;
}

export interface SaveBackupResult {
  checkpoint: Checkpoint;
  sizeBytes: number;
  sizeKiB: number;
  oversizeWarning: boolean;
}

export interface MigrationResult {
  alreadyMigrated: boolean;
  totalLegacyCount: number;
  migratedCount: number;
  skippedExistingCount: number;
  usedBatchedFallback: boolean;
  checkpoints: Checkpoint[];
}

let backupsLoadedFlag = false;
let inFlightListPromise: Promise<Checkpoint[]> | null = null;

export function areBackupsLoaded(): boolean {
  return backupsLoadedFlag;
}

export function resetBackupsLoaded(): void {
  backupsLoadedFlag = false;
  inFlightListPromise = null;
}

function utf8ByteLength(str: string): number {
  try {
    return new Blob([str]).size;
  } catch {
    return str.length;
  }
}

function toKiB(bytes: number): number {
  return Math.round((bytes / 1024) * 100) / 100;
}

export function sanitizeBackupDocId(rawId: string): string {
  let cleaned = (rawId || '').trim().replace(/\//g, '_');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    cleaned = 'cp_' + Math.random().toString(36).substring(2, 11);
  }
  if (/^__.*__$/.test(cleaned)) {
    cleaned = `cp_${cleaned.replace(/^_+|_+$/g, '') || Math.random().toString(36).substring(2, 8)}`;
  }
  return cleaned;
}

export function encodeBackupPayload(checkpoint: Checkpoint): {
  docId: string;
  payload: FirestoreBackupPayload;
  sizeBytes: number;
  sizeKiB: number;
  oversizeWarning: boolean;
} {
  const docId = checkpoint.id === DAILY_AUTO_BACKUP_DOC_ID
    ? DAILY_AUTO_BACKUP_DOC_ID
    : sanitizeBackupDocId(checkpoint.id);

  const orders = Array.isArray(checkpoint.orders) ? checkpoint.orders : [];
  const ordersCompressed = LZString.compressToBase64(JSON.stringify(orders));

  const payload: FirestoreBackupPayload = {
    id: docId,
    name: checkpoint.name || docId,
    timestamp: checkpoint.timestamp || new Date().toISOString(),
    processes: Array.isArray(checkpoint.processes) && checkpoint.processes.length > 0
      ? checkpoint.processes
      : ['Cutting', 'Sewing', 'Finish Good'],
    isAutoDaily: Boolean(checkpoint.isAutoDaily),
    backupDate: checkpoint.backupDate || null,
    ordersCompressed,
    orderCount: orders.length,
    updatedAt: new Date().toISOString()
  };

  const sizeBytes = utf8ByteLength(JSON.stringify(payload));
  const sizeKiB = toKiB(sizeBytes);
  const oversizeWarning = sizeBytes > DOC_OVERSIZE_WARN_BYTES;

  if (oversizeWarning) {
    console.warn(
      `[BackupStore] Warning: Backup doc 'boards/default/backups/${docId}' is ${sizeKiB} KiB (> 800 KiB threshold)!`
    );
  }
  if (sizeBytes > BACKUP_HARD_LIMIT_BYTES) {
    throw new Error(
      `Backup "${payload.name}" is ${sizeKiB} KiB, which exceeds Firestore's 1 MiB document safety limit.`
    );
  }

  return { docId, payload, sizeBytes, sizeKiB, oversizeWarning };
}

export function decodeBackupDoc(docId: string, data: any): Checkpoint | null {
  if (!data || typeof data !== 'object') return null;

  let orders = [];
  if (typeof data.ordersCompressed === 'string' && data.ordersCompressed.length > 0) {
    try {
      const decomp = LZString.decompressFromBase64(data.ordersCompressed);
      if (decomp) {
        const parsed = JSON.parse(decomp);
        if (Array.isArray(parsed)) orders = parsed;
      }
    } catch (err) {
      console.error(`[BackupStore] Failed decompressing backup '${docId}':`, err);
    }
  } else if (Array.isArray(data.orders)) {
    orders = data.orders;
  }

  const checkpoint: Checkpoint = {
    id: typeof data.id === 'string' && data.id ? data.id : docId,
    name: typeof data.name === 'string' && data.name ? data.name : docId,
    timestamp: typeof data.timestamp === 'string' && data.timestamp
      ? data.timestamp
      : (typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString()),
    orders,
    processes: Array.isArray(data.processes) && data.processes.length > 0
      ? data.processes
      : ['Cutting', 'Sewing', 'Finish Good'],
  };

  if (data.isAutoDaily || docId === DAILY_AUTO_BACKUP_DOC_ID || docId.startsWith('auto_daily_')) {
    checkpoint.isAutoDaily = Boolean(data.isAutoDaily ?? (docId === DAILY_AUTO_BACKUP_DOC_ID || docId.startsWith('auto_daily_')));
  }
  if (typeof data.backupDate === 'string' && data.backupDate) {
    checkpoint.backupDate = data.backupDate;
  }

  return checkpoint;
}

export function decodeLegacyCheckpointsFromBoardData(boardData: any): Checkpoint[] {
  if (!boardData || typeof boardData !== 'object') return [];
  let rawCheckpoints: Checkpoint[] = [];
  if (typeof boardData.checkpointsCompressed === 'string' && boardData.checkpointsCompressed.length > 0) {
    try {
      const decomp = LZString.decompressFromBase64(boardData.checkpointsCompressed);
      if (decomp) {
        const parsed = JSON.parse(decomp);
        if (Array.isArray(parsed)) rawCheckpoints = parsed;
      }
    } catch (err) {
      console.error('[BackupStore] Failed decompressing legacy checkpointsCompressed:', err);
    }
  }
  if (rawCheckpoints.length === 0 && Array.isArray(boardData.checkpoints)) {
    rawCheckpoints = boardData.checkpoints;
  }
  return rawCheckpoints
    .filter(cp => cp && typeof cp === 'object' && cp.id)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

/**
 * Loads all backup documents from boards/default/backups on demand.
 * Never called on app boot.
 */
export async function listBackups(): Promise<Checkpoint[]> {
  if (!auth.currentUser) {
    return [];
  }
  if (inFlightListPromise) {
    return inFlightListPromise;
  }

  inFlightListPromise = (async () => {
    try {
      const colRef = collection(db, 'boards', 'default', 'backups');
      const snap = await getDocs(colRef);
      const list: Checkpoint[] = [];
      let totalBytes = 0;

      snap.forEach(docSnap => {
        const data = docSnap.data();
        try {
          totalBytes += utf8ByteLength(JSON.stringify(data));
        } catch {}
        const decoded = decodeBackupDoc(docSnap.id, data);
        if (decoded) {
          list.push(decoded);
        }
      });

      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      backupsLoadedFlag = true;
      console.log(
        `[BackupStore] listBackups loaded ${list.length} document(s) from boards/default/backups (${toKiB(totalBytes)} KiB total).`
      );
      return list;
    } catch (err) {
      const info = buildFirestoreErrorInfo(err, OperationType.LIST, 'boards/default/backups');
      console.error('[BackupStore] listBackups failed:', JSON.stringify(info));
      throw err;
    } finally {
      inFlightListPromise = null;
    }
  })();

  return inFlightListPromise;
}

/**
 * Saves one checkpoint document to boards/default/backups/{id}.
 * Enforces that listBackups() has finished loading before any checkpoint write.
 */
export async function saveBackup(
  checkpoint: Checkpoint,
  caller: string = 'backupStore.saveBackup'
): Promise<SaveBackupResult> {
  if (!backupsLoadedFlag) {
    throw new Error('Cannot save checkpoint before backups have finished loading.');
  }

  const { docId, payload, sizeBytes, sizeKiB, oversizeWarning } = encodeBackupPayload(checkpoint);
  const path = `boards/default/backups/${docId}`;

  const logId = logFirebaseWriteStart({
    path,
    type: 'setDoc',
    caller,
    summary: `Saved backup "${payload.name}" (${payload.orderCount} orders, ${sizeKiB} KiB)`,
    payload,
    extraDetails: {
      backupSizeKiB: sizeKiB,
      oversizeWarning,
      isAutoDaily: payload.isAutoDaily,
      backupDate: payload.backupDate,
    }
  });

  try {
    await setDoc(doc(db, 'boards', 'default', 'backups', docId), payload);
    logFirebaseWriteSuccess(logId, {
      backupId: docId,
      orderCount: payload.orderCount,
      sizeKiB
    });
    return {
      checkpoint: { ...checkpoint, id: docId },
      sizeBytes,
      sizeKiB,
      oversizeWarning
    };
  } catch (err) {
    logFirebaseWriteError(logId, err);
    throw err;
  }
}

/**
 * Permanently deletes one checkpoint document from boards/default/backups/{id}.
 */
export async function deleteBackup(
  id: string,
  caller: string = 'backupStore.deleteBackup'
): Promise<void> {
  if (!backupsLoadedFlag) {
    throw new Error('Cannot delete checkpoint before backups have finished loading.');
  }

  const docId = sanitizeBackupDocId(id);
  const path = `boards/default/backups/${docId}`;
  const logId = logFirebaseWriteStart({
    path,
    type: 'deleteDoc',
    caller,
    summary: `Deleted backup document '${docId}'`
  });

  try {
    await deleteDoc(doc(db, 'boards', 'default', 'backups', docId));
    logFirebaseWriteSuccess(logId, { backupId: docId });
  } catch (err) {
    logFirebaseWriteError(logId, err);
    throw err;
  }
}

/**
 * Imports new checkpoints into boards/default/backups/{id}, skipping existing IDs.
 */
export async function importBackups(
  checkpointsToImport: Checkpoint[],
  existingIds?: Set<string>
): Promise<{ imported: Checkpoint[]; skippedCount: number; oversizeWarnings: string[] }> {
  if (!backupsLoadedFlag) {
    throw new Error('Cannot import checkpoints before backups have finished loading.');
  }

  const knownIds = existingIds ? new Set(existingIds) : new Set<string>();
  if (!existingIds) {
    const current = await listBackups();
    current.forEach(cp => knownIds.add(cp.id));
  }

  const imported: Checkpoint[] = [];
  const oversizeWarnings: string[] = [];
  let skippedCount = 0;

  for (const cp of checkpointsToImport) {
    if (!cp || !cp.id) continue;
    const normalizedId = sanitizeBackupDocId(cp.id);
    if (knownIds.has(cp.id) || knownIds.has(normalizedId)) {
      skippedCount++;
      continue;
    }
    const result = await saveBackup({ ...cp, id: normalizedId }, 'backupStore.importBackups');
    imported.push(result.checkpoint);
    knownIds.add(result.checkpoint.id);
    if (result.oversizeWarning) {
      oversizeWarnings.push(`${result.checkpoint.name} (${result.sizeKiB} KiB)`);
    }
  }

  return { imported, skippedCount, oversizeWarnings };
}

/**
 * Downloads the exact raw boards/default Firestore document JSON before running migration.
 */
export async function downloadRawBoardBackupJson(): Promise<void> {
  const boardRef = doc(db, 'boards', 'default');
  const snap = await getDoc(boardRef);
  if (!snap.exists()) {
    throw new Error('boards/default document was not found in Firestore.');
  }
  const rawPayload = {
    exportedAt: new Date().toISOString(),
    path: 'boards/default',
    document: snap.data()
  };
  const jsonStr = JSON.stringify(rawPayload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.href = url;
  a.download = `boards_default_raw_pre_migration_${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Step 3: One-time transaction migration from boards/default.checkpointsCompressed
 * into boards/default/backups/{id}. Safe under concurrent runs from two editors.
 */
export async function migrateLegacyCheckpointsToSubcollection(): Promise<MigrationResult> {
  const boardRef = doc(db, 'boards', 'default');
  const backupsColRef = collection(db, 'boards', 'default', 'backups');

  // Pre-check document size / count so > 400 checkpoints use chunked batches + final schema tx
  const preSnap = await getDoc(boardRef);
  if (!preSnap.exists()) {
    throw new Error('boards/default does not exist.');
  }
  const preData = preSnap.data() as any;
  if (Number(preData?.schemaVersion) >= SUPPORTED_BOARD_SCHEMA_VERSION) {
    const latest = await listBackups();
    return {
      alreadyMigrated: true,
      totalLegacyCount: 0,
      migratedCount: 0,
      skippedExistingCount: 0,
      usedBatchedFallback: false,
      checkpoints: latest
    };
  }

  const preLegacy = decodeLegacyCheckpointsFromBoardData(preData);

  // Branch A (> 400 checkpoints): split writes into 400-doc batches, then set schemaVersion: 2 last in a transaction
  if (preLegacy.length > 400) {
    const existingSnap = await getDocs(backupsColRef);
    const existingIds = new Set<string>();
    existingSnap.forEach(d => existingIds.add(d.id));

    const uniqueLegacy: Checkpoint[] = [];
    const seen = new Set<string>();
    for (const cp of preLegacy) {
      const id = sanitizeBackupDocId(cp.id);
      if (seen.has(id)) continue;
      seen.add(id);
      uniqueLegacy.push({ ...cp, id });
    }

    const toCreate = uniqueLegacy.filter(cp => !existingIds.has(cp.id));
    const skippedExistingCount = uniqueLegacy.length - toCreate.length;

    const BATCH_LIMIT = 400;
    for (let i = 0; i < toCreate.length; i += BATCH_LIMIT) {
      const chunk = toCreate.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      const logIds: Array<{ id: string; docId: string; orderCount: number; sizeKiB: number }> = [];

      for (const cp of chunk) {
        const { docId, payload, sizeKiB, oversizeWarning } = encodeBackupPayload(cp);
        const logId = logFirebaseWriteStart({
          path: `boards/default/backups/${docId}`,
          type: 'setDoc',
          caller: 'migrateLegacyCheckpoints (batched)',
          summary: `Migrated checkpoint "${payload.name}" (${payload.orderCount} orders, ${sizeKiB} KiB)`,
          payload,
          extraDetails: { backupSizeKiB: sizeKiB, oversizeWarning }
        });
        logIds.push({ id: logId, docId, orderCount: payload.orderCount, sizeKiB });
        batch.set(doc(db, 'boards', 'default', 'backups', docId), payload);
      }

      try {
        await batch.commit();
        logIds.forEach(l => logFirebaseWriteSuccess(l.id, { backupId: l.docId, orderCount: l.orderCount, sizeKiB: l.sizeKiB }));
      } catch (err) {
        logIds.forEach(l => logFirebaseWriteError(l.id, err));
        throw err;
      }
    }

    // Final transaction sets schemaVersion: 2 and clears checkpointsCompressed
    let alreadyMigratedFinal = false;
    const finalLogId = logFirebaseWriteStart({
      path: 'boards/default',
      type: 'updateDoc',
      caller: 'migrateLegacyCheckpoints (batched final schemaVersion)',
      summary: 'Cleared legacy checkpointsCompressed and set schemaVersion=2 on boards/default',
      payload: { checkpointsCompressed: null, schemaVersion: SUPPORTED_BOARD_SCHEMA_VERSION }
    });

    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(boardRef);
        const data = snap.data() as any;
        if (Number(data?.schemaVersion) >= SUPPORTED_BOARD_SCHEMA_VERSION) {
          alreadyMigratedFinal = true;
          return;
        }
        const updates: Record<string, any> = {
          checkpointsCompressed: null,
          schemaVersion: SUPPORTED_BOARD_SCHEMA_VERSION,
          revision: (Number(data?.revision) || 0) + 1,
          updatedAt: new Date().toISOString()
        };
        if (data && 'checkpoints' in data) {
          updates.checkpoints = null;
        }
        tx.update(boardRef, updates);
      });
      logFirebaseWriteSuccess(finalLogId, { alreadyMigrated: alreadyMigratedFinal });
    } catch (err) {
      logFirebaseWriteError(finalLogId, err);
      const latest = await listBackups();
      return {
        alreadyMigrated: true,
        totalLegacyCount: uniqueLegacy.length,
        migratedCount: 0,
        skippedExistingCount,
        usedBatchedFallback: true,
        checkpoints: latest
      };
    }

    const latest = await listBackups();
    return {
      alreadyMigrated: alreadyMigratedFinal,
      totalLegacyCount: uniqueLegacy.length,
      migratedCount: alreadyMigratedFinal ? 0 : toCreate.length,
      skippedExistingCount,
      usedBatchedFallback: true,
      checkpoints: latest
    };
  }

  // Branch B (<= 400 checkpoints): Atomic single runTransaction
  // Pre-list existing IDs outside tx AND verify inside tx via tx.get() before any tx writes.
  let txResult: {
    alreadyMigrated: boolean;
    totalLegacyCount: number;
    migratedCount: number;
    skippedExistingCount: number;
  } = {
    alreadyMigrated: false,
    totalLegacyCount: 0,
    migratedCount: 0,
    skippedExistingCount: 0
  };

  const pendingLogEntries: Array<{ logId: string; docId: string; sizeKiB?: number; orderCount?: number }> = [];

  try {
    await runTransaction(db, async (tx) => {
      pendingLogEntries.length = 0;

      // 1. Read boards/default
      const boardSnap = await tx.get(boardRef);
      if (!boardSnap.exists()) {
        throw new Error('boards/default does not exist.');
      }
      const boardData = boardSnap.data() as any;
      if (Number(boardData?.schemaVersion) >= SUPPORTED_BOARD_SCHEMA_VERSION) {
        txResult = {
          alreadyMigrated: true,
          totalLegacyCount: 0,
          migratedCount: 0,
          skippedExistingCount: 0
        };
        return;
      }

      // 2. Decode legacy checkpoints
      const decodedLegacy = decodeLegacyCheckpointsFromBoardData(boardData);
      const dedupMap = new Map<string, Checkpoint>();
      for (const cp of decodedLegacy) {
        const docId = sanitizeBackupDocId(cp.id);
        if (!dedupMap.has(docId)) {
          dedupMap.set(docId, { ...cp, id: docId });
        }
      }
      const uniqueLegacy = Array.from(dedupMap.values());

      // 3. Read all target backups/* docs inside transaction before any writes
      const existingRefsAndSnaps = await Promise.all(
        uniqueLegacy.map(async (cp) => {
          const ref = doc(db, 'boards', 'default', 'backups', cp.id);
          const snap = await tx.get(ref);
          return { cp, ref, exists: snap.exists() };
        })
      );

      let migratedCount = 0;
      let skippedExistingCount = 0;

      // 4. Write missing backups/* documents inside transaction (never overwrite existing ones)
      for (const item of existingRefsAndSnaps) {
        if (item.exists) {
          skippedExistingCount++;
          continue;
        }
        const { docId, payload, sizeKiB, oversizeWarning } = encodeBackupPayload(item.cp);
        const logId = logFirebaseWriteStart({
          path: `boards/default/backups/${docId}`,
          type: 'setDoc',
          caller: 'migrateLegacyCheckpoints (transaction)',
          summary: `Migrated checkpoint "${payload.name}" (${payload.orderCount} orders, ${sizeKiB} KiB)`,
          payload,
          extraDetails: { backupSizeKiB: sizeKiB, oversizeWarning }
        });
        pendingLogEntries.push({ logId, docId, sizeKiB, orderCount: payload.orderCount });
        tx.set(item.ref, payload);
        migratedCount++;
      }

      // 5. Clear legacy checkpointsCompressed and set schemaVersion: 2 on boards/default
      const boardUpdates: Record<string, any> = {
        checkpointsCompressed: null,
        schemaVersion: SUPPORTED_BOARD_SCHEMA_VERSION,
        revision: (Number(boardData?.revision) || 0) + 1,
        updatedAt: new Date().toISOString()
      };
      if (boardData && 'checkpoints' in boardData) {
        boardUpdates.checkpoints = null;
      }
      const boardLogId = logFirebaseWriteStart({
        path: 'boards/default',
        type: 'updateDoc',
        caller: 'migrateLegacyCheckpoints (transaction)',
        summary: `Cleared legacy checkpointsCompressed and set schemaVersion=${SUPPORTED_BOARD_SCHEMA_VERSION}`,
        payload: boardUpdates
      });
      pendingLogEntries.push({ logId: boardLogId, docId: 'default' });
      tx.update(boardRef, boardUpdates);

      txResult = {
        alreadyMigrated: false,
        totalLegacyCount: uniqueLegacy.length,
        migratedCount,
        skippedExistingCount
      };
    });

    pendingLogEntries.forEach(entry => {
      logFirebaseWriteSuccess(entry.logId, {
        backupId: entry.docId,
        orderCount: entry.orderCount,
        sizeKiB: entry.sizeKiB
      });
    });

    const latest = await listBackups();
    return {
      ...txResult,
      usedBatchedFallback: false,
      checkpoints: latest
    };
  } catch (err) {
    pendingLogEntries.forEach(entry => logFirebaseWriteError(entry.logId, err));

    // If a concurrent editor migrated first and caused a transaction conflict, verify and re-read safely
    try {
      const checkSnap = await getDoc(boardRef);
      if (checkSnap.exists() && Number((checkSnap.data() as any)?.schemaVersion) >= SUPPORTED_BOARD_SCHEMA_VERSION) {
        const latest = await listBackups();
        return {
          alreadyMigrated: true,
          totalLegacyCount: preLegacy.length,
          migratedCount: 0,
          skippedExistingCount: preLegacy.length,
          usedBatchedFallback: false,
          checkpoints: latest
        };
      }
    } catch {}

    throw err;
  }
}

/**
 * Step 6: Retention helper — keeps the latest 10 manual checkpoints plus auto_daily.
 */
export function getRetentionPruneCandidates(
  checkpoints: Checkpoint[],
  manualLimit: number = MANUAL_BACKUP_RETENTION_LIMIT
): {
  autoDaily: Checkpoint[];
  keptManual: Checkpoint[];
  toDelete: Checkpoint[];
} {
  const autoDaily = checkpoints.filter(cp => cp.id === DAILY_AUTO_BACKUP_DOC_ID);
  const manualCandidates = checkpoints
    .filter(cp => cp.id !== DAILY_AUTO_BACKUP_DOC_ID)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const keptManual = manualCandidates.slice(0, manualLimit);
  const toDelete = manualCandidates.slice(manualLimit);
  return { autoDaily, keptManual, toDelete };
}

/**
 * Step 6: Deletes each specified checkpoint document via deleteBackup().
 */
export async function pruneExcessBackups(backupsToDelete: Checkpoint[]): Promise<number> {
  if (!backupsLoadedFlag) {
    throw new Error('Cannot prune backups before listBackups() has finished loading.');
  }
  let deletedCount = 0;
  for (const cp of backupsToDelete) {
    if (!cp?.id || cp.id === DAILY_AUTO_BACKUP_DOC_ID) continue;
    await deleteBackup(cp.id, 'backupStore.retentionPrune');
    deletedCount++;
  }
  return deletedCount;
}
