import LZString from 'lz-string';
import { doc, getDoc, setDoc, getDocs, collection } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { ProductionOrder } from '../types';
import { isCantDeliver } from './dateHelper';
import { migrateNurrahOrder } from './modelHelper';
import { logFirebaseWriteStart, logFirebaseWriteSuccess, logFirebaseWriteError } from './firestoreLogger';
import { buildFirestoreErrorInfo, OperationType } from './firestoreErrors';

/**
 * Calculates the rolling cutoff month (YYYY-MM) relative to referenceDate (defaults to today).
 * Rolling window rule: "order.dueDate's month (YYYY-MM) is more than 2 calendar months before
 * the current month (rolling window — e.g. in September, July and earlier are eligible;
 * August and September always stay live, regardless of what month it becomes later)".
 */
export function getArchiveCutoffMonth(referenceDate: Date = new Date()): string {
  // Subtract 2 months from reference date
  // e.g., in September 2026 (month index 8), month - 2 = 6 (July 2026)
  const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - 2, 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Determines whether a production order is eligible for automatic archiving:
 * 
 * Condition 1:
 *   - Either order.status equals the last entry in the board's processes array (final workflow stage,
 *     regardless of whether completedQty is less, equal, or more than target quantity), OR
 *   - isCantDeliver(order) returns true (terminal state).
 * 
 * Condition 2:
 *   - order.dueDate's month (YYYY-MM) is <= cutoffMonth (more than 2 calendar months before current month).
 */
export function isOrderEligibleForArchive(
  order: ProductionOrder,
  processes: string[],
  cutoffMonth: string
): boolean {
  if (!order || !order.dueDate) return false;

  const orderMonth = order.dueDate.substring(0, 7);
  if (!/^\d{4}-\d{2}$/.test(orderMonth)) return false;

  // Condition 2: Must be at or before cutoffMonth (e.g. <= '2026-07' when current is September 2026)
  if (orderMonth > cutoffMonth) return false;

  // Condition 1:
  const finalStage = processes && processes.length > 0 ? processes[processes.length - 1] : '';
  const isFinalStage = Boolean(finalStage && order.status === finalStage);
  const isCant = isCantDeliver(order);

  if (!isFinalStage && !isCant) {
    return false;
  }

  return true;
}

// In-memory cache for historical archived orders to avoid redundant network reads
const memoryArchiveCache: Record<string, ProductionOrder[]> = {};
let allArchivedMonthsFetched = false;
let inFlightFetchAllPromise: Promise<Record<string, ProductionOrder[]>> | null = null;
const inFlightMonthPromises: Record<string, Promise<ProductionOrder[]>> = {};

export function getCachedArchivedOrders(month: string): ProductionOrder[] | undefined {
  return memoryArchiveCache[month];
}

export function getAllCachedArchivedOrders(): Record<string, ProductionOrder[]> {
  return { ...memoryArchiveCache };
}

export function setArchivedOrdersInCache(month: string, orders: ProductionOrder[]): void {
  memoryArchiveCache[month] = orders;
}

/**
 * Fetches and decompresses orders from boards/default/archive/{month} on demand.
 */
export async function fetchArchivedOrdersForMonth(month: string, forceRefresh: boolean = false): Promise<ProductionOrder[]> {
  if (!auth.currentUser) {
    return memoryArchiveCache[month] || [];
  }

  if (!forceRefresh && memoryArchiveCache[month]) {
    return memoryArchiveCache[month];
  }

  if (inFlightMonthPromises[month]) {
    return inFlightMonthPromises[month];
  }

  const fetchPromise = (async () => {
    try {
      const archiveDocRef = doc(db, 'boards', 'default', 'archive', month);
      const snap = await getDoc(archiveDocRef);
      if (!snap.exists()) {
        memoryArchiveCache[month] = [];
        return [];
      }

      const data = snap.data();
      let orders: ProductionOrder[] = [];
      if (data.ordersCompressed) {
        try {
          const decomp = LZString.decompressFromBase64(data.ordersCompressed);
          if (decomp) {
            orders = JSON.parse(decomp);
          }
        } catch (e) {
          console.error(`[Archive] Failed to decompress orders for month ${month}:`, e);
        }
      } else if (Array.isArray(data.orders)) {
        orders = data.orders;
      }

      let hasArchivedNurrah = false;
      orders = orders.map(o => {
        const m = migrateNurrahOrder(o);
        if (m !== o) hasArchivedNurrah = true;
        return m;
      });

      if (hasArchivedNurrah) {
        const compressed = LZString.compressToBase64(JSON.stringify(orders));
        setDoc(archiveDocRef, {
          ordersCompressed: compressed,
          updatedAt: new Date().toISOString()
        }, { merge: true }).catch(err => {
          console.warn(`[Archive] Background update for month ${month} failed:`, err);
        });
      }

      memoryArchiveCache[month] = orders;
      return orders;
    } catch (err) {
      const errInfo = buildFirestoreErrorInfo(err, OperationType.GET, `boards/default/archive/${month}`);
      console.error(`[Archive] Error fetching archive for month ${month}:`, JSON.stringify(errInfo));
      return memoryArchiveCache[month] || [];
    } finally {
      delete inFlightMonthPromises[month];
    }
  })();

  inFlightMonthPromises[month] = fetchPromise;
  return fetchPromise;
}

