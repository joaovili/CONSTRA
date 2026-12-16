# Substituir exercício durante o treino — Design

**Status:** aprovada e implementada
**Data:** 2026-12-16
**Repositório:** CONSTRA

## Intenção

Permitir que, durante um treino em andamento, o usuário use o mesmo fluxo de busca de “Adicionar exercício na sessão” para **substituir** um exercício planejado naquele treino por outro da biblioteca, sem sair da sessão e sem alterar a rotina original.

O caso principal é a máquina do exercício X estar ocupada. O usuário quer escolher Y, substituir X naquele treino e continuar registrando séries em Y.

## Por que agora

A sessão congela uma cópia da rotina (`session.routineItems`) no início do treino. Hoje a interface só oferece “Adicionar exercício na sessão”: isso cria um exercício avulso (ou mais uma série em um card existente), mas não troca o exercício planejado X. O usuário fica com X na lista e com a meta/ordem original presa a ele.

## Objetivos

- Transformar o fluxo de adicionar em uma escolha por resultado da busca: **Adicionar** ou **Substituir**.
- Substituir X por Y apenas na sessão atual; a rotina de origem não é alterada.
- Preservar séries já marcadas como feitas de X no histórico de X.
- Transferir séries ainda não feitas e a meta restante de X para Y.
- Quando X não tiver nenhuma série feita, Y assume a posição e a meta de X na sessão.
- Fazer a alteração de `session.sets` e `session.routineItems` em uma única escrita atômica da sessão.
- Manter as estatísticas e o cálculo de PR corretos: séries feitas continuam associadas ao exercício que foi realmente executado.

## Não objetivos

- Alterar a rotina original (`routines`) ao substituir um exercício durante a sessão.
- Criar histórico separado de substituições ou botão de desfazer automático.
- Alterar a biblioteca de exercícios, criação de exercícios, catálogo Ascend ou formato de backup/migração.
- Permitir substituição em treino já concluído (`finishedAt` definido); se necessário, o usuário reabre o treino primeiro.
- Permitir substituir um exercício avulso que não faça parte do snapshot planejado da sessão.
- Redesenhar o restante da tela de sessão.

## Abordagens consideradas

1. **Ações Adicionar e Substituir por resultado na busca existente (escolhida).** Reaproveita o botão e a busca atuais, cria uma escolha explícita por resultado e mantém o fluxo “adicionar” inalterado. Depois de escolher o substituto, o usuário escolhe qual exercício da sessão trocar.
2. **Botão “Substituir” em cada card de exercício.** É mais direto quando se está no card de X, mas adiciona controles em todos os cards e cria um segundo fluxo de busca só para substituição.
3. **Substituir apenas editando a rotina antes do treino.** Não resolve o problema real, que acontece durante a sessão.

A abordagem escolhida é a 1 por corresponder ao pedido do usuário (“o adicionar poderia ser um adicionar ou substituir”) e preservar o comportamento atual de adicionar exercício avulso.

## Comportamento detalhado

### Entrada e busca

- Na tela da sessão, o botão inferior passa a exibir **“Adicionar ou substituir exercício”** e abre o mesmo painel de busca usado hoje.
- Cada resultado da busca oferece **Adicionar** e **Substituir** quando a substituição for elegível para aquele resultado.
- **Adicionar** mantém exatamente o comportamento atual: cria uma série inicial para o exercício e fecha a busca (se o exercício já estiver na sessão, continua adicionando série ao card existente).
- **Substituir** só aparece quando:
  - a sessão está em aberto (`finishedAt` ausente);
  - o resultado escolhido (Y) ainda não está presente na sessão;
  - existe pelo menos um exercício planejado elegível para ser substituído.
- Se a sessão estiver concluída ou Y já estiver na sessão, o resultado mostra apenas **Adicionar**.

### Escolha do exercício de origem

- Ao tocar **Substituir** em Y, abre uma etapa “Substituir qual exercício por {Y}?” listando os exercícios planejados na sessão que ainda têm séries planejadas restantes.
- Um exercício X é elegível se vier de `session.routineItems` e tiver `targetSets` maior que o número de séries já feitas de X.
- Exercícios avulsos (presentes apenas em `session.sets`) não entram na lista de origem.
- A lista mostra nome e progresso de X (ex.: “2/4 feitas”) para deixar claro que séries feitas serão preservadas.
- Selecionar X aplica a substituição imediatamente, fecha a busca e expande o card de Y.
- Se não houver exercício elegível, mostrar uma mensagem informando que não há exercício planejado restante para substituir e permitir voltar/fechar.

### Regra de séries e snapshots

Usar `done === true` para identificar séries feitas (`D` = quantidade de séries feitas de X). Todas as séries feitas de X, de qualquer tipo (`warmup`, `prep`, `normal`, `drop`, `failure`), permanecem em X. Séries com `done === false` de X são consideradas pendentes (`P`).

