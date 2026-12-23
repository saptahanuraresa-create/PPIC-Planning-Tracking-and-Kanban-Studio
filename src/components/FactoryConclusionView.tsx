import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ProductionOrder,
  DailyConclusionRecord,
  DailyConclusionsMap,
  ConclusionOverallStatus,
  ConclusionSeverity,
  ConclusionChatMessage
} from '../types';
import {
  FactoryDailyConditionSnapshot,
  buildFactoryChatOrdersContext
} from '../utils/factoryConditionHelper';
import { formatLocalDate, parseLocalDate } from '../utils/dateHelper';
import {
  Sparkles,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  AlertOctagon,
  Copy,
  Check,
  Calendar,
  ArrowRight,
  Clock,
  Scissors,
  Layers,
  Activity,
  MessageSquareText,
  Send,
  RotateCcw,
  Zap,
  Square,
  X
} from 'lucide-react';

interface FactoryConclusionViewProps {
  orders: ProductionOrder[];
  dailyConclusions: DailyConclusionsMap;
  liveSnapshot: FactoryDailyConditionSnapshot;
  dashboardRemarksMap?: Record<string, string>;
  boardName?: string;
  isGenerating: boolean;
  generationError: string | null;
  langMode: 'en' | 'id';
  isReadOnly?: boolean;
  onRunDailyCheck: (langOverride?: 'en' | 'id') => void;
  onCancelDailyCheck?: () => void;
  onJumpToOrder?: (order: ProductionOrder) => void;
}

const CHAT_STORAGE_KEY = 'isa_conclusion_chat_v1';

