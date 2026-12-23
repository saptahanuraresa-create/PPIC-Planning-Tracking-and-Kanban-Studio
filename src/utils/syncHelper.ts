import type { Board, ProductionOrder } from '../types';

/**
 * Safely parses any date string into Unix millisecond timestamp.
 * Supports ISO strings, YYYY-MM-DD, and fallback Date constructor.
 */
export function parseActualTimestamp(dateStr?: string | null): number {
  if (!dateStr || typeof dateStr !== 'string') return 0;
  const trimmed = dateStr.trim();
  if (!trimmed) return 0;

  // Handle YYYY-MM-DD format explicitly
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const ms = Date.UTC(y, m - 1, d, 12, 0, 0); // Noon UTC for date-only values to avoid boundary shifts
    return isNaN(ms) ? 0 : ms;
  }

  const ms = new Date(trimmed).getTime();
  return isNaN(ms) ? 0 : ms;
}

/**
 * Extracts the latest ACTUAL stage timestamp (in milliseconds) for an order,
 * focusing strictly on actual cut, sew, and finished goods (FG) stages.
 */
export function getOrderLatestActualStageTimestamp(order: ProductionOrder | null | undefined): number {
  if (!order) return 0;
  let latest = 0;

  const check = (val?: string | null) => {
    if (!val) return;
    const t = parseActualTimestamp(val);
    if (t > latest) {
      latest = t;
    }
  };

  // 1. Direct explicit actual stage fields:
  check(order.actualCuttingStart);
  check(order.actualSewingStart);
  check(order.actualFGFinishDate);

  // 2. Status history transition logs entering cutting, sewing, or FG stages:
  if (Array.isArray(order.history)) {
    for (const h of order.history) {
      if (!h || !h.timestamp) continue;
      const toNorm = (h.toStatus || '').toLowerCase();
      if (
        toNorm.includes('cut') ||
        toNorm.includes('potong') ||
        toNorm.includes('sew') ||
        toNorm.includes('jahit') ||
        toNorm.includes('finish') ||
        toNorm.includes('good') ||
        toNorm.includes('fg') ||
        toNorm.includes('done') ||
        toNorm.includes('complete')
      ) {
        check(h.timestamp);
      }
    }
  }

  return latest;
}

/**
 * Extracts the latest overall activity timestamp for an order,
 * including actual stage dates and any status history updates.
 */
export function getOrderLatestActivityTimestamp(order: ProductionOrder | null | undefined): number {
  if (!order) return 0;
  let latest = getOrderLatestActualStageTimestamp(order);

  if (Array.isArray(order.history)) {
    for (const h of order.history) {
      if (!h || !h.timestamp) continue;
      const t = parseActualTimestamp(h.timestamp);
      if (t > latest) {
        latest = t;
      }
    }
  }

  return latest;
}

/**
 * Compares two versions of the same order (Local vs Cloud).
 * Prioritizes actual stage dates (Cut, Sew, FG).
 * Returns: 'local' | 'cloud' | 'equal'
 */
