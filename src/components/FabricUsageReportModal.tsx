import React, { useMemo, useRef, useState } from 'react';
import { toJpeg, toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Hash,
  Image as ImageIcon,
  Layers,
  RotateCcw,
  ScrollText,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import { BOMItem, MaterialItem, ModelCatalogueItem, ProductionOrder } from '../types';
import {
  getBOMCategoryMeta,
  isFabricBOMCategory,
  matchModelForOrder,
  normalizeBOMItem,
  formatMaterialQty,
} from '../utils/bomHelper';
import { getActualDateFromHistory, isDeliveredNextMonth } from '../utils/dateHelper';
import { isCmtOrder } from '../utils/modelHelper';
import { getOrderActualDeliveryDate } from './PlannedVsActualQtyReportModal';
import { YearMonthPicker } from './YearMonthPicker';
import { ALL_BUYERS_VALUE, NO_BUYER_VALUE, getUniqueBuyers, hasOrdersWithoutBuyer, matchesBuyerFilter } from './BuyerFilterSelect';
import { APP_LOGO as farrasiLogo } from '../constants/logo';
import { useEscapeKey } from '../hooks/useEscapeKey';

export type FabricReportSubmenu = 'by_material' | 'by_order' | 'monthly_trend';
export type FabricCategoryScope = 'fabric' | 'fabric_lining' | 'all';
export type FabricUsageBasis = 'fg' | 'cutting';
export type FabricReconciliationOutcome = 'more' | 'less' | 'not_worked' | 'unplan' | 'exact';
export type FabricOutcomeFilter = 'all' | FabricReconciliationOutcome | 'missing_bom';

interface FabricUsageReportModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  orders: ProductionOrder[];
  modelCatalogue?: ModelCatalogueItem[];
  materialList?: MaterialItem[];
  activeBoardName?: string;
  isEmbedded?: boolean;
}

interface ResolvedMaterialLine {
  key: string;
  category: string;
  itemCode?: string;
  name: string;
  specification?: string;
  supplier?: string;
  unit: string;
  unitPrice: number;
  consumption: number;
}

interface OrderFabricContext {
  order: ProductionOrder;
  orderNumber: string;
  styleCode: string;
  color: string;
  customer: string;
  line: string;
  stage: string;
  dueDate: string;
  dueMonth: string;
  actualDeliveryDate: string | null;
  actualDeliveryMonth: string | null;
  actualCuttingDate: string | null;
  actualCuttingMonth: string | null;
  matchedModelName: string;
  hasBom: boolean;
  hasScopedBom: boolean;
  scopedItems: ResolvedMaterialLine[];
  orderQty: number;
  actualFgQty: number;
  actualCutQty: number;
}

interface MaterialOrderContribution {
  orderId: string;
  orderNumber: string;
  styleCode: string;
  color: string;
  customer: string;
  line: string;
  stage: string;
  dueDate: string;
  actualDeliveryDate: string | null;
  consumptionPerPc: number;
  plannedGarmentPcs: number;
  actualGarmentPcs: number;
  plannedMaterialQty: number;
  actualMaterialQty: number;
  varianceMaterialQty: number;
  plannedCost: number;
  actualCost: number;
  varianceCost: number;
  outcome: FabricReconciliationOutcome;
  reason: string;
}

interface AggregatedFabricRow {
  key: string;
  category: string;
  itemCode?: string;
  name: string;
  specification?: string;
  supplier?: string;
  unit: string;
  unitPrice: number;
  styleNames: string[];
  poCount: number;
  plannedGarmentPcs: number;
  actualGarmentPcs: number;
  plannedQty: number;
  actualQty: number;
  varianceQty: number;
  plannedCost: number;
  actualCost: number;
  varianceCost: number;
  fulfillmentPct: number;
  contributions: MaterialOrderContribution[];
}

interface ReconciledOrderRow {
  orderId: string;
  orderNumber: string;
  styleCode: string;
  matchedModelName: string;
  color: string;
  customer: string;
  line: string;
  stage: string;
  fgPlanDate: string;
  actualDeliveryDate: string;
  plannedGarmentPcs: number;
  actualGarmentPcs: number;
  outcome: FabricReconciliationOutcome;
  reason: string;
  hasBom: boolean;
  hasScopedBom: boolean;
  unitSummaries: {
    unit: string;
    plannedQty: number;
    actualQty: number;
    varianceQty: number;
  }[];
  primaryUnit: string;
  primaryPlannedQty: number;
  primaryActualQty: number;
  primaryVarianceQty: number;
  plannedCost: number;
  actualCost: number;
  varianceCost: number;
  lines: {
    key: string;
    category: string;
    name: string;
    itemCode?: string;
    specification?: string;
    supplier?: string;
    unit: string;
    unitPrice: number;
    consumptionPerPc: number;
    plannedQty: number;
    actualQty: number;
    varianceQty: number;
    plannedCost: number;
    actualCost: number;
    varianceCost: number;
  }[];
}

type SortColumn =
  | 'default'
  | 'name'
  | 'styles'
  | 'garmentQty'
  | 'plannedQty'
  | 'actualQty'
  | 'varianceQty'
  | 'unitPrice'
  | 'cost'
  | 'outcome';
type SortDirection = 'asc' | 'desc';

