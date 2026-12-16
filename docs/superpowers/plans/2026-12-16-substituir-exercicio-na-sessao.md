# Substituir exercício durante o treino — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir que o usuário substituta um exercício planejado durante uma sessão de treino aberta, preservando séries feitas, movendo pendentes/metas restantes para o substituto e mantendo a rotina original intacta.

**Architecture:** A lógica de elegibilidade e transformação dos dados fica em um módulo puro `src/lib/sessionSubstitution.ts`, testado com Vitest. A tela `src/pages/Session.tsx` apenas deriva os candidatos e ações desse módulo e persiste o patch de `sets`/`routineItems` em uma única chamada `db.sessions.update`.

**Tech Stack:** React 19, TypeScript 6, Vite 8, Dexie 4, Vitest 4.1.12 (infraestrutura já presente no working tree atual).

**Spec:** `docs/superpowers/specs/2026-12-16-substituir-exercicio-na-sessao-design.md`

## Global Constraints

- Substituição vale apenas para a sessão atual; nunca alterar `db.routines` nem outros campos de `db.sessions`.
- Só permitir substituição em sessão aberta (`finishedAt` ausente).
- Origem X deve existir em `session.routineItems` e ter séries planejadas restantes (`targetSets > doneSets`).
- Destino Y não pode ser igual a X nem já existir na sessão (em `routineItems` ou `sets`).
- Exercícios avulsos (apenas em `sets`) não são origens elegíveis.
- `done === true` define série feita, de qualquer `SetKind`; `D` é a quantidade de séries feitas de X e `P` a de séries pendentes (`done === false`) de X.
- Se `D === 0`: Y substitui X na mesma posição de `routineItems`, herdando `targetSets`, `targetReps` e `note`; todas as séries de X viram de Y, renumeradas `1..P`; X some da sessão.
- Se `D > 0`: X permanece na posição original com `targetSets = D`; Y entra imediatamente depois, com `targetSets = Math.max(targetSetsOriginal - D, P)`, herdando `targetReps` e `note`; séries feitas ficam em X renumeradas `1..D`; pendentes viram de Y renumeradas `1..P`.
- Preservar todos os demais campos das séries (`id`, `weight`, `reps`, `kind`, `done`, `createdAt`) e não alterar séries/itens de outros exercícios.
- Duplicatas de X em `routineItems` devem ser consolidadas na primeira ocorrência, sem deixar X na sessão.
- A escrita em `session` é uma única atualização atômica com `{ sets, routineItems }`.
- Preservar a infraestrutura Vitest não commitada já existente (`vitest.config.ts`, `src/test/setup.ts`, script `test`) e não tocar nas mudanças não commitadas da tarefa anterior.
- Não fazer commit nem push sem pedido explícito do usuário.

## Review Focus

- X sem séries feitas só tem séries pendentes: todas passam para Y e X some — testes `replaces_exercise_at_same_position_when_no_sets_done` e `replaces_exercise_without_sets_in_same_position` (Task 2).
- X com séries feitas e pendentes: feitas ficam em X, pendentes vão para Y, metas/índices são ajustados — teste `splits_done_and_pending_sets_when_source_has_done_sets` (Task 2).
- Pendentes em quantidade maior que a meta restante: meta de Y usa `P` como piso — teste `uses_pending_count_as_minimum_target_for_substitute` (Task 2).
- Origem duplicada em `routineItems`, incluindo com `D > 0`: X não pode reaparecer e a primeira meta prevalece — teste `consolidates_duplicate_source_items` (Task 2).
- Destino Y já presente apenas em `sets` ou em `routineItems`, origem avulsa, origem concluída, sessão encerrada e auto-substituição: bloquear com segurança — testes de `canSubstituteExercise` (Task 1) e retornos `null` de `substituteExerciseInSession` (Task 2).
- Ações de UI: cada resultado da busca mostra Adicionar e, quando elegível, Substituir; escolher Y abre a lista de origens; escolher X fecha o painel e expande Y — verificação final da Task 3.

## Estrutura de arquivos

- Criar: `src/lib/sessionSubstitution.ts` — lógica pura de elegibilidade, candidatos e transformação de sessão.
- Criar: `src/lib/sessionSubstitution.test.ts` — testes unitários Vitest.
- Modificar: `src/pages/Session.tsx` — ações na busca, escolha de origem e persistência.
- Não alterar: `src/lib/types.ts`, `src/lib/db.ts`, `src/lib/stats.ts`, `src/lib/sessions.ts`, rotina/editor, backup ou migrations.

---

### Task 1: Criar elegibilidade e candidatos de substituição

**Arquivos:**
- Criar: `src/lib/sessionSubstitution.ts`
- Criar: `src/lib/sessionSubstitution.test.ts`

**Interfaces:**
- Consome: tipos `WorkoutSession`, `RoutineItem`, `SetEntry` de `src/lib/types.ts`.
- Produz:
  - `export interface SubstitutionCandidate { exerciseId: string; doneSets: number; targetSets: number }`
  - `export function getSubstitutionCandidates(session: WorkoutSession): SubstitutionCandidate[]`
  - `export function canSubstituteExercise(session: WorkoutSession, targetExerciseId: string): boolean`

