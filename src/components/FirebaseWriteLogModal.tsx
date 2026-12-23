import React, { useState, useEffect } from 'react';
import { 
  Activity, 
  X, 
  Download, 
  Trash2, 
  FileText, 
  CheckCircle2, 
  AlertTriangle, 
  Clock, 
  Filter, 
  Search,
  Database,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Info,
  History,
  FileSpreadsheet
} from 'lucide-react';
import { doc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { 
  getFirebaseWriteLogs, 
  clearFirebaseWriteLogs, 
  subscribeToFirebaseWriteLogs, 
  downloadFirebaseWriteLogsJson, 
  downloadFirebaseWriteLogsTxt, 
  getFirebaseWriteStats,
  logFirebaseWriteStart,
  logFirebaseWriteSuccess,
  logFirebaseWriteError,
  FirebaseWriteLogEntry,
  Step0BoardBreakdown 
} from '../utils/firestoreLogger';
import ConfirmDialog from './ConfirmDialog';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface FirebaseWriteLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenCheckpoints?: () => void;
  onOpenImport?: () => void;
  onInspectCurrentSizes?: () => Step0BoardBreakdown;
}

const TEST_DOC_ID = 'write_unit_test_bench';
const TEST_DOC_PATH = `boards/${TEST_DOC_ID}`;

