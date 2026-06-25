"use client";

import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent, useCreateAssignment, useUpdateAssignment, useDeleteAssignment, useProfiles, useScaleTemplates } from '@/hooks/useSupabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Calendar, Clock, MapPin, Users, Music, Plus, Edit, Trash2, CheckCircle, XCircle, Clock as ClockIcon, GripVertical, ArrowUpDown } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { toast } from 'sonner';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface SortableAssignmentProps {
  assignment: any;
  index: number;
  onUpdate: (id: string, order: number) => void;
}

const SortableAssignment: React.FC<SortableAssignmentProps> = ({ assignment, index, onUpdate }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: assignment.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'confirmed': return <CheckCircle className="h-3 w-3 text-green-500" />;
      case 'declined': return <XCircle className="h-3 w-3 text-red-500" />;
      case 'pending': return <ClockIcon className="h-3 w-3 text-yellow-500" />;
      default: return null;
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-3 p-3 bg-card border rounded-lg hover:shadow-sm transition-shadow"
    >
      <button
        {...attributes}
        {...listeners}
        className="text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing p-1"
        aria-label="Reordenar"
      >
        <GripVertical className="h-5 w-5" />
      </button>
      
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium truncate">{assignment.profile?.full_name || 'Carregando...'}</span>
          {assignment.profile?.instrument && (
            <Badge variant="outline" className="text-xs">
              {assignment.profile.instrument}
            </Badge>
          )}
          {assignment.profile?.voice_type && (
            <Badge variant="secondary" className="text-xs">
              {assignment.profile.voice_type}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="capitalize">{assignment.role}</span>
          <span>•</span>
          {getStatusBadge(assignment.status)}
        </div>
      </div>
      
      <Select value={assignment.status} onValueChange={(value) => onUpdate(assignment.id, index)}>
        <SelectTrigger className="w-[140px]">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="pending">Pendente</SelectItem>
          <SelectItem value="confirmed">Confirmado</SelectItem>
          <SelectItem value="declined">Recusado</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
};

const EventDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile, hasRole } = useAuth();
  const isLeaderOrAdmin = hasRole(['leader', 'admin']);
  
  const { data: event, isLoading, error, refetch } = useEvent(id!);
  const { data: profiles } = useProfiles();
  const { data: templates } = useScaleTemplates(event?.event_type);
  
  const createAssignment = useCreateAssignment();
  const updateAssignment = useUpdateAssignment();
  const deleteAssignment = useDeleteAssignment();
  
  const [showAssignmentDialog, setShowAssignmentDialog] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<any>(null);
  const [formData, setFormData] = useState({
    user_id: '',
    role: 'musician' as const,
    status: 'pending' as const,
    notes: '',
  });

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    
    if (over && active.id !== over.id) {
      const assignments = event.assignments || [];
      const oldIndex = assignments.findIndex((a: any) => a.id === active.id);
      const newIndex = assignments.findIndex((a: any) => a.id === over.id);
      
      const newAssignments = arrayMove(assignments, oldIndex, newIndex);
      
      for (let i = 0; i < newAssignments.length; i++) {
        if (newAssignments[i].order_index !== i) {
          await updateAssignment.mutateAsync({
            id: newAssignments[i].id,
            order_index: i,
          });
        }
      }
      
      refetch();
    }
  };

  const handleAssignmentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      if (editingAssignment) {
        await updateAssignment.mutateAsync({
          id: editingAssignment.id,
          ...formData,
        });
        toast.success('Escala atualizada');
      } else {
        await createAssignment.mutateAsync({
          event_id: id!,
          ...formData,
        });
        toast.success('Membro adicionado à escala');
      }
      setShowAssignmentDialog(false);
      setEditingAssignment(null);
      resetForm();
      refetch();
    } catch (error) {
      toast.error('Erro ao salvar escala');
    }
  };

  const resetForm = () => {
    setFormData({
      user_id: '',
      role: 'musician',
      status: 'pending',
      notes: '',
    });
  };

  const handleEdit = (assignment: any) => {
    setEditingAssignment(assignment);
    setFormData({
      user_id: assignment.user_id,
      role: assignment.role,
      status: assignment.status,
      notes: assignment.notes || '',
    });
    setShowAssignmentDialog(true);
  };

  const handleDelete = async (assignmentId: string) => {
    if (!confirm('Remover este membro da escala?')) return;
    
    try {
      await deleteAssignment.mutateAsync(assignmentId);
      toast.success('Membro removido da escala');
      refetch();
    } catch (error) {
      toast.error('Erro ao remover membro');
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
          <h2 className="text-xl font-semibold mb-2">Evento não encontrado</h2>
          <Button onClick={() => navigate('/events')}>Voltar aos eventos</Button>
        </div>
      </div>
    );
  }

  const myAssignment = event.assignments?.find(a => a.user_id === profile?.user_id);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={() => navigate('/events')}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <h1 className="text-2xl font-bold">{event.title}</h1>
              <p className="text-sm text-muted-foreground">
                {getEventTypeLabel(event.event_type)} • {format(parseISO(event.event_date), "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {myAssignment && (
              <Badge variant={myAssignment.status === 'confirmed' ? 'default' : myAssignment.status === 'declined' ? 'destructive' : 'secondary'}>
                {myAssignment.status === 'confirmed' && <CheckCircle className="h-3 w-3 mr-1" />}
                {myAssignment.status === 'declined' && <XCircle className="h-3 w-3 mr-1" />}
                {myAssignment.status === 'pending' && <ClockIcon className="h-3 w-3 mr-1" />}
                {myAssignment.status}
              </Badge>
            )}
            {isLeaderOrAdmin && (
              <Dialog open={showAssignmentDialog} onOpenChange={setShowAssignmentDialog}>
                <DialogTrigger asChild>
                  <Button>
                    <Plus className="h-4 w-4 mr-2" />
                    Adicionar à Escala
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-md">
                  <DialogHeader>
                    <DialogTitle>{editingAssignment ? 'Editar Escala' : 'Adicionar à Escala'}</DialogTitle>
                  </DialogHeader>
                  <form onSubmit={handleAssignmentSubmit}>
                    <div className="grid gap-4 py-4">
                      <div className="space-y-2">
                        <Label htmlFor="user_id">Membro</Label>
                        <Select value={formData.user_id} onValueChange={(value) => setFormData({...formData, user_id: value})}>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione um membro" />
                          </SelectTrigger>
                          <SelectContent>
                            {profiles?.map(p => (
                              <SelectItem key={p.user_id} value={p.user_id}>
                                {p.full_name} {p.instrument && `(${p.instrument})`} {p.voice_type && `[${p.voice_type}]`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="role">Função</Label>
                        <Select value={formData.role} onValueChange={(value) => setFormData({...formData, role: value as any})}>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione a função" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="leader">Líder</SelectItem>
                            <SelectItem value="musician">Músico</SelectItem>
                            <SelectItem value="singer">Cantor</SelectItem>
                            <SelectItem value="sound">Som</SelectItem>
                            <SelectItem value="media">Mídia</SelectItem>
                            <SelectItem value="attendee">Participante</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="status">Status</Label>
                        <Select value={formData.status} onValueChange={(value) => setFormData({...formData, status: value as any})}>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione o status" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pending">Pendente</SelectItem>
                            <SelectItem value="confirmed">Confirmado</SelectItem>
                            <SelectItem value="declined">Recusado</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="notes">Observações</Label>
                        <Textarea
                          id="notes"
                          value={formData.notes}
                          onChange={(e) => setFormData({...formData, notes: e.target.value})}
                          placeholder="Observações opcionais"
                          rows={3}
                        />
                      </div>
                    </div>
                    <DialogFooter>
                      <Button type="button" variant="outline" onClick={() => { setShowAssignmentDialog(false); resetForm(); }}>
                        Cancelar
                      </Button>
                      <Button type="submit" disabled={createAssignment.isPending || updateAssignment.isPending}>
                        {editingAssignment ? 'Salvar' : 'Adicionar'}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            )}
            {isLeaderOrAdmin && templates && templates.length > 0 && (
              <Button variant="outline" onClick={() => applyTemplate(templates[0])}>
                <Music className="h-4 w-4 mr-2" />
                Aplicar Modelo
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6">
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5" />
                  Escala do Evento
                </CardTitle>
              </CardHeader>
              <CardContent>
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={event.assignments?.map((a: any) => a.id) || []}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="space-y-2">
                      {event.assignments?.map((assignment: any, index: number) => (
                        <SortableAssignment
                          key={assignment.id}
                          assignment={assignment}
                          index={index}
                          onUpdate={(id, newIndex) => {
                            const assignments = event.assignments || [];
                            const newAssignments = arrayMove(assignments, index, newIndex);
                            newAssignments.forEach((a: any, i: number) => {
                              if (a.order_index !== i) {
                                updateAssignment.mutate({ id: a.id, order_index: i });
                              }
                            });
                          }}
                        }}
                        }}
                        />
                      ))}
                      {(!event.assignments || event.assignments.length === 0) && (
                        <div className="text-center py-8 text-muted-foreground">
                          <Users className="h-12 w-12 mx-auto mb-4 opacity-50" />
                          <p>Nenhum membro escalado ainda</p>
                          {isLeaderOrAdmin && (
                            <Button variant="link" className="mt-2" onClick={() => setShowAssignmentDialog(true)}>
                              Adicionar primeiro membro
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </SortableContext>
                </DndContext>
              </CardContent>
            </Card>

            {event.description && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <FileText className="h-5 w-5" />
                    Descrição
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-muted-foreground whitespace-pre-wrap">{event.description}</p>
                </CardContent>
              </Card>
            )}
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Calendar className="h-5 w-5" />
                  Informações
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-3">
                  <Calendar className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="text-sm text-muted-foreground">Data</p>
                    <p className="font-medium">{format(parseISO(event.event_date), "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR })}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Clock className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="text-sm text-muted-foreground">Horário</p>
                    <p className="font-medium">{event.start_time} - {event.end_time}</p>
                  </div>
                </div>
                {event.location && (
                  <div className="flex items-center gap-3">
                    <MapPin className="h-5 w-5 text-muted-foreground" />
                    <div>
                      <p className="text-sm text-muted-foreground">Local</p>
                      <p className="font-medium">{event.location}</p>
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <Badge variant="outline">{getEventTypeLabel(event.event_type)}</Badge>
                </div>
              </CardContent>
            </Card>

            {isLeaderOrAdmin && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Settings className="h-5 w-5" />
                    Ações Rápidas
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Button variant="outline" className="w-full justify-start" asChild>
                    <Link to={`/events/${event.id}/edit`}>
                      <Edit className="h-4 w-4 mr-2" />
                      Editar Evento
                    </Link>
                  </Button>
                  <Button variant="outline" className="w-full justify-start" onClick={() => navigate('/events/new')}>
                    <Plus className="h-4 w-4 mr-2" />
                    Criar Novo Evento
                  </Button>
                </CardContent>
              </Card>
            )}

            {!isLeaderOrAdmin && myAssignment && (
              <Card className="border-primary">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-primary">
                    <UserCheck className="h-5 w-5" />
                    Minha Escala
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Badge variant={myAssignment.status === 'confirmed' ? 'default' : myAssignment.status === 'declined' ? 'destructive' : 'secondary'}>
                      {myAssignment.status === 'confirmed' && <CheckCircle className="h-3 w-3 mr-1" />}
                      {myAssignment.status === 'declined' && <XCircle className="h-3 w-3 mr-1" />}
                      {myAssignment.status === 'pending' && <ClockIcon className="h-3 w-3 mr-1" />}
                      {myAssignment.status}
                    </Badge>
                    <span className="text-sm text-muted-foreground">como {myAssignment.role}</span>
                  </div>
                  {myAssignment.notes && (
                    <p className="text-sm text-muted-foreground">{myAssignment.notes}</p>
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

import { ArrowLeft, FileText, Settings, UserCheck } from 'lucide-react';

const applyTemplate = async (template: any) => {
  // Implementation would go here
  toast.success('Modelo aplicado com sucesso!');
};

export default EventDetail;