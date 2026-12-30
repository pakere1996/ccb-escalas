# Simulação local de fevereiro de 2027

Use Node.js 24, Python 3 e os três conferidores em `$CODEX_HOME/skills`. Quando a variável está ausente, a ferramenta procura em `~/.codex/skills`.

Na raiz do repositório, use os caminhos de dois JSONs privados já disponíveis fora do repositório.

```powershell
node tools/homologacao/fevereiro.mjs --base $caminhoBase --rotations $caminhoRegras
```

Para evitar arquivos intermediários, execute `node tools/homologacao/fevereiro.mjs` sem argumentos e envie pela entrada padrão um único objeto JSON em UTF-8 com as propriedades `base` e `rotations`. Os valores devem ser os objetos contidos em `base.json` e `rotations-v1.json`. Evite colocar o conteúdo desses documentos no histórico do terminal.

A simulação usa o histórico de janeiro e as regras de rodízio de cada equipe, sem transportar ausências ou confirmações pontuais. O calendário de referência contém os cultos habituais, a R.J.M., o ensaio e a reunião dos encarregados, esta última somente para Som e Porteiros. Não há leitura de planilhas, acesso à rede, alteração de rascunhos ou publicação.

## Interpretação

| Campo | O que conta |
| --- | --- |
| `servicos` | Linhas do calendário. Ensaio seguido de culto forma um bloco. |
| `designacoes`, `vagas` | Postos explícitos preenchidos e em aberto. A reserva mensal fica fora da conta. |
| `divergenciasAgenda` | Eventos ausentes ou excedentes em comparação à agenda de referência. A comparação considera data, horário e serviço. |
| `alertasApp` | Avisos do gerador do aplicativo. |
| `erros`, `alertas` | Inconsistências e avisos retornados pelo conferidor da equipe. |
| `pendencias` | Pendências da Porta ou lacunas dos Porteiros. O conferidor do Som não informa esse campo e o total fica em zero quando ele conclui a execução. |

O código de saída 2 indica conferência incompleta. Os campos sem resultado ficam em `null`. O código 1 indica erro, vaga ou divergência de agenda. O código 0 ainda pode incluir alertas e pendências.

Acrescente `--assuntos` em qualquer modo para incluir `assuntos` por equipe, com as contagens de `alertas`, `pendencias` e `alertasApp` agrupadas por temas predefinidos. Mensagens sem correspondência entram em `outros`. O texto de origem é descartado.

O resultado se limita aos dados fornecidos. A ferramenta não verifica os avisos locais, ausências de fevereiro, alterações posteriores à extração de janeiro, perfis personalizados ou a agenda efetiva da congregação. O histórico de ensaio da Porta exige identificação explícita da titular. A chegada antecipada dos Porteiros e a ausência de bloqueios de fevereiro continuam sem confirmação. Uma simulação concluída não aprova a escala.

Em uma sessão de verificação do aplicativo coletivo, `homologarColetivo(previews,undefined,true)` também aceita um objeto indexado pela equipe, com `{ctx,plan}` de `collectiveInput` e `propose`. Use a referência de janeiro da própria equipe e a prévia de fevereiro. As contagens ficam nulas se os documentos forem ausentes, de outra equipe ou competência. Nomes e relatórios completos ficam em memória. A função não persiste a prévia nem solicita publicação.

Execute `node --test tests/homologacao.test.mjs` para os testes fictícios. Organistas participa exclusivamente de um cenário de teste, sem inferência de nomes ou habilitações.