export const FirebaseWriteLogModal: React.FC<FirebaseWriteLogModalProps> = ({ 
  isOpen, 
  onClose,
  onOpenCheckpoints,
  onOpenImport,
  onInspectCurrentSizes
}) => {
  const [logs, setLogs] = useState<FirebaseWriteLogEntry[]>([]);
  const [filterType, setFilterType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState<boolean>(false);
  const [showStep0Panel, setShowStep0Panel] = useState<boolean>(true);
  const [step0Report, setStep0Report] = useState<Step0BoardBreakdown | null>(null);
  const [testCounter, setTestCounter] = useState<number>(1);
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [isTestingWrite, setIsTestingWrite] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    setLogs(getFirebaseWriteLogs());
    if (onInspectCurrentSizes) {
      try {
        setStep0Report(onInspectCurrentSizes());
      } catch {}
    }
    const unsubscribe = subscribeToFirebaseWriteLogs((updated) => {
      setLogs(updated);
      if (onInspectCurrentSizes) {
        try {
          setStep0Report(onInspectCurrentSizes());
        } catch {}
      }
    });
    return () => unsubscribe();
  }, [isOpen, onInspectCurrentSizes]);

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  const handleRunSetDocTest = async () => {
    if (isTestingWrite) return;
    setIsTestingWrite(true);
    const nextCounter = testCounter;
    // ~200 KiB deterministic string payload
    const padding = 'A'.repeat(200 * 1024);
    const payload = {
      id: TEST_DOC_ID,
      counter: nextCounter,
      padding,
      schemaVersion: 2,
      updatedAt: new Date().toISOString(),
    };
    const logId = logFirebaseWriteStart({
      path: TEST_DOC_PATH,
      type: 'setDoc',
      caller: 'Step0 Partial Update Benchmark',
      summary: `Test setDoc (~200 KiB full rewrite, counter=${nextCounter})`,
      payload,
    });
    try {
      await setDoc(doc(db, 'boards', TEST_DOC_ID), payload);
      logFirebaseWriteSuccess(logId, { testMode: 'setDoc', counter: nextCounter });
      setTestCounter(nextCounter + 1);
      setTestStatus(`setDoc (~200 KiB, counter=${nextCounter}) committed. Check Firebase Console → Usage tab delta, then run updateDoc.`);
    } catch (err: any) {
      logFirebaseWriteError(logId, err);
      setTestStatus(`setDoc failed: ${err?.message || String(err)}`);
    } finally {
      setIsTestingWrite(false);
    }
  };

  const handleRunUpdateDocTest = async () => {
    if (isTestingWrite) return;
    setIsTestingWrite(true);
    const nextCounter = testCounter;
    const partialPayload = {
      counter: nextCounter,
      schemaVersion: 2,
      updatedAt: new Date().toISOString(),
    };
    const logId = logFirebaseWriteStart({
      path: TEST_DOC_PATH,
      type: 'updateDoc',
      caller: 'Step0 Partial Update Benchmark',
      summary: `Test updateDoc (1 tiny field on ~200 KiB doc, counter=${nextCounter})`,
      payload: partialPayload,
    });
    try {
      await updateDoc(doc(db, 'boards', TEST_DOC_ID), partialPayload);
      logFirebaseWriteSuccess(logId, { testMode: 'updateDoc', counter: nextCounter });
      setTestCounter(nextCounter + 1);
      setTestStatus(`updateDoc (counter=${nextCounter} only on 200 KiB doc) committed. Compare Firebase Console → Usage tab delta vs setDoc.`);
    } catch (err: any) {
      logFirebaseWriteError(logId, err);
      setTestStatus(`updateDoc failed (run setDoc first if doc does not exist): ${err?.message || String(err)}`);
    } finally {
      setIsTestingWrite(false);
    }
  };

  const handleCleanupTestDoc = async () => {
    if (isTestingWrite) return;
    setIsTestingWrite(true);
    const logId = logFirebaseWriteStart({
      path: TEST_DOC_PATH,
      type: 'deleteDoc',
      caller: 'Step0 Partial Update Benchmark',
      summary: `Cleanup temporary test doc '${TEST_DOC_PATH}'`,
    });
    try {
      await deleteDoc(doc(db, 'boards', TEST_DOC_ID));
      logFirebaseWriteSuccess(logId, { testMode: 'cleanup' });
      setTestStatus(`Deleted '${TEST_DOC_PATH}'.`);
    } catch (err: any) {
      logFirebaseWriteError(logId, err);
      setTestStatus(`Cleanup failed: ${err?.message || String(err)}`);
    } finally {
      setIsTestingWrite(false);
    }
  };

  const stats = getFirebaseWriteStats();

  const filteredLogs = logs.filter(log => {
    if (filterType === 'writes' && !['setDoc', 'updateDoc', 'deleteDoc'].includes(log.type)) return false;
    if (filterType === 'throttled' && log.status !== 'throttled') return false;
    if (filterType === 'skipped' && log.status !== 'skipped') return false;
    if (filterType === 'error' && log.status !== 'error') return false;
    if (filterType === 'success' && log.status !== 'success') return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchPath = log.path.toLowerCase().includes(q);
      const matchCaller = log.caller.toLowerCase().includes(q);
      const matchSummary = log.summary.toLowerCase().includes(q);
      const matchType = log.type.toLowerCase().includes(q);
      return matchPath || matchCaller || matchSummary || matchType;
    }
    return true;
  });

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/65 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200 text-slate-800"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-indigo-500/20 text-indigo-300 rounded-xl border border-indigo-400/30">
              <Activity size={20} className="animate-pulse" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="font-extrabold text-sm sm:text-base text-white tracking-tight">
                  Firebase Write Audit Logger
                </h3>
                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Live Recording
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Inspect every write, throttle, and duplicate-skip to Google Cloud Firestore
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Stats bar */}
        <div className="bg-slate-50 border-b border-slate-200 px-4 sm:px-6 py-3 grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs shrink-0">
          <div className="bg-white p-2 rounded-xl border border-slate-200/80 shadow-3xs">
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400 block">Total Writes</span>
            <span className="text-base font-black text-slate-850">{stats.totalAttempts}</span>
          </div>
          <div className="bg-white p-2 rounded-xl border border-emerald-200 shadow-3xs">
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-emerald-600 block">Successful</span>
            <span className="text-base font-black text-emerald-700">{stats.totalSuccess}</span>
          </div>
          <div className="bg-white p-2 rounded-xl border border-amber-200 shadow-3xs">
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-amber-600 block">Throttled</span>
            <span className="text-base font-black text-amber-700">{stats.totalThrottled}</span>
          </div>
          <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-3xs">
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 block">Skipped (Dedup)</span>
            <span className="text-base font-black text-slate-700">{stats.totalSkipped}</span>
          </div>
          <div className="bg-white p-2 rounded-xl border border-rose-200 shadow-3xs col-span-2 sm:col-span-1">
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-rose-600 block">Errors</span>
            <span className="text-base font-black text-rose-700">{stats.totalErrors}</span>
          </div>
        </div>

        {/* Step 0 Per-Field Size & Partial-Update Test Panel */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2.5 text-xs shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowStep0Panel(prev => !prev)}
              className="inline-flex items-center gap-1.5 font-extrabold text-slate-800 hover:text-indigo-700 cursor-pointer"
            >
              <Database size={13} className="text-indigo-600" />
              <span>Step 0 Sizes &amp; updateDoc vs setDoc Test</span>
              {step0Report && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                    step0Report.oversizeWarning
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  }`}
                >
                  boards/default: {step0Report.totalDocKiB} KiB
                  {step0Report.oversizeWarning ? ' (>800 KB WARN)' : ''}
                </span>
              )}
              {showStep0Panel ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                disabled={isTestingWrite}
                onClick={handleRunSetDocTest}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-900 text-white font-bold text-[10.5px] rounded-lg cursor-pointer disabled:opacity-40"
              >
                1. Test setDoc (200 KiB)
              </button>
              <button
                type="button"
                disabled={isTestingWrite}
                onClick={handleRunUpdateDocTest}
                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[10.5px] rounded-lg cursor-pointer disabled:opacity-40"
              >
                2. Test updateDoc (1 field)
              </button>
              <button
                type="button"
                disabled={isTestingWrite}
                onClick={handleCleanupTestDoc}
                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10.5px] rounded-lg border border-slate-200 cursor-pointer disabled:opacity-40"
              >
                Delete Test Doc
              </button>
            </div>
          </div>

          {testStatus && (
            <div className="px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-900 font-medium">
              {testStatus}
            </div>
          )}

          {showStep0Panel && step0Report && (
            <div className="bg-slate-50 rounded-xl border border-slate-200 p-2.5 space-y-2">
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 font-mono text-[10.5px]">
                <div className="bg-white px-2 py-1 rounded border border-slate-200">
                  <span className="text-slate-400 block text-[9px] font-sans">orders</span>
                  <span className="font-bold text-slate-900">{step0Report.fieldSizesKiB.orders} KiB</span>
                </div>
                <div className="bg-white px-2 py-1 rounded border border-slate-200">
                  <span className="text-slate-400 block text-[9px] font-sans">checkpoints ({step0Report.checkpointCount})</span>
                  <span className="font-bold text-slate-900">{step0Report.fieldSizesKiB.checkpoints} KiB</span>
                </div>
                <div className="bg-white px-2 py-1 rounded border border-slate-200">
                  <span className="text-slate-400 block text-[9px] font-sans">dailyConclusions</span>
                  <span className="font-bold text-slate-900">{step0Report.fieldSizesKiB.dailyConclusions} KiB</span>
                </div>
                <div className="bg-white px-2 py-1 rounded border border-slate-200">
                  <span className="text-slate-400 block text-[9px] font-sans">modelCatalogue</span>
                  <span className="font-bold text-slate-900">{step0Report.fieldSizesKiB.modelCatalogue} KiB</span>
                </div>
                <div className="bg-white px-2 py-1 rounded border border-slate-200">
                  <span className="text-slate-400 block text-[9px] font-sans">materialList</span>
                  <span className="font-bold text-slate-900">{step0Report.fieldSizesKiB.materialList} KiB</span>
                </div>
                <div className="bg-white px-2 py-1 rounded border border-slate-200">
                  <span className="text-slate-400 block text-[9px] font-sans">pantoneOverrides</span>
                  <span className="font-bold text-slate-900">{step0Report.fieldSizesKiB.pantoneOverrides} KiB</span>
                </div>
              </div>

              {step0Report.checkpointSizes.length > 0 && (
                <div className="max-h-28 overflow-y-auto bg-white rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10.5px]">
                  <div className="font-bold text-slate-600 mb-1">
                    Checkpoints Breakdown ({step0Report.checkpointCount}):
                  </div>
                  <div className="space-y-0.5 font-mono">
                    {step0Report.checkpointSizes.map((cp, idx) => (
                      <div key={cp.id} className="flex items-center justify-between gap-2 text-slate-700">
                        <span className="truncate font-sans">
                          {idx + 1}. {cp.name} ({cp.orderCount} orders)
                        </span>
                        <span className="shrink-0 font-bold">
                          {cp.compressedKiB} KiB comp ({cp.rawJsonKiB} KiB raw)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Restoration Guidance Banner */}
        <div className="bg-gradient-to-r from-amber-50/90 via-indigo-50/50 to-slate-50 border-b border-amber-200/70 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs shrink-0">
          <div className="flex items-start sm:items-center space-x-2 text-slate-700 flex-1 min-w-[240px]">
            <Info size={15} className="text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <span className="text-[11px] leading-tight">
              <strong className="text-slate-900">Restoration Guide:</strong> This audit monitor logs write diagnostics (byte counts, duration, and status). To roll back or restore order data, use <strong className="text-indigo-700">Restore Points (Checkpoints)</strong> or re-import from Excel.
            </span>
          </div>
          <div className="flex items-center space-x-2 shrink-0">
            {onOpenCheckpoints && (
              <button
                onClick={onOpenCheckpoints}
                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] rounded-lg transition-colors cursor-pointer flex items-center space-x-1.5 shadow-3xs"
              >
                <History size={12} />
                <span>Open Checkpoints</span>
              </button>
            )}
            {onOpenImport && (
              <button
                onClick={onOpenImport}
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-lg transition-colors cursor-pointer flex items-center space-x-1.5 shadow-3xs"
              >
                <FileSpreadsheet size={12} />
                <span>Import Excel</span>
              </button>
            )}
          </div>
        </div>

        {/* Action bar: Search, Filter, Downloads */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 bg-white shrink-0">
          <div className="flex items-center space-x-2 flex-1 min-w-[200px]">
            <div className="relative flex-1">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Filter by collection, caller, keyword..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 focus:border-indigo-400 rounded-xl text-xs outline-hidden transition-all"
              />
            </div>
            <select
              value={filterType}
              onChange={e => setFilterType(e.target.value)}
              className="py-1.5 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-hidden cursor-pointer"
            >
              <option value="all">All ({logs.length})</option>
              <option value="writes">Writes Only ({stats.totalAttempts})</option>
              <option value="success">Success ({stats.totalSuccess})</option>
              <option value="throttled">Throttled ({stats.totalThrottled})</option>
              <option value="skipped">Skipped ({stats.totalSkipped})</option>
              <option value="error">Errors ({stats.totalErrors})</option>
            </select>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            <button
              onClick={downloadFirebaseWriteLogsJson}
              disabled={logs.length === 0}
              className="inline-flex items-center space-x-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-xs font-bold rounded-xl transition-all shadow-3xs cursor-pointer disabled:opacity-50"
              title="Download structured JSON file with full diagnostic payload"
            >
              <Download size={13} />
              <span>Download JSON</span>
            </button>

            <button
              onClick={downloadFirebaseWriteLogsTxt}
              disabled={logs.length === 0}
              className="inline-flex items-center space-x-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 active:scale-95 text-xs font-bold rounded-xl border border-slate-200 transition-all cursor-pointer disabled:opacity-50"
              title="Download human-readable text report"
            >
              <FileText size={13} />
              <span className="hidden sm:inline">Text Report</span>
            </button>

            <button
              onClick={() => setShowClearConfirm(true)}
              disabled={logs.length === 0}
              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer disabled:opacity-40"
              title="Clear Logs"
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>

        {/* Log Entries Stream */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-2.5 bg-slate-50/50 text-xs">
          {filteredLogs.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <Database size={32} className="mx-auto text-slate-300 stroke-1" />
              <p className="font-bold text-slate-500">No write events found matching your filter</p>
              <p className="text-[11px] text-slate-400">
                Any write operation to Firestore will automatically appear here in real-time.
              </p>
            </div>
          ) : (
            filteredLogs.map((log) => {
              const isExpanded = expandedLogId === log.id;
              const statusColor = 
                log.status === 'success' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                log.status === 'throttled' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                log.status === 'skipped' ? 'bg-slate-100 text-slate-600 border-slate-200' :
                log.status === 'error' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                'bg-blue-50 text-blue-700 border-blue-200';

              return (
                <div 
                  key={log.id} 
                  className="bg-white rounded-xl border border-slate-200 hover:border-slate-300 shadow-3xs transition-all overflow-hidden"
                >
                  <div 
                    className="p-3 flex items-start justify-between gap-2.5 cursor-pointer select-none"
                    onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                  >
                    <div className="flex items-start space-x-2.5 min-w-0">
                      <span className={`px-2 py-0.5 text-[9px] font-black uppercase rounded-md border shrink-0 mt-0.5 ${statusColor}`}>
                        {log.status}
                      </span>
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center space-x-2 flex-wrap">
                          <span className="font-mono text-slate-900 font-extrabold text-[11px]">
                            {log.path}
                          </span>
                          <span className="text-[10px] text-slate-400 font-medium">
                            • {log.timeString}
                          </span>
                          {log.durationMs !== undefined && (
                            <span className="text-[9px] text-slate-400 font-mono">
                              ({log.durationMs}ms)
                            </span>
                          )}
                          {log.payloadSizeBytes ? (
                            <span className="text-[9px] text-indigo-600 font-mono bg-indigo-50 px-1.5 py-0.2 rounded border border-indigo-100">
                              {(log.payloadSizeBytes / 1024).toFixed(1)} KB
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-slate-600 leading-snug break-words">
                          {log.summary}
                        </p>
                        <div className="flex items-center space-x-2 text-[10px] text-slate-400 pt-0.5">
                          <span>Caller: <span className="font-semibold text-slate-600">{log.caller}</span></span>
                          {log.errorMessage && (
                            <span className="text-rose-600 font-semibold">• Error: {log.errorMessage}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    <button 
                      className="p-1 text-slate-400 hover:text-slate-600 shrink-0"
                      title={isExpanded ? "Collapse" : "Expand Details"}
                    >
                      {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                  </div>

                  {/* Expandable JSON / Stack Trace */}
                  {isExpanded && (
                    <div className="bg-slate-900 text-slate-200 p-3.5 border-t border-slate-200 font-mono text-[10px] space-y-2 overflow-x-auto">
                      <div className="flex items-center justify-between text-slate-400 border-b border-slate-800 pb-1.5">
                        <span>Event ID: {log.id}</span>
                        <span>{log.timestamp}</span>
                      </div>
                      {log.details && (
                        <div>
                          <span className="text-indigo-300 font-bold block mb-1">Payload Metadata:</span>
                          <pre className="bg-slate-950 p-2 rounded border border-slate-800 overflow-x-auto text-[10px] text-emerald-400">
                            {JSON.stringify(log.details, null, 2)}
                          </pre>
                        </div>
                      )}
                      {log.stackSnippet && (
                        <div>
                          <span className="text-amber-300 font-bold block mb-1">Call Stack:</span>
                          <pre className="text-slate-400 text-[9px] bg-slate-950 p-2 rounded border border-slate-800 whitespace-pre-wrap">
                            {log.stackSnippet}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 sm:p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 shrink-0">
          <div className="flex items-center space-x-1.5">
            <ShieldCheck size={14} className="text-indigo-600 shrink-0" />
            <span>Click <strong>"Download JSON"</strong> to export this audit log for diagnosis.</span>
          </div>
          <div className="flex items-center space-x-2 ml-auto">
            {onOpenCheckpoints && (
              <button
                onClick={onOpenCheckpoints}
                className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold rounded-xl transition-colors cursor-pointer text-xs flex items-center space-x-1"
              >
                <History size={13} />
                <span>Restore Points (Checkpoints)</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold rounded-xl transition-colors cursor-pointer text-xs"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showClearConfirm}
        title="Clear Write Logs"
        message={`Clear all ${logs.length} recorded Firebase write logs from this diagnostic session?`}
        confirmLabel="Clear Logs"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={() => {
          clearFirebaseWriteLogs();
          setShowClearConfirm(false);
        }}
        onCancel={() => setShowClearConfirm(false)}
      />
    </div>
  );
};
