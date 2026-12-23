import React, { useState, useMemo, useRef, useEffect } from 'react';
import { ModelCatalogueItem, MaterialItem, BOMItem } from '../types';
import {
  BOM_CATEGORIES,
  STANDARD_BOM_UNITS,
  calculateTotalBOMCost,
  calculateBOMItemSubtotal,
  normalizeBOMItem,
  getBOMCategoryMeta,
  getBOMItemUnitPrice,
  getBOMItemSubtotal,
  getBOMItemSpec,
  exportModelBOMToExcel,
  getBOMFingerprint,
} from '../utils/bomHelper';
import {
  X,
  Plus,
  Trash2,
  Edit3,
  Save,
  Check,
  Layers,
  Sparkles,
  Download,
  Copy,
  ChevronDown,
} from 'lucide-react';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface ModelBOMModalProps {
  model: ModelCatalogueItem;
  allModels?: ModelCatalogueItem[];
  materialList?: MaterialItem[];
  onClose: () => void;
  onSave: (updatedBOM: BOMItem[]) => void;
  isReadOnly?: boolean;
}

const DEFAULT_UNIT_BY_CATEGORY: Record<string, string> = {
  fabric: 'meter',
  lining: 'meter',
  interlining: 'meter',
  accessories: 'pcs',
  thread: 'cone',
  label: 'pcs',
  packaging: 'pcs',
  other: 'pcs',
};

