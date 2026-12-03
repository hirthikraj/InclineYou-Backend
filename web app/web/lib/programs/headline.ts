import type { ClientWire, ProgramWire } from './api';

/** Still the client's plan: running, or paused. What *on a program* means across the Programs section. */
export function isCurrentProgram(p: ProgramWire): boolean {
  return p.status === 'active' || p.status === 'paused';
}

/**
 * The Programs header's two figures — *11 clients on a program · 2 with nothing assigned* — the same on both tabs.
 * People, not rows (a client may hold a live block and the one behind it); archived clients are out of both.
 */
export function programsHeadline(programs: ProgramWire[], clients: ClientWire[]): { on: number; off: number } {
  const roster = clients.filter((c) => c.status !== 'archived');
  const archived = new Set(clients.filter((c) => c.status === 'archived').map((c) => c.id));
  const live = new Set(programs.filter((p) => isCurrentProgram(p) && !archived.has(p.clientId)).map((p) => p.clientId));
  const on = roster.filter((c) => live.has(c.id)).length;
  return { on, off: roster.length - on };
}

/**
 * How many clients are on a running or paused copy of each template right now — the Templates list's *In use* column.
 * Off `template_id` on each copy; a copy whose client is archived does not count.
 */
export function liveUseByTemplate(programs: ProgramWire[], clients: ClientWire[]): Record<string, number> {
  const archived = new Set(clients.filter((c) => c.status === 'archived').map((c) => c.id));
  const seen = new Map<string, Set<string>>();
  for (const p of programs) {
    if (!p.templateId || !isCurrentProgram(p) || archived.has(p.clientId)) continue;
    const s = seen.get(p.templateId) ?? new Set<string>();
    s.add(p.clientId);
    seen.set(p.templateId, s);
  }
  return Object.fromEntries([...seen].map(([k, v]) => [k, v.size]));
}
