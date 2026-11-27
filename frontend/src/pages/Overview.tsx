import { useState } from 'react';
import { usePoll, type Episode, type Series, type Source, type State } from '@/api';
import { MetricGrid } from '@/components/Charts';
import { CameraView, ContextLine, ProbaBars, Recipients, Signals } from '@/components/EventParts';
import { RAMP_CSS, RiverMap } from '@/components/RiverMap';
import { SourceList } from '@/components/SourceList';
import { COLORS, Card, Crumbs, KV, LEVEL, LEVELS, LevelBadge, LevelScale, PillButton, Segmented, TYPE, dur, fmt, shortDate, time } from '@/ui';

type Layer = 'all' | 'ph' | 'ec' | 't';
const LAYERS: [Layer, string][] = [['all', 'Состояние'], ['ph', 'pH'], ['ec', 'EC'], ['t', 'Температура']];
/** Отклонение от фона, при котором слой «красный»: pH 1.0, EC 200 мкСм/см, температура 3 °C */
const FULL = { ph: 1, ec: 200, t: 3 };

const PERIODS: [number, string][] = [[30, '30 мин'], [180, '3 ч'], [1440, '24 ч'], [10080, '7 дн']];

export function Overview({ state, refresh }: { state: State | null; refresh: () => void }) {
  const [minutes, setMinutes] = useState(30);
  const [layer, setLayer] = useState<Layer>('all');
  const node = state?.node;
  const [series] = usePoll<Series & { episodes: Episode[] }>(node ? `/api/series?minutes=${minutes}&node=${node}` : null, minutes <= 30 ? 3000 : 15000);
  const [week] = usePoll<Episode[]>(node ? `/api/events?hours=168&node=${node}` : null, 15000);
  const [src] = usePoll<{ sources: Source[] }>('/api/sources', 600000);

  if (!state) return <div className="p-8 text-[13px] text-mute">Подключаемся к серверу…</div>;
  const ev = state.event, tel = state.telemetry;
  const level = ev?.level ?? 'green';
  const L = LEVEL[level];
  const reachedRed = level === 'red' || !!ev?.outbox?.some(o => o.kind === 'department');
  const d = ev?.delta ?? {};
  const signals = ev?.signals ?? [];
  const heat = layer === 'all' ? undefined : Math.min(1, Math.abs(({ ph: d.ph, ec: d.ec25_us_cm, t: d.t_water_c })[layer] ?? 0) / FULL[layer]);
  const postName = `${state.post.ru} · р. ${state.post.river_ru}`;

  const tiles = [
    { label: 'pH', value: fmt(tel?.ph, 2), unit: '', delta: d.ph, dd: 2, color: COLORS.ph, sig: 'ph' },
    { label: 'EC25', value: fmt(tel?.ec25, 0), unit: 'мкСм/см', delta: d.ec25_us_cm, dd: 0, color: COLORS.ec25, sig: 'ec' },
    { label: 'Вода', value: fmt(tel?.t_water, 1), unit: '°C', delta: d.t_water_c, dd: 1, color: COLORS.t_water, sig: 't_water' },
    { label: 'Свет', value: tel?.light != null ? String(Math.round(tel.light)) : '—', unit: ev?.context?.daylight === false ? 'ночь' : 'панель', delta: null, dd: 0, color: '#f2c230', sig: '' },
  ];

  return (
    <div className="h-full flex flex-col-reverse lg:flex-row">
      {/* Левая панель */}
      <div className="lg:w-[500px] flex-shrink-0 lg:overflow-y-auto p-5 flex flex-col gap-4 border-r border-line">
        <Crumbs items={[['Посты', '#/'], [postName]]} />
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[22px] font-extrabold tracking-tight">Мониторинг</h1>
          {ev ? <PillButton href={`#/events/${ev.event_id}`}>Отчёт по событию</PillButton> : <PillButton href="#/events">Журнал событий</PillButton>}
        </div>

        <p className="text-[13px] font-extrabold -mb-2">Сводка</p>
        <Card title="Состояние реки" right={<LevelBadge level={level} pill />}>
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] text-mute">Уровень тревоги</span>
            <LevelScale level={level} />
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-mute">{L.title}</span>
            <span className="text-[13px] font-bold flex items-start gap-1.5" style={{ color: level === 'green' ? undefined : L.text }}>
              <span className="w-1.5 h-1.5 mt-[7px] rounded-full flex-shrink-0" style={{ background: L.color }} />{L.action}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-1">
            <KV label="Тип события">{ev ? TYPE[ev.event_type] ?? ev.event_type : 'нет'}</KV>
            <KV label="Уверенность модели">{ev?.proba?.[ev.event_type] != null ? `${Math.round(ev.proba[ev.event_type] * 100)}%` : '—'}</KV>
            <KV label="Статус поста">
              <span className="inline-flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${state.online ? 'bg-[#3fb67b]' : 'bg-[#e5484d]'}`} />{state.online ? 'В сети' : 'Нет связи'}
              </span>
            </KV>
            <KV label="Последний замер">{tel ? time(tel.ts) : '—'}</KV>
            {ev && <KV label="Начало">{time(ev.start_ts)}</KV>}
            {ev && <KV label="Длительность">{dur(state.now - ev.start_ts)}</KV>}
          </div>
        </Card>

        <p id="sensors" className="text-[13px] font-extrabold -mb-2 scroll-mt-4">Датчики в воде</p>
        <div className="grid grid-cols-4 gap-2">
          {tiles.map(t => {
            const hot = t.sig && signals.includes(t.sig);
            return (
              <div key={t.label} className={`card px-3 py-2.5 flex flex-col ${hot ? 'border-[#f08a3c]/60' : ''}`}>
                <span className="text-[11px] text-mute flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full" style={{ background: t.color }} />{t.label}</span>
                <span className="text-[19px] font-extrabold font-data leading-tight">{t.value}</span>
                <span className="text-[10px] text-mute truncate">
                  {t.delta != null && ev ? <b style={{ color: hot ? '#a6500e' : undefined }}>Δ {fmt(t.delta, t.dd, true)}</b> : t.unit}
                </span>
              </div>
            );
          })}
        </div>

        <Card title="Динамика" right={<Segmented value={minutes} options={PERIODS} onChange={setMinutes} />}>
          {series ? (
            <MetricGrid series={series} episodes={series.episodes} now={state.now} signals={signals} baseline={ev ? ev.baseline : undefined} height={110} single />
          ) : <div className="h-64" />}
          <p className="text-[11px] text-mute">Цветные полосы — события, пунктир — фон до события, рамкой выделены сработавшие каналы.</p>
        </Card>

        {ev && (
          <Card title="Тип события">
            <ProbaBars event={ev} />
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] text-mute">Сработавшие сигналы</span>
              <Signals signals={signals} />
            </div>
            <ContextLine event={ev} />
          </Card>
        )}

        <Card title="Кому и что" id="alerts">
          <Recipients eventId={ev?.event_id} outbox={ev?.outbox ?? []} reachedRed={reachedRed && !ev?.confirmed} onConfirmed={refresh} />
        </Card>

        <Card title="Карта" id="map" right={<Segmented value={layer} options={LAYERS} onChange={setLayer} />}>
          <div className="relative h-[300px] rounded-xl overflow-hidden bg-[#1c2320]">
            <RiverMap post={state.post} level={level} heat={heat} sources={src?.sources ?? []} suspects={ev?.suspects} postName={state.post.ru} />
          </div>
          <div className="flex flex-col gap-1">
            <div className="h-2 rounded-full" style={{ background: RAMP_CSS }} />
            <div className="flex justify-between text-[9px] text-mute"><span>норма</span><span>сильное отклонение</span></div>
          </div>
          <p className="text-[11px] text-mute leading-snug">Теплокарта русла ниже поста: на посту измерено, ниже по течению оценка затухания</p>
        </Card>

        <Card title={ev ? 'Вероятные источники' : 'Объекты выше по течению'} id="sources">
          <SourceList sources={src?.sources ?? []} suspects={ev?.suspects} />
        </Card>
      </div>

      {/* Камера */}
      <div id="camera" className="relative flex-1 min-h-[55vh] lg:min-h-0 bg-[#1c2320] scroll-mt-4">
        <CameraView camera={state.camera} liveUrl="/api/camera" frameUrl={state.camera?.has_frame ? `/api/frame?node=${node}&t=${Math.floor(state.now / 5)}` : undefined} />

        <div className="absolute right-4 bottom-[132px] z-[500] w-[250px] bg-white rounded-xl shadow-xl p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-extrabold">Уровень тревоги</span>
            <span className="text-[10px] text-mute">за 7 дней</span>
          </div>
          <div className="grid grid-cols-4 gap-2 items-end h-[84px]">
            {LEVELS.map(l => {
              const n = l === 'green' ? null : (week ?? []).filter(e => e.max_level === l).length;
              const max = Math.max(1, ...LEVELS.slice(1).map(x => (week ?? []).filter(e => e.max_level === x).length));
              return (
                <div key={l} className="flex flex-col items-center gap-1 h-full justify-end">
                  <span className="text-[11px] font-bold font-data">{n ?? ''}</span>
                  <div className="w-3 rounded-full" style={{ background: LEVEL[l].color, height: l === 'green' ? '100%' : `${Math.max(12, ((n ?? 0) / max) * 100)}%`, opacity: l === level ? 1 : 0.85 }} />
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-4 gap-2 text-[9px] text-mute text-center leading-tight">
            {['Норма', 'Аномалия', 'Подтв.', 'Сильное'].map(n => <span key={n}>{n}</span>)}
          </div>
        </div>

        {(week?.length ?? 0) > 0 && (
          <div className="absolute left-4 right-4 bottom-4 z-[500] flex gap-2.5 overflow-x-auto pb-1">
            {week!.slice(0, 14).map(e => {
              const c = LEVEL[e.max_level];
              return (
                <a key={e.event_id} href={`#/events/${e.event_id}`} className="flex-shrink-0 flex flex-col items-center gap-1 group">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold" style={{ background: c.tint, color: c.text }}>{shortDate(e.start)}</span>
                  <div className="w-[92px] h-[62px] rounded-lg border-2 border-white/90 shadow-lg p-1.5 flex flex-col justify-between group-hover:scale-105 transition-transform"
                    style={{ background: `linear-gradient(135deg, ${c.color}, ${c.color}99 60%, #ffffff55)` }}>
                    <span className="text-[10px] font-extrabold text-white leading-tight drop-shadow">{TYPE[e.event_type] ?? e.event_type}</span>
                    <span className="text-[9px] font-bold text-white/90 font-data">{time(e.start)}{e.end ? ` · ${dur(e.end - e.start)}` : ' · идёт'}</span>
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
