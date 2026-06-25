"use client";

import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useEvents } from '@/hooks/useSupabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Calendar, Users, Music, Clock, Plus, ChevronRight, CheckCircle, XCircle, AlertCircle } from 'lucide-react';
import { format, parseISO, isToday, isTomorrow, isPast, differenceInDays } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { toast } from 'sonner';

const Dashboard = () => {
  const { profile, hasRole } = useAuth();
  const navigate = useNavigate();
  const [selectedDate, setSelectedDate] = useState(new Date());
  
  const { data: events, isLoading, error } = useEvents();

  const isLeaderOrAdmin = hasRole(['leader', 'admin']);

  const getEventStatus = (eventDate: string, startTime: string) => {
    const eventDateTime = parseISO(`${eventDate}T${startTime}`);
    const now = new Date();
    
    if (isPast(eventDateTime)) return 'past';
    if (isToday(eventDateTime)) return 'today';
    if (isTomorrow(eventDateTime)) return 'tomorrow';
    return 'upcoming';
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'today':
        return <Badge className="bg-primary text-primary-foreground">Hoje</Badge>;
      case 'tomorrow':
        return <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">Amanhã</Badge>;
      case 'upcoming':
        return <Badge className="bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">Próximo</Badge>;
      case 'past':
        return <Badge variant="secondary">Passado</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getEventTypeIcon = (type: string) => {
    switch (type) {
      case 'rehearsal': return <Music className="h-4 w-4" />;
      case 'service': return <Users className="h-4 w-4" />;
      case 'special': return <AlertCircle className="h-4 w-4" />;
      case 'meeting': return <Clock className="h-4 w-4" />;
      default: return <Calendar className="h-4 w-4" />;
    }
  };

  const getEventTypeLabel = (type: string) => {
    switch (type) {
      case 'rehearsal': return 'Ensaio';
      case 'service': return 'Culto';
      case 'special': return 'Evento Especial';
      case 'meeting': return 'Reunião';
      default: return type;
    }
  };

  const upcomingEvents = events?.filter(e => getEventStatus(e.event_date, e.start_time) !== 'past') || [];
  const pastEvents = events?.filter(e => getEventStatus(e.event_date, e.start_time) === 'past') || [];

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
          <h2 className="text-xl font-semibold mb-2">Erro ao carregar eventos</h2>
          <p className="text-muted-foreground mb-4">{error.message}</p>
          <Button onClick={() => window.location.reload()}>Tentar novamente</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Painel CCB Escalas</h1>
            <p className="text-sm text-muted-foreground">
              Olá, {profile?.full_name || 'Usuário'} • {profile?.role === 'admin' ? 'Administrador' : profile?.role === 'leader' ? 'Líder' : 'Membro'}
            </p>
          </div>
          {isLeaderOrAdmin && (
            <Button asChild>
              <Link to="/events/new">
                <Plus className="h-4 w-4 mr-2" />
                Novo Evento
              </Link>
            </Button>
          )}
        </div>
      </header>

      <main className="container mx-auto px-4 py-6">
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {upcomingEvents.length === 0 ? (
            <div className="col-span-full text-center py-12">
              <Calendar className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-medium mb-2">Nenhum evento agendado</h3>
              <p className="text-muted-foreground mb-4">
                {isLeaderOrAdmin 
                  ? 'Comece criando seu primeiro evento ou ensaio' 
                  : 'Aguarde os líderes agendarem os próximos eventos'}
              </p>
              {isLeaderOrAdmin && (
                <Button asChild>
                  <Link to="/events/new">
                    <Plus className="h-4 w-4 mr-2" />
                    Criar Primeiro Evento
                  </Link>
                </Button>
              )}
            </div>
          ) : (
            upcomingEvents.map((event) => {
              const status = getEventStatus(event.event_date, event.start_time);
              const myAssignment = event.assignments?.find(a => a.user_id === profile?.user_id);
              
              return (
                <Card key={event.id} className="hover:shadow-md transition-shadow cursor-pointer" onClick={() => navigate(`/events/${event.id}`)}>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-primary/10 rounded-lg text-primary">
                          {getEventTypeIcon(event.event_type)}
                        </div>
                        <div>
                          <CardTitle className="text-lg font-semibold">{event.title}</CardTitle>
                          <div className="flex items-center gap-2 text-sm text-muted-foreground mt-1">
                            <span>{getEventTypeLabel(event.event_type)}</span>
                            {myAssignment && (
                              <>
                                <span className="px-2 py-0.5 rounded-full text-xs bg-primary/10 text-primary">
                                  {myAssignment.status === 'confirmed' && <CheckCircle className="h-3 w-3 inline mr-1" />}
                                  {myAssignment.status === 'declined' && <XCircle className="h-3 w-3 inline mr-1" />}
                                  {myAssignment.status === 'pending' && <Clock className="h-3 w-3 inline mr-1" />}
                                  {myAssignment.status}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      {getStatusBadge(status)}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-center gap-3 text-sm text-muted-foreground">
                      <Calendar className="h-4 w-4 shrink-0" />
                      <span>
                        {format(parseISO(event.event_date), "EEEE, d 'de' MMMM", { locale: ptBR })}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-sm text-muted-foreground">
                      <Clock className="h-4 w-4 shrink-0" />
                      <span>{event.start_time} - {event.end_time}</span>
                    </div>
                    {event.location && (
                      <div className="flex items-center gap-3 text-sm text-muted-foreground">
                        <MapPin className="h-4 w-4 shrink-0" />
                        <span>{event.location}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-3 text-sm text-muted-foreground">
                      <Users className="h-4 w-4 shrink-0" />
                      <span>{event.assignments?.length || 0} escalados</span>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>

        {pastEvents.length > 0 && (
          <div className="mt-10">
            <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Clock className="h-5 w-5" />
              Eventos Passados
            </h2>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {pastEvents.slice(0, 6).map((event) => (
                <Card key={event.id} className="opacity-70" onClick={() => navigate(`/events/${event.id}`)}>
                  <CardHeader className="pb-3">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-muted rounded-lg">
                        {getEventTypeIcon(event.event_type)}
                      </div>
                      <CardTitle className="text-lg font-semibold">{event.title}</CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4" />
                      <span>{format(parseISO(event.event_date), "d 'de' MMMM", { locale: ptBR })}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4" />
                      <span>{event.start_time} - {event.end_time}</span>
                    </div>
                  </CardContent>
                </Card>
              ))}
              {pastEvents.length > 6 && (
                <Card className="border-dashed hover:border-primary/50 transition-colors cursor-pointer" onClick={() => navigate('/events')}>
                  <CardContent className="flex items-center justify-center h-32">
                    <span className="text-muted-foreground">Ver todos os {pastEvents.length} eventos passados</span>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

import { MapPin } from 'lucide-react';

export default Dashboard;