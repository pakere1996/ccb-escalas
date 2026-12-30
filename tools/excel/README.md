# Prévia das designações do Excel

O extrator local abre um XLSX em leitura, usa somente a aba indicada e devolve uma prévia JSON em UTF-8 na saída padrão. Não recalcula fórmulas, salva o original, publica a escala ou envia dados pela rede. Ele não substitui a conferência de cobertura, disponibilidade e rodízios.

## Uso

Na raiz do repositório, em um ambiente Python 3.10 ou mais recente com as dependências de `tools/excel/requirements.txt`, use por exemplo os comandos abaixo. O caminho é fictício. Informe a equipe (`som`, `porta` ou `porteiros`), a competência e o nome exato da aba visível.

```powershell
python -B -X utf8 tools/excel/extrair.py --arquivo 'C:\Exemplos\escala.xlsx' --equipe som --mes 2027-01 --aba 'janeiro 27'
```

Confira a prévia em ambiente privado. Se precisar de um arquivo para o importador, direcione a saída para um **novo** JSON local protegido fora do Drive e do repositório. No PowerShell 7.4 ou superior, acrescente ao comando `> "$env:TEMP\previa-$(New-Guid).json"`. O JSON contém nomes de escala. Não o compartilhe em grupos nem encaminhe o Excel completo.

## Antes de usar o resultado

1. Confira a competência, o cabeçalho e os quantitativos na última versão aprovada. A versão no JSON identifica a aba e o conteúdo da prévia. Uma alteração fora dessa área não muda o identificador.
2. Revise todos os avisos e os nomes. O extrator conserva a grafia e não escolhe entre homônimos. Campos de texto livre devem ficar fora das células de designação. Se uma célula contiver anotações pessoais, não importe a prévia.
3. Uma linha oculta ou uma fórmula sem resultado salvo pode representar uma omissão. A saída pode ser parcial mesmo sem avisos. Sem designações legíveis ou com cabeçalho incompatível, o comando falha em vez de gerar referência vazia.
4. Os horários são locais. A tarde começa às 12h e a noite às 18h. Em designações, `all` indica um turno desconhecido ou um bloco combinado. A Reunião de Jovens e Menores (R.J.M.) ocorre aos domingos às 10h em Goiânia e recebe o turno da manhã. Respeite exceções explícitas em linha própria. A coluna de horário do culto da noite não determina o horário da reunião.

## Modelos suportados

- **Som**. Data em C ou B, serviço em E, início em F, oficial em G e R.J.M. em H. Somente as designações com data entram. O bloco de ensaio e culto vale uma designação oficial. A reserva mensal de extras não gera registro.
- **Irmãs da Porta**. Data em B, serviço em D, início em E, principal em F, lateral em G e H e R.J.M. em I. Em bloco combinado, importar o culto e conferir separadamente quem atende ao ensaio. As colunas internas da matriz ficam fora do resultado.
- **Porteiros**. Apenas o quadro regular F:G, H:I e J:K com datas nas linhas 6, 14, 22, 30 e 38. As semanas podem incluir dias de outra competência. Conferir separadamente horários, reuniões, dupla mensal, reforços, chegada antecipada e extras. Os quadros à direita ficam fora da prévia.

Os cabeçalhos das duas primeiras equipes são procurados nas primeiras 12 linhas. A leitura termina antes dos resumos reconhecidos ou na linha 64. Revise layouts divergentes antes de usar a prévia.

## Testes

```powershell
python -B -X utf8 -m unittest discover -s tools/excel -v
```

A suíte usa exclusivamente planilhas fictícias em memória e não depende de acesso ao Drive.