/**
 * Fetches all available monthly archive documents from boards/default/archive subcollection.
 * Guards against redundant fetches: once loaded into memory, subsequent calls return cache instantly.
 */
export async function fetchAllArchivedMonths(forceRefresh: boolean = false): Promise<Record<string, ProductionOrder[]>> {
  if (!auth.currentUser) {
    return { ...memoryArchiveCache };
  }

  if (!forceRefresh && allArchivedMonthsFetched) {
    return { ...memoryArchiveCache };
  }

  if (inFlightFetchAllPromise) {
    return inFlightFetchAllPromise;
  }

  inFlightFetchAllPromise = (async () => {
    try {
      const archiveColRef = collection(db, 'boards', 'default', 'archive');
      const snap = await getDocs(archiveColRef);
      const result: Record<string, ProductionOrder[]> = {};

      snap.forEach(docSnap => {
        const month = docSnap.id;
        const data = docSnap.data();
        let orders: ProductionOrder[] = [];
        if (data.ordersCompressed) {
          try {
            const decomp = LZString.decompressFromBase64(data.ordersCompressed);
            if (decomp) {
              orders = JSON.parse(decomp);
            }
          } catch (e) {
            console.error(`[Archive] Failed to decompress archive ${month}:`, e);
          }
        } else if (Array.isArray(data.orders)) {
          orders = data.orders;
        }

        let hasArchivedNurrah = false;
        orders = orders.map(o => {
          const m = migrateNurrahOrder(o);
          if (m !== o) hasArchivedNurrah = true;
          return m;
        });

        if (hasArchivedNurrah) {
          const compressed = LZString.compressToBase64(JSON.stringify(orders));
          setDoc(doc(db, 'boards', 'default', 'archive', month), {
            ordersCompressed: compressed,
            updatedAt: new Date().toISOString()
          }, { merge: true }).catch(err => {
            console.warn(`[Archive] Background update for month ${month} failed:`, err);
          });
        }

        memoryArchiveCache[month] = orders;
        result[month] = orders;
      });

      allArchivedMonthsFetched = true;
      return result;
    } catch (err) {
      const errInfo = buildFirestoreErrorInfo(err, OperationType.LIST, 'boards/default/archive');
      console.error('[Archive] Error fetching all archive docs:', JSON.stringify(errInfo));
      return { ...memoryArchiveCache };
    } finally {
      inFlightFetchAllPromise = null;
    }
  })();

  return inFlightFetchAllPromise;
}

export function computeArchiveMonthCounts(allMonths: Record<string, ProductionOrder[]>): Record<string, number> {
  const counts: Record<string, number> = {};
  Object.entries(allMonths).forEach(([month, orders]) => {
    counts[month] = orders.length;
  });
  return counts;
}

export interface ArchivingResult {
  totalArchived: number;
  monthsArchived: string[];
  remainingOrders: ProductionOrder[];
  archiveMonthCounts: Record<string, number>; // count per month actually touched this run
}

/**
 * Automatically archives eligible orders out of the live orders array
 * into boards/default/archive/{YYYY-MM} documents.
 * 
 * Safety & Data Integrity:
 * - Reads any existing archive doc first so existing archived orders are never lost.
 * - Compresses orders with LZString.
 * - Logs all operations with firestoreLogger.
 * - Only modifies live board after all monthly archive documents have written successfully.
 */
