# Cópia local do coletivo e ensaio de recuperação

O utilitário trabalha com as 13 tabelas das três primeiras migrações do coletivo, inclusive histórico, configurações, publicações e trocas. A cópia contém dados pessoais de **todas as congregações** desse banco. Exige autorização para o conjunto inteiro. Use uma máquina controlada e uma pasta privada com permissões restritas, fora de repositórios e de pastas sincronizadas. Guarde a frase separada do arquivo em um gerenciador de senhas. A perda dela impede a recuperação.

O fluxo não inclui o legado Dyad, planilhas, arquivos do Storage, segredos da infraestrutura ou contas do Auth. O campo `ccb_people.user_id` fica nulo na cópia. Dados livres do aplicativo entram como foram registrados. Nunca cadastre senhas nesses campos. Não há restauração em um ambiente conectado. A reativação futura exige um procedimento independente para conferir as identidades e os privilégios antes de vincular contas.

## Preparar

- Use Node com as dependências do repositório, incluindo PGlite. Trabalhe na raiz do projeto e preserve a versão do código e das migrações correspondente ao arquivo.
- Para criar uma cópia, disponibilize `psql` no PATH e configure o serviço libpq em `PGSERVICE`. Use o endpoint PostgreSQL de sessão com certificado válido para o nome do host. Configure `PGSERVICEFILE`, `PGSSLROOTCERT` e `PGPASSFILE` com os caminhos locais protegidos necessários. Mantenha credenciais fora da linha de comando e do arquivo de serviço. Não use links públicos, chaves de API ou uma conta de integrante.
- A conexão exige leitura integral das 13 tabelas, incluindo o esquema privado. A ferramenta verifica as colunas e interrompe se RLS estiver filtrando o papel. Use uma conexão operacional já autorizada. Preserve as políticas e os privilégios da aplicação.
- Escolha uma frase aleatória forte em uma única linha de 20 a 1.024 bytes UTF-8. O programa a recebe pela entrada padrão. No PowerShell 7, digite-a no prompt mascarado em terminal privado, fora de sessões com transcrição ou depuração.

## Criar e conferir

Substitua o nome do serviço e o caminho do arquivo. A pasta deve existir e o arquivo precisa ser novo.

```powershell
& {
  $OutputEncoding = [Text.UTF8Encoding]::new($false)
  $env:PGSERVICE = 'coletivo_leitura'
  $frase = Read-Host 'Frase da cópia' -MaskInput
  try {
    $frase | node tools/backup/ccb.mjs criar 'C:\Privado\coletivo-01.ccb'
    if ($LASTEXITCODE -ne 0) { throw 'Cópia não concluída' }
  } finally { Remove-Variable -Name frase }
}
```

A consulta usa `REPEATABLE READ READ ONLY` com `ROLLBACK`. O processo recebe o JSON em memória, cifra com AES-256-GCM e deriva a chave via scrypt (N = 131072, r = 8, p = 1), com salt e nonce aleatórios a cada execução. O limite é 32 MiB de JSON. O programa faz um ensaio completo antes da gravação e recusa sobrescrever arquivos.

## Ensaiar novamente sem conexão

```powershell
& {
  $OutputEncoding = [Text.UTF8Encoding]::new($false)
  $frase = Read-Host 'Frase da cópia' -MaskInput
  try {
    $frase | node tools/backup/ccb.mjs ensaiar 'C:\Privado\coletivo-01.ccb'
    if ($LASTEXITCODE -ne 0) { throw 'Ensaio não concluído' }
  } finally { Remove-Variable -Name frase }
}
```

A recuperação autentica o arquivo, cria um PostgreSQL PGlite descartável em memória, executa as migrações locais e importa os registros. Apenas nessa instância, suspende os gatilhos da aplicação durante a carga para preservar histórico e datas. Mantém restrições, chaves e unicidade. Depois compara os registros de todas as tabelas com a cópia. O resultado mostra apenas os totais. Confira o código de saída zero e se a contagem faz sentido para o ambiente. Uma base vazia também pode ser coerente.

Em caso de falha, preserve as cópias anteriores. Confira a versão, o arquivo e a frase. Na criação, verifique também serviço, certificado, permissões e tamanho. Evite imprimir o conteúdo do arquivo ou os parâmetros de conexão para diagnosticar. O teste local `node --test tests/backup.test.mjs` usa registros fictícios e dispensa PostgreSQL externo. O ensaio cobre o conteúdo lógico e as restrições do esquema. A conexão TLS com o servidor e a operação do Auth exigem verificações separadas.
