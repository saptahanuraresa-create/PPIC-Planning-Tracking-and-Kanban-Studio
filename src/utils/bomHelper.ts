import * as XLSX from 'xlsx';
import { BOMItem, BOMCategory, ModelCatalogueItem, ProductionOrder } from '../types';
import { normalizeModelName, normalizeNurrahModelName, collapseRepeatedModelLetters, isCmtTag, isCmtOrder } from './modelHelper';

export interface BOMCategoryOption {
  id: string;
  label: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
}

export const BOM_CATEGORIES: BOMCategoryOption[] = [
  { id: 'fabric', label: 'Fabric', badgeBg: 'bg-purple-50', badgeBorder: 'border-purple-200', badgeText: 'text-purple-700' },
  { id: 'accessories', label: 'Accessories', badgeBg: 'bg-amber-50', badgeBorder: 'border-amber-200', badgeText: 'text-amber-700' },
  { id: 'lining', label: 'Lining', badgeBg: 'bg-indigo-50', badgeBorder: 'border-indigo-200', badgeText: 'text-indigo-700' },
  { id: 'interlining', label: 'Interlining', badgeBg: 'bg-blue-50', badgeBorder: 'border-blue-200', badgeText: 'text-blue-700' },
  { id: 'thread', label: 'Thread', badgeBg: 'bg-emerald-50', badgeBorder: 'border-emerald-200', badgeText: 'text-emerald-700' },
  { id: 'label', label: 'Label & Hangtag', badgeBg: 'bg-pink-50', badgeBorder: 'border-pink-200', badgeText: 'text-pink-700' },
  { id: 'packaging', label: 'Packaging', badgeBg: 'bg-teal-50', badgeBorder: 'border-teal-200', badgeText: 'text-teal-700' },
  { id: 'other', label: 'Other', badgeBg: 'bg-slate-50', badgeBorder: 'border-slate-200', badgeText: 'text-slate-700' },
];

export const STANDARD_BOM_UNITS = [
  'meter',
  'yard',
  'pcs',
  'kg',
  'set',
  'cone',
  'roll',
  'pack',
];

/**
 * Normalizes category strings into canonical material categories.
 */
export function normalizeBOMCategory(category?: string, itemName?: string): BOMCategory | string {
  const raw = (category || '').trim().toLowerCase();
  const nameLower = (itemName || '').trim().toLowerCase();

  const exact = BOM_CATEGORIES.find(c => c.id === raw || c.label.toLowerCase() === raw);
  if (exact) return exact.id;

  if (raw.includes('interlin') || raw.includes('kufner') || raw.includes('fiselin')) return 'interlining';
  if (raw.includes('lining') || raw.includes('furing')) return 'lining';
  if (raw.includes('fabric') || raw.includes('kain') || raw.includes('textile') || raw.includes('bahan')) return 'fabric';
  if (raw.includes('access') || raw.includes('aksesoris') || raw.includes('trim') || raw.includes('fastener') || raw.includes('zipper') || raw.includes('resleting') || raw.includes('button') || raw.includes('kancing') || raw.includes('embellish') || raw.includes('payet')) return 'accessories';
  if (raw.includes('thread') || raw.includes('benang')) return 'thread';
  if (raw.includes('packag') || raw.includes('polybag') || raw.includes('dustbag') || raw.includes('box') || raw.includes('karton')) return 'packaging';
  if (raw.includes('label') || raw.includes('hangtag')) return 'label';

  if (!raw) {
    if (nameLower.includes('kain') || nameLower.includes('cotton') || nameLower.includes('rayon') || nameLower.includes('linen')) {
      return 'fabric';
    }
    return 'fabric';
  }

  return 'other';
}

/**
 * Safely reads unit price from BOMItem (supporting both unitPrice and legacy unitCost).
 */
export function getBOMItemUnitPrice(item?: Partial<BOMItem> | null): number {
  if (!item) return 0;
  const val = item.unitPrice ?? item.unitCost ?? 0;
  return typeof val === 'number' && !isNaN(val) ? Math.max(0, val) : Math.max(0, Number(val) || 0);
}

/**
 * Safely reads specification from BOMItem (supporting both specification and legacy spec).
 */
export function getBOMItemSpec(item?: Partial<BOMItem> | null): string {
  if (!item) return '';
  return (item.specification ?? item.spec ?? '').trim();
}

/**
 * Calculates item subtotal safely
 */
export function calculateBOMItemSubtotal(consumption: number, unitPrice: number): number {
  const c = Math.max(0, isNaN(consumption) ? 0 : consumption);
  const p = Math.max(0, isNaN(unitPrice) ? 0 : unitPrice);
  return Math.round(c * p);
}

/**
 * Safely computes subtotal cost for a BOMItem.
 */
export function getBOMItemSubtotal(item?: Partial<BOMItem> | null): number {
  if (!item) return 0;
  if (typeof item.subtotalCost === 'number' && !isNaN(item.subtotalCost)) {
    return Math.round(item.subtotalCost);
  }
  const c = Math.max(0, Number(item.consumption) || 0);
  const p = getBOMItemUnitPrice(item);
  return calculateBOMItemSubtotal(c, p);
}

/**
 * Normalizes any BOMItem (including mock/legacy items using spec, unitCost, title-case categories)
 * into a crash-safe canonical BOMItem.
 */
