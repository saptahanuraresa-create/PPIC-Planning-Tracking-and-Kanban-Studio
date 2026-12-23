import React, { useState, useEffect } from 'react';
import { 
  Sparkles, 
  X, 
  Check, 
  Tag, 
  Trash2, 
  Layers, 
  Hash, 
  AlertCircle, 
  CheckSquare, 
  Square, 
  Plus,
  Palette
} from 'lucide-react';
import { ModelCatalogueItem } from '../types';
import { getModelTagBadgeStyle } from '../utils/modelHelper';
import {
  getPantoneColor,
  isOfficialTCXCode,
  suggestCustomColorHex,
  inferPantoneCategory,
  applyPantoneBulkUpsert,
  cleanColorStr,
} from '../utils/pantoneHelper';
import { useEscapeKey } from '../hooks/useEscapeKey';

export interface ExtractedModelCandidate {
  id: string;
  name: string;
  targetQty: number;
  price?: number;
  colors?: string[];
  tags: string[];
  standardCuttingLeadDays: number;
  standardSewingLeadDays: number;
  orderCount: number;
  sampleOrders?: string[];
  selected: boolean;
  isExistingUpdate?: boolean;
  existingChanges?: string[];
}

interface ModelExtractConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  candidates: ExtractedModelCandidate[];
  onConfirm: (selectedModels: ModelCatalogueItem[], createdCustomColorCount?: number) => void;
  availableTags?: string[];
  isReadOnly?: boolean;
}

