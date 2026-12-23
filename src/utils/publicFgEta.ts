import LZString from 'lz-string';
import {
  ProductionOrder,
  ModelLeadTimesMap,
  ModelCatalogueItem,
  OvertimeConfigsMap,
  PantoneColorSpec,
} from '../types';
import { getActualDateFromHistory } from './dateHelper';
import { hydrateCustomPantoneOverrides } from './pantoneHelper';

export interface PublicFgEtaFirestoreDoc {
  id: 'default';
  ordersCompressed: string;
  offDaysCompressed: string | null;
  ovtDaysCompressed: string | null;
  ovtConfigsCompressed: string | null;
  modelLeadTimesCompressed: string | null;
  modelCatalogueLeadTimesCompressed: string | null;
  pantoneOverridesCompressed: string | null;
  processes: string[];
  availableLines: string[];
  orderCount: number;
  sourceRevision: number;
  updatedAt: string;
}

export interface ParsedPublicFgEtaData {
  orders: ProductionOrder[];
  processes: string[];
  offDays: string[];
  ovtDays: string[];
  ovtConfigs: OvertimeConfigsMap;
  modelLeadTimes: ModelLeadTimesMap;
  modelCatalogue: ModelCatalogueItem[];
  pantoneOverrides: Record<string, PantoneColorSpec>;
  availableLines: string[];
  orderCount: number;
  sourceRevision: number;
  updatedAt: string;
}

const PUBLIC_FG_ETA_CACHE_KEY = 'isa_public_fg_eta_v1';

function compressIfNonEmpty(value: unknown): string | null {
  try {
    if (Array.isArray(value)) {
      if (value.length === 0) return null;
      return LZString.compressToBase64(JSON.stringify(value));
    }
    if (value && typeof value === 'object') {
      if (Object.keys(value).length === 0) return null;
      return LZString.compressToBase64(JSON.stringify(value));
    }
  } catch {
    return null;
  }
  return null;
}

function decompressJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    const decompressed = LZString.decompressFromBase64(raw);
    if (!decompressed) return fallback;
    return JSON.parse(decompressed) as T;
  } catch {
    return fallback;
  }
}

function isOrderEligibleForPublicFgEta(order: ProductionOrder): boolean {
  if (!order || order.isArchived) return false;
  const statusLower = (order.status || '').toLowerCase();
  const isArrivedFG =
    Boolean(order.actualFGFinishDate) ||
    statusLower.includes('finish') ||
    statusLower.includes('good') ||
    statusLower.includes('complete') ||
    statusLower.includes('done') ||
    statusLower.includes('fg');

  const histSewingDate = getActualDateFromHistory(order, 'sewing');
  const isInSewing =
    Boolean(order.actualSewingStart) ||
    Boolean(histSewingDate) ||
    statusLower.includes('sew');

  return isArrivedFG || isInSewing;
}

export function buildPublicFgEtaPayload(params: {
  orders: ProductionOrder[];
  processes: string[];
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  pantoneOverrides?: Record<string, PantoneColorSpec>;
  sourceRevision?: number;
  updatedAt?: string;
}): PublicFgEtaFirestoreDoc {
  const sanitizedOrders: ProductionOrder[] = (params.orders || [])
    .filter(isOrderEligibleForPublicFgEta)
    .map((o) => {
      const resolvedCut = o.actualCuttingStart || getActualDateFromHistory(o, 'cutting') || undefined;
      const resolvedSew = o.actualSewingStart || getActualDateFromHistory(o, 'sewing') || undefined;
      const resolvedFg = o.actualFGFinishDate || getActualDateFromHistory(o, 'fg') || undefined;

      const projected: ProductionOrder = {
        id: String(o.id || ''),
        orderNumber: String(o.orderNumber || o.id || ''),
        styleCode: String(o.styleCode || ''),
        customer: String(o.customer || ''),
        priority: o.priority || 'Medium',
        status: String(o.status || 'Sewing'),
        startDate: String(o.startDate || ''),
        dueDate: String(o.dueDate || ''),
        quantity: Number(o.quantity) || 0,
        completedQty: Number(o.completedQty) || 0,
        history: [],
      };

      if (o.cuttingDueDate) projected.cuttingDueDate = String(o.cuttingDueDate);
      if (o.sewingDueDate) projected.sewingDueDate = String(o.sewingDueDate);
      if (resolvedCut) projected.actualCuttingStart = String(resolvedCut);
      if (resolvedSew) projected.actualSewingStart = String(resolvedSew);
      if (resolvedFg) projected.actualFGFinishDate = String(resolvedFg);
      if (o.fgEtaDate) projected.fgEtaDate = String(o.fgEtaDate);
      if (o.line) projected.line = String(o.line);
      if (o.color) projected.color = String(o.color);
      if (Array.isArray(o.tags) && o.tags.length > 0) {
        projected.tags = o.tags.slice(0, 5).map((t) => String(t));
      }
      return projected;
    });

  const linesSet = new Set<string>();
  sanitizedOrders.forEach((o) => {
    linesSet.add(o.line ? o.line : 'Line 2');
  });
  const availableLines = Array.from(linesSet)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .slice(0, 30);

  // Project lead times cleanly without unrelated metadata
  const sanitizedLeadTimes: ModelLeadTimesMap = {};
  Object.entries(params.modelLeadTimes || {}).forEach(([k, v]) => {
    if (v && typeof v.sewingLeadDays === 'number') {
      sanitizedLeadTimes[k] = {
        sewingLeadDays: v.sewingLeadDays,
        cuttingLeadDays: typeof v.cuttingLeadDays === 'number' ? v.cuttingLeadDays : 3,
        ...(Array.isArray(v.excludedMonths) ? { excludedMonths: v.excludedMonths } : {}),
      };
    }
  });

  // Project catalogue down strictly to standardSewingLeadDays (no prices or BOM)
  const sanitizedCatalogueLeadTimes: ModelCatalogueItem[] = (params.modelCatalogue || [])
    .filter((m) => m && m.name && typeof m.standardSewingLeadDays === 'number')
    .map((m) => ({
      id: String(m.id || m.name),
      name: String(m.name),
      targetQty: 0,
      standardSewingLeadDays: m.standardSewingLeadDays,
    }));

  const ordersCompressed = LZString.compressToBase64(JSON.stringify(sanitizedOrders));
  const safeProcesses = (params.processes || ['Cutting', 'Sewing', 'Finish Good'])
    .map((p) => String(p))
    .slice(0, 20);

  return {
    id: 'default',
    ordersCompressed,
    offDaysCompressed: compressIfNonEmpty(params.offDays || []),
    ovtDaysCompressed: compressIfNonEmpty(params.ovtDays || []),
    ovtConfigsCompressed: compressIfNonEmpty(params.ovtConfigs || {}),
    modelLeadTimesCompressed: compressIfNonEmpty(sanitizedLeadTimes),
    modelCatalogueLeadTimesCompressed: compressIfNonEmpty(sanitizedCatalogueLeadTimes),
    pantoneOverridesCompressed: compressIfNonEmpty(params.pantoneOverrides || {}),
    processes: safeProcesses,
    availableLines,
    orderCount: Math.max(0, Math.floor(sanitizedOrders.length)),
    sourceRevision: Math.max(0, Math.floor(Number(params.sourceRevision) || 0)),
    updatedAt: (params.updatedAt || new Date().toISOString()).slice(0, 64),
  };
}

