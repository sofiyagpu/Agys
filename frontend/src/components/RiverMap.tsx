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

let riverCache: Promise<LatLng[]> | null = null;
const loadRiver = () => (riverCache ??= fetch('/ulba.json').then(r => r.json()).then(d => d.coords as LatLng[]));

/**
 * Спутник + русло Ульбы. Участок ниже поста окрашен уровнем тревоги (туда идёт загрязнение),
 * объекты выше по течению стоят на русле по своему river_km, кандидаты события — красные с номером.
 */
export function RiverMap({ post, level, sources, suspects = [], postName }: {
  post: { lat?: number; lon?: number }; level: Level; sources: Source[]; suspects?: Suspect[]; postName: string;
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
      const up = river.slice(at), down = [...river.slice(0, at + 1)].reverse();
      L.polyline(up, { color: '#bfe3ff', weight: 4, opacity: 0.85 }).addTo(g);
      L.polyline(down, { color, weight: 14, opacity: 0.3 }).addTo(g);
      L.polyline(down, { color, weight: 6, opacity: 0.95 }).addTo(g);
    }

    const rank = new Map(suspects.map((s, i) => [s.id, i]));
    const bounds: LatLng[] = [p];
    for (const s of sources) {
      if (!river.length) break;
      const pos = upstream(river, at, s.river_km);
      const r = rank.get(s.id);
      bounds.push(pos);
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
  }, [river, post.lat, post.lon, level, suspectKey, sourceKey, postName]);

  return <div ref={box} className="absolute inset-0" />;
}
