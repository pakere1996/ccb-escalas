# CCB Escalas - Sistema de Gerenciamento de Escalas

Sistema completo para gerenciamento de escalas de músicos, cantores e equipe técnica para congregações da CCB.

## 🚀 Tecnologias

- **Frontend**: React 18 + TypeScript + Vite
- **Styling**: Tailwind CSS + shadcn/ui
- **Backend**: Supabase (PostgreSQL + Auth + Realtime)
- **State Management**: TanStack Query (React Query)
- **Forms**: React Hook Form + Zod
- **Drag & Drop**: @dnd-kit
- **Notifications**: Sonner
- **Icons**: Lucide React
- **Routing**: React Router v6

## 📋 Funcionalidades

### Para Membros
- Visualizar eventos agendados
- Ver sua escala em cada evento
- Confirmar/recusar participação
- Indicar disponibilidade
- Receber notificações

### Para Líderes
- Criar e editar eventos
- Montar escalas com drag-and-drop
- Aplicar modelos de escala pré-definidos
- Gerenciar status dos escalados
- Visualizar disponibilidade da equipe

### Para Administradores
- Todas as funcionalidades de líder
- Gerenciar usuários e permissões
- Criar modelos de escala reutilizáveis
- Visualizar estatísticas do sistema

## 🛠️ Setup Local

### Pré-requisitos
- Node.js 18+
- Conta no Supabase

### Instalação

```bash
# Clone o repositório
git clone https://github.com/seu-user/ccb-escalas.git
cd ccb-escalas

# Instale dependências
npm install

# Configure variáveis de ambiente
cp .env.example .env
# Edite .env com suas credenciais do Supabase

# Execute o schema SQL no Supabase SQL Editor
# (arquivo: supabase/schema.sql)

# Inicie o servidor de desenvolvimento
npm run dev
```

### Configuração do Supabase

1. Crie um projeto no [Supabase](https://supabase.com)
2. Vá em **Settings > API** e copie:
   - Project URL → `VITE_SUPABASE_URL`
   - anon public key → `VITE_SUPABASE_ANON_KEY`
3. No **SQL Editor**, execute o conteúdo de `supabase/schema.sql`
4. Em **Authentication > Settings**, configure:
   - Site URL: `http://localhost:5173` (dev) ou sua URL de produção
   - Redirect URLs: adicione sua URL de produção

## 📁 Estrutura do Projeto

```
src/
├── components/
│   ├── ui/              # Componentes shadcn/ui (não editar)
│   ├── Providers.tsx    # Providers globais (Query, Auth, Toast)
│   └── made-with-dyad.tsx
├── contexts/
│   └── AuthContext.tsx  # Contexto de autenticação
├── hooks/
│   ├── useSupabase.ts   # Hooks para queries/mutations do Supabase
│   └── use-mobile.tsx
├── lib/
│   ├── supabase.ts      # Cliente Supabase
│   └── utils.ts         # Utilitários (cn, etc.)
├── pages/
│   ├── Index.tsx        # Redirect para login/dashboard
│   ├── Login.tsx        # Página de login
│   ├── Register.tsx     # Página de cadastro
│   ├── Dashboard.tsx    # Dashboard principal
│   ├── Events.tsx       # Lista de eventos
│   ├── EventDetail.tsx  # Detalhe do evento + escala (drag-drop)
│   ├── Profile.tsx      # Perfil do usuário
│   ├── Admin.tsx        # Painel admin
│   └── NotFound.tsx     # 404
├── types/
│   └── database.ts      # Tipos TypeScript do banco
├── App.tsx              # Rotas e providers
├── main.tsx             # Entry point
└── globals.css          # Estilos globais + Tailwind
```

## 🗄️ Banco de Dados

### Tabelas Principais

| Tabela | Descrição |
|--------|-----------|
| `profiles` | Perfil estendido do usuário (nome, papel, instrumento, voz) |
| `events` | Eventos (ensaios, cultos, eventos especiais, reuniões) |
| `event_assignments` | Escalas: quem faz o quê em cada evento |
| `scale_templates` | Modelos reutilizáveis de escala |
| `scale_positions` | Posições dentro de um modelo |
| `notifications` | Notificações do sistema |
| `availabilities` | Disponibilidade dos membros por evento |

### Papéis (Roles)

- **admin**: Acesso total ao sistema
- **leader**: Gerencia eventos e escalas
- **member**: Visualiza eventos e sua própria escala

## 🎨 Personalização

### Cores (Tailwind)
Edite `tailwind.config.ts` e `src/globals.css` para alterar o tema de cores.

### Componentes shadcn/ui
Os componentes em `src/components/ui/` são gerados pelo shadcn/ui. Para personalizar:
1. Copie o componente para `src/components/` (fora de ui/)
2. Faça as alterações necessárias
3. Atualize os imports

## 📦 Build para Produção

```bash
npm run build
```

Os arquivos otimizados serão gerados em `dist/`.

## 🚀 Deploy

### Vercel (Recomendado)
1. Conecte o repositório no Vercel
2. Adicione as variáveis de ambiente
3. Deploy automático

### Netlify
1. Conecte o repositório
2. Build command: `npm run build`
3. Publish directory: `dist`
4. Adicione variáveis de ambiente

## 📝 Scripts Disponíveis

```bash
npm run dev      # Servidor de desenvolvimento
npm run build    # Build de produção
npm run build:dev # Build de desenvolvimento
npm run lint     # ESLint
npm run preview  # Preview do build
```

## 🤝 Contribuindo

1. Fork o projeto
2. Crie uma branch (`git checkout -b feature/nova-funcionalidade`)
3. Commit suas mudanças (`git commit -m 'Add: nova funcionalidade'`)
4. Push para a branch (`git push origin feature/nova-funcionalidade`)
5. Abra um Pull Request

## 📄 Licença

Este projeto está sob a licença MIT. Veja o arquivo [LICENSE](LICENSE) para detalhes.

## 🙏 Agradecimentos

- [Supabase](https://supabase.com) pelo backend incrível
- [shadcn/ui](https://ui.shadcn.com) pelos componentes elegantes
- [Dyad](https://dyad.sh) pelo ambiente de desenvolvimento