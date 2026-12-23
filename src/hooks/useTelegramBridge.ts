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

export interface TelegramActivityEntry {
  id: string;
  timestamp: string;
  direction: 'in' | 'out' | 'system';
  sender: string;
  chatId: string;
  summary: string;
}

export interface TelegramBridgeStatus {
  configured: boolean;
  allowedConfigured: boolean;
  allowedCount: number;
  defaultChatConfigured: boolean;
  botUsername: string | null;
  pollingStatus: string;
  lastPollError: string | null;
  bridgeAlive: boolean;
  activeBridgeUserEmail: string | null;
  activeBridgeLastSeenAt: string | null;
  pendingCount: number;
  logs: TelegramActivityEntry[];
}

export interface TelegramOrderMutationInput {
  targetOrderNumber: string;
  nextStatus?: string;
  nextLine?: string;
  completedQty?: number;
  fgEtaDate?: string;
  noteAppend?: string;
  senderName: string;
}

export interface TelegramOrderMutationResult {
  ok: boolean;
  summaryText: string;
  errorText?: string;
}

interface QueuedTelegramMessage {
  id: string;
  updateId: number;
  chatId: string;
  chatType: string;
  fromId: string;
  senderName: string;
  senderUsername?: string;
  text: string;
  receivedAt: string;
}

interface UseTelegramBridgeParams {
  enabledByRole: boolean;
  orders: ProductionOrder[];
  processes: string[];
  availableLines: string[];
  offDays: string[];
  ovtDays: string[];
  ovtConfigs: OvertimeConfigsMap;
  modelLeadTimes: ModelLeadTimesMap;
  modelCatalogue: ModelCatalogueItem[];
  dashboardRemarksMap: Record<string, string>;
  dailyConclusions: DailyConclusionsMap;
  onApplyTelegramOrderUpdate: (
    mutation: TelegramOrderMutationInput
  ) => TelegramOrderMutationResult;
  onToast?: (msg: string) => void;
}

const BRIDGE_ENABLED_STORAGE_KEY = 'isa_telegram_bridge_enabled_v1';
const AUTO_NOTIFY_STORAGE_KEY = 'isa_telegram_auto_notify_v1';

async function fetchWithFirebaseAuth(url: string, options: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Not signed in');
  }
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

