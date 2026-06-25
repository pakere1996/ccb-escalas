"use client";

import React, { useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useProfile, useUpdateProfile } from '@/hooks/useSupabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { User, Mail, Music, Mic, Settings, LogOut, Save, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const Profile = () => {
  const { user, profile, signOut, refreshProfile } = useAuth();
  const updateProfile = useUpdateProfile();
  const [avatarUrl, setAvatarUrl] = useState('');
  const [fullName, setFullName] = useState('');
  const [instrument, setInstrument] = useState('');
  const [voiceType, setVoiceType] = useState('');
  const [saving, setSaving] = useState(false);

  const { data: profileData } = useProfile(user?.id || '');

  React.useEffect(() => {
    if (profileData) {
      setFullName(profileData.full_name || '');
      setInstrument(profileData.instrument || '');
      setVoiceType(profileData.voice_type || '');
      setAvatarUrl(profileData.avatar_url || '');
    } else if (profile) {
      setFullName(profile.full_name || '');
      setInstrument(profile.instrument || '');
      setVoiceType(profile.voice_type || '');
      setAvatarUrl(profile.avatar_url || '');
    }
  }, [profileData, profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    
    try {
      await updateProfile.mutateAsync({
        full_name: fullName,
        instrument: instrument || null,
        voice_type: voiceType || null,
        avatar_url: avatarUrl || null,
      });
      toast.success('Perfil atualizado com sucesso!');
      refreshProfile();
    } catch (error) {
      toast.error('Erro ao atualizar perfil');
    }
    
    setSaving(false);
  };

  const handleLogout = async () => {
    await signOut();
    toast.success('Desconectado com sucesso');
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'admin': return 'Administrador';
      case 'leader': return 'Líder de Setor';
      case 'member': return 'Membro';
      default: return role;
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'admin': return <Badge className="bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200">Admin</Badge>;
      case 'leader': return <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">Líder</Badge>;
      case 'member': return <Badge variant="secondary">Membro</Badge>;
      default: return <Badge variant="outline">{role}</Badge>;
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <h1 className="text-2xl font-bold">Meu Perfil</h1>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 max-w-2xl">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-4">
              <Avatar className="h-20 w-20">
                <AvatarImage src={avatarUrl || undefined} alt={fullName || profile?.full_name || 'Avatar'} />
                <AvatarFallback className="text-2xl font-bold">
                  {(fullName || profile?.full_name || 'U').charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold">{fullName || profile?.full_name || 'Usuário'}</h2>
                  {getRoleBadge(profile?.role || 'member')}
                </div>
                <p className="text-muted-foreground">{profile?.email || user?.email}</p>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="fullName">Nome Completo</Label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
                  <Input
                    id="fullName"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="pl-10"
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">E-mail</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
                  <Input
                    id="email"
                    type="email"
                    value={profile?.email || user?.email || ''}
                    disabled
                    className="pl-10 bg-muted"
                  />
                </div>
                <p className="text-xs text-muted-foreground">O e-mail não pode ser alterado aqui</p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="instrument">Instrumento</Label>
                  <div className="relative">
                    <Music className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
                    <Input
                      id="instrument"
                      placeholder="Ex: Violão, Teclado, Bateria..."
                      value={instrument}
                      onChange={(e) => setInstrument(e.target.value)}
                      className="pl-10"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="voiceType">Tipo de Voz</Label>
                  <Select value={voiceType} onValueChange={setVoiceType}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">Nenhum</SelectItem>
                      <SelectItem value="soprano">Soprano</SelectItem>
                      <SelectItem value="contralto">Contralto</SelectItem>
                      <SelectItem value="tenor">Tenor</SelectItem>
                      <SelectItem value="baixo">Baixo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="avatarUrl">URL do Avatar (opcional)</Label>
                <div className="relative">
                  <Image className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
                  <Input
                    id="avatarUrl"
                    placeholder="https://exemplo.com/avatar.jpg"
                    value={avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    className="pl-10"
                  />
                </div>
                <p className="text-xs text-muted-foreground">Cole a URL de uma imagem (Gravatar, Imgur, etc.)</p>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t">
                <Button type="button" variant="outline" onClick={handleLogout}>
                  <LogOut className="h-4 w-4 mr-2" />
                  Sair
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <> <Save className="h-4 w-4 mr-2" /> Salvar Alterações </>}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Settings className="h-5 w-5" />
              Preferências
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">Notificações por e-mail</p>
                <p className="text-sm text-muted-foreground">Receber avisos de novas escalas e alterações</p>
              </div>
              <input
                type="checkbox"
                defaultChecked
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">Notificações push</p>
                <p className="text-sm text-muted-foreground">Receber notificações no navegador</p>
              </div>
              <input
                type="checkbox"
                defaultChecked
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">Lembrete 24h antes</p>
                <p className="text-sm text-muted-foreground">Ser avisado um dia antes dos eventos</p>
              </div>
              <input
                type="checkbox"
                defaultChecked
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              />
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
};

import { Image } from 'lucide-react';

export default Profile;