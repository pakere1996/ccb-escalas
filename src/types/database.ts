export type UserRole = 'admin' | 'leader' | 'member';

export interface Profile {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: UserRole;
  instrument?: string;
  voice_type?: string;
  avatar_url?: string;
  created_at: string;
  updated_at: string;
}

export interface Event {
  id: string;
  title: string;
  description?: string;
  event_date: string;
  start_time: string;
  end_time: string;
  location?: string;
  event_type: 'rehearsal' | 'service' | 'special' | 'meeting';
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface EventAssignment {
  id: string;
  event_id: string;
  user_id: string;
  role: 'leader' | 'musician' | 'singer' | 'sound' | 'media' | 'attendee';
  status: 'pending' | 'confirmed' | 'declined';
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface ScaleTemplate {
  id: string;
  name: string;
  description?: string;
  event_type: 'rehearsal' | 'service' | 'special' | 'meeting';
  positions: ScalePosition[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ScalePosition {
  id: string;
  template_id: string;
  name: string;
  instrument?: string;
  voice_type?: string;
  required_count: number;
  order_index: number;
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  read: boolean;
  related_event_id?: string;
  created_at: string;
}

export interface Availability {
  id: string;
  user_id: string;
  event_id: string;
  status: 'available' | 'unavailable' | 'maybe';
  notes?: string;
  created_at: string;
  updated_at: string;
}