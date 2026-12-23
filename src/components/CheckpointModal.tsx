import React, { useState, useRef, useEffect } from 'react';
import { 
  X, Save, RotateCcw, Trash2, Download, Upload, 
  Plus, Calendar, Clock, Database, History, Info,
  ShieldCheck, CheckCircle2, Sparkles, AlertCircle,
  RefreshCw, AlertTriangle
} from 'lucide-react';
import { Checkpoint, ProductionOrder } from '../types';
import { getUtcPlus7TimeInfo } from '../utils/autoBackupHelper';
import { getRetentionPruneCandidates, DAILY_AUTO_BACKUP_DOC_ID, MANUAL_BACKUP_RETENTION_LIMIT } from '../utils/backupStore';
import ConfirmDialog, { ConfirmDialogVariant } from './ConfirmDialog';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface CheckpointModalProps {
  checkpoints: Checkpoint[];
  currentOrders: ProductionOrder[];
  currentProcesses: string[];
  backupsLoaded?: boolean;
  isLoadingBackups?: boolean;
  loadError?: string | null;
  cloudSchemaVersion?: number;
  legacyCheckpointCount?: number;
  isMigrating?: boolean;
  isPruning?: boolean;
  isReadOnly?: boolean;
  onRetryLoad?: () => void;
  onDownloadRawBackup?: () => Promise<void>;
  onRunMigration?: () => Promise<void>;
  onPruneBackups?: (toDelete: Checkpoint[]) => Promise<void>;
  onSaveCheckpoint: (name: string) => void | Promise<void>;
  onRestoreCheckpoint: (checkpointId: string) => void;
  onDeleteCheckpoint: (checkpointId: string) => void | Promise<void>;
  onImportCheckpoints: (imported: Checkpoint[]) => void | Promise<void>;
  onTriggerDailyAutoBackup?: () => void | Promise<void>;
  onClose: () => void;
}

