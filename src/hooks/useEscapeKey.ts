import { useEffect, useRef } from 'react';

interface EscapeStackEntry {
  id: symbol;
  handler: () => void;
}

const escapeStack: EscapeStackEntry[] = [];
let isListenerAttached = false;

function handleGlobalKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const topEntry = escapeStack[escapeStack.length - 1];
  if (!topEntry) return;
  e.preventDefault();
  e.stopPropagation();
  topEntry.handler();
}

function syncGlobalListener() {
  if (typeof window === 'undefined') return;
  if (escapeStack.length > 0 && !isListenerAttached) {
    window.addEventListener('keydown', handleGlobalKeyDown);
    isListenerAttached = true;
  } else if (escapeStack.length === 0 && isListenerAttached) {
    window.removeEventListener('keydown', handleGlobalKeyDown);
    isListenerAttached = false;
  }
}

/**
 * Registers an Escape-key close handler in a LIFO modal stack.
 * Only the topmost active modal closes when Escape is pressed,
 * keeping parent modals underneath intact until closed in order.
 */
export function useEscapeKey(onEscape: () => void, enabled: boolean = true): void {
  const callbackRef = useRef(onEscape);
  callbackRef.current = onEscape;

  useEffect(() => {
    if (!enabled) return;

    const entry: EscapeStackEntry = {
      id: Symbol('escape-modal'),
      handler: () => callbackRef.current(),
    };

    escapeStack.push(entry);
    syncGlobalListener();

    return () => {
      const idx = escapeStack.findIndex((item) => item.id === entry.id);
      if (idx !== -1) {
        escapeStack.splice(idx, 1);
      }
      syncGlobalListener();
    };
  }, [enabled]);
}
