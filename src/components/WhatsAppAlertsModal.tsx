import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  MessageCircle,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Bell,
  Send,
  Users,
  Copy,
  Check,
  AlertTriangle,
  Info,
  Radio,
  Search,
} from 'lucide-react';
import { auth } from '../firebase';
import { useEscapeKey } from '../hooks/useEscapeKey';

export interface WhatsAppActivityEntry {
  id: string;
  timestamp: string;
  direction?: 'in' | 'out' | 'system';
  status: 'sent' | 'error';
  targetSummary: string;
  summary: string;
}

export interface WhatsAppStatusData {
  configured: boolean;
  targetConfigured: boolean;
  targetCount: number;
  targetPreview: string | null;
  allowedConfigured?: boolean;
  allowedCount?: number;
  webhookSecretConfigured?: boolean;
  bridgeAlive?: boolean;
  activeBridgeUserEmail?: string | null;
  activeBridgeLastSeenAt?: string | null;
  pendingCount?: number;
  logs: WhatsAppActivityEntry[];
}

interface WhatsAppGroupItem {
  id: string;
  name: string;
}

interface WhatsAppAlertsModalProps {
  isOpen: boolean;
  onClose: () => void;
  status: WhatsAppStatusData | null;
  isLoadingStatus: boolean;
  onRefreshStatus: () => void;
  bridgeEnabled: boolean;
  onToggleBridgeEnabled: (next: boolean) => void;
  isActiveBridgeTab: boolean;
  activeBridgeHolderEmail: string | null;
  autoNotifyOnStageChange: boolean;
  onToggleAutoNotify: (next: boolean) => void;
  onSendDailySummary: () => Promise<{ ok: boolean; error?: string }>;
  onSendOverdueAlert: () => Promise<{ ok: boolean; error?: string }>;
  onSendCustomMessage: (text: string) => Promise<{ ok: boolean; error?: string }>;
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export default function WhatsAppAlertsModal({
  isOpen,
  onClose,
  status,
  isLoadingStatus,
  onRefreshStatus,
  bridgeEnabled,
  onToggleBridgeEnabled,
  isActiveBridgeTab,
  activeBridgeHolderEmail,
  autoNotifyOnStageChange,
  onToggleAutoNotify,
  onSendDailySummary,
  onSendOverdueAlert,
  onSendCustomMessage,
}: WhatsAppAlertsModalProps) {
  const [busyAction, setBusyAction] = useState<'summary' | 'overdue' | 'custom' | null>(null);
  const [customMessage, setCustomMessage] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [groups, setGroups] = useState<WhatsAppGroupItem[]>([]);
  const [isLoadingGroups, setIsLoadingGroups] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  useEscapeKey(onClose, isOpen);

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      setGroupsError(null);
      onRefreshStatus();
    }
  }, [isOpen, onRefreshStatus]);

  const handleFetchGroups = useCallback(async (refreshList: boolean) => {
    const user = auth.currentUser;
    if (!user) return;
    setIsLoadingGroups(true);
    setGroupsError(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/whatsapp/groups', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ refresh: refreshList }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        groups?: WhatsAppGroupItem[];
      };
      if (!resp.ok || !data.ok) {
        setGroupsError(data.error || `Could not fetch groups (HTTP ${resp.status})`);
      } else {
        setGroups(Array.isArray(data.groups) ? data.groups : []);
        if (!data.groups || data.groups.length === 0) {
          setGroupsError('No groups returned yet. Click "Sync & Load Groups" once to pull groups from Fonnte.');
        }
      }
    } catch (err: unknown) {
      setGroupsError(err instanceof Error ? err.message : 'Failed to load groups.');
    } finally {
      setIsLoadingGroups(false);
    }
  }, []);

  if (!isOpen) return null;

  const isConfigured = Boolean(status?.configured);
  const isTargetConfigured = Boolean(status?.targetConfigured || status?.allowedConfigured);
  const canSend = isConfigured && Boolean(status?.targetConfigured);
  const logs = status?.logs || [];

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const webhookUrl = `${origin}/api/whatsapp/webhook`;
  const isAiStudioProxyUrl = origin.includes('ais-dev-') || origin.includes('ais-pre-');

  const handleSummaryClick = async () => {
    setBusyAction('summary');
    setFeedback(null);
    const res = await onSendDailySummary();
    setBusyAction(null);
    setFeedback(
      res.ok
        ? { type: 'ok', text: 'Daily production summary sent to WhatsApp.' }
        : { type: 'err', text: res.error || 'Failed to send summary.' }
    );
  };

  const handleOverdueClick = async () => {
    setBusyAction('overdue');
    setFeedback(null);
    const res = await onSendOverdueAlert();
    setBusyAction(null);
    setFeedback(
      res.ok
        ? { type: 'ok', text: 'Overdue & urgent PO alert sent to WhatsApp.' }
        : { type: 'err', text: res.error || 'Failed to send overdue alert.' }
    );
  };

  const handleCustomSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customMessage.trim();
    if (!trimmed) return;
    setBusyAction('custom');
    setFeedback(null);
    const res = await onSendCustomMessage(trimmed);
    setBusyAction(null);
    if (res.ok) {
      setCustomMessage('');
      setFeedback({ type: 'ok', text: 'Custom update sent to WhatsApp.' });
    } else {
      setFeedback({ type: 'err', text: res.error || 'Failed to send custom message.' });
    }
  };

  const handleCopyGroupId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedGroupId(id);
      window.setTimeout(() => setCopiedGroupId(null), 2000);
    } catch {}
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      window.setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {}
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
        <div className="px-5 py-4 bg-emerald-950 text-white flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
              <MessageCircle size={18} className="stroke-[2.3]" />
            </div>
            <div>
              <h2 className="text-sm font-black tracking-tight">WhatsApp Read-Only Info & Alerts (Fonnte)</h2>
              <p className="text-[11px] text-emerald-200/80 mt-0.5">
                Search POs, check /summary or /overdue via WhatsApp, plus push production alerts
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1.5">
            <button
              type="button"
              onClick={onRefreshStatus}
              disabled={isLoadingStatus}
              className="p-2 text-emerald-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              title="Refresh Status"
            >
              <RefreshCw size={15} className={isLoadingStatus ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-emerald-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              title="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Status Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Fonnte Token</div>
              <div className="mt-1 flex items-center space-x-1.5 font-extrabold text-slate-800">
                {isConfigured ? (
                  <>
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    <span>Connected</span>
                  </>
                ) : (
                  <>
                    <AlertCircle size={14} className="text-amber-500 shrink-0" />
                    <span>Needs Token</span>
                  </>
                )}
              </div>
              <div className="text-[10px] text-slate-500 mt-1">
                {isConfigured ? 'FONNTE_TOKEN ready' : 'Add FONNTE_TOKEN in Secrets'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Allowed Target(s)</div>
              <div className="mt-1 flex items-center space-x-1.5 font-extrabold text-slate-800">
                {isTargetConfigured ? (
                  <>
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    <span>{status?.allowedCount || status?.targetCount} Authorized</span>
                  </>
                ) : (
                  <>
                    <AlertCircle size={14} className="text-amber-500 shrink-0" />
                    <span>Needs Target</span>
                  </>
                )}
              </div>
              <div className="text-[10px] text-slate-500 mt-1 truncate">
                {status?.targetPreview || 'Phone (628...) or Group ID'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Query Bridge</div>
              <div className="mt-1 flex items-center space-x-1.5 font-extrabold text-slate-800">
                {isActiveBridgeTab ? (
                  <>
                    <Radio size={14} className="text-emerald-600 animate-pulse shrink-0" />
                    <span>Active on This Tab</span>
                  </>
                ) : status?.bridgeAlive ? (
                  <>
                    <CheckCircle2 size={14} className="text-sky-600 shrink-0" />
                    <span>Held Elsewhere</span>
                  </>
                ) : (
                  <>
                    <AlertCircle size={14} className="text-slate-400 shrink-0" />
                    <span>Standby</span>
                  </>
                )}
              </div>
              <div className="text-[10px] text-slate-500 mt-1 truncate">
                {activeBridgeHolderEmail ? `Holder: ${activeBridgeHolderEmail}` : 'Keep 1 browser tab open'}
              </div>
            </div>
          </div>

          {/* Setup Checklist if missing Secrets */}
          {(!isConfigured || !isTargetConfigured) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 space-y-2 text-amber-950">
              <div className="flex items-center space-x-2 font-black text-[11px] uppercase tracking-wide text-amber-800">
                <Info size={14} className="shrink-0" />
                <span>Setup Checklist (Add in Settings → Secrets, then Restart Server)</span>
              </div>
              <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-900 leading-relaxed">
                <li>
                  Copy your device token from Fonnte and add it as{' '}
                  <code className="px-1 py-0.5 bg-amber-100 rounded font-bold">FONNTE_TOKEN</code>.
                </li>
                <li>
                  Add your phone number (e.g., <code>628123456789</code>) or Group ID (<code>120363...@g.us</code>) as{' '}
                  <code className="px-1 py-0.5 bg-amber-100 rounded font-bold">FONNTE_TARGET</code> (comma-separated for multiple).
                </li>
              </ol>
            </div>
          )}

          {/* Read-Only Webhook & Query Guide */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-1.5 font-black text-[11px] uppercase tracking-wider text-emerald-900">
                <Search size={13} className="text-emerald-700" />
                <span>Read-Only WhatsApp Search Webhook (Fonnte → Device → Edit)</span>
              </div>
              <button
                type="button"
                onClick={() => onToggleBridgeEnabled(!bridgeEnabled)}
                className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors cursor-pointer ${
                  bridgeEnabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                <span>{bridgeEnabled ? 'Bridge Enabled on Tab' : 'Bridge Paused on Tab'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={webhookUrl}
                className="flex-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 select-all"
              />
              <button
                type="button"
                onClick={handleCopyWebhook}
                className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] shrink-0 cursor-pointer"
              >
                {copiedWebhook ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedWebhook ? 'Copied' : 'Copy URL'}</span>
              </button>
            </div>

            <div className="text-[11px] text-emerald-950/85 leading-relaxed space-y-1">
              {isAiStudioProxyUrl && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-2 text-amber-900 font-medium">
                  <strong>Why incoming replies need Cloud Run Deploy:</strong> AI Studio preview/shared URLs (
                  <code>ais-dev-</code> / <code>ais-pre-</code>) redirect external servers through a browser cookie check, so Fonnte cannot deliver incoming webhooks here.
                  To enable incoming WhatsApp search replies, click <strong>Deploy</strong> (Cloud Run) in AI Studio and paste that public <code>*.run.app/api/whatsapp/webhook</code> URL into Fonnte → Device → Edit. (1-Way alerts like <em>Send Summary</em> work immediately here!)
                </div>
              )}
              <div>
                Once connected, only messages starting with <code className="font-bold">/</code> are read and answered (read-only):
                <span className="block mt-1 font-mono text-[10px] text-emerald-900">
                  /zainab · /zainab all · /eta · /summary · /overdue · /po ZAINAB261201 · /help
                </span>
              </div>
            </div>
          </div>

          {/* Quick Push Actions & Auto-Notify */}
          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
            <div className="p-3.5 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/50">
              <div>
                <div className="font-extrabold text-slate-800">Send Production Broadcast</div>
                <div className="text-[11px] text-slate-500">
                  Instantly push today&apos;s factory KPIs or overdue PO list to WhatsApp.
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={handleOverdueClick}
                  disabled={!canSend || busyAction !== null}
                  className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 disabled:opacity-50 font-bold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {busyAction === 'overdue' ? (
                    <RefreshCw size={13} className="animate-spin" />
                  ) : (
                    <AlertTriangle size={13} />
                  )}
                  <span>Send Overdue</span>
                </button>
                <button
                  type="button"
                  onClick={handleSummaryClick}
                  disabled={!canSend || busyAction !== null}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white font-bold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {busyAction === 'summary' ? (
                    <RefreshCw size={13} className="animate-spin" />
                  ) : (
                    <Send size={13} />
                  )}
                  <span>Send Summary</span>
                </button>
              </div>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-start space-x-2">
                <Bell size={14} className="text-emerald-600 mt-0.5 shrink-0" />
                <div>
                  <div className="font-extrabold text-slate-800">Auto-Alert WhatsApp on Stage Changes</div>
                  <div className="text-[11px] text-slate-500">
                    Automatically posts a short WhatsApp update when a PO changes stage on this browser tab.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleAutoNotify(!autoNotifyOnStageChange)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                  autoNotifyOnStageChange ? 'bg-emerald-600' : 'bg-slate-300'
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

            <form onSubmit={handleCustomSend} className="p-3.5 space-y-2">
              <label className="block font-extrabold text-slate-800">Quick Custom Message</label>
              <div className="flex items-start gap-2">
                <textarea
                  rows={2}
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  placeholder="Type a quick production note or reminder to send to WhatsApp..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 resize-none"
                />
                <button
                  type="submit"
                  disabled={!canSend || !customMessage.trim() || busyAction !== null}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-bold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
                >
                  {busyAction === 'custom' ? (
                    <RefreshCw size={13} className="animate-spin" />
                  ) : (
                    <Send size={13} />
                  )}
                  <span>Send</span>
                </button>
              </div>
            </form>
          </div>

          {feedback && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-[11px] font-bold border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Group ID Finder */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5 bg-slate-50/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-1.5 font-black text-[11px] uppercase tracking-wider text-slate-700">
                <Users size={13} className="text-emerald-600" />
                <span>Find WhatsApp Group ID (for FONNTE_TARGET)</span>
              </div>
              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  onClick={() => handleFetchGroups(false)}
                  disabled={!isConfigured || isLoadingGroups}
                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-[10px] disabled:opacity-50 cursor-pointer"
                >
                  Load Cached Groups
                </button>
                <button
                  type="button"
                  onClick={() => handleFetchGroups(true)}
                  disabled={!isConfigured || isLoadingGroups}
                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold text-[10px] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw size={11} className={isLoadingGroups ? 'animate-spin' : ''} />
                  <span>Sync & Load Groups</span>
                </button>
              </div>
            </div>

            {groupsError && <div className="text-[11px] text-amber-700 font-medium">{groupsError}</div>}

            {groups.length > 0 && (
              <div className="max-h-36 overflow-y-auto bg-white rounded-lg border border-slate-200 divide-y divide-slate-100">
                {groups.map((g) => (
                  <div key={g.id} className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 truncate">{g.name}</div>
                      <div className="font-mono text-[10px] text-slate-500 truncate">{g.id}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyGroupId(g.id)}
                      className="inline-flex items-center space-x-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] shrink-0 cursor-pointer"
                    >
                      {copiedGroupId === g.id ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                      <span>{copiedGroupId === g.id ? 'Copied' : 'Copy ID'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Logs */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-black text-[11px] uppercase tracking-wider text-slate-700">
                Recent WhatsApp Activity
              </span>
              <span className="text-[10px] font-bold text-slate-400">{logs.length} events</span>
            </div>
            {logs.length === 0 ? (
              <div className="p-4 text-center text-[11px] text-slate-400">
                No WhatsApp messages in this server session yet.
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto divide-y divide-slate-100">
                {logs.map((entry) => (
                  <div key={entry.id} className="px-3.5 py-2 flex items-start justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="flex items-center space-x-1.5">
                        <span
                          className={`inline-block w-1.5 h-1.5 rounded-full ${
                            entry.status === 'sent' ? 'bg-emerald-500' : 'bg-rose-500'
                          }`}
                        />
                        {entry.direction && (
                          <span className="px-1 py-0.5 rounded bg-slate-100 text-[9px] font-black uppercase text-slate-500">
                            {entry.direction}
                          </span>
                        )}
                        <span className="font-bold text-slate-800">{entry.targetSummary}</span>
                      </div>
                      <div className="text-slate-600 break-words mt-0.5">{entry.summary}</div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {formatTimeShort(entry.timestamp)}
                    </span>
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
