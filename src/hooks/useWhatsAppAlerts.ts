import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { auth } from '../firebase';
import {
  DailyConclusionsMap,
  ModelCatalogueItem,
  ModelLeadTimesMap,
  OvertimeConfigsMap,
  ProductionOrder,
} from '../types';
import {
  buildFactoryDailySnapshot,
  buildFgEtaBotSummary,
  buildPrioritizedCompactOrders,
} from '../utils/factoryConditionHelper';
import { formatLocalDate } from '../utils/dateHelper';
import { WhatsAppStatusData } from '../components/WhatsAppAlertsModal';

const WHATSAPP_BRIDGE_ENABLED_STORAGE_KEY = 'isa_whatsapp_bridge_enabled_v1';
const WHATSAPP_AUTO_NOTIFY_STORAGE_KEY = 'isa_whatsapp_auto_notify_v1';

interface QueuedWhatsAppMessage {
  id: string;
  replyTarget: string;
  inboxId?: string;
  isGroupChat: boolean;
  senderNumber: string;
  senderName: string;
  text: string;
  receivedAt: string;
}

interface UseWhatsAppAlertsParams {
  enabledByRole: boolean;
  orders: ProductionOrder[];
  processes: string[];
  availableLines?: string[];
  offDays: string[];
  ovtDays: string[];
  ovtConfigs: OvertimeConfigsMap;
  modelLeadTimes: ModelLeadTimesMap;
  modelCatalogue: ModelCatalogueItem[];
  dashboardRemarksMap: Record<string, string>;
  dailyConclusions: DailyConclusionsMap;
}

async function fetchWhatsAppAuth(url: string, options: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in');
  const token = await user.getIdToken();
  return fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
}