function stableDjb2Hex(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i & 255) << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${str.length}:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Computes a deterministic hash over only the functional fields of PublicFgEtaFirestoreDoc
 * (strictly excluding sourceRevision and updatedAt so unchanged data keeps the same hash).
 */
export function computePublicFgEtaPayloadHash(doc: PublicFgEtaFirestoreDoc): string {
  const canonical = JSON.stringify([
    doc.ordersCompressed || '',
    doc.offDaysCompressed || '',
    doc.ovtDaysCompressed || '',
    doc.ovtConfigsCompressed || '',
    doc.modelLeadTimesCompressed || '',
    doc.modelCatalogueLeadTimesCompressed || '',
    doc.pantoneOverridesCompressed || '',
    doc.processes || [],
    doc.availableLines || [],
    doc.orderCount || 0,
  ]);
  return stableDjb2Hex(canonical);
}

export function parsePublicFgEtaDoc(raw: Record<string, any> | null | undefined): ParsedPublicFgEtaData | null {
  if (!raw || typeof raw !== 'object') return null;

  const orders = decompressJson<ProductionOrder[]>(raw.ordersCompressed, []);
  const offDays = decompressJson<string[]>(raw.offDaysCompressed, []);
  const ovtDays = decompressJson<string[]>(raw.ovtDaysCompressed, []);
  const ovtConfigs = decompressJson<OvertimeConfigsMap>(raw.ovtConfigsCompressed, {});
  const modelLeadTimes = decompressJson<ModelLeadTimesMap>(raw.modelLeadTimesCompressed, {});
  const modelCatalogue = decompressJson<ModelCatalogueItem[]>(raw.modelCatalogueLeadTimesCompressed, []);
  const rawPantone = decompressJson<Record<string, PantoneColorSpec>>(raw.pantoneOverridesCompressed, {});
  const pantoneOverrides =
    rawPantone && Object.keys(rawPantone).length > 0
      ? hydrateCustomPantoneOverrides(rawPantone)
      : {};

  const processes = Array.isArray(raw.processes)
    ? raw.processes.map((p: unknown) => String(p))
    : ['Cutting', 'Sewing', 'Finish Good'];

  const availableLines = Array.isArray(raw.availableLines)
    ? raw.availableLines.map((l: unknown) => String(l))
    : [];

  return {
    orders: Array.isArray(orders) ? orders : [],
    processes,
    offDays: Array.isArray(offDays) ? offDays : [],
    ovtDays: Array.isArray(ovtDays) ? ovtDays : [],
    ovtConfigs: ovtConfigs && typeof ovtConfigs === 'object' ? ovtConfigs : {},
    modelLeadTimes: modelLeadTimes && typeof modelLeadTimes === 'object' ? modelLeadTimes : {},
    modelCatalogue: Array.isArray(modelCatalogue) ? modelCatalogue : [],
    pantoneOverrides,
    availableLines,
    orderCount: Number(raw.orderCount) || (Array.isArray(orders) ? orders.length : 0),
    sourceRevision: Number(raw.sourceRevision) || 0,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export function savePublicFgEtaLocalCache(rawDoc: Record<string, any>): void {
  try {
    localStorage.setItem(PUBLIC_FG_ETA_CACHE_KEY, JSON.stringify(rawDoc));
  } catch {}
}

export function loadPublicFgEtaLocalCache(): ParsedPublicFgEtaData | null {
  try {
    const saved = localStorage.getItem(PUBLIC_FG_ETA_CACHE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    return parsePublicFgEtaDoc(parsed);
  } catch {
    return null;
  }
}