export function compareOrdersByActualStage(
  localOrder: ProductionOrder,
  cloudOrder: ProductionOrder
): 'local' | 'cloud' | 'equal' {
  // 0. Explicit edits. Saving an edited order stamps it with `updatedAt`. The most recently
  //    edited copy wins, even when the edit moved an actual date EARLIER (a correction), which
  //    the date rules below would otherwise treat as the "older" copy and silently revert.
  const localEditedAt = parseActualTimestamp((localOrder as any).updatedAt);
  const cloudEditedAt = parseActualTimestamp((cloudOrder as any).updatedAt);
  if (localEditedAt !== cloudEditedAt && (localEditedAt > 0 || cloudEditedAt > 0)) {
    return localEditedAt > cloudEditedAt ? 'local' : 'cloud';
  }

  // 1. Primary rule: Compare latest actual stage date (Cut, Sew, FG)
  const localActual = getOrderLatestActualStageTimestamp(localOrder);
  const cloudActual = getOrderLatestActualStageTimestamp(cloudOrder);

  if (localActual > cloudActual) return 'local';
  if (cloudActual > localActual) return 'cloud';

  // 2. Secondary rule: If actual stage timestamps are identical or zero, check any activity history
  const localActivity = getOrderLatestActivityTimestamp(localOrder);
  const cloudActivity = getOrderLatestActivityTimestamp(cloudOrder);

  if (localActivity > cloudActivity) return 'local';
  if (cloudActivity > localActivity) return 'cloud';

  // 3. Completeness of actual stage fields:
  // e.g. one version has actualSewingStart defined while the other has none
  const localScore =
    (localOrder.actualCuttingStart ? 1 : 0) +
    (localOrder.actualSewingStart ? 1 : 0) +
    (localOrder.actualFGFinishDate ? 1 : 0);
  const cloudScore =
    (cloudOrder.actualCuttingStart ? 1 : 0) +
    (cloudOrder.actualSewingStart ? 1 : 0) +
    (cloudOrder.actualFGFinishDate ? 1 : 0);

  if (localScore > cloudScore) return 'local';
  if (cloudScore > localScore) return 'cloud';

  // 4. History log depth
  const localHistLen = localOrder.history?.length || 0;
  const cloudHistLen = cloudOrder.history?.length || 0;
  if (localHistLen > cloudHistLen) return 'local';
  if (cloudHistLen > localHistLen) return 'cloud';

  // 5. Preserving intentional local flags (Can't Deliver, Delivered Next Month, or reasons)
  if (
    Boolean(localOrder.isMissed) !== Boolean(cloudOrder.isMissed) ||
    Boolean(localOrder.isDeliveredNextMonth) !== Boolean(cloudOrder.isDeliveredNextMonth) ||
    (localOrder.missedReason || '') !== (cloudOrder.missedReason || '')
  ) {
    return 'local';
  }

  return 'equal';
}

/**
 * Aggregates board-level statistics focusing on actual stage dates.
 */
export function getBoardActualStageStats(board: Partial<Board> | null | undefined): {
  maxActualStageTime: number;
  maxActualDateFormatted: string;
  ordersWithActualCount: number;
  totalOrders: number;
  updatedAtTime: number;
} {
  if (!board) {
    return {
      maxActualStageTime: 0,
      maxActualDateFormatted: 'None',
      ordersWithActualCount: 0,
      totalOrders: 0,
      updatedAtTime: 0
    };
  }

  const orders = Array.isArray(board.orders) ? board.orders : [];
  let maxActualStageTime = 0;
  let ordersWithActualCount = 0;

  for (const o of orders) {
    const t = getOrderLatestActualStageTimestamp(o);
    if (t > maxActualStageTime) {
      maxActualStageTime = t;
    }
    if (o.actualCuttingStart || o.actualSewingStart || o.actualFGFinishDate) {
      ordersWithActualCount++;
    }
  }

  const updatedAtTime = parseActualTimestamp(board.updatedAt);
  const maxActualDateFormatted = maxActualStageTime > 0
    ? new Date(maxActualStageTime).toISOString().split('T')[0]
    : 'None';

  return {
    maxActualStageTime,
    maxActualDateFormatted,
    ordersWithActualCount,
    totalOrders: orders.length,
    updatedAtTime
  };
}

/**
 * Detects that the cloud document was rolled back to an older copy.
 * Every successful save bumps a monotonically increasing `revision` number stored in the
 * cloud document. This device remembers the highest revision it has seen. If the cloud now
 * reports a LOWER revision (or none, because an older client overwrote the document without
 * the field), the cloud copy is older than what this device already knew about.
 *
 * This deliberately does NOT depend on order activity dates, so a stale device that makes
 * one fresh edit can never look "newer" than a healthy cloud.
 */
export function isCloudRollback(
  cloudRevision: number | undefined | null,
  lastSeenRevision: number
): boolean {
  if (!lastSeenRevision || lastSeenRevision <= 0) return false; // nothing known yet
  const cloudRev = Number(cloudRevision) || 0;
  return cloudRev < lastSeenRevision;
}

export interface ReconcileOptions {
  /**
   * Order ids that the cloud contained at this device's last successful sync.
   * A local order that is in this set but missing from the cloud now was deleted or
   * archived elsewhere, so it must NOT be resurrected. Orders not in this set were created
   * on this device since the last sync and are preserved.
   */
  knownIds?: Set<string>;
  /** True when isCloudRollback() flagged the cloud copy as older than what this device saw. */
  cloudRegressed?: boolean;
  /** Which side wins when an order's actual-stage data is identical. Snapshot: 'cloud'. Write: 'local'. */
  preferOnTie?: 'local' | 'cloud';
  /**
   * Ids of orders that were moved to the archive (boards/default/archive/*). They live in the
   * archive for good, so they are never allowed back onto the live board, whichever side
   * (this device or the cloud) still holds an old copy of them.
   */
  archivedIds?: Set<string>;
}

