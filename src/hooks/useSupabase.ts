import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { Event, EventAssignment, Profile, ScaleTemplate, Notification, Availability } from '@/types/database';
import { useAuth } from '@/contexts/AuthContext';

// Events hooks
export const useEvents = (startDate?: string, endDate?: string) => {
  return useQuery({
    queryKey: ['events', startDate, endDate],
    queryFn: async () => {
      let query = supabase
        .from('events')
        .select(`
          *,
          assignments:event_assignments(
            *,
            profile:profiles(*)
          )
        `)
        .order('event_date', { ascending: true })
        .order('start_time', { ascending: true });

      if (startDate) {
        query = query.gte('event_date', startDate);
      }
      if (endDate) {
        query = query.lte('event_date', endDate);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data as (Event & { assignments: (EventAssignment & { profile: Profile })[] })[];
    },
  });
};

export const useEvent = (eventId: string) => {
  return useQuery({
    queryKey: ['event', eventId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('events')
        .select(`
          *,
          assignments:event_assignments(
            *,
            profile:profiles(*)
          )
        `)
        .eq('id', eventId)
        .single();

      if (error) throw error;
      return data as Event & { assignments: (EventAssignment & { profile: Profile })[] };
    },
    enabled: !!eventId,
  });
};

export const useCreateEvent = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (event: Omit<Event, 'id' | 'created_by' | 'created_at' | 'updated_at'>) => {
      const { data, error } = await supabase
        .from('events')
        .insert({ ...event, created_by: user?.id })
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });
};

export const useUpdateEvent = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<Event> & { id: string }) => {
      const { data, error } = await supabase
        .from('events')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });
};

export const useDeleteEvent = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('events').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });
};

// Assignments hooks
export const useAssignments = (eventId?: string) => {
  return useQuery({
    queryKey: ['assignments', eventId],
    queryFn: async () => {
      let query = supabase
        .from('event_assignments')
        .select(`
          *,
          profile:profiles(*),
          event:events(*)
        `)
        .order('created_at', { ascending: true });

      if (eventId) {
        query = query.eq('event_id', eventId);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
  });
};

export const useCreateAssignment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (assignment: Omit<EventAssignment, 'id' | 'created_at' | 'updated_at'>) => {
      const { data, error } = await supabase
        .from('event_assignments')
        .insert(assignment)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });
};

export const useUpdateAssignment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<EventAssignment> & { id: string }) => {
      const { data, error } = await supabase
        .from('event_assignments')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });
};

export const useDeleteAssignment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('event_assignments').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });
};

// Profiles hooks
export const useProfiles = (role?: string) => {
  return useQuery({
    queryKey: ['profiles', role],
    queryFn: async () => {
      let query = supabase.from('profiles').select('*').order('full_name');
      
      if (role) {
        query = query.eq('role', role);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data as Profile[];
    },
  });
};

export const useProfile = (userId: string) => {
  return useQuery({
    queryKey: ['profile', userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', userId)
        .single();

      if (error) throw error;
      return data as Profile;
    },
    enabled: !!userId,
  });
};

export const useUpdateProfile = () => {
  const queryClient = useQueryClient();
  const { user, refreshProfile } = useAuth();

  return useMutation({
    mutationFn: async (updates: Partial<Profile>) => {
      const { data, error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('user_id', user?.id)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] });
      refreshProfile();
    },
  });
};

// Scale Templates hooks
export const useScaleTemplates = (eventType?: string) => {
  return useQuery({
    queryKey: ['scale-templates', eventType],
    queryFn: async () => {
      let query = supabase
        .from('scale_templates')
        .select(`
          *,
          positions:scale_positions(*)
        `)
        .order('name');

      if (eventType) {
        query = query.eq('event_type', eventType);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data as (ScaleTemplate & { positions: ScalePosition[] })[];
    },
  });
};

export const useCreateScaleTemplate = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (template: Omit<ScaleTemplate, 'id' | 'created_by' | 'created_at' | 'updated_at'> & { positions: Omit<ScalePosition, 'id' | 'template_id' | 'created_at'>[] }) => {
      const { positions, ...templateData } = template;
      
      const { data: templateResult, error: templateError } = await supabase
        .from('scale_templates')
        .insert({ ...templateData, created_by: user?.id })
        .select()
        .single();

      if (templateError) throw templateError;

      if (positions.length > 0) {
        const positionsWithTemplateId = positions.map((pos, index) => ({
          ...pos,
          template_id: templateResult.id,
          order_index: index,
        }));

        const { error: positionsError } = await supabase
          .from('scale_positions')
          .insert(positionsWithTemplateId);

        if (positionsError) throw positionsError;
      }

      return templateResult;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scale-templates'] });
    },
  });
};

// Notifications hooks
export const useNotifications = () => {
  const { user } = useAuth();

  return useQuery({
    queryKey: ['notifications', user?.id],
    queryFn: async () => {
      if (!user) return [];
      
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      return data as Notification[];
    },
    enabled: !!user,
  });
};

export const useMarkNotificationRead = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('id', id);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
};

// Availability hooks
export const useAvailability = (eventId: string) => {
  const { user } = useAuth();

  return useQuery({
    queryKey: ['availability', eventId, user?.id],
    queryFn: async () => {
      if (!user) return null;
      
      const { data, error } = await supabase
        .from('availabilities')
        .select('*')
        .eq('event_id', eventId)
        .eq('user_id', user.id)
        .single();

      if (error && error.code !== 'PGRST116') throw error;
      return data as Availability | null;
    },
    enabled: !!eventId && !!user,
  });
};

export const useSetAvailability = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async ({ eventId, status, notes }: { eventId: string; status: Availability['status']; notes?: string }) => {
      if (!user) throw new Error('User not authenticated');

      const { data, error } = await supabase
        .from('availabilities')
        .upsert({
          user_id: user.id,
          event_id: eventId,
          status,
          notes,
        })
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['availability'] });
    },
  });
};