# CCB Escalas

Aplicativo da CCB Jardim Presidente para que cada integrante informe as próprias indisponibilidades e combine trocas após a publicação da escala. A primeira etapa atende **Som**, **Irmãs da Porta**, **Porteiros** e **Organistas**. Cada equipe tem seus próprios vínculos, respostas e calendário. As datas e os horários seguem Goiânia (`America/Sao_Paulo`).

A escala oficial continua no Excel e a divulgação pelo WhatsApp segue manual. No piloto, publicar no aplicativo cria uma versão separada para a equipe. As trocas aceitas alteram essa versão, sem gravar no Excel ou enviar mensagens. A conciliação com a escala oficial precisa estar definida antes do uso real.

## Executar a simulação local

Use Node.js 24 e pnpm. Para iniciar sem credenciais, deixe `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_ANON_KEY` e `VITE_CCB_ORG_ID` vazias ou ausentes tanto no ambiente quanto nos arquivos `.env*`. Na raiz do projeto, execute

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev
```

1. Abra o endereço local informado pelo Vite, normalmente `http://127.0.0.1:8080`.
2. Confira o aviso **Simulação local · dados fictícios**. Se tiver saído da conta, clique em **Abrir demonstração local**. Se a tela pedir e-mail, confira as variáveis de ambiente e reinicie o servidor.
3. Use o seletor no topo da página para alternar entre contas fictícias. Faça os testes na mesma aba. Recarregar a página apaga as alterações da simulação.

A demonstração automática de desenvolvimento só funciona em endereço de loopback. O banco roda em memória no navegador com PGlite. Use apenas dados fictícios, inclusive nos arquivos de teste.

