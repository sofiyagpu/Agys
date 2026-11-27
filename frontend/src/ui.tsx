import type { ReactNode } from 'react';
import type { Level } from '@/api';

export const LEVEL: Record<Level, { color: string; tint: string; text: string; name: string; title: string; pill: string; action: string }> = {
  green:  { color: '#3fb67b', tint: '#e6f6ed', text: '#1d7a4b', name: 'Норма', pill: 'Всё в норме', title: 'Вода в норме', action: 'Показатели в пределах фона, действий не требуется' },
  yellow: { color: '#f2c230', tint: '#fdf5d8', text: '#8a6a00', name: 'Аномалия', pill: 'Наблюдаем', title: 'Аномалия по одному сигналу', action: 'Пост переизмеряет чаще. Никого не беспокоим' },
  orange: { color: '#f08a3c', tint: '#fdece0', text: '#a6500e', name: 'Подтверждено', pill: 'Нужно внимание', title: 'Подтверждено несколькими сигналами', action: 'Лаборатории отправлен запрос на внеплановый отбор пробы' },
  red:    { color: '#e5484d', tint: '#fde6eb', text: '#c4284f', name: 'Сильное событие', pill: 'Срочные действия', title: 'Сильное и долгое событие', action: 'Пакет доказательств у департамента. Жители — после подтверждения человеком' },
};
export const LEVELS: Level[] = ['green', 'yellow', 'orange', 'red'];

export const TYPE: Record<string, string> = {
  normal: 'Норма', acid: 'Кислотный сброс', alkali: 'Щелочной сброс', salt: 'Солевой сброс',
  turbid: 'Мутность (взвесь)', color: 'Изменение цвета', foam: 'Пена (ПАВ)', warm: 'Тёплый сброс',
  unknown: 'Неизвестное загрязнение',
};
export const SIGNAL: Record<string, string> = {
  ph: 'pH', ec: 'EC', t_water: 'T воды', turb: 'мутность', camera_color: 'камера: цвет',
  camera_turbid: 'камера: мутность', camera_foam: 'камера: пена',
};
export const SOURCE_TYPE: Record<string, string> = {
  tailings: 'Хвостохранилище', mine: 'Шахта', wwtp: 'Очистные', industrial: 'Промышленность', agro: 'Агро',
};
export const KIND: Record<string, string> = {
  lab: 'Лаборатория: отбор пробы', department: 'Департамент: пакет доказательств', enterprise: 'Предприятия: проверить очистные',
  residents: 'Жители и фермеры: предупреждение', all_clear: 'Отбой',
};

export const COLORS = { ph: '#2c9b6f', ec25: '#6a56d8', t_water: '#ec6a2c', dE: '#1f8aa8', turbidity: '#9a7140', foam: '#16a5c4' };

export const time = (ts: number) => new Date(ts * 1000).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
export const dateTime = (ts: number) => new Date(ts * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export const shortDate = (ts: number) => new Date(ts * 1000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
export const dur = (s: number) => s < 60 ? `${Math.round(s)} с` : s < 3600 ? `${Math.round(s / 60)} мин` : `${(s / 3600).toFixed(1)} ч`;
export const fmt = (v: number | null | undefined, digits = 1, sign = false) =>
  v == null ? '—' : (sign && v > 0 ? '+' : '') + v.toFixed(digits);

/** Средний цвет воды из CIE Lab (D65) → sRGB, чтобы показать его плашкой */
export function labToRgb(L: number, a: number, b: number): string {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const f = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const [x, y, z] = [0.95047 * f(fx), f(fy), 1.08883 * f(fz)];
  const lin = [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z];
  const c = lin.map(v => Math.round(255 * Math.min(1, Math.max(0, v > 0.0031308 ? 1.055 * v ** (1 / 2.4) - 0.055 : 12.92 * v))));
  return `rgb(${c.join(',')})`;
}

export function LevelBadge({ level, small, pill }: { level: Level; small?: boolean; pill?: boolean }) {
  const l = LEVEL[level];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-bold whitespace-nowrap ${small ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'}`}
      style={{ background: l.tint, color: l.text }}>
      {pill ? l.pill : l.name}
    </span>
  );
}

/** Полоса уровней с отметкой текущего — как шкала статуса влажности */
export function LevelScale({ level }: { level: Level }) {
  const i = LEVELS.indexOf(level);
  return (
    <div className="relative pt-1">
      <div className="flex gap-1">
        {LEVELS.map(l => <div key={l} className="h-2 flex-1 rounded-full" style={{ background: LEVEL[l].color, opacity: l === level ? 1 : 0.35 }} />)}
      </div>
      <span className="absolute top-0 w-4 h-4 rounded-full bg-white border-[3px] shadow" style={{ left: `calc(${(i + 0.5) * 25}% - 8px)`, borderColor: LEVEL[level].color }} />
    </div>
  );
}

export function KV({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[11px] text-mute">{label}</span>
      <span className="text-[13px] font-bold truncate">{children}</span>
    </div>
  );
}

export function Card({ title, right, children, className = '', id }: { title?: string; right?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`card p-4 flex flex-col gap-3 min-w-0 scroll-mt-4 ${className}`}>
      {(title || right) && (
        <div className="flex items-center justify-between gap-3">
          {title && <h3 className="text-[14px] font-extrabold">{title}</h3>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function PillButton({ children, onClick, href, tone = 'accent', disabled }: {
  children: ReactNode; onClick?: () => void; href?: string; tone?: 'accent' | 'red' | 'dark'; disabled?: boolean;
}) {
  const cls = `no-print inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full text-[12px] font-bold text-white transition-colors disabled:opacity-50 ${
    tone === 'red' ? 'bg-[#e5484d] hover:bg-[#d23c41]' : tone === 'dark' ? 'bg-bar hover:bg-black' : 'bg-accent hover:bg-accent-dark'}`;
  return href ? <a href={href} className={cls}>{children}</a> : <button onClick={onClick} disabled={disabled} className={cls}>{children}</button>;
}

export function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex bg-[#efefec] p-0.5 rounded-full">
      {options.map(([v, label]) => (
        <button key={v} onClick={() => onChange(v)}
          className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${value === v ? 'bg-white shadow-sm text-ink' : 'text-mute hover:text-ink'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** «← Посты / Пост №1 · р. Ульба» */
export function Crumbs({ items }: { items: [string, string?][] }) {
  return (
    <nav className="no-print flex items-center gap-1.5 text-[12px] text-mute">
      <span className="text-[15px] leading-none">&larr;</span>
      {items.map(([label, href], i) => (
        <span key={label} className="flex items-center gap-1.5">
          {i > 0 && <span>/</span>}
          {href ? <a href={href} className="hover:text-ink">{label}</a> : <span className="font-bold text-ink">{label}</span>}
        </span>
      ))}
    </nav>
  );
}
