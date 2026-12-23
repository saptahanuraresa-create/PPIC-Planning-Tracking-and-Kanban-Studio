import { ProductionOrder, ModelCatalogueItem, ModelLeadTimesMap } from '../types';

/**
 * Normalizes a model or style name for robust case-insensitive and space-insensitive matching.
 */
export function normalizeModelName(str: string): string {
  if (!str) return '';
  return str.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Collapses consecutive identical letters (e.g. XENNA -> XENA, NURRAH -> NURAH)
 * as a secondary fallback when an exact model name match is not found.
 */
export function collapseRepeatedModelLetters(str: string): string {
  const norm = normalizeModelName(str);
  if (!norm) return '';
  return norm.replace(/([A-Z])\1+/g, '$1');
}

const getCatalogueNamesAndAliases = (m: ModelCatalogueItem): string[] => {
  const list = [m.name, ...(Array.isArray(m.aliases) ? m.aliases : [])];
  return list.map(v => (v || '').trim()).filter(Boolean);
};

/**
 * Returns tags configured at the model level from modelLeadTimes or modelCatalogue.
 * Literal '50%' tags are strictly sanitized and omitted.
 */
export function getModelTags(
  styleCode: string | undefined,
  modelLeadTimes?: ModelLeadTimesMap,
  modelCatalogue?: ModelCatalogueItem[]
): string[] {
  if (!styleCode || !styleCode.trim()) return [];
  const normStyle = normalizeModelName(styleCode);
  const collapsedStyle = collapseRepeatedModelLetters(styleCode);
  if (!normStyle) return [];

  const sanitizeTags = (tags?: string[]): string[] => {
    if (!Array.isArray(tags)) return [];
    return tags
      .map(t => (t || '').trim())
      .filter(t => t.length > 0 && t !== '50%' && t.toLowerCase() !== '50%');
  };

  // 1. Check exact match in modelLeadTimes
  if (modelLeadTimes) {
    const matchKey = Object.keys(modelLeadTimes).find(k => normalizeModelName(k) === normStyle);
    if (matchKey && modelLeadTimes[matchKey]?.tags && modelLeadTimes[matchKey].tags!.length > 0) {
      return sanitizeTags(modelLeadTimes[matchKey].tags);
    }
  }

  const sortedCat = modelCatalogue && modelCatalogue.length > 0
    ? [...modelCatalogue].sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0))
    : [];

  // 2. Check exact match (name or aliases) in modelCatalogue
  if (sortedCat.length > 0) {
    const catMatch = sortedCat.find(m =>
      getCatalogueNamesAndAliases(m).some(n => normalizeModelName(n) === normStyle)
    );
    if (catMatch && catMatch.tags && catMatch.tags.length > 0) {
      return sanitizeTags(catMatch.tags);
    }
    const collapsedCatMatch = sortedCat.find(m =>
      getCatalogueNamesAndAliases(m).some(n => collapseRepeatedModelLetters(n) === collapsedStyle)
    );
    if (collapsedCatMatch && collapsedCatMatch.tags && collapsedCatMatch.tags.length > 0) {
      return sanitizeTags(collapsedCatMatch.tags);
    }
  }

  // 3. Check prefix match in modelCatalogue (longest-first so XENA matches XENNA rather than XEN)
  if (sortedCat.length > 0) {
    const prefixMatch = sortedCat.find(m =>
      getCatalogueNamesAndAliases(m).some(n => {
        const normCatName = normalizeModelName(n);
        return normCatName && normStyle.startsWith(normCatName);
      })
    ) || sortedCat.find(m =>
      getCatalogueNamesAndAliases(m).some(n => {
        const cCatName = collapseRepeatedModelLetters(n);
        return cCatName && collapsedStyle.startsWith(cCatName);
      })
    );
    if (prefixMatch && prefixMatch.tags && prefixMatch.tags.length > 0) {
      return sanitizeTags(prefixMatch.tags);
    }
  }

  // 4. Check prefix match in modelLeadTimes
  if (modelLeadTimes) {
    const sortedKeys = Object.keys(modelLeadTimes).sort((a, b) => b.length - a.length);
    const prefixKey = sortedKeys.find(k => {
      const normKey = normalizeModelName(k);
      return normKey && normStyle.startsWith(normKey);
    });
    if (prefixKey && modelLeadTimes[prefixKey]?.tags && modelLeadTimes[prefixKey].tags!.length > 0) {
      return sanitizeTags(modelLeadTimes[prefixKey].tags);
    }
  }

  return [];
}

