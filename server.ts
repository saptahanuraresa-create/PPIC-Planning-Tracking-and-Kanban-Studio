import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    return typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

function getAdminAuthInstance() {
  if (!FIREBASE_PROJECT_ID || FIREBASE_PROJECT_ID === 'remixed-project-id') {
    throw new Error('Firebase projectId is not configured.');
  }
  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId: FIREBASE_PROJECT_ID });
  return getAuth(app);
}

interface AuthenticatedRequest extends Request {
  firebaseUid?: string;
  firebaseEmail?: string;
}

async function requireFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in again.' });
      return;
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication token.' });
      return;
    }
    const decoded = await getAdminAuthInstance().verifyIdToken(idToken);
    req.firebaseUid = decoded.uid;
    req.firebaseEmail = decoded.email;
    next();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[Auth] Failed to verify Firebase ID token:', message);
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

// ==========================================
// Telegram 2-Way Browser-Bridged Worker & State
// ==========================================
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
  expiresAtMs: number;
}

interface TelegramActivityEntry {
  id: string;
  timestamp: string;
  direction: 'in' | 'out' | 'system';
  sender: string;
  chatId: string;
  summary: string;
}

const TELEGRAM_BRIDGE_LEASE_MS = 120_000;
const TELEGRAM_MESSAGE_TTL_MS = 10 * 60_000;

let telegramBotUsername: string | null = null;
let telegramBotId: string | null = null;
let telegramPollingStarted = false;
let telegramPollingStatus = 'idle';
let telegramLastPollError: string | null = null;
let telegramOffset = 0;

let activeBridgeClientId: string | null = null;
let activeBridgeUserEmail: string | null = null;
let activeBridgeLastSeenMs = 0;

const pendingTelegramMessages: QueuedTelegramMessage[] = [];
const authorizedRecentChatIds = new Set<string>();
const telegramActivityLogs: TelegramActivityEntry[] = [];

function pushTelegramLog(entry: Omit<TelegramActivityEntry, 'id' | 'timestamp'>) {
  telegramActivityLogs.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (telegramActivityLogs.length > 30) {
    telegramActivityLogs.length = 30;
  }
}

function getTelegramToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN || '').trim();
}

function getAllowedTelegramIds(): Set<string> {
  const raw = process.env.TELEGRAM_ALLOWED_USER_IDS || '';
  return new Set(
    raw
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter((s) => /^-?\d+$/.test(s))
  );
}

function getDefaultTelegramChatId(): string {
  const raw = (process.env.TELEGRAM_DEFAULT_CHAT_ID || '').trim();
  if (/^-?\d+$/.test(raw)) return raw;
  const allowed = Array.from(getAllowedTelegramIds());
  return allowed[0] || '';
}

function isBridgeAlive(nowMs = Date.now()): boolean {
  return Boolean(activeBridgeClientId) && nowMs - activeBridgeLastSeenMs <= TELEGRAM_BRIDGE_LEASE_MS;
}

