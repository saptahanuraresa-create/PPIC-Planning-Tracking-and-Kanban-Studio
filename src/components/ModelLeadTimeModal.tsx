import React, { useState, useMemo } from 'react';
import { ModelLeadTimesMap, ProductionOrder, ModelCatalogueItem } from '../types';
import { X, Clock, Sliders, Plus, Trash2, Edit2, Info, Check, AlertCircle, RotateCcw, Calendar, Tag } from 'lucide-react';
import { getAllAvailableModelTags, getModelTagBadgeStyle } from '../utils/modelHelper';
import ConfirmDialog from './ConfirmDialog';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface ModelLeadTimeModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: ProductionOrder[];
  modelLeadTimes: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  onSaveModelLeadTimes: (newMap: ModelLeadTimesMap) => void;
  isReadOnly?: boolean;
}

export default function ModelLeadTimeModal({
  isOpen,
  onClose,
  orders,
  modelLeadTimes = {},
  modelCatalogue = [],
  onSaveModelLeadTimes,
  isReadOnly = false,
}: ModelLeadTimeModalProps) {
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  useEscapeKey(onClose, isOpen);

  // Extract all available months from orders (e.g. "2026-07")
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.dueDate && o.dueDate.length >= 7) {
        set.add(o.dueDate.substring(0, 7));
      }
    });
    if (set.size === 0) {
      const now = new Date();
      for (let i = -2; i <= 3; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
        const pad = (n: number) => String(n).padStart(2, '0');
        set.add(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
      }
    }
    return Array.from(set).sort();
  }, [orders]);

  const formatMonthYearLocal = (yearMonthStr: string): string => {
    if (!yearMonthStr || yearMonthStr.length < 7) return yearMonthStr;
    const [year, month] = yearMonthStr.split('-');
    const d = new Date(parseInt(year), parseInt(month) - 1, 1);
    return d.toLocaleString('en-US', { month: 'short', year: 'numeric' });
  };

  // Extract all unique style codes from active orders
  const uniqueStylesFromOrders = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.styleCode && o.styleCode.trim()) {
        const sc = o.styleCode.trim().toUpperCase() === 'NURRAH' ? 'NURAH' : o.styleCode.trim().toUpperCase();
        set.add(sc);
      }
    });
    return Array.from(set).sort();
  }, [orders]);

  // Combine style codes from orders + existing keys in modelLeadTimes
  const allStyleCodes = useMemo(() => {
    const set = new Set<string>(uniqueStylesFromOrders);
    Object.keys(modelLeadTimes).forEach((k) => {
      const normK = k.toUpperCase() === 'NURRAH' ? 'NURAH' : k.toUpperCase();
      set.add(normK);
    });
    return Array.from(set).sort();
  }, [uniqueStylesFromOrders, modelLeadTimes]);

  // Selected style code for form
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [isCustomModel, setIsCustomModel] = useState<boolean>(false);
  const [customModelInput, setCustomModelInput] = useState<string>('');

  // Form values
  const [cuttingDays, setCuttingDays] = useState<number>(3);
  const [sewingDays, setSewingDays] = useState<number>(2);
  const [notes, setNotes] = useState<string>('');
  const [excludedMonths, setExcludedMonths] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [newCustomTag, setNewCustomTag] = useState<string>('');
  const [editingKey, setEditingKey] = useState<string | null>(null);

  const availableTags = useMemo(() => {
    return getAllAvailableModelTags(modelCatalogue, modelLeadTimes);
  }, [modelCatalogue, modelLeadTimes]);

  const handleAddNewCustomTag = () => {
    const trimmed = newCustomTag.trim();
    if (trimmed && trimmed !== '50%' && trimmed.toLowerCase() !== '50%') {
      if (!tags.includes(trimmed)) {
        setTags(prev => [...prev, trimmed]);
      }
      setNewCustomTag('');
    }
  };

  // When selectedModel changes, populate form if existing
  const handleSelectModel = (modelKey: string) => {
    if (modelKey === '__CUSTOM__') {
      setIsCustomModel(true);
      setSelectedModel('');
      setEditingKey(null);
      setCuttingDays(3);
      setSewingDays(2);
      setNotes('');
      setExcludedMonths([]);
      setTags([]);
      return;
    }

    setIsCustomModel(false);
    setSelectedModel(modelKey);
    setCustomModelInput('');
    setEditingKey(modelKey);

    const existing = modelLeadTimes[modelKey] || modelLeadTimes[modelKey.toUpperCase()];
    if (existing) {
      const existingCut = existing.cuttingLeadDays === 5 ? 3 : (existing.cuttingLeadDays ?? 3);
      setCuttingDays(existingCut);
      setSewingDays(existing.sewingLeadDays ?? 2);
      setNotes(existing.notes || '');
      setExcludedMonths(existing.excludedMonths || []);
      setTags(existing.tags ? existing.tags.filter(t => (t || '').trim() !== '50%') : []);
    } else {
      setCuttingDays(3);
      setSewingDays(2);
      setNotes('');
      setExcludedMonths([]);
      setTags([]);
    }
  };

  const handleEditClick = (key: string) => {
    handleSelectModel(key);
  };

  const toggleTag = (tag: string) => {
    setTags(prev => 
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;

    const targetKey = (isCustomModel ? customModelInput : selectedModel).trim().toUpperCase();
    if (!targetKey) {
      alert('Please select or type a valid Model / Style Code.');
      return;
    }

    const updatedMap: ModelLeadTimesMap = {
      ...modelLeadTimes,
      [targetKey]: {
        cuttingLeadDays: Number(cuttingDays),
        sewingLeadDays: Number(sewingDays),
        notes: notes.trim(),
        excludedMonths: excludedMonths,
        tags: tags,
      },
    };

    onSaveModelLeadTimes(updatedMap);

    // Reset form after saving
    setSelectedModel('');
    setIsCustomModel(false);
    setCustomModelInput('');
    setEditingKey(null);
    setCuttingDays(3);
    setSewingDays(2);
    setNotes('');
    setExcludedMonths([]);
    setTags([]);
  };

  const handleDeleteException = (keyToDelete: string) => {
    if (isReadOnly) return;
    const updatedMap = { ...modelLeadTimes };
    delete updatedMap[keyToDelete];
    delete updatedMap[keyToDelete.toUpperCase()];
    onSaveModelLeadTimes(updatedMap);

    if (editingKey === keyToDelete || selectedModel === keyToDelete) {
      setSelectedModel('');
      setIsCustomModel(false);
      setEditingKey(null);
      setCuttingDays(3);
      setSewingDays(2);
      setNotes('');
      setExcludedMonths([]);
      setTags([]);
    }
  };

  const handleResetAll = () => {
    if (isReadOnly) return;
    setShowResetConfirm(true);
  };

  const executeResetAll = () => {
    setShowResetConfirm(false);
    onSaveModelLeadTimes({});
    setSelectedModel('');
    setIsCustomModel(false);
    setEditingKey(null);
    setCuttingDays(3);
    setSewingDays(2);
    setNotes('');
    setExcludedMonths([]);
    setTags([]);
  };

  if (!isOpen) return null;

  const activeExceptionEntries = Object.entries(modelLeadTimes);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200">
        
        {/* Modal Header */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-indigo-500/20 border border-indigo-400/30 rounded-xl text-indigo-300">
              <Sliders size={20} className="stroke-[2.5]" />
            </div>
            <div>
              <h2 className="text-base font-black tracking-tight uppercase flex items-center gap-2">
                Model Lead Time Exceptions
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/30 text-indigo-200 text-[9px] font-bold border border-indigo-400/30 uppercase">
                  Model Level Settings
                </span>
              </h2>
              <p className="text-[11px] text-slate-300 font-medium">
                Customize Cutting (Cut-to-Sew) & Sewing target lead times per Model/Style code across all POs.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X size={18} className="stroke-[2.5]" />
          </button>
        </div>

        {/* Info Banner */}
        <div className="bg-amber-50 border-b border-amber-200/80 px-6 py-2.5 flex items-start space-x-3 text-amber-900 text-xs shrink-0">
          <Info size={16} className="text-amber-600 shrink-0 mt-0.5 stroke-[2.5]" />
          <div className="text-[11px]">
            <strong className="font-extrabold">Default Pipeline Standard:</strong> Sewing target date is <strong>2 working days</strong> before Finish Goods (FG), and Cutting target date is <strong>3 working days</strong> before Sewing (5 working days total before FG).
            Use this menu to assign extra days or custom offsets to complex models!
          </div>
        </div>

        <div className="p-6 space-y-6 flex-1 min-h-0 overflow-y-auto">
          
          {/* Add / Edit Exception Form */}
          {!isReadOnly && (
            <form onSubmit={handleSaveForm} className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                <span className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <Clock size={14} className="text-indigo-600" />
                  {editingKey ? `Editing Exception: ${editingKey}` : 'Create / Set Model Exception'}
                </span>
                {editingKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedModel('');
                      setIsCustomModel(false);
                      setEditingKey(null);
                      setCuttingDays(3);
                      setSewingDays(2);
                      setNotes('');
                    }}
                    className="text-[10px] text-slate-500 hover:text-slate-800 font-bold underline cursor-pointer"
                  >
                    Cancel Editing
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Select or Enter Model */}
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider">
                    Select Model / Style Code
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={isCustomModel ? '__CUSTOM__' : selectedModel}
                      onChange={(e) => handleSelectModel(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-hidden focus:border-indigo-500"
                    >
                      <option value="">-- Choose existing Style / Model --</option>
                      {allStyleCodes.map((code) => {
                        const normCode = code.replace(/[^A-Z0-9]/g, '');
                        const poCount = orders.filter((o) => (o.styleCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === normCode).length;
                        const hasException = !!Object.keys(modelLeadTimes).find(k => k.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === normCode);
                        return (
                          <option key={code} value={code}>
                            {code} ({poCount} POs) {hasException ? '★ Custom Lead Time' : ''}
                          </option>
                        );
                      })}
                      <option value="__CUSTOM__">➕ Enter Custom Model Name / Code...</option>
                    </select>

                    {isCustomModel && (
                      <input
                        type="text"
                        placeholder="e.g. BLOUSE-SERIES-X"
                        value={customModelInput}
                        onChange={(e) => setCustomModelInput(e.target.value.toUpperCase())}
                        className="w-full bg-white border border-indigo-400 rounded-xl px-3 py-2 text-xs font-black text-indigo-900 placeholder:text-slate-400 focus:outline-hidden"
                        required
                      />
                    )}
                  </div>
                </div>

                {/* Cutting Lead Time Days (Days before Sewing) */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase text-slate-700 tracking-wider">
                      Cutting Lead Time (Days before Sewing)
                    </label>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                      Standard: 3d
                    </span>
                  </div>
                  <div className="flex items-center space-x-3">
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={cuttingDays}
                      onChange={(e) => setCuttingDays(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-20 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-black text-slate-900 text-center focus:outline-hidden focus:border-indigo-500"
                    />
                    <div className="flex flex-col text-[10px]">
                      <span className="font-bold text-slate-800">
                        {cuttingDays === 3
                          ? 'Standard (3 Working Days before Sewing)'
                          : cuttingDays > 3
                          ? `+${cuttingDays - 3} Extra Day(s) for Cutting (${cuttingDays} Working Days before Sewing)`
                          : `-${3 - cuttingDays} Shorter Days (${cuttingDays} Working Days before Sewing)`}
                      </span>
                      <span className="text-slate-400 text-[9px]">
                        Target Cutting = Sewing Date minus {cuttingDays} working days
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sewing Lead Time Days (Days before FG) */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase text-slate-700 tracking-wider">
                      Sewing Lead Time (Days before FG)
                    </label>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                      Standard: 2d
                    </span>
                  </div>
                  <div className="flex items-center space-x-3">
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={sewingDays}
                      onChange={(e) => setSewingDays(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-20 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-black text-slate-900 text-center focus:outline-hidden focus:border-indigo-500"
                    />
                    <div className="flex flex-col text-[10px]">
                      <span className="font-bold text-slate-800">
                        {sewingDays === 2
                          ? 'Standard (2 Working Days before FG)'
                          : sewingDays > 2
                          ? `+${sewingDays - 2} Extra Day(s) for Sewing (${sewingDays} Working Days before FG)`
                          : `-${2 - sewingDays} Shorter Days (${sewingDays} Working Days before FG)`}
                      </span>
                      <span className="text-slate-400 text-[9px]">
                        Target Sewing = FG Date minus {sewingDays} working days
                      </span>
                    </div>
                  </div>
                </div>

                {/* Excluded / Excepted Months Selector */}
                <div className="sm:col-span-2 space-y-2 bg-slate-100/70 border border-slate-200/80 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase text-slate-700 tracking-wider flex items-center gap-1.5">
                      <Calendar size={13} className="text-indigo-600" />
                      Excepted / Excluded Months (Custom Lead Time Skipped)
                    </label>
                    <span className="text-[9px] font-bold text-slate-500">
                      {excludedMonths.length === 0
                        ? 'Applies to all months'
                        : `Excepted in ${excludedMonths.length} month(s)`}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-600 leading-snug">
                    Select specific month(s) where this custom lead time exception should <strong>NOT</strong> apply (POs in these months will revert to standard 3d Cut / 2d Sew pipeline):
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {availableMonths.map((m) => {
                      const isSelected = excludedMonths.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setExcludedMonths(prev =>
                              prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]
                            );
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold transition-all border cursor-pointer ${
                            isSelected
                              ? 'bg-rose-600 text-white border-rose-700 shadow-3xs'
                              : 'bg-white text-slate-700 border-slate-250 hover:border-slate-400'
                          }`}
                        >
                          {isSelected ? '✕ Excluded: ' : '+ Except '} {formatMonthYearLocal(m)} ({m})
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Production Tags Selector */}
                <div className="sm:col-span-2 space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase text-slate-700 tracking-wider flex items-center gap-1.5">
                      <Tag size={13} className="text-violet-600" />
                      Model Production Tags (Applies to all Kanban cards with this model)
                    </label>
                    <span className="text-[9px] font-bold text-slate-500">
                      {tags.length === 0 ? 'No tags selected' : `${tags.length} tag(s) active`}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-snug">
                    Select tags that define this model's production requirements. All Kanban order cards matching this model will automatically display these tags.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(() => {
                      const assignableTags = Array.from(new Set([...availableTags, ...tags]))
                        .filter(t => t && t.trim() !== '50%' && t.toLowerCase() !== '50%');
                      return assignableTags.map(t => {
                        const isSelected = tags.includes(t);
                        const style = getModelTagBadgeStyle(t, isSelected);
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => toggleTag(t)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wide border transition-all flex items-center space-x-1.5 cursor-pointer ${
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
                        className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 outline-none w-24 focus:border-violet-500 font-medium"
                      />
                      {newCustomTag.trim() && (
                        <button
                          type="button"
                          onClick={handleAddNewCustomTag}
                          className="px-2 py-1 text-xs bg-violet-600 text-white rounded-lg font-bold cursor-pointer hover:bg-violet-700"
                        >
                          Add
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Notes Input */}
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider">
                    Notes / Exception Reason (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Model rumit, butuh ekstra 1 hari potong/jahit"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Submit Button */}
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={!selectedModel && (!isCustomModel || !customModelInput.trim())}
                  className="flex items-center space-x-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-black text-xs px-4 py-2 rounded-xl transition-all shadow-md cursor-pointer disabled:cursor-not-allowed"
                >
                  <Check size={14} className="stroke-[2.5]" />
                  <span>{editingKey ? 'Update Exception' : 'Save Exception for Model'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Active Model Exceptions List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
                Active Lead Time Exceptions ({activeExceptionEntries.length})
              </h3>
              {activeExceptionEntries.length > 0 && !isReadOnly && (
                <button
                  onClick={handleResetAll}
                  className="text-[10px] font-extrabold text-rose-600 hover:text-rose-800 flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw size={12} />
                  Reset All to Default
                </button>
              )}
            </div>

            {activeExceptionEntries.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl space-y-2">
                <Clock size={28} className="mx-auto text-slate-300 stroke-[1.5]" />
                <p className="text-xs font-bold text-slate-600">No model lead time exceptions configured yet.</p>
                <p className="text-[10px] text-slate-400">
                  All models currently follow standard 3-day Cut-to-Sew & 2-day Sewing pipeline. Select a model above to set an exception!
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeExceptionEntries.map(([modelKey, setting]) => {
                  const normKey = modelKey.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
                  const poMatchCount = orders.filter((o) => (o.styleCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === normKey).length;
                  const cutLeadVal = setting.cuttingLeadDays === 5 ? 3 : setting.cuttingLeadDays;
                  const cutDiff = cutLeadVal - 3;
                  const sewDiff = setting.sewingLeadDays - 2;

                  return (
                    <div
                      key={modelKey}
                      className="bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-3.5 space-y-2.5 transition-all shadow-3xs"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="font-black text-xs text-indigo-950 uppercase tracking-tight truncate">
                            {modelKey}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-extrabold text-[9px] border border-indigo-150 shrink-0">
                            {poMatchCount} PO{poMatchCount !== 1 ? 's' : ''}
                          </span>
                          {setting.tags && setting.tags.length > 0 && setting.tags.filter(t => (t || '').trim().toLowerCase() !== '50%').map((t) => {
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
                                className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wide border flex items-center space-x-1 ${badgeStyle}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} />
                                <span>{t}</span>
                              </span>
                            );
                          })}
                        </div>

                        {!isReadOnly && (
                          <div className="flex items-center space-x-1 shrink-0">
                            <button
                              onClick={() => handleEditClick(modelKey)}
                              className="p-1 hover:bg-indigo-50 text-indigo-600 rounded-md transition-colors cursor-pointer"
                              title="Edit lead time"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              onClick={() => handleDeleteException(modelKey)}
                              className="p-1 hover:bg-rose-50 text-rose-600 rounded-md transition-colors cursor-pointer"
                              title="Delete exception (restore defaults)"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <div className="bg-slate-50 border border-slate-150 rounded-lg p-2">
                          <span className="block text-[8px] font-black uppercase text-slate-400">Cutting Lead Time</span>
                          <span className="font-black text-slate-800 text-xs">
                            {cutLeadVal} Days before Sewing
                          </span>
                          {cutDiff !== 0 && (
                            <span className={`block text-[8px] font-bold ${cutDiff > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                              {cutDiff > 0 ? `+${cutDiff} extra day(s)` : `${cutDiff} day(s)`}
                            </span>
                          )}
                        </div>

                        <div className="bg-slate-50 border border-slate-150 rounded-lg p-2">
                          <span className="block text-[8px] font-black uppercase text-slate-400">Sewing Lead Time</span>
                          <span className="font-black text-slate-800 text-xs">
                            {setting.sewingLeadDays} Days before FG
                          </span>
                          {sewDiff !== 0 && (
                            <span className={`block text-[8px] font-bold ${sewDiff > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                              {sewDiff > 0 ? `+${sewDiff} extra day(s)` : `${sewDiff} day(s)`}
                            </span>
                          )}
                        </div>
                      </div>

                      {setting.excludedMonths && setting.excludedMonths.length > 0 && (
                        <div className="bg-rose-50/70 border border-rose-100 rounded-lg p-2 text-[10px] space-y-1">
                          <span className="block text-[8px] font-black uppercase text-rose-600">
                            Excepted / Excluded Months (Reverts to Standard Lead Time)
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {setting.excludedMonths.map((m) => (
                              <span key={m} className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-extrabold text-[9px] border border-rose-200">
                                {formatMonthYearLocal(m)} ({m})
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {setting.notes && (
                        <p className="text-[10px] text-slate-500 bg-slate-50/70 p-2 rounded-lg italic border border-slate-100">
                          "{setting.notes}"
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

        </div>

        {/* Modal Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-6 py-3.5 flex items-center justify-between text-xs shrink-0">
          <span className="text-[10px] text-slate-500 font-medium">
            Changes immediately recalculate production dates for matching model orders.
          </span>
          <button
            onClick={onClose}
            className="bg-slate-900 hover:bg-slate-800 text-white font-black text-xs px-5 py-2 rounded-xl transition-all shadow-xs cursor-pointer"
          >
            Done
          </button>
        </div>

      </div>
      <ConfirmDialog
        isOpen={showResetConfirm}
        title="Reset All Model Lead Times"
        message="Are you sure you want to reset all model lead time exceptions back to default (Cutting: 3 days before Sewing, Sewing: 2 days before FG)?"
        confirmLabel="Reset All"
        variant="warning"
        onConfirm={executeResetAll}
        onCancel={() => setShowResetConfirm(false)}
      />
    </div>
  );
}