- [ ] **Passo 1: Escrever os testes RED de candidatos e elegibilidade**

Em `src/lib/sessionSubstitution.test.ts`, importar `describe`, `expect`, `it` de `vitest`, os tipos de `./types` e os futuros exports de `./sessionSubstitution`. Criar helpers de fixture para montar `WorkoutSession` com `routineItems` e `sets`.

Adicionar estes testes:
- `lists_unique_planned_exercises_with_remaining_sets`: rotina com A (`targetSets: 3`, 2 séries `done: true` + 1 pendente), B (`targetSets: 2`, 2 feitas), A duplicado na `routineItems` e C apenas em `sets` (avulso); esperar exatamente `[ { exerciseId: 'A', doneSets: 2, targetSets: 3 } ]`, uma única vez e na ordem da primeira ocorrência.
- `counts_done_sets_of_any_kind`: A com série `done: true` de tipo `warmup` e outra `normal` (`targetSets: 3`); esperar `doneSets: 2` e candidato presente.
- `returns_empty_candidates_when_all_planned_exercises_are_done`: A com `targetSets: 2` e 2 feitas; esperar `[]`.
- `allows_substitution_only_when_open_target_is_new_and_source_can_remain`: testar `canSubstituteExercise` retorna `true` para sessão aberta com A elegível e alvo novo; `false` para sessão com `finishedAt` definido; `false` para alvo já em `routineItems`; `false` para alvo presente apenas nos `sets`; `false` quando não há candidato elegível.

- [ ] **Passo 2: Rodar os testes e confirmar RED**

Run: `npm test -- src/lib/sessionSubstitution.test.ts`
Expected: FAIL de importação/módulo porque `src/lib/sessionSubstitution.ts` ainda não existe. Se falhar por configuração do Vitest, corrigir a infraestrutura antes de continuar.

- [ ] **Passo 3: Implementar os tipos e helpers de Task 1**

Criar `src/lib/sessionSubstitution.ts`. `getSubstitutionCandidates` percorre `session.routineItems ?? []` mantendo um `Set` de IDs visitados, usa o primeiro `RoutineItem` de cada `exerciseId` como referência, conta séries do ID com `done === true` em `session.sets` e só inclui o candidato quando `doneSets < item.targetSets`.

`canSubstituteExercise(session, targetExerciseId)` retorna `false` se `session.finishedAt` for truthy, se `targetExerciseId` já estiver em `session.routineItems` ou `session.sets`, ou se `getSubstitutionCandidates(session)` estiver vazio; caso contrário retorna `true`.

- [ ] **Passo 4: Rodar os testes e confirmar GREEN**

Run: `npm test -- src/lib/sessionSubstitution.test.ts`
Expected: todos os testes da Task 1 passam.

---

### Task 2: Implementar a transformação pura da sessão

**Arquivos:**
- Modificar: `src/lib/sessionSubstitution.ts`
- Modificar: `src/lib/sessionSubstitution.test.ts`

**Interfaces:**
- Consome: `getSubstitutionCandidates` e helpers da Task 1; `WorkoutSession`, `RoutineItem`, `SetEntry`.
- Produz:
  - `export interface SessionSubstitutionPatch { routineItems: RoutineItem[]; sets: SetEntry[] }`
  - `export function substituteExerciseInSession(session: WorkoutSession, fromExerciseId: string, toExerciseId: string): SessionSubstitutionPatch | null`

- [ ] **Passo 1: Escrever os testes RED da transformação**

Adicionar em `src/lib/sessionSubstitution.test.ts`:
- `replaces_exercise_at_same_position_when_no_sets_done`: rotina `[A, X, B]`, `X` com `targetSets: 4`, `targetReps: '8-12'`, `note: 'pesado'` e duas séries pendentes com pesos/reps/tipos distintos; substituto Y; esperar `routineItems` `[A, Y com mesma meta/nota, B]`, séries de X agora com `exerciseId: Y`, `setIndex: 1,2`, demais campos preservados, e nenhum item/série de X.
- `replaces_exercise_without_sets_in_same_position`: X sem séries; esperar Y na mesma posição com meta/nota iguais e `sets` inalterados.
- `splits_done_and_pending_sets_when_source_has_done_sets`: X com `targetSets: 4`, 2 feitas (incluindo um `warmup`) e 2 pendentes, intercaladas com séries de outro exercício; esperar X em `routineItems` com `targetSets: 2`, Y imediatamente depois com `targetSets: 2`, feitas em X com índices `1,2`, pendentes em Y com índices `1,2`, e séries de outros exercícios intactas.
- `uses_pending_count_as_minimum_target_for_substitute`: X com `targetSets: 3`, `D = 2`, `P = 3`; esperar `targetSets` de Y igual a `3` (`max(3-2, 3)`).
- `consolidates_duplicate_source_items`: `routineItems` com X na posição 0 e X duplicado na posição 2; testar tanto `D === 0` (substituir na posição 0 por Y e remover duplicata) quanto `D > 0` (manter X na posição 0, inserir Y logo após e remover a duplicata).
- `returns_null_for_ineligible_substitutions`: quatro asserções separadas para origem que não está em `routineItems`, `from === to`, destino já presente em `routineItems` ou `sets`, e X com `D >= targetSets`.

