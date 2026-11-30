-- Plano de ação da reunião semanal: registro completo do plano e acompanhamento na semana.
alter table public.meeting_action_plans
  add column if not exists details text,
  add column if not exists expected_result text,
  add column if not exists steps jsonb not null default '[]'::jsonb;

create table if not exists public.meeting_action_updates (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.meeting_action_plans(id) on delete cascade,
  content text not null check (length(trim(content)) > 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists meeting_action_updates_plan_idx on public.meeting_action_updates(plan_id, created_at);

alter table public.meeting_action_updates enable row level security;
create policy "Equipe vê atualizações" on public.meeting_action_updates
  for select to authenticated using (true);
create policy "Equipe registra atualizações" on public.meeting_action_updates
  for insert to authenticated with check (created_by = auth.uid());
create policy "Autor ou admin apaga atualização" on public.meeting_action_updates
  for delete to authenticated using (created_by = auth.uid() or public.is_admin(auth.uid()));

-- Etapas: a equipe marca o andamento; só o administrador cria, edita e apaga o plano.
create or replace function public.toggle_action_step(p_plan uuid, p_step text, p_done boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update meeting_action_plans
     set steps = (
       select coalesce(jsonb_agg(case when s->>'id' = p_step
         then s || jsonb_build_object('done', p_done, 'done_at', case when p_done then now() else null end, 'done_by', case when p_done then auth.uid() else null end)
         else s end order by ord), '[]'::jsonb)
       from jsonb_array_elements(steps) with ordinality as t(s, ord)),
         updated_at = now()
   where id = p_plan
   returning steps into v;
  return v;
end $$;
revoke all on function public.toggle_action_step(uuid, text, boolean) from public, anon;
grant execute on function public.toggle_action_step(uuid, text, boolean) to authenticated;
