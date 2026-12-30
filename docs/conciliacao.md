# Conciliação protegida das equipes

O utilitário confere os dois objetos privados de janeiro de 2027 e, opcionalmente, uma projeção mínima de uma única comum do Dyad. É um diagnóstico local. Não altera perfis ou escalas, não cria vínculos, não escreve em arquivos e não se conecta a serviços. Uma coincidência de nome nunca autoriza uma comparação de atributos entre as duas origens.

## Execução

Use uma sessão local privada na raiz do projeto com as dependências instaladas. O comando recebe apenas uma entrada JSON em UTF-8 de até 8 MiB via entrada padrão. Não passe nomes, links, credenciais ou conteúdo como argumentos. Não redirecione os cadastros para logs. As contagens de grupos pequenos também merecem acesso restrito.

Com os dois objetos originais já disponíveis na memória do PowerShell, monte a entrada e encaminhe diretamente ao processo.

```powershell
@{ base = $base; rotations = $rotations } |
  ConvertTo-Json -Depth 32 -Compress |
  node tools/conciliacao/reconcile.mjs
```

No Node, use `import { reconcile } from './tools/conciliacao/reconcile.mjs'` e chame `reconcile({base, rotations})`. A saída no terminal é um único JSON agregado. Quando a entrada é inválida, a CLI devolve código 1, deixa a saída padrão vazia e envia uma mensagem genérica para a saída de erro. Não imprime exceções, trechos ou valores das fontes.

## Entradas

- `base` recebe o objeto de `base.json` com as chaves `som`, `porta` e `porteiros`. Cada uma traz a própria equipe em `team`, o mês `2027-01`, a lista `people` na ordem original e os serviços `rows` com `slots`. O diagnóstico lê os nomes dos postos preenchidos apenas para conferir a cobertura cadastral. Não usa faltas do mês como restrição habitual.
- `rotations` recebe o objeto de `rotations-v1.json`. Som e Porta usam suas listas de regras. Porteiros usa as ordens de domingo, segunda e quinta, os reforços, os índices do último rodízio e as duplas. A mesma pessoa em dias diferentes é uma ocorrência normal.
- `dyad` é opcional. Só informe equipes com uma projeção já revisada. Cada chave de equipe contém um array de fichas com `id` e `nome`. O campo `comum_id`, se usado, deve estar em todas as fichas e ter um único valor. A ausência da equipe sinaliza falta de dados. Uma lista vazia afirma que a projeção conferida não contém pessoas. A projeção não é o backup SQL, uma tabela bruta de voluntários nem o catálogo de estrutura. Não inclua contatos, credenciais, identificadores de conta, justificativas ou mensagens.
- `confirmados` é opcional. Só informe uma correspondência se a pessoa responsável tiver confirmado a identidade por meio independente do nome. Cada chave de equipe contém pares `{posicao, id}`. A posição começa em 1 na lista `base[equipe].people` congelada para esta conferência. O ID identifica a ficha histórica na mesma equipe. Refaça as confirmações se mudar a origem, a ordem ou a competência. A ferramenta nunca persiste esta relação. Não reutilize posições como identificadores permanentes.

Exemplo fictício da parte opcional para acrescentar ao objeto com `base` e `rotations`.

```json
{
  "dyad": {
    "som": [
      { "id": "teste-1", "nome": "Exemplo A", "ativo": true, "dias_semana_disponiveis": [1, 4], "rjm": false }
    ]
  },
  "confirmados": {
    "som": [{ "posicao": 1, "id": "teste-1" }]
  }
}
```

## Atributos opcionais da projeção

| Equipe | Campos comparáveis quando confirmados |
|---|---|
| Som | `dias_semana_disponiveis`, `rjm` e `pular_extremos` |
| Irmãs da Porta | `dias_semana_disponiveis`, `principal`, `lateral`, `trabalha_sozinho`, `rjm`, `ensaio` e `limite_convocacoes_mensal` |
| Porteiros | `dias_ordem`, `dias_reforco` e `dupla` |
| Organistas | Somente totais históricos. Os três originais não contêm uma referência independente desta equipe. |