export interface ReconcileResult {
  reconciledBoard: Board;
  localWonCount: number;
  cloudWonCount: number;
  localOnlyCount: number;
  cloudOnlyCount: number;
  droppedStaleLocalCount: number;
  droppedCloudOnlyCount: number;
  droppedArchivedCount: number;
  droppedDeletedCloudCount: number;
  cloudRegressed: boolean;
  shouldPushToCloud: boolean;
  summary: string;
}

const isNonEmptyArray = (v: unknown): boolean => Array.isArray(v) && v.length > 0;
const isNonEmptyObject = (v: unknown): boolean =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length > 0;

/**
 * Reconciles local board data and incoming Firebase cloud data, order by order.
 *
 * Rules:
 *  - Orders present on both sides: the one with the latest actual stage date (cut/sew/FG) wins.
 *  - Orders deleted on this device are never resurrected (matched by id OR order number),
 *    unless restored or re-created after the deletion timestamp.
 *  - Local-only orders: kept only if created here since the last sync (not in knownIds and not actively deleted).
 *    Otherwise they were deleted/archived elsewhere and are dropped.
 *  - Cloud-only orders: added, unless the cloud was rolled back, in which case the cloud copy
 *    is an old snapshot and this device's data is trusted (cloud-only orders are not added).
 */