/**
 * Looks up the matching catalogue model using the same normalized style-name matching used in getModelTags.
 */
export function findMatchingCatalogueModel(
  order: Pick<ProductionOrder, 'styleCode' | 'orderNumber'>,
  modelCatalogue?: ModelCatalogueItem[]
): ModelCatalogueItem | undefined {
  if (!modelCatalogue || modelCatalogue.length === 0) return undefined;

  const sortedCat = [...modelCatalogue].sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0));
  const codesToCheck = [order.styleCode, order.orderNumber].filter(Boolean) as string[];

  for (const code of codesToCheck) {
    const normStyle = normalizeModelName(code);
    const collapsedStyle = collapseRepeatedModelLetters(code);
    if (!normStyle) continue;

    // 1. Exact match on name
    const exact = sortedCat.find(m => normalizeModelName(m.name) === normStyle);
    if (exact) return exact;

    // 2. Exact match on preserved rename aliases
    const aliasMatch = sortedCat.find(m =>
      Array.isArray(m.aliases) && m.aliases.some(a => normalizeModelName(a) === normStyle)
    );
    if (aliasMatch) return aliasMatch;

    // 3. Collapsed double-letter match (e.g. XENA <-> XENNA, NURAH <-> NURRAH)
    const collapsedExact = sortedCat.find(m =>
      getCatalogueNamesAndAliases(m).some(n => collapseRepeatedModelLetters(n) === collapsedStyle)
    );
    if (collapsedExact) return collapsedExact;

    // 4. Prefix match in modelCatalogue (longest-first, e.g. 'ALSHEBA1001' starts with 'ALSHEBA')
    const prefix = sortedCat.find(m =>
      getCatalogueNamesAndAliases(m).some(n => {
        const normCatName = normalizeModelName(n);
        return normCatName && normStyle.startsWith(normCatName);
      })
    ) || sortedCat.find(m =>
      getCatalogueNamesAndAliases(m).some(n => {
        const cCatName = collapseRepeatedModelLetters(n);
        return cCatName && collapsedStyle.startsWith(cCatName);
      })
    );
    if (prefix) return prefix;
  }

  return undefined;
}

/**
 * Computes whether an order's quantity is roughly 40–60% of the matching model's targetQty.
 * Computed live from quantity/targetQty — never stored as a tag string.
 */
export function isPartialFiftyPercentOrder(
  order: ProductionOrder,
  modelCatalogue?: ModelCatalogueItem[]
): boolean {
  if (!order || typeof order.quantity !== 'number' || order.quantity <= 0) return false;
  const model = findMatchingCatalogueModel(order, modelCatalogue);
  if (!model || typeof model.targetQty !== 'number' || model.targetQty <= 0) return false;

  const minQty = model.targetQty * 0.4;
  const maxQty = model.targetQty * 0.6;
  return order.quantity >= minQty && order.quantity <= maxQty;
}

/**
 * Combines order-specific tags with model-level tags, eliminating duplicates while preserving order.
 * Filters out any literal '50%' string from existing stored data.
 */
export function getEffectiveOrderTags(
  order: ProductionOrder,
  modelLeadTimes?: ModelLeadTimesMap,
  modelCatalogue?: ModelCatalogueItem[]
): string[] {
  const orderTags = Array.isArray(order.tags) ? order.tags : [];
  const styleTags = getModelTags(order.styleCode, modelLeadTimes, modelCatalogue);
  const poTags = getModelTags(order.orderNumber, modelLeadTimes, modelCatalogue);

  const merged: string[] = [];
  const seen = new Set<string>();

  [...orderTags, ...styleTags, ...poTags].forEach(tag => {
    const trimmed = (tag || '').trim();
    const tLower = trimmed.toLowerCase();
    // Exclude literal "50%" strings so old manually-set tags never linger
    if (!trimmed || tLower === '50%' || trimmed === '50%') return;
    if (!seen.has(tLower)) {
      seen.add(tLower);
      merged.push(trimmed);
    }
  });

  return merged;
}

