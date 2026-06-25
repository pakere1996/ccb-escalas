"use client";

import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useEvents, useDeleteEvent } from '@/hooks/useSupabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Calendar, Music, Users, AlertCircle, Clock, Plus, Search, Filter, Trash2, Edit, ChevronRight } from 'lucide-react';
import { format, parseISO, isPast } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { toast } from 'sonner';

const Events = () => {
  const { hasRole } = useAuth();
  const navigate = useNavigate();
  const isLeaderOrAdmin = hasRole(['leader', 'admin']);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('upcoming');
  const deleteMutation = useDeleteEvent();

  const { data: events, isLoading, error } = useEvents();

  const getEventStatus = (eventDate: string, startTime: string) => {
    const eventDateTime = parseISO(`${eventDate}T${startTime}`);
    return isPast(eventDateTime) ? 'past' : 'upcoming';
  };

  const filteredEvents = events?.filter(event => {
    const matchesSearch = event.title.toLowerCase().includes(search.toLowerCase()) ||
      event.description?.toLowerCase().includes(search.toLowerCase());
    const matchesType = filterType === 'all' || event.event_type === filterType;
    const matchesStatus = filterStatus === 'all' || getEventStatus(event.event_date, event.start_time) === filterStatus;
    return matchesSearch && matchesType && matchesStatus;
  }) || [];

  const getEventTypeLabel = (type: string) => {
    switch (type) {
      case 'rehearsal': return 'Ensaio';
      case 'service': return 'Culto';
      case 'special': return 'Evento Especial';
      case 'meeting': return 'Reunião';
      default: return type;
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

  const handleDelete = async (id: string) => {
    if (!confirm('Tem certeza que deseja excluir este evento?')) return;
    
    try {
      await deleteMutation.mutateAsync(id);
      toast.success('Evento excluído com sucesso');
    } catch (error) {
      toast.error('Erro ao excluir evento');
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Eventos e Escalas</h1>
            <p className="text-sm text-muted-foreground">Gerencie todos os eventos da congregação</p>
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
        <div className="flex flex-col sm:flex-row gap-4 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Buscar eventos..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>
          <div className="flex gap-2">
            <Select value={filterType} onValueChange={setFilterType}>
              <SelectTrigger className="w-[180px]">
                <Filter className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Todos os tipos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os tipos</SelectItem>
                <SelectItem value="rehearsal">Ensaio</SelectItem>
                <SelectItem value="service">Culto</SelectItem>
                <SelectItem value="special">Evento Especial</SelectItem>
                <SelectItem value="meeting">Reunião</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-[180px]">
                <Calendar className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="upcoming">Próximos</SelectItem>
                <SelectItem value="past">Passados</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {error && (
          <div className="text-center py-8">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <p className="text-muted-foreground">Erro ao carregar eventos</p>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredEvents.length === 0 ? (
            <div className="col-span-full text-center py-12">
              <Calendar className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-medium mb-2">Nenhum evento encontrado</h3>
              <p className="text-muted-foreground">Tente ajustar os filtros ou crie um novo evento</p>
            </div>
          ) : (
            filteredEvents.map((event) => {
              const status = getEventStatus(event.event_date, event_date, event.start_time);
              const isPastEvent = status === 'past';
              
              return (
                <Card key={event.id} className={isPastEvent ? 'opacity-70' : ''}>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-primary/10 rounded-lg text-primary">
                          {getEventTypeIcon(event.event_type)}
                        </div>
                        <div>
                          <CardTitle className="text-lg font-semibold">{event.title}</CardTitle>
                          <Badge variant="outline" className="mt-1">
                            {getEventTypeLabel(event.event_type)}
                          </Badge>
                        </div>
                      </div>
                      <Badge variant={isPastEvent ? 'secondary' : 'default'}>
                        {isPastEvent ? 'Finalizado' : 'Agendado'}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-center gap-3 text-sm text-muted-foreground">
                      <Calendar className="h-4 w-4 shrink-0" />
                      <span>{format(parseISO(event.event_date), "EEEE, d 'de' MMMM", { locale: ptBR })}</span>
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
                    <div className="flex items-center justify-end gap-2 pt-2 border-t">
                      <Button variant="ghost" size="sm" asChild>
                        <Link to={`/events/${event.id}`}>
                          <ChevronRight className="h-4 w-4" />
                        </Link>
                      </Button>
                      {isLeaderOrAdmin && (
                        <>
                          <Button variant="ghost" size="sm" asChild>
                            <Link to={`/events/${event.id}/edit`}>
                              <Edit className="h-4 w-4" />
                            </Link>
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="sm" 
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => handleDelete(event.id)}
                            disabled={deleteMutation.isPending}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      </main>
    </div>
  );
};

import { MapPin } from 'lucide-react';

export default Events;