export function reconcileBoardData(
  localBoard: Board | null,
  cloudBoard: Board,
  deletedOrderIds: Set<string> = new Set(),
  options: ReconcileOptions = {}
): ReconcileResult {
  const { knownIds, cloudRegressed = false, preferOnTie = 'cloud', archivedIds } = options;

  // If no local board exists or local has 0 orders, cloud wins directly
  // (still removing any archived orders that an old device pushed back into the cloud board)
  if (!localBoard || !Array.isArray(localBoard.orders) || localBoard.orders.length === 0) {
    const cloudAll = cloudBoard.orders || [];
    const cloudKept = archivedIds && archivedIds.size > 0
      ? cloudAll.filter(o => !(o?.id && archivedIds.has(o.id)))
      : cloudAll;
    const droppedFromCloud = cloudAll.length - cloudKept.length;
    return {
      reconciledBoard: droppedFromCloud > 0 ? { ...cloudBoard, orders: cloudKept } : cloudBoard,
      localWonCount: 0,
      cloudWonCount: cloudKept.length,
      localOnlyCount: 0,
      cloudOnlyCount: cloudKept.length,
      droppedStaleLocalCount: 0,
      droppedCloudOnlyCount: 0,
      droppedArchivedCount: droppedFromCloud,
      droppedDeletedCloudCount: 0,
      cloudRegressed: false,
      shouldPushToCloud: droppedFromCloud > 0,
      summary: 'Initial cloud hydration (no local data present).' +
        (droppedFromCloud > 0 ? ` Removed ${droppedFromCloud} archived orders from the live board.` : '')
    };
  }

  const localOrders = localBoard.orders;
  const cloudOrders = cloudBoard.orders || [];

  // Index active un-restored deletion timestamps and restored timestamps across local & cloud deletedOrders
  const activeDeletedAtMap = new Map<string, number>();
  const latestRestoredAtMap = new Map<string, number>();
  const indexDeletedRecords = (records: Board['deletedOrders']) => {
    if (!Array.isArray(records)) return;
    for (const rec of records) {
      if (!rec?.order) continue;
      const keys = [rec.order.id, rec.order.orderNumber].filter(Boolean) as string[];
      if (rec.restoredAt) {
        const rTs = parseActualTimestamp(rec.restoredAt);
        for (const k of keys) {
          const prevR = latestRestoredAtMap.get(k) || 0;
          if (rTs > prevR) latestRestoredAtMap.set(k, rTs);
        }
        continue;
      }
      const dTs = parseActualTimestamp(rec.deletedAt);
      if (dTs > 0) {
        for (const k of keys) {
          const prevD = activeDeletedAtMap.get(k) || 0;
          if (dTs > prevD) activeDeletedAtMap.set(k, dTs);
        }
      }
    }
  };
  indexDeletedRecords(cloudBoard.deletedOrders);
  indexDeletedRecords(localBoard.deletedOrders);

  // Index orders by ID
  const localOrdersMap = new Map<string, ProductionOrder>();
  localOrders.forEach(o => {
    if (o?.id) localOrdersMap.set(o.id, o);
  });

  const cloudOrdersMap = new Map<string, ProductionOrder>();
  cloudOrders.forEach(o => {
    if (o?.id) cloudOrdersMap.set(o.id, o);
  });

  const allOrderIds = new Set([...localOrdersMap.keys(), ...cloudOrdersMap.keys()]);

  const reconciledOrders: ProductionOrder[] = [];
  let localWonCount = 0;
  let cloudWonCount = 0;
  let localOnlyCount = 0;
  let cloudOnlyCount = 0;
  let droppedStaleLocalCount = 0;
  let droppedCloudOnlyCount = 0;
  let droppedArchivedCount = 0;
  let droppedDeletedCloudCount = 0;

  for (const id of allOrderIds) {
    const localOrd = localOrdersMap.get(id);
    const cloudOrd = cloudOrdersMap.get(id);

    // Respect deliberate deletions. The deleted list stores ORDER NUMBERS, while order ids are
    // usually "PO-" + order number, so both must be checked.
    const orderNumber = localOrd?.orderNumber ?? cloudOrd?.orderNumber ?? '';
    const isInLocalDeletedSet = deletedOrderIds.has(id) || Boolean(orderNumber && deletedOrderIds.has(orderNumber));
    const activeDeletedTs = Math.max(
      activeDeletedAtMap.get(id) || 0,
      orderNumber ? (activeDeletedAtMap.get(orderNumber) || 0) : 0
    );
    const latestRestoredTs = Math.max(
      latestRestoredAtMap.get(id) || 0,
      orderNumber ? (latestRestoredAtMap.get(orderNumber) || 0) : 0
    );
    const cloudOrderUpdatedTs = parseActualTimestamp((cloudOrd as any)?.updatedAt);
    const localOrderUpdatedTs = parseActualTimestamp((localOrd as any)?.updatedAt);

    const wasRestoredAfterDelete = latestRestoredTs > 0 && latestRestoredTs >= activeDeletedTs;
    const cloudEditedAfterDelete = Boolean(cloudOrd && activeDeletedTs > 0 && cloudOrderUpdatedTs > activeDeletedTs);

    if (isInLocalDeletedSet && !wasRestoredAfterDelete && !cloudEditedAfterDelete) {
      if (cloudOrd) droppedDeletedCloudCount++;
      continue;
    }

    // Archived orders belong in boards/default/archive only. Never let them back onto the live
    // board, even if this device or the cloud still holds an old copy (works regardless of
    // knownIds or rollback detection).
    if (archivedIds && archivedIds.has(id)) {
      droppedArchivedCount++;
      continue;
    }

    if (localOrd && cloudOrd) {
      const winner = compareOrdersByActualStage(localOrd, cloudOrd);
      if (winner === 'local') {
        reconciledOrders.push(localOrd);
        localWonCount++;
      } else if (winner === 'cloud') {
        reconciledOrders.push(cloudOrd);
        cloudWonCount++;
      } else if (preferOnTie === 'local') {
        reconciledOrders.push(localOrd);
      } else {
        reconciledOrders.push(cloudOrd);
      }
    } else if (localOrd && !cloudOrd) {
      const wasDeletedOnAnotherDevice = activeDeletedTs > 0 && localOrderUpdatedTs <= activeDeletedTs;
      if (!cloudRegressed && ((knownIds && knownIds.has(id)) || wasDeletedOnAnotherDevice)) {
        // The cloud had this order at our last sync (or deletedOrders confirms its deletion) and
        // no longer does: it was deleted or archived on another device. Do not bring it back.
        droppedStaleLocalCount++;
        continue;
      }
      reconciledOrders.push(localOrd);
      localOnlyCount++;
    } else if (!localOrd && cloudOrd) {
      if (cloudRegressed) {
        // Cloud is an old snapshot: its extra orders are outdated copies. They are kept
        // in the safety backup written by the caller instead of being merged back in.
        droppedCloudOnlyCount++;
        continue;
      }
      reconciledOrders.push(cloudOrd);
      cloudOnlyCount++;
    }
  }

  // Checkpoints live in boards/default/backups/{id} and are never merged inside reconcileBoardData.

  // Settings: normally the cloud copy wins when it has data. After a rollback the cloud copy
  // is old, so this device's settings win when it has data.
  const pickArray = <T,>(cloudVal: T[] | undefined, localVal: T[] | undefined, fallback: T[]): T[] => {
    const first = cloudRegressed ? localVal : cloudVal;
    const second = cloudRegressed ? cloudVal : localVal;
    if (isNonEmptyArray(first)) return first as T[];
    if (isNonEmptyArray(second)) return second as T[];
    return fallback;
  };
  const pickObject = <T extends object>(cloudVal: T | undefined, localVal: T | undefined): T => {
    const first = cloudRegressed ? localVal : cloudVal;
    const second = cloudRegressed ? cloudVal : localVal;
    if (isNonEmptyObject(first)) return first as T;
    if (isNonEmptyObject(second)) return second as T;
    return {} as T;
  };

  const baseCatalogue = pickArray(cloudBoard.modelCatalogue, localBoard.modelCatalogue, []);
  let hasNewerLocalCatalogueModel = false;
  const localCatById = new Map((localBoard.modelCatalogue || []).map(m => [m.id, m]));
  const reconciledCatalogue = cloudRegressed
    ? baseCatalogue
    : baseCatalogue.map(cloudModel => {
        const localModel = cloudModel?.id ? localCatById.get(cloudModel.id) : undefined;
        if (localModel) {
          const localTime = parseActualTimestamp(localModel.updatedAt);
          const cloudTime = parseActualTimestamp(cloudModel.updatedAt);
          if (localTime > cloudTime) {
            hasNewerLocalCatalogueModel = true;
            return localModel;
          }
        }
        return cloudModel;
      });

  const reconciledMaterialList =
    !cloudRegressed && cloudBoard.materialList !== undefined
      ? cloudBoard.materialList
      : (localBoard.materialList ?? cloudBoard.materialList ?? []);
  const migratedLocalMaterialListToCloud =
    cloudBoard.materialList === undefined && isNonEmptyArray(localBoard.materialList);
  const reconciledLeadTimes = pickObject(cloudBoard.modelLeadTimes, localBoard.modelLeadTimes);
  const reconciledPantoneOverrides =
    !cloudRegressed && cloudBoard.pantoneOverrides !== undefined
      ? cloudBoard.pantoneOverrides
      : (localBoard.pantoneOverrides ?? cloudBoard.pantoneOverrides ?? {});
  const migratedLocalPantoneToCloud =
    cloudBoard.pantoneOverrides === undefined && isNonEmptyObject(localBoard.pantoneOverrides);
  const reconciledProcesses = pickArray(cloudBoard.processes, localBoard.processes, ['Cutting', 'Sewing', 'Finish Good']);
  const reconciledOffDays = pickArray(cloudBoard.offDays, localBoard.offDays, []);
  const reconciledOvtDays = pickArray(cloudBoard.ovtDays, localBoard.ovtDays, []);
  const reconciledOvtConfigs = pickObject(cloudBoard.ovtConfigs, localBoard.ovtConfigs);
  const reconciledRemarks = pickObject(cloudBoard.dashboardRemarksMap, localBoard.dashboardRemarksMap);

  const reconciledDailyConclusions: Record<string, any> = {};
  const cloudConclusions = cloudBoard.dailyConclusions || {};
  const localConclusions = localBoard.dailyConclusions || {};
  const allConclusionDates = new Set([
    ...Object.keys(cloudConclusions),
    ...Object.keys(localConclusions)
  ]);
  allConclusionDates.forEach(dateKey => {
    const cRec = cloudConclusions[dateKey];
    const lRec = localConclusions[dateKey];
    if (cRec && lRec) {
      const cTime = parseActualTimestamp(cRec.generatedAt);
      const lTime = parseActualTimestamp(lRec.generatedAt);
      reconciledDailyConclusions[dateKey] = lTime > cTime ? lRec : cRec;
    } else if (cRec) {
      reconciledDailyConclusions[dateKey] = cRec;
    } else if (lRec) {
      reconciledDailyConclusions[dateKey] = lRec;
    }
  });

  const cloudDeletedOrders = Array.isArray(cloudBoard.deletedOrders) ? cloudBoard.deletedOrders : [];
  const localDeletedOrders = Array.isArray(localBoard.deletedOrders) ? localBoard.deletedOrders : [];
  const cloudDeletedMap = new Map(cloudDeletedOrders.filter(r => r?.recordId).map(r => [r.recordId, r]));
  const localDeletedMap = new Map(localDeletedOrders.filter(r => r?.recordId).map(r => [r.recordId, r]));
  const cloudUpdatedTs = parseActualTimestamp(cloudBoard.updatedAt);

  const mergedDeletedMap = new Map<string, any>();
  let hasNewerLocalDeletedOrders = false;

  if (cloudBoard.deletedOrders === undefined && localDeletedOrders.length > 0) {
    localDeletedOrders.forEach(r => {
      if (r?.recordId) mergedDeletedMap.set(r.recordId, r);
    });
    hasNewerLocalDeletedOrders = true;
  } else {
    cloudDeletedMap.forEach((cRec, recId) => {
      const lRec = localDeletedMap.get(recId);
      if (lRec && lRec.restoredAt && (!cRec.restoredAt || parseActualTimestamp(lRec.restoredAt) > parseActualTimestamp(cRec.restoredAt))) {
        mergedDeletedMap.set(recId, lRec);
        hasNewerLocalDeletedOrders = true;
      } else {
        mergedDeletedMap.set(recId, cRec);
      }
    });
    localDeletedMap.forEach((lRec, recId) => {
      if (!cloudDeletedMap.has(recId)) {
        const lDeletedTs = parseActualTimestamp(lRec.deletedAt);
        if (cloudRegressed || lDeletedTs > cloudUpdatedTs) {
          mergedDeletedMap.set(recId, lRec);
          hasNewerLocalDeletedOrders = true;
        }
      }
    });
  }

  const reconciledDeletedOrders = Array.from(mergedDeletedMap.values())
    .sort((a, b) => parseActualTimestamp(b?.deletedAt) - parseActualTimestamp(a?.deletedAt))
    .slice(0, 500);

  // Push when this device holds newer data the cloud is missing, or when the cloud was rolled back.
  // Also push when archived orders or local deletions were removed from cloud copy, so the cloud board stays in sync.
  const shouldPushToCloud =
    localWonCount > 0 ||
    localOnlyCount > 0 ||
    cloudRegressed ||
    droppedArchivedCount > 0 ||
    droppedDeletedCloudCount > 0 ||
    migratedLocalPantoneToCloud ||
    migratedLocalMaterialListToCloud ||
    hasNewerLocalCatalogueModel ||
    hasNewerLocalDeletedOrders;

  const localStats = getBoardActualStageStats(localBoard);
  const cloudStats = getBoardActualStageStats(cloudBoard);

  const summary =
    `Reconciled orders: ${reconciledOrders.length} total. Local won ${localWonCount} (newer actual stage), ` +
    `Cloud won ${cloudWonCount}, Local-only preserved ${localOnlyCount}, Cloud-only added ${cloudOnlyCount}, ` +
    `Stale local dropped ${droppedStaleLocalCount}, Old cloud-only skipped ${droppedCloudOnlyCount}, ` +
    `Archived removed ${droppedArchivedCount}, Deleted cloud removed ${droppedDeletedCloudCount}` +
    `${cloudRegressed ? ' [CLOUD ROLLBACK DETECTED]' : ''}. ` +
    `Latest actual stage: Local=${localStats.maxActualDateFormatted}, Cloud=${cloudStats.maxActualDateFormatted}.`;

  const reconciledBoard: Board = {
    ...cloudBoard,
    id: 'default',
    name: cloudBoard.name || localBoard.name || 'Main Board',
    orders: reconciledOrders,
    processes: reconciledProcesses,
    offDays: reconciledOffDays,
    ovtDays: reconciledOvtDays,
    ovtConfigs: reconciledOvtConfigs,
    modelLeadTimes: reconciledLeadTimes,
    modelCatalogue: reconciledCatalogue,
    materialList: reconciledMaterialList,
    pantoneOverrides: reconciledPantoneOverrides,
    dashboardRemarksMap: reconciledRemarks,
    dailyConclusions: reconciledDailyConclusions,
    deletedOrders: reconciledDeletedOrders,
    updatedAt: shouldPushToCloud ? new Date().toISOString() : (cloudBoard.updatedAt || localBoard.updatedAt || new Date().toISOString())
  };

  return {
    reconciledBoard,
    localWonCount,
    cloudWonCount,
    localOnlyCount,
    cloudOnlyCount,
    droppedStaleLocalCount,
    droppedCloudOnlyCount,
    droppedArchivedCount,
    droppedDeletedCloudCount,
    cloudRegressed,
    shouldPushToCloud,
    summary
  };
}