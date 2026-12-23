import React, { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { 
  X, 
  Palette, 
  Search, 
  Copy, 
  Check, 
  FileSpreadsheet, 
  Filter, 
  Plus, 
  Sparkles, 
  Layers, 
  Tag, 
  Edit2, 
  RotateCcw,
  ExternalLink,
  ChevronRight,
  Eye
} from 'lucide-react';
import { 
  getFullPantoneColorMap, 
  saveCustomPantoneOverride, 
  removeCustomPantoneOverride,
  cleanColorStr,
  findClosestDatabaseMatches,
  isOfficialTCXCode,
  PantoneColor 
} from '../utils/pantoneHelper';
import { ModelCatalogueItem, ProductionOrder } from '../types';
import PantoneMatchModal from './PantoneMatchModal';
import ColorDetailModal from './ColorDetailModal';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface FullColorMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  catalogue?: ModelCatalogueItem[];
  orders?: ProductionOrder[];
}

export default function FullColorMapModal({
  isOpen,
  onClose,
  catalogue = [],
  orders = []
}: FullColorMapModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [filterUsedOnly, setFilterUsedOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedDetailColor, setSelectedDetailColor] = useState<PantoneColor | string | null>(null);
  
  // Custom override / add modal state
  const [isAddCustomOpen, setIsAddCustomOpen] = useState(false);
  const [editingColor, setEditingColor] = useState<PantoneColor | null>(null);
  const [customName, setCustomName] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [customHex, setCustomHex] = useState('#D5BBB6');
  const [customCategory, setCustomCategory] = useState<'Neutrals' | 'Browns' | 'Greens' | 'Blues' | 'Pinks' | 'Yellows' | 'Reds' | 'Purples' | 'Custom'>('Custom');
  const [saveAsOfficialMatch, setSaveAsOfficialMatch] = useState(false);

  // Database Match Modal state
  const [matchingColor, setMatchingColor] = useState<PantoneColor | null>(null);

  useEscapeKey(onClose, isOpen);
  useEscapeKey(() => setIsAddCustomOpen(false), Boolean(isOpen && isAddCustomOpen));

  // Trigger re-render on save
  const [updateTick, setUpdateTick] = useState(0);

  // Map of which colors are used in which models
  const colorUsageMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    
    // Scan catalogue
    catalogue.forEach(m => {
      if (Array.isArray(m.colors)) {
        m.colors.forEach(col => {
          const clean = cleanColorStr(col);
          if (clean) {
            if (!map.has(clean)) map.set(clean, new Set());
            map.get(clean)!.add(m.name);
          }
        });
      }
    });

    // Scan orders
    orders.forEach(o => {
      if (o.color) {
        o.color.split(/[,/]+/).forEach(c => {
          const clean = cleanColorStr(c);
          if (clean) {
            if (!map.has(clean)) map.set(clean, new Set());
            map.get(clean)!.add(o.styleCode || o.orderNumber);
          }
        });
      }
    });

    return map;
  }, [catalogue, orders]);

  // Full color list
  const allColors = useMemo(() => {
    return getFullPantoneColorMap();
  }, [updateTick]);

  // Categories list with counts
  const categoriesWithCounts = useMemo(() => {
    const counts: Record<string, number> = { All: allColors.length };
    allColors.forEach(c => {
      const cat = c.category || 'Neutrals';
      counts[cat] = (counts[cat] || 0) + 1;
      if (c.isCustom) {
        counts['Custom'] = (counts['Custom'] || 0) + 1;
      }
    });
    return counts;
  }, [allColors]);

  // Filtered colors
  const filteredColors = useMemo(() => {
    let list = allColors;

    // Category filter
    if (selectedCategory === 'Custom') {
      list = list.filter(c => c.isCustom);
    } else if (selectedCategory !== 'All') {
      list = list.filter(c => (c.category || 'Neutrals') === selectedCategory);
    }

    // Filter used only
    if (filterUsedOnly) {
      list = list.filter(c => {
        const clean = cleanColorStr(c.name);
        return colorUsageMap.has(clean) || Array.from(colorUsageMap.keys()).some(k => k.includes(clean) || clean.includes(k));
      });
    }

    // Search query
    if (searchQuery.trim()) {
      const q = cleanColorStr(searchQuery);
      list = list.filter(c => {
        const nameClean = cleanColorStr(c.name);
        const codeClean = cleanColorStr(c.code);
        const hexClean = c.hex.toLowerCase().replace('#', '');
        return nameClean.includes(q) || codeClean.includes(q) || hexClean.includes(q);
      });
    }

    return list;
  }, [allColors, selectedCategory, filterUsedOnly, searchQuery, colorUsageMap]);

  if (!isOpen) return null;

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId(null);
    }, 2000);
  };

  const handleOpenAddCustom = (colorToEdit?: PantoneColor) => {
    if (colorToEdit) {
      setEditingColor(colorToEdit);
      setCustomName(colorToEdit.name);
      setCustomCode(colorToEdit.code);
      setCustomHex(colorToEdit.hex);
      setCustomCategory((colorToEdit.category as any) || 'Custom');
      setSaveAsOfficialMatch(colorToEdit.isCustom === false);
    } else {
      setEditingColor(null);
      setCustomName('');
      setCustomCode('');
      setCustomHex('#D5BBB6');
      setCustomCategory('Custom');
      setSaveAsOfficialMatch(false);
    }
    setIsAddCustomOpen(true);
  };

  const handleSaveCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customCode.trim()) return;

    const formattedCode = customCode.toUpperCase().includes('TCX')
      ? customCode.toUpperCase().trim()
      : `${customCode.trim()} TCX`;

    const formattedHex = customHex.startsWith('#') ? customHex : `#${customHex}`;
    const isCustom = !saveAsOfficialMatch;

    saveCustomPantoneOverride(customName.trim(), {
      name: customName.trim(),
      code: formattedCode,
      hex: formattedHex,
      category: customCategory,
      isCustom
    });

    setIsAddCustomOpen(false);
    setUpdateTick(prev => prev + 1);
  };

  const handleRemoveCustom = (name: string) => {
    removeCustomPantoneOverride(name);
    setUpdateTick(prev => prev + 1);
  };

  const handleExportExcel = () => {
    const wsData: (string | number)[][] = [
      ['PANTONE FHI TEXTILE COTTON TCX MASTER COLOR MAP'],
      [`Total Colors: ${filteredColors.length}`, `Export Date: ${new Date().toLocaleDateString()}`],
      [],
      ['No', 'Color Name', 'Pantone TCX Code', 'Hex Code', 'Category', 'Status', 'Used in Models / Styles']
    ];

    filteredColors.forEach((c, idx) => {
      const clean = cleanColorStr(c.name);
      const usedModels = Array.from(colorUsageMap.get(clean) || []).join(', ');
      wsData.push([
        idx + 1,
        c.name,
        isOfficialTCXCode(c.code) ? c.code : '',
        c.hex,
        c.category || 'Neutrals',
        c.isCustom ? 'Custom Override' : 'Standard Pantone FHI',
        usedModels || '—'
      ]);
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 24 },
      { wch: 18 },
      { wch: 12 },
      { wch: 16 },
      { wch: 20 },
      { wch: 32 }
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Pantone Color Map');
    XLSX.writeFile(wb, `Pantone_FHI_Color_Map_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const categories = [
    'All',
    'Neutrals',
    'Browns',
    'Greens',
    'Blues',
    'Pinks',
    'Yellows',
    'Reds',
    'Purples',
    'Custom'
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-6xl overflow-hidden flex flex-col h-[94vh] animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Master Header */}
        <div className="relative bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 text-white p-5 border-b border-slate-800 shrink-0">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-pink-500 via-purple-500 via-blue-500 via-emerald-400 to-amber-400" />
          
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center space-x-3.5">
              <div className="w-11 h-11 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center text-pink-400 shadow-inner shrink-0">
                <Palette size={22} className="stroke-[2.4]" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-black uppercase tracking-widest bg-pink-500/20 text-pink-300 border border-pink-500/30 px-2 py-0.5 rounded-md">
                    PANTONE® FHI MASTER
                  </span>
                  <span className="text-xs font-mono font-bold text-slate-400">
                    Cotton TCX Textile Standard
                  </span>
                  <span className="text-[10px] bg-slate-800 text-slate-300 font-bold px-2 py-0.5 rounded-full border border-slate-700">
                    {allColors.length} Colors Total
                  </span>
                </div>
                <h3 className="text-xl font-black tracking-tight text-white mt-1 flex items-center gap-2">
                  <span>Full Textile Color Map & Specifications</span>
                </h3>
              </div>
            </div>

            <div className="flex items-center space-x-2 self-end sm:self-auto">
              <button
                type="button"
                onClick={handleExportExcel}
                className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 transition-colors cursor-pointer"
                title="Export Color Map to Excel"
              >
                <FileSpreadsheet size={15} />
                <span className="hidden sm:inline">Export Excel</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenAddCustom()}
                className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-700 text-white shadow-md transition-all cursor-pointer"
                title="Add Custom Textile Color / TCX"
              >
                <Plus size={15} className="stroke-[2.5]" />
                <span>Custom Color</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition-colors cursor-pointer"
                title="Close"
              >
                <X size={20} />
              </button>
            </div>
          </div>
        </div>

        {/* Filter and Search Bar */}
        <div className="p-4 bg-slate-50 border-b border-slate-200 shrink-0 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by color name (e.g. Sepia Rose, Aloe Wash, Paper Corn, Popcorn, Hitam) or TCX code (e.g. 14-1803)..."
                className="w-full pl-10 pr-4 py-2 bg-white rounded-xl border border-slate-200 text-xs font-medium placeholder-slate-400 focus:outline-hidden focus:border-purple-500 focus:ring-2 focus:ring-purple-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Quick Filter Toggles & View Mode */}
            <div className="flex items-center space-x-2 shrink-0">
              <button
                type="button"
                onClick={() => setFilterUsedOnly(!filterUsedOnly)}
                className={`flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  filterUsedOnly 
                    ? 'bg-purple-100 border-purple-300 text-purple-900 shadow-3xs' 
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Tag size={13} className={filterUsedOnly ? 'text-purple-600' : 'text-slate-400'} />
                <span>Only Used in Models ({Array.from(colorUsageMap.keys()).length})</span>
              </button>

              <div className="flex items-center bg-white p-1 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    viewMode === 'grid' ? 'bg-slate-900 text-white shadow-3xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="Grid Swatch Cards"
                >
                  Cards
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    viewMode === 'table' ? 'bg-slate-900 text-white shadow-3xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="List Table"
                >
                  Table
                </button>
              </div>
            </div>
          </div>

          {/* Category Chips Bar */}
          <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none">
            {categories.map((cat) => {
              const count = categoriesWithCounts[cat] || 0;
              const isSelected = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-[11px] font-bold shrink-0 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white text-slate-600 hover:bg-slate-200/80 border border-slate-200/80'
                  }`}
                >
                  <span>{cat}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-100/50">
          {filteredColors.length === 0 ? (
            <div className="py-16 text-center bg-white rounded-3xl border border-dashed border-slate-300">
              <Palette className="mx-auto text-slate-300 mb-3" size={36} />
              <h4 className="text-sm font-bold text-slate-700">No Pantone colors match your filter</h4>
              <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                Try searching a different name, clearing the category filter, or click &quot;Custom Color&quot; to add a custom TCX mapping.
              </p>
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setSelectedCategory('All'); setFilterUsedOnly(false); }}
                className="mt-4 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            /* Grid View: Authentic Physical Cotton TCX Swatch Cards */
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
              {filteredColors.map((color, idx) => {
                const clean = cleanColorStr(color.name);
                const usedIn = Array.from(colorUsageMap.get(clean) || []);
                const isCopied = copiedId === `col-${idx}`;

                return (
                  <div
                    key={`${color.code}-${color.name}-${idx}`}
                    onClick={() => setSelectedDetailColor(color)}
                    className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all overflow-hidden flex flex-col group relative cursor-pointer hover:border-purple-400 hover:ring-2 hover:ring-purple-200/80 hover:-translate-y-0.5"
                    title={`Click to view large display and details for "${color.name}"`}
                  >
                    {/* Swatch Top Block - Authentic Pantone Proportions */}
                    <div 
                      className="h-28 w-full relative flex items-end justify-between p-2.5 transition-transform duration-300"
                      style={{ backgroundColor: color.hex }}
                    >
                      {/* Hover overlay hint */}
                      <div className="absolute inset-0 bg-black/15 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none z-0">
                        <span className="px-2.5 py-1 rounded-xl bg-black/70 text-white text-[10px] font-bold backdrop-blur-xs shadow-md flex items-center gap-1.5">
                          <Eye size={12} />
                          <span>Click for details</span>
                        </span>
                      </div>

                      {/* Quick Action: Google Search */}
                      <a
                        href={`https://www.google.com/search?q=${encodeURIComponent(color.name + ' Pantone TCX color')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="relative z-10 px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-white/80 hover:bg-white text-slate-800 backdrop-blur-xs flex items-center gap-1 transition-all"
                        title={`Search "${color.name}" TCX on Google`}
                      >
                        <span>Google</span>
                        <ExternalLink size={8} />
                      </a>

                      {/* Category Badge */}
                      <span className="relative z-10 px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider bg-black/45 text-white backdrop-blur-xs font-mono">
                        {color.category || 'TCX'}
                      </span>
                    </div>

                    {/* Swatch Bottom Card (Pantone White Footer) */}
                    <div className="p-3 bg-white flex flex-col justify-between flex-1">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[8.5px] font-black tracking-widest text-slate-900 uppercase">
                            PANTONE<span className="text-[7px]">®</span>
                          </span>

                          <div className="flex items-center space-x-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenAddCustom(color);
                              }}
                              className="text-slate-400 hover:text-purple-600 transition-colors p-1 rounded-md hover:bg-purple-50 cursor-pointer"
                              title="Edit TCX or Hex specification"
                            >
                              <Edit2 size={11} />
                            </button>
                            {isOfficialTCXCode(color.code) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopy(color.code, `col-${idx}`);
                                }}
                                className="text-slate-400 hover:text-purple-600 transition-colors p-1 rounded-md hover:bg-purple-50 cursor-pointer"
                                title="Copy Pantone TCX Code"
                              >
                                {isCopied ? (
                                  <Check size={12} className="text-emerald-600 stroke-[3]" />
                                ) : (
                                  <Copy size={12} />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Pantone TCX Code */}
                        <div className="font-mono font-black text-xs text-slate-900 tracking-tight min-h-[16px]">
                          {isOfficialTCXCode(color.code) ? color.code : ''}
                        </div>

                        {/* Color Name */}
                        <div className="text-[11.5px] font-bold text-slate-800 truncate mt-0.5" title={color.name}>
                          {color.name}
                        </div>

                        {/* Used in Models Badge */}
                        {usedIn.length > 0 && (
                          <div className="mt-1.5 flex items-center gap-1 flex-wrap">
                            <span className="text-[8.5px] font-extrabold px-1.5 py-0.2 rounded-md bg-purple-50 text-purple-700 border border-purple-200">
                              Used in {usedIn.slice(0, 2).join(', ')}{usedIn.length > 2 ? ` +${usedIn.length - 2}` : ''}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Footer Hex code and Custom indicator */}
                      <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-between text-[9px] font-mono text-slate-400">
                        <span 
                          onClick={() => handleCopy(color.hex, `hex-${idx}`)}
                          className="hover:text-slate-700 cursor-pointer"
                          title="Click to copy hex"
                        >
                          {color.hex.toUpperCase()}
                        </span>
                        {color.isCustom ? (
                          <div className="flex items-center space-x-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMatchingColor(color);
                              }}
                              className="text-[8.5px] font-black text-purple-700 bg-purple-50 hover:bg-purple-100 px-1.5 py-0.5 rounded border border-purple-200 flex items-center space-x-0.5 cursor-pointer shadow-3xs"
                              title="Match with official database so it is no longer custom"
                            >
                              <Sparkles size={8} />
                              <span>Match DB</span>
                            </button>
                            <span className="text-[8.5px] font-bold text-purple-700 bg-purple-50 px-1 py-0.2 rounded border border-purple-200">
                              Custom
                            </span>
                          </div>
                        ) : (
                          <span className="text-[8.5px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                            Cotton TCX
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Table View */
            <div className="bg-white rounded-2xl border border-slate-200 shadow-3xs overflow-hidden">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-black text-[10px] uppercase tracking-wider">
                    <th className="py-2.5 px-3 w-12 text-center">Swatch</th>
                    <th className="py-2.5 px-3">Color Name</th>
                    <th className="py-2.5 px-3">Pantone TCX Code</th>
                    <th className="py-2.5 px-3">Hex Value</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Used in Models</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredColors.map((color, idx) => {
                    const clean = cleanColorStr(color.name);
                    const usedIn = Array.from(colorUsageMap.get(clean) || []);
                    const isCopied = copiedId === `tbl-${idx}`;

                    return (
                      <tr 
                        key={`${color.code}-${idx}`} 
                        onClick={() => setSelectedDetailColor(color.name)}
                        className="hover:bg-purple-50/50 transition-colors cursor-pointer group"
                        title={`Click to view large display and details for "${color.name}"`}
                      >
                        <td className="py-2 px-3 text-center">
                          <span 
                            className="inline-block w-6 h-6 rounded-lg border border-black/10 shadow-3xs group-hover:scale-110 transition-transform"
                            style={{ backgroundColor: color.hex }}
                          />
                        </td>
                        <td className="py-2 px-3 font-bold text-slate-800">
                          {color.name}
                          {color.isCustom && (
                            <span className="ml-2 text-[9px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.2 rounded border border-purple-200">
                              Custom
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900">
                          {isOfficialTCXCode(color.code) ? color.code : ''}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-500">
                          {color.hex.toUpperCase()}
                        </td>
                        <td className="py-2 px-3">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            {color.category || 'Neutrals'}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          {usedIn.length > 0 ? (
                            <span className="text-[10px] font-bold text-purple-700">
                              {usedIn.join(', ')}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right space-x-1">
                          {isOfficialTCXCode(color.code) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCopy(color.code, `tbl-${idx}`);
                              }}
                              className="px-2 py-1 bg-slate-100 hover:bg-purple-50 hover:text-purple-700 text-slate-600 rounded-md text-[10px] font-bold transition-colors cursor-pointer"
                            >
                              {isCopied ? 'Copied!' : 'Copy TCX'}
                            </button>
                          )}
                          {color.isCustom && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMatchingColor(color);
                              }}
                              className="px-2 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-md text-[10px] font-black transition-colors cursor-pointer"
                              title="Match with official database so it is no longer custom"
                            >
                              Match DB
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenAddCustom(color);
                            }}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md text-[10px] font-bold transition-colors cursor-pointer"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Modal Footer with Summary */}
        <div className="p-3 bg-white border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div className="flex items-center space-x-2 font-medium">
            <span>Showing <strong>{filteredColors.length}</strong> of <strong>{allColors.length}</strong> textile standards</span>
            <span className="text-slate-300">•</span>
            <span>All values matched to official Pantone Cotton TCX specifications</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-900 text-white font-bold text-xs hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>

      {/* Add / Edit Custom Color Modal */}
      {isAddCustomOpen && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setIsAddCustomOpen(false)}
        >
          <div 
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 pt-5 pb-3 flex items-center justify-between border-b border-slate-100 shrink-0">
              <div className="flex items-center space-x-2">
                <Palette className="text-purple-600" size={18} />
                <h4 className="text-base font-black text-slate-900">
                  {editingColor ? 'Edit Pantone TCX Specification' : 'Add Custom Pantone Color'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsAddCustomOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveCustom} className="flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
              <div className="px-6 py-4 space-y-4 overflow-y-auto flex-1 min-h-0">
              <div>
                <label className="block font-black text-slate-700 uppercase tracking-wider text-[10px] mb-1">
                  Color Name
                </label>
                <input
                  type="text"
                  required
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g. Sepia Rose, Aloe Wash, Paper Corn, Sage..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-bold focus:border-purple-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block font-black text-slate-700 uppercase tracking-wider text-[10px] mb-1">
                  Pantone TCX Code
                </label>
                <input
                  type="text"
                  required
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value)}
                  placeholder="e.g. 14-1803 TCX, 13-0608 TCX..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono font-bold focus:border-purple-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block font-black text-slate-700 uppercase tracking-wider text-[10px] mb-1">
                  Swatch Hex Value
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="color"
                    value={customHex}
                    onChange={(e) => setCustomHex(e.target.value)}
                    className="w-9 h-9 p-0 border border-slate-200 rounded-xl cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    required
                    value={customHex}
                    onChange={(e) => setCustomHex(e.target.value)}
                    placeholder="#D5BBB6"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono font-bold focus:border-purple-500 focus:outline-hidden uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block font-black text-slate-700 uppercase tracking-wider text-[10px] mb-1">
                  Category
                </label>
                <select
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value as any)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-bold focus:border-purple-500 focus:outline-hidden"
                >
                  <option value="Neutrals">Neutrals, Whites & Blacks</option>
                  <option value="Browns">Browns & Earth Tones</option>
                  <option value="Greens">Greens & Olives</option>
                  <option value="Blues">Blues, Denims & Teals</option>
                  <option value="Pinks">Pinks & Roses</option>
                  <option value="Yellows">Yellows & Corns</option>
                  <option value="Reds">Reds & Terracotta</option>
                  <option value="Purples">Purples & Lilacs</option>
                  <option value="Custom">Custom</option>
                </select>
              </div>

              {/* Live Preview Card */}
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex items-center space-x-3">
                <div 
                  className="w-12 h-12 rounded-xl border border-black/10 shrink-0"
                  style={{ backgroundColor: customHex }}
                />
                <div>
                  <div className="font-mono font-black text-xs text-slate-900">
                    {customCode ? (customCode.toUpperCase().includes('TCX') ? customCode.toUpperCase() : `${customCode} TCX`) : 'TCX —'}
                  </div>
                  <div className="font-bold text-slate-700">
                    {customName || 'Color Name'}
                  </div>
                  <div className="font-mono text-[10px] text-slate-400">
                    {customHex.toUpperCase()} • {customCategory}
                  </div>
                </div>
              </div>

              {/* Database Match Recommendation */}
              {(() => {
                const liveMatches = findClosestDatabaseMatches(customHex, customName, 1);
                if (liveMatches.length === 0) return null;
                const best = liveMatches[0];

                return (
                  <div className="p-3 bg-purple-50/80 rounded-2xl border border-purple-200 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase text-purple-800 flex items-center space-x-1">
                        <Sparkles size={11} className="text-purple-600" />
                        <span>Database Match Recommendation</span>
                      </span>
                      <span className="text-[9.5px] font-bold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.2 rounded">
                        {best.similarity}% match
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center space-x-2 truncate">
                        <div 
                          className="w-7 h-7 rounded-lg border border-black/10 shrink-0"
                          style={{ backgroundColor: best.hex }}
                        />
                        <div className="truncate">
                          <div className="font-bold text-slate-900 truncate text-[11px]">{best.name}</div>
                          <div className="font-mono text-[9.5px] text-slate-500">{best.code}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomName(best.name);
                          setCustomCode(best.code);
                          setCustomHex(best.hex);
                          setCustomCategory(best.category as any);
                          setSaveAsOfficialMatch(true);
                        }}
                        className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-black shrink-0 cursor-pointer shadow-3xs"
                      >
                        Use Match
                      </button>
                    </div>
                  </div>
                );
              })()}

              <label className="flex items-start space-x-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveAsOfficialMatch}
                  onChange={e => setSaveAsOfficialMatch(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500 mt-0.5"
                />
                <div className="text-xs">
                  <span className="font-bold text-slate-800 block">
                    Save as Official Database Match (No longer custom)
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    Removes the custom flag and saves as authentic standard Pantone TCX.
                  </span>
                </div>
              </label>

              </div>

              <div className="px-6 py-3.5 flex items-center justify-between border-t border-slate-100 bg-slate-50 shrink-0">
                {editingColor?.isCustom ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleRemoveCustom(editingColor.name);
                      setIsAddCustomOpen(false);
                    }}
                    className="text-rose-600 hover:text-rose-800 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>Reset to Default</span>
                  </button>
                ) : <span />}

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => setIsAddCustomOpen(false)}
                    className="px-3 py-2 rounded-xl text-slate-600 font-bold hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl shadow-md cursor-pointer"
                  >
                    {saveAsOfficialMatch ? 'Save as Official Standard' : 'Save Specification'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Database Match Modal */}
      <PantoneMatchModal
        isOpen={Boolean(matchingColor)}
        customColor={matchingColor}
        onClose={() => setMatchingColor(null)}
        onMatchSuccess={() => {
          setUpdateTick(prev => prev + 1);
        }}
        catalogue={catalogue}
      />

      {/* Large Color Display and Detailed Inspection Window */}
      {selectedDetailColor && (
        <ColorDetailModal
          colorName={typeof selectedDetailColor === 'string' ? selectedDetailColor : selectedDetailColor.name}
          pantone={typeof selectedDetailColor === 'object' ? selectedDetailColor : undefined}
          catalogue={catalogue}
          orders={orders}
          onClose={() => setSelectedDetailColor(null)}
        />
      )}
    </div>
  );
}
