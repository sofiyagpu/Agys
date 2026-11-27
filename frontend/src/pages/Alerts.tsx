import { renderSVG } from 'uqr';
import { usePoll, type Outbox } from '@/api';
import { RECIPIENTS } from '@/components/EventParts';
import { Card, Crumbs, KIND, LEVEL, dateTime } from '@/ui';

interface BotInfo { enabled: boolean; username: string; subscribers: { role: string; lang: string; n: number }[]; outbox: Outbox[] }

const ROLE: Record<string, string> = { lab: 'lab', department: 'department', enterprise: 'enterprise', residents: 'resident' };
const PANEL: Record<string, string> = {
  lab: 'linear-gradient(135deg, #1f8aa8, #2f6fed)', department: 'linear-gradient(135deg, #232c5e, #3d4b96)',
  enterprise: 'linear-gradient(135deg, #5b6470, #9aa3ad)', residents: 'linear-gradient(135deg, #f08a3c, #e5484d)',
};
const RULES: [string, string, string][] = [
  [LEVEL.yellow.color, 'Аномалия по одному сигналу', 'Никому. Пост переизмеряет чаще, событие видно только на дашборде.'],
  [LEVEL.orange.color, 'Подтверждено двумя сигналами', 'Лаборатории: взять пробу в створе поста в течение 2 ч.'],
  [LEVEL.red.color, 'Сильное и долгое событие', 'Департаменту — пакет доказательств с кнопкой подтверждения. Предприятиям — проверить очистные и дамбы.'],
  [LEVEL.red.color, 'После подтверждения человеком', 'Жителям и фермерам на казахском и русском: 24 ч не поливать, не поить скот, не ловить рыбу.'],
  [LEVEL.green.color, 'Возврат к норме', 'Лаборатории и департаменту — отбой.'],
];

export function Alerts() {
  const [info] = usePoll<BotInfo>('/api/bot', 5000);
  const link = info?.username ? `https://t.me/${info.username}` : '';
  const count = (role: string, lang?: string) => (info?.subscribers ?? []).filter(s => s.role === role && (!lang || s.lang === lang)).reduce((a, s) => a + s.n, 0);

  return (
    <div className="p-5 md:p-8 max-w-[1280px] mx-auto flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Crumbs items={[['Оповещения', '#/alerts'], ['Telegram']]} />
        <h1 className="text-[26px] font-black tracking-tight text-navy">Кто и что получает</h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {RECIPIENTS.map(({ kind, icon: Icon, who, tag, what }) => {
          const role = ROLE[kind];
          return (
            <article key={kind} className="bg-white rounded-[28px] overflow-hidden flex min-h-[190px] shadow-[0_10px_40px_rgba(35,44,94,0.06)]">
              <div className="flex-1 p-6 flex flex-col gap-1.5">
                <h2 className="text-[21px] font-black text-navy leading-tight">{who}</h2>
                <p className="text-[12px] font-extrabold uppercase tracking-[0.04em] text-teal">{tag}</p>
                <p className="text-[14px] text-ink/80 leading-relaxed mt-1">{what}</p>
                <p className="mt-auto pt-2 text-[12px] text-mute">
                  Подписчиков: <b className="text-ink font-data">{count(role)}</b> · каз {count(role, 'kk')} · рус {count(role, 'ru')}
                </p>
              </div>
              <div className="w-[34%] flex-shrink-0 flex items-center justify-center" style={{ background: PANEL[kind] }}>
                <Icon className="w-14 h-14 text-white/90" strokeWidth={1.5} />
              </div>
            </article>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 items-start">
        <div className="flex flex-col gap-5">
          <Card title="Правила рассылки">
            <ul className="flex flex-col gap-3">
              {RULES.map(([c, t, d]) => (
                <li key={t} className="flex gap-3">
                  <span className="w-1 rounded-full flex-shrink-0" style={{ background: c }} />
                  <div><p className="text-[13px] font-bold">{t}</p><p className="text-[12px] text-mute">{d}</p></div>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Журнал отправленного">
            {!info?.outbox.length ? <p className="text-[12px] text-mute">Пока ничего не отправлялось</p> : (
              <ul className="flex flex-col divide-y divide-line">
                {info.outbox.map(o => (
                  <li key={`${o.event_id}-${o.kind}`} className="py-3 first:pt-0 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <a href={`#/events/${o.event_id}`} className="text-[13px] font-bold hover:text-accent-dark">{KIND[o.kind] ?? o.kind}</a>
                      <span className="text-[11px] font-data text-mute">{dateTime(o.ts)} · получателей {o.sent}</span>
                    </div>
                    {/* Текст наш, но рендерим без HTML на всякий случай */}
                    <p className="text-[12px] text-mute whitespace-pre-line line-clamp-4">{o.text?.replace(/<[^>]+>/g, '')}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card title="Бот">
          {info?.enabled ? (
            link ? <>
              <div className="w-full aspect-square [&>svg]:w-full [&>svg]:h-full" dangerouslySetInnerHTML={{ __html: renderSVG(link) }} />
              <a href={link} target="_blank" rel="noreferrer" className="text-center text-[14px] font-extrabold text-accent-dark">@{info.username}</a>
              <p className="text-[12px] text-mute text-center">Отсканируйте, выберите язык и роль — предупреждения придут сюда</p>
            </> : <p className="text-[12px] text-mute">Бот подключается к Telegram…</p>
          ) : (
            <div className="flex flex-col gap-2 text-[12px] text-mute leading-relaxed">
              <p className="font-bold text-[#8a6a00] bg-[#fdf5d8] px-3 py-2 rounded-lg">Бот выключен: не задан TG_BOT_TOKEN</p>
              <p>1. Создайте бота у @BotFather, получите токен.</p>
              <p>2. Положите <code className="font-data bg-[#efefec] px-1 rounded">TG_BOT_TOKEN=…</code> в backend/.env и запустите ./run.sh</p>
              <p>Пока бот выключен, сообщения всё равно формируются и видны в журнале.</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