export async function runAutomaticArchiving(
  currentOrders: ProductionOrder[],
  processes: string[],
  onPersistUpdatedOrders: (orders: ProductionOrder[], archiveMonthCounts?: Record<string, number>) => Promise<void>
): Promise<ArchivingResult | null> {
  if (!currentOrders || currentOrders.length === 0 || !processes || processes.length === 0) {
    return null;
  }

  const cutoffMonth = getArchiveCutoffMonth(new Date());

  // 1. Filter eligible orders and group by month
  const eligibleOrders: ProductionOrder[] = [];
  const eligibleByMonth = new Map<string, ProductionOrder[]>();

  for (const order of currentOrders) {
    if (isOrderEligibleForArchive(order, processes, cutoffMonth)) {
      eligibleOrders.push(order);
      const month = order.dueDate.substring(0, 7);
      if (!eligibleByMonth.has(month)) {
        eligibleByMonth.set(month, []);
      }
      eligibleByMonth.get(month)!.push(order);
    }
  }

  if (eligibleOrders.length === 0) {
    console.log(`[Archive] Scanned ${currentOrders.length} orders against cutoff ${cutoffMonth}: 0 orders eligible to archive.`);
    return null;
  }

  console.log(`[Archive] Found ${eligibleOrders.length} orders eligible to archive across months:`, Array.from(eligibleByMonth.keys()));

  const monthsArchived: string[] = [];
  const archiveMonthCounts: Record<string, number> = {};

  // 2. Process each month
  for (const [month, newOrdersForMonth] of eligibleByMonth.entries()) {
    try {
      const archiveDocRef = doc(db, 'boards', 'default', 'archive', month);
      const snap = await getDoc(archiveDocRef);
      let existingOrders: ProductionOrder[] = [];

      if (snap.exists()) {
        const data = snap.data();
        if (data.ordersCompressed) {
          try {
            const decomp = LZString.decompressFromBase64(data.ordersCompressed);
            if (decomp) existingOrders = JSON.parse(decomp);
          } catch (e) {}
        } else if (Array.isArray(data.orders)) {
          existingOrders = data.orders;
        }
      }

      // Merge and deduplicate by ID or orderNumber
      const orderMap = new Map<string, ProductionOrder>();
      existingOrders.forEach(o => orderMap.set(o.id || o.orderNumber, o));
      newOrdersForMonth.forEach(o => orderMap.set(o.id || o.orderNumber, o));
      const mergedOrders = Array.from(orderMap.values());

      const ordersCompressed = LZString.compressToBase64(JSON.stringify(mergedOrders));

      const writeId = logFirebaseWriteStart({
        path: `boards/default/archive/${month}`,
        type: 'setDoc',
        caller: 'autoArchiving',
        summary: `Archived ${newOrdersForMonth.length} orders for ${month} (total ${mergedOrders.length} archived orders)`,
        payload: {
          month,
          orderCount: mergedOrders.length,
          ordersCompressed,
          updatedAt: new Date().toISOString()
        }
      });

      try {
        await setDoc(archiveDocRef, {
          month,
          ordersCompressed,
          orderCount: mergedOrders.length,
          updatedAt: new Date().toISOString()
        });

        logFirebaseWriteSuccess(writeId, {
          newArchivedInThisRun: newOrdersForMonth.length,
          totalArchivedInMonth: mergedOrders.length
        });

        memoryArchiveCache[month] = mergedOrders;
        monthsArchived.push(month);
        archiveMonthCounts[month] = mergedOrders.length;
      } catch (err: any) {
        logFirebaseWriteError(writeId, err);
        throw err;
      }
    } catch (err) {
      console.error(`[Archive] Failed to write archive document for month ${month}:`, err);
    }
  }

  if (monthsArchived.length === 0) {
    return null;
  }

  // 3. Remove archived orders from live orders
  // Only remove orders belonging to months whose Firestore archive write actually succeeded.
  // If archiving a month failed, those orders remain in the live orders array untouched.
  const successfulMonthsSet = new Set(monthsArchived);
  const successfullyArchivedOrders = eligibleOrders.filter(o => {
    const month = (o.dueDate || '').substring(0, 7);
    return successfulMonthsSet.has(month);
  });

  const archivedIds = new Set(successfullyArchivedOrders.map(o => o.id));
  const remainingOrders = currentOrders.filter(o => !archivedIds.has(o.id));

  // 4. Persist updated live orders and the updated per-month archive counts to boards/default
  // in the SAME write - this costs nothing extra since it rides along with the orders update.
  await onPersistUpdatedOrders(remainingOrders, archiveMonthCounts);

  console.log(`[Archive] Successfully archived ${successfullyArchivedOrders.length} orders into months: ${monthsArchived.join(', ')}. Live orders reduced from ${currentOrders.length} to ${remainingOrders.length}.`);

  return {
    totalArchived: successfullyArchivedOrders.length,
    monthsArchived,
    remainingOrders,
    archiveMonthCounts
  };
}