async function sendTelegramApiMessage(chatId: string, text: string): Promise<{ ok: boolean; error?: string }> {
  const token = getTelegramToken();
  if (!token) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN is not configured in Secrets.' };
  }
  const safeText = String(text || '').trim().slice(0, 3900);
  if (!safeText) {
    return { ok: false, error: 'Cannot send an empty Telegram message.' };
  }

  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: safeText,
      }),
    });
    const data = (await resp.json()) as { ok?: boolean; description?: string };
    if (!resp.ok || !data.ok) {
      return { ok: false, error: data.description || `Telegram API returned HTTP ${resp.status}` };
    }
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function initializeAndPollTelegram(): Promise<void> {
  if (telegramPollingStarted) return;
  const token = getTelegramToken();
  if (!token) {
    telegramPollingStatus = 'unconfigured';
    return;
  }

  telegramPollingStarted = true;
  telegramPollingStatus = 'connecting';

  try {
    const meResp = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const meData = (await meResp.json()) as { ok?: boolean; result?: { id?: number; username?: string } };
    if (meResp.ok && meData.ok && meData.result) {
      telegramBotUsername = meData.result.username || null;
      telegramBotId = meData.result.id ? String(meData.result.id) : null;
      telegramLastPollError = null;
      // Clear any previous webhook so long polling works cleanly
      await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ drop_pending_updates: false }),
      }).catch(() => {});
      pushTelegramLog({
        direction: 'system',
        sender: 'Bot',
        chatId: '-',
        summary: `Connected to @${telegramBotUsername || 'telegram_bot'} (Polling ready).`,
      });
    } else {
      telegramLastPollError = 'Invalid TELEGRAM_BOT_TOKEN or unable to reach Telegram API.';
      telegramPollingStatus = 'error';
    }
  } catch (err: unknown) {
    telegramLastPollError = err instanceof Error ? err.message : String(err);
    telegramPollingStatus = 'error';
  }

  const pollLoop = async () => {
    while (true) {
      const activeToken = getTelegramToken();
      if (!activeToken) {
        telegramPollingStatus = 'unconfigured';
        await new Promise((r) => setTimeout(r, 10_000));
        continue;
      }

      // Only poll Telegram getUpdates while a signed-in Editor/Admin browser tab holds an active lease on THIS server.
      // This prevents an idle preview server from stealing Telegram updates meant for the published Shared App URL.
      if (!isBridgeAlive()) {
        telegramPollingStatus = 'waiting_for_browser';
        await new Promise((r) => setTimeout(r, 2_500));
        continue;
      }

      try {
        telegramPollingStatus = 'polling';
        const url = `https://api.telegram.org/bot${activeToken}/getUpdates?timeout=20&offset=${telegramOffset}&allowed_updates=${encodeURIComponent(
          JSON.stringify(['message'])
        )}`;
        const resp = await fetch(url, { method: 'GET' });
        const payload = (await resp.json()) as {
          ok?: boolean;
          description?: string;
          result?: Array<{
            update_id: number;
            message?: {
              message_id: number;
              text?: string;
              chat?: { id: number; type?: string; title?: string };
              from?: { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string };
              reply_to_message?: { from?: { id?: number } };
            };
          }>;
        };

        if (!resp.ok || !payload.ok) {
          telegramLastPollError = payload.description || `HTTP ${resp.status}`;
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }

        telegramLastPollError = null;
        const updates = Array.isArray(payload.result) ? payload.result : [];
        const allowedIds = getAllowedTelegramIds();
        const nowMs = Date.now();

        // Prune expired queued messages
        for (let i = pendingTelegramMessages.length - 1; i >= 0; i--) {
          if (pendingTelegramMessages[i].expiresAtMs <= nowMs) {
            pendingTelegramMessages.splice(i, 1);
          }
        }

        for (const upd of updates) {
          if (typeof upd.update_id === 'number' && upd.update_id >= telegramOffset) {
            telegramOffset = upd.update_id + 1;
          }
          const msg = upd.message;
          if (!msg || !msg.chat || typeof msg.text !== 'string') continue;
          if (msg.from?.is_bot) continue;

          const rawText = msg.text.trim();
          if (!rawText) continue;

          const chatId = String(msg.chat.id);
          const chatType = String(msg.chat.type || 'private');
          const fromId = msg.from?.id ? String(msg.from.id) : '';
          const senderName =
            [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim() ||
            msg.from?.username ||
            `User ${fromId || 'Unknown'}`;

          // Only read and process messages starting with "/" so casual chatter is ignored
          if (!rawText.startsWith('/')) {
            continue;
          }

          const isAuthorized = allowedIds.size > 0 && (allowedIds.has(fromId) || allowedIds.has(chatId));
          if (!isAuthorized) {
            pushTelegramLog({
              direction: 'system',
              sender: senderName,
              chatId,
              summary: `Blocked unauthorized message from User ID ${fromId || '-'} (Chat ${chatId}).`,
            });
            await sendTelegramApiMessage(
              chatId,
              allowedIds.size === 0
                ? `Access is not configured yet.\nYour Telegram User ID: ${fromId}\nThis Chat ID: ${chatId}\n\nAsk an admin to add this ID to TELEGRAM_ALLOWED_USER_IDS in Settings -> Secrets.`
                : `Unauthorized access.\nYour Telegram User ID (${fromId}) / Chat ID (${chatId}) is not in the allowed list.`
            );
            continue;
          }

          authorizedRecentChatIds.add(chatId);

          // If no authorized editor/admin browser tab is currently connected, notify immediately
          if (!isBridgeAlive()) {
            pushTelegramLog({
              direction: 'in',
              sender: senderName,
              chatId,
              summary: `"${rawText.slice(0, 60)}" (Bridge offline - notified user)`,
            });
            await sendTelegramApiMessage(
              chatId,
              'App bridge is currently offline (no signed-in Editor/Admin browser tab is open).\nPlease open the Farrasi Schedule web app on an office computer and keep it open for 2-way Telegram updates.'
            );
            continue;
          }

          const cleanedText =
            telegramBotUsername
              ? rawText.replace(new RegExp(`@${telegramBotUsername}\\b`, 'gi'), '').trim()
              : rawText;

          if (pendingTelegramMessages.length >= 100) {
            pendingTelegramMessages.shift();
          }

          pendingTelegramMessages.push({
            id: `tg-${upd.update_id}-${msg.message_id}`,
            updateId: upd.update_id,
            chatId,
            chatType,
            fromId,
            senderName,
            senderUsername: msg.from?.username,
            text: cleanedText || rawText,
            receivedAt: new Date().toISOString(),
            expiresAtMs: Date.now() + TELEGRAM_MESSAGE_TTL_MS,
          });

          pushTelegramLog({
            direction: 'in',
            sender: senderName,
            chatId,
            summary: (cleanedText || rawText).slice(0, 90),
          });
        }
      } catch (err: unknown) {
        telegramLastPollError = err instanceof Error ? err.message : String(err);
        await new Promise((r) => setTimeout(r, 4000));
      }
    }
  };

  void pollLoop();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment variables.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateWithRetry(fn: () => Promise<string>, maxRetries = 2): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('503') ||
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('UNAVAILABLE') ||
        msg.toLowerCase().includes('fetch failed');
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 800 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.post('/api/conclusion/daily', async (req: Request, res: Response) => {
    try {
      const { snapshot, langMode = 'en', boardName = 'Main Production Board' } = req.body || {};

      if (!snapshot || typeof snapshot !== 'object' || !snapshot.date) {
        res.status(400).json({ error: 'Missing required daily factory condition snapshot.' });
        return;
      }

      const ai = getGeminiClient();
      const targetLanguage = langMode === 'id' ? 'Bahasa Indonesia' : 'English';

      const systemInstruction = [
        `You are a senior garment factory Operations & PPIC Analyst preparing the daily executive "Conclusion" briefing for "${boardName}".`,
        `Write ALL text fields in ${targetLanguage}.`,
        'Strictly ground every statement, PO number, line name, style, date, and piece count in the provided verified snapshot JSON. NEVER invent POs, numbers, or metrics not present in the snapshot.',
        'Important metric semantics:',
        '- cuttingLots/cuttingPcs and sewingLots/sewingPcs ONLY represent current-month (monthId) open WIP orders. Any orders in futureScheduledLots belong to upcoming months not yet due and MUST NOT be described as a current Cutting bottleneck.',
        '- Use workday pacing metrics (actualDailyPacePcs vs requiredDailyPacePcs, and completionPctPcs vs expectedPctByWorkdays / paceDeltaPct) to judge whether monthly FG output is ahead or behind schedule.',
        '- If previousDayComparison is present, briefly note meaningful progress or regression since previousDate (e.g., completed pcs gained, overdue lots up/down, WIP shift).',
        '- Use monthlyLoadBreakdown if relevant to mention upcoming month backlog volume concisely.',
        '- NEVER print internal JSON property names (e.g., cuttingLots, actualDailyPacePcs, previousDayComparison, monthlyLoadBreakdown) in your text — write natural operations language.',
        'Keep the report ultra-concise, factual, and immediately actionable for floor supervisors and factory management:',
        '- overallStatus: "Healthy" (on-track, minimal overdue/bottleneck risk), "Watch" (manageable delays, line imbalance, or near-due bottlenecks requiring attention), or "Critical" (multiple overdue orders, severe line/stage bottleneck, or high volume at immediate risk).',
        '- headline: 1 crisp sentence (max 24 words) capturing today\'s overall factory condition.',
        '- conciseReport: 3 to 4 crisp, newline-separated bullet lines using bold topic labels (e.g. `- **FG & Pacing:** ...\\n- **Day-over-Day:** ...\\n- **Line & WIP:** ...\\n- **Immediate Risk:** ...`) — NEVER output a single dense wall-of-text paragraph, and keep each line scannable and under 24 words.',
        '- keyHighlights: 3 to 4 concise bullet points covering throughput/FG pace vs required daily rate, line balance, stage bottlenecks (Cutting -> Sewing -> FG), and special process/due-date pressure. Each label should be 2-4 words; each detail 1 short sentence.',
        '- immediateActions: 2 to 3 concrete shop-floor actions for today\'s shift, naming a clear owner ("PPIC", "Cutting", "Sewing", "Line 1", "Line 2", "Line 3", "QC / FG") and exact PO numbers in poRefs (if applicable, else empty array).'
      ].join('\n');

      const promptContents = [
        `Analyze today's factory condition snapshot (${String(snapshot.date)}) and generate today's concise Conclusion report:`,
        JSON.stringify(snapshot, null, 2)
      ].join('\n\n');

      const rawText = await generateWithRetry(async () => {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: promptContents,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                overallStatus: {
                  type: Type.STRING,
                  enum: ['Healthy', 'Watch', 'Critical'],
                  description: 'Overall factory condition status for today.',
                },
                headline: {
                  type: Type.STRING,
                  description: 'One concise headline sentence summarizing factory condition.',
                },
                conciseReport: {
                  type: Type.STRING,
                  description: '3 to 4 concise newline-separated bullet points with bold topic labels summarizing progress, line balance, WIP bottleneck, and schedule risks.',
                },
                keyHighlights: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      detail: { type: Type.STRING },
                      severity: { type: Type.STRING, enum: ['good', 'warn', 'risk'] },
                    },
                    required: ['label', 'detail', 'severity'],
                  },
                },
                immediateActions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      action: { type: Type.STRING },
                      owner: { type: Type.STRING },
                      poRefs: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: ['action', 'owner', 'poRefs'],
                  },
                },
              },
              required: ['overallStatus', 'headline', 'conciseReport', 'keyHighlights', 'immediateActions'],
            },
          },
        });
        return (response.text ?? '').trim();
      });

      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        report: parsed,
        generatedAt: new Date().toISOString(),
        model: 'gemini-4-hydrogen',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[/api/conclusion/daily] Error:', message);

      if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') || message.includes('GEMINI_API_KEY is not configured')) {
        res.status(400).json({
          error: 'Gemini API key is missing or invalid. Please check your key in Settings > Secrets.',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
        });
        return;
      }
      res.status(500).json({
        error: `Failed to generate daily AI conclusion: ${message}`,
      });
    }
  });

  app.post('/api/conclusion/chat', async (req: Request, res: Response) => {
    try {
      const {
        message,
        history = [],
        snapshot,
        selectedReport = null,
        compactOrders = [],
        langMode = 'en',
        boardName = 'Main Production Board',
        speedMode = 'balanced',
      } = req.body || {};

      const trimmedMessage = typeof message === 'string' ? message.trim() : '';
      if (!trimmedMessage) {
        res.status(400).json({ error: 'Chat message cannot be empty.' });
        return;
      }

      const ai = getGeminiClient();
      const selectedModel = speedMode === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
      const targetLanguage = langMode === 'id' ? 'Bahasa Indonesia' : 'English';

      // Normalize conversation history: Gemini chats.create requires alternating roles starting with 'user'
      const rawHistory: Array<{ role: 'user' | 'model'; text: string }> = Array.isArray(history)
        ? history
            .filter(
              (m: unknown): m is { role: 'user' | 'model'; text: string } =>
                Boolean(m) &&
                typeof m === 'object' &&
                ((m as { role?: string }).role === 'user' || (m as { role?: string }).role === 'model') &&
                typeof (m as { text?: unknown }).text === 'string' &&
                (m as { text: string }).text.trim().length > 0
            )
            .slice(-20)
        : [];

      const normalizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
      for (const turn of rawHistory) {
        if (normalizedHistory.length === 0 && turn.role !== 'user') {
          continue;
        }
        const prev = normalizedHistory[normalizedHistory.length - 1];
        if (prev && prev.role === turn.role) {
          prev.parts[0].text += `\n\n${turn.text.trim()}`;
        } else {
          normalizedHistory.push({
            role: turn.role,
            parts: [{ text: turn.text.trim() }],
          });
        }
      }
      // Ensure history ends on 'model' before calling sendMessageStream with the new 'user' turn
      if (normalizedHistory.length > 0 && normalizedHistory[normalizedHistory.length - 1].role === 'user') {
        normalizedHistory.pop();
      }

      const systemInstruction = [
        `You are the ISA Garment Factory AI Operations & PPIC Advisor embedded inside the Daily Conclusion module for "${boardName}".`,
        `Reply primarily in ${targetLanguage} (or match the user's message language naturally if they ask in Indonesian or English).`,
        'Your role: help factory management and PPIC supervisors investigate production risks, overdue POs, Cutting/Sewing bottlenecks, Line 1, Line 2 & Line 3 workload balance, daily pacing vs target, future-month backlog, special processes (Bordir, Payet, 50%), and daily shift priorities.',
        'Strict grounding & formatting rules:',
        '- Answer ONLY from the live snapshot, daily conclusion report, and PO list provided below. Never invent PO numbers, quantities, dates, or customer names.',
        '- cuttingLots/cuttingPcs and sewingLots/sewingPcs ONLY represent current-month (monthId) open WIP orders; futureScheduledLots belong to upcoming months.',
        '- Use `monthlyLoadBreakdown` in the snapshot for exact total lots/pcs and stage counts per month (including future months beyond the 120-order detail index). If individual future-month POs are truncated from the 120-order detail list, state the exact monthly totals from `monthlyLoadBreakdown` clearly.',
        '- Use `actualDailyPacePcs`, `requiredDailyPacePcs`, `expectedPctByWorkdays`, `paceDeltaPct`, and `previousDayComparison` to answer questions about daily run-rate, target pacing, or day-over-day progress.',
        '- NEVER output internal JSON field names such as doneQty, fgEta, cuttingLots, sewingLots, futureScheduledLots, monthlyLoadBreakdown, previousDayComparison, actualDailyPacePcs, requiredDailyPacePcs, or paceDeltaPct. Use natural factory wording like "selesai 275 / 282 pcs", "275/282 pcs done", "Target 2026-12-01", "Line 1", "pace 650 pcs/hari".',
        '- Keep replies clean, scannable, and compact for a side panel: start with a 1-2 line summary, group POs under short bold headings, and put each PO on a single concise bullet (e.g., `- **SARA1211** (SARA · Line 2 · Farrasi) — 275/282 pcs · Target 2026-12-01`).',
        '',
        '=== LIVE FACTORY SNAPSHOT ===',
        JSON.stringify(snapshot || {}, null, 2),
        selectedReport
          ? `\n=== SELECTED DAILY CONCLUSION REPORT (${String(selectedReport.date || '')}) ===\n${JSON.stringify(
              {
                date: selectedReport.date,
                overallStatus: selectedReport.overallStatus,
                headline: selectedReport.headline,
                conciseReport: selectedReport.conciseReport,
                keyHighlights: selectedReport.keyHighlights,
                immediateActions: selectedReport.immediateActions,
              },
              null,
              2
            )}`
          : '',
        Array.isArray(compactOrders) && compactOrders.length > 0
          ? `\n=== LIVE PO INDEX (up to 120 prioritized orders) ===\n${JSON.stringify(compactOrders)}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const chat = ai.chats.create({
        model: selectedModel,
        history: normalizedHistory,
        config: {
          systemInstruction,
        },
      });

      const streamResult = await chat.sendMessageStream({
        message: trimmedMessage,
      });

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      res.write(`data: ${JSON.stringify({ meta: { model: selectedModel } })}\n\n`);

      let clientClosed = false;
      req.on('close', () => {
        clientClosed = true;
      });

      for await (const chunk of streamResult) {
        if (clientClosed) break;
        const text = chunk.text;
        if (text) {
          res.write(`data: ${JSON.stringify({ text })}\n\n`);
        }
      }

      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[/api/conclusion/chat] Error:', message);

      let friendly = `Chat request failed: ${message}`;
      let status = 500;
      if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') || message.includes('GEMINI_API_KEY is not configured')) {
        status = 400;
        friendly = 'Gemini API key is missing or invalid. Please check your key in Settings > Secrets.';
      } else if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        status = 429;
        friendly = 'Gemini API rate limit or quota reached. Please wait a moment and try again.';
      }

      if (!res.headersSent) {
        res.status(status).json({ error: friendly });
      } else {
        res.write(`data: ${JSON.stringify({ error: friendly })}\n\n`);
        res.end();
      }
    }
  });

  // ==========================================
  // Telegram 2-Way Browser-Bridged Routes
  // ==========================================
  app.get('/api/telegram/status', requireFirebaseAuth, (_req: AuthenticatedRequest, res: Response) => {
    const tokenConfigured = Boolean(getTelegramToken());
    const allowedIds = getAllowedTelegramIds();
    const defaultChatId = getDefaultTelegramChatId();
    res.json({
      configured: tokenConfigured,
      allowedConfigured: allowedIds.size > 0,
      allowedCount: allowedIds.size,
      defaultChatConfigured: Boolean(defaultChatId),
      botUsername: telegramBotUsername,
      pollingStatus: telegramPollingStatus,
      lastPollError: telegramLastPollError,
      bridgeAlive: isBridgeAlive(),
      activeBridgeUserEmail: isBridgeAlive() ? activeBridgeUserEmail : null,
      activeBridgeLastSeenAt: activeBridgeLastSeenMs > 0 ? new Date(activeBridgeLastSeenMs).toISOString() : null,
      pendingCount: pendingTelegramMessages.length,
      logs: telegramActivityLogs,
    });
  });

  app.post('/api/telegram/poll', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const { clientId, active = true } = (req.body || {}) as { clientId?: unknown; active?: unknown };
    const safeClientId = typeof clientId === 'string' ? clientId.trim().slice(0, 80) : '';
    if (!safeClientId) {
      res.status(400).json({ error: 'Missing clientId for Telegram bridge poll.' });
      return;
    }

    const nowMs = Date.now();
    const tokenConfigured = Boolean(getTelegramToken());

    if (!active) {
      if (activeBridgeClientId === safeClientId) {
        activeBridgeClientId = null;
        activeBridgeUserEmail = null;
        activeBridgeLastSeenMs = 0;
      }
      res.json({
        configured: tokenConfigured,
        isActiveBridgeTab: false,
        botUsername: telegramBotUsername,
        messages: [],
      });
      return;
    }

    const leaseExpired = !activeBridgeClientId || nowMs - activeBridgeLastSeenMs > TELEGRAM_BRIDGE_LEASE_MS;
    if (leaseExpired || activeBridgeClientId === safeClientId) {
      activeBridgeClientId = safeClientId;
      activeBridgeUserEmail = req.firebaseEmail || req.firebaseUid || 'Editor';
      activeBridgeLastSeenMs = nowMs;

      const popped = pendingTelegramMessages.splice(0, pendingTelegramMessages.length);
      res.json({
        configured: tokenConfigured,
        isActiveBridgeTab: true,
        botUsername: telegramBotUsername,
        messages: popped,
      });
      return;
    }

    res.json({
      configured: tokenConfigured,
      isActiveBridgeTab: false,
      activeBridgeUserEmail,
      botUsername: telegramBotUsername,
      messages: [],
    });
  });

  interface CompactOrderInput {
    po?: string;
    style?: string;
    color?: string;
    customer?: string;
    line?: string;
    status?: string;
    qty?: number;
    doneQty?: number;
    due?: string;
    fgEta?: string;
    etaStage?: 'fg' | 'sewing' | 'cutting' | 'start';
    isCustomEta?: boolean;
    tags?: string[];
    cantDeliver?: boolean;
    reason?: string;
    remark?: string;
  }

  async function interpretBotMessage(params: {
    text: string;
    senderName: string;
    snapshot: Record<string, unknown>;
    compactOrders: unknown[];
    processes: string[];
    availableLines: string[];
    readOnly: boolean;
    isGroupChat?: boolean;
    channelLabel: 'Telegram' | 'WhatsApp';
  }): Promise<{
    intent: 'query' | 'update_order' | 'clarify' | 'help';
    replyText: string;
    skipReply?: boolean;
    mutation?: Record<string, unknown>;
  }> {
    const trimmedText = params.text.trim().slice(0, 1000);
    const safeProcesses =
      Array.isArray(params.processes) && params.processes.length > 0
        ? params.processes
        : ['Cutting', 'Sewing', 'Finish Good'];
    const safeLines =
      Array.isArray(params.availableLines) && params.availableLines.length > 0
        ? params.availableLines
        : ['Line 1', 'Line 2', 'Line 3'];
    const ordersList = Array.isArray(params.compactOrders)
      ? (params.compactOrders as CompactOrderInput[])
      : [];
    const snap = (params.snapshot || {}) as Record<string, unknown>;
    const lower = trimmedText.toLowerCase();

    const isWa = params.channelLabel === 'WhatsApp';
    const b = (txt: string) => (isWa ? `*${txt}*` : txt);

    const formatBotReplyText = (raw: string): string => {
      let out = raw.replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();
      // Convert Markdown bold (**text**) cleanly for WhatsApp (*text*) or Telegram (plain text)
      out = out.replace(/\*\*([^*\n]+)\*\*/g, (_, inner: string) => (isWa ? `*${inner}*` : inner));
      // Ensure inline bullets ("... : • PO1 ... • PO2 ...") always start on their own line
      out = out.replace(/:\s*•\s+/g, ':\n\n• ');
      out = out.replace(/([^\n])\s+•\s+/g, '$1\n\n• ');
      // Replace cramped pipe separators (" | ") with cleaner middle dots
      out = out.replace(/\s+\|\s+/g, ' · ');
      // Collapse excessive blank lines
      out = out.replace(/\n{3,}/g, '\n\n');
      return out.trim();
    };

    // 1. Instant deterministic /help
    if (lower === '/start' || lower === '/help' || lower === 'help') {
      const lines = params.readOnly
        ? [
            b('Farrasi Schedule WhatsApp (Read-Only)'),
            '(Bot only reads messages starting with "/")',
            '',
            b('Commands:'),
            `• ${b('/summary')} — Today's factory KPIs & line load`,
            `• ${b('/overdue')} — Overdue & urgent POs`,
            `• ${b('/eta')} — FG ETA status & upcoming arrivals`,
            `• ${b('/zainab')} — Current-month POs (name, color, stage, qty, plan, ETA)`,
            `• ${b('/zainab all')} — Include all months`,
            `• ${b('/po <PO_NUMBER>')} — Detailed PO card`,
            `• Ask anything with "/": ${b('/berapa pcs di Line 1?')}`,
            '',
            'Note: WhatsApp mode is strictly read-only.',
          ]
        : [
            b('Farrasi Schedule 2-Way Bot Commands'),
            '(Bot only reads messages starting with "/")',
            '',
            b('Info & Search:'),
            `• ${b('/summary')} — Today's factory KPIs & line load`,
            `• ${b('/overdue')} — Overdue & urgent POs`,
            `• ${b('/eta')} — FG ETA status & upcoming arrivals`,
            `• ${b('/zainab')} — Current-month POs (name, color, stage, qty, plan, ETA)`,
            `• ${b('/zainab all')} — Include all months`,
            `• ${b('/po <PO_NUMBER>')} — Detailed PO card`,
            '',
            b('Update Orders:'),
            `• ${b('/move <PO> <stage>')} — Move stage`,
            `• ${b('/done <PO> <qty>')} — Set completed qty`,
            `• ${b('/line <PO> <Line 1|Line 2|Line 3>')} — Reassign line`,
            `• ${b('/note <PO> <text>')} — Add PO note`,
          ];
      return { intent: 'help', replyText: lines.join('\n') };
    }

    // 2. Instant deterministic /summary (zero AI dependency)
    if (lower === '/summary' || lower === 'summary' || lower === 'ringkasan') {
      const lineSummary = Array.isArray(snap.lineSummary)
        ? (snap.lineSummary as Array<{ line?: string; lots?: number; pcs?: number; completedPcs?: number; overdueCount?: number }>)
        : [];
      const lineBullets = lineSummary.map(
        (l) =>
          `• ${b(String(l.line || 'Line'))}: ${Number(l.completedPcs || 0).toLocaleString()} / ${Number(l.pcs || 0).toLocaleString()} pcs (${Number(l.lots || 0)} PO${Number(l.overdueCount || 0) > 0 ? `, ${Number(l.overdueCount)} overdue` : ''})`
      );
      return {
        intent: 'query',
        replyText: [
          b(`Farrasi Production Summary (${String(snap.date || '-')})`),
          `Day Status: ${String(snap.dayStatus || 'Active')}`,
          '',
          `Month (${String(snap.monthId || '-')}): ${Number(snap.completedPcs || 0).toLocaleString()} / ${Number(snap.activePcs || 0).toLocaleString()} pcs (${Number(snap.completionPctPcs || 0)}%)`,
          `Done Lots: ${Number(snap.completedLots || 0)} / ${Number(snap.activeLots || 0)} PO`,
          '',
          b('WIP Stages:'),
          `• Cutting: ${Number(snap.cuttingLots || 0)} PO (${Number(snap.cuttingPcs || 0).toLocaleString()} pcs)`,
          `• Sewing: ${Number(snap.sewingLots || 0)} PO (${Number(snap.sewingPcs || 0).toLocaleString()} pcs)`,
          '',
          b('Urgent:'),
          `• Overdue: ${Number(snap.overdueCount || 0)} PO (${Number(snap.overduePcs || 0).toLocaleString()} pcs)`,
          `• Due Today / Tomorrow: ${Number(snap.dueTodayOrTomorrowCount || 0)} PO`,
          '',
          b('By Line:'),
          ...(lineBullets.length > 0 ? lineBullets : ['• No active lines in current scope']),
        ].join('\n'),
      };
    }

    // 3. Instant deterministic /overdue
    if (lower === '/overdue' || lower === 'overdue' || lower === 'telat') {
      const urgentOverdue = Array.isArray(snap.urgentOverduePOs)
        ? (snap.urgentOverduePOs as Array<{ orderNumber?: string; styleCode?: string; line?: string; status?: string; qty?: number; targetDate?: string; workingDaysLate?: number }>)
        : [];
      const dueSoon = Array.isArray(snap.dueTodayOrTomorrowPOs)
        ? (snap.dueTodayOrTomorrowPOs as Array<{ orderNumber?: string; styleCode?: string; line?: string; status?: string; qty?: number; targetDate?: string }>)
        : [];

      const overdueLines = urgentOverdue.flatMap((o) => [
        `• ${b(o.orderNumber || '-')} — ${o.status || '-'} (${Number(o.workingDaysLate || 1)}d late)`,
        `  ${o.styleCode || '-'} · ${o.line || '-'} · ${Number(o.qty || 0)} pcs · Due ${o.targetDate || '-'}`,
        '',
      ]);
      if (overdueLines.length > 0 && overdueLines[overdueLines.length - 1] === '') overdueLines.pop();

      const dueSoonLines = dueSoon.flatMap((o) => [
        `• ${b(o.orderNumber || '-')} — ${o.status || '-'}`,
        `  ${o.styleCode || '-'} · ${o.line || '-'} · ${Number(o.qty || 0)} pcs · Due ${o.targetDate || '-'}`,
        '',
      ]);
      if (dueSoonLines.length > 0 && dueSoonLines[dueSoonLines.length - 1] === '') dueSoonLines.pop();

      return {
        intent: 'query',
        replyText: [
          b(`Overdue & Urgent Report (${String(snap.date || '-')})`),
          `Total Overdue: ${Number(snap.overdueCount || 0)} PO (${Number(snap.overduePcs || 0).toLocaleString()} pcs)`,
          ...(overdueLines.length > 0 ? ['', b('Top Overdue POs:'), '', ...overdueLines] : ['', 'No overdue POs right now!']),
          ...(dueSoonLines.length > 0 ? ['', b('Due Today / Tomorrow:'), '', ...dueSoonLines] : []),
        ].join('\n'),
      };
    }

    const damerauDist = (a: string, b: string): number => {
      const lenA = a.length;
      const lenB = b.length;
      if (Math.abs(lenA - lenB) > 2) return 99;
      const dp: number[][] = Array.from({ length: lenA + 1 }, () => Array(lenB + 1).fill(0));
      for (let i = 0; i <= lenA; i++) dp[i][0] = i;
      for (let j = 0; j <= lenB; j++) dp[0][j] = j;
      for (let i = 1; i <= lenA; i++) {
        for (let j = 1; j <= lenB; j++) {
          const cost = a[i - 1] === b[j - 1] ? 0 : 1;
          let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
          if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
            val = Math.min(val, dp[i - 2][j - 2] + cost);
          }
          dp[i][j] = val;
        }
      }
      return dp[lenA][lenB];
    };

    const scoreOrderMatch = (o: CompactOrderInput, rawQ: string): { score: number; matchedTerm?: string } => {
      const q = rawQ.trim().toLowerCase();
      const normQ = q.replace(/[^a-z0-9]/g, '');
      if (!normQ) return { score: 0 };

      const po = (o.po || '').trim();
      const style = (o.style || '').trim();
      const customer = (o.customer || '').trim();

      const poLower = po.toLowerCase();
      const styleLower = style.toLowerCase();
      const custLower = customer.toLowerCase();

      if (poLower === q) return { score: 100 };
      if (styleLower === q) return { score: 95, matchedTerm: style };
      if (poLower.includes(q)) return { score: 90 };
      if (styleLower.includes(q)) return { score: 85, matchedTerm: style };
      if (custLower.includes(q)) return { score: 80, matchedTerm: customer };

      if (normQ.length >= 4) {
        const maxDist = normQ.length <= 5 ? 1 : 2;
        const styleWords = styleLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
        for (const w of styleWords) {
          if (damerauDist(normQ, w) <= maxDist) {
            return { score: 70, matchedTerm: style };
          }
        }
        const custWords = custLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
        for (const w of custWords) {
          if (damerauDist(normQ, w) <= maxDist) {
            return { score: 65, matchedTerm: customer };
          }
        }
        const poPrefix = poLower.replace(/[0-9]+$/, '');
        if (poPrefix.length >= 3 && damerauDist(normQ, poPrefix) <= maxDist) {
          return { score: 60, matchedTerm: style || poPrefix.toUpperCase() };
        }
      }

      return { score: 0 };
    };

    const findMatchingOrders = (query: string) => {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      const exact = ordersList.filter((o) => (o.po || '').trim().toLowerCase() === q);
      if (exact.length > 0) return exact;
      return ordersList.filter((o) => (o.po || '').trim().toLowerCase().includes(q));
    };

    const isOnSewingOrDone = (o: CompactOrderInput): boolean => {
      if (o.etaStage === 'sewing' || o.etaStage === 'fg' || o.isCustomEta) return true;
      const st = (o.status || '').toLowerCase();
      return (
        st.includes('sew') ||
        st.includes('finish') ||
        st.includes('good') ||
        st.includes('done') ||
        st.includes('complete') ||
        st === 'fg'
      );
    };

    // 3b. Instant deterministic /eta (FG ETA board summary or filtered by model/PO)
    const etaMatch = trimmedText.match(/^\/?eta(?:\s+(.*))?$/i);
    if (etaMatch) {
      const rawArg = (etaMatch[1] || '').trim();
      const argLower = rawArg.toLowerCase();
      const summaryMode =
        !rawArg ||
        ['summary', 'info', 'board', 'all', 'today', 'hari ini', 'overdue', 'telat', 'sewing'].includes(argLower);

      if (summaryMode) {
        interface FgEtaSnapItem {
          po?: string;
          style?: string;
          color?: string;
          line?: string;
          stage?: string;
          qty?: number;
          doneQty?: number;
          fgPlan?: string;
          fgEta?: string;
        }
        const fgSum = (snap.fgEtaSummary || {}) as {
          date?: string;
          nextWorkday?: string;
          inSewingCount?: number;
          inSewingPcs?: number;
          inCuttingCount?: number;
          inCuttingPcs?: number;
          deliveredTodayCount?: number;
          deliveredTodayPcs?: number;
          overdueCount?: number;
          overduePcs?: number;
          overduePOs?: FgEtaSnapItem[];
          todayCount?: number;
          todayPcs?: number;
          todayPOs?: FgEtaSnapItem[];
          nextWorkdayCount?: number;
          nextWorkdayPcs?: number;
          nextWorkdayPOs?: FgEtaSnapItem[];
          upcomingSewingPOs?: FgEtaSnapItem[];
        };

        const overduePOs = Array.isArray(fgSum.overduePOs) ? fgSum.overduePOs : [];
        const todayPOs = Array.isArray(fgSum.todayPOs) ? fgSum.todayPOs : [];
        const nextWorkdayPOs = Array.isArray(fgSum.nextWorkdayPOs) ? fgSum.nextWorkdayPOs : [];
        const upcomingSewingPOs = Array.isArray(fgSum.upcomingSewingPOs) ? fgSum.upcomingSewingPOs : [];

        const formatEtaBlock = (items: FgEtaSnapItem[], limit: number) => {
          const out: string[] = [];
          items.slice(0, limit).forEach((item) => {
            const qtyText =
              Number(item.doneQty || 0) > 0
                ? `${Number(item.doneQty)}/${Number(item.qty || 0)} pcs`
                : `${Number(item.qty || 0)} pcs`;
            const colorPart = item.color ? ` · ${item.color}` : '';
            out.push(`• ${b(item.po || '-')} — ${item.style || '-'}${colorPart}`);
            out.push(`  Stage: ${item.stage || '-'} (${item.line || '-'}) · Qty: ${qtyText}`);
            out.push(`  FG Plan: ${item.fgPlan || '-'} · FG ETA: ${item.fgEta || '-'}`);
            out.push('');
          });
          if (out.length > 0 && out[out.length - 1] === '') out.pop();
          return out;
        };

        const lines: string[] = [
          b(`FG ETA Report — Sewing Only (${String(fgSum.date || snap.date || '-')})`),
          `In Sewing: ${Number(fgSum.inSewingCount || 0)} PO (${Number(fgSum.inSewingPcs || 0).toLocaleString()} pcs)`,
        ];
        if (Number(fgSum.deliveredTodayCount || 0) > 0) {
          lines.push(
            `Delivered Today: ${Number(fgSum.deliveredTodayCount || 0)} PO (${Number(fgSum.deliveredTodayPcs || 0).toLocaleString()} pcs)`
          );
        }

        const wantOverdue = argLower === '' || argLower === 'all' || argLower === 'summary' || argLower === 'info' || argLower === 'board' || argLower === 'overdue' || argLower === 'telat';
        const wantToday = argLower === '' || argLower === 'all' || argLower === 'summary' || argLower === 'info' || argLower === 'board' || argLower === 'today' || argLower === 'hari ini' || argLower === 'sewing';
        const wantNext = argLower === '' || argLower === 'all' || argLower === 'summary' || argLower === 'info' || argLower === 'board' || argLower === 'today' || argLower === 'sewing';
        const wantUpcoming = argLower === '' || argLower === 'all' || argLower === 'summary' || argLower === 'info' || argLower === 'board' || argLower === 'sewing';

        if (wantOverdue && overduePOs.length > 0) {
          lines.push('', b(`Overdue FG ETA (${Number(fgSum.overdueCount || overduePOs.length)} PO · ${Number(fgSum.overduePcs || 0).toLocaleString()} pcs):`), '', ...formatEtaBlock(overduePOs, 6));
        }
        if (wantToday && todayPOs.length > 0) {
          lines.push('', b(`Arriving Today (${Number(fgSum.todayCount || todayPOs.length)} PO):`), '', ...formatEtaBlock(todayPOs, 6));
        }
        if (wantNext && nextWorkdayPOs.length > 0) {
          lines.push('', b(`Next Workday ${fgSum.nextWorkday || ''} (${Number(fgSum.nextWorkdayCount || nextWorkdayPOs.length)} PO):`), '', ...formatEtaBlock(nextWorkdayPOs, 6));
        }
        if (wantUpcoming && upcomingSewingPOs.length > 0) {
          lines.push('', b('Upcoming Sewing FG ETA:'), '', ...formatEtaBlock(upcomingSewingPOs, 6));
        }

        if (
          overduePOs.length === 0 &&
          todayPOs.length === 0 &&
          nextWorkdayPOs.length === 0 &&
          upcomingSewingPOs.length === 0
        ) {
          lines.push('', 'No active POs in the Sewing stage right now.');
        }

        lines.push('', 'Tip: Send "/eta <model>" (e.g. "/eta zainab") for style-specific Sewing FG ETA.');
        return { intent: 'query', replyText: lines.join('\n') };
      }

      // /eta <model or PO> [all] — strictly Sewing stage only
      let queryPart = rawArg;
      const includeAll = /\b(all|semua)\s*$/i.test(queryPart);
      if (includeAll) {
        queryPart = queryPart.replace(/\b(all|semua)\s*$/i, '').trim();
      }
      queryPart = queryPart
        .replace(/^(?:(?:po|order|status|data|info)\s+)?(?:untuk\s+)?(?:(?:style|model|buyer|customer)\s+)?/i, '')
        .trim();

      if (queryPart) {
        const currentMonthId = String(snap.monthId || '').slice(0, 7);
        const allMatched = ordersList
          .map((o) => ({ order: o, ...scoreOrderMatch(o, queryPart) }))
          .filter((x) => x.score > 0);

        if (allMatched.length === 0) {
          return {
            intent: 'clarify',
            replyText: `No POs found matching "${queryPart}" for FG ETA check.`,
          };
        }

        const isCurrentlyInSewing = (o: CompactOrderInput): boolean =>
          o.etaStage === 'sewing' ||
          ((o.status || '').toLowerCase().includes('sew') && o.etaStage !== 'fg');

        const scored = allMatched.filter((x) => isCurrentlyInSewing(x.order));
        if (scored.length === 0) {
          return {
            intent: 'query',
            replyText: `No POs matching "${queryPart}" are currently in the Sewing stage (Cutting, Start, and Finish Good orders are excluded from /eta).`,
          };
        }

        const currentMonthHits = currentMonthId
          ? scored.filter((s) => (s.order.due || '').startsWith(currentMonthId))
          : scored;
        const otherMonthHits = currentMonthId
          ? scored.filter((s) => !(s.order.due || '').startsWith(currentMonthId))
          : [];
        const showingAll = includeAll || (currentMonthHits.length === 0 && otherMonthHits.length > 0);
        const displayList = (showingAll ? scored : currentMonthHits)
          .map((s) => s.order)
          .sort((a, b) => (a.fgEta || a.due || '9999').localeCompare(b.fgEta || b.due || '9999') || (a.po || '').localeCompare(b.po || ''));

        const bullets: string[] = [];
        let totalChars = 180;
        let shownCount = 0;

        for (const o of displayList.slice(0, 22)) {
          const qtyText =
            Number(o.doneQty || 0) > 0
              ? `${Number(o.doneQty)}/${Number(o.qty || 0)} pcs`
              : `${Number(o.qty || 0)} pcs`;
          const colorPart = o.color ? ` · ${o.color}` : '';
          const block = [
            `• ${b(o.po || '-')} — ${o.style || '-'}${colorPart}`,
            `  Stage: ${o.status || '-'} (${o.line || '-'}) · Qty: ${qtyText}`,
            `  FG Plan: ${o.due || '-'} · FG ETA: ${o.fgEta || '-'}`,
            '',
          ];
          const blockLen = block.join('\n').length;
          if (totalChars + blockLen > 3150 && shownCount > 0) break;
          bullets.push(...block);
          totalChars += blockLen;
          shownCount += 1;
        }
        if (bullets.length > 0 && bullets[bullets.length - 1] === '') bullets.pop();

        const footer: string[] = [];
        if (displayList.length > shownCount) {
          footer.push(`...and ${displayList.length - shownCount} more POs.`);
        }
        if (!showingAll && otherMonthHits.length > 0) {
          footer.push(`+${otherMonthHits.length} more Sewing POs in other months (send "/eta ${queryPart} all" to view all).`);
        }

        return {
          intent: 'query',
          replyText: [
            `${b(`FG ETA "${queryPart}" (Sewing Only)`)} — ${showingAll ? (includeAll ? 'All Months' : 'Other Months') : `Current Month (${currentMonthId})`}`,
            `Matched in Sewing: ${displayList.length} PO`,
            '',
            ...bullets,
            ...(footer.length > 0 ? ['', ...footer] : []),
          ].join('\n'),
        };
      }
    }

    const buildSearchReply = (rawQuery: string, includeAllMonths: boolean) => {
      const currentMonthId = String(snap.monthId || '').slice(0, 7);
      const scored = ordersList
        .map((o) => ({ order: o, ...scoreOrderMatch(o, rawQuery) }))
        .filter((x) => x.score > 0);

      if (scored.length === 0) {
        return {
          intent: 'clarify' as const,
          replyText: `No POs found matching "${rawQuery}". Check the model/PO spelling and try again.`,
        };
      }

      const topScore = Math.max(...scored.map((s) => s.score));
      const bestMatchedTerm = scored.find((s) => s.score === topScore)?.matchedTerm;

      if (
        scored.length === 1 &&
        scored[0].score >= 90 &&
        (scored[0].order.po || '').toLowerCase().includes(rawQuery.trim().toLowerCase())
      ) {
        const o = scored[0].order;
        const showEta = isOnSewingOrDone(o) && Boolean(o.fgEta);
        const lines = [
          b(`PO ${o.po}`),
          '',
          `Name: ${o.style || '-'}`,
          `Color: ${o.color || '-'}`,
          `Stage: ${o.status || '-'} (${o.line || '-'})`,
          `Qty: ${Number(o.doneQty || 0) > 0 ? `${Number(o.doneQty)} / ` : ''}${Number(o.qty || 0)} pcs`,
          `FG Plan: ${o.due || '-'}`,
        ];
        if (showEta) lines.push(`FG ETA: ${o.fgEta}`);
        lines.push(`Buyer: ${o.customer || '-'}`);
        if (o.tags && o.tags.length > 0) lines.push(`Tags: ${o.tags.join(', ')}`);
        if (o.remark) lines.push(`Remark: ${o.remark}`);
        if (o.cantDeliver) lines.push(`Alert: Can't Deliver${o.reason ? ` (${o.reason})` : ''}`);
        return { intent: 'query' as const, replyText: lines.join('\n') };
      }

      const currentMonthHits = currentMonthId
        ? scored.filter((s) => (s.order.due || '').startsWith(currentMonthId))
        : scored;
      const otherMonthHits = currentMonthId
        ? scored.filter((s) => !(s.order.due || '').startsWith(currentMonthId))
        : [];

      const showingAll = includeAllMonths || (currentMonthHits.length === 0 && otherMonthHits.length > 0);
      const displayList = (showingAll ? scored : currentMonthHits)
        .map((s) => s.order)
        .sort((a, b) => (a.due || '').localeCompare(b.due || '') || (a.po || '').localeCompare(b.po || ''));

      const totalPcs = displayList.reduce((acc, o) => acc + (Number(o.qty) || 0), 0);
      const stageCounts = new Map<string, number>();
      displayList.forEach((o) => {
        const st = o.status || 'Cutting';
        stageCounts.set(st, (stageCounts.get(st) || 0) + 1);
      });
      const stageSummary = Array.from(stageCounts.entries())
        .map(([st, cnt]) => `${st}: ${cnt}`)
        .join(' · ');

      const scopeLabel = showingAll
        ? includeAllMonths
          ? 'All Months'
          : `No POs in ${currentMonthId} — Other Months`
        : `Current Month (${currentMonthId})`;
      const typoHint =
        bestMatchedTerm && bestMatchedTerm.toLowerCase() !== rawQuery.trim().toLowerCase() && topScore < 85
          ? ` (matched: ${bestMatchedTerm})`
          : '';

      const bullets: string[] = [];
      let totalChars = 220;
      let shownCount = 0;

      for (const o of displayList.slice(0, 22)) {
        const qtyText =
          Number(o.doneQty || 0) > 0
            ? `${Number(o.doneQty)}/${Number(o.qty || 0)} pcs`
            : `${Number(o.qty || 0)} pcs`;
        const showEta = isOnSewingOrDone(o) && Boolean(o.fgEta);
        const colorPart = o.color ? ` · ${o.color}` : '';
        const planEtaParts = [
          `FG Plan: ${o.due || '-'}`,
          showEta ? `FG ETA: ${o.fgEta}` : '',
          o.tags && o.tags.length > 0 ? o.tags.join(', ') : '',
          o.cantDeliver ? "Can't Deliver" : '',
        ].filter(Boolean);

        const block = [
          `• ${b(o.po || '-')} — ${o.style || '-'}${colorPart}`,
          `  Stage: ${o.status || '-'} (${o.line || '-'}) · Qty: ${qtyText}`,
          `  ${planEtaParts.join(' · ')}`,
          '',
        ];
        const blockLen = block.join('\n').length;
        if (totalChars + blockLen > 3150 && shownCount > 0) break;
        bullets.push(...block);
        totalChars += blockLen;
        shownCount += 1;
      }
      if (bullets.length > 0 && bullets[bullets.length - 1] === '') {
        bullets.pop();
      }

      const footer: string[] = [];
      if (displayList.length > shownCount) {
        footer.push(`...and ${displayList.length - shownCount} more POs.`);
      }
      if (!showingAll && otherMonthHits.length > 0) {
        footer.push(`+${otherMonthHits.length} more POs in other months (send "/${rawQuery.trim()} all" to view all).`);
      }

      return {
        intent: 'query' as const,
        replyText: [
          `${b(`Search "${rawQuery.trim()}"${typoHint}`)} — ${scopeLabel}`,
          `Total: ${displayList.length} PO (${totalPcs.toLocaleString()} pcs)`,
          stageSummary ? `Stages: ${stageSummary}` : '',
          '',
          ...bullets,
          ...(footer.length > 0 ? ['', ...footer] : []),
        ]
          .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
          .join('\n'),
      };
    };

    // 4. Instant deterministic PO / Model Search (supports /search, /po, /daftar, /list, /status, and shorthand /<model>)
    const explicitSearchMatch = trimmedText.match(
      /^(?:\/search|\/find|\/cari|\/po|\/daftar|\/list|\/status|\/cek|\/info|search|find|cari|daftar|list|status|cek|info)\s+(.+)$/i
    );
    const nonSearchKeywords = new Set([
      'start', 'move', 'pindah', 'done', 'selesai', 'line', 'note', 'catatan', 'update', 'ubah',
      'set', 'fg', 'eta', 'how', 'what', 'which', 'who', 'when', 'why', 'apa', 'berapa',
      'siapa', 'kapan', 'kenapa', 'mana', 'list', 'show', 'summary', 'overdue', 'help', 'hi', 'halo', 'hello',
      'search', 'find', 'cari', 'po', 'cek', 'info', 'daftar', 'status',
    ]);
    const cleanQueryBody = trimmedText.startsWith('/') ? trimmedText.slice(1).trim() : trimmedText;
    const wordsInMsg = cleanQueryBody.split(/\s+/).filter(Boolean);
    const isShortModelSearch =
      wordsInMsg.length >= 1 &&
      wordsInMsg.length <= 2 &&
      !/\d{4}-\d{2}-\d{2}/.test(cleanQueryBody) &&
      !wordsInMsg.some((w) => nonSearchKeywords.has(w.toLowerCase()));

    if (explicitSearchMatch) {
      let queryPart = explicitSearchMatch[1].trim();
      const includeAll = /\b(all|semua)\s*$/i.test(queryPart);
      if (includeAll) {
        queryPart = queryPart.replace(/\b(all|semua)\s*$/i, '').trim();
      }
      // Strip common Indonesian/English filler words like "po untuk style zainab" -> "zainab"
      queryPart = queryPart
        .replace(/^(?:(?:po|order|status|data|info)\s+)?(?:untuk\s+)?(?:(?:style|model|buyer|customer)\s+)?/i, '')
        .trim();
      if (queryPart) {
        return buildSearchReply(queryPart, includeAll);
      }
    } else if (isShortModelSearch) {
      let queryPart = cleanQueryBody;
      const includeAll = wordsInMsg.length === 2 && /^(all|semua)$/i.test(wordsInMsg[1]);
      if (includeAll) {
        queryPart = wordsInMsg[0];
      }
      if (wordsInMsg.length === 1 || includeAll) {
        const hasAnyMatch = ordersList.some((o) => scoreOrderMatch(o, queryPart).score > 0);
        if (hasAnyMatch) {
          return buildSearchReply(queryPart, includeAll);
        }
      }
    }

    // 5. Mutation commands (/move, /done, /line, /note)
    if (params.readOnly) {
      if (/^\/(move|done|line|note)\b/i.test(trimmedText) || /^(move|pindah|ubah|update|done|set)\s+/i.test(cleanQueryBody)) {
        return {
          intent: 'clarify',
          replyText:
            'WhatsApp queries are read-only (board edits are disabled here). Try: /zainab, /summary, /overdue, or /po <PO_NUMBER>.',
        };
      }
    } else {
      const moveMatch = trimmedText.match(/^\/move\s+(\S+)\s+(.+)$/i);
      if (moveMatch) {
        const [, poQuery, stageRaw] = moveMatch;
        const matches = findMatchingOrders(poQuery);
        if (matches.length !== 1 || !matches[0].po) {
          return {
            intent: 'clarify',
            replyText:
              matches.length === 0
                ? `PO "${poQuery}" was not found on the live board.`
                : `Multiple POs matched "${poQuery}": ${matches.slice(0, 6).map((m) => m.po).join(', ')}. Please specify the exact PO.`,
          };
        }
        const matchedStage =
          safeProcesses.find((p) => p.toLowerCase() === stageRaw.trim().toLowerCase()) ||
          safeProcesses.find((p) => p.toLowerCase().includes(stageRaw.trim().toLowerCase()));
        if (!matchedStage) {
          return {
            intent: 'clarify',
            replyText: `Unknown stage "${stageRaw.trim()}". Valid stages: ${safeProcesses.join(', ')}.`,
          };
        }
        return {
          intent: 'update_order',
          replyText: `Moving ${matches[0].po} to ${matchedStage}...`,
          mutation: {
            targetOrderNumber: matches[0].po,
            nextStatus: matchedStage,
          },
        };
      }

      const doneMatch = trimmedText.match(/^\/done\s+(\S+)\s+(\d+)$/i);
      if (doneMatch) {
        const [, poQuery, qtyStr] = doneMatch;
        const matches = findMatchingOrders(poQuery);
        if (matches.length !== 1 || !matches[0].po) {
          return {
            intent: 'clarify',
            replyText:
              matches.length === 0
                ? `PO "${poQuery}" was not found on the live board.`
                : `Multiple POs matched "${poQuery}": ${matches.slice(0, 6).map((m) => m.po).join(', ')}. Please specify the exact PO.`,
          };
        }
        return {
          intent: 'update_order',
          replyText: `Updating completed qty for ${matches[0].po} to ${qtyStr}...`,
          mutation: {
            targetOrderNumber: matches[0].po,
            completedQty: Number(qtyStr),
          },
        };
      }

      const lineMatch = trimmedText.match(/^\/line\s+(\S+)\s+(.+)$/i);
      if (lineMatch) {
        const [, poQuery, lineRaw] = lineMatch;
        const matches = findMatchingOrders(poQuery);
        if (matches.length !== 1 || !matches[0].po) {
          return {
            intent: 'clarify',
            replyText:
              matches.length === 0
                ? `PO "${poQuery}" was not found on the live board.`
                : `Multiple POs matched "${poQuery}": ${matches.slice(0, 6).map((m) => m.po).join(', ')}. Please specify the exact PO.`,
          };
        }
        const matchedLine =
          safeLines.find((l) => l.toLowerCase() === lineRaw.trim().toLowerCase()) ||
          safeLines.find((l) => l.toLowerCase().includes(lineRaw.trim().toLowerCase()));
        if (!matchedLine) {
          return {
            intent: 'clarify',
            replyText: `Unknown line "${lineRaw.trim()}". Valid lines: ${safeLines.join(', ')}.`,
          };
        }
        return {
          intent: 'update_order',
          replyText: `Reassigning ${matches[0].po} to ${matchedLine}...`,
          mutation: {
            targetOrderNumber: matches[0].po,
            nextLine: matchedLine,
          },
        };
      }

      const noteMatch = trimmedText.match(/^\/note\s+(\S+)\s+(.+)$/i);
      if (noteMatch) {
        const [, poQuery, noteText] = noteMatch;
        const matches = findMatchingOrders(poQuery);
        if (matches.length !== 1 || !matches[0].po) {
          return {
            intent: 'clarify',
            replyText:
              matches.length === 0
                ? `PO "${poQuery}" was not found on the live board.`
                : `Multiple POs matched "${poQuery}": ${matches.slice(0, 6).map((m) => m.po).join(', ')}. Please specify the exact PO.`,
          };
        }
        return {
          intent: 'update_order',
          replyText: `Adding note to ${matches[0].po}...`,
          mutation: {
            targetOrderNumber: matches[0].po,
            noteAppend: noteText.trim(),
          },
        };
      }
    }

    // Avoid replying to casual group chat noise when no command/search/question was detected
    if (params.isGroupChat) {
      const looksLikeExplicitQuestion =
        trimmedText.startsWith('/') ||
        /\?$/.test(trimmedText) ||
        /^(cek|cari|search|find|info|bot|tanya|berapa|apa|mana|how|what|which)\b/i.test(trimmedText);
      if (!looksLikeExplicitQuestion) {
        return { intent: 'query', replyText: '', skipReply: true };
      }
    }

    // 6. Natural-language interpretation with Gemini (+ fallback to gemini-3.1-flash-lite)
    const ai = getGeminiClient();

    const formattingRules = [
      'FORMATTING RULES FOR replyText (STRICT):',
      '- NEVER pack multiple items onto a single paragraph line.',
      '- Put a blank line (\\n\\n) after the title/header line.',
      '- Every PO or list item MUST start on its OWN line with "• " followed by a newline and a 2-space indented detail line, separated by a blank line between items.',
      '- NEVER use vertical bars (" | ") as column separators — use middle dots (" · ") instead.',
      '- Example format:',
      isWa ? '*ZAINAB PO List (2 PO)*\\n\\n• *ZAINAB1201* — Sewing\\n  Line 1 · 384 pcs · Due 2026-12-11\\n\\n• *ZAINAB1202* — Start\\n  Line 1 · 384 pcs · Due 2026-12-30' : 'ZAINAB PO List (2 PO)\\n\\n• ZAINAB1201 — Sewing\\n  Line 1 · 384 pcs · Due 2026-12-11\\n\\n• ZAINAB1202 — Start\\n  Line 1 · 384 pcs · Due 2026-12-30',
      '- Use no HTML tags and no "**" double-asterisk markdown.',
    ].join('\n');

    const systemInstruction = params.readOnly
      ? [
          `You are the Farrasi Garment Factory Read-Only ${params.channelLabel} PPIC Assistant.`,
          `Authorized sender: "${params.senderName}". Reply in the same language the user used (Indonesian or English).`,
          'Valid production stages: ' + safeProcesses.join(', '),
          'Valid production lines: ' + safeLines.join(', '),
          '',
          'This channel is STRICTLY READ-ONLY:',
          '- If the user asks for information (factory summary, overdue POs, line workload, searching a PO or model like ZAINAB), set intent="query" and answer concisely.',
          '- If the user asks to modify or move an order, set intent="clarify" and politely explain that WhatsApp is read-only (suggest searching or checking /summary, /overdue, /po). NEVER return update_order.',
          '- Ground EVERY fact, PO number, stage, line, date, and quantity strictly in the LIVE SNAPSHOT and LIVE PO INDEX below. Never invent data.',
          formattingRules,
          '',
          '=== LIVE FACTORY SNAPSHOT ===',
          JSON.stringify(snap),
          '',
          '=== LIVE PO INDEX ===',
          JSON.stringify(ordersList.slice(0, 350)),
        ].join('\n')
      : [
          `You are the Farrasi Garment Factory 2-Way ${params.channelLabel} Bot interpreter and PPIC assistant.`,
          `Authorized sender: "${params.senderName}". Reply in the same language the user used (Indonesian or English).`,
          'Valid production stages (processes): ' + safeProcesses.join(', '),
          'Valid production lines: ' + safeLines.join(', '),
          '',
          'Decide whether the user wants:',
          '1. "query": asking for factory summary, overdue POs, line workload, or checking a specific PO/model status.',
          '2. "update_order": explicitly asking to update an order (change stage/status, reassign line, update completedQty, set fgEtaDate YYYY-MM-DD, or append a note).',
          '3. "clarify": PO number is missing, ambiguous, or does not match any PO in the provided LIVE PO INDEX.',
          '',
          'CRITICAL RULES:',
          '- Ground EVERY fact, PO number, stage, line, date, and quantity strictly in the LIVE SNAPSHOT and LIVE PO INDEX below. Never invent POs or numbers.',
          '- For "update_order", targetOrderNumber MUST match an exact "po" value from the LIVE PO INDEX (case-insensitive match normalized to the exact "po" string).',
          '- If the user mentions a partial PO (like "1201") and multiple POs match, set intent="clarify" and list the matching candidates so they can confirm the exact PO.',
          '- If nextStatus is set in mutation, it MUST be one of the exact valid production stages above.',
          '- If nextLine is set in mutation, it MUST be one of the exact valid production lines above.',
          formattingRules,
          '',
          '=== LIVE FACTORY SNAPSHOT ===',
          JSON.stringify(snap),
          '',
          '=== LIVE PO INDEX ===',
          JSON.stringify(ordersList.slice(0, 350)),
        ].join('\n');

    const interpretResponseSchema = params.readOnly
      ? {
          type: Type.OBJECT,
          properties: {
            intent: {
              type: Type.STRING,
              enum: ['query', 'clarify'],
            },
            replyText: {
              type: Type.STRING,
              description: 'Clean multi-line plain-text response with actual newlines between items for WhatsApp.',
            },
          },
          required: ['intent', 'replyText'],
        }
      : {
          type: Type.OBJECT,
          properties: {
            intent: {
              type: Type.STRING,
              enum: ['query', 'update_order', 'clarify'],
            },
            replyText: {
              type: Type.STRING,
              description: 'Clean multi-line plain-text response with actual newlines between items for Telegram.',
            },
            mutation: {
              type: Type.OBJECT,
              description: 'Present only when intent is update_order and an exact PO is identified.',
              properties: {
                targetOrderNumber: { type: Type.STRING },
                nextStatus: { type: Type.STRING },
                nextLine: { type: Type.STRING },
                completedQty: { type: Type.NUMBER },
                fgEtaDate: { type: Type.STRING },
                noteAppend: { type: Type.STRING },
              },
            },
          },
          required: ['intent', 'replyText'],
        };

    const runModelInterpret = async (modelName: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite') => {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: `${params.channelLabel} message from ${params.senderName}: "${trimmedText}"`,
        config: {
          systemInstruction,
          ...(modelName === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
          responseMimeType: 'application/json',
          responseSchema: interpretResponseSchema,
        },
      });
      return (response.text ?? '').trim();
    };

    let rawJson = '';
    try {
      rawJson = await generateWithRetry(() => runModelInterpret('gemini-4-hydrogen'), 1);
    } catch (primaryErr: unknown) {
      const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      const isTransientLoad =
        msg.includes('503') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('RESOURCE_EXHAUSTED');
      if (!isTransientLoad) throw primaryErr;
      console.warn(`[/api/${params.channelLabel.toLowerCase()}/interpret] Primary model busy, falling back to gemini-3.1-flash-lite.`);
      rawJson = await generateWithRetry(() => runModelInterpret('gemini-3.1-flash-lite'), 1);
    }

    const parsed = JSON.parse(rawJson || '{}') as {
      intent?: 'query' | 'update_order' | 'clarify' | 'help';
      replyText?: string;
      mutation?: Record<string, unknown>;
    };

    const formattedAiReply = formatBotReplyText(parsed.replyText || 'No response generated.');

    return {
      intent: params.readOnly && parsed.intent === 'update_order' ? 'clarify' : parsed.intent || 'query',
      replyText: formattedAiReply,
      ...(params.readOnly ? {} : parsed.mutation ? { mutation: parsed.mutation } : {}),
    };
  }

  app.post('/api/telegram/interpret', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        text,
        senderName = 'Team Member',
        snapshot = {},
        compactOrders = [],
        processes = ['Cutting', 'Sewing', 'Finish Good'],
        availableLines = ['Line 1', 'Line 2', 'Line 3'],
      } = (req.body || {}) as {
        text?: unknown;
        senderName?: unknown;
        snapshot?: Record<string, unknown>;
        compactOrders?: unknown[];
        processes?: string[];
        availableLines?: string[];
      };

      const trimmedText = typeof text === 'string' ? text.trim().slice(0, 1000) : '';
      if (!trimmedText) {
        res.status(400).json({ error: 'Message text cannot be empty.' });
        return;
      }

      const result = await interpretBotMessage({
        text: trimmedText,
        senderName: typeof senderName === 'string' ? senderName : 'Team Member',
        snapshot,
        compactOrders,
        processes,
        availableLines,
        readOnly: false,
        channelLabel: 'Telegram',
      });
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[/api/telegram/interpret] Error:', message);
      const isBusy =
        message.includes('503') ||
        message.includes('429') ||
        message.includes('UNAVAILABLE') ||
        message.includes('RESOURCE_EXHAUSTED');
      res.status(isBusy ? 503 : 500).json({
        error: isBusy
          ? 'AI service is temporarily busy. Please try again in a few seconds, or use fast commands like /summary, /overdue, /po <PO>, /move <PO> <stage>.'
          : 'Could not process that message right now. Please try /help for command examples.',
      });
    }
  });

  app.post('/api/telegram/reply', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { chatId, text, recipientLabel } = (req.body || {}) as {
      chatId?: unknown;
      text?: unknown;
      recipientLabel?: unknown;
    };
    const safeChatId = typeof chatId === 'string' ? chatId.trim() : '';
    const safeText = typeof text === 'string' ? text.trim() : '';

    if (!/^-?\d+$/.test(safeChatId) || !safeText) {
      res.status(400).json({ error: 'Invalid chatId or empty reply text.' });
      return;
    }

    const allowedIds = getAllowedTelegramIds();
    const defaultChatId = getDefaultTelegramChatId();
    const isAllowedChat =
      allowedIds.has(safeChatId) ||
      authorizedRecentChatIds.has(safeChatId) ||
      (Boolean(defaultChatId) && safeChatId === defaultChatId);

    if (!isAllowedChat) {
      res.status(403).json({ error: 'Target chatId is not in the authorized Telegram allowlist.' });
      return;
    }

    const result = await sendTelegramApiMessage(safeChatId, safeText);
    if (!result.ok) {
      res.status(502).json({ error: result.error || 'Failed to send Telegram reply.' });
      return;
    }

    pushTelegramLog({
      direction: 'out',
      sender: typeof recipientLabel === 'string' && recipientLabel.trim() ? recipientLabel.trim() : `Chat ${safeChatId}`,
      chatId: safeChatId,
      summary: safeText.slice(0, 100),
    });

    res.json({ ok: true });
  });

  app.post('/api/telegram/notify', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { text, chatId } = (req.body || {}) as { text?: unknown; chatId?: unknown };
    const safeText = typeof text === 'string' ? text.trim() : '';
    if (!safeText) {
      res.status(400).json({ error: 'Notification text cannot be empty.' });
      return;
    }

    const requestedChatId = typeof chatId === 'string' ? chatId.trim() : '';
    const targetChatId = requestedChatId || getDefaultTelegramChatId();
    if (!/^-?\d+$/.test(targetChatId)) {
      res.status(400).json({
        error: 'No target Chat ID configured. Set TELEGRAM_DEFAULT_CHAT_ID or TELEGRAM_ALLOWED_USER_IDS in Settings -> Secrets.',
      });
      return;
    }

    const allowedIds = getAllowedTelegramIds();
    const defaultChatId = getDefaultTelegramChatId();
    if (requestedChatId && !allowedIds.has(requestedChatId) && requestedChatId !== defaultChatId) {
      res.status(403).json({ error: 'Requested chatId is not authorized.' });
      return;
    }

    const result = await sendTelegramApiMessage(targetChatId, safeText);
    if (!result.ok) {
      res.status(502).json({ error: result.error || 'Failed to send Telegram notification.' });
      return;
    }

    pushTelegramLog({
      direction: 'out',
      sender: 'App Broadcast',
      chatId: targetChatId,
      summary: safeText.slice(0, 100),
    });

    res.json({ ok: true, chatId: targetChatId });
  });

  // ==========================================
  // WhatsApp Alerts & Read-Only Query Bridge (Fonnte)
  // ==========================================
  interface WhatsAppActivityEntry {
    id: string;
    timestamp: string;
    direction?: 'in' | 'out' | 'system';
    status: 'sent' | 'error';
    targetSummary: string;
    summary: string;
  }

  interface QueuedWhatsAppMessage {
    id: string;
    replyTarget: string;
    inboxId?: string;
    isGroupChat: boolean;
    senderNumber: string;
    senderName: string;
    text: string;
    receivedAt: string;
    expiresAtMs: number;
  }

  const WHATSAPP_BRIDGE_LEASE_MS = 120_000;
  const WHATSAPP_MESSAGE_TTL_MS = 10 * 60_000;

  let activeWaBridgeClientId: string | null = null;
  let activeWaBridgeUserEmail: string | null = null;
  let activeWaBridgeLastSeenMs = 0;

  const pendingWhatsAppMessages: QueuedWhatsAppMessage[] = [];
  const whatsappActivityLogs: WhatsAppActivityEntry[] = [];
  const recentWaWebhookKeys = new Set<string>();
  const lastWaOfflineReplyMs = new Map<string, number>();

  function pushWhatsAppLog(entry: Omit<WhatsAppActivityEntry, 'id' | 'timestamp'>) {
    whatsappActivityLogs.unshift({
      id: `wa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    if (whatsappActivityLogs.length > 35) {
      whatsappActivityLogs.length = 35;
    }
  }

  function stripQuotes(val: string): string {
    return val.trim().replace(/^['"]+|['"]+$/g, '').trim();
  }

  function getFonnteToken(): string {
    return stripQuotes(process.env.FONNTE_TOKEN || '');
  }

  function getFonnteWebhookSecret(): string {
    return stripQuotes(process.env.FONNTE_WEBHOOK_SECRET || '');
  }

  function normalizeWaTarget(raw: string): string {
    const trimmed = stripQuotes(raw);
    if (!trimmed) return '';
    if (trimmed.toLowerCase().includes('@g.us')) {
      return trimmed.toLowerCase();
    }
    const digits = trimmed.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('0')) {
      return `62${digits.slice(1)}`;
    }
    return digits;
  }

  function parseWaList(raw: string): string[] {
    return raw
      .split(/[\s,;]+/)
      .map((s) => stripQuotes(s))
      .filter((s) => /^[0-9a-zA-Z@._+-]{6,80}$/.test(s));
  }

  function getFonnteTargets(): string[] {
    return parseWaList(process.env.FONNTE_TARGET || '');
  }

  function getAllowedWaSenders(): Set<string> {
    const combined = [
      ...parseWaList(process.env.FONNTE_TARGET || ''),
      ...parseWaList(process.env.FONNTE_ALLOWED_SENDERS || ''),
    ];
    return new Set(combined.map(normalizeWaTarget).filter(Boolean));
  }

  function isWaBridgeAlive(nowMs = Date.now()): boolean {
    return Boolean(activeWaBridgeClientId) && nowMs - activeWaBridgeLastSeenMs <= WHATSAPP_BRIDGE_LEASE_MS;
  }

  function maskWhatsAppTarget(rawTarget: string): string {
    const parts = rawTarget.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return '-';
    return parts
      .map((p) => {
        if (p.includes('@g.us')) return `Group (${p.slice(0, 6)}...@g.us)`;
        if (p.length <= 6) return '***';
        return `${p.slice(0, 4)}***${p.slice(-3)}`;
      })
      .join(', ');
  }

  function timingSafeStringMatch(expected: string, provided: string): boolean {
    const a = crypto.createHash('sha256').update(expected).digest();
    const b = crypto.createHash('sha256').update(provided).digest();
    return crypto.timingSafeEqual(a, b);
  }

  async function sendFonnteMessage(params: {
    target: string;
    message: string;
    inboxId?: string;
  }): Promise<{ ok: boolean; error?: string; detail?: string }> {
    const token = getFonnteToken();
    if (!token) {
      return { ok: false, error: 'FONNTE_TOKEN is not configured in Settings -> Secrets.' };
    }
    const safeText = params.message.trim().slice(0, 3500);
    if (!safeText) {
      return { ok: false, error: 'WhatsApp message text cannot be empty.' };
    }

    // Normalize any local 08... numbers cleanly so we never need to pass countryCode alongside @g.us group IDs
    const targetParts = params.target
      .split(',')
      .map((p) => stripQuotes(p))
      .filter(Boolean)
      .map((p) => {
        if (p.toLowerCase().includes('@g.us')) return p;
        const digits = p.replace(/\D/g, '');
        return digits.startsWith('0') ? `62${digits.slice(1)}` : p;
      });
    const cleanTarget = targetParts.join(',');
    const hasGroupTarget = cleanTarget.toLowerCase().includes('@g.us');

    const bodyPayload: Record<string, string> = {
      target: cleanTarget,
      message: safeText,
      ...(!hasGroupTarget ? { countryCode: '62' } : {}),
    };
    if (params.inboxId && params.inboxId.trim()) {
      bodyPayload.inboxid = params.inboxId.trim().slice(0, 120);
    }

    const doSend = async () => {
      const resp = await fetch('https://api.fonnte.com/send', {
        method: 'POST',
        headers: {
          Authorization: token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        status?: boolean;
        reason?: string;
        detail?: string;
        process?: string;
      };
      return { resp, data };
    };

    try {
      let { resp, data } = await doSend();
      let errMsg = !resp.ok || data.status === false ? data.reason || data.detail || `Fonnte returned HTTP ${resp.status}` : '';

      // If Fonnte reports invalid group id on a @g.us target, sync groups once and retry
      if (
        errMsg &&
        hasGroupTarget &&
        /invalid\s*group\s*id|id\s*group\s*invalid/i.test(errMsg)
      ) {
        await fetch('https://api.fonnte.com/fetch-group', {
          method: 'POST',
          headers: { Authorization: token },
        }).catch(() => {});
        await new Promise((r) => setTimeout(r, 1500));
        ({ resp, data } = await doSend());
        errMsg = !resp.ok || data.status === false ? data.reason || data.detail || `Fonnte returned HTTP ${resp.status}` : '';

        if (errMsg && /invalid\s*group\s*id|id\s*group\s*invalid/i.test(errMsg)) {
          // Check what synced groups Fonnte sees so user gets actionable feedback
          const grpResp = await fetch('https://api.fonnte.com/get-whatsapp-group', {
            method: 'POST',
            headers: { Authorization: token },
          }).catch(() => null);
          const grpData = grpResp
            ? ((await grpResp.json().catch(() => ({}))) as { data?: Array<{ id?: string; name?: string }> })
            : null;
          const syncedCount = Array.isArray(grpData?.data) ? grpData.data.length : 0;
          errMsg = `${errMsg} (Fonnte currently sees ${syncedCount} synced group(s) on this device — make sure you used the exact @g.us ID from "Sync & Load Groups" and that this device is connected and inside that group).`;
        }
      }

      if (errMsg) {
        return { ok: false, error: errMsg };
      }
      return { ok: true, detail: data.detail || data.process || 'submitted' };
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  app.get('/api/whatsapp/webhook', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'Farrasi Schedule WhatsApp Read-Only Webhook',
      mode: 'read-only',
    });
  });

  app.post('/api/whatsapp/webhook', async (req: Request, res: Response) => {
    const configuredSecret = getFonnteWebhookSecret();
    if (configuredSecret) {
      const candidateRaw =
        (typeof req.query.secret === 'string' && req.query.secret) ||
        (typeof req.query.token === 'string' && req.query.token) ||
        (typeof req.headers['x-webhook-secret'] === 'string' && req.headers['x-webhook-secret']) ||
        '';
      if (!candidateRaw || !timingSafeStringMatch(configuredSecret, candidateRaw.trim())) {
        res.status(401).json({ error: 'Invalid webhook secret.' });
        return;
      }
    }

    if (!getFonnteToken()) {
      res.json({ ok: false, ignored: 'token_not_configured' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    if (body.fromMe === true || body.fromMe === 'true') {
      res.json({ ok: true, ignored: 'self_message' });
      return;
    }

    const rawSender = typeof body.sender === 'string' ? body.sender.trim() : '';
    const rawMember = typeof body.member === 'string' ? body.member.trim() : '';
    const rawName = typeof body.name === 'string' ? body.name.trim() : '';
    const rawInboxId = typeof body.inboxid === 'string' ? body.inboxid.trim() : '';
    const rawTimestamp = typeof body.timestamp === 'string' || typeof body.timestamp === 'number' ? String(body.timestamp) : '';
    const rawMsg =
      (typeof body.message === 'string' && body.message.trim()) ||
      (typeof body.text === 'string' && body.text.trim()) ||
      '';

    if (!rawSender || !rawMsg) {
      res.json({ ok: true, ignored: 'empty_sender_or_message' });
      return;
    }

    // Only read and process messages starting with "/" so casual group/DM messages are ignored
    if (!rawMsg.startsWith('/')) {
      res.json({ ok: true, ignored: 'missing_slash_prefix' });
      return;
    }

    const isGroupChat = rawSender.toLowerCase().includes('@g.us');
    const normalizedSender = normalizeWaTarget(rawSender);
    const normalizedMember = normalizeWaTarget(rawMember);
    const allowedSet = getAllowedWaSenders();

    const isAuthorized =
      allowedSet.size > 0 &&
      (allowedSet.has(normalizedSender) || (Boolean(normalizedMember) && allowedSet.has(normalizedMember)));

    if (!isAuthorized) {
      pushWhatsAppLog({
        direction: 'system',
        status: 'error',
        targetSummary: maskWhatsAppTarget(rawSender),
        summary:
          allowedSet.size === 0
            ? 'Ignored incoming WhatsApp query (set FONNTE_TARGET or FONNTE_ALLOWED_SENDERS in Secrets).'
            : `Blocked unauthorized WhatsApp message from ${maskWhatsAppTarget(rawMember || rawSender)}.`,
      });
      res.json({ ok: true, ignored: 'unauthorized' });
      return;
    }

    const dedupKey = rawInboxId || `${normalizedSender}:${rawTimestamp}:${rawMsg.slice(0, 80)}`;
    if (recentWaWebhookKeys.has(dedupKey)) {
      res.json({ ok: true, ignored: 'duplicate' });
      return;
    }
    recentWaWebhookKeys.add(dedupKey);
    if (recentWaWebhookKeys.size > 300) {
      const oldest = recentWaWebhookKeys.values().next().value;
      if (oldest) recentWaWebhookKeys.delete(oldest);
    }

    const nowMs = Date.now();
    for (let i = pendingWhatsAppMessages.length - 1; i >= 0; i--) {
      if (pendingWhatsAppMessages[i].expiresAtMs <= nowMs) {
        pendingWhatsAppMessages.splice(i, 1);
      }
    }

    const safeText = rawMsg.slice(0, 1000);
    const senderLabel = rawName || maskWhatsAppTarget(rawMember || rawSender);

    if (!isWaBridgeAlive(nowMs)) {
      const looksLikeBotCommand =
        !isGroupChat ||
        safeText.startsWith('/') ||
        /^(cek|cari|search|find|info|bot|tanya)\b/i.test(safeText);
      const lastSent = lastWaOfflineReplyMs.get(rawSender) || 0;
      if (looksLikeBotCommand && nowMs - lastSent > 5 * 60_000) {
        lastWaOfflineReplyMs.set(rawSender, nowMs);
        await sendFonnteMessage({
          target: rawSender,
          inboxId: rawInboxId || undefined,
          message:
            'App bridge is currently offline (no signed-in Editor/Admin browser tab is open).\nPlease open the Farrasi Schedule web app on an office computer to receive live WhatsApp answers.',
        });
      }
      pushWhatsAppLog({
        direction: 'in',
        status: 'error',
        targetSummary: maskWhatsAppTarget(rawSender),
        summary: `"${safeText.slice(0, 60)}" (Bridge offline)`,
      });
      res.json({ ok: true, bridgeOffline: true });
      return;
    }

    if (pendingWhatsAppMessages.length >= 100) {
      pendingWhatsAppMessages.shift();
    }

    pendingWhatsAppMessages.push({
      id: `wa-in-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      replyTarget: rawSender,
      ...(rawInboxId ? { inboxId: rawInboxId } : {}),
      isGroupChat,
      senderNumber: rawMember || rawSender,
      senderName: senderLabel,
      text: safeText,
      receivedAt: new Date().toISOString(),
      expiresAtMs: nowMs + WHATSAPP_MESSAGE_TTL_MS,
    });

    pushWhatsAppLog({
      direction: 'in',
      status: 'sent',
      targetSummary: maskWhatsAppTarget(rawSender),
      summary: `${senderLabel}: ${safeText.slice(0, 90)}`,
    });

    res.json({ ok: true, queued: true });
  });

  app.get('/api/whatsapp/status', requireFirebaseAuth, (_req: AuthenticatedRequest, res: Response) => {
    const tokenConfigured = Boolean(getFonnteToken());
    const targets = getFonnteTargets();
    const allowedSet = getAllowedWaSenders();
    res.json({
      configured: tokenConfigured,
      targetConfigured: targets.length > 0,
      targetCount: targets.length,
      targetPreview: targets.length > 0 ? maskWhatsAppTarget(targets.join(',')) : null,
      allowedConfigured: allowedSet.size > 0,
      allowedCount: allowedSet.size,
      webhookSecretConfigured: Boolean(getFonnteWebhookSecret()),
      bridgeAlive: isWaBridgeAlive(),
      activeBridgeUserEmail: isWaBridgeAlive() ? activeWaBridgeUserEmail : null,
      activeBridgeLastSeenAt: activeWaBridgeLastSeenMs > 0 ? new Date(activeWaBridgeLastSeenMs).toISOString() : null,
      pendingCount: pendingWhatsAppMessages.length,
      logs: whatsappActivityLogs,
    });
  });

  app.post('/api/whatsapp/poll', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const { clientId, active = true } = (req.body || {}) as { clientId?: unknown; active?: unknown };
    const safeClientId = typeof clientId === 'string' ? clientId.trim().slice(0, 80) : '';
    if (!safeClientId) {
      res.status(400).json({ error: 'Missing clientId for WhatsApp bridge poll.' });
      return;
    }

    const nowMs = Date.now();
    const tokenConfigured = Boolean(getFonnteToken());

    if (!active) {
      if (activeWaBridgeClientId === safeClientId) {
        activeWaBridgeClientId = null;
        activeWaBridgeUserEmail = null;
        activeWaBridgeLastSeenMs = 0;
      }
      res.json({
        configured: tokenConfigured,
        isActiveBridgeTab: false,
        messages: [],
      });
      return;
    }

    const leaseExpired = !activeWaBridgeClientId || nowMs - activeWaBridgeLastSeenMs > WHATSAPP_BRIDGE_LEASE_MS;
    if (leaseExpired || activeWaBridgeClientId === safeClientId) {
      activeWaBridgeClientId = safeClientId;
      activeWaBridgeUserEmail = req.firebaseEmail || req.firebaseUid || 'Editor';
      activeWaBridgeLastSeenMs = nowMs;

      const popped = pendingWhatsAppMessages.splice(0, pendingWhatsAppMessages.length);
      res.json({
        configured: tokenConfigured,
        isActiveBridgeTab: true,
        activeBridgeUserEmail,
        messages: popped,
      });
      return;
    }

    res.json({
      configured: tokenConfigured,
      isActiveBridgeTab: false,
      activeBridgeUserEmail,
      messages: [],
    });
  });

  app.post('/api/whatsapp/interpret', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        text,
        senderName = 'Team Member',
        isGroupChat = false,
        snapshot = {},
        compactOrders = [],
        processes = ['Cutting', 'Sewing', 'Finish Good'],
        availableLines = ['Line 1', 'Line 2', 'Line 3'],
      } = (req.body || {}) as {
        text?: unknown;
        senderName?: unknown;
        isGroupChat?: unknown;
        snapshot?: Record<string, unknown>;
        compactOrders?: unknown[];
        processes?: string[];
        availableLines?: string[];
      };

      const trimmedText = typeof text === 'string' ? text.trim().slice(0, 1000) : '';
      if (!trimmedText) {
        res.status(400).json({ error: 'Message text cannot be empty.' });
        return;
      }

      const result = await interpretBotMessage({
        text: trimmedText,
        senderName: typeof senderName === 'string' ? senderName : 'Team Member',
        snapshot,
        compactOrders,
        processes,
        availableLines,
        readOnly: true,
        isGroupChat: Boolean(isGroupChat),
        channelLabel: 'WhatsApp',
      });
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[/api/whatsapp/interpret] Error:', message);
      const isBusy =
        message.includes('503') ||
        message.includes('429') ||
        message.includes('UNAVAILABLE') ||
        message.includes('RESOURCE_EXHAUSTED');
      res.status(isBusy ? 503 : 500).json({
        error: isBusy
          ? 'AI service is temporarily busy. Please try again in a few seconds, or use fast commands like /summary, /overdue, /po <PO>, or type a model name like zainab.'
          : 'Could not process that WhatsApp query right now. Try /help for command examples.',
      });
    }
  });

  app.post('/api/whatsapp/reply', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { target, inboxId, text } = (req.body || {}) as {
      target?: unknown;
      inboxId?: unknown;
      text?: unknown;
    };
    const safeTarget = typeof target === 'string' ? target.trim() : '';
    const safeInboxId = typeof inboxId === 'string' ? inboxId.trim() : '';
    const safeText = typeof text === 'string' ? text.trim() : '';

    if (!safeTarget || !safeText || !/^[0-9a-zA-Z@._+,-]{6,120}$/.test(safeTarget)) {
      res.status(400).json({ error: 'Invalid WhatsApp reply target or empty reply text.' });
      return;
    }

    const allowedSet = getAllowedWaSenders();
    if (!allowedSet.has(normalizeWaTarget(safeTarget))) {
      res.status(403).json({ error: 'Target is not in the authorized WhatsApp allowlist.' });
      return;
    }

    const result = await sendFonnteMessage({
      target: safeTarget,
      inboxId: safeInboxId || undefined,
      message: safeText,
    });

    if (!result.ok) {
      pushWhatsAppLog({
        direction: 'out',
        status: 'error',
        targetSummary: maskWhatsAppTarget(safeTarget),
        summary: `Reply failed: ${result.error || 'Unknown error'}`,
      });
      res.status(502).json({ error: result.error || 'Failed to send WhatsApp reply.' });
      return;
    }

    pushWhatsAppLog({
      direction: 'out',
      status: 'sent',
      targetSummary: maskWhatsAppTarget(safeTarget),
      summary: safeText.slice(0, 110),
    });

    res.json({ ok: true });
  });

  app.post('/api/whatsapp/groups', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const token = getFonnteToken();
    if (!token) {
      res.status(400).json({ error: 'FONNTE_TOKEN is not configured in Settings -> Secrets.' });
      return;
    }

    const { refresh = false } = (req.body || {}) as { refresh?: unknown };

    try {
      if (refresh === true) {
        const fetchResp = await fetch('https://api.fonnte.com/fetch-group', {
          method: 'POST',
          headers: { Authorization: token },
        });
        const fetchPayload = (await fetchResp.json().catch(() => ({}))) as {
          status?: boolean;
          reason?: string;
        };
        if (!fetchResp.ok || fetchPayload.status === false) {
          res.status(502).json({
            error: fetchPayload.reason || `Fonnte fetch-group returned HTTP ${fetchResp.status}`,
          });
          return;
        }
        await new Promise((r) => setTimeout(r, 1200));
      }

      const resp = await fetch('https://api.fonnte.com/get-whatsapp-group', {
        method: 'POST',
        headers: { Authorization: token },
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        status?: boolean;
        reason?: string;
        data?: Array<{ id?: string; name?: string }>;
      };

      if (!resp.ok || payload.status === false) {
        res.status(502).json({
          error: payload.reason || `Fonnte returned HTTP ${resp.status}`,
        });
        return;
      }

      const groups = Array.isArray(payload.data)
        ? payload.data
            .filter((g) => g && typeof g.id === 'string')
            .map((g) => ({
              id: String(g.id),
              name: typeof g.name === 'string' && g.name.trim() ? g.name.trim() : String(g.id),
            }))
        : [];

      res.json({ ok: true, groups });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch WhatsApp groups from Fonnte.',
      });
    }
  });

  app.post('/api/whatsapp/notify', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const token = getFonnteToken();
    if (!token) {
      res.status(400).json({ error: 'FONNTE_TOKEN is not configured in Settings -> Secrets.' });
      return;
    }

    const { text, target } = (req.body || {}) as { text?: unknown; target?: unknown };
    const safeText = typeof text === 'string' ? text.trim().slice(0, 3500) : '';
    if (!safeText) {
      res.status(400).json({ error: 'WhatsApp message text cannot be empty.' });
      return;
    }

    const requestedTarget = typeof target === 'string' ? target.trim() : '';
    const defaultTargets = getFonnteTargets();
    if (requestedTarget) {
      const requestedList = requestedTarget.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
      const allowedSet = new Set(defaultTargets);
      if (requestedList.length === 0 || requestedList.some((entry) => !allowedSet.has(entry))) {
        res.status(403).json({ error: 'Requested target is not in FONNTE_TARGET allowlist.' });
        return;
      }
    }
    const finalTarget = requestedTarget || defaultTargets.join(',');

    if (!finalTarget || !/^[0-9a-zA-Z@._+,-]{6,250}$/.test(finalTarget)) {
      res.status(400).json({
        error: 'No valid WhatsApp target configured. Set FONNTE_TARGET in Settings -> Secrets (e.g., 628123456789 or group ID 120363...@g.us).',
      });
      return;
    }

    const result = await sendFonnteMessage({
      target: finalTarget,
      message: safeText,
    });

    if (!result.ok) {
      pushWhatsAppLog({
        direction: 'out',
        status: 'error',
        targetSummary: maskWhatsAppTarget(finalTarget),
        summary: `Failed: ${result.error || 'Unknown error'}`,
      });
      res.status(502).json({ error: result.error || 'Failed to send WhatsApp message.' });
      return;
    }

    pushWhatsAppLog({
      direction: 'out',
      status: 'sent',
      targetSummary: maskWhatsAppTarget(finalTarget),
      summary: safeText.slice(0, 110),
    });

    res.json({
      ok: true,
      detail: result.detail || 'submitted',
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] ISA Schedule Monitoring running at http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
    void initializeAndPollTelegram();
  });
}

startServer().catch((err) => {
  console.error('[Server] Fatal startup error:', err);
  process.exit(1);
});
