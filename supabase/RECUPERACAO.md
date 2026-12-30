# Recuperação do banco

## Ensaio local

Com Node 24 e as dependências instaladas, na raiz do repositório, execute

```sh
node --test supabase/tests/recovery.test.mjs
```

O teste também faz parte de `pnpm test`. Ele cria duas congregações fictícias em memória, exporta o diretório do PGlite, encerra a origem e abre uma nova instância a partir da exportação. Compara todas as linhas das nove tabelas do aplicativo e os identificadores simulados de Auth. Verifica a separação entre congregações, equipes e graus, a recusa de acessos indevidos e a revisão mensal com registro de autoria após uma edição.

A exportação é descartada ao fim do processo. O ensaio não acessa o Supabase, não gera backup do projeto e não valida Auth real, a API ou a restauração pelo provedor.

## Antes de decidir pela reativação

1. Mantenha o projeto pausado. Confirme com o responsável o ambiente de destino, o estado atual, os prazos e as opções de recuperação disponíveis. Trate a reativação e a concessão de acesso a um conector como decisões independentes.
2. Levante a data e a abrangência da última cópia disponível. Confira separadamente banco, contas, configurações e arquivos usados pelo aplicativo. Registre lacunas, perda de dados tolerável e prazo de recuperação. Mantenha cópias e credenciais fora do repositório.
3. Defina um destino isolado, com acesso restrito, sem convites, envios ou integrações externas. Se uma etapa exigir reativação ou permissões adicionais, registre a pendência e aguarde autorização específica.

## Verificação em ambiente autorizado

1. Antes de qualquer alteração de esquema, execute [o diagnóstico](diagnostico.sql) em leitura e siga [os critérios de homologação](README.md). Registre a versão, os totais por tabela e as divergências sem expor cadastros. Preserve uma cópia íntegra do estado anterior.
2. Restaure a cópia no destino isolado pelo método confirmado para seu formato. Repita o diagnóstico. Compare totais, vínculos com Auth, chaves, políticas, privilégios, gatilhos e histórico com a origem do mesmo ponto no tempo.
3. Na homologação, valide com contas de teste a entrada pela API, as recusas de acesso entre equipes e congregações, os dois graus, a edição de uma restrição e sua autoria. Confira os acessos legados se houver. Registre o tempo da restauração e as diferenças encontradas.
4. Se faltar cobertura da cópia, houver divergência inesperada ou falhar o isolamento, interrompa a mudança e preserve a origem. A [reversão da migração](rollback/20261229000100_ccb_etapa1.sql) arquiva as tabelas e mantém fechados os acessos legados. Ela não recupera o banco anterior. Não reaplique o SQL histórico ou a migração para tentar recuperar dados.