`ativo` é opcional. Uma ficha histórica inativa confirmada aparece como pendência e não muda o estado atual. Os campos de dia usam listas de inteiros de 0 a 6, começando no domingo. O limite é inteiro. Os demais campos usam verdadeiro ou falso. Omita atributos desconhecidos. Um valor ausente não significa proibição. Converta códigos de postos e tipos de serviço apenas quando o significado tiver sido conferido. Não deduza disponibilidade semanal pela presença em um domingo, habilitação de serviço pela função musical ou ordem de rodízio pela escala de um único mês. As métricas de histórico de reunião, extra e ensaio do Som não são habilitações.

## Leitura dos resultados

- Em `equipes`, cada equipe tem `totais`, `pendencias` e `historico`. Um valor `null` indica falta de referência. A contagem de serviços e de designações segue as linhas e os postos com nome na base recebida. Não cria ocorrências para a dupla ou a reserva.
- `repeticoes` conta ocorrências extras com grafia idêntica. `homonimos` conta grupos de grafia repetida após uniformizar acentos, maiúsculas e espaços. Inclui repetições exatas. Os indicadores se sobrepõem e não devem ser somados.
- `sem_regra_exata` e `sem_cadastro_exato` confrontam grafias distintas dos dois originais. `grafias_a_conferir` conta grafias da base sem regra de escrita idêntica, mas presentes após normalização. As diferenças pedem revisão.
- Em `historico.pendencias`, `somente_na_base` sugere possíveis entradas novas e `somente_no_historico` sugere possíveis ausências atuais. São diferenças de conjuntos de grafias normalizadas. Não provam admissão ou desligamento. `grafias_em_comum` não representa identidades confirmadas.
- A comparação por atributo exige um par confirmado, posição e ID únicos, grafia inequívoca nos originais e uma regra da própria equipe com a grafia exata da base. A confirmação por ID permite distinguir homônimos históricos. Uma regra ausente, índice fora da lista, ID repetido ou confirmação conflitante fica em `confirmacoes_inconclusivas`. Avalie as quantidades `comparados`, `divergencias` e `sem_informacao` em cada campo. Os casos com dias repetidos não contam como equivalentes.
- Nos Porteiros, o gerador usa a grafia do próprio cadastro ao encontrar uma única correspondência após normalizar acentos, maiúsculas e espaços. A contagem de perfis segue esse critério somente entre ordens, reforços e duplas dos originais. `grafias_alternativas` conta variantes reconhecidas. A presença de mais de um cadastro com a mesma grafia normalizada exige revisão. Essa convenção não vincula registros do Dyad.
- As regras dos Porteiros sinalizam nomes repetidos na mesma ordem, reforço incompatível, quantidade diferente do padrão de quatro posições, índices incorretos e dupla composta duas vezes pela mesma pessoa. São informativos os totais de duplas distintas e repetidas, inclusive quando os dois nomes aparecem na ordem inversa. `retomadas_em_sequencia` conta quantas posições no fim da lista repetem a sequência inicial depois do menor período encontrado. Repetir uma dupla em outro mês pode ser parte do ciclo. O contador não altera a lista nem o índice.

## Preparação das referências no novo modelo

A função `projetar({base,rotations},org)` em `tools/conciliacao/projecao.mjs` constrói pessoas, vínculos e configurações em memória. Cada chamada gera novos identificadores. Preserve o mesmo resultado durante toda a operação. A função não verifica se o banco de destino está vazio. Reexecutar uma inclusão pode duplicar fichas. Não use a projeção para atualizar um ambiente já preenchido.

A função `referencias(base,projecao,org)` de `tools/conciliacao/janeiro.mjs` depende dos mesmos vínculos e só aceita janeiro de 2027. Ela retorna referências da equipe para o histórico. Ignora ausências pontuais e reservas sem data. Na Porta, mantém os nomes do culto sem indicar uma titular de ensaio. A R.J.M. fica no turno da manhã. Nenhuma das funções grava dados, concede acesso ou publica escalas.

Em uma instalação nova e autorizada, ensaie primeiro em memória. Antes de inserir, confira o administrador, a congregação, a ausência dos vínculos e das referências e a revisão nula das quatro configurações. Verifique as pessoas e os vínculos por UUID antes de salvar as configurações. Releia cada revisão e compare seu conteúdo. Confira os três documentos juntos antes de inserir as referências. Em caso de interrupção, pare e confira as etapas concluídas pelos UUIDs originais. Nenhum fluxo depende de e-mail ou identificador de conta dos integrantes.

Execute os cenários fictícios com `node --test --test-concurrency=1 tests/reconcileTeams.test.mjs tests/projecao.test.mjs tests/janeiro.test.mjs`.