export function useWhatsAppAlerts(params: UseWhatsAppAlertsParams) {
  const {
    enabledByRole,
    orders,
    processes,
    availableLines = ['Line 1', 'Line 2', 'Line 3'],
    offDays,
    ovtDays,
    ovtConfigs,
    modelLeadTimes,
    modelCatalogue,
    dashboardRemarksMap,
    dailyConclusions,
  } = params;

  const clientId = useMemo(
    () => `wa-tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    []
  );

  const [status, setStatus] = useState<WhatsAppStatusData | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [isActiveBridgeTab, setIsActiveBridgeTab] = useState(false);
  const [activeBridgeHolderEmail, setActiveBridgeHolderEmail] = useState<string | null>(null);

  const [bridgeEnabled, setBridgeEnabledState] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(WHATSAPP_BRIDGE_ENABLED_STORAGE_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });

  const [autoNotifyOnStageChange, setAutoNotifyState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(WHATSAPP_AUTO_NOTIFY_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const setBridgeEnabled = useCallback((next: boolean) => {
    setBridgeEnabledState(next);
    try {
      localStorage.setItem(WHATSAPP_BRIDGE_ENABLED_STORAGE_KEY, String(next));
    } catch {}
  }, []);

  const setAutoNotifyOnStageChange = useCallback((next: boolean) => {
    setAutoNotifyState(next);
    try {
      localStorage.setItem(WHATSAPP_AUTO_NOTIFY_STORAGE_KEY, String(next));
    } catch {}
  }, []);

  const latestRef = useRef({
    orders,
    processes,
    availableLines,
    offDays,
    ovtDays,
    ovtConfigs,
    modelLeadTimes,
    modelCatalogue,
    dashboardRemarksMap,
    dailyConclusions,
  });

  useEffect(() => {
    latestRef.current = {
      orders,
      processes,
      availableLines,
      offDays,
      ovtDays,
      ovtConfigs,
      modelLeadTimes,
      modelCatalogue,
      dashboardRemarksMap,
      dailyConclusions,
    };
  }, [
    orders,
    processes,
    availableLines,
    offDays,
    ovtDays,
    ovtConfigs,
    modelLeadTimes,
    modelCatalogue,
    dashboardRemarksMap,
    dailyConclusions,
  ]);

  const processedIdsRef = useRef<Set<string>>(new Set());
  const isHandlingQueueRef = useRef(false);

  const refreshStatus = useCallback(async () => {
    if (!enabledByRole || !auth.currentUser) return;
    setIsLoadingStatus(true);
    try {
      const resp = await fetchWhatsAppAuth('/api/whatsapp/status', { method: 'GET' });
      if (resp.ok) {
        const data = (await resp.json()) as WhatsAppStatusData;
        setStatus(data);
      }
    } catch {
      // Ignore background refresh failures
    } finally {
      setIsLoadingStatus(false);
    }
  }, [enabledByRole]);

  const handleIncomingWhatsAppMessage = useCallback(async (msg: QueuedWhatsAppMessage) => {
    if (processedIdsRef.current.has(msg.id)) return;
    processedIdsRef.current.add(msg.id);
    if (processedIdsRef.current.size > 300) {
      const oldest = processedIdsRef.current.values().next().value;
      if (oldest) processedIdsRef.current.delete(oldest);
    }

    const ctx = latestRef.current;
    const todayStr = formatLocalDate(new Date());
    const monthId = todayStr.slice(0, 7);

    const etaConfig = {
      offDays: ctx.offDays,
      ovtDays: ctx.ovtDays,
      ovtConfigs: ctx.ovtConfigs,
      modelLeadTimes: ctx.modelLeadTimes,
      modelCatalogue: ctx.modelCatalogue,
      todayStr,
    };

    const baseSnapshot = buildFactoryDailySnapshot({
      orders: ctx.orders,
      processes: ctx.processes,
      offDays: ctx.offDays,
      ovtDays: ctx.ovtDays,
      ovtConfigs: ctx.ovtConfigs,
      modelLeadTimes: ctx.modelLeadTimes,
      modelCatalogue: ctx.modelCatalogue,
      dashboardRemarksMap: ctx.dashboardRemarksMap,
      dailyConclusions: ctx.dailyConclusions,
      targetDateStr: todayStr,
    });

    const fgEtaSummary = buildFgEtaBotSummary(ctx.orders, etaConfig);
    const snapshot = { ...baseSnapshot, fgEtaSummary };

    const compactOrders = buildPrioritizedCompactOrders(
      ctx.orders,
      msg.text,
      monthId,
      ctx.dashboardRemarksMap,
      etaConfig
    );

    let replyText = 'Sorry, could not process your WhatsApp query right now.';

    try {
      const resp = await fetchWhatsAppAuth('/api/whatsapp/interpret', {
        method: 'POST',
        body: JSON.stringify({
          text: msg.text,
          senderName: msg.senderName,
          isGroupChat: msg.isGroupChat,
          snapshot,
          compactOrders,
          processes: ctx.processes,
          availableLines: ctx.availableLines,
        }),
      });

      if (!resp.ok) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        replyText = errData.error || `Unable to process query (HTTP ${resp.status}).`;
      } else {
        const parsed = (await resp.json()) as {
          replyText?: string;
          skipReply?: boolean;
        };
        if (parsed.skipReply) {
          return;
        }
        replyText = parsed.replyText || replyText;
      }
    } catch (err: unknown) {
      replyText = `Error checking schedule: ${err instanceof Error ? err.message : String(err)}`;
    }

    await fetchWhatsAppAuth('/api/whatsapp/reply', {
      method: 'POST',
      body: JSON.stringify({
        target: msg.replyTarget,
        ...(msg.inboxId ? { inboxId: msg.inboxId } : {}),
        text: replyText,
      }),
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!enabledByRole || !auth.currentUser) {
      setIsActiveBridgeTab(false);
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let isPollInFlight = false;

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        void runPoll();
      }, delayMs);
    };

    const runPoll = async () => {
      if (cancelled || isPollInFlight) return;
      isPollInFlight = true;
      let nextDelayMs = 4000;

      try {
        const resp = await fetchWhatsAppAuth('/api/whatsapp/poll', {
          method: 'POST',
          body: JSON.stringify({
            clientId,
            active: bridgeEnabled,
          }),
        });

        if (resp.ok && !cancelled) {
          const data = (await resp.json()) as {
            configured: boolean;
            isActiveBridgeTab: boolean;
            activeBridgeUserEmail?: string | null;
            messages: QueuedWhatsAppMessage[];
          };

          setIsActiveBridgeTab(Boolean(data.isActiveBridgeTab));
          setActiveBridgeHolderEmail(data.activeBridgeUserEmail || null);

          if (!data.configured) {
            nextDelayMs = 20_000;
          } else if (!bridgeEnabled) {
            nextDelayMs = 15_000;
          } else if (!data.isActiveBridgeTab) {
            nextDelayMs = 6_000;
          } else {
            nextDelayMs = 2_500;
          }

          if (Array.isArray(data.messages) && data.messages.length > 0 && !isHandlingQueueRef.current) {
            isHandlingQueueRef.current = true;
            try {
              for (const msg of data.messages) {
                if (cancelled) break;
                await handleIncomingWhatsAppMessage(msg);
              }
              await refreshStatus();
            } finally {
              isHandlingQueueRef.current = false;
            }
          }
        }
      } catch {
        nextDelayMs = 10_000;
      } finally {
        isPollInFlight = false;
      }

      scheduleNext(nextDelayMs);
    };

    const handleWakeUp = () => {
      if (!cancelled && document.visibilityState === 'visible') {
        void runPoll();
      }
    };

    const handlePageHide = () => {
      if (auth.currentUser) {
        void fetchWhatsAppAuth('/api/whatsapp/poll', {
          method: 'POST',
          keepalive: true,
          body: JSON.stringify({ clientId, active: false }),
        }).catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', handleWakeUp);
    window.addEventListener('focus', handleWakeUp);
    window.addEventListener('pagehide', handlePageHide);

    void refreshStatus();
    void runPoll();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleWakeUp);
      window.removeEventListener('focus', handleWakeUp);
      window.removeEventListener('pagehide', handlePageHide);
      if (auth.currentUser) {
        void fetchWhatsAppAuth('/api/whatsapp/poll', {
          method: 'POST',
          keepalive: true,
          body: JSON.stringify({ clientId, active: false }),
        }).catch(() => {});
      }
    };
  }, [enabledByRole, bridgeEnabled, clientId, handleIncomingWhatsAppMessage, refreshStatus]);

  const sendMessage = useCallback(
    async (text: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const resp = await fetchWhatsAppAuth('/api/whatsapp/notify', {
          method: 'POST',
          body: JSON.stringify({ text }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!resp.ok || !data.ok) {
          await refreshStatus();
          return { ok: false, error: data.error || `HTTP ${resp.status}` };
        }
        await refreshStatus();
        return { ok: true };
      } catch (err: unknown) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    [refreshStatus]
  );

  const sendDailySummary = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const ctx = latestRef.current;
    const todayStr = formatLocalDate(new Date());
    const snap = buildFactoryDailySnapshot({
      orders: ctx.orders,
      processes: ctx.processes,
      offDays: ctx.offDays,
      ovtDays: ctx.ovtDays,
      ovtConfigs: ctx.ovtConfigs,
      modelLeadTimes: ctx.modelLeadTimes,
      modelCatalogue: ctx.modelCatalogue,
      dashboardRemarksMap: ctx.dashboardRemarksMap,
      dailyConclusions: ctx.dailyConclusions,
      targetDateStr: todayStr,
    });

    const lineLines = snap.lineSummary.map(
      (l) =>
        `• ${l.line}: ${l.completedPcs.toLocaleString()}/${l.pcs.toLocaleString()} pcs (${l.lots} PO${
          l.overdueCount > 0 ? `, ${l.overdueCount} overdue` : ''
        })`
    );

    const text = [
      `*Farrasi Production Summary (${snap.date})*`,
      `Status: ${snap.dayStatus}`,
      `Month (${snap.monthId}): ${snap.completedPcs.toLocaleString()}/${snap.activePcs.toLocaleString()} pcs (${snap.completionPctPcs}%)`,
      `WIP: Cutting ${snap.cuttingLots} PO (${snap.cuttingPcs.toLocaleString()} pcs) | Sewing ${snap.sewingLots} PO (${snap.sewingPcs.toLocaleString()} pcs)`,
      `Overdue: ${snap.overdueCount} PO (${snap.overduePcs.toLocaleString()} pcs) | Due Today/Tmrw: ${snap.dueTodayOrTomorrowCount} PO`,
      '',
      '*By Line:*',
      ...(lineLines.length > 0 ? lineLines : ['• No active lines']),
    ].join('\n');

    return sendMessage(text);
  }, [sendMessage]);

  const sendOverdueAlert = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const ctx = latestRef.current;
    const todayStr = formatLocalDate(new Date());
    const snap = buildFactoryDailySnapshot({
      orders: ctx.orders,
      processes: ctx.processes,
      offDays: ctx.offDays,
      ovtDays: ctx.ovtDays,
      ovtConfigs: ctx.ovtConfigs,
      modelLeadTimes: ctx.modelLeadTimes,
      modelCatalogue: ctx.modelCatalogue,
      dashboardRemarksMap: ctx.dashboardRemarksMap,
      dailyConclusions: ctx.dailyConclusions,
      targetDateStr: todayStr,
    });

    const overdueLines = snap.urgentOverduePOs.map(
      (o) =>
        `• ${o.orderNumber} (${o.styleCode} · ${o.line} · ${o.status}) — ${o.qty} pcs · Target ${o.targetDate} (${o.workingDaysLate}d late)`
    );
    const dueSoonLines = snap.dueTodayOrTomorrowPOs.map(
      (o) => `• ${o.orderNumber} (${o.styleCode} · ${o.line} · ${o.status}) — ${o.qty} pcs · Target ${o.targetDate}`
    );

    const text = [
      `*Overdue & Urgent Report (${snap.date})*`,
      `Total Overdue: ${snap.overdueCount} PO (${snap.overduePcs.toLocaleString()} pcs)`,
      ...(overdueLines.length > 0 ? ['', '*Top Overdue POs:*', ...overdueLines] : ['', 'No overdue POs right now!']),
      ...(dueSoonLines.length > 0 ? ['', '*Due Today / Tomorrow:*', ...dueSoonLines] : []),
    ].join('\n');

    return sendMessage(text);
  }, [sendMessage]);

  const notifyOrderStageChange = useCallback(
    async (orderNumber: string, fromStatus: string, toStatus: string, line?: string) => {
      if (!enabledByRole || !autoNotifyOnStageChange || !status?.configured || !status?.targetConfigured) return;
      const lineLabel = line ? ` (${line})` : '';
      const text = `*Stage Update:* ${orderNumber}${lineLabel}\n${fromStatus} → ${toStatus}`;
      await fetchWhatsAppAuth('/api/whatsapp/notify', {
        method: 'POST',
        body: JSON.stringify({ text }),
      }).catch(() => {});
    },
    [enabledByRole, autoNotifyOnStageChange, status?.configured, status?.targetConfigured]
  );

  return {
    status,
    isLoadingStatus,
    refreshStatus,
    bridgeEnabled,
    setBridgeEnabled,
    isActiveBridgeTab,
    activeBridgeHolderEmail,
    autoNotifyOnStageChange,
    setAutoNotifyOnStageChange,
    sendDailySummary,
    sendOverdueAlert,
    sendCustomMessage: sendMessage,
    notifyOrderStageChange,
  };
}
