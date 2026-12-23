import React, { useEffect, useState } from 'react';
import {
  X,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Radio,
  Bell,
  MessageSquare,
  ArrowDownLeft,
  ArrowUpRight,
  Info,
  Terminal,
} from 'lucide-react';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { TelegramBridgeStatus } from '../hooks/useTelegramBridge';

interface TelegramBridgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  status: TelegramBridgeStatus | null;
  isLoadingStatus: boolean;
  onRefreshStatus: () => void;
  bridgeEnabled: boolean;
  onToggleBridgeEnabled: (next: boolean) => void;
  autoNotifyOnStageChange: boolean;
  onToggleAutoNotify: (next: boolean) => void;
  isActiveBridgeTab: boolean;
  activeBridgeHolderEmail: string | null;
  isSendingSummary: boolean;
  onSendDailySummary: () => Promise<{ ok: boolean; error?: string }>;
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export default function TelegramBridgeModal({
  isOpen,
  onClose,
  status,
  isLoadingStatus,
  onRefreshStatus,
  bridgeEnabled,
  onToggleBridgeEnabled,
  autoNotifyOnStageChange,
  onToggleAutoNotify,
  isActiveBridgeTab,
  activeBridgeHolderEmail,
  isSendingSummary,
  onSendDailySummary,
}: TelegramBridgeModalProps) {
  const [actionFeedback, setActionFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEscapeKey(onClose, isOpen);

  useEffect(() => {
    if (isOpen) {
      setActionFeedback(null);
      onRefreshStatus();
    }
  }, [isOpen, onRefreshStatus]);

  if (!isOpen) return null;

  const isConfigured = Boolean(status?.configured);
  const isAllowedConfigured = Boolean(status?.allowedConfigured);
  const logs = status?.logs || [];

  const handleSendSummary = async () => {
    setActionFeedback(null);
    const res = await onSendDailySummary();
    if (res.ok) {
      setActionFeedback({ type: 'ok', text: 'Daily production summary sent to Telegram.' });
    } else {
      setActionFeedback({ type: 'err', text: res.error || 'Could not send summary.' });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="h-9 w-9 rounded-xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <Send size={17} className="stroke-[2.3]" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-sm font-black tracking-tight">Telegram 2-Way Bot Bridge</h2>
                {status?.botUsername && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-200 border border-sky-400/30">
                    @{status.botUsername}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Browser-bridged 2-way queries & PO updates while this app is open
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1.5">
            <button
              type="button"
              onClick={onRefreshStatus}
              disabled={isLoadingStatus}
              className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              title="Refresh Bot Status"
            >
              <RefreshCw size={15} className={isLoadingStatus ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              title="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Status Summary Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Bot Connection</div>
              <div className="mt-1 flex items-center space-x-1.5 font-extrabold text-slate-800">
                {isConfigured ? (
                  <>
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    <span>{status?.botUsername ? `@${status.botUsername}` : 'Token Connected'}</span>
                  </>
                ) : (
                  <>
                    <AlertCircle size={14} className="text-amber-500 shrink-0" />
                    <span>Needs Bot Token</span>
                  </>
                )}
              </div>
              <div className="text-[10px] text-slate-500 mt-1">
                {status?.lastPollError
                  ? `Poll error: ${status.lastPollError}`
                  : isConfigured
                    ? `Polling: ${status?.pollingStatus || 'active'}`
                    : 'Add secret in Settings → Secrets'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Allowed Users / Chats</div>
              <div className="mt-1 flex items-center space-x-1.5 font-extrabold text-slate-800">
                {isAllowedConfigured ? (
                  <>
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    <span>{status?.allowedCount} Authorized ID{status?.allowedCount === 1 ? '' : 's'}</span>
                  </>
                ) : (
                  <>
                    <AlertCircle size={14} className="text-amber-500 shrink-0" />
                    <span>Not Configured</span>
                  </>
                )}
              </div>
              <div className="text-[10px] text-slate-500 mt-1">
                {isAllowedConfigured
                  ? 'Only listed IDs can query or edit'
                  : 'Message bot once to see your ID'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">2-Way Browser Bridge</div>
              <div className="mt-1 flex items-center space-x-1.5 font-extrabold text-slate-800">
                <Radio
                  size={14}
                  className={
                    isActiveBridgeTab && isConfigured
                      ? 'text-emerald-600 animate-pulse shrink-0'
                      : status?.bridgeAlive
                        ? 'text-sky-600 shrink-0'
                        : 'text-slate-400 shrink-0'
                  }
                />
                <span>
                  {!bridgeEnabled
                    ? 'Paused on This Tab'
                    : isActiveBridgeTab
                      ? 'Active on This Tab'
                      : status?.bridgeAlive
                        ? 'Active on Another Tab'
                        : 'Standby'}
                </span>
              </div>
              <div className="text-[10px] text-slate-500 mt-1 truncate">
                {activeBridgeHolderEmail && !isActiveBridgeTab
                  ? `Held by ${activeBridgeHolderEmail}`
                  : 'Processes commands while open'}
              </div>
            </div>
          </div>

          {/* Secrets Setup Checklist when not yet fully configured */}
          {(!isConfigured || !isAllowedConfigured) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 space-y-2 text-amber-950">
              <div className="flex items-center space-x-2 font-black text-[11px] uppercase tracking-wide text-amber-800">
                <Info size={14} className="shrink-0" />
                <span>Setup Checklist (Add in Settings → Secrets, then Restart Server)</span>
              </div>
              <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-900 leading-relaxed">
                <li>
                  Message <strong>@BotFather</strong> on Telegram with <code>/newbot</code> and add your token as{' '}
                  <code className="px-1 py-0.5 bg-amber-100 rounded font-bold">TELEGRAM_BOT_TOKEN</code>.
                </li>
                <li>
                  Add comma-separated numeric User IDs (or Group Chat IDs) as{' '}
                  <code className="px-1 py-0.5 bg-amber-100 rounded font-bold">TELEGRAM_ALLOWED_USER_IDS</code>{' '}
                  (tip: message <strong>@userinfobot</strong> on Telegram to get your ID).
                </li>
                <li>
                  Optional: Set{' '}
                  <code className="px-1 py-0.5 bg-amber-100 rounded font-bold">TELEGRAM_DEFAULT_CHAT_ID</code> for
                  1-click Daily Summaries & stage alerts.
                </li>
              </ol>
            </div>
          )}

          {/* Controls */}
          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-extrabold text-slate-800">Enable 2-Way Bridge on This Browser Tab</div>
                <div className="text-[11px] text-slate-500">
                  Reads & writes Firestore using your signed-in session whenever Telegram commands arrive.
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleBridgeEnabled(!bridgeEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                  bridgeEnabled ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
                role="switch"
                aria-checked={bridgeEnabled}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                    bridgeEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-start space-x-2">
                <Bell size={14} className="text-indigo-600 mt-0.5 shrink-0" />
                <div>
                  <div className="font-extrabold text-slate-800">Auto-Alert Telegram on Stage Changes</div>
                  <div className="text-[11px] text-slate-500">
                    Automatically posts a short alert to your default Telegram chat when a PO moves columns on this tab.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleAutoNotify(!autoNotifyOnStageChange)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                  autoNotifyOnStageChange ? 'bg-indigo-600' : 'bg-slate-300'
                }`}
                role="switch"
                aria-checked={autoNotifyOnStageChange}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                    autoNotifyOnStageChange ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
              <div>
                <div className="font-extrabold text-slate-800">Push Snapshot Summary Now</div>
                <div className="text-[11px] text-slate-500">
                  Sends today&apos;s completion, WIP, overdue count, and Line 1/Line 2/Line 3 breakdown to Telegram.
                </div>
              </div>
              <button
                type="button"
                onClick={handleSendSummary}
                disabled={isSendingSummary || !isConfigured}
                className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-bold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {isSendingSummary ? (
                  <RefreshCw size={13} className="animate-spin" />
                ) : (
                  <Send size={13} />
                )}
                <span>{isSendingSummary ? 'Sending...' : 'Send Summary'}</span>
              </button>
            </div>
          </div>

          {actionFeedback && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-[11px] font-bold border ${
                actionFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {actionFeedback.text}
            </div>
          )}

          {/* Command Reference */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2 bg-slate-50/40">
            <div className="flex items-center space-x-1.5 font-black text-[11px] uppercase tracking-wider text-slate-700">
              <Terminal size={13} className="text-sky-600" />
              <span>What You Can Text the Bot (English or Indonesian)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="bg-white rounded-lg border border-slate-200/80 p-2.5 space-y-1">
                <div className="font-bold text-slate-700">Get Info & Search</div>
                <div className="text-slate-600 font-mono text-[10px]">/summary · /overdue · /eta</div>
                <div className="text-slate-600 font-mono text-[10px]">/zainab (or /search zainab)</div>
                <div className="text-slate-600 font-mono text-[10px]">/po ZAINAB270101</div>
              </div>
              <div className="bg-white rounded-lg border border-slate-200/80 p-2.5 space-y-1">
                <div className="font-bold text-slate-700">Update Orders</div>
                <div className="text-slate-600 font-mono text-[10px]">/move ZAINAB270101 Sewing</div>
                <div className="text-slate-600 font-mono text-[10px]">/done ZAINAB270101 180</div>
                <div className="text-slate-600 font-mono text-[10px]">/line ZAINAB270101 Line 1</div>
                <div className="text-slate-600 font-mono text-[10px]">/note ZAINAB270101 waiting trim</div>
              </div>
            </div>
            <p className="text-[10px] text-slate-500">
              Only messages starting with <code className="font-bold">/</code> are read and processed by the bot so normal chat messages are ignored.
            </p>
          </div>

          {/* Activity Logs */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center space-x-1.5 font-black text-[11px] uppercase tracking-wider text-slate-700">
                <MessageSquare size={13} className="text-slate-500" />
                <span>Recent Bot Activity</span>
              </div>
              <span className="text-[10px] font-bold text-slate-400">{logs.length} events</span>
            </div>
            {logs.length === 0 ? (
              <div className="p-4 text-center text-[11px] text-slate-400">
                No Telegram activity recorded in this server session yet.
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                {logs.map((entry) => (
                  <div key={entry.id} className="px-3.5 py-2 flex items-start space-x-2.5 text-[11px]">
                    <span className="mt-0.5 shrink-0">
                      {entry.direction === 'in' ? (
                        <ArrowDownLeft size={13} className="text-sky-600" />
                      ) : entry.direction === 'out' ? (
                        <ArrowUpRight size={13} className="text-emerald-600" />
                      ) : (
                        <Info size={13} className="text-amber-500" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800 truncate">{entry.sender}</span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {formatTimeShort(entry.timestamp)}
                        </span>
                      </div>
                      <div className="text-slate-600 break-words">{entry.summary}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