export const ModelExtractConfirmModal: React.FC<ModelExtractConfirmModalProps> = ({
  isOpen,
  onClose,
  candidates: initialCandidates,
  onConfirm,
  availableTags = ['Bordir', 'Payet'],
  isReadOnly = false,
}) => {
  const [candidates, setCandidates] = useState<ExtractedModelCandidate[]>([]);
  const [newTagInputs, setNewTagInputs] = useState<Record<string, string>>({});
  const [activeNewTagModelId, setActiveNewTagModelId] = useState<string | null>(null);
  const [newColorInputs, setNewColorInputs] = useState<Record<string, string>>({});
  const [activeNewColorModelId, setActiveNewColorModelId] = useState<string | null>(null);
  const [createMissingCustomColors, setCreateMissingCustomColors] = useState(true);

  useEscapeKey(onClose, isOpen);

  // Initialize candidates when modal opens
  useEffect(() => {
    if (isOpen) {
      setCandidates(initialCandidates.map(c => ({ 
        ...c, 
        selected: c.selected ?? true,
        colors: c.colors || []
      })));
      setNewTagInputs({});
      setActiveNewTagModelId(null);
      setNewColorInputs({});
      setActiveNewColorModelId(null);
      setCreateMissingCustomColors(true);
    }
  }, [isOpen, initialCandidates]);

  if (!isOpen) return null;

  const selectedCandidates = candidates.filter(c => c.selected);
  const allSelected = candidates.length > 0 && selectedCandidates.length === candidates.length;

  // Collect unique colors across selected models that do not exist in Pantone DB
  const missingCustomColors = (() => {
    const map = new Map<string, { name: string; hex: string }>();
    selectedCandidates.forEach(candidate => {
      (candidate.colors || []).forEach(col => {
        const trimmed = col.trim();
        if (!trimmed) return;
        if (getPantoneColor(trimmed)) return;
        const clean = cleanColorStr(trimmed);
        if (clean && !map.has(clean)) {
          map.set(clean, {
            name: trimmed,
            hex: suggestCustomColorHex(trimmed),
          });
        }
      });
    });
    return Array.from(map.values());
  })();

  const handleToggleSelectAll = () => {
    const nextState = !allSelected;
    setCandidates(prev => prev.map(c => ({ ...c, selected: nextState })));
  };

  const handleToggleSelect = (id: string) => {
    setCandidates(prev =>
      prev.map(c => (c.id === id ? { ...c, selected: !c.selected } : c))
    );
  };

  const handleTargetQtyChange = (id: string, newQtyStr: string) => {
    const val = parseInt(newQtyStr, 10);
    setCandidates(prev =>
      prev.map(c => (c.id === id ? { ...c, targetQty: isNaN(val) || val < 0 ? 0 : val } : c))
    );
  };

  const handlePriceChange = (id: string, newPriceStr: string) => {
    const trimmed = newPriceStr.trim();
    const val = trimmed === '' ? undefined : Math.max(0, parseInt(trimmed, 10) || 0);
    setCandidates(prev =>
      prev.map(c => (c.id === id ? { ...c, price: val && val > 0 ? val : undefined } : c))
    );
  };

  const handleToggleTag = (modelId: string, tagToToggle: string) => {
    const trimmed = tagToToggle.trim();
    if (!trimmed || trimmed === '50%' || trimmed.toLowerCase() === '50%') return;

    setCandidates(prev =>
      prev.map(c => {
        if (c.id !== modelId) return c;
        const exists = c.tags.some(t => t.toLowerCase() === trimmed.toLowerCase());
        const newTags = exists
          ? c.tags.filter(t => t.toLowerCase() !== trimmed.toLowerCase())
          : [...c.tags, trimmed];
        return { ...c, tags: newTags };
      })
    );
  };

  const handleAddCustomTag = (modelId: string) => {
    const tagText = (newTagInputs[modelId] || '').trim();
    if (!tagText || tagText === '50%' || tagText.toLowerCase() === '50%') return;

    setCandidates(prev =>
      prev.map(c => {
        if (c.id !== modelId) return c;
        if (c.tags.some(t => t.toLowerCase() === tagText.toLowerCase())) return c;
        return { ...c, tags: [...c.tags, tagText] };
      })
    );

    setNewTagInputs(prev => ({ ...prev, [modelId]: '' }));
    setActiveNewTagModelId(null);
  };

  const handleRemoveColor = (modelId: string, colorToRemove: string) => {
    setCandidates(prev =>
      prev.map(c => {
        if (c.id !== modelId) return c;
        return {
          ...c,
          colors: (c.colors || []).filter(col => col.toLowerCase() !== colorToRemove.toLowerCase())
        };
      })
    );
  };

  const handleAddCustomColor = (modelId: string) => {
    const rawText = (newColorInputs[modelId] || '').trim();
    if (!rawText) return;

    // Support comma-separated input (e.g. "Black, Navy")
    const parts = rawText.split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length === 0) return;

    setCandidates(prev =>
      prev.map(c => {
        if (c.id !== modelId) return c;
        const existing = c.colors || [];
        const nextColors = [...existing];
        parts.forEach(part => {
          if (!nextColors.some(col => col.toLowerCase() === part.toLowerCase())) {
            nextColors.push(part);
          }
        });
        return { ...c, colors: nextColors };
      })
    );

    setNewColorInputs(prev => ({ ...prev, [modelId]: '' }));
    setActiveNewColorModelId(null);
  };

  const handleRemoveCandidate = (id: string) => {
    setCandidates(prev => prev.filter(c => c.id !== id));
  };

  const handleConfirm = () => {
    if (isReadOnly || selectedCandidates.length === 0) return;

    let createdCustomColorCount = 0;
    if (createMissingCustomColors && missingCustomColors.length > 0) {
      const res = applyPantoneBulkUpsert(
        missingCustomColors.map((col, idx) => ({
          rowNumber: idx + 1,
          name: col.name,
          code: '',
          hex: col.hex,
          category: inferPantoneCategory(col.name),
          isCustom: true,
        }))
      );
      createdCustomColorCount = res.added + res.updated;
    }

    const now = new Date().toISOString();
    const finalModels: ModelCatalogueItem[] = selectedCandidates.map(c => ({
      id: c.id.startsWith('model-') ? c.id : `model-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: c.name.trim(),
      targetQty: c.targetQty > 0 ? c.targetQty : 500,
      price: c.price,
      colors: c.colors && c.colors.length > 0 ? c.colors : undefined,
      standardCuttingLeadDays: c.standardCuttingLeadDays || 3,
      standardSewingLeadDays: c.standardSewingLeadDays || 2,
      tags: c.tags.filter(t => t && t !== '50%' && t.toLowerCase() !== '50%'),
      createdAt: now,
      updatedAt: now,
    }));

    onConfirm(finalModels, createdCustomColorCount);
  };

  // Build standard tag choices by combining availableTags with base defaults
  const baseTagOptions = Array.from(
    new Set(['Bordir', 'Payet', ...availableTags])
  ).filter(t => t && t !== '50%' && t.toLowerCase() !== '50%');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity" 
        onClick={onClose} 
      />

      {/* Modal Container */}
      <div 
        id="model-extract-confirm-modal"
        className="relative bg-white rounded-3xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col z-10 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh]"
      >
        {/* Header */}
        <div className="flex items-start justify-between p-5 pb-4 border-b border-slate-100 bg-gradient-to-r from-purple-50/70 via-indigo-50/40 to-white shrink-0">
          <div className="flex items-center space-x-3.5">
            <div className="w-11 h-11 rounded-2xl bg-purple-600 text-white shadow-md shadow-purple-600/20 flex items-center justify-center">
              <Sparkles size={20} className="stroke-[2.4]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                  Confirm Extracted Models
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-700 border border-purple-200">
                  {candidates.length} Detected
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                New styles discovered in your workspace orders. Review, edit target quantities and tags before saving to catalogue.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-slate-200/60 rounded-xl text-slate-400 hover:text-slate-700 transition-all cursor-pointer"
            title="Close"
          >
            <X size={18} className="stroke-[2.5]" />
          </button>
        </div>

        {/* Toolbar Bar */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs shrink-0">
          <button
            type="button"
            onClick={handleToggleSelectAll}
            className="flex items-center space-x-2 text-slate-700 hover:text-purple-700 font-bold transition-colors cursor-pointer select-none"
          >
            {allSelected ? (
              <CheckSquare size={16} className="text-purple-600 stroke-[2.5]" />
            ) : (
              <Square size={16} className="text-slate-400 stroke-[2]" />
            )}
            <span>{allSelected ? 'Deselect All' : 'Select All Models'}</span>
          </button>

          <div className="flex items-center space-x-2">
            <span className="text-[11px] font-bold text-slate-500">
              Selected: <b className="text-purple-700 font-black">{selectedCandidates.length}</b> of {candidates.length}
            </span>
          </div>
        </div>

        {/* Candidate List Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1 min-h-0">
          {candidates.length === 0 ? (
            <div className="py-12 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                <AlertCircle size={24} />
              </div>
              <h4 className="text-sm font-bold text-slate-700">No models to confirm</h4>
              <p className="text-xs text-slate-400 mt-1">All extracted candidate models have been removed.</p>
            </div>
          ) : (
            candidates.map((candidate) => {
              const isSelected = candidate.selected;
              return (
                <div
                  key={candidate.id}
                  className={`p-3.5 sm:p-4 rounded-2xl border transition-all ${
                    isSelected
                      ? 'bg-white border-purple-200 shadow-sm'
                      : 'bg-slate-50/60 border-slate-200 opacity-60'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {/* Left: Checkbox + Name + Info */}
                    <div className="flex items-start space-x-3 flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleToggleSelect(candidate.id)}
                        className="mt-0.5 text-purple-600 hover:text-purple-700 cursor-pointer shrink-0 transition-transform active:scale-90"
                        title={isSelected ? 'Deselect' : 'Select'}
                      >
                        {isSelected ? (
                          <CheckSquare size={18} className="stroke-[2.5]" />
                        ) : (
                          <Square size={18} className="text-slate-300 stroke-[2]" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center flex-wrap gap-2">
                          <span className="text-sm font-black text-slate-900 tracking-tight font-mono">
                            {candidate.name}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase tracking-wider border ${
                            candidate.isExistingUpdate
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}>
                            {candidate.isExistingUpdate ? 'Sync Updates' : 'New Style'}
                          </span>
                          {candidate.existingChanges && candidate.existingChanges.length > 0 && (
                            <span className="text-[10.5px] font-bold text-amber-700">
                              {candidate.existingChanges.join(' · ')}
                            </span>
                          )}
                          <span className="text-[10.5px] text-slate-500 font-semibold tabular-nums">
                            · {candidate.orderCount} {candidate.orderCount === 1 ? 'order' : 'orders'}
                          </span>
                          {candidate.sampleOrders && candidate.sampleOrders.length > 0 && (
                            <span className="text-[10px] text-slate-400 font-mono hidden md:inline truncate max-w-[180px]">
                              ({candidate.sampleOrders.join(', ')})
                            </span>
                          )}
                        </div>

                        {/* Interactive Tags Row */}
                        <div className="mt-2.5 flex items-center flex-wrap gap-1.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1 mr-1">
                            <Tag size={11} className="text-purple-500 stroke-[2.5]" />
                            Tag:
                          </span>

                          {/* Quick standard toggle badges */}
                          {baseTagOptions.map((tag) => {
                            const hasTag = candidate.tags.some(
                              t => t.toLowerCase() === tag.toLowerCase()
                            );
                            const badgeStyle = getModelTagBadgeStyle(tag, hasTag);
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => handleToggleTag(candidate.id, tag)}
                                className={`px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wide border transition-all flex items-center space-x-1 cursor-pointer ${
                                  hasTag ? badgeStyle.active : badgeStyle.idle
                                }`}
                                title={`Toggle ${tag} tag`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${hasTag ? 'bg-white' : badgeStyle.dot}`} />
                                <span>{tag}</span>
                                {hasTag && <Check size={10} className="stroke-[3] ml-0.5" />}
                              </button>
                            );
                          })}

                          {/* Any extra custom tags already attached to this candidate */}
                          {candidate.tags
                            .filter(t => !baseTagOptions.some(b => b.toLowerCase() === t.toLowerCase()))
                            .map(tag => {
                              const badgeStyle = getModelTagBadgeStyle(tag, true);
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => handleToggleTag(candidate.id, tag)}
                                  className={`px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wide border transition-all flex items-center space-x-1 cursor-pointer ${badgeStyle.active}`}
                                  title={`Remove ${tag} tag`}
                                >
                                  <span>{tag}</span>
                                  <X size={10} className="stroke-[3] ml-0.5 text-white/80" />
                                </button>
                              );
                            })}

                          {/* Inline Add Custom Tag */}
                          {activeNewTagModelId === candidate.id ? (
                            <div className="flex items-center space-x-1">
                              <input
                                type="text"
                                autoFocus
                                value={newTagInputs[candidate.id] || ''}
                                onChange={(e) =>
                                  setNewTagInputs(prev => ({
                                    ...prev,
                                    [candidate.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddCustomTag(candidate.id);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setActiveNewTagModelId(null);
                                  }
                                }}
                                placeholder="Tag name..."
                                className="px-2 py-0.5 text-[10px] border border-purple-300 rounded-lg bg-white text-slate-800 outline-none w-20 font-bold focus:ring-1 focus:ring-purple-500"
                              />
                              <button
                                type="button"
                                onClick={() => handleAddCustomTag(candidate.id)}
                                className="px-1.5 py-0.5 bg-purple-600 text-white rounded-lg text-[10px] font-black hover:bg-purple-700"
                              >
                                Add
                              </button>
                              <button
                                type="button"
                                onClick={() => setActiveNewTagModelId(null)}
                                className="p-0.5 text-slate-400 hover:text-slate-600"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveNewTagModelId(candidate.id)}
                              className="px-2 py-0.5 rounded-lg text-[10px] font-bold text-slate-500 hover:text-purple-700 hover:bg-purple-50 border border-dashed border-slate-300 hover:border-purple-300 transition-colors flex items-center gap-1 cursor-pointer"
                              title="Add custom tag"
                            >
                              <Plus size={10} className="stroke-[2.5]" />
                              <span>Custom</span>
                            </button>
                          )}
                        </div>

                        {/* Extracted Colors Row */}
                        <div className="mt-2 flex items-center flex-wrap gap-1.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1 mr-1">
                            <Palette size={11} className="text-pink-500 stroke-[2.5]" />
                            Colors:
                          </span>

                          {candidate.colors && candidate.colors.length > 0 ? (
                            candidate.colors.map((color) => {
                              const pantone = getPantoneColor(color);
                              const hasOfficial = isOfficialTCXCode(pantone?.code);
                              const swatchHex = pantone ? pantone.hex : suggestCustomColorHex(color);
                              return (
                                <span
                                  key={color}
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border flex items-center space-x-1.5 ${
                                    pantone
                                      ? 'bg-slate-100 text-slate-800 border-slate-200'
                                      : 'bg-amber-50 text-amber-900 border-amber-200'
                                  }`}
                                  title={
                                    pantone
                                      ? hasOfficial
                                        ? `Pantone: ${pantone.code} (${pantone.name})`
                                        : `Custom Color: ${pantone.name}`
                                      : `Not in Pantone DB — will be created as a new custom color`
                                  }
                                >
                                  <span
                                    className="h-2.5 w-2.5 rounded-full shrink-0 border border-black/15"
                                    style={{ backgroundColor: swatchHex }}
                                  />
                                  <span>{color}</span>
                                  {hasOfficial ? (
                                    <span className="text-[8.5px] font-mono text-slate-500">
                                      {pantone!.code.replace(' TCX', '')}
                                    </span>
                                  ) : !pantone ? (
                                    <span className="text-[8px] font-black uppercase px-1 rounded bg-amber-200/80 text-amber-900">
                                      New Custom
                                    </span>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveColor(candidate.id, color)}
                                    className="text-slate-400 hover:text-rose-600 transition-colors cursor-pointer ml-0.5 p-0.5"
                                    title={`Remove ${color}`}
                                  >
                                    <X size={10} className="stroke-[2.5]" />
                                  </button>
                                </span>
                              );
                            })
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">None detected</span>
                          )}

                          {/* Inline Add Color */}
                          {activeNewColorModelId === candidate.id ? (
                            <div className="flex items-center space-x-1">
                              <input
                                type="text"
                                autoFocus
                                value={newColorInputs[candidate.id] || ''}
                                onChange={(e) =>
                                  setNewColorInputs(prev => ({
                                    ...prev,
                                    [candidate.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddCustomColor(candidate.id);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setActiveNewColorModelId(null);
                                  }
                                }}
                                placeholder="Color (or comma-sep)..."
                                className="px-2 py-0.5 text-[10px] border border-pink-300 rounded-lg bg-white text-slate-800 outline-none w-32 font-bold focus:ring-1 focus:ring-pink-500"
                              />
                              <button
                                type="button"
                                onClick={() => handleAddCustomColor(candidate.id)}
                                className="px-1.5 py-0.5 bg-pink-600 text-white rounded-lg text-[10px] font-black hover:bg-pink-700 cursor-pointer"
                              >
                                Add
                              </button>
                              <button
                                type="button"
                                onClick={() => setActiveNewColorModelId(null)}
                                className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveNewColorModelId(candidate.id)}
                              className="px-2 py-0.5 rounded-lg text-[10px] font-bold text-slate-500 hover:text-pink-700 hover:bg-pink-50 border border-dashed border-slate-300 hover:border-pink-300 transition-colors flex items-center gap-1 cursor-pointer"
                              title="Add color"
                            >
                              <Plus size={10} className="stroke-[2.5]" />
                              <span>+ Color</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Editable Target Qty + Unit Price + Remove Button */}
                    <div className="flex items-center space-x-2 sm:self-center pl-7 sm:pl-0">
                      <div className="flex flex-col">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 mb-0.5">
                          Target Qty (pcs)
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min={1}
                            step={10}
                            value={candidate.targetQty || ''}
                            onChange={(e) => handleTargetQtyChange(candidate.id, e.target.value)}
                            className="w-24 sm:w-28 px-2.5 py-1.5 pr-8 rounded-xl border border-slate-200 bg-white text-xs font-mono tabular-nums font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all shadow-3xs"
                            placeholder="500"
                          />
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 pointer-events-none">
                            pcs
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 mb-0.5">
                          Unit Price (Rp)
                        </label>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-bold text-amber-700 pointer-events-none font-mono">
                            Rp
                          </span>
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            value={candidate.price ?? ''}
                            onChange={(e) => handlePriceChange(candidate.id, e.target.value)}
                            className="w-28 sm:w-32 pl-7 pr-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-mono tabular-nums font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all shadow-3xs"
                            placeholder="Optional"
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveCandidate(candidate.id)}
                        className="mt-3.5 p-1.5 rounded-xl text-slate-300 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Dismiss this model"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Missing Pantone Colors Auto-Create Strip */}
        {missingCustomColors.length > 0 && (
          <div className="px-5 py-2.5 bg-amber-50/90 border-t border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
            <label className="flex items-center space-x-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={createMissingCustomColors}
                onChange={e => setCreateMissingCustomColors(e.target.checked)}
                className="rounded border-amber-400 text-amber-600 focus:ring-amber-500 cursor-pointer"
              />
              <span className="text-[11px] font-bold text-amber-950">
                Create{' '}
                <strong className="font-black">{missingCustomColors.length}</strong>{' '}
                unregistered color{missingCustomColors.length === 1 ? '' : 's'} as{' '}
                <span className="underline decoration-amber-400">New Custom Colors</span> in Pantone DB
              </span>
            </label>
            <div className="flex items-center flex-wrap gap-1">
              {missingCustomColors.slice(0, 4).map(col => (
                <span
                  key={col.name}
                  className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-white border border-amber-200 text-[9.5px] font-bold text-slate-700"
                >
                  <span
                    className="w-2 h-2 rounded-full border border-black/15"
                    style={{ backgroundColor: col.hex }}
                  />
                  <span>{col.name}</span>
                </span>
              ))}
              {missingCustomColors.length > 4 && (
                <span className="text-[10px] font-bold text-amber-800">
                  +{missingCustomColors.length - 4} more
                </span>
              )}
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="p-4 sm:px-5 sm:py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-all cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={isReadOnly || selectedCandidates.length === 0}
            className="flex items-center space-x-2 px-5 py-2.5 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-700 text-white shadow-md shadow-purple-600/20 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Sparkles size={14} className="stroke-[2.5]" />
            <span>
              {selectedCandidates.length === 0
                ? 'Select Models to Add'
                : `Confirm & Add ${selectedCandidates.length} ${
                    selectedCandidates.length === 1 ? 'Model' : 'Models'
                  }`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