export default function ModelBOMModal({
  model,
  allModels = [],
  materialList = [],
  onClose,
  onSave,
  isReadOnly = false,
}: ModelBOMModalProps) {
  const [items, setItems] = useState<BOMItem[]>(() => {
    return Array.isArray(model.bom) ? model.bom.map(normalizeBOMItem) : [];
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [showCopyDrawer, setShowCopyDrawer] = useState(false);
  const [copySourceId, setCopySourceId] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showMaterialDropdown, setShowMaterialDropdown] = useState(false);
  const [showAllInDropdown, setShowAllInDropdown] = useState(false);
  const materialPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (materialPickerRef.current && !materialPickerRef.current.contains(event.target as Node)) {
        setShowMaterialDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Material form state
  const [formData, setFormData] = useState<Partial<BOMItem>>({
    category: 'fabric',
    name: '',
    specification: '',
    supplier: '',
    consumption: 1,
    unit: 'meter',
    unitPrice: 0,
    notes: '',
  });

  useEscapeKey(onClose, true);

  const initialFingerprint = useMemo(
    () => getBOMFingerprint(Array.isArray(model.bom) ? model.bom : []),
    [model.bom]
  );
  const currentFingerprint = useMemo(() => getBOMFingerprint(items), [items]);
  const hasUnsavedChanges = initialFingerprint !== currentFingerprint;

  const totalCost = calculateTotalBOMCost(items);
  const sellingPrice = model.price || 0;
  const materialCostRatio = sellingPrice > 0 ? (totalCost / sellingPrice) * 100 : 0;
  const estimatedGrossMargin = sellingPrice > 0 ? sellingPrice - totalCost : 0;

  const copyableModels = useMemo(() => {
    return (allModels || []).filter(
      m => m.id !== model.id && Array.isArray(m.bom) && m.bom.length > 0
    );
  }, [allModels, model.id]);

  const presentCategories = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach(raw => {
      const meta = getBOMCategoryMeta(raw.category, raw.name);
      counts.set(meta.id, (counts.get(meta.id) || 0) + 1);
    });
    return BOM_CATEGORIES.filter(c => counts.has(c.id)).map(c => ({
      ...c,
      count: counts.get(c.id) || 0,
    }));
  }, [items]);

  const displayedItems = useMemo(() => {
    if (categoryFilter === 'ALL') return items;
    return items.filter(raw => getBOMCategoryMeta(raw.category, raw.name).id === categoryFilter);
  }, [items, categoryFilter]);

  const unitOptions = useMemo(() => {
    const currentUnit = (formData.unit || '').trim();
    if (currentUnit && !STANDARD_BOM_UNITS.includes(currentUnit)) {
      return [currentUnit, ...STANDARD_BOM_UNITS];
    }
    return STANDARD_BOM_UNITS;
  }, [formData.unit]);

  const handleStartAdd = () => {
    if (isReadOnly) return;
    const initialCat = categoryFilter !== 'ALL' ? categoryFilter : 'fabric';
    setFormData({
      id: `bom-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      category: initialCat,
      name: '',
      specification: '',
      supplier: '',
      consumption: 1,
      unit: DEFAULT_UNIT_BY_CATEGORY[initialCat] || 'pcs',
      unitPrice: 0,
      notes: '',
    });
    setEditingId(null);
    setShowCopyDrawer(false);
    setShowMaterialDropdown(false);
    setShowAllInDropdown(false);
    setIsAddingNew(true);
  };

  const handleStartEdit = (rawItem: BOMItem) => {
    if (isReadOnly) return;
    const norm = normalizeBOMItem(rawItem);
    setFormData({ ...norm });
    setEditingId(norm.id);
    setShowCopyDrawer(false);
    setShowMaterialDropdown(false);
    setShowAllInDropdown(false);
    setIsAddingNew(false);
  };

  const handleCategoryChange = (nextCategory: string) => {
    setFormData(prev => {
      const prevCat = prev.category || 'fabric';
      const prevDefaultUnit = DEFAULT_UNIT_BY_CATEGORY[prevCat] || 'pcs';
      const nextDefaultUnit = DEFAULT_UNIT_BY_CATEGORY[nextCategory] || 'pcs';
      const shouldUpdateUnit = !editingId && (!prev.unit || prev.unit === prevDefaultUnit);
      return {
        ...prev,
        category: nextCategory,
        unit: shouldUpdateUnit ? nextDefaultUnit : prev.unit,
      };
    });
  };

  const handleSelectMaterialFromList = (mat: MaterialItem) => {
    const catId = getBOMCategoryMeta(mat.category, mat.name).id;
    const combinedSpec = [mat.specification, mat.color].filter(Boolean).join(' • ');
    setFormData(prev => ({
      ...prev,
      category: catId,
      itemCode: mat.code || undefined,
      name: mat.name,
      specification: combinedSpec,
      supplier: mat.supplier || '',
      unit: mat.unit || DEFAULT_UNIT_BY_CATEGORY[catId] || 'pcs',
      unitPrice: Number(mat.unitPrice) || 0,
    }));
    setShowMaterialDropdown(false);
    setShowAllInDropdown(false);
  };

  const suggestedMaterials = useMemo(() => {
    if (!Array.isArray(materialList) || materialList.length === 0) return [];
    const selectedCat = formData.category || 'fabric';
    const q = showAllInDropdown ? '' : (formData.name || '').trim().toLowerCase();

    const filtered = materialList.filter(mat => {
      if (!q) return true;
      const catLabel = getBOMCategoryMeta(mat.category, mat.name).label.toLowerCase();
      return (
        mat.name.toLowerCase().includes(q) ||
        catLabel.includes(q) ||
        (mat.code || '').toLowerCase().includes(q) ||
        (mat.specification || '').toLowerCase().includes(q) ||
        (mat.color || '').toLowerCase().includes(q) ||
        (mat.supplier || '').toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const aMatch = getBOMCategoryMeta(a.category, a.name).id === selectedCat ? 0 : 1;
      const bMatch = getBOMCategoryMeta(b.category, b.name).id === selectedCat ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.name.localeCompare(b.name);
    });
  }, [materialList, formData.category, formData.name, showAllInDropdown]);

  const handleDeleteItem = (id: string) => {
    if (isReadOnly) return;
    const nextItems = items.filter(it => it.id !== id).map(normalizeBOMItem);
    setItems(nextItems);
    if (editingId === id) {
      setEditingId(null);
    }
  };

  const buildFormItem = (): BOMItem | null => {
    if (!formData.name?.trim()) return null;
    const consumption = Math.max(0, Number(formData.consumption) || 0);
    const unitPrice = Math.max(0, Number(formData.unitPrice) || 0);
    const subtotalCost = calculateBOMItemSubtotal(consumption, unitPrice);

    return normalizeBOMItem({
      id: editingId || formData.id || `bom-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      category: formData.category || 'fabric',
      itemCode: formData.itemCode?.trim() || undefined,
      name: formData.name.trim(),
      specification: formData.specification?.trim() || undefined,
      supplier: formData.supplier?.trim() || undefined,
      consumption,
      unit: formData.unit || 'meter',
      unitPrice,
      subtotalCost,
      notes: formData.notes?.trim() || undefined,
    });
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const newItem = buildFormItem();
    if (!newItem) return;

    const nextItems = editingId
      ? items.map(it => (it.id === editingId ? newItem : it))
      : [...items, newItem];

    setItems(nextItems.map(normalizeBOMItem));
    setEditingId(null);
    setIsAddingNew(false);
    setShowMaterialDropdown(false);
    setShowAllInDropdown(false);
  };

  const handleApplyCopyFromModel = () => {
    if (isReadOnly || !copySourceId) return;
    const source = copyableModels.find(m => m.id === copySourceId);
    if (!source || !Array.isArray(source.bom)) return;

    const cloned = source.bom.map((raw, idx) => {
      const norm = normalizeBOMItem(raw);
      return {
        ...norm,
        id: `bom-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
      };
    });
    setItems(cloned);
    setCategoryFilter('ALL');
    setShowCopyDrawer(false);
    setCopySourceId('');
  };

  const handleAddMainFabricPreset = () => {
    if (isReadOnly) return;
    setFormData({
      id: `bom-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      category: 'fabric',
      name: 'Main Fabric',
      specification: '',
      supplier: '',
      consumption: 1.5,
      unit: 'meter',
      unitPrice: 45000,
      notes: '',
    });
    setEditingId(null);
    setIsAddingNew(true);
  };

  const handleSaveAll = () => {
    if (isReadOnly) return;
    let nextItems = items;
    if ((isAddingNew || editingId) && formData.name?.trim()) {
      const pendingItem = buildFormItem();
      if (pendingItem) {
        nextItems = editingId
          ? items.map(it => (it.id === editingId ? pendingItem : it))
          : [...items, pendingItem];
      }
    }
    const normalized = nextItems.map(normalizeBOMItem);
    if (getBOMFingerprint(normalized) !== initialFingerprint) {
      onSave(normalized);
    }
    onClose();
  };

  const selectedCatId = formData.category || 'fabric';
  const namePlaceholder =
    selectedCatId === 'accessories'
      ? 'e.g. YKK Zipper 50cm, Kancing Mutiara, Elastic Band'
      : selectedCatId === 'label'
      ? 'e.g. Woven Main Label, Care Label, Hangtag'
      : selectedCatId === 'packaging'
      ? 'e.g. Polybag OPP, Hardbox, Tissue Paper'
      : selectedCatId === 'thread'
      ? 'e.g. Benang Jahit Astra 40/2, Benang Obras'
      : 'e.g. Rayon Twill 30s, Ceruty Babydoll, Cotton Combed 24s';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bom-modal-title"
        className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-4xl flex flex-col max-h-[92vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-r from-purple-900 via-indigo-900 to-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3.5">
            <div className="w-11 h-11 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20 text-purple-300 shadow-inner">
              <Layers size={22} className="stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-purple-300 bg-purple-500/30 px-2 py-0.5 rounded-md border border-purple-400/30">
                  Material BOM
                </span>
                <span className="text-xs text-slate-300 font-mono">
                  {items.length} {items.length === 1 ? 'material' : 'materials'}
                </span>
                {hasUnsavedChanges && !isReadOnly && (
                  <span className="text-[10px] font-black uppercase tracking-wider bg-amber-400 text-slate-950 px-2 py-0.5 rounded-md">
                    Unsaved
                  </span>
                )}
              </div>
              <h2 id="bom-modal-title" className="text-xl font-black tracking-tight text-white mt-1">
                {model.name}
              </h2>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {!isReadOnly && copyableModels.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowCopyDrawer(prev => !prev);
                  setIsAddingNew(false);
                  setEditingId(null);
                }}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                  showCopyDrawer
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-white/10 hover:bg-white/20 border-white/20 text-white'
                }`}
                title="Copy material list from another model"
              >
                <Copy size={13} />
                <span className="hidden sm:inline">Copy BOM</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => exportModelBOMToExcel(model, items)}
              disabled={items.length === 0}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white transition-all cursor-pointer flex items-center space-x-1.5 disabled:opacity-40"
              title="Export Material BOM to Excel"
            >
              <Download size={14} />
              <span className="hidden sm:inline">Export Excel</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition-all cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Cost Summary Bar */}
        <div className="bg-slate-50 border-b border-slate-200/80 px-6 py-3.5 shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-3xs">
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">
              Material Cost / Pcs
            </span>
            <span className="text-base font-black text-purple-700 font-mono block mt-0.5">
              Rp {totalCost.toLocaleString()}
            </span>
          </div>

          <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-3xs">
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">
              Selling Price
            </span>
            <span className="text-base font-black text-slate-800 font-mono block mt-0.5">
              {sellingPrice > 0 ? `Rp ${sellingPrice.toLocaleString()}` : 'Not set'}
            </span>
          </div>

          <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-3xs">
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">
              Material Cost %
            </span>
            <span className={`text-base font-black font-mono block mt-0.5 ${
              materialCostRatio > 65 ? 'text-rose-600' : materialCostRatio > 45 ? 'text-amber-600' : 'text-emerald-600'
            }`}>
              {sellingPrice > 0 ? `${materialCostRatio.toFixed(1)}%` : '—'}
            </span>
          </div>

          <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-3xs">
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">
              Margin After Material
            </span>
            <span className={`text-base font-black font-mono block mt-0.5 ${
              estimatedGrossMargin >= 0 ? 'text-emerald-700' : 'text-rose-600'
            }`}>
              {sellingPrice > 0 ? `Rp ${estimatedGrossMargin.toLocaleString()}` : '—'}
            </span>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="px-6 py-2.5 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {presentCategories.length > 1 ? (
            <div className="flex items-center flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('ALL')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  categoryFilter === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All ({items.length})
              </button>
              {presentCategories.map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                    categoryFilter === cat.id
                      ? 'bg-purple-600 text-white border-purple-600'
                      : `${cat.badgeBg} ${cat.badgeBorder} ${cat.badgeText} hover:opacity-80`
                  }`}
                >
                  {cat.label} ({cat.count})
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs font-bold text-slate-500">
              Define material consumption and price per garment unit
            </span>
          )}

          {!isReadOnly && !isAddingNew && !editingId && (
            <button
              type="button"
              onClick={handleStartAdd}
              className="px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center space-x-1.5 shadow-3xs transition-all cursor-pointer shrink-0"
            >
              <Plus size={14} />
              <span>Add Material</span>
            </button>
          )}
        </div>

        {/* Main Content Area */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {/* Copy BOM Drawer */}
          {showCopyDrawer && !isReadOnly && (
            <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase text-indigo-900 tracking-wider flex items-center gap-1.5">
                  <Copy size={14} className="text-indigo-600" />
                  <span>Copy Material List from Another Model</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowCopyDrawer(false)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <select
                  value={copySourceId}
                  onChange={(e) => setCopySourceId(e.target.value)}
                  className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-indigo-400"
                >
                  <option value="">Select model...</option>
                  {copyableModels.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.bom?.length || 0} items • Rp {calculateTotalBOMCost(m.bom).toLocaleString()})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!copySourceId}
                  onClick={handleApplyCopyFromModel}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Check size={14} />
                  <span>Copy Material List</span>
                </button>
              </div>
            </div>
          )}

          {/* Add / Edit Material Form */}
          {(isAddingNew || editingId) && (
            <form onSubmit={handleSaveForm} className="p-4 sm:p-5 rounded-2xl bg-purple-50/60 border border-purple-200/90 shadow-sm animate-in fade-in duration-150">
              <div className="flex items-center justify-between mb-3.5 pb-2 border-b border-purple-200/50">
                <span className="text-xs font-black uppercase text-purple-900 tracking-wider flex items-center space-x-1.5">
                  <Sparkles size={14} className="text-purple-600" />
                  <span>{editingId ? 'Edit Material' : 'Add Material'}</span>
                </span>
                <button
                  type="button"
                  onClick={() => { setIsAddingNew(false); setEditingId(null); }}
                  className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Category *
                  </label>
                  <select
                    value={formData.category || 'fabric'}
                    onChange={e => handleCategoryChange(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                    required
                  >
                    {BOM_CATEGORIES.map(cat => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2 relative" ref={materialPickerRef}>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10.5px] font-bold uppercase text-slate-500">
                      Material Name *
                    </label>
                    {materialList.length > 0 && (
                      <span className="text-[10px] font-bold text-purple-600">
                        Select from Material List ({materialList.length}) or type
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      placeholder={namePlaceholder}
                      value={formData.name || ''}
                      onFocus={() => {
                        if (materialList.length > 0) {
                          setShowAllInDropdown(false);
                          setShowMaterialDropdown(true);
                        }
                      }}
                      onChange={e => {
                        setFormData(prev => ({ ...prev, name: e.target.value }));
                        if (materialList.length > 0) {
                          setShowAllInDropdown(false);
                          setShowMaterialDropdown(true);
                        }
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Escape' && showMaterialDropdown) {
                          e.stopPropagation();
                          setShowMaterialDropdown(false);
                        }
                      }}
                      className={`w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none ${
                        materialList.length > 0 ? 'pr-9' : ''
                      }`}
                      required
                    />
                    {materialList.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowAllInDropdown(true);
                          setShowMaterialDropdown(prev => !prev);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-purple-700 hover:bg-purple-50 transition-colors cursor-pointer"
                        title="Browse Material List"
                      >
                        <ChevronDown size={15} />
                      </button>
                    )}
                  </div>

                  {showMaterialDropdown && materialList.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1.5 bg-white rounded-2xl border border-slate-200 shadow-xl z-30 max-h-60 overflow-y-auto divide-y divide-slate-100">
                      {suggestedMaterials.length === 0 ? (
                        <div className="px-3.5 py-3 text-[11px] text-slate-500 flex items-center justify-between gap-2">
                          <span>No material in Material List matches &ldquo;{formData.name}&rdquo;.</span>
                          <button
                            type="button"
                            onClick={() => setShowAllInDropdown(true)}
                            className="text-purple-700 font-bold hover:underline shrink-0 cursor-pointer"
                          >
                            Show all ({materialList.length})
                          </button>
                        </div>
                      ) : (
                        suggestedMaterials.map(mat => {
                          const catMeta = getBOMCategoryMeta(mat.category, mat.name);
                          const price = Number(mat.unitPrice) || 0;
                          const specLine = [mat.specification, mat.color, mat.supplier].filter(Boolean).join(' • ');
                          return (
                            <button
                              key={mat.id}
                              type="button"
                              onClick={() => handleSelectMaterialFromList(mat)}
                              className="w-full px-3.5 py-2.5 text-left hover:bg-purple-50/70 transition-colors flex items-center justify-between gap-2.5 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-xs text-slate-900 truncate">{mat.name}</span>
                                  {mat.code && (
                                    <span className="text-[10px] font-mono text-slate-400 shrink-0">{mat.code}</span>
                                  )}
                                </div>
                                {specLine && (
                                  <div className="text-[10px] text-slate-500 truncate mt-0.5">{specLine}</div>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase border ${catMeta.badgeBg} ${catMeta.badgeBorder} ${catMeta.badgeText}`}>
                                  {catMeta.label}
                                </span>
                                <span className="text-[10.5px] font-mono font-bold text-purple-900">
                                  {price > 0 ? `Rp ${price.toLocaleString()}/${mat.unit}` : mat.unit}
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Specification (Width / GSM / Size / Color Note)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Width 150cm 180gsm, Gold #04, 15mm"
                    value={formData.specification || ''}
                    onChange={e => setFormData(prev => ({ ...prev, specification: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Supplier
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. PT Kahatex, Mitra Tekstil"
                    value={formData.supplier || ''}
                    onChange={e => setFormData(prev => ({ ...prev, supplier: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Consumption / Pcs *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="e.g. 2.5"
                    value={formData.consumption ?? ''}
                    onChange={e => setFormData(prev => ({ ...prev, consumption: parseFloat(e.target.value) || 0 }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none font-mono"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Unit *
                  </label>
                  <select
                    value={formData.unit}
                    onChange={e => setFormData(prev => ({ ...prev, unit: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                    required
                  >
                    {unitOptions.map(u => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Price per Unit (Rp) *
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    placeholder="e.g. 35000"
                    value={formData.unitPrice ?? ''}
                    onChange={e => setFormData(prev => ({ ...prev, unitPrice: parseFloat(e.target.value) || 0 }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none font-mono"
                    required
                  />
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-purple-200/50 flex items-center justify-between">
                <div className="text-xs">
                  <span className="text-slate-500">Material Cost / Pcs: </span>
                  <span className="font-mono font-black text-purple-900 text-sm">
                    Rp {calculateBOMItemSubtotal(Number(formData.consumption) || 0, Number(formData.unitPrice) || 0).toLocaleString()}
                  </span>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => { setIsAddingNew(false); setEditingId(null); }}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-700 text-white shadow-3xs transition-all cursor-pointer flex items-center space-x-1"
                  >
                    <Check size={14} />
                    <span>{editingId ? 'Update Material' : 'Add Material'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Material List Table */}
          {items.length === 0 ? (
            <div className="text-center py-12 px-4 border-2 border-dashed border-slate-200 rounded-3xl bg-slate-50/50">
              <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100">
                <Layers size={28} />
              </div>
              <h3 className="text-base font-black text-slate-800">No material added yet</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 mb-5">
                Start by adding fabric, accessories, or other material consumption and price per piece for <b>{model.name}</b>.
              </p>

              {!isReadOnly && (
                <div className="flex items-center justify-center flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleStartAdd}
                    className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center space-x-2 shadow-3xs transition-all cursor-pointer"
                  >
                    <Plus size={15} />
                    <span>Add Material</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddMainFabricPreset}
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold inline-flex items-center space-x-1.5 transition-all cursor-pointer"
                  >
                    <span>+ Quick Template (Main Fabric)</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-3xs bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 tracking-wider">
                      <th className="py-2.5 px-4">Material &amp; Spec</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3 text-right">Consumption</th>
                      <th className="py-2.5 px-3 text-right">Unit Price</th>
                      <th className="py-2.5 px-4 text-right">Subtotal / Pcs</th>
                      {!isReadOnly && <th className="py-2.5 px-3 text-center w-20">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedItems.map(rawItem => {
                      const item = normalizeBOMItem(rawItem);
                      const catMeta = getBOMCategoryMeta(item.category, item.name);
                      const specText = getBOMItemSpec(item);
                      const unitPrice = getBOMItemUnitPrice(item);
                      const subtotal = getBOMItemSubtotal(item);

                      return (
                        <tr key={item.id} className="hover:bg-purple-50/30 transition-colors">
                          <td className="py-2.5 px-4">
                            <div className="font-bold text-slate-800">{item.name}</div>
                            {specText && (
                              <div className="text-[10px] text-slate-500">{specText}</div>
                            )}
                            {item.supplier && (
                              <div className="text-[9.5px] text-slate-400">Supplier: {item.supplier}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${catMeta.badgeBg} ${catMeta.badgeBorder} ${catMeta.badgeText}`}>
                              {catMeta.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-700 whitespace-nowrap">
                            {item.consumption} <span className="text-[10px] text-slate-400 font-sans">{item.unit}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-700 whitespace-nowrap">
                            Rp {unitPrice.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-black text-purple-950 whitespace-nowrap">
                            Rp {subtotal.toLocaleString()}
                          </td>
                          {!isReadOnly && (
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              <div className="flex items-center justify-center space-x-1">
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(item)}
                                  className="p-1 rounded-lg text-slate-400 hover:text-purple-600 hover:bg-purple-50 transition-all cursor-pointer"
                                  title="Edit Material"
                                >
                                  <Edit3 size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteItem(item.id)}
                                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer"
                                  title="Delete Material"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50/80 border-t-2 border-slate-200 font-black text-slate-900">
                      <td colSpan={4} className="py-3 px-4 text-right uppercase text-[11px] tracking-wider">
                        Total Material Cost per Unit:
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-sm text-purple-900 whitespace-nowrap">
                        Rp {totalCost.toLocaleString()}
                      </td>
                      {!isReadOnly && <td></td>}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 flex-wrap shrink-0">
          <div className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
            <span>
              {items.length} {items.length === 1 ? 'material' : 'materials'} • Total: <b className="text-purple-900 font-mono">Rp {totalCost.toLocaleString()}</b>/pc
            </span>
            {(hasUnsavedChanges || ((isAddingNew || editingId) && Boolean(formData.name?.trim()))) && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold">
                Unsaved changes — click Save Material BOM
              </span>
            )}
          </div>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 transition-all cursor-pointer"
            >
              Close
            </button>
            {!isReadOnly && (
              <button
                type="button"
                onClick={handleSaveAll}
                className="px-5 py-2 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-700 text-white shadow-3xs transition-all cursor-pointer flex items-center space-x-1.5"
              >
                <Save size={14} />
                <span>Save Material BOM</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
