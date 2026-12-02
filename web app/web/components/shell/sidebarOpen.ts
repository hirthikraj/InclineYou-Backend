'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';

import type { RailKey } from './nav';

/**
 * WHICH SECTIONS THE TRAINER UNFOLDED BY HAND (1 Dec 2026), remembered per device.
 *
 * The section a route is in is always unfolded — that is derived from the URL and
 * never stored. This is the other half: a section somebody opened with its chevron
 * to look inside without leaving the page. Remembered, because a trainer who keeps
 * Business open while living on Clients has told us what they want to see, and a
 * reload that folds it back is the sidebar forgetting a choice.
 *
 * The same `useSyncExternalStore` shape as `paneCollapse.ts`, for the same reason:
 * the shell is server-rendered, `localStorage` does not exist there, and the server
 * snapshot (nothing unfolded) is what the HTML drew. The snapshot is the raw stored
 * STRING, not a parsed array, so React compares two equal values as equal and does
 * not re-render on every read.
 */
export const SIDEBAR_OPEN_KEY = 'inclineyou_web_sidebar_open';

let cached: string | null = null;
const watchers = new Set<() => void>();

function read(): string {
  if (cached !== null) return cached;
  try {
    cached = window.localStorage.getItem(SIDEBAR_OPEN_KEY) ?? '';
  } catch {
    cached = '';
  }
  return cached;
}

function parse(raw: string): RailKey[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((k): k is RailKey => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

function write(keys: RailKey[]) {
  cached = JSON.stringify(keys);
  try {
    window.localStorage.setItem(SIDEBAR_OPEN_KEY, cached);
  } catch {
    // Private browsing or a full quota: the toggle still works for this visit.
  }
  for (const w of watchers) w();
}

function subscribe(onChange: () => void): () => void {
  watchers.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== SIDEBAR_OPEN_KEY) return;
    cached = null;
    onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    watchers.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function useSidebarOpen(): [RailKey[], (key: RailKey) => void] {
  const raw = useSyncExternalStore(subscribe, read, () => '');
  const open = useMemo(() => parse(raw), [raw]);
  const toggle = useCallback((key: RailKey) => {
    const now = parse(read());
    write(now.includes(key) ? now.filter((k) => k !== key) : [...now, key]);
  }, []);
  return [open, toggle];
}