Para conectar uma instalação de testes, siga a [conferência antes da homologação](supabase/README.md#conferência-antes-da-homologação). O diagnóstico inicial lê somente a estrutura do banco.

### Teste móvel fictício e painel privado

O projeto tem três compilações com finalidades distintas.

- `pnpm build` gera a interface das equipes com a configuração do Supabase. Não contém o banco fictício ou o painel privado.
- `pnpm build:teste` e `pnpm preview:teste` geram e exibem uma simulação isolada em `dist-mobile`. As três equipes iniciais têm exemplos parciais publicados e uma conta recebe uma proposta de troca. Organistas começa com um vínculo fictício para testar a configuração. Os dados são descartados ao recarregar. Não use cadastros reais nessa simulação.
- `pnpm build:painel` gera o cliente de gestão individual em `dist-private`. Ele requer o adaptador privado de `tools/private`. A edição não altera o Excel nem envia mensagens ou convites. Os dois modos de teste e gestão recusam configuração do Supabase.

O painel exige hospedagem restrita a uma única conta do proprietário no Sites, com autenticação do serviço gerenciada pela plataforma e armazenamento de arquivos R2 no vínculo `BUCKET`. A leitura depende dessa proteção em todas as rotas. Nunca publique esse adaptador em domínio aberto ou ambiente multiusuário. Mantenha credenciais, arquivos de carga e dados reais fora do Git, dos artefatos compilados e dos logs.

O projeto privado executa o build do painel e depois `node tools/private/build.mjs` em seu checkout com o manifesto do Sites. A referência inicial de janeiro de 2027 e os PNGs são arquivos privados e separados do código. A atualização do software deve preservar esses arquivos. Os rascunhos ficam em documentos por equipe e mês. A gravação usa a versão anterior para detectar mudanças concorrentes. Em caso de divergência, reabra e confira a versão antes de aplicar a mudança.

No painel, escolha uma equipe e o mês. Toque no serviço para editar os postos ou use **Culto extra**. Registre as ausências em **Indisponibilidade**. Um mês vazio pode começar com os dias regulares e os postos em branco. Confira a agenda, as vagas e as regras próprias de cada equipe. Use a prévia automática ou edite os nomes à mão. O painel avisa sobre vagas, nomes repetidos e possíveis conflitos, sem certificar as regras de rodízio.

A Reunião de Jovens e Menores (R.J.M.) ocorre aos domingos às 10h em Goiânia. O calendário separa a reunião do culto das 19h30. Ao abrir a base de janeiro ou um rascunho antigo, o painel separa os postos de R.J.M. e padroniza os nomes dos serviços. Nos Porteiros, a dupla mensal é uma referência e não acrescenta designações individuais. A leitura não grava alterações.

### Geração automática no painel privado

Selecione uma equipe e um mês a partir de fevereiro de 2027. **Gerar escala automática** cria uma proposta com os postos, a partir da configuração privada de rodízio, da escala anterior e das indisponibilidades registradas na equipe e no mês. **Completar escala** conserva os nomes preenchidos. É possível completar só as vagas ou incluir os serviços regulares que faltarem. Para uma agenda já adaptada, desmarque a inclusão de serviços ausentes. Só **Salvar escala em rascunho** grava o resultado.

- O primeiro sábado inclui a reunião de encarregados às 14h para Som e Porteiros. O primeiro domingo inclui o ensaio local às 17h no bloco do culto das 19h30. A reunião da manhã permanece separada. A Porta identifica a responsável pelo ensaio entre as titulares do bloco.
- Cada equipe tem seu próprio método de distribuição. A busca considera alternativas e pode deixar vagas com avisos. Confira os avisos e as exceções do mês antes de compartilhar. Uma restrição cadastrada depois da geração não desloca alguém que já estava escalado.
- Organistas é um cadastro independente no painel privado. Em **Equipe**, selecione os serviços atendidos e insira os nomes na ordem de rodízio. O gerador sugere uma pessoa por serviço, com ordem independente para cada tipo. O próximo mês sem rascunho pode aproveitar a lista salva no mês imediatamente anterior. A lista antiga e suas regras ainda precisam de confirmação.
- O adaptador de hospedagem guarda as regras de referência separadamente em armazenamento restrito. O acesso do serviço de carga é feito pela autenticação da hospedagem e a criação é condicional. Preserve esse objeto, os rascunhos e os originais ao atualizar. Dados pessoais, parâmetros reais das equipes e credenciais devem permanecer fora do Git.

No Som, o gerador pode sugerir provisoriamente quem consta no rodízio e ainda não tem dias confirmados. Só considera o posto Oficial em culto comum das 19h30 nos dias da semana em que a pessoa atendeu esse mesmo serviço na competência imediatamente anterior. A tela identifica as sugestões pendentes. Use **Confirmar dias** após receber a disponibilidade. Essa confirmação é do mês aberto e não autoriza R.J.M., extras ou ensaio. Os bloqueios continuam valendo. Se uma escolha existente não coincidir com os dias confirmados, confira o aviso antes de compartilhar.

A prévia em PNG agrupa a R.J.M. das 10h na linha do culto do mesmo dia, mantém os demais horários e mostra a dupla dos Porteiros com as datas atendidas. O asterisco indica uma participação que ainda precisa de confirmação no Som. Use **Ampliar para conferir** para ler os detalhes. A imagem original do Excel continua disponível em janeiro por um botão separado. Nos aparelhos com compartilhamento de arquivos, o botão abre o seletor do sistema. Nos demais, baixe a imagem e anexe-a manualmente. A imagem não contém indisponibilidades.

## Configurar e montar

Em **Configurar equipe**, cadastre cargos e postos. Em **Integrantes e disponibilidade**, confira ingresso, vigência, dias e turnos, limites, necessidade de acompanhante e postos permitidos. A habilitação em **Tipos de serviço** é independente do cargo. Arquive tipos em uso para manter as referências anteriores. **Dias fixos e recorrências** permite ajustar a agenda e a quantidade por posto. As regras de uma equipe não são copiadas para outra.

- No painel privado, **Recuperar do Dyad** permite consultar sugestões de serviços sem salvar. Cada inclusão requer seleção explícita. Para uma fonte própria de estrutura, veja [como conferir o catálogo offline](docs/recuperacao-dyad.md).
- Em **Organistas**, escolha os serviços e a ordem. O atalho **Configurar Meia Hora e Culto** pode apenas criar os postos ou aplicar uma vaga de cada nos cultos oficiais recorrentes selecionados. Confira a prévia e depois as habilitações. Não há quantidade obrigatória ou ordem histórica pré-carregada.
- Em **Porteiros**, revise a competência inicial e os ciclos por dia antes de aplicar **Ciclos e duplas**. No painel, a reserva não consome o limite por si só. No coletivo, cada cobertura convertida em designação individual pode entrar na contagem do mês.

Na versão coletiva de testes, selecione a conta de gestão e abra **Montar escala**. Crie os vínculos em **Cadastros** e salve as fichas da equipe antes de gerar. Confira os avisos de extras, horários e vagas. Salvar uma referência para revisão e publicar em **Escala e trocas** são ações distintas. A publicação e o aceite de trocas reavaliam disponibilidade e habilitações. A configuração usa os identificadores dos vínculos. A implantação coletiva requer as [migrações e verificações em ambiente isolado](supabase/README.md). O painel privado funciona separadamente e não usa o banco antigo.

## Fluxos para conferir

| Perfil | O que experimentar |
| --- | --- |
| Integrante | Em **Meu mês**, selecione a equipe e o mês. Registre, altere ou cancele restrições por data, período, turno ou serviço. Teste também datas futuras, recorrências, restrições sem data final, exceções e situações a confirmar. Confirme o mês e confira se uma alteração posterior pede revisão. |
| Ministério ou Administração | Em **Serviços extras**, informe um serviço, a data, o horário quando conhecido e as equipes envolvidas. Marque ou remarque seu próprio serviço. Com as equipes definidas, o agendamento é direto. Se ainda estiverem indefinidas, volte ao registro para completá-lo. |
| Gestor de equipe | Em **Visão da equipe**, consulte o calendário e filtre respostas, pendências e revisões. Confira possíveis conflitos com a referência mensal e alertas sobre extras aprovados. |
| Administrador do aplicativo | Gerencie cadastros, vínculos e permissões. Publique uma referência de teste, acompanhe o histórico e corrija exceções. |

**Ministério e Administração são graus distintos.** Cada comunicado identifica o grau de origem. Nenhum desses graus concede acesso às indisponibilidades de outras pessoas. O autor pode remarcar o próprio serviço com o mesmo grau ativo. A mudança não designa nem transfere alguém de data.

### Usar no celular

- Em **Datas**, marque dois dias separados do mesmo mês. Abra o formulário e confira os dias, o turno e o serviço. A seleção gera uma única restrição editável. Os dias intermediários continuam livres. Salvar uma restrição e confirmar o mês são ações separadas.
- Em **Início**, confira o próximo serviço publicado em qualquer uma das suas equipes. O cartão inclui hoje e considera data e turno. Toque nele para localizar o posto e volte ao mês que estava preenchendo.
- Em **Serviços extras**, remarque um serviço para outro mês. Confira se a tela abre o mês de destino e destaca o serviço salvo com a nova data e o grau de origem.
- Em uma janela estreita, confira o menu com Tab e Escape. Abra `/?texto=200` na simulação para verificar as telas com texto ampliado. Ative também a redução de movimento no aparelho para conferir o retorno das ações sem efeitos visuais.

## Um link e contas individuais

Em um ambiente publicado com HTTPS e Supabase configurado, o administrador encontra o endereço comum em **Meu perfil**. O link não inclui identidade, sessão ou dados de convite. Cada participante entra com a própria conta já vinculada. Em **Meu mês**, informe as restrições com antecedência e confirme a disponibilidade. A data de uma troca só muda quando o outro participante aceita a proposta.

## Testar publicação e trocas

1. Na simulação local, use a conta de administrador. Em **Escala e trocas**, confira a referência fictícia do Som no mês seguinte e confirme a publicação. A importação de uma referência sozinha não libera o acesso dos integrantes.
2. Alterne para **Rita Exemplo**. Em **Escala e trocas**, proponha o dia 19 pelo dia 26. A proposta não altera nenhuma designação.
3. Alterne para **Pedro Exemplo** e abra a mesma equipe e mês. Confira as duas datas. Aceite ou recuse a proposta. Enquanto aguarda, quem enviou pode retirá-la.
4. Confira os próprios dias, a escala publicada e o histórico. Se uma restrição incompatível entrar entre a proposta e o aceite, a troca deve ficar bloqueada sem alteração parcial.

O piloto aceita apenas duas datas futuras na mesma equipe e competência, com serviço, turno e posto iguais. A versão publicada é independente da referência usada em **Visão da equipe**. Uma nova importação não substitui uma publicação. O piloto bloqueia republicação e não garante todas as regras de rodízio, habilitação individual e espaçamento. Verifique essas regras em homologação antes de liberar trocas reais. Em **Meu mês**, o destinatário vê um atalho para responder mesmo se a proposta for de outro mês ou outra equipe em que atua. Uma proposta pendente expira no dia do primeiro serviço e deixa de bloquear a data futura. A tela consulta os pedidos enquanto está aberta. Não há notificações externas.

## Conferência de estrutura e serviços

Em **Cadastros**, o administrador pode abrir a ficha de cada pessoa e conferir os vínculos do mês, os graus e as confirmações. Em **Visão da equipe**, os responsáveis podem selecionar uma data para ver os postos da referência importada. Uma designação na referência não confirma a disponibilidade.

Em **Comum e serviços**, a administração do aplicativo pode consultar a estrutura da versão anterior. A demonstração inclui exemplos fictícios de cargos e serviços. Organistas aparece como exemplo de cargo independente. Não há rodízio nem cadastro ativo dessa equipe na primeira etapa.

A [consulta de estrutura](supabase/estrutura_dyad.sql) foi testada com dados fictícios do modelo em português. Antes de usá-la, valide os nomes, tipos, vínculos e permissões em uma cópia isolada. Execute em leitura com os parâmetros $1 (identificador da comum antiga) e $2 (identificador da congregação de destino conferido previamente). O valor JSON da coluna `estrutura` é a entrada da consulta local. O aplicativo confere o nome e o identificador de destino e recusa campos inesperados. O arquivo fica em memória e é descartado ao sair da tela. A operação não grava dados no banco. A prévia dos dias fixos usa datas civis e não cria eventos.

## Conexão e recuperação

Se a atualização falhar durante o preenchimento, mantenha a tela aberta. A agenda pode estar desatualizada. Quando a conexão voltar, confira os dados antes de tentar salvar novamente. O aplicativo não guarda o formulário em disco nem reenvia alterações sozinho. Se o servidor confirmar a gravação e falhar só a atualização da agenda, aguarde a atualização da lista. Perda de acesso, troca de usuário, saída da tela e recarga podem descartar o formulário.

Para testar, abra `/?teste=rede` no servidor local de demonstração. Em uma indisponibilidade, selecione **Sem conexão**, tente salvar e confira os campos. Volte a **Normal**. Com **Demorar 3 segundos para salvar**, toque duas vezes em salvar e confira se há uma única restrição. Teste também **Falhar antes de salvar** e **Perder a resposta após salvar**. No primeiro caso o formulário permite nova tentativa. No segundo, uma leitura confere o resultado sem duplicar o registro. Os controles de teste não fazem parte da compilação de produção.

Consulte também o [ensaio de recuperação em memória](supabase/RECUPERACAO.md).

## Conferência com o Excel

O administrador pode importar uma referência `ccb-escala/v1` gerada pelo [extrator local do Excel](tools/excel/README.md). Confira a equipe, o mês, a versão e os avisos na prévia antes de confirmar. Nomes ambíguos ou sem vínculo válido na data impedem a importação.

Os alertas comparam as indisponibilidades e os extras aprovados com a última referência importada. Mudanças no Excel exigem nova leitura. Horários desconhecidos e lacunas de cobertura exigem conferência manual. A ausência de alertas não garante que todos os postos estejam cobertos.

O administrador também pode exportar `ccb-disponibilidade/v1` por equipe e mês para futura integração com o Codex. O JSON inclui nomes, identificadores, respostas, restrições por data e extras aprovados. Mantenha o arquivo em local privado, fora do repositório. Não há envio automático.

## Identidade visual

O aplicativo usa o [logotipo preto do site da Congregação Cristã no Brasil](https://congregacaocristanobrasil.org.br/assets/images/logo-ccb-light.png) em arquivo local, sem mudanças. A imagem fica sobre branco, com margem livre, na entrada e no menu. O cabeçalho compacto usa o nome do aplicativo separado para preservar o tamanho e a proporção do logotipo.

A referência é a [cópia pública do Manual de Identidade Visual de dezembro de 2022](https://pt.scribd.com/document/816982065/MANUAL-de-Identidade-Visual-CCB-nos-Meios-Digitais-Rev-04), revisão 04. As cores principais são branco, preto, cinza e azul escuro. As cores auxiliares e suas transparências identificam estados e avisos. A interface solicita Novarese Std Book instalada no aparelho e usa Verdana como primeira alternativa. Nenhum arquivo de fonte acompanha o projeto.

Antes da publicação, conferir a revisão vigente, a margem do logotipo no original e a disponibilidade de uma versão licenciada da fonte para a web. Testar a interface com e sem a fonte em telas pequenas, inclusive com texto ampliado.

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
