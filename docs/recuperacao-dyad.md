# Inventário local e recuperação do catálogo do Dyad

Use uma cópia de segurança já disponível, em pasta privada fora do projeto e dos diretórios sincronizados. Controle o acesso à pasta no Windows. Não envie o backup ao app. O programa faz leitura local e não usa rede, banco de dados ou execução do SQL. Não há alteração na origem.

## 1. Conferir a estrutura

Na pasta do projeto com as dependências instaladas, execute apenas o inventário. Os caminhos e identificadores dos exemplos são fictícios.

```powershell
node tools/dyad/inventory.mjs 'C:\DadosLocais\exemplo.sql.gz'
```

O relatório mostra o formato, o esquema reconhecido, as tabelas e os campos conhecidos, a contagem de campos adicionais e as quantidades de linhas. Omitimos nomes desconhecidos de tabelas e campos. Nenhum valor do cadastro, SQL bruto, caminho de arquivo ou credencial aparece na saída. A ausência de linhas de dados em uma tabela identificada somente por DDL aparece como `null`. Um bloco COPY vazio produz zero. Um array JSON vazio não permite confirmar suas colunas.

O campo `referencias` compara as tabelas e colunas observadas com três fontes. As contagens são de estrutura e não dependem da quantidade de pessoas cadastradas.

| Referência | Tabelas | Campos | O que representa |
|---|---:|---:|---|
| `github_junho` | 7 | 60 | Esquema em inglês da revisão de 25/06/2026 |
| `relatorio_junho` | 16 | 87 | Estrutura descrita no relatório de 26/06/2026 |
| `supabase_restaurado` | 23 | 163 | Estrutura observada no Supabase restaurado |

A chave `modelo_portugues` indica a referência que apresenta sinais exclusivos no arquivo. O valor é `indeterminado` quando só há campos comuns às duas referências, `misto` quando existem sinais exclusivos de ambas e `null` quando faltam tabelas em português. Cada referência inclui as tabelas ausentes e o total de campos observados. Em casos mistos ou indeterminados, `campos_nao_observados` por tabela considera a união dos campos conhecidos. Os totais de uma referência nunca são somados aos de outra. Uma identificação parcial não comprova que o arquivo esteja completo ou que o aplicativo estivesse usando uma versão específica.

### Diferenças que afetam a recuperação

As 16 tabelas do relatório também constam do esquema restaurado. Dos 87 campos de junho, 82 coincidem por nome e tabela. Na definição anterior, `escalas` reunia `evento_id`, `posto_id`, `voluntario_id`, `data_escala` e `confirmado`. No esquema restaurado, `escalas` tem data, serviço, estado e ajustes de horário. A tabela `escala_posto` registra a designação. Não deduza uma confirmação de pessoa pelo estado geral da escala.

Os outros seis nomes de tabela adicionais são `dias_fixos`, `necessidades_cargo_dia_servico`, `necessidades_dia_servico`, `servicos_pontuais`, `servico_pontual_necessidades` e `voluntario_posto`. A tabela `voluntarios` contém 22 campos, incluindo tipos de serviço, dias extras, serviços padrão, limite mensal e indisponibilidade recorrente. O inventário mostra somente a presença desses campos. A projeção do catálogo não transfere essas configurações individuais nem substitui os horários de `dias_servico` pelos de `dias_fixos`.

### Verificar a versão histórica do Git em memória

Em um checkout com o histórico do repositório, a sequência abaixo lê o arquivo original diretamente pelo identificador do commit. Não altera o checkout, não cria uma cópia do SQL e não consulta o Supabase.

```powershell
@'
import { execFileSync } from 'node:child_process'
import { inspectBackup } from './tools/dyad/inventory.mjs'
const source = execFileSync('git', ['show','81c7a5b1:supabase/schema.sql'], { windowsHide:true })
const { report } = inspectBackup(source)
console.log(JSON.stringify(report,null,2))
'@ | node --input-type=module
```

Na conferência de 30/12/2026, o arquivo de 8.183 bytes da revisão `81c7a5b1` continha 7 tabelas em inglês, com 60 campos reconhecidos e nenhum campo adicional. As 7 contagens de linhas retornaram `null`. Este arquivo define o esquema, sem as linhas necessárias para recuperar cadastros. Ele não demonstra que o banco estivesse vazio. A projeção de catálogo foi recusada por ausência das tabelas de estrutura em português.

