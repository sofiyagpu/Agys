import { usePoll, type EventDetail, type Source } from '@/api';
import { MetricGrid } from '@/components/Charts';
import { ContextLine, ProbaBars, Recipients, Signals } from '@/components/EventParts';
import { RiverMap } from '@/components/RiverMap';
import { SourceList } from '@/components/SourceList';
import { Card, Crumbs, KIND, LEVEL, LevelBadge, PillButton, TYPE, dateTime, dur, fmt, time } from '@/ui';

export function EventReport({ id }: { id: string }) {
  const [d, refresh] = usePoll<EventDetail>(`/api/events/${id}`, 5000);
  const [src] = usePoll<{ sources: Source[] }>('/api/sources', 600000);
  if (!d) return <div className="p-8 text-[12px] text-mute">Загружаем событие…</div>;

  const ev = d.event;
  const end = d.ended ? d.timeline[d.timeline.length - 1].ts : null;
  const last = d.timeline[d.timeline.length - 1].ts;
  // Полосы по уровням: склеиваем подряд идущие записи одного уровня
  const changes = d.timeline.filter((r, i) => i === 0 || r.level !== d.timeline[i - 1].level);
  const bands = changes.filter(c => c.level !== 'green').map(c => {
    const next = changes.find(n => n.ts > c.ts);
    return { start: c.ts, end: next?.ts ?? (end ?? last), level: c.level };
  });

  const rows: [string, number | null | undefined, number | null | undefined, number, string][] = [
    ['pH', ev.baseline?.ph, ev.delta?.ph, 2, ''],
    ['EC25', ev.baseline?.ec25_us_cm, ev.delta?.ec25_us_cm, 0, 'мкСм/см'],
    ['Температура воды', ev.baseline?.t_water_c, ev.delta?.t_water_c, 1, '°C'],
    ['Цвет ΔE', null, ev.delta?.dE, 1, ''],
    ['Мутность', null, ev.delta?.turbidity, 2, ''],
  ];

  return (
    <div className="p-4 md:p-8 max-w-[1200px] mx-auto flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex flex-col gap-2">
          <Crumbs items={[['События', '#/events'], [`Отчёт ${ev.event_id.slice(0, 8)}`]]} />
          <h2 className="text-[22px] font-extrabold tracking-tight">Пакет доказательств: {TYPE[ev.event_type]?.toLowerCase() ?? ev.event_type}</h2>
          <p className="text-[12px] text-mute">{d.post.ru} · р. {d.post.river_ru} · событие <span className="font-data">{ev.event_id.slice(0, 8)}</span></p>
        </div>
        <PillButton onClick={() => window.print()}>Печать / PDF</PillButton>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          ['Начало', dateTime(ev.start_ts)],
          ['Окончание', end ? dateTime(end) : 'продолжается'],
          ['Длительность', dur((end ?? last) - ev.start_ts)],
          ['Макс. уровень', <LevelBadge key="l" level={d.max_level} small />],
          ['Модель', <span key="m" className="font-data text-[12px]">{ev.model_version}</span>],
        ].map(([k, v]) => (
          <div key={k as string} className="card p-3.5 flex flex-col gap-1">
            <span className="text-[11px] text-mute">{k}</span>
            <span className="text-[13px] font-bold">{v}</span>
          </div>
        ))}
      </div>

      <Card title="Графики во время события">
        <MetricGrid series={d.series} episodes={bands} now={last} signals={ev.signals} baseline={ev.baseline} height={150} />
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <Card title="Отклонения от фона">
          <table className="w-full text-[12px]">
            <thead><tr className="text-left text-[10px] uppercase tracking-[0.08em] text-mute"><th className="p-1.5">Канал</th><th className="p-1.5">Фон</th><th className="p-1.5">Изменение</th></tr></thead>
            <tbody>
              {rows.map(([k, base, delta, dg, unit]) => (
                <tr key={k} className="border-t border-line">
                  <td className="p-1.5 font-semibold">{k}</td>
                  <td className="p-1.5 font-data">{fmt(base, dg)} {base != null && unit}</td>
                  <td className="p-1.5 font-data font-bold">{fmt(delta, dg, true)} {delta != null && unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-mute">Сигналы</span>
            <Signals signals={ev.signals} />
          </div>
        </Card>

        <Card title="Тип события и погода">
          <ProbaBars event={ev} />
          <ContextLine event={ev} />
          <p className="text-[10px] text-mute">Пост не измеряет цинк и тяжёлые металлы напрямую — тип события указывает, какую пробу брать.</p>
        </Card>

        <Card title="Вероятные источники выше по течению">
          <div className="relative h-64 rounded-xl overflow-hidden no-print">
            <RiverMap post={d.post} level={d.max_level} sources={src?.sources ?? []} suspects={ev.suspects} postName={d.post.ru} />
          </div>
          <SourceList sources={src?.sources ?? []} suspects={ev.suspects} />
          <p className="text-[10px] text-mute">Время сброса оценено по расстоянию и скорости течения.</p>
        </Card>

        {d.has_frame && (
          <Card title="Фото с камеры">
            <img src={`/api/events/${ev.event_id}/frame`} alt="Кадр камеры во время события" className="w-full rounded-xl border border-line" />
          </Card>
        )}

        <Card title="Оповещения">
          <Recipients eventId={ev.event_id} outbox={d.outbox} reachedRed={d.max_level === 'red' && !d.confirmation} onConfirmed={refresh} />
          {d.confirmation && <p className="text-[11px] text-mute">Предупреждение подтвердил: {d.confirmation.by}, {dateTime(d.confirmation.ts)}</p>}
        </Card>

        <Card title="Хронология">
          <ol className="flex flex-col gap-1.5">
            {[
              ...changes.map(c => ({ ts: c.ts, color: LEVEL[c.level].color, text: c.level === 'green' ? 'Возврат к норме' : LEVEL[c.level].title, muted: false })),
              ...d.outbox.map(o => ({ ts: o.ts, color: '#2f6fed', text: `Отправлено: ${KIND[o.kind] ?? o.kind}`, muted: true })),
            ].sort((a, b) => a.ts - b.ts).map(r => (
              <li key={`${r.ts}-${r.text}`} className={`flex items-center gap-2 text-[12px] ${r.muted ? 'text-mute' : ''}`}>
                <span className="font-data w-12">{time(r.ts)}</span>
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: r.color }} />
                <span>{r.text}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}
