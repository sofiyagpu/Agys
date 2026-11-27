import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, Bell, CalendarClock, ChevronDown, Droplets, Factory, PanelLeftClose, PanelLeftOpen, Send } from 'lucide-react';
import './index.css';
import { usePoll, type State } from '@/api';
import { LEVEL } from '@/ui';
import { Overview } from '@/pages/Overview';
import { Events } from '@/pages/Events';
import { EventReport } from '@/pages/EventReport';
import { Alerts } from '@/pages/Alerts';

const TABS = [['#/', 'Мониторинг'], ['#/events', 'События'], ['#/alerts', 'Оповещения']] as const;

function useHash() {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => {
    const on = () => setHash(location.hash || '#/');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
}

/** Погода у поста (Усть-Каменогорск) прямо из браузера; та же Open-Meteo, что у river-ml */
function Weather() {
  const [w, setW] = useState<{ t: number; rain: number } | null>(null);
  useEffect(() => {
    fetch('https://api.open-meteo.com/v1/forecast?latitude=49.95&longitude=82.61&current=temperature_2m&hourly=precipitation&past_hours=24&forecast_hours=0')
      .then(r => r.json())
      .then(d => setW({ t: d.current.temperature_2m, rain: (d.hourly.precipitation as number[]).reduce((a, b) => a + (b ?? 0), 0) }))
      .catch(() => {});
  }, []);
  if (!w) return null;
  return (
    <span className="hidden md:inline text-[12px] text-white/70 font-semibold whitespace-nowrap">
      {w.t.toFixed(0)}°C · осадки {w.rain.toFixed(1)} мм/24 ч
    </span>
  );
}

function SideItem({ href, icon: Icon, label, active, sub, onClick }: {
  href?: string; icon?: typeof Activity; label: string; active?: boolean; sub?: boolean; onClick?: () => void;
}) {
  const cls = sub
    ? `block pl-4 py-1.5 text-[13px] border-l-2 ${active ? 'border-accent-dark text-ink font-bold' : 'border-line text-mute hover:text-ink'}`
    : `flex items-center gap-2.5 py-2 text-[14px] ${active ? 'text-accent-dark font-bold' : 'text-ink/80 hover:text-ink'}`;
  return (
    <a href={href} onClick={onClick} className={cls}>
      {Icon && <Icon className="w-4 h-4" />}{label}
    </a>
  );
}

function App() {
  const hash = useHash();
  const [node, setNode] = useState<string | undefined>();
  const [side, setSide] = useState(true);
  const [state, refresh] = usePoll<State>(`/api/state${node ? `?node=${node}` : ''}`, 2000);
  const report = hash.match(/^#\/events\/(\w+)/)?.[1];
  const tab = report ? '#/events' : TABS.find(([h]) => h === hash)?.[0] ?? '#/';
  const level = state?.event?.level ?? 'green';
  const age = state?.telemetry ? Math.max(0, Math.round(state.now - state.telemetry.ts)) : null;

  // Подпункты мониторинга прокручивают левую панель к карточке
  const jump = (id: string) => () => { location.hash = '#/'; setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 50); };

  return (
    <div className="flex flex-col h-screen w-full overflow-hidden print-flat">
      <header className="no-print h-14 flex-shrink-0 bg-bar text-white flex items-center gap-8 px-5">
        <a href="#/" className="flex items-baseline gap-0.5 text-[22px] font-extrabold tracking-tight lowercase">
          agys<span className="w-1.5 h-1.5 rounded-full bg-accent self-start mt-1.5" />
        </a>
        <nav className="hidden sm:flex items-center gap-6 h-full">
          {TABS.map(([h, label]) => (
            <a key={h} href={h} className={`h-full flex items-center text-[14px] border-b-2 ${tab === h ? 'font-extrabold border-accent' : 'font-semibold text-white/75 border-transparent hover:text-white'}`}>{label}</a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-5">
          <Weather />
          <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 text-[12px] font-semibold whitespace-nowrap">
            <span className={`w-2 h-2 rounded-full ${state?.online ? 'bg-[#3fb67b]' : 'bg-[#e5484d]'}`} />
            {!state ? 'нет связи с сервером' : state.online ? `пост в сети · ${age} с` : age == null ? 'данных ещё нет' : 'пост не на связи'}
          </span>
          <a href="#/events" className="relative text-white/80 hover:text-white" aria-label="События">
            <Bell className="w-5 h-5" />
            {level !== 'green' && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-bar" style={{ background: LEVEL[level].color }} />}
          </a>
        </div>
      </header>

      <div className="flex-1 flex min-h-0 print-flat">
        {side && (
          <aside className="no-print hidden md:flex w-60 flex-shrink-0 flex-col bg-white border-r border-line overflow-y-auto">
            <div className="p-5 flex flex-col gap-6 flex-1">
              <div className="flex flex-col gap-1.5">
                <span className="label-caps">Пост</span>
                <label className="relative flex items-center">
                  <select value={state?.node ?? ''} onChange={e => setNode(e.target.value)}
                    className="appearance-none w-full bg-transparent text-[15px] font-extrabold pr-6 cursor-pointer outline-none">
                    {(state?.nodes ?? ['post-1']).map(n => <option key={n} value={n}>{n === state?.node ? state.post.ru : n}</option>)}
                  </select>
                  <ChevronDown className="w-4 h-4 absolute right-0 pointer-events-none text-mute" />
                </label>
                {state && <span className="text-[12px] text-mute -mt-1">р. {state.post.river_ru}</span>}
              </div>

              <div className="flex flex-col">
                <span className="label-caps mb-1">Мониторинг</span>
                <SideItem href="#/" icon={Activity} label="Обзор" active={tab === '#/'} />
                <div className="ml-2 flex flex-col">
                  <SideItem sub label="Датчики в воде" onClick={jump('sensors')} />
                  <SideItem sub label="Камера" onClick={jump('camera')} />
                  <SideItem sub label="Источники" onClick={jump('sources')} />
                </div>
              </div>

              <div className="flex flex-col">
                <span className="label-caps mb-1">Журнал</span>
                <SideItem href="#/events" icon={CalendarClock} label="События" active={tab === '#/events' && !report} />
                <SideItem href="#/events" icon={Droplets} label="Отчёты" active={!!report} />
              </div>

              <div className="flex flex-col">
                <span className="label-caps mb-1">Оповещения</span>
                <SideItem href="#/alerts" icon={Send} label="Telegram" active={tab === '#/alerts'} />
                <SideItem icon={Factory} label="Кому и что" onClick={jump('alerts')} />
              </div>
            </div>
            <button onClick={() => setSide(false)} className="flex items-center gap-2 px-5 py-4 border-t border-line text-[13px] text-mute hover:text-ink">
              <PanelLeftClose className="w-4 h-4" />Скрыть панель
            </button>
          </aside>
        )}
        {!side && (
          <button onClick={() => setSide(true)} aria-label="Показать панель"
            className="no-print hidden md:flex w-10 flex-shrink-0 items-start justify-center pt-4 bg-white border-r border-line text-mute hover:text-ink">
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        <main className="flex-1 min-w-0 overflow-y-auto print-flat pb-14 sm:pb-0">
          {report ? <EventReport id={report} />
            : tab === '#/events' ? <Events node={state?.node} />
            : tab === '#/alerts' ? <Alerts />
            : <Overview state={state} refresh={refresh} />}
        </main>
      </div>

      <nav className="no-print sm:hidden fixed bottom-0 inset-x-0 h-14 bg-bar flex z-[1000]">
        {TABS.map(([h, label]) => (
          <a key={h} href={h} className={`flex-1 flex items-center justify-center text-[12px] font-bold ${tab === h ? 'text-accent' : 'text-white/70'}`}>{label}</a>
        ))}
      </nav>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
