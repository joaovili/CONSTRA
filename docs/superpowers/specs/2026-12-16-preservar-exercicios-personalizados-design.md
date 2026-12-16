# Preservar exercícios personalizados na migração — Design

**Status:** aprovada e implementada
**Data:** 2026-12-16
**Repositório:** CONSTRA

## Intenção

Corrigir a migração de biblioteca em `src/lib/maintenance.ts`, que hoje apaga todos os exercícios sem `source: 'ascend'`. Exercícios personalizados, assim como exercícios legados sem proveniência explícita, devem continuar disponíveis e manter seus vínculos com rotinas e histórico.

## Por que agora

A migração atual foi introduzida quando o catálogo Ascend passou a ser empacotado no app. O filtro `source !== 'ascend'` inclui registros personalizados criados pela tela da biblioteca. Como rotinas e sessões guardam `exerciseId`, apagar o registro sem remapear todas as referências deixa o nome do exercício perdido. A tela de sessão mantém as séries, mas apresenta “Exercício removido”.

As sementes antigas eram marcadas `builtin: true`; exercícios criados pelo usuário não recebem essa marca. Portanto, registros sem `source: 'ascend'` não podem ser tratados automaticamente como lixo de migração.

## Objetivos

- Preservar exercícios personalizados e quaisquer registros cuja origem não possa ser identificada com segurança.
- Remover uma semente legada `builtin: true` somente quando houver exatamente um exercício Ascend equivalente pela chave estrita de correspondência.
- Antes de remover uma semente elegível, remapear todas as referências ao exercício Ascend correspondente:
  - `routines.items[].exerciseId`;
  - `sessions.routineItems[].exerciseId`;
  - `sessions.sets[].exerciseId`.
- Executar atualização das referências, remoção das sementes e gravação do marcador da migração de modo atômico e idempotente.
- Não permitir que marcadores antigos da migração destrutiva impeçam a execução da correção.

## Não objetivos

- Recuperar exercícios que já foram apagados por uma versão anterior. A exportação CSV existente cobre fichas, não o histórico completo; não é fonte suficiente para reconstrução geral.
- Alterar o formato de backup, o cadastro de exercícios ou os tipos de origem para adicionar `source: 'user'`.
- Fazer correspondência aproximada, tradução automática ou deduplicação sem prova inequívoca.
- Alterar o comportamento geral de inicialização, bloquear a renderização enquanto o reparo roda ou redesenhar a interface de exercícios órfãos.
- Reescrever a migração `repair-v2` de deduplicação, exceto onde ela interagir diretamente com a nova migração.

## Abordagens consideradas

1. **Desativar toda remoção de exercícios não Ascend.** É a opção mais simples e segura contra perda de dados, mas deixa todas as sementes legadas duplicadas na biblioteca.
2. **Remapear e remover somente sementes identificadas com segurança.** Uma linha só é removida se `builtin === true` e existir exatamente um exercício Ascend com a mesma chave normalizada de nome, grupo muscular e equipamento. Todas as demais linhas — personalizadas, sem marca, sem correspondência ou com correspondência ambígua — são preservadas. Esta é a abordagem escolhida: evita perda de dados sem manter duplicatas que possam ser associadas com certeza.
3. **Adicionar proveniência explícita para usuários e refazer a migração de dados.** Poderia melhorar a classificação futura, mas exige mudança de modelo e não resolve a classificação de registros históricos ambíguos por si só. É maior que o necessário para corrigir o defeito atual.

## Comportamento escolhido

Depois que `bootstrapLibrary()` terminar com sucesso, a migração de reparo deve:

1. Consultar a biblioteca local Ascend e construir a chave de correspondência estrita: nome normalizado (minúsculas, sem acentos e espaços normalizados), grupo muscular e equipamento.
2. Considerar para remoção apenas exercícios legados com `builtin === true` e `source !== 'ascend'` para os quais essa chave encontre exatamente um registro Ascend.
3. Construir um mapa do ID legado para o ID Ascend. Se não houver correspondência ou houver mais de uma, manter o exercício legado e todas as suas referências sem alteração.
4. Aplicar o mapa em rotinas, snapshots de sessão e séries; não alterar ordem, metas, notas, cargas, repetições ou quaisquer outros campos.
5. Remover apenas as sementes legadas efetivamente remapeadas e gravar um marcador versionado próprio para esta migração, tudo na mesma transação.
6. Se a operação falhar, deixar dados e marcador sem alterações pela atomicidade da transação. Uma inicialização posterior deve poder tentar novamente.

O novo marcador não deve depender de `base-ascend-purge` nem de `repair-v2`: ambos podem já existir em instalações afetadas. O código antigo que apaga indiscriminadamente qualquer registro não Ascend deve deixar de executar. A migração corrigida deve ter sua própria chave de versão e rodar antes de qualquer saída antecipada baseada em `repair-v2`.

## Restrições e invariantes

- A aplicação chama `bootstrapLibrary().then(repairData)`; o reparo que depende do catálogo não pode rodar antes do bootstrap bem-sucedido.
- O IndexedDB é gerido por Dexie; as tabelas relevantes são `exercises`, `routines`, `sessions` e `meta`.
- `source: 'ascend'` identifica registros do catálogo; os exercícios de usuário são criados sem `source` e sem `builtin`.
- `routineItems` é um snapshot histórico e precisa ser remapeado em conjunto com `sets`; não basta atualizar a rotina atual ou as séries.
- O marcador antigo não demonstra que o novo comportamento foi executado; não pode servir como prova de conclusão.
- Nunca apagar registros ambíguos para “limpar” duplicatas.
- O executor previsto para o plano é DeepSeek V4.1 Flash; o plano deve explicitar interfaces, arquivos, comandos de verificação e critérios de aceite sem depender de contexto oral.

## Critérios de aceite

- Um exercício personalizado sem `builtin`/`source`, usado por uma rotina e por uma sessão, permanece com o mesmo ID e nome após a migração; as referências continuam válidas.
- Um registro não Ascend sem proveniência conhecida permanece intacto, mesmo se tiver nome semelhante a um exercício Ascend.
- Uma semente `builtin: true` com exatamente uma correspondência Ascend é removida somente depois que os IDs de rotina, snapshot e séries apontam para o ID Ascend.
- Uma semente sem correspondência ou com mais de uma correspondência continua armazenada, com referências intactas.
- A estrutura das rotinas/sessões e os dados de séries não relacionados ao ID do exercício não mudam.
- A migração é segura em instalações que já tenham `base-ascend-purge` ou `repair-v2`, e uma segunda execução não altera dados novamente.
- Uma falha dentro da transação não deixa referências parcialmente remapeadas nem marca a migração como concluída.

## Pendências para aprovação

A chave estrita proposta (nome normalizado + grupo muscular + equipamento, com exatamente um resultado) prioriza preservar dados em vez de maximizar a remoção de sementes antigas. Correspondências semânticas ou por aliases ficam fora desta correção para evitar associação errada de histórico.
