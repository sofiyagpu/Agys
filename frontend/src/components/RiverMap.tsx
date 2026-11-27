import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Level, Source, Suspect } from '@/api';
import { LEVEL } from '@/ui';

type LatLng = [number, number];

function km(a: LatLng, b: LatLng) {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Точка на русле в `dist` км выше поста (русло идёт от устья вверх) */
function upstream(coords: LatLng[], from: number, dist: number): LatLng {
  let acc = 0;
  for (let i = from + 1; i < coords.length; i++) {
    const seg = km(coords[i - 1], coords[i]);
    if (acc + seg >= dist) {
      const t = (dist - acc) / seg;
      return [coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]), coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1])];
    }
    acc += seg;
  }
  return coords[coords.length - 1];
}

/** Шкала теплокарты: норма → внимание → тревога */
const RAMP: [number, [number, number, number]][] = [[0, [63, 182, 123]], [0.35, [242, 194, 48]], [0.65, [240, 138, 60]], [1, [229, 72, 77]]];
export const RAMP_CSS = `linear-gradient(90deg, ${RAMP.map(([t, c]) => `rgb(${c}) ${t * 100}%`).join(', ')})`;
export function heatColor(v: number): string {
  const x = Math.min(1, Math.max(0, v));
  const i = RAMP.findIndex(([t]) => t >= x);
  if (i <= 0) return `rgb(${RAMP[0][1]})`;
  const [t0, c0] = RAMP[i - 1], [t1, c1] = RAMP[i], k = (x - t0) / (t1 - t0);
  return `rgb(${c0.map((a, j) => Math.round(a + k * (c1[j] - a))).join(',')})`;
}
/** Распространение вниз по течению: на посту — измеренная интенсивность, дальше затухает (оценка, не измерение) */
const DECAY_KM = 8;

let riverCache: Promise<LatLng[]> | null = null;
const loadRiver = () => (riverCache ??= fetch('/ulba.json').then(r => r.json()).then(d => d.coords as LatLng[]));

/**
 * Спутник + русло Ульбы. Участок ниже поста окрашен уровнем тревоги (туда идёт загрязнение),
 * объекты выше по течению стоят на русле по своему river_km, кандидаты события — красные с номером.
 */
export function RiverMap({ post, level, heat, sources, suspects = [], postName }: {
  post: { lat?: number; lon?: number }; level: Level; heat?: number; sources: Source[]; suspects?: Suspect[]; postName: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);
  const [river, setRiver] = useState<LatLng[] | null>(null);

  useEffect(() => {
    const m = L.map(box.current!, { zoomControl: false, attributionControl: false }).setView([49.97, 82.66], 12);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18 }).addTo(m);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, opacity: 0.8 }).addTo(m);
    L.control.zoom({ position: 'topright' }).addTo(m);
    L.control.attribution({ position: 'topleft', prefix: false }).addAttribution('Esri, Maxar · русло © OpenStreetMap').addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(box.current!);
    loadRiver().then(setRiver).catch(() => setRiver([]));
    return () => { ro.disconnect(); m.remove(); };
  }, []);

  const suspectKey = suspects.map(s => s.id).join();
  const sourceKey = sources.map(s => `${s.id}:${s.river_km}`).join();
  useEffect(() => {
    const m = map.current, g = layer.current;
    if (!m || !g || !river || post.lat == null || post.lon == null) return;
    g.clearLayers();
    const p: LatLng = [post.lat, post.lon];
    const at = river.length ? river.reduce((best, c, i) => (km(c, p) < km(river[best], p) ? i : best), 0) : 0;
    const color = LEVEL[level].color;

    if (river.length) {
      const up = river.slice(at), down = river.slice(0, at + 1).reverse();
      L.polyline(up, { color: '#bfe3ff', weight: 4, opacity: 0.85 }).addTo(g);
      // Теплокарта: русло ниже поста по сегментам, цвет и яркость падают с расстоянием
      const h0 = heat ?? ({ green: 0.05, yellow: 0.35, orange: 0.65, red: 1 } as const)[level];
      let dist = 0;
      for (let i = 1; i < down.length; i++) {
        const seg = km(down[i - 1], down[i]);
        const v = h0 * Math.exp(-(dist + seg / 2) / DECAY_KM);
        dist += seg;
        const c = heatColor(v);
        L.polyline([down[i - 1], down[i]], { color: c, weight: 30, opacity: 0.18 + 0.4 * v, lineCap: 'round', className: 'heat-glow', interactive: false }).addTo(g);
        L.polyline([down[i - 1], down[i]], { color: c, weight: 6, opacity: 0.95, lineCap: 'round', interactive: false }).addTo(g);
      }
    }

    const rank = new Map(suspects.map((s, i) => [s.id, i]));
    const bounds: LatLng[] = [p];
    for (const s of sources) {
      if (!river.length) break;
      const pos = upstream(river, at, s.river_km);
      const r = rank.get(s.id);
      bounds.push(pos);
      if (r != null) L.circle(pos, { radius: 350 + 700 * suspects[r].score, stroke: false, fillColor: '#e5484d', fillOpacity: 0.28, className: 'heat-glow', interactive: false }).addTo(g);
      L.marker(pos, {
        icon: L.divIcon({ className: '', html: `<div class="src ${r != null ? 'hot' : ''}">${r != null ? r + 1 : ''}</div>`, iconSize: [20, 20], iconAnchor: [10, 10] }),
        zIndexOffset: r != null ? 500 : 0,
      }).bindTooltip(`${s.name} · ${s.river_km} км`, { className: 'map-label', direction: 'top', offset: [0, -10] }).addTo(g);
    }

    L.marker(p, {
      icon: L.divIcon({ className: '', html: `<div class="pin ${level !== 'green' ? 'live' : ''}" style="--c:${color}"><i></i></div>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
      zIndexOffset: 1000,
    }).bindTooltip(postName, { permanent: true, className: 'map-label', direction: 'right', offset: [14, 0] }).addTo(g);

    if (!fitted.current) {
      m.fitBounds(L.latLngBounds(bounds), { padding: [60, 60], maxZoom: 14 });
      fitted.current = true;
    }
  }, [river, post.lat, post.lon, level, heat, suspectKey, sourceKey, postName]);

  return <div ref={box} className="absolute inset-0" />;
}
