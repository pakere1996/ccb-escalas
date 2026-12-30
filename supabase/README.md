# Banco do aplicativo coletivo

As três migrações atendem o aplicativo coletivo de homologação. O painel privado de uso individual tem armazenamento próprio. Não há transferência automática entre os ambientes. A [estrutura histórica](schema.sql) serve de referência para comparar versões.

| Ordem | Migração | Estrutura acrescentada |
| --- | --- | --- |
| 1 | [Base](migrations/20261229000100_ccb_etapa1.sql) | Nove tabelas públicas com prefixo `ccb_`, políticas por linha e funções internas em `ccb_private`. |
| 2 | [Publicação e trocas](migrations/20261230000100_ccb_trocas.sql) | Três tabelas privadas de publicações, designações e pedidos. A função `ccb_exchange` coordena consulta, publicação e trocas. |
| 3 | [Integração](migrations/20261230000200_ccb_integracao.sql) | Quarta tabela privada para configuração das equipes. Inclui Organistas e validações de catálogo, referências e trocas. |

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
| `etapa_1_detectada` | A base foi localizada. Confira permissões e histórico antes das etapas seguintes. |
| `trocas_detectadas` | A base, as três tabelas privadas de trocas e a assinatura da função estão presentes. |
| `integracao_detectada` | A consulta reconheceu a base, quatro tabelas privadas, os gatilhos adicionais e quatro funções públicas. Teste as políticas com contas fictícias. |
| `integracao_arquivada` | A API está retirada e existe um esquema de arquivo. Confira a preservação dos dados e o plano de restauração. |
| `trocas_parciais_ou_divergentes` ou `integracao_parcial_ou_divergente` | Confira tabelas privadas, colunas, segurança por linha, gatilhos e funções. Pare antes de escrever. |
| `legado_parcial_ou_divergente` ou `etapa_1_parcial_ou_divergente` | Identifique as diferenças antes de qualquer escrita. |

A conferência do esquema anterior identificou **23 nomes de tabelas do Dyad** em `public`. Eles incluem os 16 previstos no relatório de projeto e mais sete relacionados a dias fixos, postos, necessidades e serviços pontuais. Os sete nomes adicionais são `dias_fixos`, `escala_posto`, `necessidades_cargo_dia_servico`, `necessidades_dia_servico`, `servico_pontual_necessidades`, `servicos_pontuais` e `voluntario_posto`.

O diagnóstico informa a contagem `tabelas_dyad` e a lista `nomes_dyad`. Confira `sem_rls`, os privilégios e a coexistência com outras versões. A consulta reconhece tabelas comuns e particionadas. Ela não presume quantidades de políticas ou gatilhos para a estrutura em português. Tabelas de mesmo nome em outros esquemas ficam fora desta verificação.

A migração inicial ainda está em desenvolvimento e não havia sido instalada no projeto. Ampliamos a lista de proteção no próprio arquivo para que a execução direta também interrompa a instalação ao reconhecer qualquer uma das 23 tabelas. Essa alteração é preventiva. Caso exista uma instalação de teste anterior, compare seu histórico e execute o diagnóstico em leitura, sem reaplicar a base. Os testes usam tabelas fictícias e verificam as 23 correspondências isoladas, o conjunto completo e bases mistas.

Uma única correspondência interrompe a migração antes da criação de objetos e da revogação de privilégios. Se a sessão ficar em transação abortada, execute `ROLLBACK`. Confira a [recuperação](RECUPERACAO.md), a estrutura e os consumidores da API em homologação antes de planejar a transição.

Confira as listas de divergências e os privilégios de tabela e coluna. Uma lista nula significa que o diagnóstico não encontrou casos para aquele item. A consulta confere contagens, assinaturas e alguns atributos das funções, sem ler os corpos. Em `privadas_divergentes`, procure acesso direto de clientes às tabelas privadas, colunas ausentes, RLS desligada ou políticas extras. Em `rpc_divergentes`, confira funções presentes com execução concedida a visitantes, indisponíveis a usuários autenticados ou com atributos divergentes. Confira `rpc_trocas` e `rpc_integracao` também, pois as rotinas ausentes diminuem as contagens. O campo `arquivo_integracao` sinaliza a existência do esquema de arquivo mesmo quando há outras versões no banco. Compare toda divergência com o histórico de migrações e teste o comportamento no projeto isolado.

Para configurar o cliente de testes, use um arquivo `.env.local` ignorado pelo Git. Preencha `VITE_SUPABASE_URL` com a URL do projeto e `VITE_SUPABASE_PUBLISHABLE_KEY` com a chave publicável desse projeto. O nome anterior `VITE_SUPABASE_ANON_KEY` continua aceito para a chave pública antiga. Mantenha a outra variável de chave vazia. O servidor de desenvolvimento e o build verificam o formato antes de disponibilizar o aplicativo. Essa verificação não autentica a chave. Nunca grave senhas, chaves secretas ou credenciais de administração em variáveis `VITE_*`.

