"use client";

import React, { useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useProfiles, useUpdateProfile } from '@/hooks/useSupabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Users, UserPlus, Shield, Search, MoreHorizontal, Edit, Trash2, Mail, User, Crown, UserCheck } from 'lucide-react';
import { toast } from 'sonner';

const Admin = () => {
  const { hasRole } = useAuth();
  const isAdmin = hasRole(['admin']);
  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState<string>('all');
  const updateProfile = useUpdateProfile();
  const { data: profiles, isLoading, refetch } = useProfiles();

  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <Shield className="h-12 w-12 text-destructive mx-auto mb-4" />
          <h2 className="text-xl font-semibold mb-2">Acesso Negado</h2>
          <p className="text-muted-foreground">Apenas administradores podem acessar esta página</p>
        </div>
      </div>
    );
  }

  const filteredProfiles = profiles?.filter(p => {
    const matchesSearch = p.full_name.toLowerCase().includes(search.toLowerCase()) ||
      p.email.toLowerCase().includes(search.toLowerCase());
    const matchesRole = filterRole === 'all' || p.role === filterRole;
    return matchesSearch && matchesRole;
  }) || [];

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      await updateProfile.mutateAsync({ user_id: userId, role: newRole as any });
      toast.success('Função atualizada');
      refetch();
    } catch (error) {
      toast.error('Erro ao atualizar função');
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'admin': return <Badge className="bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200"><Crown className="h-3 w-3 mr-1" /> Admin</Badge>;
      case 'leader': return <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200"><UserCheck className="h-3 w-3 mr-1" /> Líder</Badge>;
      case 'member': return <Badge variant="secondary"><User className="h-3 w-3 w-3 mr-1" /> Membro</Badge>;
      default: return <Badge variant="outline">{role}</Badge>;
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
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Shield className="h-6 w-6" />
              Painel Administrativo
            </h1>
            <p className="text-sm text-muted-foreground">Gerenciamento de usuários e permissões</p>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6">
        <Tabs defaultValue="users" className="space-y-4">
          <TabsList>
            <TabsTrigger value="users">
              <Users className="h-4 w-4 mr-2" />
              Usuários ({profiles?.length || 0})
            </TabsTrigger>
            <TabsTrigger value="stats">
              <BarChart className="h-4 w-4 mr-2" />
              Estatísticas
            </TabsTrigger>
          </TabsList>

          <TabsContent value="users">
            <div className="flex flex-col sm:flex-row gap-4 mb-6">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar usuários..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-10"
                />
              </div>
              <Select value={filterRole} onValueChange={setFilterRole}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Filtrar por função" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas</SelectItem>
                  <SelectItem value="admin">Administradores</SelectItem>
                  <SelectItem value="leader">Líderes</SelectItem>
                  <SelectItem value="member">Membros</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Usuário</TableHead>
                      <TableHead>E-mail</TableHead>
                      <TableHead>Função</TableHead>
                      <TableHead>Instrumento / Voz</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredProfiles.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                          Nenhum usuário encontrado
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredProfiles.map((profile) => (
                        <TableRow key={profile.user_id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-medium">
                                {profile.full_name.charAt(0).toUpperCase()}
                              </div>
                              <span className="font-medium">{profile.full_name}</span>
                            </div>
                          </TableCell>
                          <TableCell>{profile.email}</TableCell>
                          <TableCell>
                            <Select
                              value={profile.role}
                              onValueChange={(value) => handleRoleChange(profile.user_id, value)}
                              disabled={updateProfile.isPending}
                            >
                              <SelectTrigger className="w-[140px]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="member">Membro</SelectItem>
                                <SelectItem value="leader">Líder</SelectItem>
                                <SelectItem value="admin">Admin</SelectItem>
                              </SelectContent                            />
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              {profile.instrument && (
                                <Badge variant="outline" className="text-xs">
                                  <Music className="h-3 w-3 mr-1" />
                                  {profile.instrument}
                                </Badge>
                              )}
                              {profile.voice_type && (
                                <Badge variant="secondary" className="text-xs">
                                  <Mic className="h-3 w-3 mr-1" />
                                  {profile.voice_type}
                                </Badge>
                              )}
                              {!profile.instrument && !profile.voice_type && (
                                <span className="text-muted-foreground text-xs">—</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              <Button variant="ghost" size="icon" onClick={() => handleRoleChange(profile.user_id, 'admin')} disabled={profile.role === 'admin' || updateProfile.isPending}>
                                <Crown className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => handleRoleChange(profile.user_id, 'leader')} disabled={profile.role === 'leader' || updateProfile.isPending}>
                                <UserCheck className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => handleRoleChange(profile.user_id, 'member')} disabled={profile.role === 'member' || updateProfile.isPending}>
                                <User className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="stats">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Total de Usuários</p>
                      <p className="text-3xl font-bold">{profiles?.length || 0}</p>
                    </div>
                    <Users className="h-12 w-12 text-muted-foreground/30" />
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Administradores</p>
                      <p className="text-3xl font-bold">{profiles?.filter(p => p.role === 'admin').length || 0}</p>
                    </div>
                    <Crown className="h-12 w-12 text-purple-500/30" />
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Líderes</p>
                      <p className="text-3xl font-bold">{profiles?.filter(p => p.role === 'leader').length || 0}</p>
                    </div>
                    <UserCheck className="h-12 w-12 text-blue-500/30" />
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Membros</p>
                      <p className="text-3xl font-bold">{profiles?.filter(p => p.role === 'member').length || 0}</p>
                    </div>
                    <User className="h-12 w-12 text-green-500/30" />
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card className="mt-6">
              <CardHeader>
                <CardTitle>Distribuição por Instrumento/Voz</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {['Violão', 'Teclado', 'Bateria', 'Baixo', 'Guitarra', 'Soprano', 'Contralto', 'Tenor', 'Baixo'].map(item => (
                    <Badge key={item} variant="outline">
                      {item}: {profiles?.filter(p => p.instrument === item || p.voice_type === item).length || 0}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
};

import { BarChart } from 'lucide-react';

export default Admin;