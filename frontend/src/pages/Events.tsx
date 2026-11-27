import { useState } from 'react';
import { usePoll, type Episode } from '@/api';
import { Card, LEVEL, LEVELS, LevelBadge, Segmented, TYPE, dateTime, dur } from '@/ui';

const PERIODS: [number, string][] = [[24, '24 ч'], [168, '7 дн'], [720, '30 дн']];

function Bars({ rows }: { rows: [string, number, string?][] }) {
  const max = Math.max(1, ...rows.map(r => r[1]));
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map(([label, n, color]) => (
        <div key={label} className="flex items-center gap-2 text-[11px]">
          <span className="w-36 truncate">{label}</span>
          <div className="flex-1 h-2 bg-[#efefec] rounded-full overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${(n / max) * 100}%`, background: color ?? '#2f6fed' }} />
          </div>
          <span className="w-6 text-right font-data font-bold">{n}</span>
        </div>
      ))}
    </div>
  );
}

export function Events({ node }: { node?: string }) {
  const [hours, setHours] = useState(168);
  const [list] = usePoll<Episode[]>(node ? `/api/events?hours=${hours}&node=${node}` : null, 10000);
  const events = list ?? [];

  const byType = Object.entries(events.reduce<Record<string, number>>((m, e) => ({ ...m, [e.event_type]: (m[e.event_type] ?? 0) + 1 }), {}))
    .sort((a, b) => b[1] - a[1]).map(([k, n]) => [TYPE[k] ?? k, n] as [string, number]);
  const byHour = Array.from({ length: 24 }, (_, h) => events.filter(e => new Date(e.start * 1000).getHours() === h).length);
  const maxHour = Math.max(1, ...byHour);

  return (
    <div className="p-4 md:p-8 max-w-[1440px] mx-auto flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-[20px] font-extrabold tracking-tight">Журнал событий</h2>
        <Segmented value={hours} options={PERIODS} onChange={setHours} />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {LEVELS.slice(1).map(l => (
          <div key={l} className="card p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em]" style={{ color: LEVEL[l].text }}>{LEVEL[l].name}</p>
            <p className="text-[28px] font-bold font-data">{events.filter(e => e.max_level === l).length}</p>
          </div>
        ))}
        <div className="card p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-mute">Предупреждений жителям</p>
          <p className="text-[28px] font-bold font-data">{events.filter(e => e.confirmed).length}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title="По типу">
          {byType.length ? <Bars rows={byType} /> : <p className="text-[11px] text-mute">Событий за период нет</p>}
        </Card>
        <Card title="По часу суток">
          <div className="flex items-end gap-[3px] h-28">
            {byHour.map((n, h) => (
              <div key={h} className="flex-1 flex flex-col items-center gap-1 h-full justify-end" title={`${h}:00 — ${n}`}>
                <div className="w-full rounded-sm bg-[#2f6fed]" style={{ height: `${(n / maxHour) * 100}%`, opacity: n ? 1 : 0.1, minHeight: 2 }} />
                <span className="text-[8px] text-mute font-data">{h % 3 === 0 ? h : ''}</span>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-mute">Подсказывает, когда учащать отбор проб: сбросы часто приходятся на ночь и выходные.</p>
        </Card>
      </div>

      <Card title={`События (${events.length})`}>
        {events.length === 0 ? <p className="text-[11px] text-mute py-6 text-center">За выбранный период событий не было</p> : (
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-[0.08em] text-mute">
                  <th className="font-bold p-2">Начало</th><th className="font-bold p-2">Длительность</th>
                  <th className="font-bold p-2">Уровень</th><th className="font-bold p-2">Тип</th><th className="font-bold p-2">Отметки</th>
                </tr>
              </thead>
              <tbody>
                {events.map(e => (
                  <tr key={e.event_id} onClick={() => (location.hash = `#/events/${e.event_id}`)} className="border-t border-line hover:bg-[#efefec] cursor-pointer">
                    <td className="p-2 font-data whitespace-nowrap">{dateTime(e.start)}</td>
                    <td className="p-2 font-data whitespace-nowrap">{e.end ? dur(e.end - e.start) : <span className="text-[#ff3b30] font-bold font-sans">идёт</span>}</td>
                    <td className="p-2"><LevelBadge level={e.max_level} small /></td>
                    <td className="p-2 font-semibold">{TYPE[e.event_type] ?? e.event_type}</td>
                    <td className="p-2 text-[11px] text-mute">
                      {[e.downgraded && 'смыв после дождя', e.confirmed && 'жители предупреждены'].filter(Boolean).join(' · ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
