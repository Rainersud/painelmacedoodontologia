import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  AlertTriangle, ArrowDown, ArrowRight, ArrowUp, BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight,
  CircleAlert, ExternalLink, Lightbulb, ListChecks, Loader2, Minus, Plus, Target, ThumbsUp, Trash2, Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useMeetings, useMeetingActionPlans, useMeetingTrainingLinks, type Meeting, type MeetingActionPlan } from '@/hooks/useMeetings';
import { useClinicGoalsPanel, type PanelMetric } from '@/hooks/useClinicGoalsPanel';
import { usePlanoIncentivo } from '@/hooks/usePlanoIncentivo';
import { useTeamNames } from '@/hooks/useTeamNames';
import { formatCurrency } from '@/lib/currency';
import { safeUrl, isValidHttpUrl } from '@/lib/sanitize';
import {
  METRIC_LABELS, compare, inWeek, perDayNeeded, shiftWeek, weekLabel, weekLongLabel, weekOf, weeklySuggestions,
  type FunnelWeek, type MetricKey, type Suggestion,
} from '@/lib/weeklyMeeting';

/** Reuniões: todos os acessos visualizam; só o administrador cria, edita e apaga. */
function useReadOnly() {
  const { isAdmin } = useAuth();
  return !isAdmin;
}

const ROWS: { key: string; label: string; unit: 'count' | 'currency' }[] = [
  { key: 'leads', label: 'Novos leads', unit: 'count' },
  { key: 'agendamentos', label: 'Agendamentos', unit: 'count' },
  { key: 'comparecimentos', label: 'Comparecimentos', unit: 'count' },
  { key: 'vendas', label: 'Vendas', unit: 'count' },
  { key: 'ticket_medio', label: 'Ticket médio', unit: 'currency' },
  { key: 'faturamento', label: 'Faturamento', unit: 'currency' },
];
const RATE_ROWS: { key: string; label: string }[] = [
  { key: 'agendamentos', label: 'Taxa de agendamento' },
  { key: 'comparecimentos', label: 'Taxa de comparecimento' },
  { key: 'vendas', label: 'Taxa de fechamento' },
];
const PLAN_METRICS: MetricKey[] = ['leads', 'agendamento', 'comparecimento', 'fechamento', 'ticket', 'faturamento', 'indicacoes', 'equipe'];

