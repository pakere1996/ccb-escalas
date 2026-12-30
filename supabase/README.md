# Banco da primeira etapa

A migração [20261229000100_ccb_etapa1.sql](migrations/20261229000100_ccb_etapa1.sql) cria nove tabelas públicas com prefixo `ccb_` e funções internas em `ccb_private`. O [schema.sql](schema.sql) é a fotografia histórica do protótipo. Não o execute como parte da primeira etapa.

## Teste isolado

Na raiz do repositório, com Node 24 e as dependências instaladas, execute

```sh
node --test --test-concurrency=1 supabase/tests/*.test.mjs
```

O teste cria PostgreSQL em memória com PGlite. Usa duas congregações fictícias, simula somente a identidade da sessão e os papéis do Supabase e testa as consultas como `authenticated` e `anon`. Também importa a demonstração do cliente, realiza edições e testa uma instalação com as tabelas históricas. O teste não usa chaves, SMTP, tráfego de rede ou o banco ativo. PostgREST, sessão real, convites e entrega de códigos precisam de verificação separada no ambiente de homologação.

## Conferência antes da homologação

Escolha o projeto de testes pelo identificador no painel do Supabase. Em uma conexão com permissão de leitura, execute o arquivo inteiro [diagnostico.sql](diagnostico.sql) **antes** de considerar a migração. Ele consulta somente metadados e devolve uma linha. Nenhum integrante, e-mail, token ou texto de função faz parte do resultado.

| Resultado | Próxima conferência |
| --- | --- |
| `possivel_legado_dyad` | Suspenda a migração e investigue os nomes encontrados. Esse alerta tem prioridade inclusive em uma instalação mista. |
| `sem_tabelas_ccb` | Confira a identidade do projeto, os papéis do Supabase e a presença de Auth. A ausência das tabelas procuradas não garante que o banco esteja vazio. |
| `legado_reconhecido` | Compare a estrutura histórica, o gatilho de Auth e as integrações com o banco. A migração altera o acesso à API antiga. |
| `etapa_1_detectada` | Compare as migrações aplicadas e as permissões. Evite reaplicar a criação das tabelas. |
| `legado_parcial_ou_divergente` ou `etapa_1_parcial_ou_divergente` | Identifique as diferenças antes de qualquer escrita. |

O modelo anterior do Dyad descreve 16 tabelas em português. O diagnóstico indica as correspondências em `public` com a contagem `tabelas_dyad` e a lista `nomes_dyad`. Confira `sem_rls`, os privilégios e a coexistência com outras versões. A consulta não presume quantidades de políticas ou gatilhos para a estrutura em português.

Uma única correspondência interrompe a migração antes da criação de objetos e da revogação de privilégios. Se a sessão ficar em transação abortada, execute `ROLLBACK`. Confira a [recuperação](RECUPERACAO.md), a estrutura e os consumidores da API em homologação antes de planejar a transição.

Confira as listas de divergências e os privilégios de coluna. Uma lista nula significa que o diagnóstico não encontrou casos para aquele item. A contagem das políticas, gatilhos e colunas não comprova que as definições sejam equivalentes. Teste as permissões com perfis fictícios no projeto isolado.

Para configurar o cliente de testes, use um arquivo `.env.local` ignorado pelo Git. Preencha `VITE_SUPABASE_URL` com a URL do projeto e `VITE_SUPABASE_PUBLISHABLE_KEY` com a chave publicável desse projeto. O nome anterior `VITE_SUPABASE_ANON_KEY` continua aceito para a chave pública antiga. Mantenha a outra variável de chave vazia. O servidor de desenvolvimento e o build verificam o formato antes de disponibilizar o aplicativo. Essa verificação não autentica a chave. Nunca grave senhas, chaves secretas ou credenciais de administração em variáveis `VITE_*`.

Cada projeto e congregação usa uma sessão separada no navegador. Após a mudança da identificação da sessão para a versão 2, entre novamente. Para o piloto, teste a entrada de uma conta previamente cadastrada, o recebimento do código, a troca de usuário no mesmo aparelho e a saída local. Um link de acesso deve ser aberto no navegador onde o acesso foi solicitado. Os testes automáticos simulam as respostas do serviço de autenticação e não enviam e-mails.

## Antes de qualquer aplicação externa

1. Identifique o projeto e compare tabelas, colunas, funções, gatilhos de Auth, políticas, privilégios, dependências e histórico de migrações. Prepare uma cópia de segurança e ensaie a restauração em ambiente isolado. Verifique também se outros consumidores usam as tabelas antigas.
2. Em um projeto vazio de homologação, aplique primeiro a migração de base acima. Em seguida, aplique [publicação e trocas](migrations/20261230000100_ccb_trocas.sql). O diagnóstico de nove tabelas refere-se à base. Verifique a segunda migração separadamente, inclusive a permissão de execução da função `ccb_exchange`. Para uma instalação anterior da base, compare primeiro as políticas de agendamento direto e o gatilho de proteção dos serviços. Não reaplique a migração de base. Na ausência dos nomes do modelo em português, se as sete tabelas históricas forem detectadas pelas assinaturas conhecidas, a migração **revoga o acesso da API antiga** para `anon`, `authenticated` e `PUBLIC`. Os dados e usuários permanecem intactos. Uma estrutura antiga divergente pode interromper a transação para revisão. Não há conversão implícita de perfis, permissões ou escalas.
3. O protótipo tinha um gatilho `on_auth_user_created` que exige `full_name` nos metadados e e-mail presente. A nova migração não o cria, altera ou apaga. Se ele existir, valide a criação de contas com esses dados em homologação. Antes de usar um fluxo que omita esses dados, trate esse gatilho em migração específica do ambiente. As autorizações do aplicativo nunca são inferidas de metadados editáveis.
4. Mantenha `ccb_private` fora dos esquemas expostos. A aplicação usa a URL do projeto e a chave pública do cliente. Não coloque credenciais privilegiadas no navegador, Git, logs ou arquivos de exemplo. Confira o isolamento com contas separadas e a revogação após o fim de um vínculo antes de introduzir dados reais.

