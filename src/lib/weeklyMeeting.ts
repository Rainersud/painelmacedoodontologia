// Reunião semanal: comparação da semana passada e sugestões para a semana atual.
// Tudo aqui é cálculo puro (testado em weeklyMeeting.test.ts); a tela só desenha.
import { addDays, endOfWeek, format, startOfWeek } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export interface WeekRange { start: Date; end: Date }

export function weekOf(d: Date): WeekRange {
  return { start: startOfWeek(d, { weekStartsOn: 1 }), end: endOfWeek(d, { weekStartsOn: 1 }) };
}
export const shiftWeek = (d: Date, n: number) => addDays(startOfWeek(d, { weekStartsOn: 1 }), n * 7);
export const weekLabel = (w: WeekRange) => `${format(w.start, 'dd/MM')} a ${format(w.end, 'dd/MM')}`;
export const weekLongLabel = (w: WeekRange) =>
  `${format(w.start, "d 'de' MMM", { locale: ptBR })} a ${format(w.end, "d 'de' MMM", { locale: ptBR })}`;
export const inWeek = (isoDate: string, w: WeekRange) => {
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00`);
  return d >= w.start && d <= w.end;
};

export type Unit = 'count' | 'currency' | 'percent';
export interface Comparison { diff: number; pct: number | null; direction: 'up' | 'down' | 'same' }

/** Diferença contra a semana anterior. */
export function compare(cur: number, prev: number): Comparison {
  const diff = cur - prev;
  const pct = prev > 0 ? Math.round((diff / prev) * 100) : null;
  return { diff, pct, direction: Math.abs(diff) < 1e-9 ? 'same' : diff > 0 ? 'up' : 'down' };
}

/** Quanto falta por dia útil para fechar a meta da semana (contando hoje). */
export function perDayNeeded(target: number, done: number, bizDaysLeft: number): number {
  const missing = Math.max(0, target - done);
  return missing === 0 ? 0 : missing / Math.max(1, bizDaysLeft);
}

export interface FunnelWeek {
  leads: number; agendamentos: number; comparecimentos: number; vendas: number;
  faturamento: number; ticket: number;
}
export interface RateGoals { agendamento: number; comparecimento: number; fechamento: number }

export const rates = (n: FunnelWeek) => ({
  agendamento: n.leads ? (n.agendamentos / n.leads) * 100 : 0,
  comparecimento: n.agendamentos ? (n.comparecimentos / n.agendamentos) * 100 : 0,
  fechamento: n.comparecimentos ? (n.vendas / n.comparecimentos) * 100 : 0,
});

export type Tone = 'critical' | 'warning' | 'good';
export interface Suggestion {
  tone: Tone;
  /** o que aconteceu, em uma linha */
  title: string;
  /** por que importa (números da semana passada) */
  why: string;
  /** o que fazer nesta semana: vira item do plano de ação */
  action: string;
  /** métrica do plano de ação */
  metric: MetricKey;
  /** resultado esperado no fim da semana */
  expected: string;
}

export type MetricKey = 'leads' | 'agendamento' | 'comparecimento' | 'fechamento' | 'ticket' | 'faturamento' | 'indicacoes' | 'equipe';
export const METRIC_LABELS: Record<string, string> = {
  leads: 'Leads', agendamento: 'Agendamento', comparecimento: 'Comparecimento', fechamento: 'Fechamento',
  ticket: 'Ticket médio', faturamento: 'Faturamento', indicacoes: 'Indicações', equipe: 'Equipe',
  // valores antigos
  metas: 'Metas da clínica', incentivo: 'Plano de incentivo', cac: 'CAC e financeiro', vendas: 'Vendas', financeiro: 'Financeiro',
};

const fmtPct = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`;
const brl = (v: number) => `R$ ${Math.round(v).toLocaleString('pt-BR')}`;

/**
 * Sugestões para a semana atual a partir da semana passada: cada etapa do funil abaixo da
 * taxa meta vira uma ação, da que mais custou vendas para a que menos custou.
 */
export function weeklySuggestions(last: FunnelWeek, target: FunnelWeek, goals: RateGoals, actualRates?: RateGoals): Suggestion[] {
  // taxas reais vindas do painel (mesma conta da tabela); sem elas, calcula pelo funil
  const r = actualRates ?? rates(last);
  const comp = (r.comparecimento || goals.comparecimento) / 100;
  const fech = (r.fechamento || goals.fechamento) / 100;
  const ticket = last.ticket || target.ticket;
  const out: (Suggestion & { weight: number })[] = [];

  const stage = (
    metric: MetricKey, name: string, real: number, meta: number, base: number, noun: string,
    lost: number, action: string,
  ) => {
    if (base <= 0 || meta <= 0 || real >= meta) return;
    const vendas = Math.max(0, lost);
    out.push({
      tone: real < meta * 0.6 ? 'critical' : 'warning',
      title: `${name} abaixo da meta: ${fmtPct(real)} (meta ${fmtPct(meta)})`,
      why: `Foram ${base} ${noun} na semana.`
        + (vendas >= 0.5 ? ` Na meta, seriam cerca de ${Math.round(vendas)} venda(s) a mais (${brl(vendas * ticket)}).` : ''),
      action, metric, weight: vendas * ticket + 1,
      expected: `${name} de ${fmtPct(real)} para ${fmtPct(meta)} até o fim da semana`,
    });
  };

  stage('agendamento', 'Agendamento', r.agendamento, goals.agendamento, last.leads, 'leads',
    (last.leads * (goals.agendamento - r.agendamento)) / 100 * comp * fech,
    'Responder todo lead em até 5 minutos, ligar antes de mandar texto e oferecer sempre dois horários; seguir a régua dos não agendados (Dia 1, 2 e 3).');
  stage('comparecimento', 'Comparecimento', r.comparecimento, goals.comparecimento, last.agendamentos, 'agendamentos',
    (last.agendamentos * (goals.comparecimento - r.comparecimento)) / 100 * fech,
    'Fazer a jornada do comparecimento completa (–48h, –24h, dia e –1h) e reagendar quem faltar em até 30 minutos.');
  stage('fechamento', 'Fechamento', r.fechamento, goals.fechamento, last.comparecimentos, 'avaliações',
    (last.comparecimentos * (goals.fechamento - r.fechamento)) / 100,
    'Seguir o GPS do follow-up do Comercial 2 com cada orçamento em aberto e oferecer crédito (PAGMAIS / MAIORAL) na objeção de preço.');

  if (target.leads > 0 && last.leads < target.leads * 0.9) {
    const falta = target.leads - last.leads;
    out.push({
      tone: last.leads < target.leads * 0.6 ? 'critical' : 'warning',
      title: `Leads abaixo da meta: ${last.leads} de ${target.leads}`,
      why: `Faltaram ${falta} leads; sem volume o resto do funil não fecha a meta.`,
      action: 'Revisar verba e criativos do tráfego e pedir indicação a cada paciente atendido (script de indicação no ASCENSION).',
      metric: 'leads', weight: falta * (goals.agendamento / 100) * comp * fech * ticket,
      expected: `Chegar a ${target.leads} novos leads na semana`,
    });
  }
  if (last.vendas > 0 && target.ticket > 0 && last.ticket < target.ticket * 0.9) {
    out.push({
      tone: 'warning',
      title: `Ticket médio abaixo da meta: ${brl(last.ticket)} (meta ${brl(target.ticket)})`,
      why: `No ticket da meta, as ${last.vendas} venda(s) teriam rendido ${brl(last.vendas * (target.ticket - last.ticket))} a mais.`,
      action: 'Apresentar o plano completo de tratamento na avaliação antes das opções menores e mostrar o parcelamento.',
      metric: 'ticket', weight: last.vendas * (target.ticket - last.ticket),
      expected: `Ticket médio de ${brl(target.ticket)} ou mais`,
    });
  }

  out.sort((a, b) => b.weight - a.weight);

  // O que deu certo: manter
  const good: Suggestion[] = [];
  if (target.faturamento > 0 && last.faturamento >= target.faturamento) {
    good.push({
      tone: 'good', title: `Meta de faturamento batida: ${brl(last.faturamento)}`,
      why: `A meta da semana era ${brl(target.faturamento)}.`,
      action: 'Repetir a rotina da semana passada e registrar o que funcionou para a equipe.', metric: 'faturamento',
      expected: `Bater de novo a meta de ${brl(target.faturamento)}`,
    });
  }
  const best = ([
    ['agendamento', 'Agendamento', r.agendamento, goals.agendamento, last.leads],
    ['comparecimento', 'Comparecimento', r.comparecimento, goals.comparecimento, last.agendamentos],
    ['fechamento', 'Fechamento', r.fechamento, goals.fechamento, last.comparecimentos],
  ] as const).filter(([, , real, meta, base]) => base >= 3 && meta > 0 && real >= meta);
  if (best.length) {
    const [metric, name, real, meta] = best[0];
    good.push({
      tone: 'good', title: `${name} acima da meta: ${fmtPct(real)} (meta ${fmtPct(meta)})`,
      why: 'Esta etapa está funcionando.',
      action: `Manter o processo de ${name.toLowerCase()} e usar como exemplo no treinamento da equipe.`, metric,
      expected: `${name} em ${fmtPct(meta)} ou mais`,
    });
  }

  return [...out.map(({ weight: _w, ...s }) => s), ...good];
}

// ------------------------------------------------------------------ plano de ação

export interface StepLike { id: string; text: string; done: boolean }

/** Quebra a ação sugerida em etapas para acompanhar ("a, b; c" → 3 etapas). */
export function stepsFromAction(action: string): string[] {
  return action
    .replace(/\.$/, '')
    .split(/;\s+|,\s+(?![^()]*\))/)
    .map(t => t.trim())
    .filter(Boolean)
    .map(t => t.charAt(0).toUpperCase() + t.slice(1));
}

/** Andamento do plano (0 a 100): pelas etapas, ou pelo status quando não há etapas. */
export function planProgress(p: { status: string; steps?: StepLike[] | null }): number {
  if (p.status === 'concluido') return 100;
  const steps = p.steps ?? [];
  if (steps.length) return Math.round((steps.filter(s => s.done).length / steps.length) * 100);
  return p.status === 'em_andamento' ? 50 : 0;
}

export const newStepId = () => Math.random().toString(36).slice(2, 10);
