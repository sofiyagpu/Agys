import { useEffect, useState } from 'react';

export type Level = 'green' | 'yellow' | 'orange' | 'red';

export interface Telemetry { ts: number; node: string; seq: number; ph: number | null; ec: number | null; ec25: number | null; t_water: number | null; light: number | null; edge_state: string }
export interface Camera { ts: number; dE: number | null; turbidity: number | null; foam: number | null; L: number | null; a: number | null; b: number | null; has_frame?: boolean }
export interface Suspect { id: string; type: string; score: number; name: string; river_km: number | null; travel_h: number | null; release_ts: number | null }
export interface Outbox { ts: number; kind: string; sent: number; text?: string; event_id?: string }
export interface Event {
  event_id: string; node: string; ts: number; start_ts: number; level: Level; event_type: string;
  proba: Record<string, number>; signals: string[];
  baseline: { ph?: number | null; ec25_us_cm?: number | null; t_water_c?: number | null };
  delta: { ph?: number | null; ec25_us_cm?: number | null; t_water_c?: number | null; dE?: number | null; turbidity?: number | null };
  duration_s: number;
  context: { rain_mm_24h?: number | null; snowmelt?: boolean; daylight?: boolean | null; downgraded?: boolean };
  suspects: Suspect[]; evidence: { telemetry_seq?: [number, number] | null; frame?: string | null }; model_version: string;
  outbox?: Outbox[]; confirmed?: boolean;
}
export interface Post { ru: string; kk: string; river_ru: string; river_kk: string; lat?: number; lon?: number }
export interface State {
  now: number; node: string; nodes: string[]; post: Post; online: boolean;
  telemetry: Telemetry | null; camera: Camera | null; event: Event | null;
  bot: { enabled: boolean; username: string };
}
export interface Episode { event_id: string; start: number; end: number | null; last_ts: number; max_level: Level; event_type: string; downgraded: boolean; confirmed: boolean }
export interface Series {
  telemetry: { ts: number; ph: number | null; ec25: number | null; t_water: number | null; light: number | null }[];
  camera: { ts: number; dE: number | null; turbidity: number | null; foam: number | null }[];
}
export interface EventDetail {
  event: Event; timeline: { ts: number; level: Level }[]; ended: boolean; max_level: Level;
  series: Series; outbox: Outbox[]; confirmation: { ts: number; by: string } | null; has_frame: boolean; post: Post;
}
export interface Source { id: string; name: string; type: string; river_km: number }

export async function get<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.json();
}

export async function confirmWarning(eventId: string): Promise<number> {
  const r = await fetch(`/api/events/${eventId}/confirm`, { method: 'POST' });
  if (!r.ok) throw new Error((await r.json()).detail ?? r.statusText);
  return (await r.json()).sent;
}

/** Опрос API раз в `ms`. Сервер на том же ноутбуке — WebSocket не нужен. */
export function usePoll<T>(path: string | null, ms: number): [T | null, () => void] {
  const [data, setData] = useState<T | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    const load = () => get<T>(path).then(d => alive && setData(d)).catch(() => {});
    load();
    const id = setInterval(load, ms);
    return () => { alive = false; clearInterval(id); };
  }, [path, ms, tick]);
  return [data, () => setTick(t => t + 1)];
}