export function normalizeBOMItem(item: BOMItem): BOMItem {
  const consumption = Math.max(0, Number(item.consumption) || 0);
  const unitPrice = getBOMItemUnitPrice(item);
  const specification = getBOMItemSpec(item);
  const subtotalCost = getBOMItemSubtotal({ ...item, consumption, unitPrice });
  const category = normalizeBOMCategory(item.category, item.name);

  return {
    id: item.id || `bom-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    category,
    itemCode: item.itemCode?.trim() || undefined,
    name: (item.name || '').trim(),
    specification: specification || undefined,
    supplier: item.supplier?.trim() || undefined,
    consumption,
    unit: (item.unit || 'meter').trim(),
    unitPrice,
    subtotalCost,
    notes: item.notes?.trim() || undefined,
  };
}

/**
 * Calculates the total cost of BOM items for a model.
 */
export function calculateTotalBOMCost(bom?: BOMItem[]): number {
  if (!bom || !Array.isArray(bom) || bom.length === 0) return 0;
  return bom.reduce((sum, item) => {
    if (!item) return sum;
    return sum + getBOMItemSubtotal(item);
  }, 0);
}

/**
 * Generates a deterministic fingerprint string for a model's BOM so cloud change detection
 * never misses BOM edits.
 */
export function getBOMFingerprint(bom?: BOMItem[]): string {
  if (!Array.isArray(bom) || bom.length === 0) return '0';
  return bom
    .map(it => {
      const cat = normalizeBOMCategory(it.category, it.name);
      const spec = getBOMItemSpec(it);
      const price = getBOMItemUnitPrice(it);
      const sub = getBOMItemSubtotal(it);
      return `${it.id || ''}:${cat}:${it.name || ''}:${spec}:${it.supplier || ''}:${Number(it.consumption) || 0}:${it.unit || ''}:${price}:${sub}`;
    })
    .join('|');
}

/**
 * Get category metadata
 */
export function getBOMCategoryMeta(category: string, itemName?: string): BOMCategoryOption {
  const normalized = normalizeBOMCategory(category, itemName);
  const found = BOM_CATEGORIES.find(c => c.id === normalized);
  if (found) return found;
  return BOM_CATEGORIES[BOM_CATEGORIES.length - 1];
}

/**
 * Matches a ProductionOrder to its ModelCatalogueItem by normalized styleCode.
 */
export function matchModelForOrder(
  order: ProductionOrder,
  catalogue: ModelCatalogueItem[]
): ModelCatalogueItem | undefined {
  if (!order || !Array.isArray(catalogue) || catalogue.length === 0) return undefined;

  const orderedCatalogue = [...catalogue].sort((a, b) => {
    const aHasBom = Array.isArray(a.bom) && a.bom.length > 0 ? 1 : 0;
    const bHasBom = Array.isArray(b.bom) && b.bom.length > 0 ? 1 : 0;
    if (aHasBom !== bHasBom) return bHasBom - aHasBom;
    return (b.name?.length || 0) - (a.name?.length || 0);
  });

  const candidates = [order.styleCode, order.orderNumber]
    .map(v => (v || '').trim())
    .filter(Boolean);

  const getNamesAndAliases = (m: ModelCatalogueItem): string[] => {
    return [m.name, ...(Array.isArray(m.aliases) ? m.aliases : [])]
      .map(v => (v || '').trim())
      .filter(Boolean);
  };

  for (const rawCode of candidates) {
    const styleNorm = normalizeNurrahModelName(rawCode).trim().toUpperCase();
    const styleStrict = normalizeModelName(rawCode);
    const styleCollapsed = collapseRepeatedModelLetters(rawCode);
    if (!styleNorm && !styleStrict) continue;

    if (styleNorm) {
      const exactNorm = orderedCatalogue.find(
        m => normalizeNurrahModelName(m.name || '').trim().toUpperCase() === styleNorm
      );
      if (exactNorm) return exactNorm;
    }

    if (styleStrict) {
      const exactStrict = orderedCatalogue.find(
        m => normalizeModelName(m.name || '') === styleStrict
      );
      if (exactStrict) return exactStrict;
    }

    // Exact match against preserved previous rename aliases (e.g. XENA -> XENNA)
    const exactAlias = orderedCatalogue.find(
      m =>
        Array.isArray(m.aliases) &&
        m.aliases.some(a => {
          const aNorm = normalizeNurrahModelName(a || '').trim().toUpperCase();
          const aStrict = normalizeModelName(a || '');
          return (styleNorm && aNorm === styleNorm) || (styleStrict && aStrict === styleStrict);
        })
    );
    if (exactAlias) return exactAlias;

    // Collapsed consecutive-letter match (e.g. XENA <-> XENNA, NURAH <-> NURRAH)
    // checked before short substring fallbacks so XENA never falls into XEN.
    if (styleCollapsed) {
      const collapsedExact = orderedCatalogue.find(m =>
        getNamesAndAliases(m).some(n => collapseRepeatedModelLetters(n) === styleCollapsed)
      );
      if (collapsedExact) return collapsedExact;
    }

    // Prefer boundary-safe prefix (e.g. 'XENA0910' starts with 'XENA' followed by digits) before loose substring
    const boundaryPrefix = orderedCatalogue.find(m =>
      getNamesAndAliases(m).some(n => {
        const mStrict = normalizeModelName(n);
        const mCollapsed = collapseRepeatedModelLetters(n);
        const hasBoundary = (target: string, pat: string) => {
          if (!pat || pat.length < 3 || !target.startsWith(pat)) return false;
          const rest = target.slice(pat.length);
          return rest.length === 0 || /^\d/.test(rest);
        };
        return hasBoundary(styleStrict, mStrict) || hasBoundary(styleCollapsed, mCollapsed);
      })
    );
    if (boundaryPrefix) return boundaryPrefix;

    const forwardSub = orderedCatalogue.find(m =>
      getNamesAndAliases(m).some(n => {
        const mNorm = normalizeNurrahModelName(n).trim().toUpperCase();
        const mStrict = normalizeModelName(n);
        return (
          (mNorm.length >= 3 && styleNorm.includes(mNorm)) ||
          (mStrict.length >= 3 && styleStrict.includes(mStrict))
        );
      })
    );
    if (forwardSub) return forwardSub;

    if (styleStrict.length >= 3) {
      const reversePrefix = orderedCatalogue.find(m =>
        getNamesAndAliases(m).some(n => {
          const mNorm = normalizeNurrahModelName(n).trim().toUpperCase();
          const mStrict = normalizeModelName(n);
          return (
            (styleNorm.length >= 3 && mNorm.startsWith(styleNorm)) ||
            mStrict.startsWith(styleStrict)
          );
        })
      );
      if (reversePrefix) return reversePrefix;
    }
  }

  return undefined;
}

export interface MaterialPOBreakdown {
  orderId: string;
  orderNumber: string;
  styleCode: string;
  customer: string;
  dueDate: string;
  status: string;
  orderQty: number;
  consumptionPerPc: number;
  requiredQty: number;
  estimatedCost: number;
}

export interface AggregatedMaterialRequirement {
  key: string;
  category: string;
  name: string;
  specification?: string;
  supplier?: string;
  unit: string;
  totalRequiredQty: number;
  unitPrice: number;
  totalEstimatedCost: number;
  poCount: number;
  modelNames: string[];
  poBreakdown: MaterialPOBreakdown[];
}

export interface MRPReportSummary {
  requirements: AggregatedMaterialRequirement[];
  coveredOrdersCount: number;
  uncoveredOrdersCount: number;
  totalMaterialSpend: number;
  totalCoveredPcs: number;
}

/**
 * Aggregates material requirements across active POs.
 */
export function calculateMaterialRequirements(
  orders: ProductionOrder[],
  catalogue: ModelCatalogueItem[]
): MRPReportSummary {
  const reqMap = new Map<string, AggregatedMaterialRequirement>();
  let coveredOrdersCount = 0;
  let uncoveredOrdersCount = 0;
  let totalMaterialSpend = 0;
  let totalCoveredPcs = 0;

  (orders || []).forEach(order => {
    if (!order || order.isArchived || isCmtOrder(order, undefined, catalogue)) return;
    const matchedModel = matchModelForOrder(order, catalogue);
    const bomItems = matchedModel?.bom;

    if (!matchedModel || !Array.isArray(bomItems) || bomItems.length === 0) {
      uncoveredOrdersCount++;
      return;
    }

    const orderQty = Math.max(0, Number(order.quantity) || 0);
    coveredOrdersCount++;
    totalCoveredPcs += orderQty;

    bomItems.forEach(rawItem => {
      const item = normalizeBOMItem(rawItem);
      if (!item.name) return;

      const requiredQty = Math.max(0, item.consumption * orderQty);
      const estCost = Math.round(requiredQty * (item.unitPrice || 0));
      totalMaterialSpend += estCost;

      const groupKey = [
        item.category,
        item.name.trim().toUpperCase(),
        (item.specification || '').trim().toUpperCase(),
        item.unit.trim().toLowerCase(),
        (item.supplier || '').trim().toUpperCase(),
      ].join('::');

      const breakdownEntry: MaterialPOBreakdown = {
        orderId: order.id,
        orderNumber: order.orderNumber || order.id,
        styleCode: order.styleCode || matchedModel.name,
        customer: order.customer || '',
        dueDate: (order.dueDate || '').substring(0, 10),
        status: order.status || '',
        orderQty,
        consumptionPerPc: item.consumption,
        requiredQty: Number(requiredQty.toFixed(3)),
        estimatedCost: estCost,
      };

      const existing = reqMap.get(groupKey);
      if (existing) {
        existing.totalRequiredQty = Number((existing.totalRequiredQty + requiredQty).toFixed(3));
        existing.totalEstimatedCost += estCost;
        if (!existing.modelNames.includes(matchedModel.name)) {
          existing.modelNames.push(matchedModel.name);
        }
        if (!existing.poBreakdown.some(p => p.orderId === order.id)) {
          existing.poCount += 1;
        }
        existing.poBreakdown.push(breakdownEntry);
        if (existing.totalRequiredQty > 0) {
          existing.unitPrice = Math.round(existing.totalEstimatedCost / existing.totalRequiredQty);
        }
      } else {
        reqMap.set(groupKey, {
          key: groupKey,
          category: item.category,
          name: item.name,
          specification: item.specification,
          supplier: item.supplier,
          unit: item.unit,
          totalRequiredQty: Number(requiredQty.toFixed(3)),
          unitPrice: item.unitPrice || 0,
          totalEstimatedCost: estCost,
          poCount: 1,
          modelNames: [matchedModel.name],
          poBreakdown: [breakdownEntry],
        });
      }
    });
  });

  const requirements = Array.from(reqMap.values()).sort(
    (a, b) => b.totalEstimatedCost - a.totalEstimatedCost
  );

  return {
    requirements,
    coveredOrdersCount,
    uncoveredOrdersCount,
    totalMaterialSpend,
    totalCoveredPcs,
  };
}

/**
 * Exports a Model's Material BOM to Excel.
 */
export function exportModelBOMToExcel(model: ModelCatalogueItem, rawItems: BOMItem[]): void {
  const items = (rawItems || []).map(normalizeBOMItem);
  const totalCost = calculateTotalBOMCost(items);
  const todayStr = new Date().toISOString().split('T')[0];

  const headerRow = [
    'No',
    'Category',
    'Material Name',
    'Specification',
    'Supplier',
    'Consumption / Pcs',
    'Unit',
    'Unit Price (IDR)',
    'Subtotal Cost (IDR)',
  ];

  const rows = items.map((it, idx) => [
    idx + 1,
    getBOMCategoryMeta(it.category, it.name).label,
    it.name,
    it.specification || '',
    it.supplier || '',
    it.consumption,
    it.unit,
    it.unitPrice || 0,
    it.subtotalCost || 0,
  ]);

  const wsData: any[][] = [
    [`ISA GARMENT - MATERIAL BOM (${model.name})`],
    [`Export Date: ${todayStr}`],
    [],
    headerRow,
    ...rows,
    [],
    ['', '', 'TOTAL MATERIAL COST / PCS', '', '', '', '', '', totalCost],
  ];

  const ws = XLSX.utils.aoa_to_sheet(wsData);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 18 },
    { wch: 32 },
    { wch: 28 },
    { wch: 24 },
    { wch: 16 },
    { wch: 10 },
    { wch: 18 },
    { wch: 20 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Material_BOM');
  XLSX.writeFile(wb, `Material_BOM_${model.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${todayStr}.xlsx`);
}

/**
 * Exports consolidated Material Requirements across active POs to Excel.
 */
export function exportProcurementMRPToExcel(
  summary: MRPReportSummary,
  scopeLabel: string
): void {
  const todayStr = new Date().toISOString().split('T')[0];

  const reqHeader = [
    'No',
    'Category',
    'Material Name',
    'Specification',
    'Supplier',
    'Total Required Qty',
    'Unit',
    'Unit Price (IDR)',
    'Total Est. Cost (IDR)',
    'PO Count',
    'Models',
  ];

  const reqRows = summary.requirements.map((req, idx) => [
    idx + 1,
    getBOMCategoryMeta(req.category, req.name).label,
    req.name,
    req.specification || '',
    req.supplier || '',
    req.totalRequiredQty,
    req.unit,
    req.unitPrice,
    req.totalEstimatedCost,
    req.poCount,
    req.modelNames.join(', '),
  ]);

  const ws1Data: any[][] = [
    ['ISA GARMENT - MATERIAL REQUIREMENTS'],
    [`Export Date: ${todayStr}`, `Scope: ${scopeLabel}`, `Covered POs: ${summary.coveredOrdersCount}`],
    [],
    reqHeader,
    ...reqRows,
    [],
    ['', '', 'TOTAL ESTIMATED MATERIAL COST (IDR)', '', '', '', '', '', summary.totalMaterialSpend, '', ''],
  ];

  const ws1 = XLSX.utils.aoa_to_sheet(ws1Data);
  ws1['!cols'] = [
    { wch: 5 },
    { wch: 18 },
    { wch: 30 },
    { wch: 26 },
    { wch: 22 },
    { wch: 18 },
    { wch: 10 },
    { wch: 16 },
    { wch: 20 },
    { wch: 10 },
    { wch: 24 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, 'Material_Summary');
  XLSX.writeFile(wb, `ISA_Material_Requirements_${todayStr}.xlsx`);
}

// ============================================================================
// FORECAST-BASED FABRIC & MATERIAL ESTIMATION
// ============================================================================

export function isFabricBOMCategory(category?: string, itemName?: string): boolean {
  return normalizeBOMCategory(category, itemName) === 'fabric';
}

export interface ModelFabricEstimateLine {
  name: string;
  itemCode?: string;
  specification?: string;
  supplier?: string;
  category: string;
  consumptionPerPc: number;
  unit: string;
  requiredQty: number;
  requiredLowQty: number;
  requiredHighQty: number;
  unitPrice: number;
  estimatedCost: number;
}

export interface ModelFabricEstimate {
  hasBom: boolean;
  hasFabric: boolean;
  items: ModelFabricEstimateLine[];
  totalsByUnit: { unit: string; qty: number; lowQty: number; highQty: number }[];
  primaryQty: number;
  primaryUnit: string;
  totalEstimatedCost: number;
}

export interface ForecastMaterialStyleBreakdown {
  modelName: string;
  forecastVolume: number;
  forecastLow: number;
  forecastHigh: number;
  forecastTargets: number;
  recommendedRuns: number;
  consumptionPerPc: number;
  requiredQty: number;
  requiredLowQty: number;
  requiredHighQty: number;
  estimatedCost: number;
  confidence: 'high' | 'medium' | 'low';
  signal: 'rising' | 'steady' | 'cooling' | 'dormant' | 'new_style';
  monthlyBreakdown: {
    monthId: string;
    shortLabel: string;
    forecastPcs: number;
    requiredQty: number;
  }[];
}

export interface AggregatedForecastMaterial {
  key: string;
  category: string;
  itemCode?: string;
  name: string;
  specification?: string;
  supplier?: string;
  unit: string;
  totalRequiredQty: number;
  totalRequiredLowQty: number;
  totalRequiredHighQty: number;
  unitPrice: number;
  totalEstimatedCost: number;
  styleCount: number;
  totalForecastPcs: number;
  monthlyTotals: {
    monthId: string;
    shortLabel: string;
    forecastPcs: number;
    requiredQty: number;
  }[];
  styleBreakdown: ForecastMaterialStyleBreakdown[];
}

export interface ForecastUncoveredStyle {
  modelName: string;
  forecastVolume: number;
  forecastTargets: number;
  reason: 'no_bom' | 'no_fabric';
}

export interface ForecastMaterialSummary {
  materials: AggregatedForecastMaterial[];
  totalsByUnit: { unit: string; qty: number; lowQty: number; highQty: number }[];
  totalEstimatedCost: number;
  coveredStylesCount: number;
  uncoveredStylesCount: number;
  coveredForecastPcs: number;
  uncoveredForecastPcs: number;
  uncoveredStyles: ForecastUncoveredStyle[];
  futureMonthLabels: { monthId: string; shortLabel: string; label: string }[];
}

export interface ForecastModelMinimalInput {
  modelName: string;
  catalogueItem?: ModelCatalogueItem;
  forecastVolume: number;
  forecastLow: number;
  forecastHigh: number;
  forecastTargets: number;
  recommendedRuns: number;
  confidence: 'high' | 'medium' | 'low';
  signal: 'rising' | 'steady' | 'cooling' | 'dormant' | 'new_style';
  projectedMonths: {
    monthId: string;
    label: string;
    shortLabel: string;
    expected: number;
  }[];
}

function roundQty(val: number): number {
  return Math.round(Math.max(0, val) * 100) / 100;
}

export function formatMaterialQty(val: number): string {
  if (!isFinite(val) || val <= 0) return '0';
  const rounded = Math.round(val * 100) / 100;
  return rounded.toLocaleString(undefined, {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 1,
    maximumFractionDigits: 2,
  });
}

/**
 * Computes estimated fabric requirement for a single forecasted style.
 */
export function getModelFabricEstimate(
  model: Pick<
    ForecastModelMinimalInput,
    'catalogueItem' | 'forecastVolume' | 'forecastLow' | 'forecastHigh'
  >,
  categoryScope: 'fabric' | 'all' = 'fabric'
): ModelFabricEstimate {
  const rawBom = model.catalogueItem?.bom;
  const hasBom = Array.isArray(rawBom) && rawBom.length > 0;
  if (!hasBom) {
    return {
      hasBom: false,
      hasFabric: false,
      items: [],
      totalsByUnit: [],
      primaryQty: 0,
      primaryUnit: '',
      totalEstimatedCost: 0,
    };
  }

  const normalizedItems = rawBom.map(normalizeBOMItem).filter(it => Boolean(it.name));
  const scopedItems =
    categoryScope === 'fabric'
      ? normalizedItems.filter(it => isFabricBOMCategory(it.category, it.name))
      : normalizedItems;

  const hasFabric = normalizedItems.some(it => isFabricBOMCategory(it.category, it.name));

  if (scopedItems.length === 0) {
    return {
      hasBom: true,
      hasFabric,
      items: [],
      totalsByUnit: [],
      primaryQty: 0,
      primaryUnit: '',
      totalEstimatedCost: 0,
    };
  }

  const unitMap = new Map<string, { qty: number; lowQty: number; highQty: number }>();
  let totalEstimatedCost = 0;

  const lines: ModelFabricEstimateLine[] = scopedItems.map(it => {
    const reqQty = roundQty(it.consumption * Math.max(0, model.forecastVolume));
    const lowQty = roundQty(it.consumption * Math.max(0, model.forecastLow));
    const highQty = roundQty(it.consumption * Math.max(0, model.forecastHigh));
    const price = it.unitPrice || 0;
    const estCost = Math.round(reqQty * price);
    totalEstimatedCost += estCost;

    const unitKey = (it.unit || 'meter').trim().toLowerCase();
    const prev = unitMap.get(unitKey) || { qty: 0, lowQty: 0, highQty: 0 };
    prev.qty = roundQty(prev.qty + reqQty);
    prev.lowQty = roundQty(prev.lowQty + lowQty);
    prev.highQty = roundQty(prev.highQty + highQty);
    unitMap.set(unitKey, prev);

    return {
      name: it.name,
      itemCode: it.itemCode,
      specification: it.specification,
      supplier: it.supplier,
      category: it.category,
      consumptionPerPc: it.consumption,
      unit: unitKey,
      requiredQty: reqQty,
      requiredLowQty: lowQty,
      requiredHighQty: highQty,
      unitPrice: price,
      estimatedCost: estCost,
    };
  });

  const totalsByUnit = Array.from(unitMap.entries()).map(([unit, vals]) => ({
    unit,
    ...vals,
  }));

  return {
    hasBom: true,
    hasFabric,
    items: lines,
    totalsByUnit,
    primaryQty: totalsByUnit[0]?.qty || 0,
    primaryUnit: totalsByUnit[0]?.unit || '',
    totalEstimatedCost,
  };
}

/**
 * Aggregates estimated fabric (or all BOM material) purchasing quantities
 * across all styles in the active Demand Forecast horizon.
 */
export function calculateForecastMaterialRequirements(
  models: ForecastModelMinimalInput[],
  horizon: '1m' | '3m',
  categoryScope: 'fabric' | 'all' = 'fabric'
): ForecastMaterialSummary {
  const horizonCount = horizon === '1m' ? 1 : 3;
  const matMap = new Map<string, AggregatedForecastMaterial>();
  const unitTotalsMap = new Map<string, { qty: number; lowQty: number; highQty: number }>();
  const uncoveredStyles: ForecastUncoveredStyle[] = [];

  let coveredStylesCount = 0;
  let uncoveredStylesCount = 0;
  let coveredForecastPcs = 0;
  let uncoveredForecastPcs = 0;
  let totalEstimatedCost = 0;

  const firstActiveModel = models.find(m => m.projectedMonths && m.projectedMonths.length > 0);
  const futureMonthLabels = (firstActiveModel?.projectedMonths || [])
    .slice(0, horizonCount)
    .map(pm => ({
      monthId: pm.monthId,
      shortLabel: pm.shortLabel,
      label: pm.label,
    }));

  models.forEach(model => {
    if (!model || model.forecastVolume <= 0) return;
    if (Array.isArray(model.catalogueItem?.tags) && model.catalogueItem.tags.some(isCmtTag)) return;

    const rawBom = model.catalogueItem?.bom;
    if (!Array.isArray(rawBom) || rawBom.length === 0) {
      uncoveredStylesCount += 1;
      uncoveredForecastPcs += model.forecastVolume;
      uncoveredStyles.push({
        modelName: model.modelName,
        forecastVolume: model.forecastVolume,
        forecastTargets: model.forecastTargets,
        reason: 'no_bom',
      });
      return;
    }

    const normalizedItems = rawBom.map(normalizeBOMItem).filter(it => Boolean(it.name));
    const scopedItems =
      categoryScope === 'fabric'
        ? normalizedItems.filter(it => isFabricBOMCategory(it.category, it.name))
        : normalizedItems;

    if (scopedItems.length === 0) {
      uncoveredStylesCount += 1;
      uncoveredForecastPcs += model.forecastVolume;
      uncoveredStyles.push({
        modelName: model.modelName,
        forecastVolume: model.forecastVolume,
        forecastTargets: model.forecastTargets,
        reason: categoryScope === 'fabric' ? 'no_fabric' : 'no_bom',
      });
      return;
    }

    coveredStylesCount += 1;
    coveredForecastPcs += model.forecastVolume;

    const modelFutureMonths = (model.projectedMonths || []).slice(0, horizonCount);

    scopedItems.forEach(item => {
      const reqQty = roundQty(item.consumption * model.forecastVolume);
      const lowQty = roundQty(item.consumption * model.forecastLow);
      const highQty = roundQty(item.consumption * model.forecastHigh);
      const price = item.unitPrice || 0;
      const estCost = Math.round(reqQty * price);
      totalEstimatedCost += estCost;

      const unitKey = (item.unit || 'meter').trim().toLowerCase();
      const unitAgg = unitTotalsMap.get(unitKey) || { qty: 0, lowQty: 0, highQty: 0 };
      unitAgg.qty = roundQty(unitAgg.qty + reqQty);
      unitAgg.lowQty = roundQty(unitAgg.lowQty + lowQty);
      unitAgg.highQty = roundQty(unitAgg.highQty + highQty);
      unitTotalsMap.set(unitKey, unitAgg);

      const groupKey = [
        item.category,
        item.name.trim().toUpperCase(),
        (item.specification || '').trim().toUpperCase(),
        unitKey,
        (item.supplier || '').trim().toUpperCase(),
      ].join('::');

      const monthlyBreakdown = modelFutureMonths.map(pm => ({
        monthId: pm.monthId,
        shortLabel: pm.shortLabel,
        forecastPcs: pm.expected,
        requiredQty: roundQty(item.consumption * pm.expected),
      }));

      const styleEntry: ForecastMaterialStyleBreakdown = {
        modelName: model.modelName,
        forecastVolume: model.forecastVolume,
        forecastLow: model.forecastLow,
        forecastHigh: model.forecastHigh,
        forecastTargets: model.forecastTargets,
        recommendedRuns: model.recommendedRuns,
        consumptionPerPc: item.consumption,
        requiredQty: reqQty,
        requiredLowQty: lowQty,
        requiredHighQty: highQty,
        estimatedCost: estCost,
        confidence: model.confidence,
        signal: model.signal,
        monthlyBreakdown,
      };

      const existing = matMap.get(groupKey);
      if (existing) {
        existing.totalRequiredQty = roundQty(existing.totalRequiredQty + reqQty);
        existing.totalRequiredLowQty = roundQty(existing.totalRequiredLowQty + lowQty);
        existing.totalRequiredHighQty = roundQty(existing.totalRequiredHighQty + highQty);
        existing.totalEstimatedCost += estCost;
        if (!existing.itemCode && item.itemCode) existing.itemCode = item.itemCode;

        if (!existing.styleBreakdown.some(s => s.modelName === model.modelName)) {
          existing.styleCount += 1;
          existing.totalForecastPcs += model.forecastVolume;
        }
        existing.styleBreakdown.push(styleEntry);

        monthlyBreakdown.forEach(mb => {
          const mt = existing.monthlyTotals.find(t => t.monthId === mb.monthId);
          if (mt) {
            mt.forecastPcs += mb.forecastPcs;
            mt.requiredQty = roundQty(mt.requiredQty + mb.requiredQty);
          } else {
            existing.monthlyTotals.push({ ...mb });
          }
        });

        if (existing.totalRequiredQty > 0 && existing.totalEstimatedCost > 0) {
          existing.unitPrice = Math.round(existing.totalEstimatedCost / existing.totalRequiredQty);
        }
      } else {
        matMap.set(groupKey, {
          key: groupKey,
          category: item.category,
          itemCode: item.itemCode,
          name: item.name,
          specification: item.specification,
          supplier: item.supplier,
          unit: unitKey,
          totalRequiredQty: reqQty,
          totalRequiredLowQty: lowQty,
          totalRequiredHighQty: highQty,
          unitPrice: price,
          totalEstimatedCost: estCost,
          styleCount: 1,
          totalForecastPcs: model.forecastVolume,
          monthlyTotals: monthlyBreakdown.map(mb => ({ ...mb })),
          styleBreakdown: [styleEntry],
        });
      }
    });
  });

  const materials = Array.from(matMap.values())
    .map(mat => ({
      ...mat,
      styleBreakdown: [...mat.styleBreakdown].sort((a, b) => b.requiredQty - a.requiredQty),
    }))
    .sort((a, b) => b.totalRequiredQty - a.totalRequiredQty || b.totalEstimatedCost - a.totalEstimatedCost);

  const totalsByUnit = Array.from(unitTotalsMap.entries())
    .map(([unit, vals]) => ({ unit, ...vals }))
    .sort((a, b) => b.qty - a.qty);

  uncoveredStyles.sort((a, b) => b.forecastVolume - a.forecastVolume);

  return {
    materials,
    totalsByUnit,
    totalEstimatedCost,
    coveredStylesCount,
    uncoveredStylesCount,
    coveredForecastPcs,
    uncoveredForecastPcs,
    uncoveredStyles,
    futureMonthLabels,
  };
}

/**
 * Exports Forecast Fabric / Material Estimation to Excel.
 */
export function exportForecastFabricToExcel(
  summary: ForecastMaterialSummary,
  meta: {
    anchorLabel: string;
    horizonLabel: string;
    lookbackLabel: string;
    lineFilter: string;
    categoryScope: 'fabric' | 'all';
  }
): void {
  const todayStr = new Date().toISOString().split('T')[0];
  const monthCols = summary.futureMonthLabels;

  const summaryRows = summary.materials.map((mat, idx) => {
    const row: Record<string, string | number> = {
      'No': idx + 1,
      'Category': getBOMCategoryMeta(mat.category, mat.name).label,
      'Code': mat.itemCode || '',
      'Material Name': mat.name,
      'Specification': mat.specification || '',
      'Supplier': mat.supplier || '',
      'Styles Count': mat.styleCount,
      'Forecast Garments (pcs)': mat.totalForecastPcs,
      'Est. Qty Needed': mat.totalRequiredQty,
      'Range Low': mat.totalRequiredLowQty,
      'Range High': mat.totalRequiredHighQty,
      'Unit': mat.unit,
      'Unit Price (IDR)': mat.unitPrice,
      'Est. Total Cost (IDR)': mat.totalEstimatedCost,
      'Styles': mat.styleBreakdown.map(s => `${s.modelName} (${formatMaterialQty(s.requiredQty)} ${mat.unit})`).join(', '),
    };
    monthCols.forEach(mc => {
      const m = mat.monthlyTotals.find(t => t.monthId === mc.monthId);
      row[`${mc.shortLabel} (${mat.unit})`] = m ? m.requiredQty : 0;
    });
    return row;
  });

  const breakdownRows: Record<string, string | number>[] = [];
  summary.materials.forEach(mat => {
    mat.styleBreakdown.forEach(sb => {
      breakdownRows.push({
        'Material Name': mat.name,
        'Category': getBOMCategoryMeta(mat.category, mat.name).label,
        'Specification': mat.specification || '',
        'Supplier': mat.supplier || '',
        'Model Style': sb.modelName,
        'Forecast Garments (pcs)': sb.forecastVolume,
        'Forecast Targets': sb.forecastTargets,
        'Consumption / Pc': sb.consumptionPerPc,
        'Unit': mat.unit,
        'Est. Qty Needed': sb.requiredQty,
        'Est. Cost (IDR)': sb.estimatedCost,
      });
    });
  });

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(
    wb,
    wsSummary,
    meta.categoryScope === 'fabric' ? 'Fabric_Estimation' : 'Material_Estimation'
  );

  if (breakdownRows.length > 0) {
    const wsDetail = XLSX.utils.json_to_sheet(breakdownRows);
    XLSX.utils.book_append_sheet(wb, wsDetail, 'By_Style_Breakdown');
  }

  XLSX.writeFile(
    wb,
    `ISA_Forecast_${meta.categoryScope === 'fabric' ? 'Fabric' : 'Materials'}_${meta.horizonLabel.replace(/\s+/g, '_')}_thru_${meta.anchorLabel.replace(/\s+/g, '_')}_${todayStr}.xlsx`
  );
}

// ============================================================================
// CHOSEN MONTH ACTUAL FABRIC & MATERIAL USAGE
// ============================================================================

export interface MonthMaterialStyleBreakdown {
  modelName: string;
  garmentPcs: number;
  orderCount: number;
  consumptionPerPc: number;
  usedQty: number;
  estimatedCost: number;
}

export interface AggregatedMonthMaterial {
  key: string;
  category: string;
  itemCode?: string;
  name: string;
  specification?: string;
  supplier?: string;
  unit: string;
  totalUsedQty: number;
  unitPrice: number;
  totalEstimatedCost: number;
  styleCount: number;
  totalGarmentPcs: number;
  orderCount: number;
  styleBreakdown: MonthMaterialStyleBreakdown[];
}

export interface MonthUncoveredStyle {
  modelName: string;
  garmentPcs: number;
  orderCount: number;
  reason: 'no_bom' | 'no_fabric';
}

export interface MonthFabricUsageSummary {
  monthId: string;
  materials: AggregatedMonthMaterial[];
  totalsByUnit: { unit: string; qty: number }[];
  totalEstimatedCost: number;
  coveredStylesCount: number;
  uncoveredStylesCount: number;
  coveredGarmentPcs: number;
  uncoveredGarmentPcs: number;
  totalOrderCount: number;
  uncoveredStyles: MonthUncoveredStyle[];
}

function getMonthOrderFgQty(order: ProductionOrder): number {
  if (order.completedQty != null && order.completedQty > 0) return order.completedQty;
  if (order.status === 'Finish Good' || order.status === 'Completed') return order.quantity || 0;
  return 0;
}

/**
 * Calculates actual fabric (or all BOM material) usage for a specific chosen month (YYYY-MM).
 */
export function calculateMonthFabricUsage(
  orders: ProductionOrder[],
  catalogue: ModelCatalogueItem[],
  monthId: string,
  options: {
    lineFilter: 'All' | 'Line 1' | 'Line 2' | 'Line 3';
    qtyBasis: 'order_qty' | 'fg_delivered';
    categoryScope: 'fabric' | 'all';
  }
): MonthFabricUsageSummary {
  const { lineFilter, qtyBasis, categoryScope } = options;

  interface StyleAcc {
    modelName: string;
    garmentPcs: number;
    orderCount: number;
    sampleOrder: ProductionOrder;
    matchedModel?: ModelCatalogueItem;
  }

  const styleMap = new Map<string, StyleAcc>();
  let totalOrderCount = 0;

  (orders || []).forEach(order => {
    if (!order || isCmtOrder(order, undefined, catalogue)) return;
    const rawDate = (order.dueDate || order.startDate || '').trim();
    const match = rawDate.match(/^(\d{4})-(\d{2})/);
    if (!match) return;
    const orderMonthId = `${match[1]}-${match[2]}`;
    if (orderMonthId !== monthId) return;

    const oLine = order.line || 'Line 2';
    if (lineFilter !== 'All' && oLine !== lineFilter) return;

    const vol = qtyBasis === 'fg_delivered' ? getMonthOrderFgQty(order) : (order.quantity || 0);
    if (vol <= 0) return;

    totalOrderCount += 1;
    const rawStyle = (order.styleCode || '').trim();
    if (!rawStyle) return;
    const normStyle = normalizeNurrahModelName(rawStyle).trim().toUpperCase();

    const existing = styleMap.get(normStyle);
    if (existing) {
      existing.garmentPcs += vol;
      existing.orderCount += 1;
      if (!existing.matchedModel) {
        existing.matchedModel = matchModelForOrder(order, catalogue);
      }
    } else {
      const matchedModel = matchModelForOrder(order, catalogue);
      styleMap.set(normStyle, {
        modelName: matchedModel?.name || normalizeNurrahModelName(rawStyle),
        garmentPcs: vol,
        orderCount: 1,
        sampleOrder: order,
        matchedModel,
      });
    }
  });

  const matMap = new Map<string, AggregatedMonthMaterial>();
  const unitTotalsMap = new Map<string, number>();
  const uncoveredStyles: MonthUncoveredStyle[] = [];

  let coveredStylesCount = 0;
  let uncoveredStylesCount = 0;
  let coveredGarmentPcs = 0;
  let uncoveredGarmentPcs = 0;
  let totalEstimatedCost = 0;

  styleMap.forEach(styleAcc => {
    const rawBom = styleAcc.matchedModel?.bom;
    if (!Array.isArray(rawBom) || rawBom.length === 0) {
      uncoveredStylesCount += 1;
      uncoveredGarmentPcs += styleAcc.garmentPcs;
      uncoveredStyles.push({
        modelName: styleAcc.modelName,
        garmentPcs: styleAcc.garmentPcs,
        orderCount: styleAcc.orderCount,
        reason: 'no_bom',
      });
      return;
    }

    const normalizedItems = rawBom.map(normalizeBOMItem).filter(it => Boolean(it.name));
    const scopedItems =
      categoryScope === 'fabric'
        ? normalizedItems.filter(it => isFabricBOMCategory(it.category, it.name))
        : normalizedItems;

    if (scopedItems.length === 0) {
      uncoveredStylesCount += 1;
      uncoveredGarmentPcs += styleAcc.garmentPcs;
      uncoveredStyles.push({
        modelName: styleAcc.modelName,
        garmentPcs: styleAcc.garmentPcs,
        orderCount: styleAcc.orderCount,
        reason: categoryScope === 'fabric' ? 'no_fabric' : 'no_bom',
      });
      return;
    }

    coveredStylesCount += 1;
    coveredGarmentPcs += styleAcc.garmentPcs;

    scopedItems.forEach(item => {
      const usedQty = roundQty(item.consumption * styleAcc.garmentPcs);
      const price = item.unitPrice || 0;
      const estCost = Math.round(usedQty * price);
      totalEstimatedCost += estCost;

      const unitKey = (item.unit || 'meter').trim().toLowerCase();
      unitTotalsMap.set(unitKey, roundQty((unitTotalsMap.get(unitKey) || 0) + usedQty));

      const groupKey = [
        item.category,
        item.name.trim().toUpperCase(),
        (item.specification || '').trim().toUpperCase(),
        unitKey,
        (item.supplier || '').trim().toUpperCase(),
      ].join('::');

      const styleEntry: MonthMaterialStyleBreakdown = {
        modelName: styleAcc.modelName,
        garmentPcs: styleAcc.garmentPcs,
        orderCount: styleAcc.orderCount,
        consumptionPerPc: item.consumption,
        usedQty,
        estimatedCost: estCost,
      };

      const existing = matMap.get(groupKey);
      if (existing) {
        existing.totalUsedQty = roundQty(existing.totalUsedQty + usedQty);
        existing.totalEstimatedCost += estCost;
        if (!existing.itemCode && item.itemCode) existing.itemCode = item.itemCode;
        if (!existing.styleBreakdown.some(s => s.modelName === styleAcc.modelName)) {
          existing.styleCount += 1;
          existing.totalGarmentPcs += styleAcc.garmentPcs;
          existing.orderCount += styleAcc.orderCount;
        }
        existing.styleBreakdown.push(styleEntry);
        if (existing.totalUsedQty > 0 && existing.totalEstimatedCost > 0) {
          existing.unitPrice = Math.round(existing.totalEstimatedCost / existing.totalUsedQty);
        }
      } else {
        matMap.set(groupKey, {
          key: groupKey,
          category: item.category,
          itemCode: item.itemCode,
          name: item.name,
          specification: item.specification,
          supplier: item.supplier,
          unit: unitKey,
          totalUsedQty: usedQty,
          unitPrice: price,
          totalEstimatedCost: estCost,
          styleCount: 1,
          totalGarmentPcs: styleAcc.garmentPcs,
          orderCount: styleAcc.orderCount,
          styleBreakdown: [styleEntry],
        });
      }
    });
  });

  const materials = Array.from(matMap.values())
    .map(mat => ({
      ...mat,
      styleBreakdown: [...mat.styleBreakdown].sort((a, b) => b.usedQty - a.usedQty),
    }))
    .sort((a, b) => b.totalUsedQty - a.totalUsedQty || b.totalEstimatedCost - a.totalEstimatedCost);

  const totalsByUnit = Array.from(unitTotalsMap.entries())
    .map(([unit, qty]) => ({ unit, qty }))
    .sort((a, b) => b.qty - a.qty);

  uncoveredStyles.sort((a, b) => b.garmentPcs - a.garmentPcs);

  return {
    monthId,
    materials,
    totalsByUnit,
    totalEstimatedCost,
    coveredStylesCount,
    uncoveredStylesCount,
    coveredGarmentPcs,
    uncoveredGarmentPcs,
    totalOrderCount,
    uncoveredStyles,
  };
}

/**
 * Exports Chosen Month Fabric / Material Usage to Excel.
 */
export function exportMonthFabricUsageToExcel(
  usageSummary: MonthFabricUsageSummary,
  meta: {
    monthLabel: string;
    lineFilter: string;
    qtyBasis: 'order_qty' | 'fg_delivered';
    categoryScope: 'fabric' | 'all';
  }
): void {
  const todayStr = new Date().toISOString().split('T')[0];

  const summaryRows = usageSummary.materials.map((mat, idx) => ({
    'No': idx + 1,
    'Month': meta.monthLabel,
    'Category': getBOMCategoryMeta(mat.category, mat.name).label,
    'Code': mat.itemCode || '',
    'Material Name': mat.name,
    'Specification': mat.specification || '',
    'Supplier': mat.supplier || '',
    'Styles Count': mat.styleCount,
    'PO Count': mat.orderCount,
    [meta.qtyBasis === 'fg_delivered' ? 'FG Delivered (pcs)' : 'Order Garments (pcs)']: mat.totalGarmentPcs,
    'Fabric Usage': mat.totalUsedQty,
    'Unit': mat.unit,
    'Unit Price (IDR)': mat.unitPrice,
    'Est. Usage Cost (IDR)': mat.totalEstimatedCost,
    'Styles': mat.styleBreakdown
      .map(s => `${s.modelName} (${formatMaterialQty(s.usedQty)} ${mat.unit})`)
      .join(', '),
  }));

  const breakdownRows: Record<string, string | number>[] = [];
  usageSummary.materials.forEach(mat => {
    mat.styleBreakdown.forEach(sb => {
      breakdownRows.push({
        'Month': meta.monthLabel,
        'Material Name': mat.name,
        'Category': getBOMCategoryMeta(mat.category, mat.name).label,
        'Specification': mat.specification || '',
        'Supplier': mat.supplier || '',
        'Model Style': sb.modelName,
        'PO Count': sb.orderCount,
        'Garments (pcs)': sb.garmentPcs,
        'Consumption / Pc': sb.consumptionPerPc,
        'Unit': mat.unit,
        'Fabric Usage': sb.usedQty,
        'Est. Cost (IDR)': sb.estimatedCost,
      });
    });
  });

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(
    wb,
    wsSummary,
    meta.categoryScope === 'fabric' ? 'Month_Fabric_Usage' : 'Month_Material_Usage'
  );

  if (breakdownRows.length > 0) {
    const wsDetail = XLSX.utils.json_to_sheet(breakdownRows);
    XLSX.utils.book_append_sheet(wb, wsDetail, 'By_Style_Breakdown');
  }

  XLSX.writeFile(
    wb,
    `ISA_${meta.monthLabel.replace(/\s+/g, '_')}_${meta.categoryScope === 'fabric' ? 'Fabric' : 'Materials'}_Usage_${todayStr}.xlsx`
  );
}

/**
 * Exports combined Chosen Month Actual Usage and Forecast Estimation to a single multi-sheet Excel workbook.
 */
export function exportCombinedFabricToExcel(
  monthSummary: MonthFabricUsageSummary,
  forecastSummary: ForecastMaterialSummary,
  meta: {
    chosenMonthLabel: string;
    anchorLabel: string;
    horizonLabel: string;
    lookbackLabel: string;
    lineFilter: string;
    qtyBasis: 'order_qty' | 'fg_delivered';
    categoryScope: 'fabric' | 'all';
  }
): void {
  const todayStr = new Date().toISOString().split('T')[0];
  const monthByKey = new Map<string, AggregatedMonthMaterial>();
  monthSummary.materials.forEach(m => monthByKey.set(m.key, m));
  const forecastByKey = new Map<string, AggregatedForecastMaterial>();
  forecastSummary.materials.forEach(m => forecastByKey.set(m.key, m));

  const allKeys = Array.from(new Set([...monthByKey.keys(), ...forecastByKey.keys()]));
  const combinedRows = allKeys
    .map((key, idx) => {
      const mMat = monthByKey.get(key);
      const fMat = forecastByKey.get(key);
      const ref = fMat || mMat!;
      return {
        'No': idx + 1,
        'Category': getBOMCategoryMeta(ref.category, ref.name).label,
        'Code': ref.itemCode || '',
        'Material Name': ref.name,
        'Specification': ref.specification || '',
        'Supplier': ref.supplier || '',
        'Unit': ref.unit,
        [`${meta.chosenMonthLabel} Garments (pcs)`]: mMat?.totalGarmentPcs || 0,
        [`${meta.chosenMonthLabel} Usage`]: mMat?.totalUsedQty || 0,
        [`${meta.chosenMonthLabel} Est. Cost (IDR)`]: mMat?.totalEstimatedCost || 0,
        [`Forecast Pcs (${meta.horizonLabel})`]: fMat?.totalForecastPcs || 0,
        [`Forecast Needed (${meta.horizonLabel})`]: fMat?.totalRequiredQty || 0,
        'Forecast Low': fMat?.totalRequiredLowQty || 0,
        'Forecast High': fMat?.totalRequiredHighQty || 0,
        'Unit Price (IDR)': fMat?.unitPrice || mMat?.unitPrice || 0,
        [`Forecast Est. Cost (IDR)`]: fMat?.totalEstimatedCost || 0,
      };
    })
    .sort((a, b) => {
      const aQty = Number(a[`Forecast Needed (${meta.horizonLabel})`] || 0) + Number(a[`${meta.chosenMonthLabel} Usage`] || 0);
      const bQty = Number(b[`Forecast Needed (${meta.horizonLabel})`] || 0) + Number(b[`${meta.chosenMonthLabel} Usage`] || 0);
      return bQty - aQty;
    })
    .map((row, i) => ({ ...row, No: i + 1 }));

  const monthStyleRows: Record<string, string | number>[] = [];
  monthSummary.materials.forEach(mat => {
    mat.styleBreakdown.forEach(sb => {
      monthStyleRows.push({
        'Month': meta.chosenMonthLabel,
        'Material Name': mat.name,
        'Category': getBOMCategoryMeta(mat.category, mat.name).label,
        'Specification': mat.specification || '',
        'Supplier': mat.supplier || '',
        'Model Style': sb.modelName,
        'PO Count': sb.orderCount,
        'Garments (pcs)': sb.garmentPcs,
        'Consumption / Pc': sb.consumptionPerPc,
        'Unit': mat.unit,
        'Fabric Usage': sb.usedQty,
        'Est. Cost (IDR)': sb.estimatedCost,
      });
    });
  });

  const forecastStyleRows: Record<string, string | number>[] = [];
  forecastSummary.materials.forEach(mat => {
    mat.styleBreakdown.forEach(sb => {
      forecastStyleRows.push({
        'Horizon': meta.horizonLabel,
        'Material Name': mat.name,
        'Category': getBOMCategoryMeta(mat.category, mat.name).label,
        'Specification': mat.specification || '',
        'Supplier': mat.supplier || '',
        'Model Style': sb.modelName,
        'Forecast Pcs': sb.forecastVolume,
        'Consumption / Pc': sb.consumptionPerPc,
        'Unit': mat.unit,
        'Est. Required': sb.requiredQty,
        'Est. Cost (IDR)': sb.estimatedCost,
      });
    });
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(combinedRows), 'Usage_vs_Forecast');
  if (monthStyleRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthStyleRows), 'Chosen_Month_By_Style');
  }
  if (forecastStyleRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(forecastStyleRows), 'Forecast_By_Style');
  }

  XLSX.writeFile(
    wb,
    `ISA_${meta.chosenMonthLabel.replace(/\s+/g, '_')}_vs_${meta.horizonLabel.replace(/\s+/g, '_')}_${
      meta.categoryScope === 'fabric' ? 'Fabric' : 'Materials'
    }_${todayStr}.xlsx`
  );
}


