import React, { useMemo, useState } from 'react';
import { ModelCatalogueItem, ProductionOrder } from '../types';
import {
  BOM_CATEGORIES,
  calculateMaterialRequirements,
  calculateTotalBOMCost,
  exportProcurementMRPToExcel,
  getBOMCategoryMeta,
} from '../utils/bomHelper';
import { isCantDeliver } from '../utils/dateHelper';
import { isCmtOrder, isCmtTag } from '../utils/modelHelper';
import {
  Layers,
  Search,
  Download,
  ScrollText,
  ChevronDown,
  ChevronRight,
  Building2,
  CheckCircle2,
  Edit3,
} from 'lucide-react';

interface BOMPlannerViewProps {
  catalogue: ModelCatalogueItem[];
  orders: ProductionOrder[];
  isReadOnly?: boolean;
  onOpenBOM: (model: ModelCatalogueItem) => void;
  onCreateModelWithBOM?: (styleName: string) => void;
  onOpenModelDetail?: (model: ModelCatalogueItem) => void;
}

export default function BOMPlannerView({
  catalogue,
  orders,
  isReadOnly = false,
  onOpenBOM,
  onOpenModelDetail,
}: BOMPlannerViewProps) {
  const [subView, setSubView] = useState<'mrp' | 'directory'>('mrp');
  const [mrpScope, setMrpScope] = useState<'active_pipeline' | 'pre_sewing'>('active_pipeline');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const scopedOrders = useMemo(() => {
    return (orders || []).filter(o => {
      if (!o || o.isArchived || o.isMissed || isCantDeliver(o) || isCmtOrder(o, undefined, catalogue)) return false;

      const statusLower = (o.status || '').toLowerCase();
      const isFinished =
        Boolean(o.actualFGFinishDate) ||
        statusLower.includes('finish') ||
        statusLower.includes('complete') ||
        statusLower.includes('deliver') ||
        statusLower === 'fg';

      if (isFinished) return false;

      if (mrpScope === 'pre_sewing') {
        const isInSewingOrLater =
          Boolean(o.actualSewingStart) ||
          statusLower.includes('sew');
        return !isInSewingOrLater;
      }

      return true;
    });
  }, [orders, mrpScope, catalogue]);

  const mrpSummary = useMemo(
    () => calculateMaterialRequirements(scopedOrders, catalogue),
    [scopedOrders, catalogue]
  );

  const filteredRequirements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mrpSummary.requirements.filter(req => {
      const catMeta = getBOMCategoryMeta(req.category, req.name);
      if (categoryFilter !== 'ALL' && catMeta.id !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        req.name.toLowerCase().includes(q) ||
        catMeta.label.toLowerCase().includes(q) ||
        (req.specification || '').toLowerCase().includes(q) ||
        (req.supplier || '').toLowerCase().includes(q) ||
        req.modelNames.some(m => m.toLowerCase().includes(q)) ||
        req.poBreakdown.some(p => p.orderNumber.toLowerCase().includes(q))
      );
    });
  }, [mrpSummary.requirements, categoryFilter, searchQuery]);

  const filteredSpend = useMemo(
    () => filteredRequirements.reduce((s, r) => s + r.totalEstimatedCost, 0),
    [filteredRequirements]
  );

  const directoryRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (catalogue || [])
      .map(model => {
        const mUpper = (model.name || '').trim().toUpperCase();
        const matchingActive = scopedOrders.filter(
          o => (o.styleCode || '').trim().toUpperCase() === mUpper || (o.styleCode || '').trim().toUpperCase().includes(mUpper)
        );
        const bomCount = Array.isArray(model.bom) ? model.bom.length : 0;
        const bomCost = bomCount > 0 ? calculateTotalBOMCost(model.bom) : 0;
        const price = model.price || 0;
        const materialPct = price > 0 && bomCost > 0 ? (bomCost / price) * 100 : null;
        const isCmtModel = Array.isArray(model.tags) && model.tags.some(isCmtTag);
        return {
          model,
          bomCount,
          bomCost,
          price,
          materialPct,
          isCmtModel,
          activeOrderCount: matchingActive.length,
        };
      })
      .filter(r => {
        if (!q) return true;
        return (
          r.model.name.toLowerCase().includes(q) ||
          (r.model.bom || []).some(
            b =>
              (b.name || '').toLowerCase().includes(q) ||
              getBOMCategoryMeta(b.category, b.name).label.toLowerCase().includes(q)
          )
        );
      })
      .sort((a, b) => b.activeOrderCount - a.activeOrderCount || b.bomCount - a.bomCount || a.model.name.localeCompare(b.model.name));
  }, [catalogue, scopedOrders, searchQuery]);

  const nonCmtCatalogueCount = useMemo(
    () => (catalogue || []).filter(m => !(Array.isArray(m.tags) && m.tags.some(isCmtTag))).length,
    [catalogue]
  );

  const configuredModelCount = useMemo(
    () => (catalogue || []).filter(m => !(Array.isArray(m.tags) && m.tags.some(isCmtTag)) && Array.isArray(m.bom) && m.bom.length > 0).length,
    [catalogue]
  );

  const toggleExpand = (key: string) => {
    setExpandedKeys(prev => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-4 font-sans antialiased text-slate-800">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 shadow-3xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-600 shadow-3xs shrink-0">
            <Layers size={20} className="stroke-[2.2]" />
          </div>
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                Material BOM &amp; Active PO Needs
              </h2>
              <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-[10.5px] font-bold font-mono">
                {configuredModelCount}/{nonCmtCatalogueCount} models set
              </span>
            </div>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">
              Total materials needed across active production orders based on each model&apos;s Material BOM.
            </p>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <div className="flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200/80 text-xs">
            <button
              type="button"
              onClick={() => setSubView('mrp')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                subView === 'mrp'
                  ? 'bg-white text-purple-800 shadow-3xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Material Needed (POs)
            </button>
            <button
              type="button"
              onClick={() => setSubView('directory')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                subView === 'directory'
                  ? 'bg-white text-purple-800 shadow-3xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Model Material List ({catalogue.length})
            </button>
          </div>

          {subView === 'mrp' && (
            <button
              type="button"
              disabled={mrpSummary.requirements.length === 0}
              onClick={() =>
                exportProcurementMRPToExcel(
                  mrpSummary,
                  mrpScope === 'pre_sewing' ? 'Pre-Sewing (Start & Cutting)' : 'All Active POs'
                )
              }
              className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white shadow-3xs transition-all cursor-pointer"
            >
              <Download size={14} className="stroke-[2.5]" />
              <span>Export (.xlsx)</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-3xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative w-full sm:w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={subView === 'mrp' ? 'Search material, category, supplier, PO#...' : 'Search model or material...'}
              className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold outline-none focus:bg-white focus:border-purple-400"
            />
          </div>

          {subView === 'mrp' && (
            <>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 outline-none cursor-pointer"
              >
                <option value="ALL">All Categories</option>
                {BOM_CATEGORIES.map(cat => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>

              <select
                value={mrpScope}
                onChange={(e) => setMrpScope(e.target.value as 'active_pipeline' | 'pre_sewing')}
                className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 outline-none cursor-pointer"
              >
                <option value="active_pipeline">All Active POs (Start / Cut / Sew)</option>
                <option value="pre_sewing">Upcoming Only (Start / Cutting)</option>
              </select>
            </>
          )}
        </div>

        <div className="text-xs font-semibold text-slate-500 font-mono">
          {subView === 'mrp' ? (
            <span>
              {mrpSummary.coveredOrdersCount} POs covered • Est. Material Spend:{' '}
              <b className="text-purple-900">Rp {filteredSpend.toLocaleString()}</b>
            </span>
          ) : (
            <span>{configuredModelCount} of {nonCmtCatalogueCount} non-CMT models have Material BOM</span>
          )}
        </div>
      </div>

      {/* Content */}
      {subView === 'mrp' ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-3xs overflow-hidden">
          {filteredRequirements.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Layers size={28} className="mx-auto text-purple-300" />
              <h3 className="text-sm font-black text-slate-800">
                {mrpSummary.requirements.length > 0 ? 'No Matching Materials' : 'No Material Requirements Yet'}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {mrpSummary.requirements.length > 0
                  ? 'Try clearing your search or changing the category filter.'
                  : 'Add Material BOM items to your models in the Model Material List or Catalogue Master to calculate total materials needed across active POs.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-3 w-8"></th>
                    <th className="py-3 px-3">Material &amp; Spec</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Supplier</th>
                    <th className="py-3 px-3">Models / POs</th>
                    <th className="py-3 px-3 text-right">Total Needed</th>
                    <th className="py-3 px-3 text-right">Unit Price</th>
                    <th className="py-3 px-4 text-right">Est. Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRequirements.map(req => {
                    const isExpanded = Boolean(expandedKeys[req.key]);
                    const catMeta = getBOMCategoryMeta(req.category, req.name);
                    return (
                      <React.Fragment key={req.key}>
                        <tr
                          onClick={() => toggleExpand(req.key)}
                          className="hover:bg-purple-50/30 transition-colors cursor-pointer"
                        >
                          <td className="py-3 px-3 text-slate-400">
                            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </td>
                          <td className="py-3 px-3">
                            <span className="font-bold text-slate-900 block">{req.name}</span>
                            {req.specification && (
                              <span className="block text-[10px] text-slate-500">{req.specification}</span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${catMeta.badgeBg} ${catMeta.badgeBorder} ${catMeta.badgeText}`}>
                              {catMeta.label}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            {req.supplier ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                                <Building2 size={11} className="text-slate-400 shrink-0" />
                                <span>{req.supplier}</span>
                              </span>
                            ) : (
                              <span className="text-[10.5px] text-slate-400 italic">—</span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black font-mono">
                                {req.poCount} PO{req.poCount > 1 ? 's' : ''}
                              </span>
                              <span className="text-[10px] font-semibold text-slate-500 truncate max-w-[160px]">
                                {req.modelNames.join(', ')}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                            {req.totalRequiredQty.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                            <span className="text-[10px] font-sans font-bold text-slate-500">{req.unit}</span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-slate-600 whitespace-nowrap">
                            Rp {req.unitPrice.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-black text-purple-950 whitespace-nowrap">
                            Rp {req.totalEstimatedCost.toLocaleString()}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={8} className="px-6 py-3">
                              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                                <table className="w-full text-left text-[11px] border-collapse">
                                  <thead>
                                    <tr className="bg-slate-100/70 border-b border-slate-200 text-[9.5px] font-bold uppercase text-slate-500">
                                      <th className="py-1.5 px-3">PO #</th>
                                      <th className="py-1.5 px-3">Model</th>
                                      <th className="py-1.5 px-3">Stage</th>
                                      <th className="py-1.5 px-3 text-right">PO Qty</th>
                                      <th className="py-1.5 px-3 text-right">Cons./pc</th>
                                      <th className="py-1.5 px-3 text-right">Material Needed</th>
                                      <th className="py-1.5 px-3 text-right">Est. Cost</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {req.poBreakdown.map(po => (
                                      <tr key={`${req.key}-${po.orderId}`}>
                                        <td className="py-1.5 px-3 font-mono font-bold text-slate-800">{po.orderNumber}</td>
                                        <td className="py-1.5 px-3 font-semibold text-slate-700">{po.styleCode}</td>
                                        <td className="py-1.5 px-3 text-slate-600">{po.status}</td>
                                        <td className="py-1.5 px-3 text-right font-mono">{po.orderQty.toLocaleString()} pcs</td>
                                        <td className="py-1.5 px-3 text-right font-mono text-slate-500">{po.consumptionPerPc} {req.unit}</td>
                                        <td className="py-1.5 px-3 text-right font-mono font-bold text-slate-900">
                                          {po.requiredQty.toLocaleString(undefined, { maximumFractionDigits: 2 })} {req.unit}
                                        </td>
                                        <td className="py-1.5 px-3 text-right font-mono font-bold text-purple-900">
                                          Rp {po.estimatedCost.toLocaleString()}
                                        </td>
                                      </tr>
                                    ))}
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
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-3xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Model / Style</th>
                  <th className="py-3 px-3 text-center">Material BOM</th>
                  <th className="py-3 px-3 text-right">Material Cost / Pc</th>
                  <th className="py-3 px-3 text-right">Selling Price</th>
                  <th className="py-3 px-3 text-right">Material %</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {directoryRows.map(row => (
                  <tr
                    key={row.model.id}
                    onClick={() => onOpenModelDetail?.(row.model)}
                    className="hover:bg-purple-50/30 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-black text-slate-900">{row.model.name}</td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {row.isCmtModel && row.bomCount === 0 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-50 text-cyan-800 border border-cyan-200 text-[10px] font-black">
                          CMT (No BOM)
                        </span>
                      ) : row.bomCount > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black">
                          <CheckCircle2 size={11} />
                          <span>{row.bomCount} {row.bomCount === 1 ? 'material' : 'materials'}</span>
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-slate-400">Not set</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-black text-purple-900 whitespace-nowrap">
                      {row.bomCost > 0 ? `Rp ${row.bomCost.toLocaleString()}` : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-700 whitespace-nowrap">
                      {row.price > 0 ? `Rp ${row.price.toLocaleString()}` : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold whitespace-nowrap">
                      {row.materialPct !== null ? `${row.materialPct.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onOpenBOM(row.model)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[10.5px] font-black cursor-pointer transition-all"
                      >
                        {row.bomCount > 0 ? <Edit3 size={11} /> : <ScrollText size={11} />}
                        <span>{row.bomCount > 0 ? (isReadOnly ? 'View' : 'Edit Material') : 'Add Material'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
