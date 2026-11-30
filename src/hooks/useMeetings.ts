import { assertAdmin } from '@/lib/access';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { describeError } from '@/lib/errors';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

export interface Meeting {
  id: string;
  meeting_date: string;
  period_type: string;
  general_notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface MeetingActionPlan {
  id: string;
  meeting_id: string;
  description: string;
  responsible: string;
  execution_date: string | null;
  completion_date: string | null;
  status: string;
  related_metric: string | null;
  /** como vai ser feito */
  details?: string | null;
  /** resultado esperado no fim da semana */
  expected_result?: string | null;
  /** etapas para acompanhar durante a semana */
  steps?: PlanStep[];
  created_at: string;
}

export interface PlanStep { id: string; text: string; done: boolean; done_at?: string | null; done_by?: string | null }

export interface MeetingActionUpdate { id: string; plan_id: string; content: string; created_by: string | null; created_at: string }

export interface MeetingAnnotation {
  id: string;
  meeting_id: string;
  metric_key: string;
  content: string;
  created_by: string;
  created_at: string;
}

export interface MeetingTrainingLink {
  id: string;
  meeting_id: string;
  title: string;
  url: string;
  created_at: string;
}

export function useMeetings() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const meetingsQuery = useQuery({
    queryKey: ['meetings'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('meetings' as any)
        .select('*')
        .order('meeting_date', { ascending: false });
      if (error) throw error;
      return (data || []) as unknown as Meeting[];
    },
  });

  const createMeeting = useMutation({
    mutationFn: async (meeting: { meeting_date: string; period_type: string; general_notes?: string }) => {
      assertAdmin('as reuniões');
      const { data, error } = await supabase
        .from('meetings' as any)
        .insert({ ...meeting, created_by: user?.id } as any)
        .select()
        .single();
      if (error) throw error;
      return data as unknown as Meeting;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meetings'] });
      toast.success('Reunião criada!');
    },
    onError: (e) => toast.error(`Não foi possível criar reunião. ${describeError(e)}`),
  });

  const updateMeeting = useMutation({
    mutationFn: async ({ id, ...data }: { id: string; general_notes?: string; period_type?: string }) => {
      assertAdmin('as reuniões');
      const { error } = await supabase
        .from('meetings' as any)
        .update(data as any)
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meetings'] });
      toast.success('Reunião atualizada');
    },
    onError: (e) => toast.error(`Não foi possível atualizar. ${describeError(e)}`),
  });

  const deleteMeeting = useMutation({
    mutationFn: async (id: string) => {
      assertAdmin('as reuniões');
      const { error } = await supabase
        .from('meetings' as any)
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meetings'] });
      toast.success('Reunião removida');
    },
    onError: (e) => toast.error(`Não foi possível remover. ${describeError(e)}`),
  });

  return { meetings: meetingsQuery.data || [], isLoading: meetingsQuery.isLoading, createMeeting, updateMeeting, deleteMeeting };
}

export function useMeetingActionPlans(meetingId: string | undefined) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['meeting-action-plans', meetingId],
    queryFn: async () => {
      if (!meetingId) return [];
      const { data, error } = await supabase
        .from('meeting_action_plans' as any)
        .select('*')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data || []) as unknown as MeetingActionPlan[];
    },
    enabled: !!meetingId,
  });

  const addPlan = useMutation({
    mutationFn: async (plan: Omit<MeetingActionPlan, 'id' | 'created_at' | 'updated_at'>) => {
      assertAdmin('as reuniões');
      const { error } = await supabase.from('meeting_action_plans' as any).insert(plan as any);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meeting-action-plans', meetingId] });
      toast.success('Plano de ação adicionado');
    },
    onError: (e) => toast.error(`Não foi possível adicionar plano. ${describeError(e)}`),
  });

  const updatePlan = useMutation({
    mutationFn: async ({ id, ...data }: { id: string; status?: string; completion_date?: string | null; description?: string; responsible?: string; execution_date?: string | null; related_metric?: string | null; details?: string | null; expected_result?: string | null; steps?: PlanStep[] }) => {
      assertAdmin('as reuniões');
      const { error } = await supabase.from('meeting_action_plans' as any).update(data as any).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meeting-action-plans', meetingId] });
      toast.success('Plano atualizado');
    },
    onError: (e) => toast.error(`Não foi possível atualizar plano. ${describeError(e)}`),
  });

  const deletePlan = useMutation({
    mutationFn: async (id: string) => {
      assertAdmin('as reuniões');
      const { error } = await supabase.from('meeting_action_plans' as any).delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meeting-action-plans', meetingId] });
      toast.success('Plano removido');
    },
    onError: (e) => toast.error(`Não foi possível remover plano. ${describeError(e)}`),
  });

  /** Etapa feita / desfeita: qualquer pessoa da equipe acompanha o plano. */
  const toggleStep = useMutation({
    mutationFn: async ({ planId, stepId, done }: { planId: string; stepId: string; done: boolean }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- função nova ainda fora dos tipos gerados
      const { error } = await (supabase.rpc as any)('toggle_action_step', { p_plan: planId, p_step: stepId, p_done: done });
      if (error) throw error;
    },
    onMutate: async ({ planId, stepId, done }) => {
      const key = ['meeting-action-plans', meetingId];
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<MeetingActionPlan[]>(key, old => (old ?? []).map(p => p.id !== planId ? p : {
        ...p, steps: (p.steps ?? []).map(st => st.id === stepId ? { ...st, done } : st),
      }));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['meeting-action-plans', meetingId] }),
    onError: (e) => toast.error(`Não foi possível marcar a etapa. ${describeError(e)}`),
  });

  return { plans: query.data || [], isLoading: query.isLoading, addPlan, updatePlan, deletePlan, toggleStep };
}