/**
 * Scans all tags arrays across modelCatalogue and modelLeadTimes (excluding "50%")
 * to build a single deduplicated list of actually-used / available model tags.
 * Shared dynamic source for all tag pickers and filters.
 */
export function getAllAvailableModelTags(
  modelCatalogue?: ModelCatalogueItem[],
  modelLeadTimes?: ModelLeadTimesMap
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const addTag = (tag: string) => {
    const trimmed = (tag || '').trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    // Strictly exclude "50%"
    if (lower === '50%' || trimmed === '50%') return;
    if (!seen.has(lower)) {
      seen.add(lower);
      if (lower === 'bordir') result.push('Bordir');
      else if (lower === 'payet') result.push('Payet');
      else if (lower === 'cmt') result.push('CMT');
      else result.push(trimmed);
    }
  };

  if (modelCatalogue) {
    modelCatalogue.forEach(item => {
      if (Array.isArray(item.tags)) {
        item.tags.forEach(addTag);
      }
    });
  }

  if (modelLeadTimes) {
    Object.values(modelLeadTimes).forEach(setting => {
      if (Array.isArray(setting?.tags)) {
        setting.tags.forEach(addTag);
      }
    });
  }

  // Ensure standard base tags are always available alongside any custom model tags
  ['Bordir', 'Payet', 'CMT'].forEach(baseTag => {
    if (!seen.has(baseTag.toLowerCase())) {
      seen.add(baseTag.toLowerCase());
      result.push(baseTag);
    }
  });

  return result;
}

/**
 * Tag badge styling helper for consistent UI across the app.
 */
export function getModelTagBadgeStyle(tag: string, isSelected: boolean = false) {
  const tLower = tag.trim().toLowerCase();
  if (tLower === 'bordir') {
    return {
      active: 'bg-violet-600 text-white border-violet-700 shadow-3xs',
      idle: 'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100',
      dot: 'bg-violet-500',
    };
  }
  if (tLower === 'payet') {
    return {
      active: 'bg-amber-500 text-white border-amber-600 shadow-3xs',
      idle: 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100',
      dot: 'bg-amber-500',
    };
  }
  if (tLower === '50%') {
    return {
      active: 'bg-teal-600 text-white border-teal-700 shadow-3xs',
      idle: 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100',
      dot: 'bg-teal-500',
    };
  }
  if (tLower === 'cmt' || tLower === 'pre-cut' || tLower === 'precut') {
    return {
      active: 'bg-sky-600 text-white border-sky-700 shadow-3xs',
      idle: 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100',
      dot: 'bg-sky-500',
    };
  }
  return {
    active: 'bg-slate-900 text-white border-slate-900 shadow-3xs',
    idle: 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200',
    dot: 'bg-slate-400',
  };
}

/**
 * Checks whether an order is a pure CMT (Pre-Cut / Buyer-Supplied Panel) order
 * that skips in-house Cutting and Fabric BOM usage, running Start -> Sewing -> Finish Good.
 */
export function isCmtTag(tag?: string): boolean {
  const tl = (tag || '').trim().toLowerCase();
  if (!tl) return false;
  return (
    tl === 'cmt' ||
    tl === 'pre-cut' ||
    tl === 'precut' ||
    tl === 'sew only' ||
    tl === 'sew+fg' ||
    tl === 'panel' ||
    tl.includes('pre-cut') ||
    tl.includes('precut')
  );
}