Cada projeto e congregação usa uma sessão separada no navegador. Após a mudança da identificação da sessão para a versão 2, entre novamente. Para o piloto, teste a entrada de uma conta previamente cadastrada, o recebimento do código, a troca de usuário no mesmo aparelho e a saída local. Um link de acesso deve ser aberto no navegador onde o acesso foi solicitado. Os testes automáticos simulam as respostas do serviço de autenticação e não enviam e-mails.

## Antes de qualquer aplicação externa

1. Identifique o projeto e compare tabelas, colunas, funções, gatilhos de Auth, políticas, privilégios, dependências e histórico de migrações. Prepare uma cópia de segurança e ensaie a restauração em ambiente isolado. Verifique também se outros consumidores usam as tabelas antigas.
2. Em projeto vazio de homologação, siga a tabela de migrações na ordem indicada. Execute o diagnóstico depois de cada etapa. Se a base já existir, confirme a versão e as permissões antes de aplicar somente as etapas que faltam. Se as sete tabelas históricas em inglês forem reconhecidas, a migração de base **revoga o acesso da API antiga** para `anon`, `authenticated` e `PUBLIC`, preservando dados e usuários. Uma estrutura antiga divergente pode interromper a transação para revisão. Não há conversão implícita de perfis, permissões ou escalas.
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

## Contratos da integração

- O administrador ativo corrige o nome da própria congregação por `ccb_common`. A ação `rename` compara `before` com o nome vigente e aceita o novo `name`. Não permite transferir contas, criar unidades ou promover administradores.
- A função `ccb_team_config` lê e grava configurações por congregação e equipe. A ação `read` recebe um objeto vazio. A ação `save` exige `revision`, `setup` e `access`. A primeira gravação usa revisão nula. As seguintes devem informar a revisão devolvida na leitura. Os perfis, as habilitações e as ordens de Porteiros identificam vínculos da equipe por UUID. Os campos de nome de integrante, de administração ou de grau não são aceitos. A auditoria registra equipe e revisão, preservando as fichas no armazenamento privado.
- A função `ccb_service_catalog` devolve somente tipos personalizados ativos. Participantes consultam suas equipes vigentes. Administradores e pessoas com grau ativo podem consultar os tipos das quatro equipes na própria congregação. Um extra com várias equipes precisa de tipo válido para todas. Se um tipo já consta de uma referência, escala publicada, restrição ou aviso, arquive-o para conservar o vínculo.
- Nas quatro equipes, a referência e a publicação validam as habilitações. Durante a proposta e o aceite, `ccb_exchange` simula as duas novas designações e confere o tipo de serviço, o posto, os turnos, o dia da semana, a vigência, o acompanhamento e os limites. O turno desconhecido exige disponibilidade integral. A Porta conserva o máximo mensal de quatro designações. Serviços e postos personalizados exigem habilitação expressa. A ausência de configuração preserva a compatibilidade com os postos e serviços originais.
- Antes de iniciar a operação, confira separadamente referências e publicações antigas. A instalação da migração não reescreve documentos nem verifica retroativamente cada designação. Um bloqueio de uma pessoa continua separado de seu perfil habitual.

## Reversão ensaiada

Interrompa clientes e gravações, confirme qual versão está ativa e valide a recuperação em ambiente isolado. Os scripts são alternativas para homologação. Nunca os execute em sequência indiscriminadamente.

1. **Integração em uso.** Se houver configurações gravadas ou registros de Organistas, o retorno às três equipes é bloqueado. Para retirar a instalação inteira de serviço, use somente o [arquivamento integral](rollback/arquivar_integracao.sql). A transação preserva as 13 tabelas e as rotinas em `ccb_archive_20261230000200`, desativa gatilhos das tabelas públicas e revoga o acesso dos clientes. O aplicativo fica indisponível. Confirme a integridade do arquivo e a retirada das quatro funções públicas.
2. **Integração ainda sem dados próprios.** O [retorno à versão de trocas](rollback/20261230000200_ccb_integracao.sql) restaura as validações de três equipes e o contrato anterior de `ccb_exchange`. Confirme `trocas_detectadas`. O nome da congregação e o histórico ficam preservados. Se receber o aviso de integração em uso, encerre a transação abortada com `ROLLBACK` e preserve a instalação.
3. **Somente base e trocas.** A [reversão de trocas](rollback/20261230000100_ccb_trocas.sql) arquiva as publicações, designações e propostas. Confirme `etapa_1_detectada`.
4. **Somente base.** A [reversão da base](rollback/20261229000100_ccb_etapa1.sql) retira as tabelas da API, preserva os dados em `ccb_archive_20261229000100`, desativa os gatilhos de usuário e arquiva as funções.

Os arquivos anteriores não são sobrescritos. Os acessos legados permanecem fechados. Nenhum desses procedimentos restaura credenciais, permissões legadas ou o histórico do gerenciador de migrações. Reaplicar a criação de tabelas gera estruturas vazias. Consulte o [plano de recuperação](RECUPERACAO.md) antes de retomar o serviço.