/** Atualizações ("como está indo") de um plano de ação durante a semana. */
export function useActionUpdates(planIds: string[]) {
  const queryClient = useQueryClient();
  const key = ['meeting-action-updates', [...planIds].sort().join(',')];
  const query = useQuery({
    queryKey: key,
    enabled: planIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('meeting_action_updates' as any)
        .select('*')
        .in('plan_id', planIds)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data || []) as unknown as MeetingActionUpdate[];
    },
  });
  const addUpdate = useMutation({
    mutationFn: async ({ planId, content }: { planId: string; content: string }) => {
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await supabase.from('meeting_action_updates' as any)
        .insert({ plan_id: planId, content, created_by: auth.user?.id } as any);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['meeting-action-updates'] }),
    onError: (e) => toast.error(`Não foi possível registrar a atualização. ${describeError(e)}`),
  });
  const deleteUpdate = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('meeting_action_updates' as any).delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['meeting-action-updates'] }),
    onError: (e) => toast.error(`Não foi possível apagar. ${describeError(e)}`),
  });
  return { updates: query.data || [], addUpdate, deleteUpdate };
}

export function useMeetingAnnotations(meetingId: string | undefined) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['meeting-annotations', meetingId],
    queryFn: async () => {
      if (!meetingId) return [];
      const { data, error } = await supabase
        .from('meeting_annotations' as any)
        .select('*')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data || []) as unknown as MeetingAnnotation[];
    },
    enabled: !!meetingId,
  });

  const addAnnotation = useMutation({
    mutationFn: async (ann: { metric_key: string; content: string }) => {
      assertAdmin('as reuniões');
      const { error } = await supabase.from('meeting_annotations' as any).insert({ ...ann, meeting_id: meetingId, created_by: user?.id } as any);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meeting-annotations', meetingId] });
      toast.success('Anotação salva');
    },
    onError: (e) => toast.error(`Não foi possível salvar anotação. ${describeError(e)}`),
  });

  return { annotations: query.data || [], isLoading: query.isLoading, addAnnotation };
}

export function useMeetingTrainingLinks(meetingId: string | undefined) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['meeting-training-links', meetingId],
    queryFn: async () => {
      if (!meetingId) return [];
      const { data, error } = await supabase
        .from('meeting_training_links' as any)
        .select('*')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as unknown as MeetingTrainingLink[];
    },
    enabled: !!meetingId,
  });

  const addLink = useMutation({
    mutationFn: async (link: { title: string; url: string }) => {
      assertAdmin('as reuniões');
      const { error } = await supabase.from('meeting_training_links' as any).insert({ ...link, meeting_id: meetingId } as any);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meeting-training-links', meetingId] });
      toast.success('Link adicionado');
    },
    onError: (e) => toast.error(`Não foi possível adicionar link. ${describeError(e)}`),
  });

  const deleteLink = useMutation({
    mutationFn: async (id: string) => {
      assertAdmin('as reuniões');
      const { error } = await supabase.from('meeting_training_links' as any).delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['meeting-training-links', meetingId] });
      toast.success('Link removido');
    },
    onError: (e) => toast.error(`Não foi possível remover link. ${describeError(e)}`),
  });

  return { links: query.data || [], isLoading: query.isLoading, addLink, deleteLink };
}