export default function CheckpointModal({
  checkpoints,
  currentOrders,
  currentProcesses,
  backupsLoaded = true,
  isLoadingBackups = false,
  loadError = null,
  cloudSchemaVersion = 1,
  legacyCheckpointCount = 0,
  isMigrating = false,
  isPruning = false,
  isReadOnly = false,
  onRetryLoad,
  onDownloadRawBackup,
  onRunMigration,
  onPruneBackups,
  onSaveCheckpoint,
  onRestoreCheckpoint,
  onDeleteCheckpoint,
  onImportCheckpoints,
  onTriggerDailyAutoBackup,
  onClose
}: CheckpointModalProps) {
  const [newCheckpointName, setNewCheckpointName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [rawBackupDownloaded, setRawBackupDownloaded] = useState(false);
  const [isDownloadingRaw, setIsDownloadingRaw] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [timeInfo, setTimeInfo] = useState(() => getUtcPlus7TimeInfo());
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: ConfirmDialogVariant;
    onConfirm: () => void;
  } | null>(null);

  const canWriteBackups = !isReadOnly && backupsLoaded && !isLoadingBackups && !isMigrating && !isPruning;
  const needsMigration = !isReadOnly && cloudSchemaVersion < 2;
  const pruneCandidates = React.useMemo(
    () => (cloudSchemaVersion >= 2 && backupsLoaded ? getRetentionPruneCandidates(checkpoints, MANUAL_BACKUP_RETENTION_LIMIT) : { autoDaily: [], keptManual: [], toDelete: [] }),
    [checkpoints, cloudSchemaVersion, backupsLoaded]
  );

  const handleDownloadRawClick = async () => {
    if (!onDownloadRawBackup || isDownloadingRaw) return;
    setIsDownloadingRaw(true);
    setError(null);
    try {
      await onDownloadRawBackup();
      setRawBackupDownloaded(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to download raw boards/default backup JSON.');
    } finally {
      setIsDownloadingRaw(false);
    }
  };

  useEscapeKey(onClose, true);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeInfo(getUtcPlus7TimeInfo());
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteBackups) {
      setError('Backups are still loading. Please wait until loading finishes.');
      return;
    }
    const name = newCheckpointName.trim();
    if (!name) {
      setError('Please enter a name or description for this backup point.');
      return;
    }
    onSaveCheckpoint(name);
    setNewCheckpointName('');
    setError(null);
  };

  const handleQuickCreate = () => {
    if (!canWriteBackups) {
      setError('Backups are still loading. Please wait until loading finishes.');
      return;
    }
    const today = new Date();
    const formatted = today.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    const defaultName = `Backup (${formatted})`;
    onSaveCheckpoint(defaultName);
    setError(null);
  };

  const formatDateTime = (isoString: string) => {
    try {
      const d = new Date(isoString);
      return d.toLocaleString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
    } catch (e) {
      return isoString;
    }
  };

  const todayDailyBackup = checkpoints.find(cp => cp.isAutoDaily && cp.backupDate === timeInfo.dateStr);
  const latestDailyBackup = checkpoints.find(cp => cp.isAutoDaily || cp.id.startsWith('auto_daily_'));

  const handleExportAll = () => {
    try {
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(checkpoints, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      const boardName = "farrasi_schedule_backups";
      downloadAnchor.setAttribute("download", `${boardName}_${new Date().toISOString().slice(0,10)}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    } catch (err) {
      console.error("Export failed:", err);
      setError("Failed to export checkpoints.");
    }
  };

  const handleImportClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const imported = JSON.parse(text);
        if (!Array.isArray(imported)) {
          throw new Error("File must contain a valid array of checkpoints");
        }
        
        // Validate each item roughly
        const validCheckpoints = imported.filter((cp: any) => {
          return cp && typeof cp === 'object' && cp.id && cp.name && cp.timestamp && Array.isArray(cp.orders) && Array.isArray(cp.processes);
        });

        if (validCheckpoints.length === 0) {
          setError("No valid backup points were found in the uploaded file.");
          return;
        }

        onImportCheckpoints(validCheckpoints);
        setError(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      } catch (err) {
        console.error("Failed parsing import file:", err);
        setError("Invalid JSON backup file. Please make sure the file was exported from this app.");
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[88vh]">
        
        {/* Header */}
        <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-50 to-indigo-50/20 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="h-10 w-10 rounded-xl bg-indigo-650 flex items-center justify-center text-white shadow-3xs">
              <Database size={20} className="stroke-[2.2]" />
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900 uppercase tracking-wide">Durable Restore Points</h2>
              <p className="text-[10px] text-slate-500 font-bold mt-0.5">Game-style backup states & manual checkpoints</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-700 rounded-xl transition-all cursor-pointer"
          >
            <X size={18} className="stroke-[2.5]" />
          </button>
        </div>

        {/* Info panel */}
        <div className="px-6 py-3.5 bg-indigo-50/50 border-b border-indigo-100/50 flex items-start space-x-2.5 text-indigo-900 text-[10px] font-bold shrink-0">
          <Info size={14} className="text-indigo-600 shrink-0 mt-0.5 stroke-[2.5]" />
          <div>
            Checkpoints act like <span className="text-indigo-700 underline font-black">save states</span>. 
            You can modify the schedule, add orders, delete or edit columns, and load any previous state at any time if things get messed up.
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">

          {/* Step 3: Legacy Migration Panel (shown only when schemaVersion < 2) */}
          {needsMigration && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4.5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start space-x-2.5">
                  <AlertTriangle size={18} className="text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-xs font-black text-amber-950 uppercase tracking-wide">
                      One-Time Checkpoint Migration Ready (v1 → v2)
                    </h3>
                    <p className="text-[10.5px] text-amber-900 font-medium mt-1 leading-relaxed">
                      <strong>{legacyCheckpointCount}</strong> legacy checkpoint{legacyCheckpointCount === 1 ? '' : 's'} still reside inside <code className="font-mono bg-amber-100 px-1 rounded">boards/default</code>.
                      Migrating moves each checkpoint into its own <code className="font-mono bg-amber-100 px-1 rounded">boards/default/backups/&#123;id&#125;</code> document inside a single transaction and sets <code className="font-mono bg-amber-100 px-1 rounded">schemaVersion: 2</code>.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onDownloadRawBackup && (
                  <button
                    type="button"
                    disabled={isDownloadingRaw || isMigrating}
                    onClick={handleDownloadRawClick}
                    className="flex items-center space-x-1.5 px-3 py-2 bg-white hover:bg-amber-100 text-amber-950 border border-amber-300 rounded-xl text-[10px] font-extrabold cursor-pointer transition-all disabled:opacity-50"
                  >
                    <Download size={12} />
                    <span>
                      {isDownloadingRaw
                        ? 'Downloading Raw JSON...'
                        : rawBackupDownloaded
                          ? '✓ Raw Backup JSON Downloaded'
                          : '1. Download Raw Backup JSON'}
                    </span>
                  </button>
                )}

                {onRunMigration && (
                  <button
                    type="button"
                    disabled={isMigrating || isLoadingBackups}
                    onClick={() => {
                      setPendingConfirm({
                        title: 'Confirm One-Time Checkpoint Migration',
                        message:
                          `${rawBackupDownloaded ? '✓ Raw backup JSON downloaded.\n\n' : 'Recommendation: Download the raw backup JSON first before migrating.\n\n'}` +
                          `This transaction will:\n` +
                          `1. Verify boards/default has not already migrated (schemaVersion < 2).\n` +
                          `2. Write ${legacyCheckpointCount} checkpoint(s) into boards/default/backups/{id} (never overwriting existing IDs).\n` +
                          `3. Clear checkpointsCompressed on boards/default and set schemaVersion: 2.`,
                        confirmLabel: 'Run Migration Now',
                        variant: 'warning',
                        onConfirm: () => {
                          setPendingConfirm(null);
                          onRunMigration();
                        }
                      });
                    }}
                    className="flex items-center space-x-1.5 px-3.5 py-2 bg-amber-700 hover:bg-amber-800 text-white rounded-xl text-[10px] font-black uppercase tracking-wide cursor-pointer transition-all shadow-xs disabled:opacity-50"
                  >
                    {isMigrating ? <RefreshCw size={12} className="animate-spin" /> : <Database size={12} />}
                    <span>{isMigrating ? 'Migrating...' : '2. Migrate Checkpoints Now'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Step 6: Retention Cap Panel (only after migration & loaded) */}
          {!isReadOnly && cloudSchemaVersion >= 2 && backupsLoaded && pruneCandidates.toDelete.length > 0 && onPruneBackups && (
            <div className="bg-slate-50 border border-indigo-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0 flex-1">
                <h3 className="text-[11px] font-black text-slate-900">
                  Retention Cap ({MANUAL_BACKUP_RETENTION_LIMIT} Manual + auto_daily)
                </h3>
                <p className="text-[10px] text-slate-600 font-medium">
                  Currently storing <strong>{pruneCandidates.keptManual.length + pruneCandidates.toDelete.length}</strong> non-daily backups.{' '}
                  <strong>{pruneCandidates.toDelete.length}</strong> older backup(s) can be pruned permanently.
                </p>
              </div>
              <button
                type="button"
                disabled={isPruning || isLoadingBackups}
                onClick={() => {
                  const listLines = pruneCandidates.toDelete
                    .map((cp, idx) => `${idx + 1}. ${cp.name} (${cp.orders.length} orders, ${formatDateTime(cp.timestamp)})`)
                    .join('\n');
                  setPendingConfirm({
                    title: `Prune ${pruneCandidates.toDelete.length} Older Backup(s)?`,
                    message:
                      `Keeping the latest ${MANUAL_BACKUP_RETENTION_LIMIT} manual backups and auto_daily.\n\n` +
                      `The following backup documents will be permanently deleted:\n${listLines}`,
                    confirmLabel: `Delete ${pruneCandidates.toDelete.length} Backup(s)`,
                    variant: 'danger',
                    onConfirm: () => {
                      setPendingConfirm(null);
                      onPruneBackups(pruneCandidates.toDelete);
                    }
                  });
                }}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wide cursor-pointer transition-colors disabled:opacity-50 shrink-0"
              >
                {isPruning ? 'Pruning...' : `Prune ${pruneCandidates.toDelete.length} Older`}
              </button>
            </div>
          )}

          {/* Daily Auto-Backup Schedule Card */}
          <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white rounded-2xl p-4.5 border border-indigo-800/80 shadow-md space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-800/60 pb-3">
              <div className="flex items-center space-x-2.5">
                <div className="p-2 bg-indigo-500/20 text-indigo-300 rounded-xl border border-indigo-400/30">
                  <ShieldCheck size={18} className="text-emerald-400" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-xs font-black text-white uppercase tracking-wider">
                      Automated Daily Backup
                    </h3>
                    <span className="text-[8.5px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      Active
                    </span>
                  </div>
                  <p className="text-[10px] text-indigo-200/80 font-medium mt-0.5">
                    Schedule: Monday to Friday at 18:00 UTC+7 (Western Indonesia Time / WIB)
                  </p>
                </div>
              </div>

              {/* Time & Trigger Info */}
              <div className="text-right flex flex-col items-end">
                <span className="text-[10px] font-mono text-indigo-300 bg-slate-950/60 px-2.5 py-1 rounded-lg border border-indigo-700/50 flex items-center space-x-1.5">
                  <Clock size={11} className="text-amber-400" />
                  <span>WIB (UTC+7): <strong>{timeInfo.timeStr}</strong> ({timeInfo.dayName})</span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[10px]">
              <div className="bg-slate-950/40 p-2.5 rounded-xl border border-indigo-800/40">
                <span className="text-[9px] uppercase font-bold text-slate-400 block">Frequency</span>
                <span className="font-extrabold text-white text-[11px]">Mon – Fri @ 18:00 WIB</span>
              </div>
              <div className="bg-slate-950/40 p-2.5 rounded-xl border border-indigo-800/40">
                <span className="text-[9px] uppercase font-bold text-slate-400 block">Rotation Strategy</span>
                <span className="font-extrabold text-emerald-300 text-[11px]">Replaces Previous Day</span>
              </div>
              <div className="bg-slate-950/40 p-2.5 rounded-xl border border-indigo-800/40">
                <span className="text-[9px] uppercase font-bold text-slate-400 block">Weekend Rule</span>
                <span className="font-extrabold text-amber-300 text-[11px]">Sat & Sun Skipped</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] text-indigo-200">
              <div className="flex items-center space-x-1.5">
                <Info size={12} className="text-indigo-400 shrink-0" />
                <span>
                  {todayDailyBackup ? (
                    <span className="text-emerald-300 font-bold">
                      ✓ Today's backup ({timeInfo.dateStr}) is saved and ready to restore anytime.
                    </span>
                  ) : !timeInfo.isWeekday ? (
                    <span className="text-amber-300 font-bold">
                      ⏸ Weekend: Paused. Next daily backup triggers on Monday at 18:00 UTC+7.
                    </span>
                  ) : timeInfo.isPast18 ? (
                    <span className="text-indigo-200 font-bold">
                      Ready to auto-sync daily checkpoint for {timeInfo.dateStr}.
                    </span>
                  ) : (
                    <span className="text-indigo-200">
                      Next auto-backup: <strong>Today at 18:00 WIB</strong> (in ~{18 - timeInfo.hours - 1}h {60 - timeInfo.minutes}m).
                    </span>
                  )}
                </span>
              </div>

              {onTriggerDailyAutoBackup && (
                <button
                  type="button"
                  disabled={!canWriteBackups}
                  onClick={onTriggerDailyAutoBackup}
                  className="px-2.5 py-1 bg-indigo-500/30 hover:bg-indigo-500/50 text-indigo-200 hover:text-white rounded-lg text-[9.5px] font-extrabold border border-indigo-400/30 transition-colors cursor-pointer flex items-center space-x-1 disabled:opacity-40 disabled:pointer-events-none"
                >
                  <Sparkles size={11} className="text-amber-400" />
                  <span>Run Daily Backup Now</span>
                </button>
              )}
            </div>
          </div>
          
          {/* Create Restore Point */}
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4.5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[10px] font-black text-slate-700 uppercase tracking-wider flex items-center">
                <Plus size={12} className="mr-1.5 stroke-[2.5] text-indigo-600" />
                Create New Manual Restore Point
              </h3>
              <span className="text-[9px] text-slate-400 font-extrabold uppercase">
                Stores {currentOrders.length} orders & {currentProcesses.length} stages
              </span>
            </div>

            <form onSubmit={handleCreate} className="flex gap-2.5">
              <input
                type="text"
                placeholder="e.g., Before import from Excel, Shift A snapshot..."
                value={newCheckpointName}
                onChange={(e) => setNewCheckpointName(e.target.value)}
                className="flex-1 min-w-0 bg-white border border-slate-200 hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 rounded-xl px-3 py-2 text-[11px] font-medium outline-hidden transition-all text-slate-800"
              />
              <button
                type="submit"
                disabled={!canWriteBackups}
                className="bg-indigo-650 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-[10px] font-extrabold uppercase tracking-wide transition-all shadow-3xs flex items-center space-x-1 shrink-0 cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <Save size={13} className="stroke-[2.5]" />
                <span>Save</span>
              </button>
            </form>

            <div className="flex items-center justify-between text-[9.5px]">
              <span className="text-slate-400 font-bold">Or generate an automatic timestamped backup:</span>
              <button
                type="button"
                disabled={!canWriteBackups}
                onClick={handleQuickCreate}
                className="text-indigo-650 hover:text-indigo-800 font-black hover:underline cursor-pointer flex items-center disabled:opacity-40 disabled:pointer-events-none"
              >
                <History size={11} className="mr-1" />
                Quick Auto-Name Save
              </button>
            </div>
          </div>

          {/* Feedback Messages */}
          {error && (
            <div className="p-3.5 bg-rose-50 text-rose-850 rounded-xl text-[10px] font-bold border border-rose-200 animate-in fade-in">
              {error}
            </div>
          )}

          {/* List of Save Files */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[10px] font-black text-slate-700 uppercase tracking-wider flex items-center">
                <History size={12} className="mr-1.5 stroke-[2.5] text-slate-400" />
                Saved Restore Points ({isLoadingBackups ? 'Loading...' : checkpoints.length})
              </h3>
              {onRetryLoad && (
                <button
                  type="button"
                  disabled={isLoadingBackups}
                  onClick={onRetryLoad}
                  className="text-[9.5px] font-extrabold text-indigo-600 hover:text-indigo-800 flex items-center space-x-1 cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw size={11} className={isLoadingBackups ? 'animate-spin' : ''} />
                  <span>Refresh</span>
                </button>
              )}
            </div>

            {loadError && (
              <div className="p-3 bg-rose-50 text-rose-800 rounded-xl text-[10px] font-bold border border-rose-200 flex items-center justify-between">
                <span>{loadError}</span>
                {onRetryLoad && (
                  <button type="button" onClick={onRetryLoad} className="underline ml-2 cursor-pointer">
                    Retry
                  </button>
                )}
              </div>
            )}

            {isLoadingBackups && checkpoints.length === 0 ? (
              <div className="border border-dashed border-indigo-200 rounded-2xl py-8 text-center text-indigo-600 space-y-2 bg-indigo-50/30">
                <RefreshCw size={22} className="mx-auto animate-spin" />
                <p className="text-[10.5px] font-extrabold">Loading backups from boards/default/backups...</p>
              </div>
            ) : checkpoints.length === 0 ? (
              <div className="border border-dashed border-slate-200 rounded-2xl py-8 text-center text-slate-400 space-y-2 bg-slate-25/50">
                <Database size={24} className="mx-auto text-slate-300 stroke-[1.5]" />
                <div>
                  <p className="text-[10.5px] font-extrabold text-slate-500">No restore points saved yet</p>
                  <p className="text-[9px] text-slate-400 mt-0.5">Use the inputs above to save your first backup point.</p>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[280px] overflow-y-auto pr-1">
                {checkpoints.map((cp) => {
                  const isDailyAuto = Boolean(cp.id === DAILY_AUTO_BACKUP_DOC_ID || cp.isAutoDaily || cp.id.startsWith('auto_daily_'));
                  return (
                    <div 
                      key={cp.id} 
                      className={`border rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 transition-all bg-white hover:shadow-3xs ${
                        isDailyAuto 
                          ? 'border-emerald-300/90 ring-1 ring-emerald-200/50 bg-gradient-to-r from-emerald-50/20 via-white to-white' 
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-[11.5px] font-black text-slate-800 truncate" title={cp.name}>
                            {cp.name}
                          </h4>
                          {isDailyAuto ? (
                            <span className="shrink-0 px-2 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 text-[8.5px] font-black rounded-lg uppercase tracking-wide flex items-center space-x-1">
                              <ShieldCheck size={10} className="text-emerald-600" />
                              <span>Auto Daily Backup (18:00 WIB)</span>
                            </span>
                          ) : (
                            <span className="shrink-0 px-2 py-0.5 bg-slate-100 text-slate-600 text-[8.5px] font-black rounded-lg uppercase tracking-wide">
                              Manual Checkpoint
                            </span>
                          )}
                          <span className="shrink-0 px-2 py-0.5 bg-slate-100 text-slate-600 text-[8.5px] font-black rounded-lg uppercase tracking-wide">
                            {cp.orders.length} {cp.orders.length === 1 ? 'Order' : 'Orders'}
                          </span>
                        </div>
                        
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[9.5px] text-slate-500 font-medium">
                          <div className="flex items-center space-x-1">
                            <Clock size={11} className="text-slate-400" />
                            <span>{formatDateTime(cp.timestamp)}</span>
                          </div>
                          <div className="flex items-center space-x-1">
                            <span className="text-slate-400 font-extrabold">Stages:</span>
                            <span className="text-slate-600 truncate max-w-[200px]" title={cp.processes.join(', ')}>
                              {cp.processes.join(' → ')}
                            </span>
                          </div>
                          {isDailyAuto && (
                            <span className="text-emerald-700 font-bold text-[9px] bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/70">
                              Auto-rotates each weekday (replaces previous day)
                            </span>
                          )}
                        </div>
                      </div>

                    {/* Action buttons for individual checkpoints */}
                    <div className="flex items-center space-x-2 shrink-0 self-end sm:self-auto">
                      <button
                        onClick={() => {
                          setPendingConfirm({
                            title: `Load Checkpoint "${cp.name}"`,
                            message: `Are you sure you want to LOAD checkpoint "${cp.name}"?\n\nThis will overwrite your current live board with this saved state. Any changes since the backup will be lost.`,
                            confirmLabel: 'Load State',
                            variant: 'warning',
                            onConfirm: () => {
                              setPendingConfirm(null);
                              onRestoreCheckpoint(cp.id);
                            }
                          });
                        }}
                        className="flex items-center space-x-1 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-150 text-indigo-700 text-[9.5px] font-black rounded-xl cursor-pointer transition-all uppercase tracking-wider"
                        title="Load this restore state"
                      >
                        <RotateCcw size={11} className="stroke-[2.5]" />
                        <span>Load State</span>
                      </button>
                      <button
                        disabled={!canWriteBackups}
                        onClick={() => {
                          setPendingConfirm({
                            title: 'Delete Checkpoint',
                            message: `Are you sure you want to permanently delete the checkpoint "${cp.name}"?`,
                            confirmLabel: 'Delete',
                            variant: 'danger',
                            onConfirm: () => {
                              setPendingConfirm(null);
                              onDeleteCheckpoint(cp.id);
                            }
                          });
                        }}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50/50 rounded-xl transition-all cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
                        title="Delete checkpoint"
                      >
                        <Trash2 size={12} className="stroke-[2.2]" />
                      </button>
                    </div>
                  </div>
                );
              })}
              </div>
            )}
          </div>

        </div>

        {/* Footer Actions (JSON Export/Import for physical backup files) */}
        <div className="p-5 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-2">
            <input 
              type="file" 
              ref={fileInputRef} 
              onChange={handleFileChange} 
              accept=".json" 
              className="hidden" 
            />
            <button
              disabled={!canWriteBackups}
              onClick={handleImportClick}
              className="flex items-center space-x-1.5 px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[9.5px] font-extrabold rounded-xl cursor-pointer transition-all uppercase tracking-wider disabled:opacity-40 disabled:pointer-events-none"
              title="Import checkpoints from a saved .json file on your computer"
            >
              <Upload size={12} className="stroke-[2.5] text-slate-500" />
              <span>Import .json Backup</span>
            </button>
            <button
              onClick={handleExportAll}
              disabled={checkpoints.length === 0}
              className="flex items-center space-x-1.5 px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[9.5px] font-extrabold rounded-xl cursor-pointer transition-all uppercase tracking-wider disabled:opacity-50 disabled:pointer-events-none"
              title="Download all saved restore points as a physical .json file backup"
            >
              <Download size={12} className="stroke-[2.5] text-slate-500" />
              <span>Download .json Backup</span>
            </button>
          </div>

          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-black rounded-xl cursor-pointer transition-all uppercase tracking-wider text-center"
          >
            Done
          </button>
        </div>

      </div>
      {pendingConfirm && (
        <ConfirmDialog
          isOpen={true}
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          variant={pendingConfirm.variant}
          onConfirm={pendingConfirm.onConfirm}
          onCancel={() => setPendingConfirm(null)}
        />
      )}
    </div>
  );
}