- [ ] **Passo 2: Rodar os testes e confirmar RED**

Run: `npm test -- src/lib/sessionSubstitution.test.ts`
Expected: os novos testes falham porque `substituteExerciseInSession` ainda não existe; os testes da Task 1 continuam passando.

- [ ] **Passo 3: Implementar `substituteExerciseInSession`**

Em `src/lib/sessionSubstitution.ts`, implementar a função pura com os guardas de retorno `null` e as duas ramificações descritas nas Global Constraints:
- usar a primeira entrada de X em `routineItems` como base;
- remover todas as entradas duplicadas de X;
- quando `D === 0`, trocar X por Y na posição original e mapear todas as séries de X para Y renumerando `1..P`;
- quando `D > 0`, ajustar o item de X para `targetSets = D`, inserir Y logo após com `targetSets = Math.max(targetSetsOriginal - D, P)`, manter séries feitas em X renumeradas `1..D` e mover pendentes para Y renumeradas `1..P`;
- preservar todos os outros itens, séries e campos por espalhamento (`...item`/`...set`); não mutar o objeto `session` recebido.

- [ ] **Passo 4: Rodar os testes e confirmar GREEN**

Run: `npm test -- src/lib/sessionSubstitution.test.ts`
Expected: todos os testes de Task 1 e Task 2 passam.

---

### Task 3: Integrar o fluxo na tela de sessão

**Arquivos:**
- Modificar: `src/pages/Session.tsx`

**Interfaces:**
- Consome: `getSubstitutionCandidates`, `canSubstituteExercise` e `substituteExerciseInSession` de `../lib/sessionSubstitution`.
- Produz: ações de busca `Adicionar`/`Substituir`, seletor de exercício de origem e persistência de `db.sessions.update(session.id, patch)`.

- [ ] **Passo 1: Integrar estado, handlers e ações de busca**

Em `src/pages/Session.tsx`:
- Importar os três helpers de `../lib/sessionSubstitution`.
- Adicionar estado `substituteForId: string | null`; calcular `substitutionCandidates = getSubstitutionCandidates(session)` e o exercício substituto a partir de `exById`.
- Fazer `addExerciseToSession` também limpar `substituteForId` e a busca.
- Criar `closeAddPanel()` que fecha o painel e limpa `q`/`substituteForId`.
- Criar `async function substituteExercise(fromExerciseId: string)`: se houver `substituteForId`, chamar `substituteExerciseInSession(session, fromExerciseId, substituteForId)`; se retornar `null`, mostrar `notice` e não escrever; senão aguardar `db.sessions.update(session.id, patch)`, expandir o card de Y em `collapsed`, fechar o painel e limpar busca/`substituteForId`.
- Trocar o rótulo do botão inferior para **“Adicionar ou substituir exercício”** e usar `closeAddPanel` nos botões de fechar.

- [ ] **Passo 2: Renderizar os dois modos do painel**

No painel aberto:
- Quando `substituteForId` estiver definido, renderizar a etapa de origem com título “Substituir qual exercício por {nome de Y}?”, a lista de `substitutionCandidates` (nome + `doneSets/targetSets feitas`), botões que chamam `substituteExercise(candidate.exerciseId)`, mensagem de vazio quando não houver candidatos, e ações de voltar para a busca (`setSubstituteForId(null)`) e fechar (`closeAddPanel`).
- Caso contrário, manter o input de busca e a lista `filteredExercises`, mas trocar cada resultado por um card/linha com o nome e os botões:
  - **Adicionar** chamando o fluxo existente `addExerciseToSession(e.id)`;
  - **Substituir** apenas quando `canSubstituteExercise(session, e.id)` for `true`, chamando `setSubstituteForId(e.id)`.
- Manter `aria-label`/texto acessível nos botões novos e não alterar o fluxo atual de adicionar exercício avulso.

- [ ] **Passo 3: Conferir estado e rodar as verificações em sequência**

Run: `git status --short && git diff --check`
Expected: somente `src/lib/sessionSubstitution.ts`, `src/lib/sessionSubstitution.test.ts` e `src/pages/Session.tsx` (além das mudanças não commitadas preexistentes) aparecem; sem erros de whitespace. Sem commit/push.

Run: `pgrep -fl "tsc|vite|eslint|next"`
Expected: nenhuma checagem pesada concorrente; se houver, aguardar antes de continuar.

Run, na ordem e sem paralelizar:
1. `npm test`
2. `npm run lint`
3. `npm run build`

Expected: todos os testes passam (incluindo os novos de `sessionSubstitution`), lint sem novos erros (avisos preexistentes devem ser reportados separadamente) e build termina com sucesso.

## Execução pelo DeepSeek V4.1 Flash

Seguir uma task por vez, escrever os testes antes da implementação correspondente e confirmar o RED pelo motivo esperado. Não implementar UI antes de os helpers puros estarem verdes. Manter a especificação como autoridade em caso de conflito com o plano. Não commitar nem fazer push.