Se X não tiver nenhuma série feita (`D === 0`):

- Y substitui X na mesma posição de `session.routineItems`, herdando `targetSets`, `targetReps` e `note`.
- Todas as séries de X (que são pendentes) passam para Y, preservando peso, reps, tipo, `done`, `id` e `createdAt`; `setIndex` é renumerado de 1 até a quantidade de séries transferidas, preservando a ordem relativa.
- X deixa de existir na sessão (não permanece em `routineItems` nem em `sets`).
- Se X não tinha séries, Y aparece com a meta copiada e sem séries.

Se X tiver pelo menos uma série feita (`D > 0`):

- X permanece em `session.routineItems`, na posição original, com `targetSets` ajustado para `D`, mantendo `targetReps` e `note`. Suas séries feitas permanecem com X e são renumeradas de 1 até `D`, preservando a ordem relativa e todos os outros campos.
- Y é inserido imediatamente depois de X em `session.routineItems`, herdando `targetReps` e `note`, com `targetSets = max(targetSetsOriginal - D, P)`, onde `P` é a quantidade de séries pendentes transferidas. O `max` evita uma meta menor que a quantidade de séries já criadas para Y.
- As séries pendentes de X passam para Y, preservando peso, reps, tipo, `done: false`, `id` e `createdAt`; `setIndex` é renumerado de 1 até `P`, preservando a ordem relativa.
- Se `P === 0`, Y aparece com a meta restante e sem séries; o usuário adiciona a primeira série depois.
- Se `D >= targetSetsOriginal`, X não é elegível e não aparece na lista de origem.

### Consolidação e escrita

- Como a UI da sessão exibe um card por `exerciseId`, se houver mais de uma entrada de X em `session.routineItems`, a substituição deve consolidar X na primeira ocorrência e remover as entradas duplicadas de X, para que X não continue aparecendo na sessão.
- A atualização de `session.sets` e `session.routineItems` deve ocorrer em uma única operação de escrita da sessão. Demais campos da sessão (`routineId`, `routineName`, `placeId`, `startedAt`, `finishedAt`) não mudam.
- A rotina original em `db.routines` não é alterada.
- Não alterar `createdAt`, `id`, ordem de séries não envolvidas, nem dados de outros exercícios da sessão.

## Restrições e invariantes

- `session.routineItems` é o snapshot congelado da estrutura do treino; a substituição altera somente esse snapshot da sessão atual, nunca a rotina de origem.
- O histórico de estatísticas/PR é derivado de `sets[].exerciseId`; por isso séries feitas de X não podem ser movidas para Y.
- Substituição disponível somente em sessão aberta.
- O substituto Y precisa existir no banco local (`db.exercises`) e não pode ser o próprio X nem um exercício já presente na sessão.
- A interface deve refletir o resultado persistido via `useLiveQuery`; não manter estado local divergente após a escrita.
- A implementação deve preservar os padrões atuais da tela de sessão (botões grandes para toque, busca no painel inferior, textos em pt-BR) e não quebrar o fluxo existente de adicionar exercício.

## Critérios de aceite

- A busca de exercício na sessão mostra **Adicionar** e **Substituir** para resultados elegíveis; **Adicionar** continua criando exercício avulso/série como antes.
- Em sessão aberta, escolher Y → Substituir → X sem nenhuma série feita troca X por Y na mesma posição de `routineItems`, preserva meta e move/renumera séries pendentes de X para Y; X desaparece da sessão.
- Com séries feitas em X, as feitas continuam em X com `targetSets = D` e índices renumerados; as pendentes vão para Y com índices renumerados; Y é inserido logo após X com a meta restante; X continua visível com seu histórico.
- Se X não tinha nenhuma série, Y assume a meta de X e aparece sem séries.
- Exercícios com todas as séries planejadas feitas não aparecem como origem; se não houver nenhum elegível, a etapa de origem mostra a mensagem correspondente.
- Exercícios avulsos não aparecem como origem; Y já presente na sessão não oferece **Substituir**; sessão concluída não oferece **Substituir**.
- A rotina original e os demais exercícios/séries da sessão permanecem inalterados; a escrita de `sets` e `routineItems` é atômica.
- A lista de origem e a ação não alteram o comportamento existente de adicionar exercício, nem o cálculo de PR/histórico de X e Y após a substituição.

## Pendências para aprovação

- A regra de manter séries feitas em X e transferir apenas pendentes/meta restante para Y foi a decisão recomendada e descrita acima; se preferir mover todas as séries para Y, a spec precisa ser ajustada antes do plano.
- A substituição fica restrita a sessões abertas; se quiser permitir em treino concluído, isso deve ser decidido antes do plano.
