import React, { useState, useMemo, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { 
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
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  LayoutGrid,
  List,
  ArrowUpDown,
  BookOpen,
  Package,
  X,
  CheckCircle2,
  Info,
  Database,
  Eye
} from 'lucide-react';
import { 
  getFullPantoneColorMap, 
  saveCustomPantoneOverride, 
  removeCustomPantoneOverride,
  getCustomPantoneOverrides,
  extractBareCode,
  cleanColorStr,
  getPantoneColor,
  findClosestDatabaseMatches,
  extractColorsFromExistingModels,
  getPantoneSearchAliases,
  isOfficialTCXCode,
  PantoneColor 
} from '../utils/pantoneHelper';
import { ModelCatalogueItem, ProductionOrder } from '../types';
import PantoneMatchModal from './PantoneMatchModal';
import ColorDetailModal from './ColorDetailModal';
import PantoneDatabaseUpdateModal, { PantoneDbModalTab } from './PantoneDatabaseUpdateModal';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface PantoneCatalogueViewProps {
  catalogue: ModelCatalogueItem[];
  orders?: ProductionOrder[];
  isReadOnly?: boolean;
  onOpenModel?: (modelName: string) => void;
  onEditModel?: (modelName: string) => void;
  onSaveCatalogue?: (newCatalogue: ModelCatalogueItem[]) => void;
}

export default function PantoneCatalogueView({
  catalogue = [],
  orders = [],
  isReadOnly = false,
  onOpenModel,
  onEditModel,
  onSaveCatalogue
}: PantoneCatalogueViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [ownershipFilter, setOwnershipFilter] = useState<'all' | 'owned' | 'unassigned'>('all');
  const [selectedModelFilter, setSelectedModelFilter] = useState<string>('All');
  
  // Sort state: default is 'most_models' as requested!
  const [sortBy, setSortBy] = useState<'most_models' | 'least_models' | 'name_asc' | 'name_desc' | 'code_asc' | 'code_desc'>('most_models');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [showSummary, setShowSummary] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(48);

  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Database Match Modal states
  const [matchingColor, setMatchingColor] = useState<PantoneColor | null>(null);
  const [isBatchMatchOpen, setIsBatchMatchOpen] = useState(false);
  const [selectedDetailColor, setSelectedDetailColor] = useState<PantoneColor | string | null>(null);

  // Custom Color Override modal
  const [isAddCustomOpen, setIsAddCustomOpen] = useState(false);
  const [editingColor, setEditingColor] = useState<PantoneColor | null>(null);
  const [customName, setCustomName] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [customHex, setCustomHex] = useState('#D5BBB6');
  const [customCategory, setCustomCategory] = useState<'Neutrals' | 'Browns' | 'Greens' | 'Blues' | 'Pinks' | 'Yellows' | 'Reds' | 'Purples' | 'Custom'>('Custom');
  const [saveAsOfficialMatch, setSaveAsOfficialMatch] = useState(false);

  // Database Update Manager modal
  const [isDbUpdateOpen, setIsDbUpdateOpen] = useState(false);
  const [dbModalInitialTab, setDbModalInitialTab] = useState<PantoneDbModalTab>('import');

  // Re-fetch trigger for custom overrides & cloud Pantone sync
  const [updateTick, setUpdateTick] = useState(0);

  useEffect(() => {
    const handleDbUpdated = () => setUpdateTick(prev => prev + 1);
    window.addEventListener('pantone-db-updated', handleDbUpdated);
    return () => window.removeEventListener('pantone-db-updated', handleDbUpdated);
  }, []);

  useEscapeKey(() => setIsAddCustomOpen(false), isAddCustomOpen);

  const overrideCount = useMemo(() => Object.keys(getCustomPantoneOverrides()).length, [updateTick]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    showToast(`Copied ${label}: ${text}`);
    setTimeout(() => setCopiedText(null), 2000);
  };

  // 1. Build a robust model color map: maps each model to its raw color strings
  const modelColorRecords = useMemo(() => {
    const records: { model: ModelCatalogueItem; colors: string[] }[] = [];

    catalogue.forEach(model => {
      const colorSet = new Set<string>();

      // From model catalogue item
      if (Array.isArray(model.colors)) {
        model.colors.forEach(c => {
          if (c && c.trim()) colorSet.add(c.trim());
        });
      }

      // Also from production orders matching this model name
      orders.forEach(order => {
        if (order.styleCode && order.styleCode.trim().toUpperCase() === model.name.trim().toUpperCase() && order.color) {
          order.color.split(/[,/]+/).forEach(col => {
            const trimmed = col.trim();
            if (trimmed) colorSet.add(trimmed);
          });
        }
      });

      records.push({
        model,
        colors: Array.from(colorSet)
      });
    });

    return records;
  }, [catalogue, orders]);

  // 2. Fetch full pantone dataset
  const rawPantoneList = useMemo(() => {
    return getFullPantoneColorMap();
  }, [updateTick]);

  // 3. Associate each Pantone color with the models that own it
  const pantoneWithModels = useMemo(() => {
    // Precompute model color lookup cache for fast evaluation across 2,600+ colors
    // We map:
    // bareCode -> Set of model names
    // cleanName -> Set of model names
    const codeToModelsMap = new Map<string, Map<string, ModelCatalogueItem>>();
    const nameToModelsMap = new Map<string, Map<string, ModelCatalogueItem>>();
    const codeToRawColorsMap = new Map<string, Set<string>>();
    const nameToRawColorsMap = new Map<string, Set<string>>();

    modelColorRecords.forEach(({ model, colors }) => {
      colors.forEach(col => {
        const cleanRaw = cleanColorStr(col);
        if (!cleanRaw) return;

        // Try pantone resolution helper
        const resolved = getPantoneColor(col);
        if (resolved) {
          const bareCode = resolved.code.replace(/\s*TCX\s*/i, '').trim();
          if (bareCode) {
            if (!codeToModelsMap.has(bareCode)) codeToModelsMap.set(bareCode, new Map());
            codeToModelsMap.get(bareCode)!.set(model.id, model);
            if (!codeToRawColorsMap.has(bareCode)) codeToRawColorsMap.set(bareCode, new Set());
            codeToRawColorsMap.get(bareCode)!.add(col.trim());
          }
          const cleanResolvedName = cleanColorStr(resolved.name);
          if (cleanResolvedName) {
            if (!nameToModelsMap.has(cleanResolvedName)) nameToModelsMap.set(cleanResolvedName, new Map());
            nameToModelsMap.get(cleanResolvedName)!.set(model.id, model);
            if (!nameToRawColorsMap.has(cleanResolvedName)) nameToRawColorsMap.set(cleanResolvedName, new Set());
            nameToRawColorsMap.get(cleanResolvedName)!.add(col.trim());
          }
        }

        // Direct matching as fallback
        if (!nameToModelsMap.has(cleanRaw)) nameToModelsMap.set(cleanRaw, new Map());
        nameToModelsMap.get(cleanRaw)!.set(model.id, model);
        if (!nameToRawColorsMap.has(cleanRaw)) nameToRawColorsMap.set(cleanRaw, new Set());
        nameToRawColorsMap.get(cleanRaw)!.add(col.trim());
      });
    });

    return rawPantoneList.map(pantone => {
      const bareCode = pantone.code.replace(/\s*TCX\s*/i, '').trim();
      const cleanName = cleanColorStr(pantone.name);

      const matchedModelsMap = new Map<string, ModelCatalogueItem>();
      const matchedRawSet = new Set<string>();

      if (bareCode && codeToModelsMap.has(bareCode)) {
        codeToModelsMap.get(bareCode)!.forEach((m, id) => matchedModelsMap.set(id, m));
        codeToRawColorsMap.get(bareCode)?.forEach(rc => matchedRawSet.add(rc));
      }
      if (cleanName && nameToModelsMap.has(cleanName)) {
        nameToModelsMap.get(cleanName)!.forEach((m, id) => matchedModelsMap.set(id, m));
        nameToRawColorsMap.get(cleanName)?.forEach(rc => matchedRawSet.add(rc));
      }

      const owningModels = Array.from(matchedModelsMap.values());
      const aliases = getPantoneSearchAliases(pantone.code, pantone.name);

      return {
        ...pantone,
        bareCode,
        owningModels,
        modelCount: owningModels.length,
        matchedRawColors: Array.from(matchedRawSet),
        aliases,
      };
    });
  }, [rawPantoneList, modelColorRecords]);

  // Colors on existing models (and their matching orders) that do not yet exist in Pantone DB
  const unregisteredModelColors = useMemo(() => {
    return extractColorsFromExistingModels(catalogue, orders).filter(c => !c.existsInPantone);
  }, [catalogue, orders, updateTick]);

  // Overall Statistics
  const stats = useMemo(() => {
    const totalColors = pantoneWithModels.length;
    const colorsWithModels = pantoneWithModels.filter(c => c.modelCount > 0);
    const totalAssignedColors = colorsWithModels.length;
    const customCount = pantoneWithModels.filter(c => c.isCustom).length;

    // Find top used color
    let topColor: typeof pantoneWithModels[0] | null = null;
    colorsWithModels.forEach(c => {
      if (!topColor || c.modelCount > topColor.modelCount) {
        topColor = c;
      }
    });

    // Unique models with at least 1 color
    const modelsWithColors = new Set<string>();
    modelColorRecords.forEach(r => {
      if (r.colors.length > 0) modelsWithColors.add(r.model.id);
    });

    return {
      totalColors,
      totalAssignedColors,
      customCount,
      topColor,
      modelsWithColorsCount: modelsWithColors.size,
      totalModelsCount: catalogue.length
    };
  }, [pantoneWithModels, modelColorRecords, catalogue]);

  // Filtered and Sorted list
  const filteredAndSortedColors = useMemo(() => {
    let result = pantoneWithModels;

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const cleanQ = cleanColorStr(q);
      result = result.filter(item => {
        return (
          item.name.toLowerCase().includes(q) ||
          item.code.toLowerCase().includes(q) ||
          item.hex.toLowerCase().includes(q) ||
          (cleanQ.length > 0 && cleanColorStr(item.name).includes(cleanQ)) ||
          (cleanQ.length > 0 && item.aliases.some(al => al.includes(cleanQ))) ||
          item.matchedRawColors.some(
            rc => rc.toLowerCase().includes(q) || (cleanQ.length > 0 && cleanColorStr(rc).includes(cleanQ))
          ) ||
          item.owningModels.some(m => m.name.toLowerCase().includes(q))
        );
      });
    }

    // Category filter
    if (selectedCategory !== 'All') {
      result = result.filter(item => {
        const cat = item.category || 'Neutrals';
        return cat.toLowerCase() === selectedCategory.toLowerCase();
      });
    }

    // Ownership filter ('all' | 'owned' | 'unassigned')
    if (ownershipFilter === 'owned') {
      result = result.filter(item => item.modelCount > 0);
    } else if (ownershipFilter === 'unassigned') {
      result = result.filter(item => item.modelCount === 0);
    }

    // Specific Model filter
    if (selectedModelFilter !== 'All') {
      result = result.filter(item => 
        item.owningModels.some(m => m.name.toUpperCase() === selectedModelFilter.toUpperCase())
      );
    }

    // Sort order (DEFAULT: most_models!)
    result = [...result].sort((a, b) => {
      if (sortBy === 'most_models') {
        // Sort primarily by modelCount descending, then secondary by name
        if (b.modelCount !== a.modelCount) {
          return b.modelCount - a.modelCount;
        }
        return a.name.localeCompare(b.name);
      } else if (sortBy === 'least_models') {
        if (a.modelCount !== b.modelCount) {
          return a.modelCount - b.modelCount;
        }
        return a.name.localeCompare(b.name);
      } else if (sortBy === 'name_asc') {
        return a.name.localeCompare(b.name);
      } else if (sortBy === 'name_desc') {
        return b.name.localeCompare(a.name);
      } else if (sortBy === 'code_asc') {
        return a.code.localeCompare(b.code);
      } else if (sortBy === 'code_desc') {
        return b.code.localeCompare(a.code);
      }
      return 0;
    });

    return result;
  }, [pantoneWithModels, searchQuery, selectedCategory, ownershipFilter, selectedModelFilter, sortBy]);

  // Pagination calculation
  const totalItems = filteredAndSortedColors.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  
  const paginatedColors = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredAndSortedColors.slice(start, start + pageSize);
  }, [filteredAndSortedColors, currentPage, pageSize]);

  // Reset to page 1 whenever filters change
  const handleFilterChange = (setter: () => void) => {
    setter();
    setCurrentPage(1);
  };

  // Custom Modal Handlers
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

  const handleUpdateCatalogueColors = (oldColorName: string, newColorName: string) => {
    if (!onSaveCatalogue || catalogue.length === 0) return;
    const oldClean = oldColorName.trim().toLowerCase();
    let updatedAny = false;
    const updatedCatalogue = catalogue.map(model => {
      if (!Array.isArray(model.colors) || model.colors.length === 0) return model;
      const hasColor = model.colors.some(c => c.trim().toLowerCase() === oldClean);
      if (!hasColor) return model;
      updatedAny = true;
      return {
        ...model,
        colors: model.colors.map(c => c.trim().toLowerCase() === oldClean ? newColorName : c)
      };
    });
    if (updatedAny) {
      onSaveCatalogue(updatedCatalogue);
    }
  };

  const handleSaveCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;

    const isCustom = !saveAsOfficialMatch;
    let formattedCode = '';
    if (customCode.trim()) {
      formattedCode = customCode.toUpperCase().includes('TCX')
        ? customCode.toUpperCase().trim()
        : `${customCode.trim()} TCX`;
    }

    // If it's a custom color without an official TCX code, leave it blank:
    if (isCustom && !isOfficialTCXCode(formattedCode)) {
      formattedCode = '';
    }

    const formattedHex = customHex.startsWith('#') ? customHex : `#${customHex}`;
    const replacesCode =
      editingColor?.replacesCode ||
      (editingColor && editingColor.isCustom === false && isOfficialTCXCode(editingColor.code)
        ? extractBareCode(editingColor.code)
        : undefined);

    saveCustomPantoneOverride(
      customName.trim(),
      {
        name: customName.trim(),
        code: formattedCode,
        hex: formattedHex,
        category: customCategory,
        isCustom,
        ...(replacesCode ? { replacesCode } : {}),
      },
      editingColor?.name
    );

    setIsAddCustomOpen(false);
    setUpdateTick(prev => prev + 1);
    showToast(isCustom 
      ? `Saved custom Pantone specification for "${customName.trim()}" (Synced to Cloud)`
      : `Saved "${customName.trim()}" as official standard TCX (Synced to Cloud)`
    );
  };

  const handleRemoveCustom = (name: string) => {
    removeCustomPantoneOverride(name);
    setUpdateTick(prev => prev + 1);
    showToast(`Restored default Pantone for "${name}"`);
  };

  // Export Pantone Catalogue to Excel
  const handleExportExcel = () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const wsData: (string | number)[][] = [
      ['ISA GARMENT - PANTONE TCX CATALOGUE & MODEL COLOR MAPPING'],
      [
        `Export Date: ${todayStr}`,
        `Total Loaded Colors: ${filteredAndSortedColors.length}`,
        `Sort Order: ${sortBy === 'most_models' ? 'Most Models First' : sortBy}`
      ],
      [],
      [
        'No',
        'Pantone Color Name',
        'Pantone TCX Code',
        'Hex Code',
        'Category',
        'Model Count',
        'Owned By Models',
        'Color Type'
      ]
    ];

    filteredAndSortedColors.forEach((c, idx) => {
      const modelNames = c.owningModels.map(m => m.name).join(', ');
      wsData.push([
        idx + 1,
        c.name,
        isOfficialTCXCode(c.code) ? c.code : '',
        c.hex,
        c.category || 'Neutrals',
        c.modelCount,
        modelNames || '—',
        c.isCustom ? 'Custom Override' : 'Standard Pantone FHI'
      ]);
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [
      { wch: 6 },  // No
      { wch: 26 }, // Color Name
      { wch: 20 }, // TCX Code
      { wch: 12 }, // Hex Code
      { wch: 16 }, // Category
      { wch: 14 }, // Model Count
      { wch: 38 }, // Owned By Models
      { wch: 20 }  // Type
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Pantone Catalogue');
    const filename = `ISA_Pantone_Catalogue_${todayStr}.xlsx`;
    XLSX.writeFile(wb, filename);
    showToast(`Exported ${filteredAndSortedColors.length} colors to Excel (${filename})`);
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
    <div id="pantone-catalogue-view" className="space-y-3.5 animate-fade-in font-sans antialiased text-slate-800">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white text-xs font-bold px-4 py-2.5 rounded-2xl shadow-xl border border-slate-700 flex items-center space-x-2 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <CheckCircle2 size={16} className="text-emerald-400 stroke-[2.5]" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Compact Header & Collapsible KPI Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-3.5 shadow-3xs">
        <div className={`flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${showSummary ? 'pb-4 border-b border-slate-100' : ''}`}>
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 via-purple-600 to-pink-500 flex items-center justify-center text-white shadow-sm flex-shrink-0">
              <Palette size={20} className="stroke-[2.2]" />
            </div>
            <div className="flex items-center flex-wrap gap-2">
              <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">Pantone Catalogue</h2>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-bold font-mono">
                {stats.totalAssignedColors} active • {stats.totalColors.toLocaleString()} TCX
              </span>
            </div>
          </div>

          {/* Compact Action buttons */}
          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowSummary(prev => !prev)}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition-all cursor-pointer"
              title="Toggle Pantone Summary Metrics"
            >
              <span>{showSummary ? 'Hide Summary' : 'Summary'}</span>
              {showSummary ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            {!isReadOnly && (
              <button
                type="button"
                onClick={() => {
                  setDbModalInitialTab('extract');
                  setIsDbUpdateOpen(true);
                }}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-all cursor-pointer shadow-3xs"
                title="Extract colors from existing models and create new custom colors for any missing ones"
              >
                <Sparkles size={13} className="stroke-[2.3] text-amber-600" />
                <span>Extract</span>
                {unregisteredModelColors.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-mono font-black">
                    {unregisteredModelColors.length}
                  </span>
                )}
              </button>
            )}

            {!isReadOnly && (
              <button
                type="button"
                onClick={() => {
                  setDbModalInitialTab('import');
                  setIsDbUpdateOpen(true);
                }}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-all cursor-pointer shadow-3xs"
                title="Bulk import from Excel/CSV, batch paste, or manage Pantone database updates"
              >
                <Database size={13} className="stroke-[2.3]" />
                <span>Update DB</span>
                {overrideCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-white text-[10px] font-mono font-black">
                    {overrideCount}
                  </span>
                )}
              </button>
            )}

            {!isReadOnly && (
              <button
                type="button"
                onClick={() => handleOpenAddCustom()}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-all cursor-pointer shadow-3xs"
              >
                <Plus size={13} className="stroke-[2.5]" />
                <span>Add / Override</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportExcel}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition-all cursor-pointer shadow-3xs"
              title="Download entire Pantone catalogue and model mapping as Excel"
            >
              <FileSpreadsheet size={13} className="stroke-[2.3]" />
              <span>Export Excel</span>
            </button>
          </div>
        </div>

        {/* Collapsible 4 Summary Cards */}
        {showSummary && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-4">
            <div className="bg-slate-50/80 rounded-xl p-3.5 border border-slate-200/80 flex flex-col justify-between">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Total Library</span>
              <div className="mt-1.5 flex items-baseline justify-between">
                <span className="text-xl font-black text-slate-900 tracking-tight font-mono">
                  {stats.totalColors.toLocaleString()}
                </span>
                <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100">
                  FHI TCX
                </span>
              </div>
            </div>

            <div className="bg-purple-50/60 rounded-xl p-3.5 border border-purple-200/80 flex flex-col justify-between">
              <span className="text-[10px] font-black text-purple-700 uppercase tracking-wider">Owned by Models</span>
              <div className="mt-1.5 flex items-baseline justify-between">
                <span className="text-xl font-black text-purple-900 tracking-tight font-mono">
                  {stats.totalAssignedColors}
                </span>
                <span className="text-[10px] font-bold text-purple-700 bg-purple-100/70 px-1.5 py-0.5 rounded border border-purple-200">
                  Active
                </span>
              </div>
            </div>

            <div className="bg-emerald-50/60 rounded-xl p-3.5 border border-emerald-200/80 flex flex-col justify-between">
              <span className="text-[10px] font-black text-emerald-700 uppercase tracking-wider">Models Mapped</span>
              <div className="mt-1.5 flex items-baseline justify-between">
                <span className="text-xl font-black text-emerald-900 tracking-tight font-mono">
                  {stats.modelsWithColorsCount}
                  <span className="text-xs font-bold text-emerald-600/70 ml-1">/ {stats.totalModelsCount}</span>
                </span>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded border border-emerald-200">
                  Models
                </span>
              </div>
            </div>

            <div 
              onClick={() => stats.topColor && setSelectedDetailColor(stats.topColor)}
              className={`bg-amber-50/60 rounded-xl p-3.5 border border-amber-200/80 flex flex-col justify-between transition-all ${
                stats.topColor ? 'hover:bg-amber-100/70 hover:shadow-2xs cursor-pointer' : ''
              }`}
              title={stats.topColor ? `Click to view color details for "${stats.topColor.name}"` : undefined}
            >
              <span className="text-[10px] font-black text-amber-800 uppercase tracking-wider">Top Color Owned</span>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                {stats.topColor ? (
                  <div className="flex items-center space-x-2 truncate">
                    <div
                      className="w-4 h-4 rounded-full border border-slate-300 shrink-0"
                      style={{ backgroundColor: stats.topColor.hex }}
                    />
                    <span className="text-xs font-black text-slate-900 truncate">{stats.topColor.name}</span>
                  </div>
                ) : (
                  <span className="text-sm font-bold text-slate-400">None</span>
                )}
                {stats.topColor && (
                  <span className="text-[10px] font-black text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-200 shrink-0">
                    {stats.topColor.modelCount} Models
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Slim Action Strips (Unregistered / Custom Colors) */}
        {(unregisteredModelColors.length > 0 || stats.customCount > 0) && (
          <div className="mt-3 flex flex-col gap-2">
            {unregisteredModelColors.length > 0 && (
              <div className="bg-amber-50/80 border border-amber-200 rounded-xl px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center flex-wrap gap-2 min-w-0">
                  <Sparkles size={14} className="text-amber-600 shrink-0" />
                  <span className="text-xs font-black text-amber-950">
                    {unregisteredModelColors.length} Model Color{unregisteredModelColors.length === 1 ? '' : 's'} not in DB:
                  </span>
                  <div className="flex items-center flex-wrap gap-1">
                    {unregisteredModelColors.slice(0, 4).map(col => (
                      <span
                        key={col.cleanKey}
                        className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-white border border-amber-200 text-[10px] font-bold text-slate-800"
                      >
                        <span
                          className="w-2 h-2 rounded-full border border-black/20 shrink-0"
                          style={{ backgroundColor: col.suggestedHex }}
                        />
                        <span>{col.name}</span>
                      </span>
                    ))}
                    {unregisteredModelColors.length > 4 && (
                      <span className="text-[10px] font-bold text-amber-700">+{unregisteredModelColors.length - 4}</span>
                    )}
                  </div>
                </div>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      setDbModalInitialTab('extract');
                      setIsDbUpdateOpen(true);
                    }}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-[11px] font-black transition-all cursor-pointer flex items-center space-x-1 shrink-0"
                  >
                    <Sparkles size={12} />
                    <span>Extract Custom</span>
                  </button>
                )}
              </div>
            )}

            {stats.customCount > 0 && (
              <div className="bg-purple-50/80 border border-purple-200 rounded-xl px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center space-x-2 min-w-0">
                  <Sparkles size={14} className="text-purple-600 shrink-0" />
                  <span className="text-xs font-black text-purple-900">
                    {stats.customCount} Custom Color{stats.customCount > 1 ? 's' : ''}
                  </span>
                  <span className="text-[11px] font-medium text-purple-700 truncate">
                    — Match against official Cotton TCX standards
                  </span>
                </div>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setIsBatchMatchOpen(true)}
                    className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[11px] font-black transition-all cursor-pointer flex items-center space-x-1 shrink-0"
                  >
                    <Sparkles size={12} />
                    <span>Match All</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Filter, Search & View Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-3xs space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Search Bar */}
          <div className="relative flex-1 min-w-[220px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              id="pantone-search-input"
              type="text"
              value={searchQuery}
              onChange={e => handleFilterChange(() => setSearchQuery(e.target.value))}
              placeholder="Search color, TCX code, or hex..."
              className="w-full pl-9 pr-7 py-1.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-slate-50/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => handleFilterChange(() => setSearchQuery(''))}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter by Ownership */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => handleFilterChange(() => setOwnershipFilter('all'))}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  ownershipFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-3xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => handleFilterChange(() => setOwnershipFilter('owned'))}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer flex items-center space-x-1 ${
                  ownershipFilter === 'owned'
                    ? 'bg-purple-600 text-white shadow-3xs'
                    : 'text-purple-700 hover:bg-purple-50'
                }`}
              >
                <span>Owned</span>
                <span className={`px-1 rounded text-[9px] font-mono font-black ${
                  ownershipFilter === 'owned' ? 'bg-purple-700 text-white' : 'bg-purple-100 text-purple-800'
                }`}>
                  {stats.totalAssignedColors}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleFilterChange(() => setOwnershipFilter('unassigned'))}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  ownershipFilter === 'unassigned'
                    ? 'bg-white text-slate-900 shadow-3xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Library Only
              </button>
            </div>

            {/* Model Filter */}
            <select
              id="model-select-filter"
              value={selectedModelFilter}
              onChange={e => handleFilterChange(() => setSelectedModelFilter(e.target.value))}
              className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              title="Filter by Model"
            >
              <option value="All">All Models</option>
              {catalogue.map(m => (
                <option key={m.id} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>

            {/* Sort Selector */}
            <select
              id="pantone-sort-select"
              value={sortBy}
              onChange={e => handleFilterChange(() => setSortBy(e.target.value as any))}
              className="bg-indigo-50/70 border border-indigo-200 text-indigo-900 rounded-xl px-2.5 py-1.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              title="Sort colors"
            >
              <option value="most_models">Most Models First</option>
              <option value="least_models">Least Models First</option>
              <option value="name_asc">Name (A → Z)</option>
              <option value="name_desc">Name (Z → A)</option>
              <option value="code_asc">TCX (Asc)</option>
              <option value="code_desc">TCX (Desc)</option>
            </select>

            {/* View Mode Toggle */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'grid' ? 'bg-white text-indigo-600 shadow-3xs' : 'text-slate-400 hover:text-slate-700'
                }`}
                title="Swatch Card Grid"
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'table' ? 'bg-white text-indigo-600 shadow-3xs' : 'text-slate-400 hover:text-slate-700'
                }`}
                title="Detailed Table"
              >
                <List size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Category Pills & Compact Result Count */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
          <div className="flex items-center space-x-1 overflow-x-auto scrollbar-none">
            <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider mr-1 shrink-0">
              Palette:
            </span>
            {categories.map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => handleFilterChange(() => setSelectedCategory(cat))}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer select-none ${
                  selectedCategory === cat
                    ? 'bg-slate-900 text-white shadow-3xs'
                    : 'bg-slate-100 hover:bg-slate-200/80 text-slate-600'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex items-center space-x-2 text-[11px] text-slate-500 font-semibold shrink-0">
            <span>
              <strong className="text-slate-900">{totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, totalItems)}</strong> of <strong className="text-slate-900">{totalItems.toLocaleString()}</strong>
            </span>
            <select
              value={pageSize}
              onChange={e => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-slate-700"
              title="Items per page"
            >
              <option value={24}>24 / pg</option>
              <option value={48}>48 / pg</option>
              <option value={96}>96 / pg</option>
              <option value={192}>192 / pg</option>
            </select>

            {totalPages > 1 && (
              <div className="flex items-center space-x-0.5">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(1)}
                  className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer"
                  title="First Page"
                >
                  <ChevronsLeft size={13} />
                </button>
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer"
                  title="Previous Page"
                >
                  <ChevronLeft size={13} />
                </button>
                <span className="px-1.5 text-[11px] font-mono font-bold text-slate-800">
                  {currentPage}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer"
                  title="Next Page"
                >
                  <ChevronRight size={13} />
                </button>
                <button
                  type="button"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                  className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer"
                  title="Last Page"
                >
                  <ChevronsRight size={13} />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Content: Grid vs Table */}
      {paginatedColors.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center shadow-3xs space-y-3">
          <Palette size={40} className="mx-auto text-slate-300 stroke-[1.5]" />
          <h3 className="text-sm font-black text-slate-800">No Pantone Colors Found</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            No colors match your current query or category filters. Try resetting the search or filters above.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedCategory('All');
              setOwnershipFilter('all');
              setSelectedModelFilter('All');
              setCurrentPage(1);
            }}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-all cursor-pointer"
          >
            Clear All Filters
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        /* Swatch Card Grid View */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
          {paginatedColors.map(item => {
            const hasModels = item.modelCount > 0;
            return (
              <div
                key={`${item.code}-${item.name}`}
                onClick={() => setSelectedDetailColor(item)}
                className={`group bg-white rounded-2xl border transition-all duration-200 flex flex-col overflow-hidden shadow-3xs hover:shadow-md hover:-translate-y-0.5 cursor-pointer select-none ${
                  hasModels 
                    ? 'border-purple-300 ring-2 ring-purple-100/80 hover:border-purple-400' 
                    : 'border-slate-200 hover:border-indigo-400'
                }`}
                title={`Click to view full color details for "${item.name}" (${item.code})`}
              >
                {/* Visual Textile Swatch Top */}
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedDetailColor(item);
                  }}
                  className="h-28 w-full relative transition-transform duration-300 group-hover:scale-102 flex flex-col justify-between p-2 cursor-pointer"
                  style={{ backgroundColor: item.hex }}
                  title={`Click to view full color details for "${item.name}"`}
                >
                  {/* Top Badges over Swatch */}
                  <div className="flex items-center justify-between w-full">
                    {/* Model Count Badge */}
                    {hasModels ? (
                      <span className="px-2 py-0.5 rounded-md bg-purple-950/80 text-white backdrop-blur-xs text-[9.5px] font-black tracking-tight border border-purple-400/30 shadow-2xs flex items-center space-x-1">
                        <Package size={10} className="stroke-[2.5]" />
                        <span>{item.modelCount} {item.modelCount === 1 ? 'Model' : 'Models'}</span>
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-black/25 text-white/90 text-[8.5px] font-medium backdrop-blur-2xs">
                        0 models
                      </span>
                    )}

                    {/* Custom override tag */}
                    {item.isCustom && (
                      <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-white text-[8.5px] font-black uppercase tracking-wider shadow-2xs">
                        Custom
                      </span>
                    )}
                  </div>

                  {/* Actions overlay at bottom of swatch */}
                  <div className="flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedDetailColor(item);
                      }}
                      className="px-2 py-0.5 rounded-md bg-black/70 hover:bg-black/90 text-white text-[9.5px] font-bold backdrop-blur-xs flex items-center space-x-1 cursor-pointer transition-colors"
                      title="Inspect color details"
                    >
                      <Eye size={10} />
                      <span>Details</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopy(item.hex, 'Hex');
                      }}
                      className="px-2 py-0.5 rounded-md bg-black/60 hover:bg-black/80 text-white text-[9.5px] font-mono font-bold backdrop-blur-xs flex items-center space-x-1 cursor-pointer transition-colors"
                      title="Copy Hex Code"
                    >
                      {copiedText === item.hex ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
                      <span>{item.hex}</span>
                    </button>

                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenAddCustom(item);
                        }}
                        className="p-1 rounded-md bg-black/60 hover:bg-black/80 text-white backdrop-blur-xs cursor-pointer transition-colors"
                        title="Edit Pantone Specification"
                      >
                        <Edit2 size={11} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Bottom Pantone Card Label (authentic Pantone style) */}
                <div className="p-3 bg-white flex flex-col justify-between flex-1 space-y-2">
                  <div>
                    {/* Brand & Code */}
                    <div className="flex items-center justify-between min-h-[18px]">
                      <span className="text-[8.5px] font-black text-slate-400 tracking-wider">
                        {isOfficialTCXCode(item.code) ? 'PANTONE®' : 'CUSTOM'}
                      </span>
                      {isOfficialTCXCode(item.code) ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCopy(item.code, 'TCX Code');
                          }}
                          className="text-[9.5px] font-mono font-black text-slate-800 hover:text-indigo-600 transition-colors flex items-center space-x-1 cursor-pointer"
                          title="Click to copy TCX code"
                        >
                          <span>{item.code}</span>
                        </button>
                      ) : null}
                    </div>

                    {/* Color Name */}
                    <h4 
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedDetailColor(item);
                      }}
                      className="text-xs font-black text-slate-900 tracking-tight leading-snug mt-0.5 truncate hover:text-indigo-600 cursor-pointer transition-colors" 
                      title={`Click to view full details for "${item.name}"`}
                    >
                      {item.name}
                    </h4>

                    {/* Category */}
                    <div className="mt-1 flex items-center space-x-1">
                      <span className="text-[9px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded">
                        {item.category || 'Neutrals'}
                      </span>
                    </div>
                  </div>

                  {/* Associated Models Pills */}
                  {hasModels && (
                    <div className="pt-2 border-t border-slate-100 space-y-1">
                      <span className="text-[8.5px] font-black uppercase text-purple-700 tracking-wider block">
                        Owned By:
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {item.owningModels.slice(0, 3).map(m => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenModel) onOpenModel(m.name);
                              else if (onEditModel) onEditModel(m.name);
                            }}
                            className="px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 truncate max-w-[100px] cursor-pointer transition-colors"
                            title={`View model: ${m.name}`}
                          >
                            {m.name}
                          </button>
                        ))}
                        {item.owningModels.length > 3 && (
                          <span className="px-1 py-0.5 rounded text-[8px] font-bold bg-purple-100 text-purple-800">
                            +{item.owningModels.length - 3}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* If custom override, give Match with Database and Reset options */}
                  {item.isCustom && !isReadOnly && (
                    <div className="pt-2 flex items-center justify-between border-t border-slate-100 mt-1.5">
                      <button
                        type="button"
                        onClick={() => setMatchingColor(item)}
                        className="text-[9.5px] font-black text-purple-700 hover:text-purple-900 bg-purple-50 hover:bg-purple-100 border border-purple-200 px-2 py-0.5 rounded-md flex items-center space-x-1 cursor-pointer transition-colors shadow-3xs"
                        title="Match this custom color with the official database so it is no longer custom"
                      >
                        <Sparkles size={10} />
                        <span>Match with DB</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveCustom(item.name)}
                        className="text-[9px] font-bold text-rose-500 hover:text-rose-700 flex items-center space-x-0.5 cursor-pointer"
                        title="Reset custom override to standard Pantone"
                      >
                        <RotateCcw size={9} />
                        <span>Reset</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Detailed Table List View */
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-3xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-4 w-12 text-center">No</th>
                  <th className="py-3 px-4 w-16">Swatch</th>
                  <th className="py-3 px-4">Color Name</th>
                  <th className="py-3 px-4">Pantone TCX Code</th>
                  <th className="py-3 px-4">Hex Code</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-center">
                    <div className="flex items-center justify-center space-x-1">
                      <span>Model Ownership</span>
                      <ArrowUpDown size={11} className="stroke-[2.5] text-purple-600" />
                    </div>
                  </th>
                  <th className="py-3 px-4">Associated Models</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedColors.map((item, idx) => {
                  const globalIdx = (currentPage - 1) * pageSize + idx + 1;
                  const hasModels = item.modelCount > 0;
                  return (
                    <tr 
                      key={`${item.code}-${item.name}`} 
                      onClick={() => setSelectedDetailColor(item)}
                      className={`hover:bg-slate-50/80 transition-colors cursor-pointer select-none ${
                        hasModels ? 'bg-purple-50/20' : ''
                      }`}
                      title={`Click row to view full color details & specification for "${item.name}" (${item.code})`}
                    >
                      <td className="py-3 px-4 text-center text-slate-400 font-mono text-[11px]">
                        {globalIdx}
                      </td>
                      <td className="py-3 px-4">
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDetailColor(item);
                          }}
                          className="w-10 h-10 rounded-xl border border-slate-200 shadow-2xs flex-shrink-0 cursor-pointer hover:scale-105 active:scale-95 transition-transform"
                          style={{ backgroundColor: item.hex }}
                          title={`Click to view color details for "${item.name}"`}
                        />
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900">
                        <div className="flex items-center space-x-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDetailColor(item);
                            }}
                            className="font-bold text-slate-900 hover:text-indigo-600 transition-colors cursor-pointer text-left"
                            title={`Click to view color details for "${item.name}"`}
                          >
                            {item.name}
                          </button>
                          {item.isCustom && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-black">
                              Custom
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono font-black text-slate-700">
                        {isOfficialTCXCode(item.code) ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopy(item.code, 'TCX Code');
                            }}
                            className="hover:text-indigo-600 flex items-center space-x-1 cursor-pointer"
                            title="Click to copy TCX code"
                          >
                            <span>{item.code}</span>
                            <Copy size={11} className="opacity-0 hover:opacity-100 text-slate-400" />
                          </button>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCopy(item.hex, 'Hex');
                          }}
                          className="hover:text-indigo-600 flex items-center space-x-1 cursor-pointer"
                          title="Click to copy hex"
                        >
                          <span>{item.hex}</span>
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-600">
                          {item.category || 'Neutrals'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {hasModels ? (
                          <span className="px-2.5 py-1 rounded-full text-[10.5px] font-black bg-purple-100 text-purple-800 border border-purple-200 inline-flex items-center space-x-1">
                            <Package size={11} className="stroke-[2.5]" />
                            <span>{item.modelCount} {item.modelCount === 1 ? 'Model' : 'Models'}</span>
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-400">0 models</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {hasModels ? (
                          <div className="flex flex-wrap gap-1 max-w-xs">
                            {item.owningModels.map(m => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (onOpenModel) onOpenModel(m.name);
                                  else if (onEditModel) onEditModel(m.name);
                                }}
                                className="px-2 py-0.5 rounded-md text-[9.5px] font-black bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 cursor-pointer transition-colors"
                              >
                                {m.name}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end space-x-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDetailColor(item);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer transition-colors"
                            title={`Inspect color specifications for "${item.name}"`}
                          >
                            <Eye size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopy(`${item.name} (${item.code})`, 'Specification');
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                            title="Copy full spec text"
                          >
                            <Copy size={13} />
                          </button>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenAddCustom(item);
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                              title="Edit / Override Color"
                            >
                              <Edit2 size={13} />
                            </button>
                          )}
                          {item.isCustom && !isReadOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMatchingColor(item);
                              }}
                              className="px-2 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200/80 rounded-lg text-[10px] font-black flex items-center space-x-1 cursor-pointer transition-colors shadow-3xs"
                              title="Match this custom color with the official database so it is no longer custom"
                            >
                              <Sparkles size={11} />
                              <span>Match with DB</span>
                            </button>
                          )}
                          {item.isCustom && !isReadOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveCustom(item.name);
                              }}
                              className="p-1.5 rounded-lg text-rose-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Reset override"
                            >
                              <RotateCcw size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bottom Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 px-1 text-xs text-slate-500">
          <div className="font-semibold">
            Showing <strong className="text-slate-900">{(currentPage - 1) * pageSize + 1}</strong> to{' '}
            <strong className="text-slate-900">{Math.min(currentPage * pageSize, totalItems)}</strong> of{' '}
            <strong className="text-slate-900">{totalItems.toLocaleString()}</strong> colors
          </div>

          <div className="flex items-center space-x-1">
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(1)}
              className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer"
              title="First Page"
            >
              <ChevronsLeft size={15} />
            </button>
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer"
              title="Previous Page"
            >
              <ChevronLeft size={15} />
            </button>

            {/* Jump Buttons for Page Numbers */}
            <div className="flex items-center space-x-1 px-1">
              {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                let p = currentPage - 2 + i;
                if (currentPage <= 3) p = i + 1;
                else if (currentPage >= totalPages - 2) p = totalPages - 4 + i;
                if (p < 1 || p > totalPages) return null;

                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCurrentPage(p)}
                    className={`w-8 h-8 rounded-xl font-mono text-xs font-bold transition-all cursor-pointer ${
                      currentPage === p
                        ? 'bg-purple-600 text-white shadow-3xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer"
              title="Next Page"
            >
              <ChevronRight size={15} />
            </button>
            <button
              type="button"
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage(totalPages)}
              className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer"
              title="Last Page"
            >
              <ChevronsRight size={15} />
            </button>
          </div>
        </div>
      )}

      {/* Add / Override Custom Pantone Color Modal */}
      {isAddCustomOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => setIsAddCustomOpen(false)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50/50 shrink-0">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center">
                  <Palette size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    {editingColor ? 'Edit Pantone Specification' : 'Add Custom Pantone Color'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Map customized textile TCX codes and hex swatches
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddCustomOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveCustom} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Color Name *</label>
                <input
                  type="text"
                  required
                  value={customName}
                  onChange={e => setCustomName(e.target.value)}
                  placeholder="e.g. Sepia Rose, Milo, Sage Green"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Pantone TCX Code <span className="text-slate-400 font-normal">(Optional — leave blank for custom colors like Broken White)</span>
                </label>
                <input
                  type="text"
                  value={customCode}
                  onChange={e => setCustomCode(e.target.value)}
                  placeholder="e.g. 18-1512 TCX (leave empty if non-TCX)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Hex Color</label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="color"
                      value={customHex.startsWith('#') ? customHex : `#${customHex}`}
                      onChange={e => setCustomHex(e.target.value)}
                      className="w-8 h-8 rounded-lg border border-slate-200 cursor-pointer p-0"
                    />
                    <input
                      type="text"
                      value={customHex}
                      onChange={e => setCustomHex(e.target.value)}
                      placeholder="#A2C2D4"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                  <select
                    value={customCategory}
                    onChange={e => setCustomCategory(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                  >
                    <option value="Neutrals">Neutrals</option>
                    <option value="Browns">Browns</option>
                    <option value="Greens">Greens</option>
                    <option value="Blues">Blues</option>
                    <option value="Pinks">Pinks</option>
                    <option value="Yellows">Yellows</option>
                    <option value="Reds">Reds</option>
                    <option value="Purples">Purples</option>
                    <option value="Custom">Custom</option>
                  </select>
                </div>
              </div>

              {/* Live Preview Card */}
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex items-center space-x-3">
                <div
                  className="w-12 h-12 rounded-xl border border-slate-300 shadow-xs flex-shrink-0"
                  style={{ backgroundColor: customHex }}
                />
                <div className="truncate flex-1">
                  <span className="text-[10px] font-mono font-bold text-slate-400 block">
                    {customCode ? `PANTONE® ${customCode}` : 'CUSTOM SPEC (NO TCX)'}
                  </span>
                  <span className="text-xs font-black text-slate-800 block truncate">
                    {customName || 'Color Name Preview'}
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">{customHex}</span>
                </div>
              </div>

              {/* Database Match Recommendation & No-Longer-Custom Option */}
              {(() => {
                const liveMatches = findClosestDatabaseMatches(customHex, customName, 1);
                if (liveMatches.length === 0) return null;
                const best = liveMatches[0];

                return (
                  <div className="p-3 bg-purple-50/80 rounded-2xl border border-purple-200 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase text-purple-800 flex items-center space-x-1">
                        <Sparkles size={11} className="text-purple-600" />
                        <span>Closest Database Match</span>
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

              <div className="px-5 py-3.5 flex items-center justify-end space-x-2 border-t border-slate-100 bg-slate-50 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsAddCustomOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-700 text-white shadow-3xs"
                >
                  {saveAsOfficialMatch ? 'Save as Official Standard' : 'Save Specification'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Database Match Modal (Single or Batch Mode) */}
      <PantoneMatchModal
        isOpen={Boolean(matchingColor) || isBatchMatchOpen}
        customColor={matchingColor}
        allCustomColors={isBatchMatchOpen ? pantoneWithModels.filter(c => c.isCustom) : []}
        onClose={() => {
          setMatchingColor(null);
          setIsBatchMatchOpen(false);
        }}
        onMatchSuccess={(matchedName, matchedCode) => {
          setUpdateTick(prev => prev + 1);
          showToast(`Successfully matched with official database: ${matchedName} (${matchedCode}) — No longer custom!`);
        }}
        onUpdateCatalogueColors={handleUpdateCatalogueColors}
        catalogue={catalogue}
      />

      {/* Larger Color Inspection Window (Details, HEX, RGB, Lab & Owning Models) */}
      {selectedDetailColor && (
        <ColorDetailModal
          colorName={typeof selectedDetailColor === 'string' ? selectedDetailColor : selectedDetailColor.name}
          pantone={typeof selectedDetailColor === 'object' ? selectedDetailColor : undefined}
          owningModels={
            typeof selectedDetailColor === 'object' && 'owningModels' in selectedDetailColor
              ? (selectedDetailColor as typeof pantoneWithModels[number]).owningModels
              : undefined
          }
          catalogue={catalogue}
          orders={orders}
          onOpenModel={onOpenModel}
          onClose={() => setSelectedDetailColor(null)}
        />
      )}

      {/* Bulk Update & Manage Pantone Database Modal */}
      <PantoneDatabaseUpdateModal
        isOpen={isDbUpdateOpen}
        onClose={() => setIsDbUpdateOpen(false)}
        catalogue={catalogue}
        orders={orders}
        initialTab={dbModalInitialTab}
        onEditEntry={(entry) => handleOpenAddCustom(entry)}
        onUpdated={(msg) => {
          setUpdateTick(prev => prev + 1);
          showToast(msg);
        }}
      />
    </div>
  );
}