export function isCmtOrder(
  order?: ProductionOrder | null,
  modelLeadTimes?: ModelLeadTimesMap,
  modelCatalogue?: ModelCatalogueItem[]
): boolean {
  if (!order) return false;
  if (Array.isArray(order.tags) && order.tags.some(isCmtTag)) {
    return true;
  }
  if (modelLeadTimes || modelCatalogue) {
    const effective = getEffectiveOrderTags(order, modelLeadTimes, modelCatalogue);
    return effective.some(isCmtTag);
  }
  return false;
}

/**
 * Generates an autofilled PO Number following the rule:
 * ModelName + 2-digit Year + 2-digit Month + 2-digit Sequence Number (YYMMSS)
 * Line 1 and Line 2 maintain separate and independent sequence numbers.
 * Example (January 2027):
 *   Line 1 -> Hafsah270101, Hafsah270102...
 *   Line 2 -> Hafsah270101, Hafsah270102...
 */
export function generateModelPONumber(
  modelName: string,
  targetDate: string | undefined, // e.g. "2027-01-20" or "2027-01"
  existingOrders: ProductionOrder[] = [],
  customSeqOverride?: number,
  targetLine?: string // e.g. 'Line 1', 'Line 2'
): string {
  if (!modelName || !modelName.trim()) return '';

  // Clean model name: remove spaces, convert to uppercase (Caps Lock)
  let cleanModel = modelName.trim().replace(/\s+/g, '').toUpperCase();
  if (cleanModel === 'NURRAH') {
    cleanModel = 'NURAH';
  }

  // Determine 2-digit year, 2-digit month, and YYYY-MM string
  let yearStr2 = '';
  let monthStr = '';
  let yearMonth = '';
  if (targetDate && /^\d{4}-\d{2}/.test(targetDate.trim())) {
    const cleanDate = targetDate.trim();
    yearStr2 = cleanDate.substring(2, 4);
    monthStr = cleanDate.substring(5, 7);
    yearMonth = cleanDate.substring(0, 7);
  } else {
    const now = new Date();
    yearStr2 = String(now.getFullYear()).slice(-2);
    monthStr = String(now.getMonth() + 1).padStart(2, '0');
    yearMonth = `${now.getFullYear()}-${monthStr}`;
  }

  const yyMmStr = `${yearStr2}${monthStr}`;

  // If custom sequence override is passed, use it directly
  if (customSeqOverride !== undefined && customSeqOverride > 0) {
    const seqPadded = String(customSeqOverride).padStart(2, '0');
    return `${cleanModel}${yyMmStr}${seqPadded}`;
  }

  // Normalize targetLine (e.g. 'Line 1', 'Line 2')
  const cleanTargetLine = (targetLine || '').trim().toLowerCase();

  // Determine sequence by analyzing existing orders in that year-month AND matching production line
  const ordersInMonth = existingOrders.filter(o => {
    const dueMonth = (o.dueDate || '').substring(0, 7);
    const startMonth = (o.startDate || '').substring(0, 7);
    const matchesMonth = dueMonth === yearMonth || startMonth === yearMonth;
    if (!matchesMonth) return false;

    // If target line is specified, strictly isolate to orders on that line
    if (cleanTargetLine) {
      const orderLine = (o.line || 'Line 2').trim().toLowerCase();
      return orderLine === cleanTargetLine;
    }
    return true;
  });

  const yymmSeqRegex = new RegExp(`${yyMmStr}(\\d+)(?:-\\d+)?$`);
  const legacyMonthSeqRegex = new RegExp(`${monthStr}(\\d{2,3})(?:-\\d+)?$`);

  // Check highest existing sequence in this line and year-month
  let maxSeq = 0;
  ordersInMonth.forEach(o => {
    if (!o.orderNumber) return;
    const cleanOrdNum = o.orderNumber.trim().toUpperCase();

    const yymmMatch = cleanOrdNum.match(yymmSeqRegex);
    if (yymmMatch) {
      const parsed = parseInt(yymmMatch[1], 10);
      if (!isNaN(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
      return;
    }

    // Legacy MMSS format support within the same YYYY-MM
    const legacyMatch = cleanOrdNum.match(legacyMonthSeqRegex);
    if (legacyMatch) {
      const parsed = parseInt(legacyMatch[1], 10);
      if (!isNaN(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
      return;
    }

    // General trailing digits match
    const trailingMatch = cleanOrdNum.match(/(\d+)$/);
    if (trailingMatch) {
      const parsed = parseInt(trailingMatch[1], 10);
      if (!isNaN(parsed) && parsed < 1000 && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  });

  let nextSeq = Math.max(ordersInMonth.length + 1, maxSeq + 1);
  let candidate = `${cleanModel}${yyMmStr}${String(nextSeq).padStart(2, '0')}`;

  // Guard against same-line PO number collisions even if a card's date shifted months
  while (
    existingOrders.some(o => {
      if ((o.orderNumber || '').trim().toUpperCase() !== candidate) return false;
      if (!cleanTargetLine) return true;
      return (o.line || 'Line 2').trim().toLowerCase() === cleanTargetLine;
    }) &&
    nextSeq < 999
  ) {
    nextSeq++;
    candidate = `${cleanModel}${yyMmStr}${String(nextSeq).padStart(2, '0')}`;
  }

  return candidate;
}

/**
 * Calculates next sequence numbers for Line 1, Line 2, and Line 3 independently for a given model and year-month.
 */
export function getLineSequenceSummary(
  modelName: string,
  targetDate: string | undefined,
  existingOrders: ProductionOrder[] = []
) {
  const line1PO = generateModelPONumber(modelName, targetDate, existingOrders, undefined, 'Line 1');
  const line2PO = generateModelPONumber(modelName, targetDate, existingOrders, undefined, 'Line 2');
  const line3PO = generateModelPONumber(modelName, targetDate, existingOrders, undefined, 'Line 3');

  const extractSeq = (po: string) => {
    const match = po.match(/\d{4}(\d+)$/) || po.match(/\d{2}(\d{2})$/);
    return match ? parseInt(match[1], 10) : 1;
  };

  return {
    line1PO,
    line2PO,
    line3PO,
    line1Seq: extractSeq(line1PO),
    line2Seq: extractSeq(line2PO),
    line3Seq: extractSeq(line3PO)
  };
}

/**
 * Normalizes any model name: transforms "Nurrah" to "Nurah".
 */
export function normalizeNurrahModelName(name: string | undefined): string {
  if (!name) return '';
  const trimmed = name.trim();
  if (/^nurrah$/i.test(trimmed)) {
    return 'Nurah';
  }
  if (/\bnurrah\b/i.test(trimmed)) {
    return trimmed.replace(/\bnurrah\b/gi, (match) => {
      if (match === match.toUpperCase()) return 'NURAH';
      if (match[0] === match[0].toUpperCase()) return 'Nurah';
      return 'nurah';
    });
  }
  return name;
}

/**
 * Changes any order with model "Nurrah" to "Nurah".
 * Also updates orderNumber if it starts with or contains "NURRAH" (e.g. NURRAH0901 -> NURAH0901).
 */
export function migrateNurrahOrder<T extends { styleCode?: string; orderNumber?: string }>(order: T): T {
  let changed = false;
  let styleCode = order.styleCode;
  let orderNumber = order.orderNumber;

  if (styleCode) {
    const trimmed = styleCode.trim();
    if (/^nurrah$/i.test(trimmed)) {
      styleCode = 'Nurah';
      changed = true;
    } else if (/\bnurrah\b/i.test(trimmed)) {
      styleCode = trimmed.replace(/\bnurrah\b/gi, (match) => {
        if (match === match.toUpperCase()) return 'NURAH';
        if (match[0] === match[0].toUpperCase()) return 'Nurah';
        return 'nurah';
      });
      changed = true;
    }
  }

  if (orderNumber) {
    if (/nurrah/i.test(orderNumber)) {
      orderNumber = orderNumber.replace(/nurrah/gi, (match) => {
        if (match === match.toUpperCase()) return 'NURAH';
        if (match[0] === match[0].toUpperCase()) return 'Nurah';
        return 'nurah';
      });
      changed = true;
    }
  }

  if (!changed) return order;
  return {
    ...order,
    styleCode,
    orderNumber
  };
}