A saída de inventário omite identificadores e nomes de pessoas, relações e campos desconhecidos. As contagens podem indicar o tamanho de grupos pequenos. Mantenha o relatório em acesso restrito. O arquivo de catálogo, quando solicitado, contém nomes reais de itens de estrutura e requer revisão local.

## 2. Projetar uma única comum

Confira localmente o ID da comum de origem e o identificador do destino. O nome da comum não serve como identificador. Forneça os três argumentos em conjunto para autorizar uma exportação local.

```powershell
node tools/dyad/inventory.mjs 'C:\DadosLocais\exemplo.sql.gz' --comum 1 --destino unidade-teste --exportar 'C:\DadosLocais\catalogo-novo.json'
```

O arquivo de saída precisa ser novo. A abertura exclusiva impede sobrescritas. O destino é uma identificação de conferência, sem conexão com o ambiente apontado. O JSON contém nomes e identificadores de catálogo e deve permanecer privado. Confira os nomes antes de usar o arquivo. Campos de texto livre podem ter sido preenchidos indevidamente na origem. A verificação automática rejeita alguns padrões de contatos ou credenciais, mas não detecta todos os usos indevidos.

- A projeção usa `comum_congregacao`, `comum_cargo`, `funcoes`, `postos`, `tipos_servico` e `dias_servico`. Preserva itens inativos. Não transfere pessoas, contatos, acessos, escalas, justificativas, textos de avisos, descrições ou mensagens.
- Por padrão, só entram tipos citados em `dias_servico` da comum selecionada, inclusive os desativados. Para revisar tipos sem esse vínculo, acrescente `--incluir-avulsos`. A opção inclui candidatos globais com `avulso: true`. Eles exigem conferência manual antes de qualquer adoção. O leitor descarta candidatos com vínculo identificável com outra comum por ID de unidade ou por tipo de serviço em `dias_servico`, `eventos`, `dias_fixos`, `escalas` ou `servicos_pontuais`. Um backup parcial ou valores textuais inconsistentes podem ocultar vínculos. Se a origem de um tipo for incerta, deixe a opção desmarcada.
- A projeção usa `ccb-catalogo/v1`. Preserva `destino`, `comum`, `cargos` com `postos`, `tipos_servico` e `dias_servico`. Um item de catálogo traz `id`, `nome` e `ativo`. O tipo acrescenta `avulso`. Um dia traz `id`, `tipo_servico_id`, `ativo`, `dia_semana` de 0 a 6 iniciando no domingo, `ordinal` de 1 a 5 ou nulo para todas as semanas e `hora_inicio` e `hora_fim` em HH:mm ou nulos. O arquivo é diferente do formato antigo de leitura `ccb-estrutura/v1`.
- A geração do arquivo não importa nem ativa os itens no aplicativo. Confira a comum, o destino, os postos, as recorrências, os horários e os candidatos avulsos antes de prosseguir.

## Formatos e limites

- Aceita SQL textual UTF-8 de pg_dump com cabeçalho COPY em uma linha, colunas explícitas, separação por tabulação e terminador padrão. Considere somente backups completos e confiáveis. Use nomes de tabelas qualificados com o esquema public. Não é um interpretador de SQL. A leitura de declarações CREATE TABLE é auxiliar. Não use arquivos binários de pg_restore, INSERT, CSV ou scripts personalizados.
- Também aceita JSON UTF-8 com objeto de tabelas na raiz ou sob `public` ou `tables`. Cada tabela contém um array de objetos com os nomes das colunas. Os dois formatos podem usar gzip. Não é necessário descompactar no disco.
- Limite de 128 MiB na entrada e após descompressão, 4 MiB por linha de SQL e 100 mil linhas de catálogo retidas na exportação. O leitor carrega o arquivo em memória. IDs precisam ter até 80 caracteres alfanuméricos, hífen ou sublinhado. Limite de 120 caracteres por nome, 100 cargos, 100 postos por cargo, 200 tipos e 500 dias. A ferramenta recusa horários com segundos diferentes de zero para evitar perda silenciosa de precisão.
- A tela de recuperação aceita até 2.500 postos no conjunto e arquivo de catálogo de até 1 MiB. O destino do piloto individual é `jardim-presidente`. O importador confere também o nome da comum.
- Em caso de falha, confira a presença das seis tabelas de estrutura, as chaves de vínculo e os campos obrigatórios. Não restaure o backup em produção para executar esse procedimento.

## Testes

```powershell
node --test tests/dyadInventory.test.mjs
```

Os testes usam dados fictícios e verificam também recusa de arquivos truncados, isolamento de comuns de mesmo nome, preservação do estado inativo e proteção contra sobrescrita.
