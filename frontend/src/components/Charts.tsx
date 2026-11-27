import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Episode, Level, Series } from '@/api';
import { COLORS, LEVEL } from '@/ui';

type Band = { start: number; end: number | null; level: Level };

interface ChartProps {
  title: string; unit: string; color: string; digits: number;
  data: { ts: number; v: number | null }[];
  bands: Band[]; now: number; baseline?: number | null; highlight?: boolean; height?: number;
}

export function MetricChart({ title, unit, color, digits, data, bands, now, baseline, highlight, height = 128 }: ChartProps) {
  const pts = data.filter(d => d.v != null && Number.isFinite(d.v)).map(d => ({ t: d.ts * 1000, v: d.v as number }));
  const vals = pts.map(p => p.v);
  const last = vals.at(-1);
  // Узкий разброс (температура ±0.1) — добавляем знак, иначе на оси пять одинаковых подписей
  const axisDigits = vals.length && Math.max(...vals) - Math.min(...vals) < 5 * 10 ** -digits ? digits + 1 : digits;
  const span = pts.length > 1 ? pts[pts.length - 1].t - pts[0].t : 0;
  const tick = (t: number) => new Date(t).toLocaleString('ru-RU', span > 86400e3 ? { day: '2-digit', month: '2-digit' } : { hour: '2-digit', minute: '2-digit' });

  return (
    <div className={`flex flex-col gap-2 p-3 rounded-xl border min-w-0 ${highlight ? 'bg-white border-[#f08a3c]/50 ring-2 ring-[#f08a3c]/10' : 'bg-white border-line'}`}>
      <div className="flex items-baseline justify-between gap-x-3">
        <span className="text-[11px] font-bold flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full" style={{ background: color }} />{title}
        </span>
        {last != null && (
          <span className="text-[10px] font-data text-mute">
            мин <b className="text-ink">{Math.min(...vals).toFixed(digits)}</b> · макс <b className="text-ink">{Math.max(...vals).toFixed(digits)}</b>
          </span>
        )}
      </div>
      <div style={{ height }}>
        {pts.length < 2 ? (
          <div className="h-full flex items-center justify-center text-[11px] text-mute">Нет данных за период</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={pts} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="#000" strokeOpacity={0.05} vertical={false} />
              {bands.map(b => (
                <ReferenceArea key={b.start} x1={Math.max(b.start * 1000, pts[0].t)} x2={(b.end ?? now) * 1000}
                  fill={LEVEL[b.level].color} fillOpacity={0.12} stroke="none" ifOverflow="hidden" />
              ))}
              {baseline != null && <ReferenceLine y={baseline} stroke="#86868b" strokeDasharray="4 4" ifOverflow="extendDomain" />}
              <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={tick}
                tick={{ fontSize: 9, fill: '#86868b' }} axisLine={false} tickLine={false} minTickGap={36} />
              <YAxis domain={['auto', 'auto']} tick={{ fontSize: 9, fill: '#86868b' }} axisLine={false} tickLine={false} width={50}
                tickFormatter={v => Number(v).toFixed(axisDigits)} />
              <Tooltip labelFormatter={t => new Date(Number(t)).toLocaleString('ru-RU')}
                formatter={v => [`${Number(v).toFixed(digits)} ${unit}`, title]}
                contentStyle={{ borderRadius: 10, border: '1px solid rgba(0,0,0,0.08)', fontSize: 11 }} />
              <Line type="monotone" dataKey="v" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

/** Шесть графиков поста: три датчика в воде и три признака с камеры */
export function MetricGrid({ series, episodes, now, signals = [], baseline, height, single }: {
  series: Series; episodes: Episode[] | Band[]; now: number; signals?: string[];
  baseline?: { ph?: number | null; ec25_us_cm?: number | null; t_water_c?: number | null }; height?: number; single?: boolean;
}) {
  const bands: Band[] = episodes.map(e => 'max_level' in e ? { start: e.start, end: e.end, level: e.max_level } : e);
  const tel = series.telemetry, cam = series.camera;
  const has = (...s: string[]) => s.some(x => signals.includes(x));
  const charts = [
    { title: 'pH', unit: '', color: COLORS.ph, digits: 2, data: tel.map(r => ({ ts: r.ts, v: r.ph })), hi: has('ph'), base: baseline?.ph },
    { title: 'Электропроводность EC25', unit: 'мкСм/см', color: COLORS.ec25, digits: 0, data: tel.map(r => ({ ts: r.ts, v: r.ec25 })), hi: has('ec'), base: baseline?.ec25_us_cm },
    { title: 'Температура воды', unit: '°C', color: COLORS.t_water, digits: 1, data: tel.map(r => ({ ts: r.ts, v: r.t_water })), hi: has('t_water'), base: baseline?.t_water_c },
    { title: 'Цвет, ΔE', unit: '', color: COLORS.dE, digits: 1, data: cam.map(r => ({ ts: r.ts, v: r.dE })), hi: has('camera_color') },
    { title: 'Мутность', unit: '', color: COLORS.turbidity, digits: 2, data: cam.map(r => ({ ts: r.ts, v: r.turbidity })), hi: has('turb', 'camera_turbid') },
    { title: 'Пена, доля кадра', unit: '%', color: COLORS.foam, digits: 1, data: cam.map(r => ({ ts: r.ts, v: r.foam == null ? null : r.foam * 100 })), hi: has('camera_foam') },
  ];
  return (
    <div className={`grid grid-cols-1 gap-3 ${single ? '' : 'md:grid-cols-2'}`}>
      {charts.map(c => (
        <MetricChart key={c.title} title={c.title} unit={c.unit} color={c.color} digits={c.digits} data={c.data}
          bands={bands} now={now} highlight={c.hi} baseline={c.base} height={height} />
      ))}
    </div>
  );
}
