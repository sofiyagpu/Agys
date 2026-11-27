import { useEffect, useState } from 'react';
import { Building2, Factory, FlaskConical, Users } from 'lucide-react';
import { confirmWarning, type Camera, type Event, type Outbox } from '@/api';
import { LEVEL, PillButton, SIGNAL, TYPE, fmt, labToRgb, time } from '@/ui';

export const RECIPIENTS = [
  { kind: 'lab', icon: FlaskConical, who: 'Лаборатория', tag: 'Внеплановый отбор пробы', what: 'Взять пробу в створе поста в течение 2 ч: Zn, Cu, Pb, Cd, pH, минерализация', when: 'при оранжевом уровне' },
  { kind: 'department', icon: Building2, who: 'Департамент экологии', tag: 'Пакет доказательств', what: 'Время, тип события, графики, фото, погода и вероятные источники выше по течению', when: 'при красном уровне' },
  { kind: 'enterprise', icon: Factory, who: 'Предприятия', tag: 'Проверка объектов', what: 'Проверить очистные сооружения и дамбы хвостохранилищ', when: 'при красном уровне' },
  { kind: 'residents', icon: Users, who: 'Жители и фермеры', tag: 'Каз / рус в Telegram', what: '24 ч не поливать речной водой, не поить скот, не ловить рыбу', when: 'после подтверждения человеком' },
];

export function Recipients({ eventId, outbox, reachedRed, onConfirmed }: {
  eventId?: string; outbox: Outbox[]; reachedRed: boolean; onConfirmed?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const byKind = new Map(outbox.map(o => [o.kind, o]));

  const confirm = async () => {
    if (!eventId || !window.confirm('Отправить публичное предупреждение жителям и фермерам в Telegram?')) return;
    setBusy(true); setErr('');
    try { await confirmWarning(eventId); onConfirmed?.(); } catch (e) { setErr(String((e as Error).message)); }
    setBusy(false);
  };

  return (
    <ul className="flex flex-col divide-y divide-line">
      {RECIPIENTS.map(({ kind, icon: Icon, who, what, when }) => {
        const o = byKind.get(kind);
        return (
          <li key={kind} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            <div className={`w-9 h-9 rounded-full flex-shrink-0 flex items-center justify-center ${o ? 'bg-accent text-white' : 'bg-[#efefec] text-mute'}`}>
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              <p className="text-[13px] font-bold leading-tight">{who}</p>
              <p className="text-[12px] text-mute leading-snug">{what}</p>
              {o ? (
                <p className="text-[11px] font-bold text-accent-dark">
                  Отправлено в {time(o.ts)} · {o.sent ? `получателей: ${o.sent}` : 'нет подписчиков в Telegram'}
                </p>
              ) : kind === 'residents' && reachedRed && eventId ? (
                <div className="mt-1"><PillButton tone="red" onClick={confirm} disabled={busy}>{busy ? 'Отправляем…' : 'Подтвердить и предупредить'}</PillButton></div>
              ) : (
                <p className="label-caps mt-0.5">{when}</p>
              )}
              {kind === 'residents' && err && <p className="text-[11px] text-red-600">{err}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function ProbaBars({ event }: { event: Event }) {
  const top = Object.entries(event.proba ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (!top.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {top.map(([k, p]) => (
        <div key={k} className="flex items-center gap-2 text-[12px]">
          <span className={`w-36 truncate ${k === event.event_type ? 'font-bold' : 'text-mute'}`}>{TYPE[k] ?? k}</span>
          <div className="flex-1 h-2 bg-[#efefec] rounded-full overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${p * 100}%`, background: k === event.event_type ? LEVEL[event.level].color : '#c9ccd1' }} />
          </div>
          <span className="w-9 text-right font-data">{Math.round(p * 100)}%</span>
        </div>
      ))}
    </div>
  );
}

export function Signals({ signals }: { signals: string[] }) {
  if (!signals.length) return <span className="text-[12px] text-mute">—</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {signals.map(s => <span key={s} className="px-2.5 py-0.5 rounded-full bg-[#efefec] text-[11px] font-bold">{SIGNAL[s] ?? s}</span>)}
    </div>
  );
}

export function ContextLine({ event }: { event: Event }) {
  const c = event.context ?? {};
  const items = [
    c.rain_mm_24h != null && `Осадки за 24 ч: ${c.rain_mm_24h.toFixed(1)} мм`,
    c.snowmelt && 'Оттепель после снега',
    c.daylight != null && (c.daylight ? 'День: pH может расти из-за фотосинтеза' : 'Ночь'),
  ].filter(Boolean) as string[];
  return (
    <div className="flex flex-col gap-1.5">
      {c.downgraded && (
        <p className="text-[12px] font-bold text-[#8a6a00] bg-[#fdf5d8] px-3 py-2 rounded-lg">
          Похоже на смыв после дождя — уровень тревоги снижен на одну ступень
        </p>
      )}
      {items.map(i => <p key={i} className="text-[12px] text-mute">{i}</p>)}
    </div>
  );
}

/**
 * Камера во всю правую часть «Мониторинга». Сначала живой поток (/api/camera), если его нет — последний кадр
 * из river-ml, и только без него — средний цвет воды. Живой поток перепроверяется раз в 30 с.
 */
export function CameraView({ camera, liveUrl, frameUrl }: { camera: Camera | null; liveUrl: string; frameUrl?: string }) {
  const color = camera?.L != null && camera.a != null && camera.b != null ? labToRgb(camera.L, camera.a, camera.b) : '#d2d4d8';
  const [live, setLive] = useState(true);
  const [frameOk, setFrameOk] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (live) return;
    const t = setTimeout(() => { setLive(true); setRetry(r => r + 1); }, 30000);
    return () => clearTimeout(t);
  }, [live]);
  useEffect(() => setFrameOk(true), [frameUrl]);

  const showFrame = !live && !!frameUrl && frameOk;
  const label = live ? 'Камера · прямой эфир' : showFrame ? 'Последний кадр камеры' : 'Камера недоступна · средний цвет воды';
  return (
    <div className="absolute inset-0" style={{ background: live || showFrame ? '#1c2320' : color }}>
      {live && <img key={retry} src={`${liveUrl}?r=${retry}`} alt="Камера поста" className="absolute inset-0 w-full h-full object-contain" onError={() => setLive(false)} />}
      {showFrame && <img src={frameUrl} alt="Последний кадр камеры" className="absolute inset-0 w-full h-full object-contain" onError={() => setFrameOk(false)} />}
      <div className="absolute left-4 top-4 z-[500] bg-white rounded-xl shadow-lg px-3.5 py-2.5 flex items-center gap-5">
        <span className="flex items-center gap-2 text-[13px] font-extrabold">
          {live ? <span className="w-2.5 h-2.5 rounded-full bg-[#e5484d] animate-pulse" /> : <span className="w-3 h-3 rounded-full border border-black/10" style={{ background: color }} />}
          {label}
          {camera && !live && <span className="text-[11px] font-normal text-mute font-data">{time(camera.ts)}</span>}
        </span>
        {[['ΔE цвета', fmt(camera?.dE, 1)], ['Мутность', fmt(camera?.turbidity, 2)], ['Пена', camera?.foam == null ? '—' : `${(camera.foam * 100).toFixed(1)}%`]].map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <span className="text-[10px] text-mute">{k}</span>
            <span className="text-[14px] font-bold font-data leading-tight">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
