# CCB Escalas

Aplicativo da CCB Jardim Presidente para coletar disponibilidades e comunicar serviços extras. A primeira etapa atende **Som**, **Irmãs da Porta** e **Porteiros**. Cada equipe tem seus próprios vínculos, respostas e calendário. As datas e os horários seguem Goiânia (`America/Sao_Paulo`).

A escala oficial continua no Excel e a divulgação pelo WhatsApp segue manual. O aplicativo não monta nem publica escalas e não altera as planilhas ou as automações existentes.

## Executar a simulação local

Use Node.js 24 e pnpm. Para iniciar sem credenciais, deixe `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_ANON_KEY` e `VITE_CCB_ORG_ID` vazias ou ausentes tanto no ambiente quanto nos arquivos `.env*`. Na raiz do projeto, execute

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev
```

1. Abra o endereço local informado pelo Vite, normalmente `http://127.0.0.1:8080`.
2. Confira o aviso **Simulação local · dados fictícios**. Se tiver saído da conta, clique em **Abrir demonstração local**. Se a tela pedir e-mail, confira as variáveis de ambiente e reinicie o servidor.
3. Use o seletor no topo da página para alternar entre contas fictícias. Faça os testes na mesma aba. Recarregar a página apaga as alterações da simulação.

A demonstração funciona somente no servidor de desenvolvimento em endereço de loopback. O banco roda em memória no navegador com PGlite. Use apenas dados fictícios, inclusive nos arquivos de teste.

Para conectar uma instalação de testes, siga a [conferência antes da homologação](supabase/README.md#conferência-antes-da-homologação). O diagnóstico inicial lê somente a estrutura do banco.

## Fluxos para conferir

| Perfil | O que experimentar |
| --- | --- |
| Integrante | Em **Meu mês**, selecione a equipe e o mês. Registre, altere ou cancele restrições por data, período, turno ou serviço. Teste também datas futuras, recorrências, restrições sem data final, exceções e situações a confirmar. Confirme o mês e confira se uma alteração posterior pede revisão. |
| Ministério ou Administração | Em **Serviços extras**, informe um serviço, a data, o horário quando conhecido e as equipes envolvidas. Acompanhe o comunicado e os pedidos de ajuste. |
| Gestor de equipe | Em **Visão da equipe**, consulte o calendário e filtre respostas, pendências e revisões. Confira possíveis conflitos com a referência mensal e alertas sobre extras aprovados. |
| Administrador do aplicativo | Gerencie cadastros, vínculos e permissões. Registre respostas assistidas, revise os comunicados, aprove ou solicite ajustes e acompanhe o histórico. |

**Ministério e Administração são graus distintos.** Cada comunicado identifica o grau de origem. Nenhum desses graus concede automaticamente permissão para aprovar serviços ou consultar as indisponibilidades de outras pessoas.

## Conferência de estrutura e serviços

Em **Cadastros**, o administrador pode abrir a ficha de cada pessoa e conferir os vínculos do mês, os graus e as confirmações. Em **Visão da equipe**, os responsáveis podem selecionar uma data para ver os postos da referência importada. Uma designação na referência não confirma a disponibilidade.

Em **Comum e serviços**, a administração do aplicativo pode consultar a estrutura da versão anterior. A demonstração inclui exemplos fictícios de cargos e serviços. Organistas aparece como exemplo de cargo independente. Não há rodízio nem cadastro ativo dessa equipe na primeira etapa.

A [consulta de estrutura](supabase/estrutura_dyad.sql) foi testada com dados fictícios do modelo em português. Antes de usá-la, valide os nomes, tipos, vínculos e permissões em uma cópia isolada. Execute em leitura com os parâmetros $1 (identificador da comum antiga) e $2 (identificador da congregação de destino conferido previamente). O valor JSON da coluna `estrutura` é a entrada da consulta local. O aplicativo confere o nome e o identificador de destino e recusa campos inesperados. O arquivo fica em memória e é descartado ao sair da tela. A operação não grava dados no banco. A prévia dos dias fixos usa datas civis e não cria eventos.

## Conexão e recuperação

Se a atualização falhar durante o preenchimento, mantenha a tela aberta. A agenda pode estar desatualizada. Quando a conexão voltar, confira os dados antes de tentar salvar novamente. O aplicativo não guarda o formulário em disco nem reenvia alterações sozinho. Se o servidor confirmar a gravação e falhar só a atualização da agenda, aguarde a atualização da lista. Perda de acesso, troca de usuário, saída da tela e recarga podem descartar o formulário.

Para testar, abra `/?teste=rede` no servidor local de demonstração. Em uma indisponibilidade, selecione **Sem conexão**, tente salvar e confira os campos. Volte a **Normal**. Teste também **Falhar antes de salvar** e **Perder a resposta após salvar**. No primeiro caso o formulário permite nova tentativa. No segundo, uma leitura confere o resultado sem duplicar o registro. Os controles de teste não fazem parte da compilação de produção.

Consulte também o [ensaio de recuperação em memória](supabase/RECUPERACAO.md).

## Conferência com o Excel

O administrador pode importar uma referência `ccb-escala/v1` gerada pelo [extrator local do Excel](tools/excel/README.md). Confira a equipe, o mês, a versão e os avisos na prévia antes de confirmar. Nomes ambíguos ou sem vínculo válido na data impedem a importação.

Os alertas comparam as indisponibilidades e os extras aprovados com a última referência importada. Mudanças no Excel exigem nova leitura. Horários desconhecidos e lacunas de cobertura exigem conferência manual. A ausência de alertas não garante que todos os postos estejam cobertos.

O administrador também pode exportar `ccb-disponibilidade/v1` por equipe e mês para futura integração com o Codex. O JSON inclui nomes, identificadores, respostas, restrições por data e extras aprovados. Mantenha o arquivo em local privado, fora do repositório. Não há envio automático.

## Arquitetura

- `src/pages` e `src/components` compõem a interface em React, TypeScript e Tailwind CSS, servida pelo Vite.
- `src/lib` reúne regras de calendário, disponibilidade, conferência de designações e acesso aos dados. Os tipos compartilhados ficam em `src/types`.
- `supabase` contém a migração PostgreSQL e os testes das políticas de acesso por linha (RLS). As permissões consideram a congregação, a equipe e o vínculo da pessoa. Consulte o [guia do banco e das permissões](supabase/README.md).

## Testes

```sh
pnpm test
pnpm check
```

`pnpm test` executa os testes da aplicação e do banco em memória. `pnpm check` reúne verificação de tipos, lint, testes e build. Os [testes do extrator em Python](tools/excel/README.md#testes) são independentes.

Os testes locais simulam a identidade das contas. A autenticação com Supabase Auth, o envio de códigos por e-mail, os convites e o acesso pela API precisam de verificação separada em homologação.