export function useTelegramBridge(params: UseTelegramBridgeParams) {
  const {
    enabledByRole,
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
    onApplyTelegramOrderUpdate,
    onToast,
  } = params;

  const clientId = useMemo(
    () => `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    []
  );

  const [bridgeEnabled, setBridgeEnabledState] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(BRIDGE_ENABLED_STORAGE_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });

  const [autoNotifyOnStageChange, setAutoNotifyState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_NOTIFY_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [status, setStatus] = useState<TelegramBridgeStatus | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [isActiveBridgeTab, setIsActiveBridgeTab] = useState(false);
  const [activeBridgeHolderEmail, setActiveBridgeHolderEmail] = useState<string | null>(null);
  const [isSendingSummary, setIsSendingSummary] = useState(false);

  const setBridgeEnabled = useCallback((next: boolean) => {
    setBridgeEnabledState(next);
    try {
      localStorage.setItem(BRIDGE_ENABLED_STORAGE_KEY, String(next));
    } catch {}
  }, []);

  const setAutoNotifyOnStageChange = useCallback((next: boolean) => {
    setAutoNotifyState(next);
    try {
      localStorage.setItem(AUTO_NOTIFY_STORAGE_KEY, String(next));
    } catch {}
  }, []);

  // Keep latest board context in refs so polling callbacks never capture stale closures
  const latestCtxRef = useRef({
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
    onApplyTelegramOrderUpdate,
    onToast,
  });

  useEffect(() => {
    latestCtxRef.current = {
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
      onApplyTelegramOrderUpdate,
      onToast,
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
    onApplyTelegramOrderUpdate,
    onToast,
  ]);

  const processedMessageIdsRef = useRef<Set<string>>(new Set());
  const isHandlingQueueRef = useRef(false);

  const refreshStatus = useCallback(async () => {
    if (!enabledByRole || !auth.currentUser) return;
    setIsLoadingStatus(true);
    try {
      const resp = await fetchWithFirebaseAuth('/api/telegram/status', { method: 'GET' });
      if (resp.ok) {
        const data = (await resp.json()) as TelegramBridgeStatus;
        setStatus(data);
      }
    } catch {
      // Ignore transient network errors during background status checks
    } finally {
      setIsLoadingStatus(false);
    }
  }, [enabledByRole]);

  const handleIncomingMessage = useCallback(async (msg: QueuedTelegramMessage) => {
    if (processedMessageIdsRef.current.has(msg.id)) return;
    processedMessageIdsRef.current.add(msg.id);
    if (processedMessageIdsRef.current.size > 300) {
      const first = processedMessageIdsRef.current.values().next().value;
      if (first) processedMessageIdsRef.current.delete(first);
    }

    const ctx = latestCtxRef.current;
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

    let replyText = 'Sorry, could not process your request right now.';

    try {
      const interpretResp = await fetchWithFirebaseAuth('/api/telegram/interpret', {
        method: 'POST',
        body: JSON.stringify({
          text: msg.text,
          senderName: msg.senderName,
          snapshot,
          compactOrders,
          processes: ctx.processes,
          availableLines: ctx.availableLines,
        }),
      });

      if (!interpretResp.ok) {
        const errData = (await interpretResp.json().catch(() => ({}))) as { error?: string };
        replyText = `Unable to process command: ${errData.error || `HTTP ${interpretResp.status}`}`;
      } else {
        const parsed = (await interpretResp.json()) as {
          intent?: 'query' | 'update_order' | 'clarify' | 'help';
          replyText?: string;
          mutation?: {
            targetOrderNumber?: string;
            nextStatus?: string;
            nextLine?: string;
            completedQty?: number;
            fgEtaDate?: string;
            noteAppend?: string;
          };
        };

        if (parsed.intent === 'update_order' && parsed.mutation?.targetOrderNumber) {
          const mutRes = ctx.onApplyTelegramOrderUpdate({
            targetOrderNumber: parsed.mutation.targetOrderNumber,
            nextStatus: parsed.mutation.nextStatus,
            nextLine: parsed.mutation.nextLine,
            completedQty: parsed.mutation.completedQty,
            fgEtaDate: parsed.mutation.fgEtaDate,
            noteAppend: parsed.mutation.noteAppend,
            senderName: msg.senderName,
          });

          if (mutRes.ok) {
            replyText = `${mutRes.summaryText}\n(Updated via ${msg.senderName} in Telegram)`;
            ctx.onToast?.(`Telegram: ${mutRes.summaryText}`);
          } else {
            replyText = `Update could not be applied: ${mutRes.errorText || 'Order not found or invalid change.'}`;
          }
        } else {
          replyText = parsed.replyText || replyText;
        }
      }
    } catch (err: unknown) {
      replyText = `Bridge error: ${err instanceof Error ? err.message : String(err)}`;
    }

    await fetchWithFirebaseAuth('/api/telegram/reply', {
      method: 'POST',
      body: JSON.stringify({
        chatId: msg.chatId,
        text: replyText,
        recipientLabel: msg.senderName,
      }),
    }).catch(() => {});
  }, []);

  // Poll loop while signed in with write access and bridgeEnabled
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
        const resp = await fetchWithFirebaseAuth('/api/telegram/poll', {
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
            messages: QueuedTelegramMessage[];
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
            nextDelayMs = 3_000;
          }

          if (Array.isArray(data.messages) && data.messages.length > 0 && !isHandlingQueueRef.current) {
            isHandlingQueueRef.current = true;
            try {
              for (const msg of data.messages) {
                if (cancelled) break;
                await handleIncomingMessage(msg);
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
        void fetchWithFirebaseAuth('/api/telegram/poll', {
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
        void fetchWithFirebaseAuth('/api/telegram/poll', {
          method: 'POST',
          keepalive: true,
          body: JSON.stringify({ clientId, active: false }),
        }).catch(() => {});
      }
    };
  }, [enabledByRole, bridgeEnabled, clientId, handleIncomingMessage, refreshStatus]);

  const sendDailySummaryToTelegram = useCallback(
    async (customChatId?: string): Promise<{ ok: boolean; error?: string }> => {
      const ctx = latestCtxRef.current;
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
        `Farrasi Production Summary (${snap.date})`,
        `Status: ${snap.dayStatus}`,
        `Month (${snap.monthId}): ${snap.completedPcs.toLocaleString()}/${snap.activePcs.toLocaleString()} pcs (${snap.completionPctPcs}%)`,
        `WIP -> Cutting: ${snap.cuttingLots} PO (${snap.cuttingPcs.toLocaleString()} pcs) | Sewing: ${snap.sewingLots} PO (${snap.sewingPcs.toLocaleString()} pcs)`,
        `Overdue: ${snap.overdueCount} PO (${snap.overduePcs.toLocaleString()} pcs) | Due Today/Tmrw: ${snap.dueTodayOrTomorrowCount} PO`,
        '',
        'By Line:',
        ...(lineLines.length > 0 ? lineLines : ['• No active lines']),
      ].join('\n');

      setIsSendingSummary(true);
      try {
        const resp = await fetchWithFirebaseAuth('/api/telegram/notify', {
          method: 'POST',
          body: JSON.stringify({
            text,
            ...(customChatId ? { chatId: customChatId } : {}),
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!resp.ok || !data.ok) {
          return { ok: false, error: data.error || `HTTP ${resp.status}` };
        }
        await refreshStatus();
        return { ok: true };
      } catch (err: unknown) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      } finally {
        setIsSendingSummary(false);
      }
    },
    [refreshStatus]
  );

  const notifyOrderStageChange = useCallback(
    async (orderNumber: string, fromStatus: string, toStatus: string, line?: string) => {
      if (!enabledByRole || !autoNotifyOnStageChange || !status?.configured) return;
      const lineLabel = line ? ` (${line})` : '';
      const text = `Stage Update: ${orderNumber}${lineLabel}\n${fromStatus} -> ${toStatus}`;
      await fetchWithFirebaseAuth('/api/telegram/notify', {
        method: 'POST',
        body: JSON.stringify({ text }),
      }).catch(() => {});
    },
    [enabledByRole, autoNotifyOnStageChange, status?.configured]
  );

  return {
    status,
    isLoadingStatus,
    refreshStatus,
    bridgeEnabled,
    setBridgeEnabled,
    autoNotifyOnStageChange,
    setAutoNotifyOnStageChange,
    isActiveBridgeTab,
    activeBridgeHolderEmail,
    isSendingSummary,
    sendDailySummaryToTelegram,
    notifyOrderStageChange,
  };
}