const brl0 = (v: number) => `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
const fmt = (v: number, unit: 'count' | 'currency') => (unit === 'currency' ? brl0(v) : String(Math.round(v)));
const pctNum = (s?: string) => (s ? parseFloat(s.replace('%', '').replace(',', '.')) || 0 : 0);
const pctTxt = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const byKey = (ms: PanelMetric[] | undefined, k: string) => ms?.find(m => m.key === k);

function funnelOf(ms: PanelMetric[] | undefined, field: 'current' | 'target'): FunnelWeek {
  const v = (k: string) => byKey(ms, k)?.[field] ?? 0;
  return {
    leads: v('leads'), agendamentos: v('agendamentos'), comparecimentos: v('comparecimentos'),
    vendas: v('vendas'), faturamento: v('faturamento'), ticket: v('ticket_medio'),
  };
}

// ------------------------------------------------------------------ página

export default function Reunioes() {
  const readOnly = useReadOnly();
  const [anchor, setAnchor] = useState(() => new Date());
  const week = weekOf(anchor);
  const lastWeek = weekOf(shiftWeek(anchor, -1));
  const thisWeek = weekOf(new Date());
  const isCurrent = week.start.getTime() === thisWeek.start.getTime();

  const cur = useClinicGoalsPanel('semana', undefined, undefined, week.start);
  const last = useClinicGoalsPanel('semana', undefined, undefined, lastWeek.start);
  const before = useClinicGoalsPanel('semana', undefined, undefined, shiftWeek(anchor, -2));
  const { data: bonus } = usePlanoIncentivo(lastWeek.start);

  const { meetings, createMeeting, updateMeeting } = useMeetings();
  const meeting = meetings.find(m => inWeek(m.meeting_date, week));
  const prevMeeting = meetings.find(m => inWeek(m.meeting_date, lastWeek));

  const plans = useMeetingActionPlans(meeting?.id);

  const lastMs = last.data?.metrics;
  const goals = {
    agendamento: pctNum(byKey(lastMs, 'agendamentos')?.rate?.targetDisplay),
    comparecimento: pctNum(byKey(lastMs, 'comparecimentos')?.rate?.targetDisplay),
    fechamento: pctNum(byKey(lastMs, 'vendas')?.rate?.targetDisplay),
  };
  const suggestions = useMemo(
    () => (lastMs ? weeklySuggestions(funnelOf(lastMs, 'current'), funnelOf(lastMs, 'target'), goals, {
      agendamento: pctNum(byKey(lastMs, 'agendamentos')?.rate?.display),
      comparecimento: pctNum(byKey(lastMs, 'comparecimentos')?.rate?.display),
      fechamento: pctNum(byKey(lastMs, 'vendas')?.rate?.display),
    }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lastMs],
  );

  const ensureMeeting = async (): Promise<string | null> => {
    if (meeting) return meeting.id;
    const today = new Date();
    const date = today >= week.start && today <= week.end ? today : week.start;
    try {
      const m = await createMeeting.mutateAsync({ meeting_date: format(date, 'yyyy-MM-dd'), period_type: 'semanal' });
      return m.id;
    } catch { return null; }
  };

  const addPlan = async (p: { description: string; responsible: string; execution_date: string | null; related_metric: string | null }) => {
    const id = await ensureMeeting();
    if (!id) return false;
    await plans.addPlan.mutateAsync({ meeting_id: id, completion_date: null, status: 'pendente', ...p });
    return true;
  };

  return (
    <AppLayout title="Reuniões Semanais">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Cabeçalho: escolha da semana */}
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">Reunião da semana</h2>
            <p className="text-sm text-muted-foreground">
              Resultado da semana passada, o que melhorar e o plano para bater as metas.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border bg-card p-1">
            <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => setAnchor(a => shiftWeek(a, -1))} aria-label="Semana anterior">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-[170px] px-2 text-center">
              <p className="text-sm font-semibold">{weekLongLabel(week)}</p>
              <p className="text-xs text-muted-foreground">{isCurrent ? 'Esta semana' : meeting ? 'Reunião registrada' : 'Sem reunião registrada'}</p>
            </div>
            <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => setAnchor(a => shiftWeek(a, 1))} aria-label="Próxima semana">
              <ChevronRight className="h-4 w-4" />
            </Button>
            {!isCurrent && (
              <Button variant="outline" size="sm" className="ml-1 h-9" onClick={() => setAnchor(new Date())}>Esta semana</Button>
            )}
          </div>
        </header>

        {readOnly && (
          <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">Somente visualização. O plano e as anotações são editados pelo administrador.</p>
        )}

        <Step n={1} icon={CalendarDays} title={`Como foi a semana passada (${weekLabel(lastWeek)})`}
          desc="Realizado contra a meta da semana e contra a semana anterior.">
          {last.isLoading || before.isLoading ? <Loading /> : (
            <LastWeekResult last={lastMs} before={before.data?.metrics} bonus={bonus} lastWeekStart={lastWeek.start} />
          )}
        </Step>

        <Step n={2} icon={Lightbulb} title="O que melhorar nesta semana"
          desc="Sugestões a partir dos números da semana passada, da que mais custou vendas para a que menos custou.">
          {last.isLoading ? <Loading /> : (
            <SuggestionsList suggestions={suggestions} readOnly={readOnly} onAdd={s => addPlan({
              description: s.action, responsible: '', execution_date: null, related_metric: s.metric,
            })} />
          )}
        </Step>

        <Step n={3} icon={Target} title={isCurrent ? 'Metas desta semana' : `Metas da semana (${weekLabel(week)})`}
          desc="Quanto já foi feito e quanto falta por dia útil para fechar cada meta.">
          {cur.isLoading ? <Loading /> : <WeekGoals metrics={cur.data?.metrics} bizDone={cur.data?.businessDays ?? 0} bizTotal={cur.data?.totalBusinessDays ?? 0} isPast={week.end < new Date()} />}
        </Step>

        <Step n={4} icon={ListChecks} title="Plano de ação da semana" desc="O que cada pessoa vai fazer, até quando, e para qual meta.">
          <ActionPlan
            plans={plans.plans}
            readOnly={readOnly}
            onAdd={addPlan}
            onUpdate={(id, data) => plans.updatePlan.mutate({ id, ...data })}
            onDelete={id => plans.deletePlan.mutate(id)}
          />
          {prevMeeting && <PendingFromLastWeek meetingId={prevMeeting.id} readOnly={readOnly} onBring={p => addPlan({
            description: p.description, responsible: p.responsible, execution_date: null, related_metric: p.related_metric,
          })} />}
        </Step>

        <Step n={5} icon={BookOpen} title="Decisões e treinamento" desc="O que ficou decidido na reunião e o material para a equipe estudar.">
          {meeting ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <NotesPanel key={meeting.id} meeting={meeting} readOnly={readOnly}
                onSave={notes => updateMeeting.mutate({ id: meeting.id, general_notes: notes })} />
              <TrainingLinksPanel meetingId={meeting.id} readOnly={readOnly} />
            </div>
          ) : readOnly ? (
            <p className="text-sm text-muted-foreground">A reunião desta semana ainda não foi aberta.</p>
          ) : (
            <Button onClick={() => ensureMeeting()} disabled={createMeeting.isPending}>
              <Plus className="mr-2 h-4 w-4" /> Abrir a reunião desta semana
            </Button>
          )}
        </Step>
      </div>
    </AppLayout>
  );
}

// ------------------------------------------------------------------ peças

function Step({ n, icon: Icon, title, desc, children }: { n: number; icon: typeof Target; title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="monday-card p-4 sm:p-5" aria-labelledby={`step-${n}`}>
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground" aria-hidden>{n}</span>
        <div className="min-w-0">
          <h3 id={`step-${n}`} className="flex items-center gap-2 font-semibold"><Icon className="h-4 w-4 text-primary" aria-hidden /> {title}</h3>
          <p className="text-sm text-muted-foreground">{desc}</p>
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

const Loading = () => <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>;

function GoalChip({ hit, missing, unit }: { hit: boolean; missing: number; unit: 'count' | 'currency' }) {
  return hit ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success"><Check className="h-3 w-3" /> Batida</span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning-strong"><CircleAlert className="h-3 w-3" /> Faltou {fmt(missing, unit)}</span>
  );
}

function Trend({ cur, prev, unit, percent }: { cur: number; prev: number; unit: 'count' | 'currency'; percent?: boolean }) {
  const c = compare(cur, prev);
  const Icon = c.direction === 'up' ? ArrowUp : c.direction === 'down' ? ArrowDown : Minus;
  const diff = percent ? `${c.diff > 0 ? '+' : ''}${c.diff.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} p.p.`
    : `${c.diff > 0 ? '+' : c.diff < 0 ? '−' : ''}${fmt(Math.abs(c.diff), unit)}`;
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium tabular-nums',
      c.direction === 'up' ? 'text-success' : c.direction === 'down' ? 'text-destructive' : 'text-muted-foreground')}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {c.direction === 'same' ? 'Igual' : diff}
      {!percent && c.pct !== null && c.direction !== 'same' && <span className="text-muted-foreground font-normal">({c.pct > 0 ? '+' : ''}{c.pct}%)</span>}
    </span>
  );
}

function Bar({ pct }: { pct: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="presentation">
      <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-success' : 'bg-primary')} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

function LastWeekResult({ last, before, bonus, lastWeekStart }: {
  last?: PanelMetric[]; before?: PanelMetric[]; bonus?: ReturnType<typeof usePlanoIncentivo>['data']; lastWeekStart: Date;
}) {
  if (!last) return <p className="text-sm text-muted-foreground">Sem dados da semana passada.</p>;
  const rows = ROWS.map(r => {
    const m = byKey(last, r.key)!;
    const p = byKey(before, r.key);
    const pct = m.target > 0 ? Math.round((m.current / m.target) * 100) : 0;
    return { ...r, cur: m.current, target: m.target, prev: p?.current ?? 0, pct, hit: m.target > 0 && m.current >= m.target };
  });
  const hits = rows.filter(r => r.hit).length;
  const fat = rows.find(r => r.key === 'faturamento')!;

  const team = (bonus?.groups ?? []).map(g => {
    const w = g.weeks.find(x => x.week.start.getTime() === lastWeekStart.getTime());
    return w ? { label: g.label, owner: g.owner, hit: w.goals.filter(x => x.hit).length, total: w.goals.length, earned: w.earned } : null;
  }).filter(Boolean) as { label: string; owner: string; hit: number; total: number; earned: number }[];

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <Summary label="Metas batidas" value={`${hits} de ${rows.length}`} hint={hits === rows.length ? 'Semana completa' : `${rows.length - hits} ficaram abaixo`} />
        <Summary label="Faturamento" value={brl0(fat.cur)} hint={`${fat.pct}% da meta de ${brl0(fat.target)}`} />
        <Summary label="Contra a semana anterior" value={<Trend cur={fat.cur} prev={fat.prev} unit="currency" />} hint={`Antes: ${brl0(fat.prev)}`} />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Indicador</th>
              <th className="py-2 pr-3 font-medium text-right">Meta</th>
              <th className="py-2 pr-3 font-medium text-right">Realizado</th>
              <th className="w-40 py-2 pr-3 font-medium">% da meta</th>
              <th className="py-2 pr-3 font-medium">Situação</th>
              <th className="py-2 font-medium">vs semana anterior</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key} className="border-b last:border-0">
                <td className="py-2.5 pr-3 font-medium">{r.label}</td>
                <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">{fmt(r.target, r.unit)}</td>
                <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{fmt(r.cur, r.unit)}</td>
                <td className="py-2.5 pr-3">
                  <div className="flex items-center gap-2"><Bar pct={r.pct} /><span className="w-10 text-right text-xs tabular-nums">{r.pct}%</span></div>
                </td>
                <td className="py-2.5 pr-3"><GoalChip hit={r.hit} missing={r.target - r.cur} unit={r.unit} /></td>
                <td className="py-2.5"><Trend cur={r.cur} prev={r.prev} unit={r.unit} /></td>
              </tr>
            ))}
            {RATE_ROWS.map(r => {
              const m = byKey(last, r.key)?.rate;
              const p = byKey(before, r.key)?.rate;
              if (!m) return null;
              const real = pctNum(m.display), meta = pctNum(m.targetDisplay), prev = pctNum(p?.display);
              return (
                <tr key={`rate-${r.key}`} className="border-b last:border-0 bg-muted/30">
                  <td className="py-2.5 pr-3 pl-2 text-muted-foreground">{r.label}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">{pctTxt(meta)}</td>
                  <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{pctTxt(real)}</td>
                  <td className="py-2.5 pr-3"><div className="flex items-center gap-2"><Bar pct={meta ? (real / meta) * 100 : 0} /><span className="w-10" /></div></td>
                  <td className="py-2.5 pr-3">
                    {real >= meta
                      ? <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success"><Check className="h-3 w-3" /> Na meta</span>
                      : <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning-strong"><CircleAlert className="h-3 w-3" /> {pctTxt(meta - real)} abaixo</span>}
                  </td>
                  <td className="py-2.5"><Trend cur={real} prev={prev} unit="count" percent /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {team.length > 0 && (
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-medium"><Users className="h-4 w-4 text-muted-foreground" /> Equipe no plano de incentivo</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {team.map(t => (
              <div key={t.label} className="rounded-lg border p-3">
                <p className="text-sm font-medium">{t.owner || t.label}</p>
                <p className="text-xs text-muted-foreground">{t.label}</p>
                <p className="mt-1 text-sm">{t.hit} de {t.total} metas · {t.earned > 0 ? <span className="font-medium text-success">ganhou {formatCurrency(t.earned)}</span> : <span className="text-muted-foreground">sem bônus</span>}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function Summary({ label, value, hint }: { label: string; value: React.ReactNode; hint: string }) {
  return (
    <div className="rounded-xl border bg-muted/20 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function SuggestionsList({ suggestions, readOnly, onAdd }: { suggestions: Suggestion[]; readOnly: boolean; onAdd: (s: Suggestion) => Promise<boolean> }) {
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  if (!suggestions.length) return <p className="text-sm text-muted-foreground">Sem dados suficientes da semana passada para sugerir melhorias.</p>;
  return (
    <ul className="space-y-3">
      {suggestions.map(s => {
        const Icon = s.tone === 'good' ? ThumbsUp : s.tone === 'critical' ? AlertTriangle : CircleAlert;
        const done = added.has(s.title);
        return (
          <li key={s.title} className={cn('rounded-xl border p-3 sm:p-4',
            s.tone === 'critical' && 'border-destructive/30 bg-destructive/5',
            s.tone === 'warning' && 'border-warning/30 bg-warning/5',
            s.tone === 'good' && 'border-success/30 bg-success/5')}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <Icon className={cn('mt-0.5 h-5 w-5 shrink-0',
                s.tone === 'critical' ? 'text-destructive' : s.tone === 'warning' ? 'text-warning-strong' : 'text-success')} aria-hidden />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium">{s.title}</p>
                <p className="text-sm text-muted-foreground">{s.why}</p>
                <p className="flex gap-1.5 text-sm"><ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden /> <span>{s.action}</span></p>
              </div>
              {!readOnly && (
                <Button size="sm" variant={done ? 'ghost' : 'outline'} className="shrink-0" disabled={done || busy === s.title}
                  onClick={async () => {
                    setBusy(s.title);
                    const ok = await onAdd(s).catch(() => false);
                    setBusy(null);
                    if (ok) setAdded(a => new Set(a).add(s.title));
                  }}>
                  {done ? <><Check className="mr-1 h-4 w-4" /> No plano</> : <><Plus className="mr-1 h-4 w-4" /> Adicionar ao plano</>}
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function WeekGoals({ metrics, bizDone, bizTotal, isPast }: { metrics?: PanelMetric[]; bizDone: number; bizTotal: number; isPast: boolean }) {
  if (!metrics) return <p className="text-sm text-muted-foreground">Sem metas configuradas.</p>;
  const keys = ['leads', 'agendamentos', 'comparecimentos', 'vendas', 'faturamento'];
  const left = Math.max(1, bizTotal - bizDone + 1);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {keys.map(k => {
          const m = byKey(metrics, k);
          if (!m) return null;
          const unit = m.unit === 'currency' ? 'currency' : 'count';
          const pct = m.target > 0 ? Math.round((m.current / m.target) * 100) : 0;
          const missing = Math.max(0, m.target - m.current);
          const daily = perDayNeeded(m.target, m.current, left);
          const label = ROWS.find(r => r.key === k)?.label ?? m.label;
          return (
            <div key={k} className="rounded-xl border p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-lg font-semibold tabular-nums">{fmt(m.current, unit)} <span className="text-sm font-normal text-muted-foreground">de {fmt(m.target, unit)}</span></p>
              <div className="my-2"><Bar pct={pct} /></div>
              {missing === 0 ? (
                <p className="flex items-center gap-1 text-xs font-medium text-success"><Check className="h-3.5 w-3.5" /> Meta batida</p>
              ) : isPast ? (
                <p className="text-xs text-warning-strong">Faltou {fmt(missing, unit)}</p>
              ) : (
                <p className="text-xs"><span className="font-medium">Falta {fmt(missing, unit)}</span><span className="text-muted-foreground"> · {unit === 'currency' ? brl0(Math.ceil(daily)) : Math.ceil(daily)} por dia</span></p>
              )}
            </div>
          );
        })}
      </div>
      {!isPast && <p className="text-xs text-muted-foreground">{left} dia(s) útil(eis) restante(s) nesta semana, contando hoje.</p>}
    </>
  );
}

type NewPlan = { description: string; responsible: string; execution_date: string | null; related_metric: string | null };

function ActionPlan({ plans, readOnly, onAdd, onUpdate, onDelete }: {
  plans: MeetingActionPlan[]; readOnly: boolean;
  onAdd: (p: NewPlan) => Promise<boolean>;
  onUpdate: (id: string, data: { status?: string; completion_date?: string; responsible?: string }) => void;
  onDelete: (id: string) => void;
}) {
  const { data: team } = useTeamNames();
  const names = [...new Set(Object.values(team ?? {}).map(t => t.name))];
  const [desc, setDesc] = useState('');
  const [resp, setResp] = useState('');
  const [date, setDate] = useState('');
  const [metric, setMetric] = useState('');
  const [busy, setBusy] = useState(false);
  const done = plans.filter(p => p.status === 'concluido').length;

  const submit = async () => {
    if (!desc.trim() || !resp.trim()) { toast.error('Preencha a ação e o responsável.'); return; }
    setBusy(true);
    const ok = await onAdd({ description: desc.trim(), responsible: resp.trim(), execution_date: date || null, related_metric: metric || null }).catch(() => false);
    setBusy(false);
    if (ok) { setDesc(''); setDate(''); setMetric(''); }
  };

  return (
    <div className="space-y-3">
      {plans.length > 0 && (
        <p className="text-sm text-muted-foreground">{done} de {plans.length} ações concluídas</p>
      )}
      {plans.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
          Nenhuma ação ainda. {readOnly ? '' : 'Adicione uma sugestão do passo 2 ou escreva uma ação abaixo.'}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {plans.map(p => <PlanRow key={p.id} plan={p} names={names} readOnly={readOnly} onUpdate={onUpdate} onDelete={onDelete} />)}
        </ul>
      )}
      {!readOnly && (
        <div className="grid gap-2 rounded-xl bg-muted/30 p-3 sm:grid-cols-[1fr_160px_150px_170px_auto]">
          <Input placeholder="O que vai ser feito" value={desc} onChange={e => setDesc(e.target.value)} aria-label="Ação" />
          <Input placeholder="Responsável" value={resp} onChange={e => setResp(e.target.value)} list="team-names" aria-label="Responsável" />
          <Input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Prazo" />
          <Select value={metric} onValueChange={setMetric}>
            <SelectTrigger aria-label="Meta relacionada"><SelectValue placeholder="Meta relacionada" /></SelectTrigger>
            <SelectContent>{PLAN_METRICS.map(k => <SelectItem key={k} value={k}>{METRIC_LABELS[k]}</SelectItem>)}</SelectContent>
          </Select>
          <Button onClick={submit} disabled={busy}><Plus className="mr-1 h-4 w-4" /> Adicionar</Button>
          <datalist id="team-names">{names.map(n => <option key={n} value={n} />)}</datalist>
        </div>
      )}
    </div>
  );
}

function PlanRow({ plan: p, names, readOnly, onUpdate, onDelete }: {
  plan: MeetingActionPlan; names: string[]; readOnly: boolean;
  onUpdate: (id: string, data: { status?: string; completion_date?: string; responsible?: string }) => void;
  onDelete: (id: string) => void;
}) {
  const doneP = p.status === 'concluido';
  const overdue = !doneP && p.execution_date && new Date(`${p.execution_date}T23:59:59`) < new Date();
  const [resp, setResp] = useState(p.responsible);
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
      <button
        type="button"
        disabled={readOnly}
        onClick={() => onUpdate(p.id, doneP ? { status: 'pendente' } : { status: 'concluido', completion_date: format(new Date(), 'yyyy-MM-dd') })}
        className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2',
          doneP ? 'border-success bg-success text-success-foreground' : 'border-muted-foreground/40', !readOnly && 'hover:border-primary')}
        aria-label={doneP ? 'Marcar como não concluída' : 'Marcar como concluída'}
      >
        {doneP && <Check className="h-4 w-4" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm', doneP && 'text-muted-foreground line-through')}>{p.description}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {p.related_metric && <Badge variant="outline" className="text-xs">{METRIC_LABELS[p.related_metric] ?? p.related_metric}</Badge>}
          {p.execution_date && (
            <span className={cn(overdue && 'font-medium text-destructive')}>
              {overdue ? 'Atrasada · ' : 'Até '}{format(new Date(`${p.execution_date}T12:00:00`), 'dd/MM')}
            </span>
          )}
          {p.status === 'em_andamento' && <span>Em andamento</span>}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {readOnly ? (
          <span className="text-sm">{p.responsible || 'Sem responsável'}</span>
        ) : (
          <>
            <Input value={resp} onChange={e => setResp(e.target.value)} list="team-names" placeholder="Responsável" className="h-8 w-32 text-sm"
              onBlur={() => resp.trim() !== p.responsible && onUpdate(p.id, { responsible: resp.trim() })} aria-label="Responsável" />
            {!doneP && (
              <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onUpdate(p.id, { status: p.status === 'em_andamento' ? 'pendente' : 'em_andamento' })}>
                {p.status === 'em_andamento' ? 'Pausar' : 'Começar'}
              </Button>
            )}
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onDelete(p.id)} aria-label="Apagar ação"><Trash2 className="h-3.5 w-3.5" /></Button>
          </>
        )}
      </div>
    </li>
  );
}

function PendingFromLastWeek({ meetingId, readOnly, onBring }: { meetingId: string; readOnly: boolean; onBring: (p: MeetingActionPlan) => Promise<boolean> }) {
  const { plans, updatePlan } = useMeetingActionPlans(meetingId);
  const pending = plans.filter(p => p.status !== 'concluido');
  const [brought, setBrought] = useState<Set<string>>(new Set());
  if (!pending.length) return null;
  return (
    <div className="rounded-xl border border-warning/30 bg-warning/5 p-3">
      <p className="mb-2 flex items-center gap-2 text-sm font-medium"><CircleAlert className="h-4 w-4 text-warning-strong" /> Ficaram da semana passada ({pending.length})</p>
      <ul className="space-y-2">
        {pending.map(p => (
          <li key={p.id} className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center">
            <span className="flex-1">{p.description} <span className="text-muted-foreground">· {p.responsible || 'sem responsável'}</span></span>
            {!readOnly && (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="h-8" disabled={brought.has(p.id)} onClick={async () => {
                  const ok = await onBring(p).catch(() => false);
                  if (ok) {
                    setBrought(b => new Set(b).add(p.id));
                    updatePlan.mutate({ id: p.id, status: 'concluido', completion_date: format(new Date(), 'yyyy-MM-dd') });
                  }
                }}>Trazer para esta semana</Button>
                <Button size="sm" variant="ghost" className="h-8" onClick={() => updatePlan.mutate({ id: p.id, status: 'concluido', completion_date: format(new Date(), 'yyyy-MM-dd') })}>Concluída</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function NotesPanel({ meeting, readOnly, onSave }: { meeting: Meeting; readOnly: boolean; onSave: (notes: string) => void }) {
  const [notes, setNotes] = useState(meeting.general_notes || '');
  const dirty = notes !== (meeting.general_notes || '');
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Decisões da reunião</p>
      <Textarea value={notes} readOnly={readOnly} onChange={e => setNotes(e.target.value)} className="min-h-[160px]"
        placeholder="O que foi decidido, combinados com a equipe e recados importantes." />
      {!readOnly && <Button size="sm" onClick={() => onSave(notes)} disabled={!dirty}>Salvar decisões</Button>}
    </div>
  );
}

function TrainingLinksPanel({ meetingId, readOnly }: { meetingId: string; readOnly: boolean }) {
  const { links, addLink, deleteLink } = useMeetingTrainingLinks(meetingId);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const add = () => {
    if (!title || !url) return;
    if (!isValidHttpUrl(url)) { toast.error('Informe um link válido, começando com http:// ou https://'); return; }
    addLink.mutate({ title, url }, { onSuccess: () => { setTitle(''); setUrl(''); } });
  };
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Treinamento da semana</p>
      {links.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum material ainda.</p>
      ) : (
        <ul className="space-y-1">
          {links.map(l => (
            <li key={l.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
              <a href={safeUrl(l.url) ?? '#'} target="_blank" rel="noopener noreferrer nofollow" className="flex min-w-0 items-center gap-2 text-sm font-medium text-primary hover:underline">
                <ExternalLink className="h-4 w-4 shrink-0" /><span className="truncate">{l.title}</span>
              </a>
              {!readOnly && <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => deleteLink.mutate(l.id)} aria-label="Remover material"><Trash2 className="h-3 w-3" /></Button>}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Input placeholder="Título (ex.: aula de objeções)" value={title} onChange={e => setTitle(e.target.value)} aria-label="Título do material" />
          <Input placeholder="https://..." value={url} onChange={e => setUrl(e.target.value)} aria-label="Link do material" />
          <Button variant="outline" onClick={add} disabled={!title || !url || addLink.isPending}>Adicionar</Button>
        </div>
      )}
    </div>
  );
}
