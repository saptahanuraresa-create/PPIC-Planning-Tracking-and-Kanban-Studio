import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { MaterialItem } from '../types';
import {
  BOM_CATEGORIES,
  STANDARD_BOM_UNITS,
  getBOMCategoryMeta,
} from '../utils/bomHelper';
import {
  Layers,
  Search,
  Plus,
  Edit3,
  Trash2,
  Download,
  X,
  Check,
  Building2,
  Sparkles,
  Copy,
} from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface MaterialCatalogueViewProps {
  materials: MaterialItem[];
  onSaveMaterials: (nextMaterials: MaterialItem[]) => void;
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

export default function MaterialCatalogueView({
  materials = [],
  onSaveMaterials,
  isReadOnly = false,
}: MaterialCatalogueViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'name_asc' | 'category' | 'price_desc' | 'price_asc'>('newest');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MaterialItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaterialItem | null>(null);

  const [formData, setFormData] = useState<Partial<MaterialItem>>({
    category: 'fabric',
    code: '',
    name: '',
    specification: '',
    color: '',
    supplier: '',
    unit: 'meter',
    unitPrice: 0,
    notes: '',
  });

  useEscapeKey(() => setIsModalOpen(false), isModalOpen);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    materials.forEach(item => {
      const catId = getBOMCategoryMeta(item.category, item.name).id;
      counts.set(catId, (counts.get(catId) || 0) + 1);
    });
    return counts;
  }, [materials]);

  const filteredMaterials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = materials.filter(item => {
      const catMeta = getBOMCategoryMeta(item.category, item.name);
      if (categoryFilter !== 'ALL' && catMeta.id !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        catMeta.label.toLowerCase().includes(q) ||
        (item.code || '').toLowerCase().includes(q) ||
        (item.specification || '').toLowerCase().includes(q) ||
        (item.color || '').toLowerCase().includes(q) ||
        (item.supplier || '').toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      if (sortBy === 'category') {
        const catA = getBOMCategoryMeta(a.category, a.name).label;
        const catB = getBOMCategoryMeta(b.category, b.name).label;
        return catA.localeCompare(catB) || a.name.localeCompare(b.name);
      }
      if (sortBy === 'price_desc') return (Number(b.unitPrice) || 0) - (Number(a.unitPrice) || 0);
      if (sortBy === 'price_asc') return (Number(a.unitPrice) || 0) - (Number(b.unitPrice) || 0);
      const tA = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const tB = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return tB - tA;
    });
  }, [materials, categoryFilter, searchQuery, sortBy]);

  const unitOptions = useMemo(() => {
    const currentUnit = (formData.unit || '').trim();
    if (currentUnit && !STANDARD_BOM_UNITS.includes(currentUnit)) {
      return [currentUnit, ...STANDARD_BOM_UNITS];
    }
    return STANDARD_BOM_UNITS;
  }, [formData.unit]);

  const handleOpenAdd = () => {
    if (isReadOnly) return;
    const defaultCat = categoryFilter !== 'ALL' ? categoryFilter : 'fabric';
    setEditingItem(null);
    setFormData({
      category: defaultCat,
      code: '',
      name: '',
      specification: '',
      color: '',
      supplier: '',
      unit: DEFAULT_UNIT_BY_CATEGORY[defaultCat] || 'pcs',
      unitPrice: 0,
      notes: '',
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item: MaterialItem) => {
    if (isReadOnly) return;
    setEditingItem(item);
    setFormData({
      ...item,
      category: getBOMCategoryMeta(item.category, item.name).id,
      unit: item.unit || 'pcs',
      unitPrice: Number(item.unitPrice) || 0,
    });
    setIsModalOpen(true);
  };

  const handleDuplicate = (item: MaterialItem) => {
    if (isReadOnly) return;
    setEditingItem(null);
    setFormData({
      ...item,
      id: undefined,
      name: `${item.name} (Copy)`,
      code: item.code ? `${item.code}-COPY` : '',
      category: getBOMCategoryMeta(item.category, item.name).id,
      unit: item.unit || 'pcs',
      unitPrice: Number(item.unitPrice) || 0,
    });
    setIsModalOpen(true);
  };

  const handleCategoryChange = (nextCategory: string) => {
    setFormData(prev => {
      const prevCat = prev.category || 'fabric';
      const prevDefaultUnit = DEFAULT_UNIT_BY_CATEGORY[prevCat] || 'pcs';
      const nextDefaultUnit = DEFAULT_UNIT_BY_CATEGORY[nextCategory] || 'pcs';
      const shouldUpdateUnit = !editingItem && (!prev.unit || prev.unit === prevDefaultUnit);
      return {
        ...prev,
        category: nextCategory,
        unit: shouldUpdateUnit ? nextDefaultUnit : prev.unit,
      };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !formData.name?.trim()) return;

    const nowIso = new Date().toISOString();
    const cleanPrice = Math.max(0, Number(formData.unitPrice) || 0);

    const nextItem: MaterialItem = {
      id: editingItem?.id || `mat-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      code: formData.code?.trim() || undefined,
      name: formData.name.trim(),
      category: formData.category || 'fabric',
      specification: formData.specification?.trim() || undefined,
      color: formData.color?.trim() || undefined,
      supplier: formData.supplier?.trim() || undefined,
      unit: (formData.unit || 'pcs').trim(),
      unitPrice: cleanPrice,
      notes: formData.notes?.trim() || undefined,
      createdAt: editingItem?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (editingItem) {
      onSaveMaterials(materials.map(m => (m.id === editingItem.id ? nextItem : m)));
    } else {
      onSaveMaterials([nextItem, ...materials]);
    }
    setIsModalOpen(false);
    setEditingItem(null);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget || isReadOnly) return;
    onSaveMaterials(materials.filter(m => m.id !== deleteTarget.id));
    setDeleteTarget(null);
  };

  const handleExportExcel = () => {
    if (filteredMaterials.length === 0) return;
    const todayStr = new Date().toISOString().split('T')[0];
    const header = [
      'No',
      'Code',
      'Material Name',
      'Category',
      'Specification',
      'Color',
      'Supplier',
      'Unit',
      'Price / Unit (IDR)',
      'Notes',
    ];
    const rows = filteredMaterials.map((item, idx) => [
      idx + 1,
      item.code || '',
      item.name,
      getBOMCategoryMeta(item.category, item.name).label,
      item.specification || '',
      item.color || '',
      item.supplier || '',
      item.unit,
      Number(item.unitPrice) || 0,
      item.notes || '',
    ]);

    const ws = XLSX.utils.aoa_to_sheet([
      ['ISA GARMENT - MASTER MATERIAL LIST'],
      [`Export Date: ${todayStr}`, `Total Items: ${filteredMaterials.length}`],
      [],
      header,
      ...rows,
    ]);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 14 },
      { wch: 30 },
      { wch: 18 },
      { wch: 26 },
      { wch: 16 },
      { wch: 22 },
      { wch: 10 },
      { wch: 18 },
      { wch: 28 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Material_List');
    XLSX.writeFile(wb, `ISA_Material_List_${todayStr}.xlsx`);
  };

  const selectedCatId = formData.category || 'fabric';
  const namePlaceholder =
    selectedCatId === 'accessories'
      ? 'e.g. YKK Zipper 50cm, Kancing Mutiara, Elastic Band'
      : selectedCatId === 'lining'
      ? 'e.g. Furing Hero, Roberto Cavalli Silk'
      : selectedCatId === 'interlining'
      ? 'e.g. Kain Keras Kufner, Fiselin 101'
      : selectedCatId === 'thread'
      ? 'e.g. Benang Jahit Astra 40/2, Benang Obras'
      : selectedCatId === 'label'
      ? 'e.g. Woven Main Label, Care Label, Hangtag'
      : selectedCatId === 'packaging'
      ? 'e.g. Polybag OPP 30x40, Hardbox, Tissue Paper'
      : 'e.g. Rayon Twill 30s, Ceruty Babydoll, Cotton Combed 24s';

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
                Material List
              </h2>
              <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-[10.5px] font-bold font-mono">
                {materials.length} {materials.length === 1 ? 'material' : 'materials'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">
              Master list of fabrics, accessories, trims, labels, and packaging materials.
            </p>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            disabled={filteredMaterials.length === 0}
            onClick={handleExportExcel}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white shadow-3xs transition-all cursor-pointer"
          >
            <Download size={14} className="stroke-[2.5]" />
            <span>Export (.xlsx)</span>
          </button>

          {!isReadOnly && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-700 text-white shadow-3xs transition-all cursor-pointer"
            >
              <Plus size={14} className="stroke-[2.5]" />
              <span>Add Material</span>
            </button>
          )}
        </div>
      </div>

      {/* Search, Category Filters & Sort */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-3xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative w-full sm:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search material name, code, spec, supplier..."
              className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold outline-none focus:bg-white focus:border-purple-400"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 outline-none cursor-pointer"
            >
              <option value="newest">Recently Updated</option>
              <option value="name_asc">Name (A–Z)</option>
              <option value="category">Category</option>
              <option value="price_desc">Price (High–Low)</option>
              <option value="price_asc">Price (Low–High)</option>
            </select>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex items-center flex-wrap gap-1.5 pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              categoryFilter === 'ALL'
                ? 'bg-slate-900 text-white shadow-3xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            All ({materials.length})
          </button>
          {BOM_CATEGORIES.map(cat => {
            const count = categoryCounts.get(cat.id) || 0;
            const isActive = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-purple-600 text-white border-purple-600 shadow-3xs'
                    : count > 0
                    ? `${cat.badgeBg} ${cat.badgeBorder} ${cat.badgeText} hover:opacity-85`
                    : 'bg-white text-slate-400 border-slate-200 hover:text-slate-600 hover:border-slate-300'
                }`}
              >
                {cat.label}{count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Material List Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-3xs overflow-hidden">
        {filteredMaterials.length === 0 ? (
          <div className="p-12 text-center space-y-2.5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-purple-50 text-purple-500 flex items-center justify-center border border-purple-100">
              <Layers size={26} />
            </div>
            <h3 className="text-sm sm:text-base font-black text-slate-800">
              {materials.length > 0 ? 'No matching materials found' : 'No materials added yet'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {materials.length > 0
                ? 'Try clearing your search or switching to All categories.'
                : 'Start building your master material list by adding fabrics, accessories, thread, labels, or packaging.'}
            </p>
            {materials.length === 0 && !isReadOnly && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleOpenAdd}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black shadow-3xs transition-all cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Add First Material</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Material &amp; Spec</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Supplier</th>
                  <th className="py-3 px-3 text-center">Unit</th>
                  <th className="py-3 px-4 text-right">Price / Unit</th>
                  {!isReadOnly && <th className="py-3 px-4 text-right w-28">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMaterials.map(item => {
                  const catMeta = getBOMCategoryMeta(item.category, item.name);
                  const price = Number(item.unitPrice) || 0;
                  return (
                    <tr key={item.id} className="hover:bg-purple-50/30 transition-colors">
                      <td className="py-3 px-4 font-mono text-[11px] font-bold text-slate-500 whitespace-nowrap">
                        {item.code || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{item.name}</div>
                        {(item.specification || item.color) && (
                          <div className="text-[10.5px] text-slate-500 mt-0.5">
                            {[item.specification, item.color ? `Color: ${item.color}` : '']
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        )}
                        {item.notes && (
                          <div className="text-[10px] text-slate-400 italic mt-0.5">{item.notes}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${catMeta.badgeBg} ${catMeta.badgeBorder} ${catMeta.badgeText}`}>
                          {catMeta.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {item.supplier ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                            <Building2 size={11} className="text-slate-400 shrink-0" />
                            <span>{item.supplier}</span>
                          </span>
                        ) : (
                          <span className="text-[10.5px] text-slate-400 italic">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-bold">
                          {item.unit}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-purple-950 whitespace-nowrap">
                        {price > 0 ? `Rp ${price.toLocaleString()}` : '—'}
                      </td>
                      {!isReadOnly && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleDuplicate(item)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-all cursor-pointer"
                              title="Duplicate Material"
                            >
                              <Copy size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(item)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-purple-600 hover:bg-purple-50 transition-all cursor-pointer"
                              title="Edit Material"
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer"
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
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Material Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-gradient-to-r from-purple-900 via-indigo-900 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-purple-200">
                  <Sparkles size={17} />
                </div>
                <div>
                  <h3 className="text-base font-black tracking-tight">
                    {editingItem ? 'Edit Material' : 'Add New Material'}
                  </h3>
                  <p className="text-[11px] text-purple-200/80">
                    Choose a category and enter material details
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Category *
                  </label>
                  <select
                    value={formData.category || 'fabric'}
                    onChange={(e) => handleCategoryChange(e.target.value)}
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

                <div className="sm:col-span-2">
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Material Name *
                  </label>
                  <input
                    type="text"
                    autoFocus
                    placeholder={namePlaceholder}
                    value={formData.name || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Code / SKU
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. FAB-001"
                    value={formData.code || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, code: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Specification (Width / GSM / Size)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Width 150cm 180gsm, 15mm, #04"
                    value={formData.specification || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, specification: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Color / Shade
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Black, Ivory, Gold"
                    value={formData.color || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, color: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Supplier
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. PT Kahatex, Mitra Tekstil"
                    value={formData.supplier || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, supplier: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Unit *
                  </label>
                  <select
                    value={formData.unit || 'pcs'}
                    onChange={(e) => setFormData(prev => ({ ...prev, unit: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                    required
                  >
                    {unitOptions.map(u => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Price per Unit (Rp)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    placeholder="e.g. 35000"
                    value={formData.unitPrice ?? ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, unitPrice: parseFloat(e.target.value) || 0 }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[10.5px] font-bold uppercase text-slate-500 mb-1">
                    Notes
                  </label>
                  <input
                    type="text"
                    placeholder="Optional lead time, minimum order, or remarks"
                    value={formData.notes || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-700 text-white shadow-3xs cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Check size={14} />
                  <span>{editingItem ? 'Save Changes' : 'Add Material'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.name || ''}"?`}
        message="This removes the material from your Material List."
        confirmLabel="Delete Material"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
