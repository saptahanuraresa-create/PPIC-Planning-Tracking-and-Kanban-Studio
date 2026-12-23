import React, { useState, useMemo, useEffect } from 'react';
import { ModelCatalogueItem, MaterialItem, ProductionOrder, ModelLeadTimesMap } from '../types';
import { 
  BookOpen, 
  Plus, 
  Search, 
  Edit3, 
  Trash2, 
  Sparkles, 
  Copy, 
  Check, 
  Layers, 
  Scissors, 
  Package, 
  X, 
  AlertCircle,
  Clock,
  ArrowRight,
  Filter,
  CheckCircle2,
  LayoutGrid,
  List,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  GitCommit,
  Tag,
  Edit2,
  Pencil,
  DollarSign,
  Coins,
  Download,
  FileSpreadsheet,
  Palette,
  ScrollText,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { getLineSequenceSummary, getAllAvailableModelTags, getModelTagBadgeStyle, normalizeNurrahModelName } from '../utils/modelHelper';
import { isCantDeliver } from '../utils/dateHelper';
import { INITIAL_DEFAULT_CATALOGUE } from '../mockData';
import { ModelExtractConfirmModal, ExtractedModelCandidate } from './ModelExtractConfirmModal';
import {
  getPantoneColor,
  isOfficialTCXCode,
  suggestCustomColorHex,
  inferPantoneCategory,
  applyPantoneBulkUpsert,
} from '../utils/pantoneHelper';
import PantoneColorSpecModal from './PantoneColorSpecModal';
import PantoneCatalogueView from './PantoneCatalogueView';
import ColorDetailModal from './ColorDetailModal';
import ModelBOMModal from './ModelBOMModal';
import MaterialCatalogueView from './MaterialCatalogueView';
import ModelDetailModal from './ModelDetailModal';
import ConfirmDialog from './ConfirmDialog';
import { calculateTotalBOMCost } from '../utils/bomHelper';
import { BOMItem } from '../types';
import { useEscapeKey } from '../hooks/useEscapeKey';
export { INITIAL_DEFAULT_CATALOGUE };

interface ModelCatalogueProps {
  catalogue: ModelCatalogueItem[];
  materialList?: MaterialItem[];
  orders: ProductionOrder[];
  processes?: string[];
  onSaveCatalogue: (newCatalogue: ModelCatalogueItem[], nextLeadTimes?: ModelLeadTimesMap, nextOrders?: ProductionOrder[]) => void;
  onSaveMaterialList?: (nextMaterials: MaterialItem[]) => void;
  onAddNewOrderWithModel?: (model: ModelCatalogueItem) => void;
  modelLeadTimes?: ModelLeadTimesMap;
  onSaveModelLeadTimes?: (newMap: ModelLeadTimesMap) => void;
  isReadOnly?: boolean;
  initialTab?: 'catalogue' | 'bom' | 'pantone';
}

export default function ModelCatalogue({
  catalogue = [],
  materialList = [],
  orders = [],
  processes = ['Cutting', 'Sewing', 'Finish Good'],
  onSaveCatalogue,
  onSaveMaterialList,
  onAddNewOrderWithModel,
  modelLeadTimes = {},
  onSaveModelLeadTimes,
  isReadOnly = false,
  initialTab
}: ModelCatalogueProps) {
  const [activeModelTab, setActiveModelTab] = useState<'catalogue' | 'bom' | 'pantone'>(initialTab || 'catalogue');

  useEffect(() => {
    if (initialTab) {
      setActiveModelTab(initialTab);
    }
  }, [initialTab]);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    return (localStorage.getItem('model_catalogue_view_mode') as 'grid' | 'list') || 'grid';
  });
  const [sortBy, setSortBy] = useState<'name' | 'targetQty' | 'price' | 'orders' | 'cutting' | 'sewing'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const handleSelectModelTab = (nextTab: 'catalogue' | 'bom' | 'pantone') => {
    if (nextTab === activeModelTab) return;
    setActiveModelTab(nextTab);
    setSearchQuery('');
    setTagFilter('All');
    setSortBy('name');
    setSortDir('asc');
  };

  const handleToggleViewMode = (mode: 'grid' | 'list') => {
    setViewMode(mode);
    localStorage.setItem('model_catalogue_view_mode', mode);
  };

  const handleSort = (field: 'name' | 'targetQty' | 'price' | 'orders' | 'cutting' | 'sewing') => {
    if (sortBy === field) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortDir('asc');
    }
  };

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ModelCatalogueItem | null>(null);
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<ModelCatalogueItem | null>(null);
  const [renameCascadeOrders, setRenameCascadeOrders] = useState(true);
  const [autoCreateMissingColors, setAutoCreateMissingColors] = useState(true);

  useEscapeKey(() => setIsModalOpen(false), isModalOpen);
  const [isExtractConfirmOpen, setIsExtractConfirmOpen] = useState(false);
  const [extractCandidates, setExtractCandidates] = useState<ExtractedModelCandidate[]>([]);
  const [pantoneModalItem, setPantoneModalItem] = useState<ModelCatalogueItem | null>(null);
  const [bomModalItem, setBomModalItem] = useState<ModelCatalogueItem | null>(null);
  const [selectedColorDetail, setSelectedColorDetail] = useState<{ colorName: string; modelName?: string } | null>(null);
  const [selectedDetailModel, setSelectedDetailModel] = useState<ModelCatalogueItem | null>(null);

  // Keep open child modals synchronized with latest catalogue updates
  useEffect(() => {
    if (selectedDetailModel) {
      const fresh = catalogue.find(c => c.id === selectedDetailModel.id);
      if (fresh) {
        setSelectedDetailModel(fresh);
      } else {
        setSelectedDetailModel(null);
      }
    }
    if (bomModalItem) {
      const freshBom = catalogue.find(c => c.id === bomModalItem.id);
      if (freshBom) {
        setBomModalItem(freshBom);
      }
    }
    if (pantoneModalItem) {
      const freshPantone = catalogue.find(c => c.id === pantoneModalItem.id);
      if (freshPantone) {
        setPantoneModalItem(freshPantone);
      }
    }
  }, [catalogue]);

  // Form State
  const [formName, setFormName] = useState('');
  const [formTargetQty, setFormTargetQty] = useState<number>(500);
  const [formPrice, setFormPrice] = useState<number | ''>('');
  const [formColorsInput, setFormColorsInput] = useState<string>('');
  const [formCuttingDays, setFormCuttingDays] = useState<number>(3);
  const [formSewingDays, setFormSewingDays] = useState<number>(2);
  const [formTags, setFormTags] = useState<string[]>([]);
  const [newCustomTag, setNewCustomTag] = useState('');
  const [tagFilter, setTagFilter] = useState<string>('All');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showSummary, setShowSummary] = useState(false);

  // Inline quick editing state for table & card fields (targetQty, price, cutting, sewing)
  type InlineFieldType = 'targetQty' | 'price' | 'cutting' | 'sewing';
  interface InlineEditingState {
    itemId: string;
    field: InlineFieldType;
    value: number | string;
  }

  const [inlineEdit, setInlineEdit] = useState<InlineEditingState | null>(null);
  const [recentlySaved, setRecentlySaved] = useState<{ itemId: string; field: InlineFieldType } | null>(null);

  const handleStartInlineEdit = (e: React.MouseEvent, item: ModelCatalogueItem, field: InlineFieldType) => {
    e.stopPropagation();
    if (isReadOnly) return;
    const initialVal = 
      field === 'targetQty' ? item.targetQty :
      field === 'price' ? (item.price ?? '') :
      field === 'cutting' ? (item.standardCuttingLeadDays ?? 3) :
      (item.standardSewingLeadDays ?? 2);

    setInlineEdit({
      itemId: item.id,
      field,
      value: initialVal
    });
  };

  const handleSaveInlineEdit = () => {
    if (!inlineEdit || isReadOnly) return;
    const { itemId, field, value } = inlineEdit;
    const targetItem = catalogue.find(c => c.id === itemId);
    if (!targetItem) {
      setInlineEdit(null);
      return;
    }

    const numVal = Math.round(Number(value));
    if (isNaN(numVal) || numVal < 0) {
      showToast('Please enter a valid positive number');
      return;
    }
    if (field === 'targetQty' && numVal <= 0) {
      showToast('Target quantity must be greater than 0');
      return;
    }

    const now = new Date().toISOString();
    const cleanName = targetItem.name.trim().toUpperCase();

    const nextTargetQty = field === 'targetQty' ? numVal : (targetItem.targetQty || 500);
    const nextPrice = field === 'price' ? (numVal > 0 ? numVal : undefined) : targetItem.price;
    const nextCutting = field === 'cutting' ? numVal : (targetItem.standardCuttingLeadDays ?? 3);
    const nextSewing = field === 'sewing' ? numVal : (targetItem.standardSewingLeadDays ?? 2);

    const nextList = catalogue.map(c => {
      if (c.id === itemId) {
        return {
          ...c,
          targetQty: nextTargetQty,
          price: nextPrice,
          standardCuttingLeadDays: nextCutting,
          standardSewingLeadDays: nextSewing,
          updatedAt: now
        };
      }
      return c;
    });

    let nextLeadTimes: ModelLeadTimesMap | undefined;
    if (field === 'cutting' || field === 'sewing') {
      const existingSetting = modelLeadTimes[cleanName];
      nextLeadTimes = {
        ...modelLeadTimes,
        [cleanName]: {
          ...(existingSetting || {}),
          cuttingLeadDays: nextCutting,
          sewingLeadDays: nextSewing,
          tags: targetItem.tags || existingSetting?.tags || [],
          notes: existingSetting?.notes || `Catalogue default for ${cleanName}`
        }
      };
    }

    onSaveCatalogue(nextList, nextLeadTimes);

    setRecentlySaved({ itemId, field });
    setTimeout(() => setRecentlySaved(null), 2500);

    const fieldLabel = 
      field === 'targetQty' ? `Target Qty set to ${nextTargetQty.toLocaleString()} pcs` :
      field === 'price' ? (nextPrice ? `Unit Price set to Rp ${nextPrice.toLocaleString()}` : 'Unit Price cleared') :
      field === 'cutting' ? `Cutting Lead set to ${nextCutting}d` :
      `Sewing Lead set to ${nextSewing}d`;
    showToast(`Updated ${cleanName}: ${fieldLabel}`);

    setInlineEdit(null);
  };

  const availableTags = useMemo(() => {
    return getAllAvailableModelTags(catalogue, modelLeadTimes);
  }, [catalogue, modelLeadTimes]);

  const toggleFormTag = (tag: string) => {
    setFormTags(prev => 
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  const handleAddNewCustomTag = () => {
    const trimmed = newCustomTag.trim();
    if (trimmed && trimmed !== '50%' && trimmed.toLowerCase() !== '50%') {
      if (!formTags.includes(trimmed)) {
        setFormTags(prev => [...prev, trimmed]);
      }
      setNewCustomTag('');
    }
  };

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  // Helper to determine if an order is active in production
  // Includes model at the start (Start status, first process column, Preparation, etc.), Cutting, Sewing
  // Excludes missed / cannot deliver orders ("dont count the missed one") and completed / Finish Good orders
  const isActiveOrder = (o: ProductionOrder) => {
    if (!o) return false;
    // Don't count missed or cannot deliver orders
    if (o.isMissed || isCantDeliver(o)) return false;
    if (o.isArchived) return false;

    const s = (o.status || '').trim().toLowerCase();
    if (!s) return false;

    // Don't count finished or completed orders
    if (
      s === 'finish good' ||
      s.includes('finish') ||
      s.includes('good') ||
      s.includes('complete') ||
      s === 'fg'
    ) {
      return false;
    }

    if (processes && processes.length > 0) {
      const lastProc = processes[processes.length - 1].trim().toLowerCase();
      if (s === lastProc) return false;
    }

    // Include model at the start (Start status, initial process column, Preparation, Waiting, etc.)
    const startProc = (processes?.[0] || 'start').trim().toLowerCase();
    if (
      s === startProc ||
      s.includes('start') ||
      s.includes('awal') ||
      s.includes('prep') ||
      s.includes('wait') ||
      s.includes('plan')
    ) {
      return true;
    }

    // Include Cutting and Sewing
    if (s.includes('cut') || s.includes('sew')) {
      return true;
    }

    // Any intermediate process stage before finish
    if (processes && processes.length > 0) {
      const matchesProc = processes.some(p => p.trim().toLowerCase() === s);
      if (matchesProc) return true;
    }

    return true;
  };

  // Active Orders (including Start, Cutting, Sewing; excluding Missed/Cannot Deliver)
  const activeOrders = useMemo(() => {
    return orders.filter(o => isActiveOrder(o));
  }, [orders, processes]);

  // Model statistics (usage in active orders, total volume)
  const modelStats = useMemo(() => {
    const statsMap: Record<string, { totalOrders: number; totalCompletedQty: number; totalPlannedQty: number; lastUsedDate?: string }> = {};

    orders.forEach(o => {
      if (!o.styleCode) return;
      const key = o.styleCode.trim().toUpperCase();
      if (!statsMap[key]) {
        statsMap[key] = { totalOrders: 0, totalCompletedQty: 0, totalPlannedQty: 0 };
      }
      // Count active orders: include model at the start, but don't count the missed ones
      if (isActiveOrder(o)) {
        statsMap[key].totalOrders += 1;
      }
      statsMap[key].totalCompletedQty += o.completedQty || 0;
      statsMap[key].totalPlannedQty += o.quantity || 0;
      if (o.dueDate && (!statsMap[key].lastUsedDate || o.dueDate > statsMap[key].lastUsedDate!)) {
        statsMap[key].lastUsedDate = o.dueDate;
      }
    });

    return statsMap;
  }, [orders, processes]);

  // Filtered and sorted catalogue list
  const filteredList = useMemo(() => {
    const list = catalogue.filter(item => {
      const leadTimeTags = modelLeadTimes[item.name.toUpperCase()]?.tags;
      const effectiveTags = item.tags && item.tags.length > 0 ? item.tags : (leadTimeTags || []);
      const q = searchQuery.trim().toLowerCase();
      const matchSearch = 
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.colors && item.colors.some(c => c.toLowerCase().includes(q))) ||
        effectiveTags.some(t => t.toLowerCase().includes(q));
      const matchTag = 
        tagFilter === 'All' 
          ? true 
          : effectiveTags.some(t => t.toLowerCase() === tagFilter.toLowerCase());

      return matchSearch && matchTag;
    });

    return list.sort((a, b) => {
      let comparison = 0;
      if (sortBy === 'name') {
        comparison = a.name.localeCompare(b.name);
      } else if (sortBy === 'targetQty') {
        comparison = (a.targetQty || 0) - (b.targetQty || 0);
      } else if (sortBy === 'price') {
        comparison = (a.price || 0) - (b.price || 0);
      } else if (sortBy === 'cutting') {
        comparison = (a.standardCuttingLeadDays ?? 3) - (b.standardCuttingLeadDays ?? 3);
      } else if (sortBy === 'sewing') {
        comparison = (a.standardSewingLeadDays ?? 2) - (b.standardSewingLeadDays ?? 2);
      } else if (sortBy === 'orders') {
        const ordersA = modelStats[a.name.toUpperCase()]?.totalOrders || 0;
        const ordersB = modelStats[b.name.toUpperCase()]?.totalOrders || 0;
        comparison = ordersA - ordersB;
      }
      return sortDir === 'asc' ? comparison : -comparison;
    });
  }, [catalogue, searchQuery, tagFilter, sortBy, sortDir, modelStats, modelLeadTimes]);

  // Open modal for new model
  const handleOpenAdd = () => {
    setEditingItem(null);
    setFormName('');
    setFormTargetQty(500);
    setFormPrice('');
    setFormColorsInput('');
    setFormCuttingDays(3);
    setFormSewingDays(2);
    setFormTags([]);
    setFormErrors({});
    setRenameCascadeOrders(true);
    setAutoCreateMissingColors(true);
    setIsModalOpen(true);
  };

  // Open modal for editing existing model
  const handleOpenEdit = (item: ModelCatalogueItem) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormTargetQty(item.targetQty || 500);
    setFormPrice(item.price ?? '');
    const existingColors = item.colors || [];
    setFormColorsInput(existingColors.join(', '));
    setFormCuttingDays(item.standardCuttingLeadDays ?? 3);
    setFormSewingDays(item.standardSewingLeadDays ?? 2);
    // Find tags from item or from modelLeadTimes
    const leadTimeTags = modelLeadTimes[item.name.toUpperCase()]?.tags;
    const existingTags = item.tags || leadTimeTags || [];
    setFormTags([...existingTags]);
    setFormErrors({});
    setRenameCascadeOrders(true);
    setAutoCreateMissingColors(true);
    setIsModalOpen(true);
  };

  // Normalize formName for consistent matching & save
  const normalizeCatalogueName = (raw: string) => {
    const base = normalizeNurrahModelName(raw.trim()).replace(/\s+/g, ' ').toUpperCase();
    return base === 'NURRAH' ? 'NURAH' : base;
  };

  // Save model (create or update)
  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;

    const cleanName = normalizeCatalogueName(formName);
    const errs: Record<string, string> = {};
    if (!cleanName) {
      errs.name = 'Model name / Style code is required';
    } else {
      // Check duplicate name AFTER normalization (catches NURRAH vs NURAH or spacing differences)
      const isDuplicate = catalogue.some(c =>
        normalizeCatalogueName(c.name) === cleanName &&
        (!editingItem || c.id !== editingItem.id)
      );
      if (isDuplicate) {
        errs.name = `A model named "${cleanName}" already exists in the catalogue`;
      }
    }

    if (formTargetQty <= 0) {
      errs.targetQty = 'Target quantity must be greater than 0';
    }

    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      return;
    }

    const now = new Date().toISOString();
    const parsedPrice = formPrice !== '' && !isNaN(Number(formPrice)) && Number(formPrice) >= 0 
      ? Math.round(Number(formPrice)) 
      : undefined;

    // Parse comma-separated colors
    const rawColors = formColorsInput
      .split(',')
      .map(c => c.trim())
      .filter(Boolean);
    const uniqueColors: string[] = [];
    rawColors.forEach(c => {
      if (!uniqueColors.some(u => u.toLowerCase() === c.toLowerCase())) {
        uniqueColors.push(c);
      }
    });
    const parsedColors = uniqueColors.length > 0 ? uniqueColors : undefined;

    let nextList: ModelCatalogueItem[];
    const oldNameUpper = editingItem ? editingItem.name.trim().toUpperCase() : '';
    const isRenamed = Boolean(editingItem && oldNameUpper && oldNameUpper !== cleanName);

    if (editingItem) {
      nextList = catalogue.map(c => {
        if (c.id === editingItem.id) {
          const nextAliases = isRenamed
            ? Array.from(
                new Set(
                  [...(c.aliases || []), oldNameUpper]
                    .map(a => a.trim().toUpperCase())
                    .filter(a => a && a !== cleanName)
                )
              )
            : c.aliases;
          return {
            ...c,
            name: cleanName,
            ...(nextAliases && nextAliases.length > 0 ? { aliases: nextAliases } : { aliases: undefined }),
            targetQty: Number(formTargetQty),
            price: parsedPrice,
            colors: parsedColors,
            standardCuttingLeadDays: formCuttingDays,
            standardSewingLeadDays: formSewingDays,
            tags: formTags,
            updatedAt: now
          };
        }
        return c;
      });
    } else {
      const newItem: ModelCatalogueItem = {
        id: `model-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        name: cleanName,
        targetQty: Number(formTargetQty),
        price: parsedPrice,
        colors: parsedColors,
        standardCuttingLeadDays: formCuttingDays,
        standardSewingLeadDays: formSewingDays,
        tags: formTags,
        createdAt: now,
        updatedAt: now
      };
      nextList = [newItem, ...catalogue];
    }

    // Sync lead times map & clean up orphaned old key when renamed
    let nextLeadTimes: ModelLeadTimesMap | undefined;
    if (onSaveModelLeadTimes || isRenamed) {
      nextLeadTimes = { ...modelLeadTimes };
      const oldSetting = isRenamed ? nextLeadTimes[oldNameUpper] : undefined;
      if (isRenamed && oldNameUpper !== 'DEFAULT') {
        delete nextLeadTimes[oldNameUpper];
      }
      const existingSetting = nextLeadTimes[cleanName] || oldSetting;
      nextLeadTimes[cleanName] = {
        ...(existingSetting || {}),
        cuttingLeadDays: formCuttingDays,
        sewingLeadDays: formSewingDays,
        tags: formTags,
        notes: existingSetting?.notes || `Catalogue default for ${cleanName}`
      };
    }

    // Optional atomic order styleCode cascade when renaming an existing model
    let nextOrders: ProductionOrder[] | undefined;
    let updatedOrderCount = 0;
    if (isRenamed && renameCascadeOrders) {
      const normalizedOld = normalizeCatalogueName(oldNameUpper);
      nextOrders = orders.map(o => {
        if (o.isArchived) return o;
        const orderStyleNorm = normalizeCatalogueName(o.styleCode || '');
        if (orderStyleNorm && (orderStyleNorm === oldNameUpper || orderStyleNorm === normalizedOld)) {
          updatedOrderCount += 1;
          return {
            ...o,
            styleCode: cleanName,
            tags: formTags.length > 0 ? Array.from(new Set([...(o.tags || []), ...formTags])) : o.tags
          };
        }
        return o;
      });
      if (updatedOrderCount === 0) {
        nextOrders = undefined;
      }
    }

    onSaveCatalogue(nextList, nextLeadTimes, nextOrders);

    let createdCustomCount = 0;
    if (autoCreateMissingColors && parsedColors && parsedColors.length > 0) {
      const missingCols = parsedColors.filter(col => !getPantoneColor(col));
      if (missingCols.length > 0) {
        const upsertRes = applyPantoneBulkUpsert(
          missingCols.map((col, idx) => ({
            rowNumber: idx + 1,
            name: col,
            code: '',
            hex: suggestCustomColorHex(col),
            category: inferPantoneCategory(col),
            isCustom: true,
          }))
        );
        createdCustomCount = upsertRes.added + upsertRes.updated;
      }
    }

    const customNote =
      createdCustomCount > 0
        ? ` (+${createdCustomCount} custom color${createdCustomCount === 1 ? '' : 's'} added to Pantone DB)`
        : '';

    if (editingItem) {
      showToast(
        (updatedOrderCount > 0
          ? `Renamed to "${cleanName}" & updated ${updatedOrderCount} existing orders.`
          : `Model "${cleanName}" updated successfully.`) + customNote
      );
    } else {
      showToast(`Model "${cleanName}" added to catalogue.${customNote}`);
    }

    setIsModalOpen(false);
  };

  // Delete model (and clean up orphaned lead-time override)
  const handleDeleteItem = (target: ModelCatalogueItem) => {
    if (isReadOnly) return;
    const nextList = catalogue.filter(c => c.id !== target.id);
    const keyUpper = target.name.trim().toUpperCase();
    let nextLeadTimes: ModelLeadTimesMap | undefined;
    if (keyUpper && keyUpper !== 'DEFAULT' && modelLeadTimes[keyUpper]) {
      nextLeadTimes = { ...modelLeadTimes };
      delete nextLeadTimes[keyUpper];
    }
    onSaveCatalogue(nextList, nextLeadTimes);
    setDeleteConfirmItem(null);
    if (selectedDetailModel?.id === target.id) {
      setSelectedDetailModel(null);
    }
    showToast(`Model "${target.name}" removed from catalogue.`);
  };

  // Save Bill of Materials (BOM) for a model
  const handleSaveBOM = (modelId: string, updatedBOM: BOMItem[]) => {
    const nextList = catalogue.map(c => {
      if (c.id === modelId) {
        return {
          ...c,
          bom: updatedBOM,
          updatedAt: new Date().toISOString()
        };
      }
      return c;
    });
    onSaveCatalogue(nextList);
    if (bomModalItem && bomModalItem.id === modelId) {
      setBomModalItem(prev => prev ? { ...prev, bom: updatedBOM } : null);
    }
    if (selectedDetailModel && selectedDetailModel.id === modelId) {
      setSelectedDetailModel(prev => prev ? { ...prev, bom: updatedBOM } : null);
    }
    showToast('Bill of Materials saved successfully.');
  };

  // Seed / Sync from workspace orders with smart diff detection & confirmation modal
  const handleSyncFromOrders = () => {
    if (isReadOnly) return;

    // Collect all styles from orders with normalized keys, quantities, prices, tags, colors, and sample POs
    const styleMap: Record<string, {
      count: number;
      qtys: number[];
      prices: number[];
      tags: Set<string>;
      sampleOrders: string[];
      colors: Set<string>;
    }> = {};

    orders.forEach(o => {
      if (!o.styleCode || !o.styleCode.trim()) return;
      const key = normalizeCatalogueName(o.styleCode);
      if (!key) return;
      if (!styleMap[key]) {
        styleMap[key] = { count: 0, qtys: [], prices: [], tags: new Set<string>(), sampleOrders: [], colors: new Set<string>() };
      }
      styleMap[key].count += 1;
      if (o.quantity > 0) {
        styleMap[key].qtys.push(o.quantity);
      }
      if (typeof o.price === 'number' && o.price > 0) {
        styleMap[key].prices.push(o.price);
      }
      if (o.orderNumber && styleMap[key].sampleOrders.length < 3) {
        styleMap[key].sampleOrders.push(o.orderNumber);
      }

      // Extract comma-separated colors with case-insensitive deduplication
      if (o.color && typeof o.color === 'string') {
        o.color.split(',').forEach(c => {
          const trimmed = c.trim();
          if (trimmed) {
            const already = Array.from(styleMap[key].colors).find(col => col.toLowerCase() === trimmed.toLowerCase());
            if (!already) {
              styleMap[key].colors.add(trimmed);
            }
          }
        });
      }

      // Gather existing tags from this order
      if (Array.isArray(o.tags)) {
        o.tags.forEach(t => {
          const trimmed = (t || '').trim();
          if (trimmed && trimmed !== '50%' && trimmed.toLowerCase() !== '50%') {
            styleMap[key].tags.add(trimmed);
          }
        });
      }

      // Also gather tags from modelLeadTimes if present
      const ltTags = modelLeadTimes[key]?.tags;
      if (Array.isArray(ltTags)) {
        ltTags.forEach(t => {
          const trimmed = (t || '').trim();
          if (trimmed && trimmed !== '50%' && trimmed.toLowerCase() !== '50%') {
            styleMap[key].tags.add(trimmed);
          }
        });
      }
    });

    const newCandidates: ExtractedModelCandidate[] = [];
    const existingMap = new Map(catalogue.map(c => [normalizeCatalogueName(c.name), c]));

    Object.entries(styleMap).forEach(([styleName, data]) => {
      const existingModel = existingMap.get(styleName);
      const avgQty = data.qtys.length > 0
        ? Math.round(data.qtys.reduce((a, b) => a + b, 0) / data.qtys.length)
        : 500;
      const avgOrderPrice = data.prices.length > 0
        ? Math.round(data.prices.reduce((a, b) => a + b, 0) / data.prices.length)
        : undefined;

      if (!existingModel) {
        newCandidates.push({
          id: `model-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          name: styleName,
          targetQty: avgQty,
          price: avgOrderPrice,
          tags: Array.from(data.tags),
          colors: Array.from(data.colors),
          standardCuttingLeadDays: 3,
          standardSewingLeadDays: 2,
          orderCount: data.count,
          sampleOrders: data.sampleOrders,
          selected: true,
          isExistingUpdate: false,
        });
      } else {
        // Check for newly discovered colors, tags, or missing standard unit price
        const existingColors = existingModel.colors || [];
        const newDiscoveredColors = Array.from(data.colors).filter(
          c => !existingColors.some(ec => ec.toLowerCase() === c.toLowerCase())
        );

        const existingTags = existingModel.tags || [];
        const newDiscoveredTags = Array.from(data.tags).filter(
          t => !existingTags.some(et => et.toLowerCase() === t.toLowerCase())
        );

        const hasMissingPrice = (!existingModel.price || existingModel.price <= 0) && Boolean(avgOrderPrice && avgOrderPrice > 0);

        if (newDiscoveredColors.length > 0 || newDiscoveredTags.length > 0 || hasMissingPrice) {
          const changeNotes: string[] = [];
          if (newDiscoveredColors.length > 0) changeNotes.push(`+${newDiscoveredColors.length} Color${newDiscoveredColors.length > 1 ? 's' : ''}`);
          if (newDiscoveredTags.length > 0) changeNotes.push(`+${newDiscoveredTags.length} Tag${newDiscoveredTags.length > 1 ? 's' : ''}`);
          if (hasMissingPrice) changeNotes.push('+Price');

          const mergedColors = [...existingColors, ...newDiscoveredColors];
          const mergedTags = [...existingTags, ...newDiscoveredTags];

          newCandidates.push({
            id: existingModel.id,
            name: existingModel.name,
            targetQty: existingModel.targetQty,
            price: existingModel.price && existingModel.price > 0 ? existingModel.price : avgOrderPrice,
            tags: mergedTags,
            colors: mergedColors,
            standardCuttingLeadDays: existingModel.standardCuttingLeadDays ?? 3,
            standardSewingLeadDays: existingModel.standardSewingLeadDays ?? 2,
            orderCount: data.count,
            sampleOrders: data.sampleOrders,
            selected: true,
            isExistingUpdate: true,
            existingChanges: changeNotes,
          });
        }
      }
    });

    // Also include default styles if catalogue is completely empty and no styles in orders
    if (catalogue.length === 0 && newCandidates.length === 0 && Object.keys(styleMap).length === 0) {
      onSaveCatalogue(INITIAL_DEFAULT_CATALOGUE);
      showToast('Loaded standard master model catalogue.');
      return;
    }

    if (newCandidates.length > 0) {
      setExtractCandidates(newCandidates);
      setIsExtractConfirmOpen(true);
    } else {
      showToast('All styles, colors, tags & prices from orders are already synced.');
    }
  };

  // Confirm extracted models from modal
  const handleConfirmExtract = (selectedModels: ModelCatalogueItem[], createdCustomColorCount: number = 0) => {
    if (isReadOnly || selectedModels.length === 0) return;

    const now = new Date().toISOString();
    // Merge or update models into catalogue
    const updatedCatalogue = catalogue.map(item => {
      const matchingSelected = selectedModels.find(
        s => s.id === item.id || normalizeCatalogueName(s.name) === normalizeCatalogueName(item.name)
      );
      if (matchingSelected) {
        return {
          ...item,
          colors: matchingSelected.colors && matchingSelected.colors.length > 0 ? matchingSelected.colors : item.colors,
          tags: matchingSelected.tags && matchingSelected.tags.length > 0 ? matchingSelected.tags : item.tags,
          price: matchingSelected.price && matchingSelected.price > 0 ? matchingSelected.price : item.price,
          targetQty: matchingSelected.targetQty || item.targetQty,
          updatedAt: now
        };
      }
      return item;
    });

    const newToAdd = selectedModels.filter(
      s => !catalogue.some(item => item.id === s.id || normalizeCatalogueName(item.name) === normalizeCatalogueName(s.name))
    );

    const merged = [...updatedCatalogue, ...newToAdd];

    // Synchronize tags and default lead times into modelLeadTimes map atomically with catalogue save
    let nextLeadTimes: ModelLeadTimesMap | undefined;
    if (onSaveModelLeadTimes) {
      nextLeadTimes = { ...modelLeadTimes };
      selectedModels.forEach(model => {
        const key = model.name.toUpperCase();
        const existingSetting = nextLeadTimes![key];
        nextLeadTimes![key] = {
          ...(existingSetting || {}),
          cuttingLeadDays: model.standardCuttingLeadDays ?? 3,
          sewingLeadDays: model.standardSewingLeadDays ?? 2,
          tags: model.tags && model.tags.length > 0 ? model.tags : (existingSetting?.tags || []),
          notes: existingSetting?.notes || `Extracted from orders for ${model.name}`
        };
      });
    }

    onSaveCatalogue(merged, nextLeadTimes);

    setIsExtractConfirmOpen(false);
    const customMsg =
      createdCustomColorCount > 0
        ? ` & created ${createdCustomColorCount} new custom Pantone color${createdCustomColorCount === 1 ? '' : 's'}`
        : '';
    showToast(
      `Updated catalogue with ${selectedModels.length} ${selectedModels.length === 1 ? 'model' : 'models'}${customMsg}.`
    );
  };

  const totalCatalogQty = useMemo(() => {
    return catalogue.reduce((sum, item) => sum + (item.targetQty || 0), 0);
  }, [catalogue]);

  const totalCatalogValue = useMemo(() => {
    return catalogue.reduce((sum, item) => sum + ((item.targetQty || 0) * (item.price || 0)), 0);
  }, [catalogue]);

  const avgCatalogPrice = useMemo(() => {
    const pricedItems = catalogue.filter(item => typeof item.price === 'number' && item.price > 0);
    if (pricedItems.length === 0) return 0;
    return Math.round(pricedItems.reduce((sum, item) => sum + (item.price || 0), 0) / pricedItems.length);
  }, [catalogue]);

  // Export Model Catalogue to Excel (.xlsx)
  const handleExportToExcel = () => {
    if (catalogue.length === 0) {
      showToast('Catalogue is empty, nothing to export.');
      return;
    }

    const todayStr = new Date().toISOString().split('T')[0];

    const headerRow = [
      'No',
      'Model Name / Style Code',
      'Target Quantity (pcs)',
      'Unit Price (IDR)',
      'BOM Items',
      'BOM Cost / pc (IDR)',
      'Est. Gross Margin (IDR)',
      'Target Portfolio Value (IDR)',
      'Colors',
      'Cutting Lead Time (days)',
      'Sewing Lead Time (days)',
      'Total Lead Time (days)',
      'Production Tags',
      'Active POs',
      'Total Completed Qty (pcs)',
      'Total Planned Qty (pcs)',
      'Last Order Due Date',
      'Created At',
      'Updated At'
    ];

    const dataRows = filteredList.map((item, index) => {
      const stats = modelStats[item.name.toUpperCase()] || { totalOrders: 0, totalCompletedQty: 0, totalPlannedQty: 0 };
      const leadTimeTags = modelLeadTimes[item.name.toUpperCase()]?.tags;
      const effectiveTags = (item.tags && item.tags.length > 0 ? item.tags : (leadTimeTags || []))
        .filter(t => (t || '').trim().toLowerCase() !== '50%');
      
      const cutDays = item.standardCuttingLeadDays ?? 3;
      const sewDays = item.standardSewingLeadDays ?? 2;
      const totalLead = cutDays + sewDays;
      const price = item.price || 0;
      const bomCount = Array.isArray(item.bom) ? item.bom.length : 0;
      const bomCost = bomCount > 0 ? calculateTotalBOMCost(item.bom) : 0;
      const estMargin = price > 0 && bomCost > 0 ? price - bomCost : '';
      const targetVal = (item.targetQty || 0) * price;
      const colorsStr = (item.colors && item.colors.length > 0) ? item.colors.join(', ') : '—';

      return [
        index + 1,
        item.name,
        item.targetQty || 0,
        price > 0 ? price : '',
        bomCount,
        bomCost > 0 ? bomCost : '',
        estMargin,
        targetVal > 0 ? targetVal : '',
        colorsStr,
        cutDays,
        sewDays,
        totalLead,
        effectiveTags.join(', '),
        stats.totalOrders,
        stats.totalCompletedQty,
        stats.totalPlannedQty,
        stats.lastUsedDate || '—',
        item.createdAt ? item.createdAt.split('T')[0] : '—',
        item.updatedAt ? item.updatedAt.split('T')[0] : '—'
      ];
    });

    const totalPcs = filteredList.reduce((sum, item) => sum + (item.targetQty || 0), 0);
    const totalVal = filteredList.reduce((sum, item) => sum + ((item.targetQty || 0) * (item.price || 0)), 0);
    const totalActiveOrders = filteredList.reduce((sum, item) => {
      const stats = modelStats[item.name.toUpperCase()];
      return sum + (stats?.totalOrders || 0);
    }, 0);

    const summaryRow = [
      'TOTAL',
      `${filteredList.length} Models`,
      totalPcs,
      '',
      '',
      '',
      '',
      totalVal > 0 ? totalVal : '',
      '',
      '',
      '',
      '',
      '',
      totalActiveOrders,
      '',
      '',
      '',
      '',
      ''
    ];

    const wsData = [
      ['ISA GARMENT - MODEL CATALOGUE MASTER REPORT'],
      [`Export Date: ${todayStr}`, `Filter: ${tagFilter === 'All' ? 'All Tags' : tagFilter}`, `Search: ${searchQuery || 'None'}`],
      [],
      headerRow,
      ...dataRows,
      [],
      summaryRow
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);

    ws['!cols'] = [
      { wch: 6 },  // No
      { wch: 26 }, // Model Name
      { wch: 22 }, // Target Qty
      { wch: 18 }, // Unit Price
      { wch: 12 }, // BOM Items
      { wch: 20 }, // BOM Cost
      { wch: 22 }, // Est Gross Margin
      { wch: 26 }, // Target Value
      { wch: 26 }, // Colors
      { wch: 24 }, // Cutting Lead
      { wch: 24 }, // Sewing Lead
      { wch: 20 }, // Total Lead
      { wch: 25 }, // Tags
      { wch: 20 }, // Active POs
      { wch: 24 }, // Completed Qty
      { wch: 24 }, // Planned Qty
      { wch: 20 }, // Last Due Date
      { wch: 15 }, // Created At
      { wch: 15 }  // Updated At
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Model Catalogue');
    const filename = `ISA_Model_Catalogue_${todayStr}.xlsx`;
    XLSX.writeFile(wb, filename);

    showToast(`Exported ${filteredList.length} models to Excel (${filename})`);
  };

  return (
    <div id="model-catalogue-container" className="space-y-6 animate-fade-in font-sans antialiased text-slate-800">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white text-xs font-bold px-4 py-2.5 rounded-2xl shadow-xl border border-slate-700 flex items-center space-x-2 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <CheckCircle2 size={16} className="text-emerald-400 stroke-[2.5]" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Submenu Tabs Navigation: Model Catalogue Master vs Pantone Catalogue */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-1.5 rounded-2xl border border-slate-200/90 shadow-3xs">
        <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80 shadow-3xs w-full sm:w-auto">
          <button
            id="model-subtab-catalogue"
            type="button"
            onClick={() => handleSelectModelTab('catalogue')}
            className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[10.5px] lg:text-[10px] xl:text-[11px] font-black uppercase tracking-tight sm:tracking-wider transition-all cursor-pointer select-none ${
              activeModelTab === 'catalogue'
                ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                : 'text-slate-500 hover:text-slate-800 hover:bg-white/40'
            }`}
          >
            <BookOpen size={13} className="stroke-[2.5]" />
            <span>Catalogue Master</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[8.5px] font-mono font-bold ${
              activeModelTab === 'catalogue' ? 'bg-purple-50 text-purple-700' : 'bg-slate-200/70 text-slate-600'
            }`}>
              {catalogue.length}
            </span>
          </button>

          <button
            id="model-subtab-bom"
            type="button"
            onClick={() => handleSelectModelTab('bom')}
            className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[10.5px] lg:text-[10px] xl:text-[11px] font-black uppercase tracking-tight sm:tracking-wider transition-all cursor-pointer select-none ${
              activeModelTab === 'bom'
                ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                : 'text-slate-500 hover:text-slate-800 hover:bg-white/40'
            }`}
          >
            <ScrollText size={13} className="stroke-[2.5] text-purple-600" />
            <span>Material</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[8.5px] font-mono font-bold ${
              activeModelTab === 'bom' ? 'bg-purple-50 text-purple-700' : 'bg-slate-200/70 text-slate-600'
            }`}>
              {materialList.length}
            </span>
          </button>

          <button
            id="model-subtab-pantone"
            type="button"
            onClick={() => handleSelectModelTab('pantone')}
            className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[10.5px] lg:text-[10px] xl:text-[11px] font-black uppercase tracking-tight sm:tracking-wider transition-all cursor-pointer select-none ${
              activeModelTab === 'pantone'
                ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                : 'text-slate-500 hover:text-slate-800 hover:bg-white/40'
            }`}
          >
            <Palette size={13} className="stroke-[2.5] text-indigo-500" />
            <span>Pantone Catalogue</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[8.5px] font-mono font-bold ${
              activeModelTab === 'pantone' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-200/70 text-slate-600'
            }`}>
              TCX
            </span>
          </button>
        </div>

      </div>

      {activeModelTab === 'bom' ? (
        <MaterialCatalogueView
          materials={materialList}
          onSaveMaterials={(next) => onSaveMaterialList?.(next)}
          isReadOnly={isReadOnly}
        />
      ) : activeModelTab === 'pantone' ? (
        <PantoneCatalogueView
          catalogue={catalogue}
          orders={orders}
          isReadOnly={isReadOnly}
          onSaveCatalogue={onSaveCatalogue}
          onOpenModel={(modelName) => {
            const found = catalogue.find(c => c.name.toUpperCase() === modelName.toUpperCase());
            if (found) {
              setPantoneModalItem(found);
            }
          }}
          onEditModel={(modelName) => {
            const found = catalogue.find(c => c.name.toUpperCase() === modelName.toUpperCase());
            if (found) {
              setActiveModelTab('catalogue');
              handleOpenEdit(found);
            }
          }}
        />
      ) : (
        <>
          {/* Header Banner & Collapsible Metrics */}
      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-3.5 shadow-3xs">
        <div className={`flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${showSummary ? 'pb-4 border-b border-slate-100' : ''}`}>
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-600 shadow-3xs flex-shrink-0">
              <BookOpen size={20} className="stroke-[2.2]" />
            </div>
            <div className="flex items-center flex-wrap gap-2.5">
              <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">Model Catalogue</h2>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-bold font-mono">
                {catalogue.length} models • {activeOrders.length} active POs
              </span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowSummary(prev => !prev)}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition-all cursor-pointer"
              title="Toggle Catalogue Summary Metrics"
            >
              <span>{showSummary ? 'Hide Summary' : 'Show Summary'}</span>
              {showSummary ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
            <button
              onClick={() => setActiveModelTab('pantone')}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100/90 text-indigo-700 border border-indigo-200 shadow-3xs transition-all cursor-pointer"
              title="Open Pantone Catalogue sorted by model frequency"
            >
              <Palette size={13} className="stroke-[2.5]" />
              <span>Pantone Catalogue</span>
            </button>
            <button
              onClick={handleExportToExcel}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100/90 text-emerald-800 border border-emerald-200 shadow-3xs transition-all cursor-pointer"
              title="Export Model Catalogue to Excel (.xlsx)"
            >
              <FileSpreadsheet size={13} className="text-emerald-600 stroke-[2.2]" />
              <span>Export Excel</span>
            </button>
            <button
              onClick={handleSyncFromOrders}
              disabled={isReadOnly}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200/80 border border-slate-200 transition-all cursor-pointer disabled:opacity-50"
              title="Sync & Extract styles from active workspace orders into catalogue"
            >
              <Sparkles size={13} className="text-purple-600 stroke-[2.2]" />
              <span>Extract from Orders</span>
            </button>
            <button
              onClick={handleOpenAdd}
              disabled={isReadOnly}
              className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-700 text-white shadow-3xs transition-all cursor-pointer disabled:opacity-50"
            >
              <Plus size={14} className="stroke-[2.5]" />
              <span>Add New Model</span>
            </button>
          </div>
        </div>

        {/* Quick KPI Stat Cards */}
        {showSummary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-4 tabular-nums">
          <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-3.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">Catalogued Models</span>
            <div className="flex items-baseline space-x-1.5">
              <span className="text-xl font-black text-slate-900 font-mono">{catalogue.length}</span>
              <span className="text-[11px] font-bold text-slate-500">
                styles · {catalogue.filter(c => c.bom && c.bom.length > 0).length} BOM
              </span>
            </div>
          </div>

          <div className="bg-purple-50/50 border border-purple-100 rounded-2xl p-3.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-purple-600 block mb-1">Standard Target Qty</span>
            <div className="flex items-baseline space-x-1.5">
              <span className="text-xl font-black text-purple-900 font-mono">
                {catalogue.length > 0 ? Math.round(totalCatalogQty / catalogue.length).toLocaleString() : 0}
              </span>
              <span className="text-[11px] font-bold text-purple-600">avg / PO</span>
            </div>
          </div>

          <div className="bg-amber-50/50 border border-amber-100 rounded-2xl p-3.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 block mb-1">Avg Unit Price</span>
            <div className="flex items-baseline space-x-1.5">
              <span className="text-xl font-black text-amber-950 font-mono">
                {avgCatalogPrice > 0 ? `Rp ${avgCatalogPrice.toLocaleString()}` : '—'}
              </span>
              <span className="text-[11px] font-bold text-amber-700">/ pc</span>
            </div>
          </div>

          <div className="bg-indigo-50/50 border border-indigo-100 rounded-2xl p-3.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 block mb-1">Active POs</span>
            <div className="flex items-baseline space-x-1.5">
              <span className="text-xl font-black text-indigo-900 font-mono">{activeOrders.length}</span>
              <span className="text-[11px] font-bold text-indigo-600">in Pipeline</span>
            </div>
          </div>

          <div className="bg-emerald-50/50 border border-emerald-100 rounded-2xl p-3.5 col-span-2 sm:col-span-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 block mb-1">
              {totalCatalogValue > 0 ? 'Target Portfolio Value' : 'Total Target Capacity'}
            </span>
            <div className="flex items-baseline space-x-1.5">
              <span className="text-xl font-black text-emerald-900 font-mono">
                {totalCatalogValue > 0 
                  ? `Rp ${(totalCatalogValue / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 1 })}M`
                  : totalCatalogQty.toLocaleString()}
              </span>
              <span className="text-[11px] font-bold text-emerald-600">
                {totalCatalogValue > 0 ? 'est. value' : 'pcs total'}
              </span>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* View Mode, Production Tag Filters, and Search Controls */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-3xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          {/* Search bar */}
          <div className="relative w-full sm:w-72">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 stroke-[2.2]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search model name or style code..."
              className="w-full pl-9 pr-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 text-slate-800 placeholder-slate-400 font-medium transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1 cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Production Tag Filters */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            {['All', ...availableTags].map((tagId) => {
              const isActive = tagFilter === tagId;
              const count = tagId === 'All' 
                ? catalogue.length 
                : catalogue.filter(item => {
                    const leadTimeTags = modelLeadTimes[item.name.toUpperCase()]?.tags;
                    const effectiveTags = item.tags && item.tags.length > 0 ? item.tags : (leadTimeTags || []);
                    return effectiveTags.some(t => t.toLowerCase() === tagId.toLowerCase());
                  }).length;
              const style = getModelTagBadgeStyle(tagId, isActive);

              return (
                <button
                  key={tagId}
                  id={`catalogue-tag-filter-${tagId.toLowerCase()}`}
                  onClick={() => setTagFilter(tagId)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all border flex items-center space-x-1.5 shrink-0 cursor-pointer ${
                    isActive ? style.active : style.idle
                  }`}
                >
                  <span>{tagId === 'All' ? 'All Models' : tagId}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-600 border border-slate-200/60'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center space-x-3 shrink-0 justify-between sm:justify-end">
          {/* View Mode Toggle */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 shadow-3xs shrink-0">
            <button
              id="catalogue-grid-view-btn"
              onClick={() => handleToggleViewMode('grid')}
              className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-white text-purple-700 shadow-3xs font-black'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Grid View (Cards)"
            >
              <LayoutGrid size={14} className="stroke-[2.2]" />
              <span className="text-[11px] hidden md:inline">Grid</span>
            </button>
            <button
              id="catalogue-list-view-btn"
              onClick={() => handleToggleViewMode('list')}
              className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white text-purple-700 shadow-3xs font-black'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="List View (Table)"
            >
              <List size={14} className="stroke-[2.2]" />
              <span className="text-[11px] hidden md:inline">List</span>
            </button>
          </div>
        </div>
      </div>

      {/* Models Catalogue List / Grid */}
      {filteredList.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center shadow-3xs">
          <div className="w-14 h-14 rounded-3xl bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-600 mx-auto mb-3.5">
            <BookOpen size={26} className="stroke-[2]" />
          </div>
          <h3 className="text-base font-black text-slate-800 tracking-tight">No Models Found in Catalogue</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 mb-5">
            {searchQuery 
              ? `No model styles matched "${searchQuery}". Try a different keyword.` 
              : "Your model catalogue is currently empty. You can add your first model or extract styles from your current workspace orders."}
          </p>
          <div className="flex items-center justify-center space-x-3">
            <button
              onClick={handleSyncFromOrders}
              disabled={isReadOnly}
              className="px-4 py-2 text-xs font-bold rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 transition-all cursor-pointer"
            >
              Load Standard Catalogue
            </button>
            <button
              onClick={handleOpenAdd}
              disabled={isReadOnly}
              className="px-4 py-2 text-xs font-black rounded-xl bg-purple-600 text-white hover:bg-purple-700 shadow-3xs transition-all cursor-pointer"
            >
              Add First Model
            </button>
          </div>
        </div>
      ) : viewMode === 'list' ? (
        /* List / Table View */
        <div className="bg-white rounded-3xl border border-slate-200 shadow-3xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[620px]">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[10.5px] font-black uppercase tracking-wider text-slate-500 select-none">
                  <th 
                    onClick={() => handleSort('name')}
                    className="py-3 px-4 cursor-pointer hover:text-purple-700 transition-colors"
                  >
                    <div className="flex items-center space-x-1.5">
                      <span>Model Name / Code</span>
                      {sortBy === 'name' ? (
                        sortDir === 'asc' ? <ArrowUp size={12} className="text-purple-600" /> : <ArrowDown size={12} className="text-purple-600" />
                      ) : (
                        <ArrowUpDown size={11} className="text-slate-300" />
                      )}
                    </div>
                  </th>
                  <th className="py-3 px-3 text-left">
                    <div className="flex items-center space-x-1.5">
                      <Palette size={12} className="text-pink-500 stroke-[2.4]" />
                      <span>Colors</span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('targetQty')}
                    className="py-3 px-4 cursor-pointer hover:text-purple-700 transition-colors text-right"
                    title="Sort by Target Quantity. Click pills below to edit directly."
                  >
                    <div className="flex items-center justify-end space-x-1.5">
                      <span>Target Qty</span>
                      {sortBy === 'targetQty' ? (
                        sortDir === 'asc' ? <ArrowUp size={12} className="text-purple-600" /> : <ArrowDown size={12} className="text-purple-600" />
                      ) : (
                        <ArrowUpDown size={11} className="text-slate-300" />
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('price')}
                    className="py-3 px-3 cursor-pointer hover:text-purple-700 transition-colors text-right"
                    title="Sort by Unit Price. Click pills below to edit directly."
                  >
                    <div className="flex items-center justify-end space-x-1.5">
                      <span>Price / Unit</span>
                      {sortBy === 'price' ? (
                        sortDir === 'asc' ? <ArrowUp size={12} className="text-purple-600" /> : <ArrowDown size={12} className="text-purple-600" />
                      ) : (
                        <ArrowUpDown size={11} className="text-slate-300" />
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('cutting')}
                    className="py-3 px-3 cursor-pointer hover:text-purple-700 transition-colors text-center"
                    title="Sort by Cutting Lead Days. Click pills below to edit directly."
                  >
                    <div className="flex items-center justify-center space-x-1.5">
                      <span>Cutting Lead</span>
                      {sortBy === 'cutting' ? (
                        sortDir === 'asc' ? <ArrowUp size={12} className="text-purple-600" /> : <ArrowDown size={12} className="text-purple-600" />
                      ) : (
                        <ArrowUpDown size={11} className="text-slate-300" />
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('sewing')}
                    className="py-3 px-3 cursor-pointer hover:text-purple-700 transition-colors text-center"
                    title="Sort by Sewing Lead Days. Click pills below to edit directly."
                  >
                    <div className="flex items-center justify-center space-x-1.5">
                      <span>Sewing Lead</span>
                      {sortBy === 'sewing' ? (
                        sortDir === 'asc' ? <ArrowUp size={12} className="text-purple-600" /> : <ArrowDown size={12} className="text-purple-600" />
                      ) : (
                        <ArrowUpDown size={11} className="text-slate-300" />
                      )}
                    </div>
                  </th>
                  <th className="py-3 px-3.5 text-center" title="Bill of Materials components and material cost per garment">
                    <div className="flex items-center justify-center space-x-1">
                      <ScrollText size={12} className="text-purple-600" />
                      <span>BOM (Materials)</span>
                    </div>
                  </th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700 tabular-nums">
                {filteredList.map((item, idx) => {
                  const stats = modelStats[item.name.toUpperCase()] || { totalOrders: 0, totalCompletedQty: 0, totalPlannedQty: 0 };
                  const itemBomCost = item.bom && item.bom.length > 0 ? calculateTotalBOMCost(item.bom) : 0;
                  const itemMarginPct = item.price && item.price > 0 && itemBomCost > 0
                    ? Math.round(((item.price - itemBomCost) / item.price) * 100)
                    : null;

                  return (
                    <tr 
                      key={item.id} 
                      onClick={() => setSelectedDetailModel(item)}
                      className={`hover:bg-purple-50/40 cursor-pointer transition-colors group ${idx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'}`}
                      title="Click row to view model details"
                    >
                      {/* Model Name */}
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-2.5">
                          <div className="w-7 h-7 rounded-lg bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-700 font-mono font-black text-xs shrink-0">
                            {item.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center space-x-2 flex-nowrap whitespace-nowrap">
                              <span className="font-bold text-slate-900 group-hover:text-purple-700 transition-colors shrink-0">
                                {item.name}
                              </span>
                              {/* Tags in 1 single row */}
                              {(() => {
                                const leadTimeTags = modelLeadTimes[item.name.toUpperCase()]?.tags;
                                const effectiveTags = (item.tags && item.tags.length > 0 ? item.tags : (leadTimeTags || []))
                                  .filter(t => (t || '').trim().toLowerCase() !== '50%');
                                if (effectiveTags.length === 0) return null;
                                return (
                                  <div className="flex items-center gap-1 flex-nowrap whitespace-nowrap">
                                    {effectiveTags.map(t => {
                                      const tLower = t.toLowerCase();
                                      let badgeStyle = 'bg-slate-100 text-slate-700 border-slate-200';
                                      if (tLower.includes('bordir')) badgeStyle = 'bg-violet-50 text-violet-700 border-violet-200';
                                      else if (tLower.includes('payet')) badgeStyle = 'bg-amber-50 text-amber-700 border-amber-200';
                                      else if (tLower.includes('50%') || tLower.includes('50')) badgeStyle = 'bg-teal-50 text-teal-700 border-teal-200 font-mono';
                                      return (
                                        <span key={t} className={`px-1.5 py-0.2 rounded text-[8.5px] font-black uppercase border whitespace-nowrap shrink-0 ${badgeStyle}`}>
                                          {t}
                                        </span>
                                      );
                                    })}
                                  </div>
                                );
                              })()}
                            </div>
                            <span className="text-[10px] font-medium text-slate-400">
                              {stats.totalOrders} active {stats.totalOrders === 1 ? 'PO' : 'POs'}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Model Colors */}
                      <td className="py-3 px-3 text-left">
                        {item.colors && item.colors.length > 0 ? (
                          <div className="flex items-center gap-1.5 flex-wrap max-w-[220px]">
                            {item.colors.slice(0, 2).map((col) => {
                              const pantone = getPantoneColor(col);
                              const hasOfficial = isOfficialTCXCode(pantone?.code);
                              return (
                                <button
                                  type="button"
                                  key={col}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedColorDetail({ colorName: col, modelName: item.name });
                                  }}
                                  className="px-2 py-0.5 rounded-md text-[9px] font-bold bg-slate-50 hover:bg-purple-50 text-slate-700 hover:text-purple-800 border border-slate-200/90 hover:border-purple-200 font-mono whitespace-nowrap flex items-center gap-1.5 transition-all cursor-pointer shadow-3xs"
                                  title={hasOfficial ? `Pantone: ${pantone!.code} (${pantone!.name}) • Click to view full color details` : `Color: ${col} • Click to view details`}
                                >
                                  <span 
                                    className="h-2 w-2 rounded-full shrink-0 border border-black/15 shadow-3xs" 
                                    style={{ backgroundColor: pantone ? pantone.hex : '#94a3b8' }}
                                  />
                                  <span>{col}</span>
                                </button>
                              );
                            })}
                            {item.colors.length > 2 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPantoneModalItem(item);
                                }}
                                className="px-1.5 py-0.5 rounded-md text-[8.5px] font-black bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200/90 cursor-pointer flex items-center gap-0.5 shadow-3xs transition-all"
                                title={`View all ${item.colors.length} colors and Pantone TCX specifications`}
                              >
                                <Palette size={9} className="text-pink-600" />
                                <span>+{item.colors.length - 2} Info</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-300 italic font-mono">—</span>
                        )}
                      </td>

                      {/* Target Quantity (Directly Editable) */}
                      <td className="py-3 px-4 text-right">
                        {inlineEdit?.itemId === item.id && inlineEdit?.field === 'targetQty' ? (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center space-x-1 justify-end animate-in fade-in duration-150"
                          >
                            <div className="relative flex items-center">
                              <input
                                type="number"
                                min="1"
                                step="1"
                                autoFocus
                                value={inlineEdit.value}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveInlineEdit();
                                  else if (e.key === 'Escape') setInlineEdit(null);
                                }}
                                className="w-24 px-2 py-0.5 text-xs font-mono font-black text-emerald-950 bg-white border-2 border-emerald-500 rounded-lg text-right shadow-xs focus:outline-none focus:ring-2 focus:ring-emerald-400"
                                placeholder="Qty"
                              />
                              <span className="ml-1 text-[9px] font-bold text-emerald-700">pcs</span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSaveInlineEdit();
                              }}
                              className="p-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white shadow-3xs transition-all cursor-pointer"
                              title="Save Target Quantity (Enter)"
                            >
                              <Check size={11} className="stroke-[3]" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInlineEdit(null);
                              }}
                              className="p-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 transition-all cursor-pointer"
                              title="Cancel (Esc)"
                            >
                              <X size={11} className="stroke-[2.5]" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => handleStartInlineEdit(e, item, 'targetQty')}
                            disabled={isReadOnly}
                            className={`group/edit inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-lg font-mono font-black text-xs border transition-all cursor-pointer select-none ${
                              recentlySaved?.itemId === item.id && recentlySaved?.field === 'targetQty'
                                ? 'bg-emerald-100 text-emerald-950 border-emerald-400 ring-2 ring-emerald-300 scale-105'
                                : 'bg-emerald-50 hover:bg-emerald-100/90 text-emerald-800 border-emerald-200/80 hover:border-emerald-300 shadow-3xs hover:scale-[1.03]'
                            } disabled:cursor-default disabled:hover:scale-100`}
                            title="Click to edit Target Qty directly"
                          >
                            <span>{item.targetQty.toLocaleString()}</span>
                            <span className="text-[9px] font-bold text-emerald-600">pcs</span>
                            <Edit2 size={9} className="text-emerald-500 opacity-0 group-hover/edit:opacity-100 transition-opacity ml-0.5 shrink-0" />
                          </button>
                        )}
                      </td>

                      {/* Price / Unit (Directly Editable) */}
                      <td className="py-3 px-3 text-right">
                        {inlineEdit?.itemId === item.id && inlineEdit?.field === 'price' ? (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center space-x-1 justify-end animate-in fade-in duration-150"
                          >
                            <div className="relative flex items-center">
                              <span className="mr-1 text-[10px] font-bold text-amber-700">Rp</span>
                              <input
                                type="number"
                                min="0"
                                step="1000"
                                autoFocus
                                value={inlineEdit.value}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveInlineEdit();
                                  else if (e.key === 'Escape') setInlineEdit(null);
                                }}
                                className="w-24 px-2 py-0.5 text-xs font-mono font-black text-amber-950 bg-white border-2 border-amber-500 rounded-lg text-right shadow-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                                placeholder="0"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSaveInlineEdit();
                              }}
                              className="p-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white shadow-3xs transition-all cursor-pointer"
                              title="Save Price (Enter)"
                            >
                              <Check size={11} className="stroke-[3]" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInlineEdit(null);
                              }}
                              className="p-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 transition-all cursor-pointer"
                              title="Cancel (Esc)"
                            >
                              <X size={11} className="stroke-[2.5]" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => handleStartInlineEdit(e, item, 'price')}
                            disabled={isReadOnly}
                            className={`group/edit inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-lg font-mono font-black text-xs border transition-all cursor-pointer select-none ${
                              recentlySaved?.itemId === item.id && recentlySaved?.field === 'price'
                                ? 'bg-amber-100 text-amber-950 border-amber-400 ring-2 ring-amber-300 scale-105'
                                : item.price && item.price > 0
                                  ? 'bg-amber-50 hover:bg-amber-100/90 text-amber-900 border-amber-200/80 hover:border-amber-300 shadow-3xs hover:scale-[1.03]'
                                  : 'bg-slate-50 hover:bg-slate-100 text-slate-400 hover:text-slate-600 border-slate-200/60 shadow-3xs hover:scale-[1.03]'
                            } disabled:cursor-default disabled:hover:scale-100`}
                            title="Click to edit Price directly"
                          >
                            <span>{item.price && item.price > 0 ? `Rp ${item.price.toLocaleString()}` : '—'}</span>
                            <Edit2 size={9} className="text-amber-500 opacity-0 group-hover/edit:opacity-100 transition-opacity ml-0.5 shrink-0" />
                          </button>
                        )}
                      </td>

                      {/* Cutting Lead Days (Directly Editable) */}
                      <td className="py-3 px-3 text-center">
                        {inlineEdit?.itemId === item.id && inlineEdit?.field === 'cutting' ? (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center space-x-1 justify-center animate-in fade-in duration-150"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const cur = Number(inlineEdit.value) || 0;
                                setInlineEdit({ ...inlineEdit, value: Math.max(0, cur - 1) });
                              }}
                              className="w-5 h-5 flex items-center justify-center rounded bg-blue-100 hover:bg-blue-200 text-blue-800 text-xs font-black cursor-pointer select-none transition-all active:scale-95"
                              title="Minus 1 day"
                            >
                              -
                            </button>
                            <div className="relative flex items-center">
                              <input
                                type="number"
                                min="0"
                                max="60"
                                step="1"
                                autoFocus
                                value={inlineEdit.value}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveInlineEdit();
                                  else if (e.key === 'Escape') setInlineEdit(null);
                                }}
                                className="w-11 px-1 py-0.5 text-xs font-mono font-black text-blue-950 bg-white border-2 border-blue-500 rounded-lg text-center shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-400"
                              />
                              <span className="ml-0.5 text-[9px] font-bold text-blue-700">d</span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const cur = Number(inlineEdit.value) || 0;
                                setInlineEdit({ ...inlineEdit, value: cur + 1 });
                              }}
                              className="w-5 h-5 flex items-center justify-center rounded bg-blue-100 hover:bg-blue-200 text-blue-800 text-xs font-black cursor-pointer select-none transition-all active:scale-95"
                              title="Add 1 day"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSaveInlineEdit();
                              }}
                              className="p-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white shadow-3xs transition-all cursor-pointer ml-0.5"
                              title="Save Cutting Lead Time (Enter)"
                            >
                              <Check size={11} className="stroke-[3]" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInlineEdit(null);
                              }}
                              className="p-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 transition-all cursor-pointer"
                              title="Cancel (Esc)"
                            >
                              <X size={11} className="stroke-[2.5]" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => handleStartInlineEdit(e, item, 'cutting')}
                            disabled={isReadOnly}
                            className={`group/edit inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold border transition-all cursor-pointer select-none ${
                              recentlySaved?.itemId === item.id && recentlySaved?.field === 'cutting'
                                ? 'bg-blue-100 text-blue-950 border-blue-400 ring-2 ring-blue-300 scale-105'
                                : 'bg-blue-50 hover:bg-blue-100/90 text-blue-800 border-blue-100 hover:border-blue-300 shadow-3xs hover:scale-[1.03]'
                            } disabled:cursor-default disabled:hover:scale-100`}
                            title="Click to edit Cutting Lead directly"
                          >
                            <Scissors size={10} className="text-blue-600 stroke-[2.2]" />
                            <span>{item.standardCuttingLeadDays ?? 3}d</span>
                            <Edit2 size={9} className="text-blue-500 opacity-0 group-hover/edit:opacity-100 transition-opacity ml-0.5 shrink-0" />
                          </button>
                        )}
                      </td>

                      {/* Sewing Lead Days (Directly Editable) */}
                      <td className="py-3 px-3 text-center">
                        {inlineEdit?.itemId === item.id && inlineEdit?.field === 'sewing' ? (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center space-x-1 justify-center animate-in fade-in duration-150"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const cur = Number(inlineEdit.value) || 0;
                                setInlineEdit({ ...inlineEdit, value: Math.max(0, cur - 1) });
                              }}
                              className="w-5 h-5 flex items-center justify-center rounded bg-orange-100 hover:bg-orange-200 text-orange-800 text-xs font-black cursor-pointer select-none transition-all active:scale-95"
                              title="Minus 1 day"
                            >
                              -
                            </button>
                            <div className="relative flex items-center">
                              <input
                                type="number"
                                min="0"
                                max="60"
                                step="1"
                                autoFocus
                                value={inlineEdit.value}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveInlineEdit();
                                  else if (e.key === 'Escape') setInlineEdit(null);
                                }}
                                className="w-11 px-1 py-0.5 text-xs font-mono font-black text-orange-950 bg-white border-2 border-orange-500 rounded-lg text-center shadow-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                              />
                              <span className="ml-0.5 text-[9px] font-bold text-orange-700">d</span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const cur = Number(inlineEdit.value) || 0;
                                setInlineEdit({ ...inlineEdit, value: cur + 1 });
                              }}
                              className="w-5 h-5 flex items-center justify-center rounded bg-orange-100 hover:bg-orange-200 text-orange-800 text-xs font-black cursor-pointer select-none transition-all active:scale-95"
                              title="Add 1 day"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSaveInlineEdit();
                              }}
                              className="p-1 rounded-md bg-orange-600 hover:bg-orange-700 text-white shadow-3xs transition-all cursor-pointer ml-0.5"
                              title="Save Sewing Lead Time (Enter)"
                            >
                              <Check size={11} className="stroke-[3]" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInlineEdit(null);
                              }}
                              className="p-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 transition-all cursor-pointer"
                              title="Cancel (Esc)"
                            >
                              <X size={11} className="stroke-[2.5]" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => handleStartInlineEdit(e, item, 'sewing')}
                            disabled={isReadOnly}
                            className={`group/edit inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold border transition-all cursor-pointer select-none ${
                              recentlySaved?.itemId === item.id && recentlySaved?.field === 'sewing'
                                ? 'bg-orange-100 text-orange-950 border-orange-400 ring-2 ring-orange-300 scale-105'
                                : 'bg-orange-50 hover:bg-orange-100/90 text-orange-800 border-orange-100 hover:border-orange-300 shadow-3xs hover:scale-[1.03]'
                            } disabled:cursor-default disabled:hover:scale-100`}
                            title="Click to edit Sewing Lead directly"
                          >
                            <Layers size={10} className="text-orange-600 stroke-[2.2]" />
                            <span>{item.standardSewingLeadDays ?? 2}d</span>
                            <Edit2 size={9} className="text-orange-500 opacity-0 group-hover/edit:opacity-100 transition-opacity ml-0.5 shrink-0" />
                          </button>
                        )}
                      </td>

                      {/* Bill of Materials (BOM) */}
                      <td className="py-3 px-3.5 text-center whitespace-nowrap">
                        {item.bom && item.bom.length > 0 ? (
                          <div className="flex flex-col items-center">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setBomModalItem(item);
                              }}
                              className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-xl text-[10.5px] font-extrabold bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200/90 shadow-3xs cursor-pointer transition-all hover:scale-[1.03]"
                              title="Click to view & edit Bill of Materials"
                            >
                              <ScrollText size={11} className="text-purple-600 shrink-0" />
                              <span>{item.bom.length} items</span>
                              <span className="font-mono font-black text-purple-950 ml-0.5">
                                (Rp {itemBomCost.toLocaleString()})
                              </span>
                            </button>
                            {itemMarginPct !== null && (
                              <span className={`text-[9.5px] font-bold mt-0.5 ${
                                itemMarginPct >= 35 ? 'text-emerald-700' : itemMarginPct >= 15 ? 'text-amber-700' : 'text-rose-600'
                              }`}>
                                Margin {itemMarginPct}%
                              </span>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setBomModalItem(item);
                            }}
                            className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg text-[9.5px] font-bold text-slate-400 hover:text-purple-700 hover:bg-purple-50 border border-dashed border-slate-300 hover:border-purple-300 cursor-pointer transition-all"
                            title="Add Bill of Materials"
                          >
                            <Plus size={10} />
                            <span>Add BOM</span>
                          </button>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end space-x-1" onClick={(e) => e.stopPropagation()}>
                          {onAddNewOrderWithModel && !isReadOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onAddNewOrderWithModel(item);
                              }}
                              className="px-2 py-1 rounded-lg text-[10px] font-black text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200/80 transition-all cursor-pointer flex items-center space-x-1 mr-1"
                              title={`Create new PO for ${item.name}`}
                            >
                              <Plus size={11} className="stroke-[2.5]" />
                              <span>PO</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenEdit(item);
                            }}
                            disabled={isReadOnly}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all cursor-pointer disabled:opacity-50"
                            title="Edit model data"
                          >
                            <Edit3 size={13} className="stroke-[2.2]" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteConfirmItem(item);
                            }}
                            disabled={isReadOnly}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer disabled:opacity-50"
                            title="Delete model"
                          >
                            <Trash2 size={13} className="stroke-[2.2]" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          
          {/* Table summary bar */}
          <div className="p-3 bg-slate-50/80 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-medium">
            <span>Showing <strong className="text-slate-800">{filteredList.length}</strong> of <strong className="text-slate-800">{catalogue.length}</strong> catalogued models</span>
            <div className="flex items-center space-x-3">
              <span className="text-[11px] text-slate-400">Click column header to sort</span>
              <button
                type="button"
                onClick={handleExportToExcel}
                className="flex items-center space-x-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer transition-colors"
                title="Download Model Catalogue as Excel (.xlsx)"
              >
                <Download size={13} className="stroke-[2.5]" />
                <span>Export (.xlsx)</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Grid View */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 tabular-nums">
          {filteredList.map((item) => {
            const stats = modelStats[item.name.toUpperCase()] || { totalOrders: 0, totalCompletedQty: 0, totalPlannedQty: 0 };
            const itemBomCost = item.bom && item.bom.length > 0 ? calculateTotalBOMCost(item.bom) : 0;
            const unitMargin = item.price && item.price > 0 && itemBomCost > 0 ? item.price - itemBomCost : null;
            const marginPct = unitMargin !== null && item.price ? Math.round((unitMargin / item.price) * 100) : null;
            const cardSwatchColors = (item.colors || []).slice(0, 6).map(c => getPantoneColor(c)?.hex || '#94a3b8');

            return (
              <div 
                key={item.id}
                onClick={() => setSelectedDetailModel(item)}
                className="bg-white rounded-3xl border border-slate-200 hover:border-purple-300 shadow-3xs transition-all flex flex-col justify-between group hover:shadow-sm cursor-pointer overflow-hidden"
                title="Click card to view model details"
              >
                {/* Pantone Color Signature Accent Bar */}
                {cardSwatchColors.length > 0 ? (
                  <div className="h-1.5 w-full flex">
                    {cardSwatchColors.map((hex, i) => (
                      <div key={i} className="flex-1 h-full" style={{ backgroundColor: hex }} />
                    ))}
                  </div>
                ) : (
                  <div className="h-1.5 w-full bg-slate-100" />
                )}

                <div className="p-5 flex-1 flex flex-col justify-between">
                <div>
                  {/* Top Bar */}
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="min-w-0">
                      <h4 className="text-base font-black text-slate-900 group-hover:text-purple-700 transition-colors truncate tracking-tight">
                        {item.name}
                      </h4>
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 mt-0.5">
                        <span>{stats.totalOrders} active {stats.totalOrders === 1 ? 'PO' : 'POs'}</span>
                        <span aria-hidden="true">·</span>
                        <span>Lead {(item.standardCuttingLeadDays ?? 3) + (item.standardSewingLeadDays ?? 2)}d</span>
                      </div>
                    </div>

                    {inlineEdit?.itemId === item.id && inlineEdit?.field === 'targetQty' ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center space-x-1 shrink-0 animate-in fade-in duration-150"
                      >
                        <input
                          type="number"
                          min="1"
                          step="1"
                          autoFocus
                          value={inlineEdit.value}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveInlineEdit();
                            else if (e.key === 'Escape') setInlineEdit(null);
                          }}
                          className="w-20 px-2 py-0.5 text-xs font-mono font-black text-emerald-950 bg-white border-2 border-emerald-500 rounded-lg text-right shadow-xs focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSaveInlineEdit();
                          }}
                          className="p-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white shadow-3xs cursor-pointer"
                          title="Save"
                        >
                          <Check size={10} className="stroke-[3]" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInlineEdit(null);
                          }}
                          className="p-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-600 cursor-pointer"
                          title="Cancel"
                        >
                          <X size={10} className="stroke-[2.5]" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => handleStartInlineEdit(e, item, 'targetQty')}
                        disabled={isReadOnly}
                        className={`group/edit px-2.5 py-1 rounded-xl font-mono font-black text-xs border transition-all cursor-pointer select-none flex items-center space-x-1 shrink-0 ${
                          recentlySaved?.itemId === item.id && recentlySaved?.field === 'targetQty'
                            ? 'bg-emerald-100 text-emerald-950 border-emerald-400 ring-2 ring-emerald-300'
                            : 'bg-emerald-50 hover:bg-emerald-100/90 text-emerald-700 border-emerald-200 shadow-2xs hover:scale-105'
                        } disabled:cursor-default disabled:hover:scale-100`}
                        title="Click to edit Target Quantity directly"
                      >
                        <span>{item.targetQty.toLocaleString()}</span>
                        <span className="text-[9px] font-bold text-emerald-600">pcs</span>
                        <Edit2 size={9} className="text-emerald-500 opacity-0 group-hover/edit:opacity-100 transition-opacity ml-0.5" />
                      </button>
                    )}
                  </div>

                  {/* Tags Badges in Grid View */}
                  {(() => {
                    const leadTimeTags = modelLeadTimes[item.name.toUpperCase()]?.tags;
                    const effectiveTags = (item.tags && item.tags.length > 0 ? item.tags : (leadTimeTags || []))
                      .filter(t => (t || '').trim().toLowerCase() !== '50%');
                    if (effectiveTags.length === 0) return null;
                    return (
                      <div className="flex flex-wrap items-center gap-1.5 mb-3">
                        {effectiveTags.map(t => {
                          const tLower = t.toLowerCase();
                          let badgeStyle = 'bg-slate-100 text-slate-700 border-slate-200';
                          let dotStyle = 'bg-slate-400';
                          if (tLower.includes('bordir')) {
                            badgeStyle = 'bg-violet-50 text-violet-700 border-violet-200';
                            dotStyle = 'bg-violet-500';
                          } else if (tLower.includes('payet')) {
                            badgeStyle = 'bg-amber-50 text-amber-700 border-amber-200';
                            dotStyle = 'bg-amber-500';
                          } else if (tLower.includes('50%') || tLower.includes('50')) {
                            badgeStyle = 'bg-teal-50 text-teal-700 border-teal-200 font-mono';
                            dotStyle = 'bg-teal-500';
                          }
                          return (
                            <span
                              key={t}
                              className={`px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase tracking-wide border flex items-center space-x-1 ${badgeStyle}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} />
                              <span>{t}</span>
                            </span>
                          );
                        })}
                      </div>
                    );
                  })()}

                  {/* Colors Badges in Grid View */}
                  {item.colors && item.colors.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 mb-3">
                      {item.colors.slice(0, 2).map(col => {
                        const pantone = getPantoneColor(col);
                        const hasOfficial = isOfficialTCXCode(pantone?.code);
                        return (
                          <button
                            type="button"
                            key={col}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedColorDetail({ colorName: col, modelName: item.name });
                            }}
                            className="px-2 py-0.5 rounded-lg text-[9.5px] font-bold bg-slate-50 hover:bg-purple-50 text-slate-700 hover:text-purple-800 border border-slate-200/90 hover:border-purple-200 flex items-center space-x-1.5 font-mono cursor-pointer transition-all"
                            title={hasOfficial ? `Pantone: ${pantone!.code} (${pantone!.name}) • Click to view full color details` : `Color: ${col} • Click to view details`}
                          >
                            <span 
                              className="h-2.5 w-2.5 rounded-full shrink-0 border border-black/15" 
                              style={{ backgroundColor: pantone ? pantone.hex : '#94a3b8' }}
                            />
                            <span>{col}</span>
                          </button>
                        );
                      })}
                      {item.colors.length > 2 ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPantoneModalItem(item);
                          }}
                          className="px-2 py-0.5 rounded-lg text-[9px] font-black bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 flex items-center gap-1 cursor-pointer transition-colors"
                          title={`View all ${item.colors.length} colors and Pantone TCX specifications`}
                        >
                          <Palette size={10} className="text-pink-600" />
                          <span>+{item.colors.length - 2} Swatches</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPantoneModalItem(item);
                          }}
                          className="px-1.5 py-0.5 rounded-lg text-[8.5px] font-extrabold bg-slate-50 hover:bg-purple-50 text-slate-500 hover:text-purple-700 border border-slate-200/80 hover:border-purple-200 flex items-center gap-1 cursor-pointer transition-colors"
                          title="View Pantone TCX Specifications"
                        >
                          <Palette size={9} className="text-purple-600" />
                          <span>Pantone</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Unit Price Row (Directly Editable) */}
                  <div className="flex items-center justify-between bg-amber-50/50 rounded-xl px-3 py-2 border border-amber-200/80 mb-2.5">
                    <div className="flex items-center space-x-1.5 text-[11px] text-amber-900 font-bold">
                      <Coins size={13} className="text-amber-600 stroke-[2.4]" />
                      <span>Unit Price</span>
                    </div>

                    {inlineEdit?.itemId === item.id && inlineEdit?.field === 'price' ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center space-x-1 animate-in fade-in duration-150"
                      >
                        <span className="text-[10px] font-bold text-amber-700">Rp</span>
                        <input
                          type="number"
                          min="0"
                          step="1000"
                          autoFocus
                          value={inlineEdit.value}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveInlineEdit();
                            else if (e.key === 'Escape') setInlineEdit(null);
                          }}
                          className="w-20 px-2 py-0.5 text-xs font-mono font-black text-amber-950 bg-white border-2 border-amber-500 rounded-lg text-right shadow-xs focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSaveInlineEdit();
                          }}
                          className="p-1 rounded bg-amber-600 hover:bg-amber-700 text-white shadow-3xs cursor-pointer"
                          title="Save Price"
                        >
                          <Check size={10} className="stroke-[3]" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInlineEdit(null);
                          }}
                          className="p-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-600 cursor-pointer"
                          title="Cancel"
                        >
                          <X size={10} className="stroke-[2.5]" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => handleStartInlineEdit(e, item, 'price')}
                        disabled={isReadOnly}
                        className={`group/edit px-2 py-0.5 rounded-lg font-mono font-black text-xs border transition-all cursor-pointer select-none flex items-center space-x-1 ${
                          recentlySaved?.itemId === item.id && recentlySaved?.field === 'price'
                            ? 'bg-amber-100 text-amber-950 border-amber-400 ring-2 ring-amber-300'
                            : item.price && item.price > 0
                              ? 'bg-white hover:bg-amber-100 text-amber-900 border-amber-200 shadow-3xs hover:scale-105'
                              : 'bg-white hover:bg-slate-100 text-slate-400 border-dashed border-slate-300 shadow-3xs hover:scale-105'
                        } disabled:cursor-default disabled:hover:scale-100`}
                        title="Click to edit Price directly"
                      >
                        <span>{item.price && item.price > 0 ? `Rp ${item.price.toLocaleString()}` : '+ Add Price'}</span>
                        <Edit2 size={9} className="text-amber-500 opacity-0 group-hover/edit:opacity-100 transition-opacity ml-0.5" />
                      </button>
                    )}
                  </div>

                  {/* Standard Lead Times Badge (Directly Editable) */}
                  <div className="grid grid-cols-2 gap-2 mb-3">
                    {inlineEdit?.itemId === item.id && inlineEdit?.field === 'cutting' ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="col-span-1 flex items-center space-x-1 bg-blue-50 border-2 border-blue-500 rounded-xl px-1.5 py-1"
                      >
                        <input
                          type="number"
                          min="0"
                          max="60"
                          autoFocus
                          value={inlineEdit.value}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveInlineEdit();
                            else if (e.key === 'Escape') setInlineEdit(null);
                          }}
                          className="w-10 px-1 py-0.5 text-xs font-mono font-black text-blue-950 bg-white border border-blue-300 rounded text-center"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSaveInlineEdit();
                          }}
                          className="p-1 rounded bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                          title="Save"
                        >
                          <Check size={10} className="stroke-[3]" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInlineEdit(null);
                          }}
                          className="p-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-600 cursor-pointer"
                          title="Cancel"
                        >
                          <X size={10} className="stroke-[2.5]" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => handleStartInlineEdit(e, item, 'cutting')}
                        disabled={isReadOnly}
                        className={`group/edit flex items-center justify-between border rounded-xl px-2.5 py-1.5 text-[10.5px] transition-all cursor-pointer ${
                          recentlySaved?.itemId === item.id && recentlySaved?.field === 'cutting'
                            ? 'bg-blue-100 border-blue-400 ring-2 ring-blue-300 text-blue-950'
                            : 'bg-blue-50/50 hover:bg-blue-100/80 border-blue-100 hover:border-blue-300 text-blue-900'
                        } disabled:cursor-default`}
                        title="Click to edit Cutting Lead directly"
                      >
                        <div className="flex items-center space-x-1.5">
                          <Scissors size={12} className="text-blue-600 stroke-[2.5]" />
                          <span className="font-bold">Cut:</span>
                          <span className="font-black font-mono text-blue-700">{item.standardCuttingLeadDays ?? 3}d</span>
                        </div>
                        <Edit2 size={9} className="text-blue-500 opacity-0 group-hover/edit:opacity-100 transition-opacity" />
                      </button>
                    )}

                    {inlineEdit?.itemId === item.id && inlineEdit?.field === 'sewing' ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="col-span-1 flex items-center space-x-1 bg-orange-50 border-2 border-orange-500 rounded-xl px-1.5 py-1"
                      >
                        <input
                          type="number"
                          min="0"
                          max="60"
                          autoFocus
                          value={inlineEdit.value}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveInlineEdit();
                            else if (e.key === 'Escape') setInlineEdit(null);
                          }}
                          className="w-10 px-1 py-0.5 text-xs font-mono font-black text-orange-950 bg-white border border-orange-300 rounded text-center"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSaveInlineEdit();
                          }}
                          className="p-1 rounded bg-orange-600 hover:bg-orange-700 text-white cursor-pointer"
                          title="Save"
                        >
                          <Check size={10} className="stroke-[3]" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInlineEdit(null);
                          }}
                          className="p-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-600 cursor-pointer"
                          title="Cancel"
                        >
                          <X size={10} className="stroke-[2.5]" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => handleStartInlineEdit(e, item, 'sewing')}
                        disabled={isReadOnly}
                        className={`group/edit flex items-center justify-between border rounded-xl px-2.5 py-1.5 text-[10.5px] transition-all cursor-pointer ${
                          recentlySaved?.itemId === item.id && recentlySaved?.field === 'sewing'
                            ? 'bg-orange-100 border-orange-400 ring-2 ring-orange-300 text-orange-950'
                            : 'bg-orange-50/50 hover:bg-orange-100/80 border-orange-100 hover:border-orange-300 text-orange-900'
                        } disabled:cursor-default`}
                        title="Click to edit Sewing Lead directly"
                      >
                        <div className="flex items-center space-x-1.5">
                          <Layers size={12} className="text-orange-600 stroke-[2.5]" />
                          <span className="font-bold">Sew:</span>
                          <span className="font-black font-mono text-orange-700">{item.standardSewingLeadDays ?? 2}d</span>
                        </div>
                        <Edit2 size={9} className="text-orange-500 opacity-0 group-hover/edit:opacity-100 transition-opacity" />
                      </button>
                    )}
                  </div>

                  {/* Bill of Materials (BOM) & Est. Margin Section */}
                  <div className="mb-3">
                    {item.bom && item.bom.length > 0 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setBomModalItem(item);
                        }}
                        className="w-full text-left p-2.5 rounded-2xl bg-purple-50/70 hover:bg-purple-100/80 border border-purple-200/80 transition-all cursor-pointer group/bom flex items-center justify-between"
                        title="Click to view & manage Bill of Materials (BOM)"
                      >
                        <div className="flex items-center space-x-2 min-w-0">
                          <div className="w-6 h-6 rounded-lg bg-purple-600 text-white flex items-center justify-center shrink-0">
                            <ScrollText size={12} className="stroke-[2.5]" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-[10px] font-black uppercase text-purple-900 tracking-wider block leading-none truncate">
                              BOM ({item.bom.length} items)
                            </span>
                            <span className="text-[9.5px] font-semibold text-slate-500 mt-0.5 block leading-none truncate">
                              {unitMargin !== null && marginPct !== null
                                ? `Margin: Rp ${unitMargin.toLocaleString()} (${marginPct}%)`
                                : 'Fabrics, trims & specs'}
                            </span>
                          </div>
                        </div>

                        <div className="text-right shrink-0 ml-2">
                          <span className="text-xs font-mono font-black text-purple-950 block leading-tight">
                            Rp {itemBomCost.toLocaleString()}
                          </span>
                          <span className="text-[8.5px] font-bold text-purple-600 group-hover/bom:underline leading-none">
                            Manage &gt;
                          </span>
                        </div>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setBomModalItem(item);
                        }}
                        className="w-full py-2 px-3 rounded-2xl border border-dashed border-purple-300 hover:border-purple-500 bg-purple-50/30 hover:bg-purple-50/70 text-purple-700 text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center space-x-1.5"
                        title="Create Bill of Materials for this model"
                      >
                        <ScrollText size={12} className="text-purple-600 stroke-[2.2]" />
                        <span>+ Add Bill of Materials (BOM)</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Card Action Footer */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
                  {onAddNewOrderWithModel && !isReadOnly ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddNewOrderWithModel(item);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-600 text-purple-700 hover:text-white border border-purple-200 hover:border-purple-600 text-[11px] font-black transition-all cursor-pointer flex items-center space-x-1"
                      title={`Create a new PO pre-filled from ${item.name}`}
                    >
                      <Plus size={12} className="stroke-[2.5]" />
                      <span>New PO</span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400">
                      {stats.totalCompletedQty.toLocaleString()} pcs completed
                    </span>
                  )}

                  <div className="flex items-center space-x-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenEdit(item);
                      }}
                      disabled={isReadOnly}
                      className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all cursor-pointer disabled:opacity-50"
                      title="Edit model data"
                    >
                      <Edit3 size={14} className="stroke-[2.2]" />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteConfirmItem(item);
                      }}
                      disabled={isReadOnly}
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer disabled:opacity-50"
                      title="Delete model from catalogue"
                    >
                      <Trash2 size={14} className="stroke-[2.2]" />
                    </button>
                  </div>
                </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Model Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity" onClick={() => setIsModalOpen(false)} />
          
          <div className="relative bg-white rounded-3xl max-w-lg w-full max-h-[90vh] shadow-2xl border border-slate-200 overflow-hidden flex flex-col z-10 animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-6 pt-5 pb-4 flex items-start justify-between border-b border-slate-100 shrink-0">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-600">
                  <BookOpen size={20} className="stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight">
                    {editingItem ? `Edit Model: ${editingItem.name}` : 'Add New Model to Catalogue'}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                    Configure style name, standard target quantity, and operational lead times
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-slate-600 transition-all cursor-pointer"
              >
                <X size={16} className="stroke-[2.5]" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveForm} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
              {/* Model Name */}
              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1.5">
                  Model / Style Code <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Hafsah, Cordelia, Xena..."
                  className={`w-full px-3.5 py-2.5 rounded-xl border ${
                    formErrors.name ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'
                  } focus:outline-hidden focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 text-sm font-bold text-slate-800 transition-all`}
                />
                {formErrors.name && (
                  <span className="text-[10px] font-bold text-rose-500 mt-1 block">{formErrors.name}</span>
                )}
                {editingItem && (() => {
                  const newNorm = normalizeCatalogueName(formName);
                  const oldNorm = normalizeCatalogueName(editingItem.name);
                  if (!newNorm || newNorm === oldNorm) return null;
                  const affectedCount = orders.filter(o => {
                    if (o.isArchived) return false;
                    const st = normalizeCatalogueName(o.styleCode || '');
                    return st === oldNorm;
                  }).length;
                  if (affectedCount === 0) return null;
                  return (
                    <label className="mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={renameCascadeOrders}
                        onChange={(e) => setRenameCascadeOrders(e.target.checked)}
                        className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500 cursor-pointer"
                      />
                      <span className="text-[11px] font-semibold text-amber-900 leading-snug">
                        Also update <strong className="font-black">{affectedCount}</strong> existing {affectedCount === 1 ? 'order' : 'orders'} from{' '}
                        <span className="font-mono font-black">{editingItem.name}</span> to{' '}
                        <span className="font-mono font-black">{newNorm}</span>
                      </span>
                    </label>
                  );
                })()}
              </div>

              {/* Target Quantity & Unit Price */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Target Quantity */}
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1.5">
                    Standard Target Qty (pcs) <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      value={formTargetQty}
                      onChange={(e) => setFormTargetQty(parseInt(e.target.value) || 0)}
                      placeholder="e.g. 500"
                      className={`w-full px-3.5 py-2.5 rounded-xl border ${
                        formErrors.targetQty ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'
                      } focus:outline-hidden focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 text-sm font-mono font-black text-slate-800 transition-all`}
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                      pcs
                    </span>
                  </div>
                  {formErrors.targetQty && (
                    <span className="text-[10px] font-bold text-rose-500 mt-1 block">{formErrors.targetQty}</span>
                  )}
                  <p className="text-[10px] text-slate-400 font-medium mt-1">
                    Auto-fills in new order modal.
                  </p>
                </div>

                {/* Unit Price */}
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1.5 flex items-center justify-between">
                    <span>Unit Price (Rp)</span>
                    <span className="text-[9.5px] font-semibold text-slate-400 normal-case">Optional</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-700 font-mono">
                      Rp
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={formPrice}
                      onChange={(e) => setFormPrice(e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value) || 0))}
                      placeholder="e.g. 185000"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 text-sm font-mono font-black text-slate-800 transition-all"
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 font-medium mt-1">
                    Standard price per piece.
                  </p>
                </div>
              </div>

              {/* Model Colors (Separated by Comma) */}
              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Palette size={13} className="text-pink-600 stroke-[2.4]" />
                    <span>Model Colors</span>
                  </span>
                  <span className="text-[9.5px] font-semibold text-slate-400 normal-case">
                    Separated by comma
                  </span>
                </label>
                <input
                  type="text"
                  value={formColorsInput}
                  onChange={(e) => setFormColorsInput(e.target.value)}
                  placeholder="e.g. Black, Sage Green, Navy, Maroon"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-pink-500/20 focus:border-pink-500 text-xs text-slate-800 font-medium transition-all"
                />
                {/* Live Color Preview Chips */}
                {(() => {
                  const previewColors = formColorsInput
                    .split(',')
                    .map(s => s.trim())
                    .filter(Boolean);
                  if (previewColors.length === 0) {
                    return (
                      <p className="text-[10px] text-slate-400 font-medium mt-1">
                        Each color on Kanban orders separated by comma.
                      </p>
                    );
                  }
                  const missingPreviewColors = previewColors.filter(c => !getPantoneColor(c));
                  return (
                    <div className="flex flex-col gap-1.5 mt-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold text-slate-400">Preview ({previewColors.length}):</span>
                        {previewColors.map(c => {
                          const pantone = getPantoneColor(c);
                          const hasOfficial = isOfficialTCXCode(pantone?.code);
                          const swatchHex = pantone ? pantone.hex : suggestCustomColorHex(c);
                          return (
                            <span 
                              key={c} 
                              className={`px-2 py-0.5 rounded-md text-[9.5px] font-bold border flex items-center gap-1.5 font-mono shadow-3xs ${
                                pantone
                                  ? 'bg-pink-50 text-slate-800 border-pink-200'
                                  : 'bg-amber-50 text-amber-900 border-amber-200'
                              }`}
                              title={
                                pantone
                                  ? hasOfficial
                                    ? `Pantone FHI: ${pantone.code} (${pantone.name})`
                                    : `Custom Color: ${pantone.name}`
                                  : `Not in Pantone DB — can be registered as a New Custom Color`
                              }
                            >
                              <span 
                                className="h-2 w-2 rounded-full border border-black/20 shadow-3xs shrink-0" 
                                style={{ backgroundColor: swatchHex }}
                              />
                              <span>{c}</span>
                              {hasOfficial ? (
                                <span className="text-[8px] font-black text-pink-700 bg-white px-1 py-0.2 rounded border border-pink-200">
                                  {pantone!.code.replace(' TCX', '')}
                                </span>
                              ) : !pantone ? (
                                <span className="text-[8px] font-black uppercase text-amber-800 bg-amber-200/80 px-1 py-0.2 rounded">
                                  New Custom
                                </span>
                              ) : null}
                            </span>
                          );
                        })}
                      </div>
                      {missingPreviewColors.length > 0 ? (
                        <label className="mt-0.5 p-2 rounded-xl bg-amber-50/90 border border-amber-200 flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={autoCreateMissingColors}
                            onChange={(e) => setAutoCreateMissingColors(e.target.checked)}
                            className="rounded border-amber-400 text-amber-600 focus:ring-amber-500 cursor-pointer"
                          />
                          <span className="text-[10.5px] font-bold text-amber-950">
                            Create {missingPreviewColors.length} missing color{missingPreviewColors.length === 1 ? '' : 's'} as{' '}
                            <span className="underline decoration-amber-400">New Custom Color</span> in Pantone DB on save
                          </span>
                        </label>
                      ) : (
                        <p className="text-[9.5px] text-pink-600 font-medium flex items-center gap-1">
                          <span>✨ Pantone® FHI textile database auto-matches colors &amp; swatches.</span>
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Standard Lead Times (Cutting / Sewing) */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-blue-700 mb-1">
                    Cutting Lead Time (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={formCuttingDays}
                    onChange={(e) => setFormCuttingDays(parseInt(e.target.value) || 3)}
                    className="w-full px-3 py-2 rounded-xl border border-blue-200 bg-blue-50/30 text-xs font-mono font-black text-blue-900 focus:outline-hidden focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-orange-700 mb-1">
                    Sewing Lead Time (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={formSewingDays}
                    onChange={(e) => setFormSewingDays(parseInt(e.target.value) || 2)}
                    className="w-full px-3 py-2 rounded-xl border border-orange-200 bg-orange-50/30 text-xs font-mono font-black text-orange-900 focus:outline-hidden focus:border-orange-500"
                  />
                </div>
              </div>

              {/* Model Production Tags */}
              <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10.5px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Tag size={13} className="text-violet-600" />
                    Model Production Tags (Applies to all Kanban Cards)
                  </label>
                  <span className="text-[9.5px] font-bold text-slate-500">
                    {formTags.length === 0 ? 'No tags' : `${formTags.length} active`}
                  </span>
                </div>
                <p className="text-[10.5px] text-slate-500 leading-snug">
                  Tags configured here will automatically apply to all current and future Kanban cards created for this model.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(() => {
                    const assignableTags = Array.from(new Set([...availableTags, ...formTags]))
                      .filter(t => t && t.trim() !== '50%' && t.toLowerCase() !== '50%');
                    return assignableTags.map(t => {
                      const isSelected = formTags.includes(t);
                      const style = getModelTagBadgeStyle(t, isSelected);
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => toggleFormTag(t)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wide border transition-all flex items-center space-x-1.5 cursor-pointer ${
                            isSelected ? style.active : style.idle
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full ${isSelected ? 'bg-white' : style.dot}`} />
                          <span>{t}</span>
                          {isSelected && <span className="text-[10px] ml-0.5">✓</span>}
                        </button>
                      );
                    });
                  })()}
                  <div className="flex items-center space-x-1">
                    <input
                      type="text"
                      value={newCustomTag}
                      onChange={(e) => setNewCustomTag(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddNewCustomTag();
                        }
                      }}
                      placeholder="+ New tag..."
                      className="px-2.5 py-1 text-xs border border-slate-200 rounded-xl bg-white text-slate-700 outline-none w-24 focus:border-violet-500 font-medium"
                    />
                    {newCustomTag.trim() && (
                      <button
                        type="button"
                        onClick={handleAddNewCustomTag}
                        className="px-2 py-1 text-xs bg-violet-600 text-white rounded-xl font-bold cursor-pointer hover:bg-violet-700"
                      >
                        Add
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* PO Number Preview Helper */}
              {formName.trim() && (() => {
                const seqPreview = getLineSequenceSummary(formName.trim(), undefined, orders);
                return (
                  <div className="bg-purple-50/80 border border-purple-200/80 rounded-2xl p-3">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center space-x-1.5">
                        <Sparkles size={13} className="text-purple-600 stroke-[2.5]" />
                        <span className="text-[11px] font-bold text-purple-900">PO Number Autofill Sequence:</span>
                      </div>
                      <span className="text-[9.5px] font-semibold text-purple-600 bg-purple-100/60 px-2 py-0.5 rounded-full">
                        Separate counters per Line
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="bg-white p-2 rounded-xl border border-purple-100 shadow-3xs flex items-center justify-between">
                        <span className="text-[10px] font-bold text-sky-700">Line 1 Next:</span>
                        <span className="font-mono font-black text-xs text-sky-900 bg-sky-50 px-2 py-0.5 rounded-lg border border-sky-200">
                          {seqPreview.line1PO}
                        </span>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-purple-100 shadow-3xs flex items-center justify-between">
                        <span className="text-[10px] font-bold text-purple-700">Line 2 Next:</span>
                        <span className="font-mono font-black text-xs text-purple-900 bg-purple-50 px-2 py-0.5 rounded-lg border border-purple-200">
                          {seqPreview.line2PO}
                        </span>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-purple-100 shadow-3xs flex items-center justify-between">
                        <span className="text-[10px] font-bold text-amber-700">Line 3 Next:</span>
                        <span className="font-mono font-black text-xs text-amber-900 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200">
                          {seqPreview.line3PO}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              </div>

              {/* Sticky Buttons Footer */}
              <div className="px-6 py-4 flex items-center justify-end space-x-2.5 border-t border-slate-100 bg-slate-50 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReadOnly}
                  className="px-5 py-2.5 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-700 text-white shadow-3xs transition-all cursor-pointer disabled:opacity-50"
                >
                  {editingItem ? 'Save Changes' : 'Add Model'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Extract from Orders Confirmation Modal */}
        </>
      )}
      <ModelExtractConfirmModal
        isOpen={isExtractConfirmOpen}
        onClose={() => setIsExtractConfirmOpen(false)}
        candidates={extractCandidates}
        onConfirm={handleConfirmExtract}
        availableTags={availableTags}
        isReadOnly={isReadOnly}
      />

      {/* Pantone FHI Textile Color Specification Modal */}
      {pantoneModalItem && (
        <PantoneColorSpecModal
          model={pantoneModalItem}
          catalogue={catalogue}
          orders={orders}
          onOpenModel={(modelName) => {
            const found = catalogue.find(c => c.name.toUpperCase() === modelName.toUpperCase());
            if (found) {
              setPantoneModalItem(null);
              setSelectedDetailModel(found);
            }
          }}
          onClose={() => setPantoneModalItem(null)}
          onOpenFullMap={() => {
            setPantoneModalItem(null);
            setActiveModelTab('pantone');
          }}
        />
      )}

      {/* Individual Color Inspection Details Modal */}
      {selectedColorDetail && (
        <ColorDetailModal
          colorName={selectedColorDetail.colorName}
          order={{
            styleCode: selectedColorDetail.modelName,
          }}
          catalogue={catalogue}
          orders={orders}
          onOpenModel={(modelName) => {
            const found = catalogue.find(c => c.name.toUpperCase() === modelName.toUpperCase());
            if (found) setSelectedDetailModel(found);
          }}
          onClose={() => setSelectedColorDetail(null)}
        />
      )}

      {/* Bill of Materials (BOM) Modal */}
      {bomModalItem && (
        <ModelBOMModal
          model={bomModalItem}
          allModels={catalogue}
          materialList={materialList}
          onClose={() => setBomModalItem(null)}
          onSave={(updatedBOM) => {
            handleSaveBOM(bomModalItem.id, updatedBOM);
          }}
          isReadOnly={isReadOnly}
        />
      )}

      {/* Model Detail Popup Modal */}
      {selectedDetailModel && (
        <ModelDetailModal
          isOpen={Boolean(selectedDetailModel)}
          model={selectedDetailModel}
          onClose={() => setSelectedDetailModel(null)}
          orders={orders}
          modelLeadTimes={modelLeadTimes}
          onEditModel={(item) => {
            setSelectedDetailModel(null);
            handleOpenEdit(item);
          }}
          onOpenBOM={(item) => {
            setSelectedDetailModel(null);
            setBomModalItem(item);
          }}
          onOpenPantoneSpec={(item) => {
            setSelectedDetailModel(null);
            setPantoneModalItem(item);
          }}
          onSelectColor={(colorName, modelName) => {
            setSelectedColorDetail({ colorName, modelName });
          }}
          onAddNewOrderWithModel={onAddNewOrderWithModel ? (item) => {
            setSelectedDetailModel(null);
            onAddNewOrderWithModel(item);
          } : undefined}
          isReadOnly={isReadOnly}
        />
      )}

      {/* Safe Model Deletion Confirmation Dialog */}
      {deleteConfirmItem && (() => {
        const delKey = deleteConfirmItem.name.trim().toUpperCase();
        const delStats = modelStats[delKey] || { totalOrders: 0, totalCompletedQty: 0, totalPlannedQty: 0 };
        const totalReferencedOrders = orders.filter(o => normalizeCatalogueName(o.styleCode || '') === normalizeCatalogueName(deleteConfirmItem.name)).length;
        const warningText = totalReferencedOrders > 0
          ? `This style is currently referenced by ${totalReferencedOrders} production ${totalReferencedOrders === 1 ? 'order' : 'orders'} (${delStats.totalOrders} active in pipeline).\n\nRemoving "${deleteConfirmItem.name}" deletes it from the Master Catalogue and cleans up its lead-time override. Existing orders on the Kanban board will keep their records intact.`
          : `Are you sure you want to remove "${deleteConfirmItem.name}" from the Master Catalogue?`;

        return (
          <ConfirmDialog
            isOpen={Boolean(deleteConfirmItem)}
            title={`Delete "${deleteConfirmItem.name}"?`}
            message={warningText}
            confirmLabel="Delete Model"
            cancelLabel="Keep Model"
            variant={totalReferencedOrders > 0 ? 'warning' : 'danger'}
            onConfirm={() => handleDeleteItem(deleteConfirmItem)}
            onCancel={() => setDeleteConfirmItem(null)}
          />
        );
      })()}
    </div>
  );
}