export default function FactoryConclusionView({
  orders,
  dailyConclusions,
  liveSnapshot,
  dashboardRemarksMap = {},
  boardName = 'ISA Production Board',
  isGenerating,
  generationError,
  langMode,
  isReadOnly = false,
  onRunDailyCheck,
  onCancelDailyCheck,
  onJumpToOrder
}: FactoryConclusionViewProps) {
  const todayStr = liveSnapshot.date || formatLocalDate(new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string>(todayStr);
  const [reportLang, setReportLang] = useState<'en' | 'id'>(langMode);
  const [copied, setCopied] = useState(false);

  // Multi-turn Gemini chat state
  const [chatMessages, setChatMessages] = useState<ConclusionChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem(CHAT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.slice(-30);
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [chatInput, setChatInput] = useState('');
  const [isChatStreaming, setIsChatStreaming] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatSpeedMode, setChatSpeedMode] = useState<'balanced' | 'fast'>('balanced');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(chatMessages.slice(-30)));
    } catch {
      // ignore storage quota errors
    }
  }, [chatMessages]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, isChatStreaming]);

  const sortedDates = useMemo(() => {
    const keys = Object.keys(dailyConclusions || {});
    if (!keys.includes(todayStr)) {
      keys.push(todayStr);
    }
    return Array.from(new Set(keys)).sort((a, b) => b.localeCompare(a));
  }, [dailyConclusions, todayStr]);

  const activeDate = dailyConclusions[selectedDateStr] || selectedDateStr === todayStr
    ? selectedDateStr
    : sortedDates[0] || todayStr;

  const selectedRecord: DailyConclusionRecord | undefined = dailyConclusions[activeDate];
  const isViewingToday = activeDate === todayStr;

  const displayMetrics = selectedRecord?.metrics || liveSnapshot;

  const orderLookup = useMemo(() => {
    const map = new Map<string, ProductionOrder>();
    orders.forEach(o => {
      if (o.orderNumber) {
        map.set(o.orderNumber.trim().toUpperCase(), o);
      }
    });
    return map;
  }, [orders]);

  const statusMeta = (status: ConclusionOverallStatus) => {
    if (status === 'Healthy') {
      return {
        badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        banner: 'bg-emerald-50/70 border-emerald-200',
        dot: 'bg-emerald-500',
        icon: <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />,
        label: reportLang === 'id' ? 'Kondisi Sehat' : 'Healthy'
      };
    }
    if (status === 'Critical') {
      return {
        badge: 'bg-rose-100 text-rose-800 border-rose-200',
        banner: 'bg-rose-50/70 border-rose-200',
        dot: 'bg-rose-500',
        icon: <AlertOctagon size={18} className="text-rose-600 shrink-0" />,
        label: reportLang === 'id' ? 'Kritis' : 'Critical'
      };
    }
    return {
      badge: 'bg-amber-100 text-amber-800 border-amber-200',
      banner: 'bg-amber-50/70 border-amber-200',
      dot: 'bg-amber-500',
      icon: <AlertTriangle size={18} className="text-amber-600 shrink-0" />,
      label: reportLang === 'id' ? 'Perlu Pantauan' : 'Watch'
    };
  };

  const severityMeta = (sev: ConclusionSeverity) => {
    if (sev === 'good') {
      return {
        card: 'bg-emerald-50/50 border-emerald-200/80',
        pill: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        dot: 'bg-emerald-500'
      };
    }
    if (sev === 'risk') {
      return {
        card: 'bg-rose-50/50 border-rose-200/80',
        pill: 'bg-rose-100 text-rose-800 border-rose-200',
        dot: 'bg-rose-500'
      };
    }
    return {
      card: 'bg-amber-50/50 border-amber-200/80',
      pill: 'bg-amber-100 text-amber-800 border-amber-200',
      dot: 'bg-amber-500'
    };
  };

  const formatDateNice = (dStr: string) => {
    if (dStr === todayStr) return reportLang === 'id' ? `Hari Ini (${dStr})` : `Today (${dStr})`;
    try {
      return parseLocalDate(dStr).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    } catch {
      return dStr;
    }
  };

  const formatTimeShort = (isoStr?: string) => {
    if (!isoStr) return '';
    try {
      return new Date(isoStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const cleanMarkdownForClipboard = (raw: string): string => {
    return (raw || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(line => {
        let cleaned = line.trim();
        if (!cleaned) return '';
        cleaned = cleaned.replace(/^#{1,6}\s+/, '');
        cleaned = cleaned.replace(/^[-*]\s+/, '• ');
        cleaned = cleaned.replace(/\*\*([^*]+)\*\*/g, '$1');
        cleaned = cleaned.replace(/\*([^*\n]+)\*/g, '$1');
        cleaned = cleaned.replace(/`([^`]+)`/g, '$1');
        return cleaned;
      })
      .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
      .join('\n');
  };

  const handleCopyBriefing = async () => {
    if (!selectedRecord) return;
    const m = selectedRecord.metrics;
    const paceInfo =
      typeof m.requiredDailyPacePcs === 'number' && typeof m.actualDailyPacePcs === 'number'
        ? ` | Pace: Avg ${m.actualDailyPacePcs.toLocaleString()}/d vs Need ${m.requiredDailyPacePcs.toLocaleString()}/d`
        : '';
    const prevInfo = m.previousDayComparison
      ? `Vs ${m.previousDayComparison.previousDate}: ${m.previousDayComparison.completedPcsDelta >= 0 ? '+' : ''}${m.previousDayComparison.completedPcsDelta.toLocaleString()} pcs FG, Overdue ${m.previousDayComparison.overdueLotsDelta >= 0 ? '+' : ''}${m.previousDayComparison.overdueLotsDelta} lots`
      : '';

    const lines: string[] = [
      `ISA DAILY FACTORY CONCLUSION — ${selectedRecord.date}`,
      `Status: ${selectedRecord.overallStatus.toUpperCase()} | Progress: ${m.completionPctPcs}% (${m.completedPcs.toLocaleString()}/${m.activePcs.toLocaleString()} pcs)${paceInfo}`,
      ...(prevInfo ? [prevInfo] : []),
      '',
      cleanMarkdownForClipboard(selectedRecord.headline),
      '',
      'DAILY SUMMARY:',
      cleanMarkdownForClipboard(selectedRecord.conciseReport),
      '',
      'KEY SIGNALS:',
      ...selectedRecord.keyHighlights.map(
        h => `• [${cleanMarkdownForClipboard(h.label)}] ${cleanMarkdownForClipboard(h.detail)}`
      ),
      '',
      'TODAY FLOOR ACTIONS:',
      ...selectedRecord.immediateActions.map(
        a =>
          `• (${a.owner}) ${cleanMarkdownForClipboard(a.action)}${
            a.poRefs.length ? ` [${a.poRefs.join(', ')}]` : ''
          }`
      )
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.warn('Clipboard copy failed:', e);
    }
  };

  const handleRunOrSwitchLang = (targetLang: 'en' | 'id') => {
    setReportLang(targetLang);
    setSelectedDateStr(todayStr);
    onRunDailyCheck(targetLang);
  };

  const compactOrdersContext = useMemo(
    () => buildFactoryChatOrdersContext(orders, liveSnapshot.monthId, dashboardRemarksMap),
    [orders, liveSnapshot.monthId, dashboardRemarksMap]
  );

  const extractReferencedOrders = (text: string): ProductionOrder[] => {
    if (!text) return [];
    const found: ProductionOrder[] = [];
    const seen = new Set<string>();
    const upperText = text.toUpperCase();
    orderLookup.forEach((order, poKey) => {
      if (poKey.length >= 3 && upperText.includes(poKey) && !seen.has(order.id)) {
        seen.add(order.id);
        found.push(order);
      }
    });
    return found.slice(0, 6);
  };

  const renderInlineMarkdown = (line: string, keyPrefix: string): React.ReactNode[] => {
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
    return tokens.map((tok, i) => {
      if (!tok) return null;
      if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
        const inner = tok.slice(2, -2);
        const matchedOrd = orderLookup.get(inner.trim().toUpperCase());
        if (matchedOrd && onJumpToOrder) {
          return (
            <button
              key={`${keyPrefix}-bpo-${i}`}
              type="button"
              onClick={() => onJumpToOrder(matchedOrd)}
              className="font-black text-indigo-700 hover:text-indigo-900 bg-indigo-50/90 hover:bg-indigo-100 px-1.5 py-0.2 rounded-md border border-indigo-200/80 transition-colors cursor-pointer inline"
              title={`Open ${matchedOrd.orderNumber} (${matchedOrd.styleCode}) on Kanban`}
            >
              {inner}
            </button>
          );
        }
        return (
          <strong key={`${keyPrefix}-b-${i}`} className="font-extrabold text-slate-900">
            {inner}
          </strong>
        );
      }
      if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
        const inner = tok.slice(1, -1);
        return (
          <code
            key={`${keyPrefix}-c-${i}`}
            className="px-1.5 py-0.2 mx-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200/80 font-mono text-[10.5px] font-bold"
          >
            {inner}
          </code>
        );
      }
      if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
        const inner = tok.slice(1, -1);
        return (
          <em key={`${keyPrefix}-i-${i}`} className="italic text-slate-700 font-semibold">
            {inner}
          </em>
        );
      }
      return <React.Fragment key={`${keyPrefix}-t-${i}`}>{tok}</React.Fragment>;
    });
  };

  const renderFormattedChatMessage = (text: string): React.ReactNode => {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const blocks: React.ReactNode[] = [];
    let idx = 0;

    while (idx < lines.length) {
      const rawLine = lines[idx];
      const trimmed = rawLine.trim();

      if (!trimmed) {
        idx += 1;
        continue;
      }

      // Horizontal rule
      if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
        blocks.push(<hr key={`hr-${idx}`} className="border-slate-200/90 my-1.5" />);
        idx += 1;
        continue;
      }

      // Markdown table block
      if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
        const tableLines: string[] = [];
        while (idx < lines.length && lines[idx].trim().startsWith('|') && lines[idx].trim().endsWith('|')) {
          tableLines.push(lines[idx].trim());
          idx += 1;
        }
        const parseRow = (rowStr: string) =>
          rowStr
            .slice(1, -1)
            .split('|')
            .map(c => c.trim());
        const headerCells = tableLines[0] ? parseRow(tableLines[0]) : [];
        const hasSep = tableLines[1] && /^\|?[\s:-]+\|/.test(tableLines[1]);
        const bodyRows = (hasSep ? tableLines.slice(2) : tableLines.slice(1)).map(parseRow);

        blocks.push(
          <div key={`tbl-${idx}`} className="overflow-x-auto rounded-xl border border-slate-200 my-1.5">
            <table className="w-full text-left border-collapse text-[10.5px]">
              {headerCells.length > 0 && (
                <thead className="bg-slate-100/90 border-b border-slate-200">
                  <tr>
                    {headerCells.map((hc, hIdx) => (
                      <th key={hIdx} className="px-2 py-1.5 font-black text-slate-800 whitespace-nowrap">
                        {renderInlineMarkdown(hc, `th-${idx}-${hIdx}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody className="divide-y divide-slate-100 bg-white">
                {bodyRows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-2 py-1.5 text-slate-700 font-medium">
                        {renderInlineMarkdown(cell, `td-${idx}-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // Markdown headings (### Heading)
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        blocks.push(
          <div
            key={`h-${idx}`}
            className="text-[11px] font-black text-indigo-950 uppercase tracking-wide pt-1.5 pb-0.5 border-b border-indigo-100/80"
          >
            {renderInlineMarkdown(headingMatch[2], `hd-${idx}`)}
          </div>
        );
        idx += 1;
        continue;
      }

      // Standalone bold section title (e.g. **Sudah Selesai (*Finish Good*):**)
      const isStandaloneSection =
        /^\*\*[^*]+\*\*:?$/.test(trimmed) ||
        (/^\*\*.+:$/.test(trimmed) && !trimmed.startsWith('* '));
      if (isStandaloneSection) {
        const cleanTitle = trimmed.replace(/^\*\*/, '').replace(/\*\*:?$/, '').replace(/:$/, '');
        blocks.push(
          <div
            key={`sh-${idx}`}
            className="text-[11px] font-black text-slate-900 bg-slate-100/80 border border-slate-200/70 rounded-lg px-2.5 py-1 mt-1.5"
          >
            {renderInlineMarkdown(cleanTitle, `sh-${idx}`)}
          </div>
        );
        idx += 1;
        continue;
      }

      // Unordered bullet list block (* ..., - ..., • ...)
      if (/^[-*•]\s+/.test(trimmed)) {
        const items: { indent: boolean; content: string; lineIdx: number }[] = [];
        while (idx < lines.length) {
          const curRaw = lines[idx];
          const curTrim = curRaw.trim();
          const m = curTrim.match(/^[-*•]\s+(.+)$/);
          if (!m) break;
          items.push({
            indent: /^\s{2,}/.test(curRaw),
            content: m[1],
            lineIdx: idx
          });
          idx += 1;
        }
        blocks.push(
          <ul key={`ul-${idx}`} className="space-y-1.5 pl-0.5">
            {items.map((it) => (
              <li
                key={`li-${it.lineIdx}`}
                className={`flex items-start gap-2 leading-relaxed ${it.indent ? 'pl-3.5' : ''}`}
              >
                <span
                  className={`rounded-full shrink-0 mt-[6px] ${
                    it.indent ? 'w-1 h-1 bg-slate-400' : 'w-1.5 h-1.5 bg-indigo-500'
                  }`}
                />
                <span className="flex-1 text-slate-700">
                  {renderInlineMarkdown(it.content, `li-${it.lineIdx}`)}
                </span>
              </li>
            ))}
          </ul>
        );
        continue;
      }

      // Numbered list block (1. ..., 2. ...)
      if (/^\d+\.\s+/.test(trimmed)) {
        const items: { num: string; content: string; lineIdx: number }[] = [];
        while (idx < lines.length) {
          const curTrim = lines[idx].trim();
          const m = curTrim.match(/^(\d+)\.\s+(.+)$/);
          if (!m) break;
          items.push({ num: m[1], content: m[2], lineIdx: idx });
          idx += 1;
        }
        blocks.push(
          <ol key={`ol-${idx}`} className="space-y-1.5 pl-0.5">
            {items.map((it) => (
              <li key={`oli-${it.lineIdx}`} className="flex items-start gap-2 leading-relaxed">
                <span className="text-[10.5px] font-black text-indigo-600 tabular-nums shrink-0 mt-[1px]">
                  {it.num}.
                </span>
                <span className="flex-1 text-slate-700">
                  {renderInlineMarkdown(it.content, `oli-${it.lineIdx}`)}
                </span>
              </li>
            ))}
          </ol>
        );
        continue;
      }

      // Normal paragraph
      blocks.push(
        <p key={`p-${idx}`} className="leading-relaxed text-slate-700">
          {renderInlineMarkdown(trimmed, `p-${idx}`)}
        </p>
      );
      idx += 1;
    }

    return <div className="space-y-2">{blocks}</div>;
  };

  const renderConciseReport = (rawText: string): React.ReactNode => {
    const trimmed = (rawText || '').trim();
    if (!trimmed) return null;

    // If report already uses markdown bullets or multi-line blocks, render via formatted markdown renderer
    const hasStructuredLines = /\n/.test(trimmed) || /^[-*•]\s+/.test(trimmed);
    if (hasStructuredLines) {
      return (
        <div className="text-[13px] leading-relaxed">
          {renderFormattedChatMessage(trimmed)}
        </div>
      );
    }

    // Legacy single-paragraph fallback: split into crisp scannable sentences with emphasized metrics
    const sentences = trimmed
      .split(/(?<=[.!?])\s+(?=[A-Z])/)
      .map(s => s.trim())
      .filter(Boolean);

    const emphasizeSentence = (sentence: string, sIdx: number): React.ReactNode[] => {
      const parts = sentence.split(
        /(\bLine\s*[12]\b|\bCutting\b|\bSewing\b|\bFinish\s*Good\b|\b\d+(?:[.,]\d+)?%|\b\d{4}-\d{2}-\d{2}\b|\b\d+(?:[.,]\d+)?(?:–\d+(?:[.,]\d+)?)?\s*(?:pcs|lot|overdue|hari kerja|workdays)\b)/gi
      );
      return parts.map((part, pIdx) => {
        if (!part) return null;
        if (
          /^(Line\s*[12]|Cutting|Sewing|Finish\s*Good|\d+(?:[.,]\d+)?%|\d{4}-\d{2}-\d{2}|\d+(?:[.,]\d+)?(?:–\d+(?:[.,]\d+)?)?\s*(?:pcs|lot|overdue|hari kerja|workdays))$/i.test(
            part
          )
        ) {
          const isRisk = /overdue/i.test(part);
          return (
            <span
              key={`seg-${sIdx}-${pIdx}`}
              className={
                isRisk
                  ? 'font-extrabold text-rose-700 bg-rose-50 px-1 py-0.2 rounded'
                  : 'font-extrabold text-slate-900'
              }
            >
              {part}
            </span>
          );
        }
        return <React.Fragment key={`seg-${sIdx}-${pIdx}`}>{part}</React.Fragment>;
      });
    };

    return (
      <ul className="space-y-2.5">
        {sentences.map((sent, sIdx) => (
          <li
            key={`crs-${sIdx}`}
            className="flex items-start gap-2.5 bg-white/85 border border-slate-200/70 rounded-xl px-3.5 py-2.5 shadow-3xs"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0 mt-[7px]" />
            <span className="text-[13px] font-medium text-slate-700 leading-relaxed">
              {emphasizeSentence(sent, sIdx)}
            </span>
          </li>
        ))}
      </ul>
    );
  };

  const handleSendChatMessage = async (overrideText?: string) => {
    const trimmed = (overrideText ?? chatInput).trim();
    if (!trimmed || isChatStreaming) return;

    const userMsg: ConclusionChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      createdAt: new Date().toISOString()
    };

    const assistantId = `m-${Date.now() + 1}`;
    const placeholderAssistant: ConclusionChatMessage = {
      id: assistantId,
      role: 'model',
      text: '',
      createdAt: new Date().toISOString(),
      modelUsed: chatSpeedMode === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen'
    };

    const historyForRequest = chatMessages.map(m => ({
      role: m.role,
      text: m.text
    }));

    setChatMessages(prev => [...prev, userMsg, placeholderAssistant]);
    if (!overrideText) setChatInput('');
    setChatError(null);
    setIsChatStreaming(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch('/api/conclusion/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          history: historyForRequest,
          snapshot: liveSnapshot,
          selectedReport: selectedRecord || null,
          compactOrders: compactOrdersContext,
          langMode: reportLang,
          boardName,
          speedMode: chatSpeedMode
        })
      });

      if (!response.ok) {
        let errText = `Server error (${response.status})`;
        try {
          const errJson = await response.json();
          if (errJson?.error) errText = errJson.error;
        } catch {
          // ignore json parse failure
        }
        throw new Error(errText);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Streaming response unavailable.');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const evt of events) {
          const dataLine = evt
            .split('\n')
            .find(line => line.startsWith('data: '));
          if (!dataLine) continue;
          const jsonPart = dataLine.slice(6).trim();
          if (!jsonPart) continue;
          let streamErrorMsg: string | null = null;
          try {
            const payload = JSON.parse(jsonPart);
            if (payload.error) {
              streamErrorMsg = String(payload.error);
            } else if (typeof payload.text === 'string' && payload.text.length > 0) {
              accumulated += payload.text;
              setChatMessages(prev =>
                prev.map(msg =>
                  msg.id === assistantId ? { ...msg, text: accumulated } : msg
                )
              );
            }
          } catch {
            // ignore partial SSE JSON frames
          }
          if (streamErrorMsg) {
            throw new Error(streamErrorMsg);
          }
        }
      }

      if (!accumulated.trim()) {
        setChatMessages(prev =>
          prev.map(msg =>
            msg.id === assistantId
              ? {
                  ...msg,
                  text:
                    reportLang === 'id'
                      ? 'Maaf, tidak ada respons yang diterima. Silakan coba lagi.'
                      : 'Sorry, no response was received. Please try again.'
                }
              : msg
          )
        );
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setChatMessages(prev =>
          prev
            .map(m =>
              m.id === assistantId && m.text.trim()
                ? { ...m, text: `${m.text}\n\n_(${reportLang === 'id' ? 'Dihentikan' : 'Stopped'})_` }
                : m
            )
            .filter(m => !(m.id === assistantId && !m.text.trim()))
        );
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      setChatError(msg);
      setChatMessages(prev => prev.filter(m => !(m.id === assistantId && !m.text)));
    } finally {
      setIsChatStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleStopChat = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsChatStreaming(false);
  };

  const handleClearChat = () => {
    abortControllerRef.current?.abort();
    setChatMessages([]);
    setChatError(null);
    setIsChatStreaming(false);
    try {
      localStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const quickPrompts = useMemo(() => {
    if (reportLang === 'id') {
      return [
        'PO mana saja yang sedang overdue & paling prioritas hari ini?',
        'Bagaimana keseimbangan beban Line 1, Line 2 & Line 3 bulan ini?',
        'Cek tumpukan Cutting ke Sewing & order yang jatuh tempo ≤24 jam.',
        'Apa fokus aksi shift hari ini agar target FG tercapai?'
      ];
    }
    return [
      'Which POs are overdue and highest priority today?',
      'How is Line 1, Line 2 & Line 3 workload balanced this month?',
      'Check Cutting to Sewing handoffs & orders due within 24h.',
      'What should be our top floor actions for today’s shift?'
    ];
  }, [reportLang]);

  const currentStatusMeta = selectedRecord ? statusMeta(selectedRecord.overallStatus) : null;

  return (
    <div id="factory-conclusion-view" className="flex flex-col space-y-6 animate-in fade-in duration-300">
      {/* Top Control & Daily Check Header */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 shrink-0 mt-0.5">
            <Sparkles size={20} className="stroke-[2.2]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-slate-900 font-black text-base uppercase tracking-tight">
                Daily Factory Conclusion
              </h2>
              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                {liveSnapshot.dayStatus}
              </span>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100 tabular-nums">
                {liveSnapshot.remainingWorkdaysInMonth} workdays left in {liveSnapshot.monthId}
              </span>
            </div>
            <p className="text-xs font-semibold text-slate-500 mt-1">
              Automated daily operational check reviewing delivery progress, line balance, stage bottlenecks, and urgent risks.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Language switcher */}
          <div className="bg-slate-50 p-1 rounded-xl flex items-center border border-slate-200 h-[36px]">
            <button
              type="button"
              onClick={() => setReportLang('en')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase transition-all cursor-pointer ${
                reportLang === 'en'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setReportLang('id')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase transition-all cursor-pointer ${
                reportLang === 'id'
                  ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              ID
            </button>
          </div>

          {selectedRecord && (
            <button
              type="button"
              onClick={handleCopyBriefing}
              className="flex items-center gap-1.5 px-3.5 h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-extrabold transition-all cursor-pointer shadow-3xs"
            >
              {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} className="text-slate-500" />}
              <span>{copied ? 'Copied' : 'Copy Briefing'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={isGenerating}
            onClick={() => handleRunOrSwitchLang(reportLang)}
            className="flex items-center gap-1.5 px-4 h-[36px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-extrabold transition-all cursor-pointer shadow-xs border border-slate-950"
          >
            <RefreshCw size={13} className={isGenerating ? 'animate-spin' : ''} />
            <span>
              {isGenerating
                ? 'Checking Factory...'
                : dailyConclusions[todayStr]
                  ? 'Re-check Today'
                  : "Run Today's Check"}
            </span>
          </button>

          {isGenerating && onCancelDailyCheck && (
            <button
              type="button"
              onClick={onCancelDailyCheck}
              className="flex items-center gap-1.5 px-3 h-[36px] rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold transition-all cursor-pointer shadow-3xs"
              title="Cancel AI daily check"
            >
              <X size={13} className="stroke-[2.5]" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content Grid: 2 cols report + 1 col daily log */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left 2 Columns: Selected Day Conclusion & Metrics */}
        <div className="lg:col-span-2 flex flex-col space-y-5">
          {/* Error Banner */}
          {generationError && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-3 text-rose-800">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-rose-600" />
              <div className="text-xs font-semibold">
                <p className="font-extrabold">Could not refresh daily conclusion</p>
                <p className="mt-0.5 text-rose-700">{generationError}</p>
              </div>
            </div>
          )}

          {/* Main Concise AI Report Card */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-5">
            {isGenerating && isViewingToday && !selectedRecord ? (
              <div className="py-12 flex flex-col items-center justify-center text-center space-y-3">
                <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600">
                  <Sparkles size={24} className="animate-pulse" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-black text-slate-900">Analyzing today&apos;s factory condition...</p>
                  <p className="text-xs font-semibold text-slate-500">
                    Reviewing {liveSnapshot.activeLots} active lots ({liveSnapshot.activePcs.toLocaleString()} pcs), line balance, and delivery bottlenecks.
                  </p>
                </div>
                {onCancelDailyCheck && (
                  <button
                    type="button"
                    onClick={onCancelDailyCheck}
                    className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold cursor-pointer transition-all"
                  >
                    <X size={13} />
                    <span>Cancel Check</span>
                  </button>
                )}
              </div>
            ) : !selectedRecord ? (
              <div className="py-10 flex flex-col items-center justify-center text-center space-y-3">
                <div className="p-3 rounded-2xl bg-slate-100 text-slate-500">
                  <Calendar size={22} />
                </div>
                <div className="space-y-1 max-w-md">
                  <p className="text-sm font-black text-slate-900">No report saved yet for {formatDateNice(activeDate)}</p>
                  <p className="text-xs font-semibold text-slate-500">
                    Click &ldquo;Run Today&apos;s Check&rdquo; above to generate a concise executive briefing from today&apos;s live production data.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => handleRunOrSwitchLang(reportLang)}
                  className="mt-1 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold cursor-pointer transition-all shadow-xs"
                >
                  Generate Today&apos;s Conclusion
                </button>
              </div>
            ) : (
              <>
                {/* Condition Banner & Headline */}
                <div className={`rounded-2xl border p-4.5 ${currentStatusMeta?.banner}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      {currentStatusMeta?.icon}
                      <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${currentStatusMeta?.badge}`}>
                        {selectedRecord.overallStatus} • {currentStatusMeta?.label}
                      </span>
                      <span className="text-[11px] font-bold text-slate-600">
                        {formatDateNice(selectedRecord.date)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
                      <Clock size={12} />
                      <span>Updated {formatTimeShort(selectedRecord.generatedAt)}</span>
                      {selectedRecord.langMode && (
                        <span className="px-1.5 py-0.5 rounded-md bg-white/80 border border-slate-200 text-[9px] font-black uppercase">
                          {selectedRecord.langMode}
                        </span>
                      )}
                    </div>
                  </div>
                  <h3 className="text-base font-black text-slate-900 leading-snug">
                    {selectedRecord.headline}
                  </h3>
                </div>

                {/* Concise Report Narrative */}
                <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-4.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[9.5px] font-black uppercase tracking-widest text-slate-400">
                      Daily Concise Report
                    </span>
                    <span className="text-[9.5px] font-bold text-slate-400 tabular-nums">
                      {selectedRecord.metrics.remainingWorkdaysInMonth} workdays left • {selectedRecord.metrics.completionPctPcs}% FG
                    </span>
                  </div>
                  {renderConciseReport(selectedRecord.conciseReport)}
                </div>

                {/* Two-Column Highlights & Immediate Actions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Key Condition Highlights */}
                  <div className="space-y-2.5">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                      <Activity size={12} className="text-indigo-500" />
                      <span>Key Condition Signals ({selectedRecord.keyHighlights.length})</span>
                    </h4>
                    <div className="space-y-2">
                      {selectedRecord.keyHighlights.map((item, idx) => {
                        const sMeta = severityMeta(item.severity);
                        return (
                          <div key={idx} className={`rounded-xl border p-3 space-y-1 ${sMeta.card}`}>
                            <div className="flex items-center gap-2">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${sMeta.dot}`} />
                              <span className={`text-[9.5px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${sMeta.pill}`}>
                                {item.label}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-slate-700 leading-snug pl-4">
                              {item.detail}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Immediate Shift Actions */}
                  <div className="space-y-2.5">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                      <ArrowRight size={12} className="text-slate-600" />
                      <span>Priority Floor Actions ({selectedRecord.immediateActions.length})</span>
                    </h4>
                    <div className="space-y-2">
                      {selectedRecord.immediateActions.map((act, idx) => (
                        <div key={idx} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 shadow-3xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[9.5px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-900 text-white">
                              {act.owner}
                            </span>
                            <span className="text-[10px] font-black text-slate-400">#{idx + 1}</span>
                          </div>
                          <p className="text-xs font-semibold text-slate-800 leading-snug">
                            {act.action}
                          </p>
                          {act.poRefs && act.poRefs.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {act.poRefs.map((po, pIdx) => {
                                const matchedOrder = orderLookup.get(po.trim().toUpperCase());
                                return matchedOrder && onJumpToOrder ? (
                                  <button
                                    key={pIdx}
                                    type="button"
                                    onClick={() => onJumpToOrder(matchedOrder)}
                                    className="text-[10px] font-black px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-pointer transition-colors"
                                    title="Locate PO on Kanban"
                                  >
                                    {po}
                                  </button>
                                ) : (
                                  <span
                                    key={pIdx}
                                    className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200"
                                  >
                                    {po}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Verified Factory Condition Telemetry Strip (for selected report date or live) */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                Verified Factory Snapshot ({selectedRecord ? selectedRecord.date : todayStr})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {displayMetrics.previousDayComparison && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 tabular-nums">
                    vs {displayMetrics.previousDayComparison.previousDate}:{' '}
                    <span className={displayMetrics.previousDayComparison.completedPcsDelta >= 0 ? 'text-emerald-700 font-black' : 'text-rose-700 font-black'}>
                      {displayMetrics.previousDayComparison.completedPcsDelta >= 0 ? '+' : ''}
                      {displayMetrics.previousDayComparison.completedPcsDelta.toLocaleString()} pcs FG
                    </span>
                  </span>
                )}
                <span className="text-[10px] font-bold text-slate-500">
                  Scope: {displayMetrics.monthId}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                    Month FG Progress
                  </span>
                  {typeof displayMetrics.paceDeltaPct === 'number' && (
                    <span
                      className={`text-[9px] font-black px-1.5 py-0.2 rounded border ${
                        displayMetrics.paceDeltaPct >= 0
                          ? 'bg-emerald-100/80 text-emerald-800 border-emerald-200'
                          : 'bg-amber-100/80 text-amber-800 border-amber-200'
                      }`}
                      title={`Expected ${displayMetrics.expectedPctByWorkdays ?? 0}% by elapsed workdays`}
                    >
                      {displayMetrics.paceDeltaPct >= 0 ? '+' : ''}
                      {displayMetrics.paceDeltaPct}% pace
                    </span>
                  )}
                </div>
                <span className="text-lg font-black text-slate-900 block mt-0.5">
                  {displayMetrics.completionPctPcs}%
                </span>
                <span className="text-[10px] font-bold text-slate-500 block">
                  {displayMetrics.completedPcs.toLocaleString()} / {displayMetrics.activePcs.toLocaleString()} pcs
                </span>
                {typeof displayMetrics.requiredDailyPacePcs === 'number' &&
                  typeof displayMetrics.actualDailyPacePcs === 'number' && (
                    <span className="text-[9.5px] font-bold text-indigo-700 block mt-1">
                      Need ~{displayMetrics.requiredDailyPacePcs.toLocaleString()}/d · Avg {displayMetrics.actualDailyPacePcs.toLocaleString()}/d
                    </span>
                  )}
              </div>

              <div className={`border rounded-2xl p-3 ${
                displayMetrics.overdueCount > 0 ? 'bg-rose-50/70 border-rose-200' : 'bg-emerald-50/50 border-emerald-200/70'
              }`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[9px] font-black uppercase tracking-wider text-slate-500 block">
                    Overdue Target
                  </span>
                  {displayMetrics.previousDayComparison && displayMetrics.previousDayComparison.overdueLotsDelta !== 0 && (
                    <span
                      className={`text-[9px] font-black px-1.5 py-0.2 rounded border ${
                        displayMetrics.previousDayComparison.overdueLotsDelta > 0
                          ? 'bg-rose-100 text-rose-800 border-rose-200'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      }`}
                    >
                      {displayMetrics.previousDayComparison.overdueLotsDelta > 0 ? '+' : ''}
                      {displayMetrics.previousDayComparison.overdueLotsDelta} vs prev
                    </span>
                  )}
                </div>
                <span className={`text-lg font-black block mt-0.5 ${
                  displayMetrics.overdueCount > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}>
                  {displayMetrics.overdueCount} lots
                </span>
                <span className="text-[10px] font-bold text-slate-600">
                  {displayMetrics.overduePcs.toLocaleString()} pcs • {displayMetrics.dueTodayOrTomorrowCount} due ≤24h
                </span>
              </div>

              <div className="bg-sky-50/60 border border-sky-200/70 rounded-2xl p-3">
                <span className="text-[9px] font-black uppercase tracking-wider text-sky-800/80 flex items-center gap-1">
                  <Scissors size={10} />
                  <span>Cutting / Pre-Sew WIP</span>
                </span>
                <span className="text-lg font-black text-sky-950 block mt-0.5">
                  {displayMetrics.cuttingLots} lots
                </span>
                <span className="text-[10px] font-bold text-sky-800/80">
                  {displayMetrics.cuttingPcs.toLocaleString()} pcs ({displayMetrics.nearDueBottleneckCount} near-due ≤5d)
                </span>
              </div>

              <div className="bg-amber-50/60 border border-amber-200/70 rounded-2xl p-3">
                <span className="text-[9px] font-black uppercase tracking-wider text-amber-800/80 flex items-center gap-1">
                  <Layers size={10} />
                  <span>Sewing WIP</span>
                </span>
                <span className="text-lg font-black text-amber-950 block mt-0.5">
                  {displayMetrics.sewingLots} lots
                </span>
                <span className="text-[10px] font-bold text-amber-800/80">
                  {displayMetrics.sewingPcs.toLocaleString()} pcs active
                </span>
              </div>
            </div>

            {displayMetrics.monthlyLoadBreakdown && displayMetrics.monthlyLoadBreakdown.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[9.5px] font-black uppercase tracking-wider text-slate-400 mr-1">
                  Multi-Month Load:
                </span>
                {displayMetrics.monthlyLoadBreakdown.map((mb) => {
                  const isCurrent = mb.monthId === displayMetrics.monthId;
                  return (
                    <span
                      key={mb.monthId}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border tabular-nums ${
                        isCurrent
                          ? 'bg-indigo-50 border-indigo-200 text-indigo-800 font-extrabold'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      {mb.monthId}: {mb.totalLots} lots ({mb.totalPcs.toLocaleString()} pcs)
                    </span>
                  );
                })}
              </div>
            )}

            {/* Line Balance (Line 1, 2 & 3) */}
            {displayMetrics.lineSummary && displayMetrics.lineSummary.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {displayMetrics.lineSummary.map((line) => {
                  const pct = line.pcs > 0 ? Math.round((line.completedPcs / line.pcs) * 100) : 0;
                  return (
                    <div key={line.line} className="bg-slate-50/80 border border-slate-200/70 rounded-2xl p-3 space-y-1.5 tabular-nums">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-black text-slate-800">{line.line}</span>
                        <div className="flex items-center gap-2">
                          {line.overdueCount > 0 && (
                            <span className="text-[9.5px] font-black px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-700 border border-rose-200">
                              {line.overdueCount} overdue
                            </span>
                          )}
                          <span className="font-extrabold text-slate-700">{pct}% FG</span>
                        </div>
                      </div>
                      <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-indigo-600 rounded-full transition-all"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] font-bold text-slate-500">
                        <span>{line.completedPcs.toLocaleString()} / {line.pcs.toLocaleString()} pcs</span>
                        <span>{line.lots} lots</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Multi-Turn AI Advisor Chat + Daily Condition Check History */}
        <div className="lg:col-span-1 flex flex-col space-y-5">
          {/* Interactive Multi-Turn Gemini Factory Advisor Chatbot */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs flex flex-col overflow-hidden">
            {/* Chat Header */}
            <div className="px-4.5 py-3.5 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-indigo-50/40 to-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-slate-900 text-indigo-300 shrink-0 shadow-3xs">
                  <MessageSquareText size={15} className="stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wide truncate">
                    Ask Factory AI
                  </h3>
                  <p className="text-[10px] font-bold text-slate-500 truncate">
                    PPIC &amp; Floor Advisor
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <div
                  className="bg-slate-100 p-0.5 rounded-lg border border-slate-200 flex items-center text-[9px] font-black uppercase"
                  title="Select response speed"
                >
                  <button
                    type="button"
                    onClick={() => setChatSpeedMode('balanced')}
                    className={`px-2 py-1 rounded-md transition-all cursor-pointer ${
                      chatSpeedMode === 'balanced'
                        ? 'bg-white text-slate-900 shadow-3xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Deep
                  </button>
                  <button
                    type="button"
                    onClick={() => setChatSpeedMode('fast')}
                    className={`px-2 py-1 rounded-md transition-all cursor-pointer flex items-center gap-0.5 ${
                      chatSpeedMode === 'fast'
                        ? 'bg-white text-indigo-700 shadow-3xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Zap size={9} />
                    <span>Fast</span>
                  </button>
                </div>

                {chatMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearChat}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition-all cursor-pointer"
                    title="Start new conversation"
                  >
                    <RotateCcw size={12} />
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Conversation Thread */}
            <div
              ref={chatScrollRef}
              className="h-[430px] overflow-y-auto p-3.5 space-y-3.5 bg-slate-50/40"
            >
              {chatMessages.length === 0 ? (
                <div className="space-y-3 py-2">
                  <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 text-xs text-slate-600 leading-relaxed shadow-3xs">
                    <span className="font-black text-slate-900 block mb-1">
                      {reportLang === 'id'
                        ? 'Tanyakan kondisi pabrik hari ini'
                        : 'Ask follow-up questions about today’s condition'}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      {reportLang === 'id'
                        ? `Terhubung ke ${orders.filter(o => !o.isArchived).length} data PO aktif (${liveSnapshot.monthId}) dan laporan kesimpulan terpilih.`
                        : `Grounded in ${orders.filter(o => !o.isArchived).length} live POs (${liveSnapshot.monthId}) and the selected daily briefing.`}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 px-1 block">
                      {reportLang === 'id' ? 'Pertanyaan Cepat' : 'Quick Questions'}
                    </span>
                    {quickPrompts.map((promptText, qIdx) => (
                      <button
                        key={qIdx}
                        type="button"
                        disabled={isChatStreaming}
                        onClick={() => handleSendChatMessage(promptText)}
                        className="w-full text-left px-3 py-2 rounded-xl bg-white hover:bg-indigo-50/70 border border-slate-200 hover:border-indigo-200 text-[11px] font-bold text-slate-700 hover:text-indigo-900 transition-all cursor-pointer shadow-3xs"
                      >
                        {promptText}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                chatMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const matchedPOs = !isUser ? extractReferencedOrders(msg.text) : [];
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[95%] rounded-2xl px-3.5 py-2.5 text-[11.5px] shadow-3xs ${
                          isUser
                            ? 'bg-slate-900 text-white rounded-tr-sm font-semibold whitespace-pre-wrap leading-relaxed'
                            : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm font-medium'
                        }`}
                      >
                        {msg.text ? (
                          isUser ? (
                            msg.text
                          ) : (
                            renderFormattedChatMessage(msg.text)
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-slate-400 font-bold py-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce" />
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:120ms]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:240ms]" />
                          </span>
                        )}
                      </div>

                      {matchedPOs.length > 0 && onJumpToOrder && (
                        <div className="flex flex-wrap gap-1 mt-1.5 max-w-[92%]">
                          {matchedPOs.map((ord) => (
                            <button
                              key={ord.id}
                              type="button"
                              onClick={() => onJumpToOrder(ord)}
                              className="text-[9.5px] font-black px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-pointer transition-colors"
                              title={`Open ${ord.orderNumber} (${ord.styleCode}) on Kanban`}
                            >
                              {ord.orderNumber} →
                            </button>
                          ))}
                        </div>
                      )}

                      <span className="text-[9px] font-bold text-slate-400 mt-1 px-1">
                        {isUser ? 'You' : 'PPIC Advisor'} • {formatTimeShort(msg.createdAt)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {/* Chat Error & Composer */}
            {chatError && (
              <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-[11px] font-bold text-rose-700 flex items-center gap-2">
                <AlertTriangle size={13} className="shrink-0" />
                <span className="truncate">{chatError}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChatMessage();
              }}
              className="p-3 border-t border-slate-200 bg-white flex items-end gap-2"
            >
              <textarea
                rows={1}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && isChatStreaming) {
                    e.preventDefault();
                    handleStopChat();
                    return;
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!isChatStreaming) handleSendChatMessage();
                  }
                }}
                placeholder={
                  isChatStreaming
                    ? reportLang === 'id'
                      ? 'AI sedang menjawab... (tekan Stop untuk batal)'
                      : 'AI is answering... (click Stop to cancel)'
                    : reportLang === 'id'
                      ? 'Tanya PO, Line 1/2/3, Cutting/Sewing...'
                      : 'Ask about POs, Line 1/2/3, bottlenecks...'
                }
                className="flex-1 resize-none bg-slate-50 border border-slate-200 focus:border-indigo-400 focus:bg-white rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 outline-none max-h-24"
              />
              {isChatStreaming ? (
                <button
                  type="button"
                  onClick={handleStopChat}
                  className="h-[34px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0 shadow-3xs"
                  title="Stop AI response"
                >
                  <Square size={10} className="fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!chatInput.trim()}
                  className="h-[34px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-black text-xs flex items-center justify-center transition-all cursor-pointer shrink-0"
                  title="Send message"
                >
                  <Send size={13} />
                </button>
              )}
            </form>
          </div>

          {/* Daily Condition Check History */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                  Daily Check Archive
                </span>
                <h3 className="text-sm font-black text-slate-900 mt-0.5">
                  Condition History ({Object.keys(dailyConclusions).length})
                </h3>
              </div>
              {isReadOnly && (
                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                  Read-Only
                </span>
              )}
            </div>

            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {sortedDates.map((dStr) => {
                const rec = dailyConclusions[dStr];
                const isSelected = activeDate === dStr;
                const isToday = dStr === todayStr;

                if (!rec) {
                  return (
                    <button
                      key={dStr}
                      type="button"
                      onClick={() => setSelectedDateStr(dStr)}
                      className={`w-full text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-50/50 border-indigo-300 ring-2 ring-indigo-500/15'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100/70'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-slate-800">{formatDateNice(dStr)}</span>
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                          Pending
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-slate-500 mt-1">
                        {isToday ? 'Waiting for today’s factory check.' : 'No report recorded.'}
                      </p>
                    </button>
                  );
                }

                const meta = statusMeta(rec.overallStatus);
                return (
                  <button
                    key={dStr}
                    type="button"
                    onClick={() => setSelectedDateStr(dStr)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-indigo-50/50 border-indigo-300 ring-2 ring-indigo-500/15'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-900 truncate">
                        {formatDateNice(dStr)}
                      </span>
                      <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border shrink-0 ${meta.badge}`}>
                        {rec.overallStatus}
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-slate-600 line-clamp-2 leading-snug">
                      {rec.headline}
                    </p>
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 tabular-nums pt-0.5">
                      <span>{rec.metrics.completionPctPcs}% FG • {rec.metrics.overdueCount} overdue</span>
                      <span>{formatTimeShort(rec.generatedAt)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