function roundQty(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatSignedMaterialQty(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  if (Math.abs(rounded) < 0.005) return '0';
  const absFormatted = formatMaterialQty(Math.abs(rounded));
  return rounded > 0 ? `+${absFormatted}` : `-${absFormatted}`;
}

function formatIdr(val: number): string {
  return `Rp ${Math.round(val || 0).toLocaleString('id-ID')}`;
}

function formatSignedIdr(val: number): string {
  const rounded = Math.round(val || 0);
  if (rounded > 0) return `+Rp ${rounded.toLocaleString('id-ID')}`;
  if (rounded < 0) return `-Rp ${Math.abs(rounded).toLocaleString('id-ID')}`;
  return 'Rp 0';
}

function formatCompactIdr(val: number): string {
  const abs = Math.abs(val || 0);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}Rp ${(abs / 1_000_000).toFixed(1)}M`;
  return `${sign}Rp ${Math.round(abs).toLocaleString('id-ID')}`;
}

function formatShortUnit(unit: string): string {
  const u = (unit || '').trim().toLowerCase();
  if (u === 'yard' || u === 'yards' || u === 'yds') return 'yd';
  if (u === 'meter' || u === 'meters' || u === 'mtr') return 'm';
  if (u === 'piece' || u === 'pieces' || u === 'pc') return 'pcs';
  if (u === 'kilogram' || u === 'kilograms' || u === 'kgs') return 'kg';
  if (u === 'gram' || u === 'grams' || u === 'gr') return 'g';
  if (u === 'cones') return 'cone';
  if (u === 'rolls') return 'roll';
  if (u === 'gross') return 'grs';
  if (u === 'dozen') return 'doz';
  return unit;
}

function formatMonthLong(ym: string): string {
  if (!ym || ym === 'All') return 'All Months';
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function formatMonthShort(ym: string): string {
  if (!ym || ym === 'All') return 'All';
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}

function formatCompactDate(isoDate?: string | null): string {
  if (!isoDate || isoDate.length < 10) return '-';
  const parts = isoDate.substring(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
}

function matchesCategoryScope(category: string, name: string, scope: FabricCategoryScope): boolean {
  if (scope === 'all') return true;
  if (scope === 'fabric') return isFabricBOMCategory(category, name);
  const metaId = getBOMCategoryMeta(category, name).id;
  return metaId === 'fabric' || metaId === 'lining' || metaId === 'interlining';
}

function buildUnitTotals(
  entries: { unit: string; plannedQty: number; actualQty: number; varianceQty: number }[]
): { unit: string; plannedQty: number; actualQty: number; varianceQty: number }[] {
  const map = new Map<string, { unit: string; plannedQty: number; actualQty: number; varianceQty: number }>();
  entries.forEach(e => {
    if (!e.unit) return;
    const prev = map.get(e.unit) || { unit: e.unit, plannedQty: 0, actualQty: 0, varianceQty: 0 };
    prev.plannedQty = roundQty(prev.plannedQty + e.plannedQty);
    prev.actualQty = roundQty(prev.actualQty + e.actualQty);
    prev.varianceQty = Math.round((prev.varianceQty + e.varianceQty) * 100) / 100;
    map.set(e.unit, prev);
  });
  return Array.from(map.values()).sort(
    (a, b) => Math.max(b.plannedQty, b.actualQty) - Math.max(a.plannedQty, a.actualQty)
  );
}

function resolveOrderActualFgQty(o: ProductionOrder): number {
  const qty = Math.max(0, Number(o.quantity) || 0);
  const completed = Math.max(0, Number(o.completedQty) || 0);
  if (completed > 0) return completed;
  const s = (o.status || '').toLowerCase().trim();
  const isFG =
    Boolean(o.actualFGFinishDate) ||
    s.includes('finish') ||
    s.includes('good') ||
    s === 'fg' ||
    s.includes('complete');
  return isFG ? qty : 0;
}

function isOrderTrulyCantDeliver(o: ProductionOrder): boolean {
  if (!o) return false;
  const s = (o.status || '').trim().toLowerCase();
  if (
    s === "can't deliver" ||
    s === 'cant deliver' ||
    s === 'cannot deliver' ||
    s === 'tidak dapat dikirim' ||
    s.includes("can't deliver") ||
    s.includes('cant deliver') ||
    s.includes('cannot deliver')
  ) {
    return true;
  }
  if (Array.isArray(o.tags)) {
    for (const t of o.tags) {
      const tl = (t || '').trim().toLowerCase();
      if (
        tl === "can't deliver" ||
        tl === 'cant deliver' ||
        tl === 'cannot deliver' ||
        tl === 'tidak dapat dikirim' ||
        tl.includes("can't deliver") ||
        tl.includes('cant deliver') ||
        tl.includes('cannot deliver')
      ) {
        return true;
      }
    }
  }
  const hasActualProgress =
    resolveOrderActualFgQty(o) > 0 ||
    Boolean(o.actualFGFinishDate || o.actualCuttingStart || o.actualSewingStart) ||
    s.includes('cut') ||
    s.includes('sew') ||
    s.includes('finish') ||
    s.includes('good') ||
    s.includes('complete') ||
    s.includes('done') ||
    s === 'fg';
  if (o.isMissed && !o.isDeliveredNextMonth && !hasActualProgress) {
    return true;
  }
  return false;
}

function resolveOrderCuttingInfo(o: ProductionOrder): { cutDate: string | null; cutQty: number } {
  const s = (o.status || '').toLowerCase().trim();
  if (isOrderTrulyCantDeliver(o)) return { cutDate: null, cutQty: 0 };

  const histCutDate = getActualDateFromHistory(o, 'cutting');
  const isAtOrAfterCutting =
    Boolean(o.actualCuttingStart || histCutDate || o.actualSewingStart || o.actualFGFinishDate) ||
    s.includes('cut') ||
    s.includes('sew') ||
    s.includes('finish') ||
    s.includes('good') ||
    s.includes('complete') ||
    s.includes('done') ||
    s === 'fg' ||
    (Number(o.completedQty) || 0) > 0;

  if (!isAtOrAfterCutting) {
    return { cutDate: null, cutQty: 0 };
  }

  const rawDate =
    o.actualCuttingStart ||
    histCutDate ||
    o.actualSewingStart ||
    o.actualFGFinishDate ||
    o.startDate ||
    o.cuttingDueDate ||
    o.dueDate ||
    null;

  const cutDate = rawDate ? rawDate.substring(0, 10) : null;
  const qty = Math.max(0, Number(o.quantity) || 0);
  const completed = Math.max(0, Number(o.completedQty) || 0);
  return {
    cutDate,
    cutQty: Math.max(qty, completed),
  };
}

export default function FabricUsageReportModal({
  isOpen = false,
  onClose,
  orders: rawOrders,
  modelCatalogue = [],
  materialList = [],
  activeBoardName = 'Production Workspace',
  isEmbedded = false,
}: FabricUsageReportModalProps) {
  const reportRef = useRef<HTMLDivElement>(null);

  // Submenus
  const [activeSubmenu, setActiveSubmenu] = useState<FabricReportSubmenu>('by_material');

  const [buyerFilter, setBuyerFilter] = useState<string>(ALL_BUYERS_VALUE);
  const buyerOptions = useMemo(() => ({
    buyers: getUniqueBuyers(rawOrders || []),
    includeNoBuyer: hasOrdersWithoutBuyer(rawOrders || []),
  }), [rawOrders]);

  const orders = useMemo(() => {
    if (buyerFilter === ALL_BUYERS_VALUE) return rawOrders;
    return (rawOrders || []).filter(o => matchesBuyerFilter(o, buyerFilter));
  }, [rawOrders, buyerFilter]);

  // Compute dynamic initial month (current YYYY-MM if available, else latest available month)
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    (rawOrders || []).forEach(o => {
      if (!o) return;
      const planDate = o.dueDate || o.startDate;
      if (planDate && planDate.length >= 7) set.add(planDate.substring(0, 7));
      const deliv = getOrderActualDeliveryDate(o);
      if (deliv && deliv.length >= 7) set.add(deliv.substring(0, 7));
      const { cutDate } = resolveOrderCuttingInfo(o);
      if (cutDate && cutDate.length >= 7) set.add(cutDate.substring(0, 7));
    });
    return Array.from(set)
      .filter(m => /^\d{4}-\d{2}$/.test(m))
      .sort((a, b) => a.localeCompare(b));
  }, [rawOrders]);

  const getDefaultMonthFilter = () => {
    const now = new Date();
    const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (availableMonths.includes(currentYm)) return currentYm;
    if (availableMonths.length > 0) return availableMonths[availableMonths.length - 1];
    return 'All';
  };

  // Independent local filters (never shared with Kanban or other tabs)
  const [monthFilter, setMonthFilter] = useState<string>(() => getDefaultMonthFilter());
  const [lineFilter, setLineFilter] = useState<string>('All');
  const [categoryScope, setCategoryScope] = useState<FabricCategoryScope>('fabric');
  const [usageBasis, setUsageBasis] = useState<FabricUsageBasis>('fg');
  const [showPlanOnlyMaterials, setShowPlanOnlyMaterials] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [outcomeFilter, setOutcomeFilter] = useState<FabricOutcomeFilter>('all');
  const [trendYearFilter, setTrendYearFilter] = useState<string>('All');
  const [trendBasis, setTrendBasis] = useState<'planned' | 'actual' | 'cutting'>('actual');
  const [sortColumn, setSortColumn] = useState<SortColumn>('default');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [showUncoveredPanel, setShowUncoveredPanel] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportType, setExportType] = useState<'PDF' | 'JPG' | null>(null);

  useEscapeKey(() => {
    if (!isEmbedded && onClose) onClose();
  }, Boolean(isOpen && !isEmbedded));

  // Keep monthFilter valid if availableMonths loads asynchronously via archive fetch
  React.useEffect(() => {
    if (monthFilter === 'All') return;
    if (availableMonths.length > 0 && !availableMonths.includes(monthFilter)) {
      setMonthFilter(getDefaultMonthFilter());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableMonths.length]);

  const resetLocalFilters = () => {
    setMonthFilter(getDefaultMonthFilter());
    setLineFilter('All');
    setBuyerFilter(ALL_BUYERS_VALUE);
    setCategoryScope('fabric');
    setUsageBasis('fg');
    setShowPlanOnlyMaterials(false);
    setSearchQuery('');
    setOutcomeFilter('all');
    setTrendYearFilter('All');
    setTrendBasis('actual');
    setSortColumn('default');
    setSortDirection('desc');
    setExpandedKeys({});
    setShowUncoveredPanel(false);
  };

  // Strict requirement: Reset all filters whenever user clicks another submenu
  const handleSelectSubmenu = (next: FabricReportSubmenu) => {
    if (next === activeSubmenu) return;
    setActiveSubmenu(next);
    resetLocalFilters();
  };

  // Distinct available lines from orders
  const availableLines = useMemo(() => {
    const set = new Set<string>();
    (orders || []).forEach(o => {
      if (o?.line) set.add(o.line);
    });
    const arr = Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return arr.length > 0 ? arr : ['Line 1', 'Line 2', 'Line 3'];
  }, [orders]);

  // Master Material lookup map (to enrich missing unit prices / codes / suppliers on BOM items)
  const masterMaterialLookup = useMemo(() => {
    const byCode = new Map<string, MaterialItem>();
    const byNameSpec = new Map<string, MaterialItem>();
    const byName = new Map<string, MaterialItem>();

    (materialList || []).forEach(mat => {
      if (!mat) return;
      if (mat.code) byCode.set(mat.code.trim().toUpperCase(), mat);
      const nameKey = (mat.name || '').trim().toUpperCase();
      const specKey = (mat.specification || '').trim().toUpperCase();
      if (nameKey) {
        byNameSpec.set(`${nameKey}::${specKey}`, mat);
        if (!byName.has(nameKey)) byName.set(nameKey, mat);
      }
    });

    return { byCode, byNameSpec, byName };
  }, [materialList]);

  // Precompute Order -> BOM resolved lines
  const orderContexts = useMemo<OrderFabricContext[]>(() => {
    return (orders || [])
      .filter((order): order is ProductionOrder => Boolean(order) && !isCmtOrder(order, undefined, modelCatalogue))
      .map(order => {
        const matchedModel = matchModelForOrder(order, modelCatalogue);
        const rawBom: BOMItem[] = Array.isArray(matchedModel?.bom) ? matchedModel!.bom! : [];
        const hasBom = rawBom.length > 0;

        const normalizedBom = rawBom
          .map(normalizeBOMItem)
          .filter(it => Boolean(it.name) && it.consumption > 0);

        const scopedItems: ResolvedMaterialLine[] = normalizedBom
          .filter(it => matchesCategoryScope(it.category, it.name, categoryScope))
          .map(it => {
            const codeKey = (it.itemCode || '').trim().toUpperCase();
            const nameKey = it.name.trim().toUpperCase();
            const specKey = (it.specification || '').trim().toUpperCase();

            const masterMatch =
              (codeKey ? masterMaterialLookup.byCode.get(codeKey) : undefined) ||
              masterMaterialLookup.byNameSpec.get(`${nameKey}::${specKey}`) ||
              masterMaterialLookup.byName.get(nameKey);

            const unitPrice =
              (it.unitPrice || 0) > 0
                ? it.unitPrice || 0
                : Math.max(0, Number(masterMatch?.unitPrice) || 0);
            const supplier = it.supplier || masterMatch?.supplier || undefined;
            const itemCode = it.itemCode || masterMatch?.code || undefined;
            const specification = it.specification || masterMatch?.specification || undefined;
            const unit = (it.unit || masterMatch?.unit || 'meter').trim().toLowerCase();

            const key = [
              getBOMCategoryMeta(it.category, it.name).id,
              nameKey,
              (specification || '').trim().toUpperCase(),
              unit,
              (supplier || '').trim().toUpperCase(),
            ].join('::');

            return {
              key,
              category: it.category,
              itemCode,
              name: it.name,
              specification,
              supplier,
              unit,
              unitPrice,
              consumption: it.consumption,
            };
          });

        const dueDate = (order.dueDate || order.startDate || '').substring(0, 10);
        const dueMonth = dueDate.length >= 7 ? dueDate.substring(0, 7) : '';
        const actualDeliveryDate = getOrderActualDeliveryDate(order);
        const actualDeliveryMonth =
          actualDeliveryDate && actualDeliveryDate.length >= 7
            ? actualDeliveryDate.substring(0, 7)
            : null;
        const { cutDate: actualCuttingDate, cutQty: actualCutQty } = resolveOrderCuttingInfo(order);
        const actualCuttingMonth =
          actualCuttingDate && actualCuttingDate.length >= 7
            ? actualCuttingDate.substring(0, 7)
            : null;

        return {
          order,
          orderNumber: order.orderNumber || order.id,
          styleCode: (order.styleCode || '').trim() || 'Unknown Style',
          color: (order.color || '').trim(),
          customer: (order.customer || '').trim() || '-',
          line: order.line || 'Line 2',
          stage: order.status || '-',
          dueDate,
          dueMonth,
          actualDeliveryDate,
          actualDeliveryMonth,
          actualCuttingDate,
          actualCuttingMonth,
          matchedModelName: matchedModel?.name || (order.styleCode || '').trim() || 'Unknown',
          hasBom,
          hasScopedBom: scopedItems.length > 0,
          scopedItems,
          orderQty: Math.max(0, Number(order.quantity) || 0),
          actualFgQty: resolveOrderActualFgQty(order),
          actualCutQty,
        };
      });
  }, [orders, modelCatalogue, categoryScope, masterMaterialLookup]);

  // Core reconciliation engine (reconciles actual monthly usage [FG Deliv or Cutting] with Plan as reference)
  const scopedOrderEvaluations = useMemo(() => {
    const evaluations: {
      ctx: OrderFabricContext;
      plannedGarmentPcs: number;
      actualGarmentPcs: number;
      actualEventDate: string | null;
      outcome: FabricReconciliationOutcome;
      reason: string;
    }[] = [];

    orderContexts.forEach(ctx => {
      if (lineFilter !== 'All' && ctx.line !== lineFilter) return;

      const o = ctx.order;
      const cantDeliver = isOrderTrulyCantDeliver(o);
      const isCuttingBasis = usageBasis === 'cutting';
      const activeActualDate = isCuttingBasis ? ctx.actualCuttingDate : ctx.actualDeliveryDate;
      const activeActualMonth = isCuttingBasis ? ctx.actualCuttingMonth : ctx.actualDeliveryMonth;
      const activeActualQty = cantDeliver ? 0 : isCuttingBasis ? ctx.actualCutQty : ctx.actualFgQty;

      if (monthFilter === 'All') {
        const pQty = ctx.orderQty;
        const aQty = activeActualQty;
        if (pQty <= 0 && aQty <= 0) return;

        let outcome: FabricReconciliationOutcome = 'exact';
        let reason = isCuttingBasis ? 'Cut on Plan' : 'On Plan';
        if (cantDeliver && pQty > 0) {
          outcome = 'not_worked';
          reason = 'Missed / Cannot Deliver';
        } else if (pQty > 0 && aQty === 0) {
          outcome = 'not_worked';
          reason = `In ${ctx.stage || 'Progress'}`;
        } else if (aQty > pQty) {
          outcome = 'more';
          reason = `+${(aQty - pQty).toLocaleString()} pcs over plan`;
        } else if (aQty < pQty) {
          outcome = 'less';
          reason = `-${(pQty - aQty).toLocaleString()} pcs short`;
        }

        evaluations.push({
          ctx,
          plannedGarmentPcs: pQty,
          actualGarmentPcs: aQty,
          actualEventDate: activeActualDate,
          outcome,
          reason,
        });
        return;
      }

      // Specific month selected: reconcile actual usage within monthFilter (Plan kept as reference)
      const isPlannedInMonth = ctx.dueMonth === monthFilter;
      const isUsedInMonth = !cantDeliver && activeActualMonth === monthFilter && activeActualQty > 0;

      if (!isPlannedInMonth && !isUsedInMonth) return;

      if (isPlannedInMonth && isUsedInMonth) {
        const pQty = ctx.orderQty;
        const aQty = activeActualQty;
        let outcome: FabricReconciliationOutcome = 'exact';
        let reason = isCuttingBasis ? 'Cut in Month' : '100% Fulfilled in Month';
        if (aQty === 0 && pQty > 0) {
          outcome = 'not_worked';
          reason = isCuttingBasis ? `Not Cut (${ctx.stage})` : `0 FG (${ctx.stage})`;
        } else if (aQty > pQty) {
          outcome = 'more';
          reason = `+${(aQty - pQty).toLocaleString()} pcs extra`;
        } else if (aQty < pQty) {
          outcome = 'less';
          reason = `-${(pQty - aQty).toLocaleString()} pcs short`;
        }
        evaluations.push({
          ctx,
          plannedGarmentPcs: pQty,
          actualGarmentPcs: aQty,
          actualEventDate: activeActualDate,
          outcome,
          reason,
        });
      } else if (isPlannedInMonth && !isUsedInMonth) {
        const pQty = ctx.orderQty;
        if (pQty <= 0) return;
        let reason = isCuttingBasis ? `Not Cut (${ctx.stage})` : `In ${ctx.stage}`;
        if (cantDeliver) {
          reason = 'Missed / Not Worked';
        } else if (isDeliveredNextMonth(o)) {
          reason = 'Shifted Next Month';
        } else if (activeActualMonth) {
          reason = `${isCuttingBasis ? 'Cut' : 'Delivered'} ${formatMonthShort(activeActualMonth)}`;
        }
        evaluations.push({
          ctx,
          plannedGarmentPcs: pQty,
          actualGarmentPcs: 0,
          actualEventDate: null,
          outcome: 'not_worked',
          reason,
        });
      } else if (!isPlannedInMonth && isUsedInMonth) {
        const aQty = activeActualQty;
        if (aQty <= 0) return;
        const verb = isCuttingBasis ? 'Cut' : 'Delivered';
        const reason = ctx.dueMonth
          ? ctx.dueMonth < monthFilter
            ? `${verb} (Plan ${formatMonthShort(ctx.dueMonth)})`
            : `Pulled Early (Plan ${formatMonthShort(ctx.dueMonth)})`
          : `Unplanned ${verb}`;
        evaluations.push({
          ctx,
          plannedGarmentPcs: 0,
          actualGarmentPcs: aQty,
          actualEventDate: activeActualDate,
          outcome: 'unplan',
          reason,
        });
      }
    });

    return evaluations;
  }, [orderContexts, lineFilter, monthFilter, usageBasis]);

  // Aggregate by Material + Order rows + Missing BOM styles
  const aggregatedData = useMemo(() => {
    const matMap = new Map<string, AggregatedFabricRow>();
    const orderRows: ReconciledOrderRow[] = [];

    const uncoveredStyleMap = new Map<
      string,
      {
        modelName: string;
        poCount: number;
        plannedGarmentPcs: number;
        actualGarmentPcs: number;
        reason: 'no_bom' | 'no_fabric';
      }
    >();

    let coveredOrderCount = 0;
    let uncoveredOrderCount = 0;
    let coveredPlannedGarments = 0;
    let coveredActualGarments = 0;
    let totalPlannedGarmentsAll = 0;
    let totalActualGarmentsAll = 0;

    const outcomeCounts: Record<FabricReconciliationOutcome, number> = {
      more: 0,
      less: 0,
      not_worked: 0,
      unplan: 0,
      exact: 0,
    };

    scopedOrderEvaluations.forEach(ev => {
      const { ctx, plannedGarmentPcs, actualGarmentPcs, actualEventDate, outcome, reason } = ev;

      totalPlannedGarmentsAll += plannedGarmentPcs;
      totalActualGarmentsAll += actualGarmentPcs;
      outcomeCounts[outcome] += 1;

      const filteredItems = ctx.scopedItems;

      if (!ctx.hasScopedBom) {
        uncoveredOrderCount++;
        const stKey = ctx.matchedModelName.toUpperCase();
        const prev = uncoveredStyleMap.get(stKey);
        if (prev) {
          prev.poCount += 1;
          prev.plannedGarmentPcs += plannedGarmentPcs;
          prev.actualGarmentPcs += actualGarmentPcs;
        } else {
          uncoveredStyleMap.set(stKey, {
            modelName: ctx.matchedModelName,
            poCount: 1,
            plannedGarmentPcs,
            actualGarmentPcs,
            reason: ctx.hasBom ? 'no_fabric' : 'no_bom',
          });
        }
      } else {
        coveredOrderCount++;
        coveredPlannedGarments += plannedGarmentPcs;
        coveredActualGarments += actualGarmentPcs;
      }

      // Per-order lines
      let orderPlannedCost = 0;
      let orderActualCost = 0;
      const orderLines: ReconciledOrderRow['lines'] = [];

      filteredItems.forEach(item => {
        const plannedMatQty = roundQty(item.consumption * plannedGarmentPcs);
        const actualMatQty = roundQty(item.consumption * actualGarmentPcs);
        const varianceMatQty = Math.round((actualMatQty - plannedMatQty) * 100) / 100;

        const plannedCost = Math.round(plannedMatQty * item.unitPrice);
        const actualCost = Math.round(actualMatQty * item.unitPrice);
        const varianceCost = actualCost - plannedCost;

        orderPlannedCost += plannedCost;
        orderActualCost += actualCost;

        orderLines.push({
          key: item.key,
          category: item.category,
          name: item.name,
          itemCode: item.itemCode,
          specification: item.specification,
          supplier: item.supplier,
          unit: item.unit,
          unitPrice: item.unitPrice,
          consumptionPerPc: item.consumption,
          plannedQty: plannedMatQty,
          actualQty: actualMatQty,
          varianceQty: varianceMatQty,
          plannedCost,
          actualCost,
          varianceCost,
        });

        // Update Material Aggregation Map
        const contrib: MaterialOrderContribution = {
          orderId: ctx.order.id,
          orderNumber: ctx.orderNumber,
          styleCode: ctx.matchedModelName,
          color: ctx.color,
          customer: ctx.customer,
          line: ctx.line,
          stage: ctx.stage,
          dueDate: ctx.dueDate,
          actualDeliveryDate: actualEventDate,
          consumptionPerPc: item.consumption,
          plannedGarmentPcs,
          actualGarmentPcs,
          plannedMaterialQty: plannedMatQty,
          actualMaterialQty: actualMatQty,
          varianceMaterialQty: varianceMatQty,
          plannedCost,
          actualCost,
          varianceCost,
          outcome,
          reason,
        };

        const existingMat = matMap.get(item.key);
        if (existingMat) {
          existingMat.plannedGarmentPcs += plannedGarmentPcs;
          existingMat.actualGarmentPcs += actualGarmentPcs;
          existingMat.plannedQty = roundQty(existingMat.plannedQty + plannedMatQty);
          existingMat.actualQty = roundQty(existingMat.actualQty + actualMatQty);
          existingMat.varianceQty =
            Math.round((existingMat.actualQty - existingMat.plannedQty) * 100) / 100;
          existingMat.plannedCost += plannedCost;
          existingMat.actualCost += actualCost;
          existingMat.varianceCost = existingMat.actualCost - existingMat.plannedCost;
          existingMat.poCount += 1;
          if (!existingMat.styleNames.includes(ctx.matchedModelName)) {
            existingMat.styleNames.push(ctx.matchedModelName);
          }
          existingMat.contributions.push(contrib);
          const denomQty = existingMat.actualQty > 0 ? existingMat.actualQty : existingMat.plannedQty;
          const denomCost = existingMat.actualCost > 0 ? existingMat.actualCost : existingMat.plannedCost;
          if (denomQty > 0 && denomCost > 0) {
            existingMat.unitPrice = Math.round(denomCost / denomQty);
          }
          existingMat.fulfillmentPct =
            existingMat.plannedQty > 0
              ? Math.round((existingMat.actualQty / existingMat.plannedQty) * 100)
              : existingMat.actualQty > 0
              ? 100
              : 0;
        } else {
          matMap.set(item.key, {
            key: item.key,
            category: item.category,
            itemCode: item.itemCode,
            name: item.name,
            specification: item.specification,
            supplier: item.supplier,
            unit: item.unit,
            unitPrice: item.unitPrice,
            styleNames: [ctx.matchedModelName],
            poCount: 1,
            plannedGarmentPcs,
            actualGarmentPcs,
            plannedQty: plannedMatQty,
            actualQty: actualMatQty,
            varianceQty: varianceMatQty,
            plannedCost,
            actualCost,
            varianceCost,
            fulfillmentPct:
              plannedMatQty > 0
                ? Math.round((actualMatQty / plannedMatQty) * 100)
                : actualMatQty > 0
                ? 100
                : 0,
            contributions: [contrib],
          });
        }
      });

      const orderUnitSummaries = buildUnitTotals(
        orderLines.map(l => ({
          unit: l.unit,
          plannedQty: l.plannedQty,
          actualQty: l.actualQty,
          varianceQty: l.varianceQty,
        }))
      );
      const primaryOrderUnit = orderUnitSummaries[0];

      orderRows.push({
        orderId: ctx.order.id,
        orderNumber: ctx.orderNumber,
        styleCode: ctx.styleCode,
        matchedModelName: ctx.matchedModelName,
        color: ctx.color,
        customer: ctx.customer,
        line: ctx.line,
        stage: ctx.stage,
        fgPlanDate: ctx.dueDate,
        actualDeliveryDate: actualEventDate || '',
        plannedGarmentPcs,
        actualGarmentPcs,
        outcome,
        reason,
        hasBom: ctx.hasBom,
        hasScopedBom: ctx.hasScopedBom,
        unitSummaries: orderUnitSummaries,
        primaryUnit: primaryOrderUnit?.unit || '-',
        primaryPlannedQty: primaryOrderUnit?.plannedQty || 0,
        primaryActualQty: primaryOrderUnit?.actualQty || 0,
        primaryVarianceQty: primaryOrderUnit?.varianceQty || 0,
        plannedCost: orderPlannedCost,
        actualCost: orderActualCost,
        varianceCost: orderActualCost - orderPlannedCost,
        lines: orderLines,
      });
    });

    const materialRows = Array.from(matMap.values()).map(mat => ({
      ...mat,
      styleNames: [...mat.styleNames].sort((a, b) => a.localeCompare(b)),
      contributions: [...mat.contributions].sort(
        (a, b) =>
          b.actualMaterialQty - a.actualMaterialQty ||
          b.plannedMaterialQty - a.plannedMaterialQty
      ),
    }));

    const uncoveredStyles = Array.from(uncoveredStyleMap.values()).sort(
      (a, b) =>
        b.actualGarmentPcs - a.actualGarmentPcs ||
        b.plannedGarmentPcs - a.plannedGarmentPcs
    );

    const totalOrders = coveredOrderCount + uncoveredOrderCount;
    const totalGarmentsAll = Math.max(totalPlannedGarmentsAll, totalActualGarmentsAll);
    const coveredGarmentsMax = Math.max(coveredPlannedGarments, coveredActualGarments);
    const coveragePct =
      totalOrders > 0
        ? Math.round((coveredOrderCount / totalOrders) * 100)
        : totalGarmentsAll > 0
        ? Math.round((coveredGarmentsMax / totalGarmentsAll) * 100)
        : 0;

    return {
      materialRows,
      orderRows,
      uncoveredStyles,
      coveredOrderCount,
      uncoveredOrderCount,
      coveredPlannedGarments,
      coveredActualGarments,
      totalOrders,
      coveragePct,
      outcomeCounts,
    };
  }, [scopedOrderEvaluations]);

  const hasAnyActualUsage = useMemo(
    () => aggregatedData.materialRows.some(r => r.actualQty > 0),
    [aggregatedData.materialRows]
  );

  const planOnlyMaterialCount = useMemo(
    () => aggregatedData.materialRows.filter(r => r.actualQty <= 0).length,
    [aggregatedData.materialRows]
  );

  const matchingUncoveredStyles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return aggregatedData.uncoveredStyles.filter(st =>
      st.modelName.toLowerCase().includes(q)
    );
  }, [aggregatedData.uncoveredStyles, searchQuery]);

  // Filtered & Sorted Material Rows (used by 'by_material')
  const visibleMaterialRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = aggregatedData.materialRows.filter(row => {
      if (!q && !showPlanOnlyMaterials && hasAnyActualUsage && row.actualQty <= 0) {
        return false;
      }
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        (row.itemCode || '').toLowerCase().includes(q) ||
        (row.specification || '').toLowerCase().includes(q) ||
        (row.supplier || '').toLowerCase().includes(q) ||
        getBOMCategoryMeta(row.category, row.name).label.toLowerCase().includes(q) ||
        row.styleNames.some(s => s.toLowerCase().includes(q)) ||
        row.contributions.some(c => c.orderNumber.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortColumn === 'default') {
        return (
          b.actualQty - a.actualQty ||
          b.actualCost - a.actualCost ||
          b.plannedQty - a.plannedQty ||
          a.name.localeCompare(b.name)
        );
      }
      let cmp = 0;
      if (sortColumn === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortColumn === 'styles') cmp = a.styleNames.length - b.styleNames.length;
      else if (sortColumn === 'garmentQty') cmp = a.actualGarmentPcs - b.actualGarmentPcs;
      else if (sortColumn === 'plannedQty') cmp = a.plannedQty - b.plannedQty;
      else if (sortColumn === 'actualQty') cmp = a.actualQty - b.actualQty;
      else if (sortColumn === 'varianceQty') cmp = a.varianceQty - b.varianceQty;
      else if (sortColumn === 'unitPrice') cmp = a.unitPrice - b.unitPrice;
      else if (sortColumn === 'cost') {
        cmp = a.actualCost - b.actualCost || a.plannedCost - b.plannedCost;
      }
      if (cmp === 0) cmp = a.name.localeCompare(b.name);
      return sortDirection === 'asc' ? cmp : -cmp;
    });
  }, [
    aggregatedData.materialRows,
    searchQuery,
    showPlanOnlyMaterials,
    hasAnyActualUsage,
    sortColumn,
    sortDirection,
  ]);

  // Filtered & Sorted Order Rows (used by 'by_order')
  const visibleOrderRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = aggregatedData.orderRows.filter(row => {
      if (outcomeFilter === 'missing_bom') {
        if (row.hasScopedBom) return false;
      } else if (outcomeFilter !== 'all') {
        if (row.outcome !== outcomeFilter) return false;
      }
      if (!q) return true;
      return (
        row.orderNumber.toLowerCase().includes(q) ||
        row.styleCode.toLowerCase().includes(q) ||
        row.matchedModelName.toLowerCase().includes(q) ||
        row.color.toLowerCase().includes(q) ||
        row.customer.toLowerCase().includes(q) ||
        row.lines.some(
          l =>
            l.name.toLowerCase().includes(q) ||
            (l.supplier || '').toLowerCase().includes(q) ||
            (l.specification || '').toLowerCase().includes(q)
        )
      );
    });

    const OUTCOME_PRIO: Record<FabricReconciliationOutcome, number> = {
      exact: 1,
      more: 2,
      less: 3,
      unplan: 4,
      not_worked: 5,
    };

    return [...list].sort((a, b) => {
      if (sortColumn === 'default') {
        const hasActA = a.actualGarmentPcs > 0 ? 0 : 1;
        const hasActB = b.actualGarmentPcs > 0 ? 0 : 1;
        if (hasActA !== hasActB) return hasActA - hasActB;
        const lCmp = a.line.localeCompare(b.line, undefined, { numeric: true });
        if (lCmp !== 0) return lCmp;
        const dA = a.actualDeliveryDate || a.fgPlanDate || '9999-99-99';
        const dB = b.actualDeliveryDate || b.fgPlanDate || '9999-99-99';
        return dA.localeCompare(dB) || a.orderNumber.localeCompare(b.orderNumber);
      }
      let cmp = 0;
      if (sortColumn === 'name') cmp = a.orderNumber.localeCompare(b.orderNumber);
      else if (sortColumn === 'styles') cmp = a.styleCode.localeCompare(b.styleCode);
      else if (sortColumn === 'garmentQty') cmp = a.actualGarmentPcs - b.actualGarmentPcs;
      else if (sortColumn === 'plannedQty') cmp = a.primaryPlannedQty - b.primaryPlannedQty;
      else if (sortColumn === 'actualQty') cmp = a.primaryActualQty - b.primaryActualQty;
      else if (sortColumn === 'varianceQty') cmp = a.primaryVarianceQty - b.primaryVarianceQty;
      else if (sortColumn === 'cost') {
        cmp = a.actualCost - b.actualCost || a.plannedCost - b.plannedCost;
      } else if (sortColumn === 'outcome') {
        cmp = OUTCOME_PRIO[a.outcome] - OUTCOME_PRIO[b.outcome];
      }
      if (cmp === 0) cmp = a.orderNumber.localeCompare(b.orderNumber);
      return sortDirection === 'asc' ? cmp : -cmp;
    });
  }, [
    aggregatedData.orderRows,
    outcomeFilter,
    searchQuery,
    sortColumn,
    sortDirection,
  ]);

  // Summary Totals for visible Material rows (grouped by unit)
  const visibleMaterialTotals = useMemo(() => {
    const unitTotals = buildUnitTotals(
      visibleMaterialRows.map(r => ({
        unit: r.unit,
        plannedQty: r.plannedQty,
        actualQty: r.actualQty,
        varianceQty: r.varianceQty,
      }))
    );
    const plannedCost = visibleMaterialRows.reduce((s, r) => s + r.plannedCost, 0);
    const actualCost = visibleMaterialRows.reduce((s, r) => s + r.actualCost, 0);
    return {
      unitTotals,
      plannedCost,
      actualCost,
      varianceCost: actualCost - plannedCost,
    };
  }, [visibleMaterialRows]);

  // Monthly Trend Engine (Submenu 4: Month-over-Month Fabric Usage & Spend)
  const availableYearsForTrend = useMemo(() => {
    const set = new Set<string>();
    availableMonths.forEach(m => set.add(m.substring(0, 4)));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [availableMonths]);

  const monthlyTrendData = useMemo(() => {
    const scopedMonths = (
      trendYearFilter === 'All'
        ? availableMonths
        : availableMonths.filter(m => m.startsWith(trendYearFilter))
    ).slice(-12);

    const monthColumns = scopedMonths.map(m => ({
      monthId: m,
      shortLabel: formatMonthShort(m),
      label: formatMonthLong(m),
    }));

    const monthAggMap = new Map<
      string,
      {
        garmentPcs: number;
        totalCost: number;
        unitTotals: Map<string, number>;
      }
    >();
    monthColumns.forEach(mc => {
      monthAggMap.set(mc.monthId, {
        garmentPcs: 0,
        totalCost: 0,
        unitTotals: new Map<string, number>(),
      });
    });

    interface TrendMaterialAcc {
      key: string;
      category: string;
      name: string;
      itemCode?: string;
      specification?: string;
      supplier?: string;
      unit: string;
      unitPrice: number;
      monthQty: Record<string, number>;
      monthCost: Record<string, number>;
      totalQty: number;
      totalCost: number;
      styleSet: Set<string>;
    }

    const matTrendMap = new Map<string, TrendMaterialAcc>();

    orderContexts.forEach(ctx => {
      if (lineFilter !== 'All' && ctx.line !== lineFilter) return;
      const targetMonth =
        trendBasis === 'actual'
          ? ctx.actualDeliveryMonth
          : trendBasis === 'cutting'
          ? ctx.actualCuttingMonth
          : ctx.dueMonth;
      if (!targetMonth || !monthAggMap.has(targetMonth)) return;

      const cantDeliver = isOrderTrulyCantDeliver(ctx.order);
      const garmentPcs =
        trendBasis === 'actual'
          ? cantDeliver
            ? 0
            : ctx.actualFgQty
          : trendBasis === 'cutting'
          ? cantDeliver
            ? 0
            : ctx.actualCutQty
          : ctx.orderQty;
      if (garmentPcs <= 0) return;

      const mBucket = monthAggMap.get(targetMonth)!;
      mBucket.garmentPcs += garmentPcs;

      const items = ctx.scopedItems;

      items.forEach(it => {
        const qty = roundQty(it.consumption * garmentPcs);
        const cost = Math.round(qty * it.unitPrice);
        mBucket.totalCost += cost;
        mBucket.unitTotals.set(it.unit, roundQty((mBucket.unitTotals.get(it.unit) || 0) + qty));

        let acc = matTrendMap.get(it.key);
        if (!acc) {
          acc = {
            key: it.key,
            category: it.category,
            name: it.name,
            itemCode: it.itemCode,
            specification: it.specification,
            supplier: it.supplier,
            unit: it.unit,
            unitPrice: it.unitPrice,
            monthQty: {},
            monthCost: {},
            totalQty: 0,
            totalCost: 0,
            styleSet: new Set<string>(),
          };
          matTrendMap.set(it.key, acc);
        }
        acc.monthQty[targetMonth] = roundQty((acc.monthQty[targetMonth] || 0) + qty);
        acc.monthCost[targetMonth] = (acc.monthCost[targetMonth] || 0) + cost;
        acc.totalQty = roundQty(acc.totalQty + qty);
        acc.totalCost += cost;
        acc.styleSet.add(ctx.matchedModelName);
      });
    });

    const q = searchQuery.trim().toLowerCase();
    const rows = Array.from(matTrendMap.values())
      .filter(r => {
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          (r.itemCode || '').toLowerCase().includes(q) ||
          (r.specification || '').toLowerCase().includes(q) ||
          (r.supplier || '').toLowerCase().includes(q) ||
          Array.from(r.styleSet).some(s => s.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.totalQty - a.totalQty || b.totalCost - a.totalCost);

    // Primary unit across trend for clean bar chart scale
    const unitSumMap = new Map<string, number>();
    rows.forEach(r => unitSumMap.set(r.unit, roundQty((unitSumMap.get(r.unit) || 0) + r.totalQty)));
    const dominantUnit =
      Array.from(unitSumMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'meter';

    const monthlySummaries = monthColumns.map(mc => {
      const bucket = monthAggMap.get(mc.monthId)!;
      const unitsArr = Array.from(bucket.unitTotals.entries())
        .map(([unit, qty]) => ({ unit, qty }))
        .sort((a, b) => b.qty - a.qty);
      const dominantQty = bucket.unitTotals.get(dominantUnit) || unitsArr[0]?.qty || 0;
      return {
        ...mc,
        garmentPcs: bucket.garmentPcs,
        totalCost: bucket.totalCost,
        dominantQty,
        units: unitsArr,
      };
    });

    const peakMonth = [...monthlySummaries].sort((a, b) => b.dominantQty - a.dominantQty)[0];
    const totalSpend = monthlySummaries.reduce((s, m) => s + m.totalCost, 0);
    const activeMonthCount = monthlySummaries.filter(m => m.dominantQty > 0).length;
    const totalDominantQty = monthlySummaries.reduce((s, m) => s + m.dominantQty, 0);

    return {
      monthColumns,
      rows,
      monthlySummaries,
      dominantUnit,
      peakMonth,
      totalSpend,
      totalDominantQty,
      avgDominantQty: activeMonthCount > 0 ? roundQty(totalDominantQty / activeMonthCount) : 0,
    };
  }, [orderContexts, availableMonths, trendYearFilter, lineFilter, trendBasis, searchQuery]);

  const handleSort = (col: SortColumn) => {
    if (sortColumn === col) {
      if (sortDirection === 'desc') {
        setSortDirection('asc');
      } else {
        setSortColumn('default');
        setSortDirection('desc');
      }
    } else {
      setSortColumn(col);
      setSortDirection(col === 'name' || col === 'styles' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (col: SortColumn) => {
    if (sortColumn !== col) return <ArrowUpDown size={11} className="text-slate-300 shrink-0" />;
    return sortDirection === 'asc' ? (
      <ArrowUp size={11} className="text-indigo-600 shrink-0" />
    ) : (
      <ArrowDown size={11} className="text-indigo-600 shrink-0" />
    );
  };

  const toggleExpand = (key: string) => {
    setExpandedKeys(prev => ({ ...prev, [key]: !prev[key] }));
  };

  // Outcome badge styling (semantic palette)
  const getOutcomeBadge = (outcome: FabricReconciliationOutcome) => {
    if (outcome === 'more') {
      return {
        label: 'Came More',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    }
    if (outcome === 'less') {
      return {
        label: 'Came Less',
        className: 'bg-amber-50 text-amber-700 border-amber-200',
      };
    }
    if (outcome === 'not_worked') {
      return {
        label: 'Not Worked',
        className: 'bg-rose-50 text-rose-700 border-rose-200',
      };
    }
    if (outcome === 'unplan') {
      return {
        label: 'Unplan',
        className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      };
    }
    return {
      label: 'Exact Match',
      className: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  };

  // Export Handlers (Excel / JPG / PDF)
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const todayStr = new Date().toISOString().split('T')[0];
    const periodTag = monthFilter === 'All' ? 'All_Months' : monthFilter;

    if (activeSubmenu === 'monthly_trend') {
      const rows = monthlyTrendData.rows.map((r, idx) => {
        const base: Record<string, string | number> = {
          No: idx + 1,
          Category: getBOMCategoryMeta(r.category, r.name).label,
          Code: r.itemCode || '',
          'Material Name': r.name,
          Specification: r.specification || '',
          Supplier: r.supplier || '',
          Unit: r.unit,
          'Unit Price (IDR)': r.unitPrice,
        };
        monthlyTrendData.monthColumns.forEach(mc => {
          base[mc.shortLabel] = r.monthQty[mc.monthId] || 0;
        });
        base['Total Qty'] = r.totalQty;
        base['Total Est. Spend (IDR)'] = r.totalCost;
        return base;
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Monthly_Fabric_Trend');
      XLSX.writeFile(wb, `ISA_Fabric_Monthly_Trend_${todayStr}.xlsx`);
      return;
    }

    if (activeSubmenu === 'by_order') {
      const orderSheetRows = visibleOrderRows.map((o, idx) => ({
        No: idx + 1,
        'Order ID (PO #)': o.orderNumber,
        Style: o.styleCode,
        Color: o.color || '-',
        Customer: o.customer,
        Line: o.line,
        Stage: o.stage,
        [usageBasis === 'cutting' ? 'Cutting Date' : 'Actual Deliv Date']: o.actualDeliveryDate || '-',
        'FG Plan Date': o.fgPlanDate || '-',
        [`${usedShortTag} Garments (pcs)`]: o.actualGarmentPcs,
        'Planned Garments (pcs)': o.plannedGarmentPcs,
        'Fabric(s)': o.lines.map(l => `${l.name} (${l.consumptionPerPc} ${l.unit}/pc)`).join('; ') || 'Missing BOM',
        [`${usedMetricLabel} (Primary)`]: o.primaryActualQty,
        'Planned Fabric (Primary)': o.primaryPlannedQty,
        'Variance Fabric': o.primaryVarianceQty,
        Unit: o.primaryUnit,
        [`${usedShortTag} Cost (IDR)`]: o.actualCost,
        'Planned Cost (IDR)': o.plannedCost,
        'Variance Cost (IDR)': o.varianceCost,
        Outcome: getOutcomeBadge(o.outcome).label,
        Note: o.reason,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(orderSheetRows), 'By_Order_Fabric');
      XLSX.writeFile(wb, `ISA_Fabric_Usage_By_Order_${periodTag}_${todayStr}.xlsx`);
      return;
    }

    // Default: Material summary + PO breakdown
    const summaryRows = visibleMaterialRows.map((m, idx) => ({
      No: idx + 1,
      Category: getBOMCategoryMeta(m.category, m.name).label,
      Code: m.itemCode || '',
      'Material Name': m.name,
      Specification: m.specification || '',
      Supplier: m.supplier || '',
      'Styles Count': m.styleNames.length,
      'PO Count': m.poCount,
      [`${usedShortTag} Garments (pcs)`]: m.actualGarmentPcs,
      'Planned Garments (pcs)': m.plannedGarmentPcs,
      [usedMetricLabel]: m.actualQty,
      'Planned Fabric': m.plannedQty,
      'Variance (Act - Plan)': m.varianceQty,
      Unit: m.unit,
      'Unit Price (IDR)': m.unitPrice,
      [`${usedShortTag} Cost (IDR)`]: m.actualCost,
      'Planned Cost (IDR)': m.plannedCost,
      'Variance Cost (IDR)': m.varianceCost,
      Styles: m.styleNames.join(', '),
    }));

    const detailRows: Record<string, string | number>[] = [];
    visibleMaterialRows.forEach(m => {
      m.contributions.forEach(c => {
        detailRows.push({
          'Material Name': m.name,
          Unit: m.unit,
          'Order ID (PO #)': c.orderNumber,
          Style: c.styleCode,
          Color: c.color || '-',
          Line: c.line,
          Stage: c.stage,
          'Cons. / Pc': c.consumptionPerPc,
          [`Actual ${usedShortTag} (pcs)`]: c.actualGarmentPcs,
          'Planned Garments': c.plannedGarmentPcs,
          [usedMetricLabel]: c.actualMaterialQty,
          'Planned Fabric': c.plannedMaterialQty,
          'Variance Fabric': c.varianceMaterialQty,
          [`${usedShortTag} Cost (IDR)`]: c.actualCost,
          'Planned Cost (IDR)': c.plannedCost,
          Outcome: getOutcomeBadge(c.outcome).label,
        });
      });
    });

    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Fabric_Summary');
    if (detailRows.length > 0) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), 'PO_Breakdown');
    }
    XLSX.writeFile(wb, `ISA_Fabric_Usage_${periodTag}_${todayStr}.xlsx`);
  };

  const handleExportImage = async (format: 'JPG' | 'PDF') => {
    if (!reportRef.current) return;
    setIsExporting(true);
    setExportType(format);
    try {
      await new Promise(resolve => setTimeout(resolve, 250));
      const el = reportRef.current;
      const w = Math.max(el.scrollWidth, el.offsetWidth);
      const h = Math.max(el.scrollHeight, el.offsetHeight);

      if (format === 'JPG') {
        const dataUrl = await toJpeg(el, {
          quality: 0.96,
          pixelRatio: 2,
          backgroundColor: '#ffffff',
          width: w,
          height: h,
          style: { width: `${w}px`, height: `${h}px`, maxWidth: 'none', boxShadow: 'none' },
        });
        const a = document.createElement('a');
        a.download = `fabric_usage_report_${monthFilter || 'all'}.jpg`;
        a.href = dataUrl;
        a.click();
      } else {
        const dataUrl = await toPng(el, {
          pixelRatio: 2,
          backgroundColor: '#ffffff',
          width: w,
          height: h,
          style: { width: `${w}px`, height: `${h}px`, maxWidth: 'none', boxShadow: 'none' },
        });
        const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        const pdfW = 297;
        const pdfH = (h * pdfW) / w;
        pdf.addImage(dataUrl, 'PNG', 0, 0, pdfW, pdfH, undefined, 'FAST');
        pdf.save(`fabric_usage_report_${monthFilter || 'all'}.pdf`);
      }
    } catch (err) {
      console.error('Error exporting Fabric Usage Report:', err);
    } finally {
      setIsExporting(false);
      setExportType(null);
    }
  };

  if (!isOpen && !isEmbedded) return null;

  const periodHeading =
    activeSubmenu === 'monthly_trend'
      ? trendYearFilter === 'All'
        ? 'Multi-Month Historical Trend'
        : `FY ${trendYearFilter} Monthly Trend`
      : formatMonthLong(monthFilter);

  const scopeLabel =
    categoryScope === 'fabric'
      ? 'Main Fabric'
      : categoryScope === 'fabric_lining'
      ? 'Fabric & Lining'
      : 'All BOM Materials';

  const activeFilterCount =
    (lineFilter !== 'All' ? 1 : 0) +
    (buyerFilter !== ALL_BUYERS_VALUE ? 1 : 0) +
    (categoryScope !== 'fabric' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0) +
    (outcomeFilter !== 'all' ? 1 : 0) +
    (activeSubmenu !== 'monthly_trend' && (usageBasis !== 'fg' || showPlanOnlyMaterials) ? 1 : 0) +
    (activeSubmenu === 'monthly_trend' && (trendYearFilter !== 'All' || trendBasis !== 'actual') ? 1 : 0);

  const usedMetricLabel = usageBasis === 'cutting' ? 'Cut Used' : 'FG Used';
  const usedShortTag = usageBasis === 'cutting' ? 'Cut' : 'FG';
  const usedBasisLabel = usageBasis === 'cutting' ? 'Cutting Date (BOM × Cut Pcs)' : 'FG Delivery Date (BOM × FG Pcs)';

  const { outcomeCounts } = aggregatedData;

  return (
    <div
      className={
        isEmbedded
          ? 'w-full space-y-3 font-sans antialiased text-slate-800'
          : 'fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs overflow-y-auto p-3 sm:p-5 font-sans antialiased text-slate-800'
      }
    >
      <div className={isEmbedded ? 'w-full space-y-3' : 'max-w-[1600px] mx-auto space-y-3'}>
        {/* Unified Top Navigation & Compact Filter Strip */}
        <div className="bg-white rounded-2xl border border-slate-200 px-3.5 py-2.5 space-y-2.5">
          {/* Row 1: 3 Submenus + Exports */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'by_material', label: 'Fabric Summary', icon: ScrollText, count: visibleMaterialRows.length },
                  { id: 'by_order', label: 'By Order', icon: Hash, count: visibleOrderRows.length },
                  { id: 'monthly_trend', label: 'Monthly Trend', icon: TrendingUp, count: monthlyTrendData.monthColumns.length },
                ] as const
              ).map(tab => {
                const Icon = tab.icon;
                const isActive = activeSubmenu === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectSubmenu(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Icon size={13} className={isActive ? 'text-indigo-600' : 'text-slate-400'} />
                    <span>{tab.label}</span>
                    <span
                      className={`font-sans tabular-nums text-[10px] px-1.5 py-0.5 rounded-md ${
                        isActive ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Download size={12} />
                <span>Export Excel</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportImage('PDF')}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <FileText size={12} />
                <span>{exportType === 'PDF' ? 'Exporting...' : 'Flat PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportImage('JPG')}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <ImageIcon size={12} />
                <span>{exportType === 'JPG' ? 'Exporting...' : 'Image JPG'}</span>
              </button>
              {!isEmbedded && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                  aria-label="Close report"
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Single Slim Inline Filter Strip */}
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
            {activeSubmenu === 'monthly_trend' ? (
              <>
                <select
                  value={trendYearFilter}
                  onChange={e => setTrendYearFilter(e.target.value)}
                  aria-label="Trend Year"
                  className="text-xs font-bold rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 outline-hidden hover:border-slate-300 focus:border-indigo-500 cursor-pointer"
                >
                  <option value="All">Last 12 Months</option>
                  {availableYearsForTrend.map(yr => (
                    <option key={yr} value={yr}>
                      Year {yr}
                    </option>
                  ))}
                </select>
                <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setTrendBasis('actual')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      trendBasis === 'actual'
                        ? 'bg-white text-emerald-700 shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    FG Deliv
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrendBasis('cutting')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      trendBasis === 'cutting'
                        ? 'bg-white text-indigo-700 shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Cutting
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrendBasis('planned')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      trendBasis === 'planned'
                        ? 'bg-white text-slate-900 shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Plan
                  </button>
                </div>
              </>
            ) : (
              <>
                <YearMonthPicker
                  value={monthFilter}
                  onChange={val => setMonthFilter(val)}
                  availableMonths={availableMonths}
                  variant="dropdown"
                />
                <div
                  className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200"
                  title="Choose whether monthly fabric usage is measured by Finish Good Delivery date or Cutting start date"
                >
                  <button
                    type="button"
                    onClick={() => setUsageBasis('fg')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                      usageBasis === 'fg'
                        ? 'bg-white text-emerald-700 shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    FG Deliv
                  </button>
                  <button
                    type="button"
                    onClick={() => setUsageBasis('cutting')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                      usageBasis === 'cutting'
                        ? 'bg-white text-indigo-700 shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Cutting
                  </button>
                </div>
              </>
            )}

            <select
              value={categoryScope}
              onChange={e => {
                setCategoryScope(e.target.value as FabricCategoryScope);
                setExpandedKeys({});
              }}
              aria-label="Material Scope"
              className="text-xs font-bold rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 outline-hidden hover:border-slate-300 focus:border-indigo-500 cursor-pointer"
            >
              <option value="fabric">Main Fabric</option>
              <option value="fabric_lining">Fabric &amp; Lining</option>
              <option value="all">All BOM Materials</option>
            </select>

            <select
              value={lineFilter}
              onChange={e => setLineFilter(e.target.value)}
              aria-label="Production Line"
              className="text-xs font-bold rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 outline-hidden hover:border-slate-300 focus:border-indigo-500 cursor-pointer"
            >
              <option value="All">All Lines</option>
              {availableLines.map(l => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>

            <select
              value={buyerFilter}
              onChange={e => setBuyerFilter(e.target.value)}
              aria-label="Buyer Filter"
              title="Filter by buyer"
              className={`text-xs font-bold rounded-xl border px-2.5 py-1.5 outline-hidden cursor-pointer max-w-[155px] ${
                buyerFilter !== ALL_BUYERS_VALUE
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                  : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 focus:border-indigo-500'
              }`}
            >
              <option value={ALL_BUYERS_VALUE}>All Buyers</option>
              {buyerOptions.buyers.map(b => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
              {buyerOptions.includeNoBuyer && <option value={NO_BUYER_VALUE}>(No Buyer)</option>}
            </select>

            {activeSubmenu === 'by_order' && (
              <select
                value={outcomeFilter}
                onChange={e => setOutcomeFilter(e.target.value as FabricOutcomeFilter)}
                aria-label="Order Status Filter"
                className="text-xs font-bold rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 outline-hidden hover:border-slate-300 focus:border-indigo-500 cursor-pointer"
              >
                <option value="all">All Status ({aggregatedData.orderRows.length})</option>
                <option value="more">Came More ({outcomeCounts.more})</option>
                <option value="less">Came Less ({outcomeCounts.less})</option>
                <option value="not_worked">Not Worked ({outcomeCounts.not_worked})</option>
                <option value="unplan">Unplan ({outcomeCounts.unplan})</option>
                <option value="exact">Exact Match ({outcomeCounts.exact})</option>
                {aggregatedData.uncoveredOrderCount > 0 && (
                  <option value="missing_bom">Missing BOM ({aggregatedData.uncoveredOrderCount})</option>
                )}
              </select>
            )}

            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search fabric, style, PO, supplier..."
                className="w-full pl-8 pr-7 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl outline-hidden focus:bg-white focus:border-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetLocalFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw size={12} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Full-Width Printable Report Surface */}
        <div
          ref={reportRef}
          className="w-full bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5"
        >
          {/* Report Sheet Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2.5">
              <img
                src={farrasiLogo}
                alt="Company Logo"
                className="w-9 h-9 rounded-xl object-contain border border-slate-200 bg-white p-1 shrink-0"
              />
              <div>
                <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
                  {activeSubmenu === 'by_material'
                    ? `Fabric Usage Summary (${periodHeading})`
                    : activeSubmenu === 'by_order'
                    ? `Order-Level Fabric Audit (${periodHeading})`
                    : `Monthly Fabric Trend (${periodHeading})`}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {activeBoardName} · {scopeLabel} ·{' '}
                  {lineFilter === 'All' ? 'All Production Lines' : lineFilter} ·{' '}
                  {activeSubmenu === 'monthly_trend'
                    ? trendBasis === 'actual'
                      ? 'FG Delivery Date (BOM × FG Pcs)'
                      : trendBasis === 'cutting'
                      ? 'Cutting Date (BOM × Cut Pcs)'
                      : 'PO Plan Date'
                    : usedBasisLabel}
                </p>
              </div>
            </div>

            <div className="text-right font-sans tabular-nums text-[11px] text-slate-500 shrink-0">
              <div className="font-bold text-slate-800">
                BOM Coverage: {aggregatedData.coveragePct}%
              </div>
              <div>
                {aggregatedData.coveredOrderCount}/{aggregatedData.totalOrders} POs mapped
              </div>
            </div>
          </div>

          {/* ============================================================== */}
          {/* KPI STRIPS PER SUBMENU                                         */}
          {/* ============================================================== */}
          {activeSubmenu === 'monthly_trend' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
                  <div className="rounded-2xl border border-slate-200 bg-white p-3">
                    <span className="text-[11px] font-semibold text-slate-500">
                      Total Volume ({formatShortUnit(monthlyTrendData.dominantUnit)})
                    </span>
                    <div className="mt-1 text-xl font-black font-sans tabular-nums text-slate-900 whitespace-nowrap">
                      {formatMaterialQty(monthlyTrendData.totalDominantQty)}{' '}
                      <span className="text-xs font-sans font-semibold text-slate-500">
                        {formatShortUnit(monthlyTrendData.dominantUnit)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] font-sans tabular-nums text-slate-500 whitespace-nowrap">
                      {monthlyTrendData.monthColumns.length} mos ·{' '}
                      {trendBasis === 'actual'
                        ? 'FG Delivered'
                        : trendBasis === 'cutting'
                        ? 'Cutting Started'
                        : 'Order Plan'}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-3">
                    <span className="text-[11px] font-semibold text-slate-500">
                      Monthly Avg ({formatShortUnit(monthlyTrendData.dominantUnit)})
                    </span>
                    <div className="mt-1 text-xl font-black font-sans tabular-nums text-indigo-700 whitespace-nowrap">
                      {formatMaterialQty(monthlyTrendData.avgDominantQty)}{' '}
                      <span className="text-xs font-sans font-semibold text-slate-500">
                        {formatShortUnit(monthlyTrendData.dominantUnit)}/mo
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] font-sans tabular-nums text-slate-500 whitespace-nowrap">
                      {monthlyTrendData.rows.length} materials tracked
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-3">
                    <span className="text-[11px] font-semibold text-slate-500">Peak Month</span>
                    <div className="mt-1 text-xl font-black font-sans tabular-nums text-emerald-700 whitespace-nowrap">
                      {monthlyTrendData.peakMonth
                        ? `${formatMaterialQty(monthlyTrendData.peakMonth.dominantQty)} ${formatShortUnit(monthlyTrendData.dominantUnit)}`
                        : '-'}
                    </div>
                    <div className="mt-0.5 text-[10px] font-sans tabular-nums text-slate-500 whitespace-nowrap truncate">
                      {monthlyTrendData.peakMonth
                        ? `${monthlyTrendData.peakMonth.shortLabel} · ${monthlyTrendData.peakMonth.garmentPcs.toLocaleString()} pcs`
                        : 'No volume'}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-3">
                    <span className="text-[11px] font-semibold text-slate-500">Total Spend</span>
                    <div className="mt-1 text-xl font-black font-sans tabular-nums text-slate-900 whitespace-nowrap">
                      {formatCompactIdr(monthlyTrendData.totalSpend)}
                    </div>
                    <div className="mt-0.5 text-[10px] font-sans tabular-nums text-slate-500 whitespace-nowrap">
                      {formatIdr(monthlyTrendData.totalSpend)}
                    </div>
                  </div>
                </div>

                {/* Clean Horizontal Bar Chart across Months */}
                {monthlyTrendData.monthlySummaries.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-3.5">
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                        Monthly Consumption ({formatShortUnit(monthlyTrendData.dominantUnit)})
                      </span>
                      <span className="text-[10px] text-slate-500 font-sans">
                        {trendBasis === 'actual'
                          ? 'FG Delivery Date'
                          : trendBasis === 'cutting'
                          ? 'Cutting Date'
                          : 'PO Plan Date'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2 items-end h-32 pt-1">
                      {(() => {
                        const maxVal = Math.max(
                          1,
                          ...monthlyTrendData.monthlySummaries.map(m => m.dominantQty)
                        );
                        return monthlyTrendData.monthlySummaries.map(ms => {
                          const hPct = Math.max(4, Math.round((ms.dominantQty / maxVal) * 100));
                          return (
                            <div
                              key={ms.monthId}
                              className="flex flex-col items-center justify-end h-full gap-1"
                              title={`${ms.label}: ${formatMaterialQty(ms.dominantQty)} ${monthlyTrendData.dominantUnit} · ${formatIdr(ms.totalCost)}`}
                            >
                              <span className="text-[10px] font-sans tabular-nums font-bold text-slate-700">
                                {ms.dominantQty > 0 ? formatMaterialQty(ms.dominantQty) : '0'}
                              </span>
                              <div className="w-full max-w-[34px] flex-1 flex items-end bg-slate-200/50 rounded-md overflow-hidden">
                                <div
                                  className="w-full bg-indigo-600 rounded-t-md transition-all"
                                  style={{ height: `${ms.dominantQty > 0 ? hPct : 2}%` }}
                                />
                              </div>
                              <span className="text-[10px] font-sans text-slate-500">
                                {ms.shortLabel}
                              </span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* KPI Strip for 'by_material' and 'by_order' */
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
                {/* Card 1: Actual Fabric Used (Primary) */}
                <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/20 p-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700">
                    <span>Actual {usedMetricLabel}</span>
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                  </div>
                  <div className="mt-1.5">
                    {visibleMaterialTotals.unitTotals.length > 0 ? (
                      <>
                        <div className="text-xl font-black font-sans tabular-nums text-emerald-700 tracking-tight whitespace-nowrap">
                          {formatMaterialQty(visibleMaterialTotals.unitTotals[0].actualQty)}
                          <span className="text-xs font-sans font-semibold text-slate-500 ml-1">
                            {formatShortUnit(visibleMaterialTotals.unitTotals[0].unit)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] font-sans tabular-nums text-slate-500 whitespace-nowrap truncate">
                          {aggregatedData.coveredActualGarments.toLocaleString()} {usedShortTag} pcs ·{' '}
                          {visibleMaterialTotals.unitTotals.length > 1
                            ? visibleMaterialTotals.unitTotals
                                .slice(1)
                                .map(u => `${formatMaterialQty(u.actualQty)} ${formatShortUnit(u.unit)}`)
                                .join(' + ')
                            : `${visibleMaterialRows.length} items`}
                        </div>
                      </>
                    ) : (
                      <div className="text-xl font-black font-sans tabular-nums text-slate-400">0</div>
                    )}
                  </div>
                </div>

                {/* Card 2: Estimated Fabric Cost (Actual Usage / Plan) */}
                <div className="rounded-2xl border border-slate-200 bg-white p-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700">
                    <span>Est. Cost ({usedShortTag} / Plan)</span>
                    <Layers size={14} className="text-emerald-600 shrink-0" />
                  </div>
                  <div className="mt-1.5">
                    <div className="text-xl font-black font-sans tabular-nums text-emerald-700 tracking-tight whitespace-nowrap">
                      {formatCompactIdr(visibleMaterialTotals.actualCost)}
                      <span className="text-[10px] font-sans font-semibold text-slate-400 ml-1">
                        {usedShortTag}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] font-sans tabular-nums text-slate-500 whitespace-nowrap">
                      Plan:{' '}
                      <span className="font-bold text-slate-700">
                        {formatCompactIdr(visibleMaterialTotals.plannedCost)}
                      </span>
                      {' · '}Δ {formatCompactIdr(visibleMaterialTotals.varianceCost)}
                    </div>
                  </div>
                </div>

                {/* Card 3: Planned Reference */}
                <div className="rounded-2xl border border-slate-200 bg-white p-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>Planned (Ref.)</span>
                    <ScrollText size={14} className="text-indigo-500 shrink-0" />
                  </div>
                  <div className="mt-1.5">
                    {visibleMaterialTotals.unitTotals.length > 0 ? (
                      <>
                        <div className="text-xl font-black font-sans tabular-nums text-slate-700 tracking-tight whitespace-nowrap">
                          {formatMaterialQty(visibleMaterialTotals.unitTotals[0].plannedQty)}
                          <span className="text-xs font-sans font-semibold text-slate-500 ml-1">
                            {formatShortUnit(visibleMaterialTotals.unitTotals[0].unit)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] font-sans tabular-nums text-slate-500 whitespace-nowrap truncate flex items-center gap-1.5">
                          <span>{aggregatedData.coveredPlannedGarments.toLocaleString()} plan pcs</span>
                          {activeSubmenu === 'by_material' && planOnlyMaterialCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowPlanOnlyMaterials(prev => !prev)}
                              className="text-indigo-600 font-bold hover:underline cursor-pointer"
                            >
                              {showPlanOnlyMaterials
                                ? 'Hide 0-used'
                                : `+${planOnlyMaterialCount} plan-only`}
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="text-xl font-black font-sans tabular-nums text-slate-400">0</div>
                    )}
                  </div>
                </div>

                {/* Card 4: BOM Coverage */}
                <div className="rounded-2xl border border-slate-200 bg-white p-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>BOM Coverage</span>
                    {aggregatedData.uncoveredOrderCount === 0 ? (
                      <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                    )}
                  </div>
                  <div className="mt-1.5">
                    <div className="text-xl font-black font-sans tabular-nums text-slate-900 tracking-tight whitespace-nowrap">
                      {aggregatedData.coveragePct}%
                      <span className="text-[11px] font-sans font-semibold text-slate-500 ml-1">
                        ({aggregatedData.coveredOrderCount}/{aggregatedData.totalOrders} POs)
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500 whitespace-nowrap truncate">
                      {aggregatedData.uncoveredStyles.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setShowUncoveredPanel(prev => !prev)}
                          className="text-amber-700 font-bold hover:underline cursor-pointer text-left"
                        >
                          {aggregatedData.uncoveredStyles.length}{' '}
                          {aggregatedData.uncoveredStyles.length === 1 ? 'style' : 'styles'} ({aggregatedData.uncoveredOrderCount} POs) missing BOM
                        </button>
                      ) : (
                        <span className="text-emerald-700 font-semibold">All active POs mapped</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Expandable Missing BOM Styles Warning */}
            {showUncoveredPanel && aggregatedData.uncoveredStyles.length > 0 && activeSubmenu !== 'monthly_trend' && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-amber-900">
                      Styles Without {scopeLabel} BOM ({aggregatedData.uncoveredStyles.length})
                    </h4>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Add Fabric consumption per pc in Model → Material BOM to include these orders in fabric totals.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowUncoveredPanel(false)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Hide
                  </button>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-xs">
                  {aggregatedData.uncoveredStyles.map(st => (
                    <span key={st.modelName} className="inline-flex items-center gap-1.5 text-slate-800">
                      <span className="font-bold">{st.modelName}</span>
                      <span className="font-sans tabular-nums text-[11px] text-slate-500">
                        ({st.poCount} POs · {Math.max(st.plannedGarmentPcs, st.actualGarmentPcs).toLocaleString()} pcs ·{' '}
                        {st.reason === 'no_bom' ? 'No BOM' : 'No Fabric row'})
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* VIEW A: BY MATERIAL (Fabric Summary) */}
            {activeSubmenu === 'by_material' && (
              <div className="space-y-2.5">
                {matchingUncoveredStyles.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-amber-900">
                      <span className="font-bold">
                        {matchingUncoveredStyles
                          .map(
                            st =>
                              `${st.modelName} (${st.poCount} ${st.poCount === 1 ? 'PO' : 'POs'}, ${Math.max(
                                st.plannedGarmentPcs,
                                st.actualGarmentPcs
                              ).toLocaleString()} pcs — ${
                                st.reason === 'no_bom' ? 'No BOM in Catalogue' : 'No Fabric BOM row'
                              })`
                          )
                          .join(', ')}
                      </span>{' '}
                      <span className="text-amber-800">
                        excluded from Fabric Summary until a Fabric BOM consumption row is added.
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {matchingUncoveredStyles.some(st => st.reason === 'no_fabric') &&
                        categoryScope !== 'all' && (
                          <button
                            type="button"
                            onClick={() => setCategoryScope('all')}
                            className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-bold hover:bg-amber-50 cursor-pointer"
                          >
                            Switch to All BOM Materials
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSubmenu('by_order');
                          setOutcomeFilter('missing_bom');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-bold hover:bg-amber-700 cursor-pointer"
                      >
                        Inspect POs in By Order
                      </button>
                    </div>
                  </div>
                )}

                <div className="rounded-2xl border border-slate-200 overflow-hidden">
                  {visibleMaterialRows.length === 0 ? (
                    <div className="p-10 text-center space-y-2.5">
                      <p className="text-sm font-bold text-slate-700">
                        {matchingUncoveredStyles.length > 0
                          ? `Matched style has ${
                              matchingUncoveredStyles[0].poCount
                            } PO(s) in ${periodHeading}, but no ${scopeLabel} BOM row is configured.`
                          : 'No fabric consumption records found for the current filter selection.'}
                      </p>
                      <p className="text-xs text-slate-500 max-w-lg mx-auto">
                        {matchingUncoveredStyles.length > 0
                          ? 'Add Fabric consumption per pc in Model Catalogue → Material BOM, or inspect those orders in By Order.'
                          : usageBasis === 'fg' && planOnlyMaterialCount > 0
                          ? 'Orders in this period have not reached Finish Good yet (still in Start/Cutting/Sewing).'
                          : 'Ensure styles have Fabric BOM items configured in the Model Catalogue, or switch month/line filters.'}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        {usageBasis === 'fg' && (
                          <button
                            type="button"
                            onClick={() => setUsageBasis('cutting')}
                            className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer"
                          >
                            Check Cutting Usage
                          </button>
                        )}
                        {!showPlanOnlyMaterials && planOnlyMaterialCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowPlanOnlyMaterials(true)}
                            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                          >
                            Show {planOnlyMaterialCount} plan-only materials
                          </button>
                        )}
                        {aggregatedData.orderRows.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveSubmenu('by_order')}
                            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                          >
                            View {aggregatedData.orderRows.length} POs in By Order
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11.5px] border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[10.5px] select-none whitespace-nowrap">
                          <th className="py-2 px-2.5">
                            <button
                              type="button"
                              onClick={() => handleSort('name')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Fabric / Spec</span>
                              {renderSortIcon('name')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleSort('styles')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Styles / POs</span>
                              {renderSortIcon('styles')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('garmentQty')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Garments</span>
                              {renderSortIcon('garmentQty')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('actualQty')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-emerald-700"
                            >
                              <span>{usedMetricLabel}</span>
                              {renderSortIcon('actualQty')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('plannedQty')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Planned</span>
                              {renderSortIcon('plannedQty')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('varianceQty')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Variance</span>
                              {renderSortIcon('varianceQty')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('unitPrice')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Unit Price</span>
                              {renderSortIcon('unitPrice')}
                            </button>
                          </th>
                          <th className="py-2 px-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('cost')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Est. Cost</span>
                              {renderSortIcon('cost')}
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleMaterialRows.map(row => {
                          const isExpanded = Boolean(expandedKeys[row.key]);
                          const catMeta = getBOMCategoryMeta(row.category, row.name);
                          const shortUnit = formatShortUnit(row.unit);
                          return (
                            <React.Fragment key={row.key}>
                              <tr
                                onClick={() => toggleExpand(row.key)}
                                className={`cursor-pointer transition-colors ${
                                  isExpanded ? 'bg-indigo-50/40' : 'hover:bg-slate-50/80'
                                }`}
                              >
                                <td className="py-2 px-2.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-slate-400 shrink-0">
                                      {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900 truncate max-w-[165px]" title={row.name}>
                                        {row.name}
                                      </div>
                                      {(categoryScope !== 'fabric' || row.itemCode || row.specification || row.supplier) && (
                                        <div className="text-[10px] text-slate-500 flex flex-wrap items-center gap-x-1 leading-tight truncate max-w-[165px]">
                                          {categoryScope !== 'fabric' && (
                                            <span className="font-semibold text-slate-700">{catMeta.label}</span>
                                          )}
                                          {row.itemCode && (
                                            <>
                                              {categoryScope !== 'fabric' && <span className="text-slate-300">·</span>}
                                              <span className="font-sans">{row.itemCode}</span>
                                            </>
                                          )}
                                          {row.specification && (
                                            <>
                                              {(categoryScope !== 'fabric' || row.itemCode) && (
                                                <span className="text-slate-300">·</span>
                                              )}
                                              <span>{row.specification}</span>
                                            </>
                                          )}
                                          {row.supplier && (
                                            <>
                                              {(categoryScope !== 'fabric' || row.itemCode || row.specification) && (
                                                <span className="text-slate-300">·</span>
                                              )}
                                              <span>{row.supplier}</span>
                                            </>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </td>

                                <td className="py-2 px-1.5 text-center font-sans tabular-nums">
                                  <div className="font-bold text-slate-800 whitespace-nowrap">
                                    {row.styleNames.length} {row.styleNames.length === 1 ? 'style' : 'styles'} · {row.poCount} {row.poCount === 1 ? 'PO' : 'POs'}
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-sans truncate max-w-[125px] mx-auto">
                                    {row.styleNames.slice(0, 2).join(', ')}
                                    {row.styleNames.length > 2 ? ` +${row.styleNames.length - 2}` : ''}
                                  </div>
                                </td>

                                <td className="py-2 px-1.5 text-right font-sans tabular-nums whitespace-nowrap">
                                  <div className="text-emerald-700 font-bold">
                                    {row.actualGarmentPcs.toLocaleString()} pcs
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-medium">
                                    Plan: {row.plannedGarmentPcs.toLocaleString()} pcs
                                  </div>
                                </td>

                                <td className="py-2 px-1.5 text-right font-sans tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                                  {formatMaterialQty(row.actualQty)}{' '}
                                  <span className="text-[10px] font-normal text-slate-500">{shortUnit}</span>
                                </td>

                                <td className="py-2 px-1.5 text-right font-sans tabular-nums font-semibold text-slate-600 whitespace-nowrap">
                                  {formatMaterialQty(row.plannedQty)}{' '}
                                  <span className="text-[10px] font-normal text-slate-400">{shortUnit}</span>
                                </td>

                                <td className="py-2 px-1.5 text-right font-sans tabular-nums whitespace-nowrap">
                                  <div
                                    className={`font-bold ${
                                      row.varianceQty > 0
                                        ? 'text-indigo-700'
                                        : row.varianceQty < 0
                                        ? 'text-rose-700'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {formatSignedMaterialQty(row.varianceQty)} {shortUnit}
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {row.fulfillmentPct}% used
                                  </div>
                                </td>

                                <td className="py-2 px-1.5 text-right font-sans tabular-nums text-slate-600 whitespace-nowrap">
                                  {row.unitPrice > 0 ? formatIdr(row.unitPrice) : '-'}
                                </td>

                                <td className="py-2 px-2.5 text-right font-sans tabular-nums whitespace-nowrap">
                                  <div className="font-bold text-emerald-700">
                                    {row.actualCost > 0 ? formatIdr(row.actualCost) : 'Rp 0'}
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-semibold">
                                    Plan: {row.plannedCost > 0 ? formatIdr(row.plannedCost) : '-'}
                                  </div>
                                </td>
                              </tr>

                              {isExpanded && (
                                <tr className="bg-slate-50/70">
                                  <td colSpan={8} className="px-4 py-2.5">
                                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                                      <table className="w-full text-left text-[11px] border-collapse">
                                        <thead>
                                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold whitespace-nowrap">
                                            <th className="py-1.5 px-2.5">Order ID (PO #)</th>
                                            <th className="py-1.5 px-2.5">Style &amp; Color</th>
                                            <th className="py-1.5 px-2.5">Line / Stage</th>
                                            <th className="py-1.5 px-2.5 text-right">Cons./Pc</th>
                                            <th className="py-1.5 px-2.5 text-right">{usedShortTag} / Plan Pcs</th>
                                            <th className="py-1.5 px-2.5 text-right text-emerald-700">{usedMetricLabel}</th>
                                            <th className="py-1.5 px-2.5 text-right">Planned</th>
                                            <th className="py-1.5 px-2.5 text-right">Variance</th>
                                            <th className="py-1.5 px-2.5">Outcome</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {row.contributions.map(c => {
                                              const ob = getOutcomeBadge(c.outcome);
                                              return (
                                                <tr key={`${row.key}-${c.orderId}`} className="hover:bg-slate-50/60">
                                                  <td className="py-1.5 px-2.5 font-sans font-bold text-slate-900 whitespace-nowrap">
                                                    {c.orderNumber}
                                                  </td>
                                                  <td className="py-1.5 px-2.5 text-slate-700">
                                                    <span className="font-bold">{c.styleCode}</span>
                                                    {c.color ? (
                                                      <span className="text-slate-500"> · {c.color}</span>
                                                    ) : null}
                                                  </td>
                                                  <td className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap">
                                                    {c.line} · {c.stage}
                                                  </td>
                                                  <td className="py-1.5 px-2.5 text-right font-sans tabular-nums text-slate-600 whitespace-nowrap">
                                                    {c.consumptionPerPc} {shortUnit}
                                                  </td>
                                                  <td className="py-1.5 px-2.5 text-right font-sans tabular-nums text-slate-700 whitespace-nowrap">
                                                    <span className="font-bold text-emerald-700">
                                                      {c.actualGarmentPcs.toLocaleString()}
                                                    </span>{' '}
                                                    / {c.plannedGarmentPcs.toLocaleString()}
                                                  </td>
                                                  <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                                                    {formatMaterialQty(c.actualMaterialQty)} {shortUnit}
                                                  </td>
                                                  <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-semibold text-slate-600 whitespace-nowrap">
                                                    {formatMaterialQty(c.plannedMaterialQty)} {shortUnit}
                                                  </td>
                                                  <td
                                                    className={`py-1.5 px-2.5 text-right font-sans tabular-nums font-bold whitespace-nowrap ${
                                                      c.varianceMaterialQty > 0
                                                        ? 'text-indigo-700'
                                                        : c.varianceMaterialQty < 0
                                                        ? 'text-rose-700'
                                                        : 'text-slate-500'
                                                    }`}
                                                  >
                                                    {formatSignedMaterialQty(c.varianceMaterialQty)} {shortUnit}
                                                  </td>
                                                  <td className="py-1.5 px-2.5 whitespace-nowrap">
                                                    <span
                                                      className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold ${ob.className}`}
                                                    >
                                                      {ob.label}
                                                    </span>
                                                  </td>
                                                </tr>
                                              );
                                            })}
                                        </tbody>
                                      </table>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-50 border-t-2 border-slate-200 font-sans tabular-nums text-xs">
                          <td className="py-2.5 px-3 font-sans font-black text-slate-900 whitespace-nowrap" colSpan={3}>
                            Total ({visibleMaterialRows.length}{' '}
                            {visibleMaterialRows.length === 1 ? 'material' : 'materials'})
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-black text-emerald-700 whitespace-nowrap">
                            {visibleMaterialTotals.unitTotals.length > 0
                              ? visibleMaterialTotals.unitTotals
                                  .map(u => `${formatMaterialQty(u.actualQty)} ${formatShortUnit(u.unit)}`)
                                  .join(' + ')
                              : '0'}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-bold text-slate-600 whitespace-nowrap">
                            {visibleMaterialTotals.unitTotals.length > 0
                              ? visibleMaterialTotals.unitTotals
                                  .map(u => `${formatMaterialQty(u.plannedQty)} ${formatShortUnit(u.unit)}`)
                                  .join(' + ')
                              : '0'}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-black text-slate-800 whitespace-nowrap">
                            {visibleMaterialTotals.unitTotals.length > 0
                              ? visibleMaterialTotals.unitTotals
                                  .map(u => `${formatSignedMaterialQty(u.varianceQty)} ${formatShortUnit(u.unit)}`)
                                  .join(' + ')
                              : '0'}
                          </td>
                          <td className="py-2.5 px-2.5 text-right text-slate-400">—</td>
                          <td className="py-2.5 px-3 text-right font-black whitespace-nowrap">
                            <div className="text-emerald-700">{formatIdr(visibleMaterialTotals.actualCost)}</div>
                            <div className="text-[10px] text-slate-500 font-semibold">
                              Plan: {formatIdr(visibleMaterialTotals.plannedCost)}
                            </div>
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
              </div>
            )}

            {/* VIEW B: BY ORDER (PO) */}
            {activeSubmenu === 'by_order' && (
              <div className="rounded-2xl border border-slate-200 overflow-hidden">
                {visibleOrderRows.length === 0 ? (
                  <div className="p-10 text-center text-sm font-semibold text-slate-500">
                    No production orders match the current filters.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[10.5px] select-none whitespace-nowrap">
                          <th className="py-2 px-2">
                            <button
                              type="button"
                              onClick={() => handleSort('name')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Order ID</span>
                              {renderSortIcon('name')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5">
                            <button
                              type="button"
                              onClick={() => handleSort('styles')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Style / Color</span>
                              {renderSortIcon('styles')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5">Dates</th>
                          <th className="py-2 px-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('garmentQty')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Garments</span>
                              {renderSortIcon('garmentQty')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5">Fabric BOM</th>
                          <th className="py-2 px-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('actualQty')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-emerald-700"
                            >
                              <span>{usedMetricLabel}</span>
                              {renderSortIcon('actualQty')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('plannedQty')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Planned</span>
                              {renderSortIcon('plannedQty')}
                            </button>
                          </th>
                          <th className="py-2 px-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('cost')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Est. Cost</span>
                              {renderSortIcon('cost')}
                            </button>
                          </th>
                          <th className="py-2 px-2">
                            <button
                              type="button"
                              onClick={() => handleSort('outcome')}
                              className="inline-flex items-center gap-1 cursor-pointer hover:text-indigo-700"
                            >
                              <span>Status</span>
                              {renderSortIcon('outcome')}
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleOrderRows.map(ord => {
                          const isExp = Boolean(expandedKeys[`ord-${ord.orderId}`]);
                          const ob = getOutcomeBadge(ord.outcome);
                          return (
                            <React.Fragment key={ord.orderId}>
                              <tr
                                onClick={() => ord.lines.length > 0 && toggleExpand(`ord-${ord.orderId}`)}
                                className={`transition-colors ${
                                  ord.lines.length > 0 ? 'cursor-pointer hover:bg-slate-50/80' : 'bg-amber-50/20'
                                }`}
                              >
                                <td className="py-2 px-2 font-sans font-bold text-slate-900 whitespace-nowrap">
                                  <div className="flex items-center gap-1">
                                    {ord.lines.length > 0 && (
                                      <span className="text-slate-400">
                                        {isExp ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                      </span>
                                    )}
                                    <span>{ord.orderNumber}</span>
                                  </div>
                                  <div className="text-[10px] font-sans font-normal text-slate-500 pl-4 truncate max-w-[115px]" title={`${ord.customer} · ${ord.line}`}>
                                    {ord.customer} · {ord.line}
                                  </div>
                                </td>

                                <td className="py-2 px-1.5 max-w-[115px]">
                                  <div className="font-bold text-slate-800 truncate">{ord.styleCode}</div>
                                  <div
                                    className="text-[10px] text-slate-500 truncate"
                                    title={`${ord.color || '-'} · ${ord.stage}`}
                                  >
                                    {ord.color || '-'} · {ord.stage}
                                  </div>
                                </td>

                                <td className="py-2 px-1.5 text-[10px] text-slate-600 whitespace-nowrap font-sans tabular-nums">
                                  {ord.actualDeliveryDate && (
                                    <div className="text-emerald-700 font-semibold">
                                      {usedShortTag}: {formatCompactDate(ord.actualDeliveryDate)}
                                    </div>
                                  )}
                                  <div>Plan: {formatCompactDate(ord.fgPlanDate)}</div>
                                </td>

                                <td className="py-2 px-1.5 text-right font-sans tabular-nums whitespace-nowrap">
                                  <div className="font-bold text-emerald-700">
                                    {ord.actualGarmentPcs.toLocaleString()} pcs
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-medium">
                                    Plan: {ord.plannedGarmentPcs.toLocaleString()} pcs
                                  </div>
                                </td>

                                <td className="py-2 px-1.5 max-w-[130px]">
                                  {ord.hasScopedBom ? (
                                    <div className="space-y-0.5">
                                      {ord.lines.slice(0, 2).map(l => (
                                        <div
                                          key={l.key}
                                          className="truncate text-slate-700 font-semibold"
                                          title={`${l.name} (${l.consumptionPerPc} ${formatShortUnit(l.unit)}/pc)`}
                                        >
                                          {l.name}{' '}
                                          <span className="font-sans font-normal text-slate-500">
                                            ({l.consumptionPerPc} {formatShortUnit(l.unit)})
                                          </span>
                                        </div>
                                      ))}
                                      {ord.lines.length > 2 && (
                                        <div className="text-[10px] text-indigo-600 font-bold">
                                          +{ord.lines.length - 2} more
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="inline-block px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold whitespace-nowrap">
                                      {ord.hasBom ? 'No Fabric Row' : 'Missing BOM'}
                                    </span>
                                  )}
                                </td>

                                <td className="py-2 px-1.5 text-right font-sans tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                                  {ord.hasScopedBom
                                    ? ord.unitSummaries
                                        .map(u => `${formatMaterialQty(u.actualQty)} ${formatShortUnit(u.unit)}`)
                                        .join(' + ') || '0'
                                    : '—'}
                                </td>

                                <td className="py-2 px-1.5 text-right font-sans tabular-nums font-semibold text-slate-600 whitespace-nowrap">
                                  {ord.hasScopedBom
                                    ? ord.unitSummaries
                                        .map(u => `${formatMaterialQty(u.plannedQty)} ${formatShortUnit(u.unit)}`)
                                        .join(' + ') || '0'
                                    : '—'}
                                </td>

                                <td className="py-2 px-1.5 text-right font-sans tabular-nums whitespace-nowrap">
                                  <div className="font-bold text-emerald-700">
                                    {ord.actualCost > 0 ? formatIdr(ord.actualCost) : 'Rp 0'}
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-semibold">
                                    Plan: {ord.plannedCost > 0 ? formatIdr(ord.plannedCost) : '-'}
                                  </div>
                                </td>

                                <td className="py-2 px-2 whitespace-nowrap">
                                  <span
                                    className={`inline-block px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${ob.className}`}
                                  >
                                    {ob.label}
                                  </span>
                                  <div
                                    className="text-[10px] text-slate-500 mt-0.5 truncate max-w-[92px]"
                                    title={ord.reason}
                                  >
                                    {ord.reason}
                                  </div>
                                </td>
                              </tr>

                              {isExp && ord.lines.length > 0 && (
                                <tr className="bg-slate-50/70">
                                  <td colSpan={9} className="px-4 py-2">
                                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                                      <table className="w-full text-left text-[11px]">
                                        <thead>
                                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold whitespace-nowrap">
                                            <th className="py-1.5 px-2.5">Material / Spec</th>
                                            <th className="py-1.5 px-2.5">Supplier</th>
                                            <th className="py-1.5 px-2.5 text-right">Cons./Pc</th>
                                            <th className="py-1.5 px-2.5 text-right text-emerald-700">{usedMetricLabel}</th>
                                            <th className="py-1.5 px-2.5 text-right">Planned</th>
                                            <th className="py-1.5 px-2.5 text-right">Variance</th>
                                            <th className="py-1.5 px-2.5 text-right">Unit Price</th>
                                            <th className="py-1.5 px-2.5 text-right">{usedShortTag} / Plan Cost</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {ord.lines.map(l => {
                                            const lu = formatShortUnit(l.unit);
                                            return (
                                              <tr key={l.key}>
                                                <td className="py-1.5 px-2.5 font-bold text-slate-800">
                                                  {l.name}
                                                  {l.specification ? (
                                                    <span className="font-normal text-slate-500">
                                                      {' '}
                                                      · {l.specification}
                                                    </span>
                                                  ) : null}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-slate-600">{l.supplier || '-'}</td>
                                                <td className="py-1.5 px-2.5 text-right font-sans tabular-nums whitespace-nowrap">
                                                  {l.consumptionPerPc} {lu}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                                                  {formatMaterialQty(l.actualQty)} {lu}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-semibold text-slate-600 whitespace-nowrap">
                                                  {formatMaterialQty(l.plannedQty)} {lu}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold whitespace-nowrap">
                                                  {formatSignedMaterialQty(l.varianceQty)} {lu}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-right font-sans tabular-nums text-slate-600 whitespace-nowrap">
                                                  {l.unitPrice > 0 ? formatIdr(l.unitPrice) : '-'}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-right font-sans tabular-nums whitespace-nowrap">
                                                  <span className="text-emerald-700 font-bold">
                                                    {formatIdr(l.actualCost)}
                                                  </span>{' '}
                                                  / {formatIdr(l.plannedCost)}
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* VIEW D: MONTHLY TREND MATRIX */}
            {activeSubmenu === 'monthly_trend' && (
              <div className="rounded-2xl border border-slate-200 overflow-hidden">
                {monthlyTrendData.rows.length === 0 ? (
                  <div className="p-10 text-center text-sm font-semibold text-slate-500">
                    No historical fabric consumption data found for this selection.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse min-w-[820px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[11px] whitespace-nowrap">
                          <th className="py-2 px-3 sticky left-0 bg-slate-50 z-10">
                            Fabric / Material
                          </th>
                          {monthlyTrendData.monthColumns.map(mc => (
                            <th key={mc.monthId} className="py-2 px-2.5 text-right font-sans">
                              {mc.shortLabel}
                            </th>
                          ))}
                          <th className="py-2 px-2.5 text-right font-black text-slate-900">
                            Total
                          </th>
                          <th className="py-2 px-3 text-right font-black text-slate-900">
                            Est. Spend
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {monthlyTrendData.rows.map(r => (
                          <tr key={r.key} className="hover:bg-slate-50/80">
                            <td className="py-2 px-3 sticky left-0 bg-white z-10 border-r border-slate-100">
                              <div className="font-bold text-slate-900 whitespace-nowrap">{r.name}</div>
                              <div className="text-[10px] text-slate-500 whitespace-nowrap">
                                {formatShortUnit(r.unit)} · {r.styleSet.size} {r.styleSet.size === 1 ? 'style' : 'styles'}
                                {r.supplier ? ` · ${r.supplier}` : ''}
                              </div>
                            </td>
                            {monthlyTrendData.monthColumns.map(mc => {
                              const val = r.monthQty[mc.monthId] || 0;
                              return (
                                <td
                                  key={mc.monthId}
                                  className={`py-2 px-2.5 text-right font-sans tabular-nums whitespace-nowrap ${
                                    val > 0 ? 'font-semibold text-slate-800' : 'text-slate-300'
                                  }`}
                                >
                                  {val > 0 ? formatMaterialQty(val) : '—'}
                                </td>
                              );
                            })}
                            <td className="py-2 px-2.5 text-right font-sans tabular-nums font-black text-indigo-700 whitespace-nowrap">
                              {formatMaterialQty(r.totalQty)}{' '}
                              <span className="text-[10px] font-normal text-slate-500">{formatShortUnit(r.unit)}</span>
                            </td>
                            <td className="py-2 px-3 text-right font-sans tabular-nums font-bold text-slate-900 whitespace-nowrap">
                              {r.totalCost > 0 ? formatIdr(r.totalCost) : '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-50 border-t-2 border-slate-200 font-sans tabular-nums text-xs">
                          <td className="py-2.5 px-3 font-sans font-black text-slate-900 sticky left-0 bg-slate-50 z-10 whitespace-nowrap">
                            Monthly Spend Total
                          </td>
                          {monthlyTrendData.monthlySummaries.map(ms => (
                            <td key={ms.monthId} className="py-2.5 px-2.5 text-right font-bold text-slate-700 whitespace-nowrap">
                              {ms.totalCost > 0 ? formatCompactIdr(ms.totalCost) : '—'}
                            </td>
                          ))}
                          <td className="py-2.5 px-2.5 text-right font-black text-indigo-700 whitespace-nowrap">
                            {formatMaterialQty(monthlyTrendData.totalDominantQty)}{' '}
                            {formatShortUnit(monthlyTrendData.dominantUnit)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-black text-slate-900 whitespace-nowrap">
                            {formatIdr(monthlyTrendData.totalSpend)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