## Cadastro inicial

Um operador autorizado cria a primeira conta de teste no Supabase Auth e confere seu UUID. Em banco novo, execute uma única vez, como proprietário, substituindo o UUID e o nome fictícios. Se o UUID não existir em `auth.users`, a chave estrangeira reverte a instrução inteira.

```sql
with unidade as (
  insert into public.ccb_orgs (name) values ('Jardim Presidente') returning id
)
insert into public.ccb_people (org_id, user_id, name, admin)
select id, '00000000-0000-4000-8000-000000000001'::uuid, 'Responsável de teste', true
from unidade returning org_id, id;
```

Para uma congregação já cadastrada, reutilize o respectivo `org_id` em vez de criá-la novamente. Configure `VITE_CCB_ORG_ID` para identificar a congregação da instalação, especialmente se uma conta tiver vínculos em mais de uma. Esse filtro não concede permissões.

Para os próximos integrantes, crie o cadastro local e associe apenas o UUID da conta Auth cuja identidade já foi conferida. Um administrador autorizado pode vincular a conta no painel. Quando o operador precisar fazer a associação pelo banco, use os três identificadores verificados e confira que uma única linha voltou. Os valores aqui são fictícios.

```sql
update public.ccb_people
set user_id = '00000000-0000-4000-8000-000000000002'::uuid
where org_id = '00000000-0000-4000-8000-000000000003'::uuid
  and id = '00000000-0000-4000-8000-000000000004'::uuid
  and user_id is null
returning id;
```

O vínculo com Auth não envia convite. A comunicação externa de acesso fica fora da instalação do banco. Conceda equipe, grau ou gestão apenas dentro do escopo aprovado. Para reativação da mesma equipe ou do mesmo grau, atualize o vínculo existente. Há uma linha por pessoa e equipe e uma por pessoa e grau. As datas ou estados anteriores permanecem no histórico.

## O que a API permite

| Vínculo | Acesso |
| --- | --- |
| Visitante ou conta inativa | Sem leitura operacional ou escrita. |
| Integrante com vínculo vigente | Cadastro, vínculos, restrições e respostas pessoais. Consulta da escala publicada da própria equipe e negociações das quais participa. |
| Gestor de equipe | Também lê, na equipe autorizada, cadastro dos integrantes, respostas, restrições, referências e serviços aprovados que incluam a equipe. |
| Ministério | Marca e remarca os próprios serviços desse grau ativo. Completa registros pendentes quando define as equipes. |
| Administração | Mesmas ações no próprio grau, com origem distinta e vigência independente. |
| Administrador do aplicativo | Gerencia a congregação sob sua responsabilidade, publica a escala no aplicativo, trata exceções, lê o histórico e pode registrar respostas assistidas. Outro administrador deve alterar seu próprio nível de acesso. |

- As permissões são avaliadas no momento da operação. A gestão depende de vínculo vigente no dia local de Goiânia. Verificar a data da escala separadamente. Nenhum grau atribui equipe ou gestão. O mesmo serviço aprovado aparece uma vez, com sua lista de equipes. Marcar uma duplicata conserva os dois relatos. A restrição de unicidade evita duas aprovações para serviço, data, horário e local iguais na mesma congregação.
- Os bloqueios aceitam data, intervalo inclusivo, recorrência semanal e primeiro ou último fim de semana. Exceções ficam em `excluded`. Alterações que mudam os dias efetivos, turno, serviço ou incerteza marcam as competências afetadas para revisão. Confirmar de novo reaproveita o par vínculo e mês.
- A referência da escala tem uma linha por congregação, equipe e mês. A importação conserva a versão, as ressalvas e as designações normalizadas. Não enviar o arquivo do Excel inteiro. O histórico registra o ator e os estados anterior e posterior, sem copiar UUID de login, observações livres do aviso, designações completas ou ressalvas. Alterações de manutenção sem sessão podem ter autor nulo. O histórico tem acesso restrito e sua retenção deve ser definida antes do uso real.
- Os clientes não recebem permissão de exclusão. Encerrar vigência, inativar um cadastro e cancelar um aviso são operações diferentes de remover os dados. Os alertas são calculados com os dados visíveis ao usuário. Não há escrita nas planilhas, disparos de mensagens nem agendamentos no banco.

## Reversão ensaiada

Interrompa gravações e valide a cópia de segurança. Se a migração de trocas estiver instalada, reverta-a primeiro com [a reversão de trocas](rollback/20261230000100_ccb_trocas.sql). Ela arquiva as publicações, designações e propostas em esquema privado. O [script de reversão](rollback/20261229000100_ccb_etapa1.sql) retira as tabelas da API, preserva os dados em `ccb_archive_20261229000100`, desativa os gatilhos de usuário dessas tabelas e arquiva as funções. Falha em vez de sobrescrever um arquivo anterior. Os acessos legados permanecem fechados. Não há restauração automática de permissões, de integrações ou do histórico do gerenciador de migrações. Antes de uma reativação real, planeje a restauração e confira o histórico de versões. Reaplicar a migração cria tabelas vazias, sem utilizar os dados arquivados.
