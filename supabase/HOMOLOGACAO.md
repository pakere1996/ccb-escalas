# Aceite do aplicativo coletivo em homologação

O [ensaio de aceite](aceite_homologacao.sql) verifica as autorizações e os fluxos de escala em uma instalação de testes vazia com as três migrações. Não o execute no projeto antigo do Dyad, em produção, em uma cópia com registros históricos ou em uma instalação compartilhada com outras aplicações.

## Antes do ensaio

1. Confira o identificador do projeto separado de homologação e a conta do operador. A sessão deve pertencer ao proprietário das tabelas do aplicativo, poder assumir os papéis de cliente e estar sem identidade de usuário do aplicativo. Deixe o cliente, os disparos de mensagens e as integrações externas desligados. Verifique inclusive os gatilhos de DDL e as automações do projeto.
2. Consulte o [diagnóstico](diagnostico.sql) em leitura. Antes de instalar, confirme um projeto vazio e compatível. A presença de qualquer uma das 23 tabelas do Dyad interrompe esse caminho. Preserve a origem e use outro projeto. Não remova registros para satisfazer o teste.
3. Em homologação autorizada, siga a [ordem das migrações](README.md). Depois da instalação, o diagnóstico deve retornar `integracao_detectada`, com nove tabelas públicas do aplicativo, quatro tabelas privadas e quatro funções públicas de operação. Confira as listas de divergências e os privilégios. Não reaplique a base sobre tabelas existentes.
4. Execute o aceite **antes do primeiro cadastro ou convite**. As 13 tabelas e `auth.users` devem estar vazias. A prova precisa de acesso ao catálogo e de permissão para consultar a existência de registros em Auth. O script não solicita nem exibe credenciais.

## Execução e resultado

Use o editor SQL do projeto isolado ou uma sessão PostgreSQL direta. Execute **o arquivo inteiro de uma vez**, de `BEGIN` a `ROLLBACK`, na mesma conexão. Não execute trechos separadamente nem envolva o arquivo em outra transação. O script faz testes de escrita com registros fictícios, portanto uma conexão limitada a consultas de leitura é insuficiente.

O único resultado de dados contém três campos. O aviso de execução também informa o resultado, a etapa e o código. Alguns clientes exibem apenas o comando final de reversão. Se a linha e o aviso não estiverem disponíveis, repita com um cliente que exiba todos os resultados.

| resultado | etapa | codigo |
| --- | --- | --- |
| APROVADO | cenários concluídos | 00000 |

Só registre o aceite se o resultado acima e o encerramento da transação forem confirmados. Em caso de `REPROVADO`, guarde a etapa e o código SQLSTATE. Uma falha de conexão, um cancelamento ou uma interrupção por tempo também deixa o aceite pendente. Se a conexão continuar aberta com transação pendente ou abortada, execute `ROLLBACK` nessa conexão antes de investigar. Nunca confirme uma transação deste ensaio com `COMMIT`.

Ao final, confira o diagnóstico outra vez. Verifique que não restaram registros de teste e que `ccb_people_user_id_fkey` continua validada e não adiável. Registre data e hora de Goiânia, revisão do código, ambiente, resultado e eventuais divergências, sem copiar credenciais, cadastros ou informações pessoais.

## Como os dados são descartados

A prova usa duas congregações fictícias e UUIDs aleatórios de sessão. Não cria usuários, senhas, convites, tokens ou sessões reais do Auth. Simula os campos de identidade lidos por `auth.uid()` em conjunto com `SET LOCAL ROLE anon` e `SET LOCAL ROLE authenticated`. A simulação não autentica ninguém fora da conexão.

Para testar o vínculo com pessoas sem gravar em `auth.users`, a prova adia temporariamente a verificação de uma única chave estrangeira, `public.ccb_people.ccb_people_user_id_fkey`. A restrição continua existindo e a transação nunca confirma os identificadores sintéticos. Esse procedimento requer permissão do proprietário para alterar a restrição e impede gravações concorrentes. A prova mantém a segurança por linha, as demais chaves e os privilégios dos clientes.

Cada cenário roda dentro de uma subtransação. Uma exceção controlada descarta os dados, os papéis temporários e o adiamento da chave antes de emitir o resultado positivo. Falhas também desfazem a subtransação. O comando final `ROLLBACK` encerra a sessão de teste sem persistir as configurações locais. Os limites locais são de três segundos para aguardar bloqueios e de sessenta segundos por instrução.

## O que é conferido

- Instalação, RLS ativa, propriedade, privilégios aparentes, gatilhos adicionais e assinaturas das quatro funções públicas.
- Recusa do visitante, restrições de uma conta inativa e isolamento entre congregações, equipes, integrantes e gestor.
- Cadastro autorizado, alteração do nome da comum, serviços e postos personalizados de Organistas, gravação por revisão e recusa de atualização desatualizada.
- Separação dos graus Ministério e Administração. Cada autor marca e remarca seu serviço sem assumir a outra identidade. O grau de Administração não concede o papel de administrador do aplicativo.
- Registro de indisponibilidade, confirmação mensal, reabertura da resposta após edição e privacidade das restrições.
- Sigilo da referência, publicação pelo administrador, consulta da equipe, proposta de troca e recusa do aceite pelo próprio remetente. Um novo impedimento bloqueia o aceite pelo destinatário. Após o cancelamento do impedimento, o aceite altera os dois postos e registra a autoria.

## Tratamento de falhas

| Indicação | Conferência e correção |
| --- | --- |
| `ambiente ocupado` ou `estrutura anterior presente` | Interrompa o teste e escolha um projeto de homologação vazio. Preserve os dados encontrados. |
| `estrutura e RLS`, `42P01`, `42883` ou `3F000` | Confira esquema, nomes, proprietário e histórico de instalação. Compare o diagnóstico com a revisão do código e aplique apenas as migrações que faltam no projeto autorizado. |
| `42501`, função de sessão ou visitante | Confira a identidade do operador, a autorização de assumir os papéis, o acesso a `auth.uid()` e o uso dos esquemas. Não conceda privilégios administrativos ao cliente. |
| Privilégios, gatilhos ou função divergente | Revise concessões diretas e herdadas, políticas e automações. Confira se a API expõe somente os objetos previstos. Não desative a RLS nem os gatilhos para contornar a falha. |
| `identidades fictícias` | Confira o nome, a validade e a definição original da chave do Auth, a propriedade de `ccb_people` e a permissão de alterar a restrição. Sem essas condições, encerre a prova. |
| `55P03` ou `57014` | Confira concorrência, tempo máximo da conexão e outras operações em andamento. Repita depois de encerrar a transação anterior. |
| `P0001`, `ZT001` ou `ZT002` | Confira a etapa. Verifique a regra de acesso, a operação que deveria ser recusada ou a reversão interna. Repita somente após resolver a divergência. |

## Ensaio local

Na raiz do repositório, com as dependências instaladas, execute

```sh
node --test supabase/tests/homologacao.test.mjs
```

O PGlite executa o mesmo arquivo e simula somente o ambiente necessário para os papéis e o Auth. Os testes verificam o descarte antes e depois da reversão final, repetem o aceite e provocam divergências controladas. Um gatilho fictício impede gravações na tabela de contas. A suíte não abre uma conexão externa.

Esse resultado local não confirma o funcionamento do projeto hospedado. A entrega de códigos, as sessões reais, o PostgREST, o aplicativo no celular e o comportamento de conexões concorrentes precisam de verificações próprias em ambiente autorizado.
