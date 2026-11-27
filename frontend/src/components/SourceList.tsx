import type { Source, Suspect } from '@/api';
import { SOURCE_TYPE, time } from '@/ui';

/** Объекты выше по течению; во время события — кандидаты с вероятностью и оценкой времени сброса */
export function SourceList({ sources, suspects = [] }: { sources: Source[]; suspects?: Suspect[] }) {
  if (!sources.length) {
    return <p className="text-[12px] text-mute">Нет списка объектов: нужен river-ml/configs/sources.yaml (RIVERML_DIR).</p>;
  }
  const list: Suspect[] = suspects.length ? suspects : sources.map(s => ({ ...s, score: 0, travel_h: null, release_ts: null }));
  return (
    <ol className="flex flex-col divide-y divide-line">
      {list.map((s, i) => (
        <li key={s.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
          <span className={`w-6 h-6 flex-shrink-0 rounded-full text-[11px] font-extrabold flex items-center justify-center ${suspects.length ? 'bg-[#e5484d] text-white' : 'bg-[#efefec] text-mute'}`}>{i + 1}</span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-bold leading-tight truncate">{s.name}</p>
            <p className="text-[11px] text-mute">
              {SOURCE_TYPE[s.type] ?? s.type} · {s.river_km} км
              {s.travel_h != null && <> · ~{s.travel_h.toFixed(1)} ч до поста</>}
              {s.release_ts != null && <> · сброс около {time(s.release_ts)}</>}
            </p>
          </div>
          {suspects.length > 0 && <span className="font-data text-[13px] font-bold">{Math.round(s.score * 100)}%</span>}
        </li>
      ))}
    </ol>
  );
}
