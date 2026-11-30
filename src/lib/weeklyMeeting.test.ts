import { describe, expect, it } from 'vitest';
import { compare, inWeek, perDayNeeded, planProgress, rates, stepsFromAction, weekOf, weeklySuggestions } from './weeklyMeeting';

const target = { leads: 70, agendamentos: 35, comparecimentos: 14, vendas: 4, faturamento: 24000, ticket: 6000 };
const goals = { agendamento: 50, comparecimento: 40, fechamento: 30 };

describe('reunião semanal', () => {
  it('semana de segunda a domingo', () => {
    const w = weekOf(new Date('2026-11-30T10:00:00'));
    expect(w.start.getDate()).toBe(30);
    expect(w.end.getDate()).toBe(6);
    expect(inWeek('2026-12-06', w)).toBe(true);
    expect(inWeek('2026-11-29', w)).toBe(false);
  });
  it('compara com a semana anterior', () => {
    expect(compare(12, 10)).toEqual({ diff: 2, pct: 20, direction: 'up' });
    expect(compare(5, 0).pct).toBeNull();
    expect(compare(3, 3).direction).toBe('same');
  });
  it('quanto falta por dia', () => {
    expect(perDayNeeded(10, 4, 3)).toBe(2);
    expect(perDayNeeded(10, 12, 3)).toBe(0);
  });
  it('sugere primeiro a etapa que mais custou vendas', () => {
    const last = { leads: 70, agendamentos: 35, comparecimentos: 7, vendas: 2, faturamento: 12000, ticket: 6000 };
    expect(rates(last).comparecimento).toBe(20);
    const s = weeklySuggestions(last, target, goals);
    expect(s[0].metric).toBe('comparecimento');
    expect(s[0].tone).toBe('critical');
    expect(s.every(x => x.action.length > 0)).toBe(true);
  });
  it('semana boa só traz o que manter', () => {
    const last = { leads: 80, agendamentos: 45, comparecimentos: 20, vendas: 7, faturamento: 42000, ticket: 6000 };
    const s = weeklySuggestions(last, target, goals);
    expect(s.length).toBeGreaterThan(0);
    expect(s.every(x => x.tone === 'good')).toBe(true);
  });
  it('quebra a ação em etapas', () => {
    expect(stepsFromAction('Responder em 5 min, ligar antes do texto e dar dois horários; seguir a régua (Dia 1, 2 e 3).'))
      .toEqual(['Responder em 5 min', 'Ligar antes do texto e dar dois horários', 'Seguir a régua (Dia 1, 2 e 3)']);
  });
  it('andamento do plano', () => {
    expect(planProgress({ status: 'pendente', steps: [{ id: 'a', text: 'x', done: true }, { id: 'b', text: 'y', done: false }] })).toBe(50);
    expect(planProgress({ status: 'concluido', steps: [] })).toBe(100);
    expect(planProgress({ status: 'pendente', steps: [] })).toBe(0);
  });
});
