# Recuperação do banco

## Ensaio local

Com Node 24 e as dependências instaladas, na raiz do repositório, execute

```sh
node --test supabase/tests/recovery.test.mjs
```

Os dois ensaios integram `pnpm test`. Cada um cria dados fictícios em duas congregações, exporta o diretório de dados do PGlite, encerra a origem e reabre a cópia em uma instância nova.

- O cenário da base compara todas as linhas das nove tabelas públicas e as identidades simuladas de Auth. Verifica o isolamento entre congregações, equipes e graus, a recusa de acessos indevidos e o registro de autoria após uma edição.
- O cenário integrado compara também configurações, publicações, designações e trocas nas quatro tabelas privadas. Depois da restauração, confere uma ficha administrativa, bloqueia acesso de outra comum, aceita uma troca pendente de Organistas e verifica o bloqueio de uma reversão incompatível.
- O último passo ensaia a retirada da instalação completa. Compara as 13 tabelas arquivadas, as contas preservadas e a revogação de acesso. Confirma que repetir o arquivamento não sobrescreve o histórico.

A exportação é descartada ao fim do processo. O ensaio não acessa o Supabase, não gera backup do projeto e não valida Auth real, a API ou a restauração pelo provedor.

## Antes de decidir pela reativação

1. Mantenha o projeto pausado. Confirme com o responsável o ambiente de destino, o estado atual, os prazos e as opções de recuperação disponíveis. Trate a reativação e a concessão de acesso a um conector como decisões independentes.
2. Levante a data e a abrangência da última cópia disponível. Confira separadamente banco, contas, configurações e arquivos usados pelo aplicativo. Registre lacunas, perda de dados tolerável e prazo de recuperação. Mantenha cópias e credenciais fora do repositório.
3. Defina um destino isolado, com acesso restrito, sem convites, envios ou integrações externas. Se uma etapa exigir reativação ou permissões adicionais, registre a pendência e aguarde autorização específica.

## Verificação em ambiente autorizado

1. Antes de qualquer alteração de esquema, execute [o diagnóstico](diagnostico.sql) em leitura e siga [os critérios de homologação](README.md). Registre a versão, os totais por tabela e as divergências sem expor cadastros. Preserve uma cópia íntegra do estado anterior.
2. Restaure a cópia no destino isolado pelo método confirmado para seu formato. Repita o diagnóstico. Compare totais, vínculos com Auth, chaves, políticas, privilégios, gatilhos e histórico com a origem do mesmo ponto no tempo.
3. Na homologação, valide com contas de teste a entrada pela API, as recusas de acesso entre equipes e congregações, os dois graus, a edição de uma restrição e sua autoria. Confira os acessos legados se houver. Registre o tempo da restauração e as diferenças encontradas.
4. Em uma instalação com integração, confira os dados das 13 tabelas e as quatro funções públicas com a mesma versão de código. Confirme que uma conta inativa perdeu o acesso, que o catálogo respeita as equipes e que as duas partes de uma troca continuam habilitadas. Teste a recusa de revisão desatualizada.
5. Se faltar cobertura da cópia, houver divergência inesperada ou falhar o isolamento, interrompa a mudança e preserve a origem. Consulte as [alternativas de reversão](README.md#reversão-ensaiada). Arquivar os dados retira o aplicativo de serviço. A restauração requer a cópia verificada e a reconciliação das permissões e do histórico de migrações.
