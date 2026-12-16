# Preservar exercícios personalizados na migração — Plano de implementação

**Status:** concluído.

> **Para o executor:** REQUIRED SUB-SKILL: use `superpowers:executing-plans` e siga este documento tarefa por tarefa. Executor previsto: DeepSeek V4.1 Flash. Leia a spec vinculada antes de implementar. Não faça commit, push ou altere histórico.

**Goal:** Corrigir a migração de exercícios para preservar registros personalizados/ambíguos e remover somente sementes legadas com uma correspondência Ascend inequívoca, remapeando o histórico.

**Architecture:** Substituir o purge amplo em `repairData` por uma migração Dexie versionada, na mesma transação que atualiza rotinas, snapshots de sessão e séries. Adicionar testes de integração sobre o IndexedDB via Dexie + fake-indexeddb; não exportar helpers de produção nem alterar o schema.

**Tech Stack:** React + TypeScript, Vite 8, Dexie 4, Vitest 4.1.12 e fake-indexeddb 6.2.9. Vitest 4.1.12 aceita Node 20 e Vite 8; a versão atual mais nova exige Node 22, incompatível com o Node 20 do projeto/Dockerfile.

**Spec:** `docs/superpowers/specs/2026-12-16-preservar-exercicios-personalizados-design.md`

## Global Constraints

- Preservar registros não Ascend sem `builtin === true`, incluindo exercícios com nome/grupo/equipamento iguais a um registro Ascend.
- Remover somente exercício `builtin === true` com exatamente um candidato Ascend pela chave normalizada de nome + grupo muscular + equipamento.
- Se houver zero ou mais de um candidato, preservar o exercício legado e todas as suas referências.
- Atualizar `routines.items[].exerciseId`, `sessions.routineItems[].exerciseId` e `sessions.sets[].exerciseId` antes de excluir a linha antiga.
- Usar o marcador `ascend-legacy-exercise-remap-v1`; não depender de `base-ascend-purge` nem de `repair-v2`.
- Manter esquema Dexie, ordem dos itens, metas, notas, séries e todos os campos que não sejam os IDs remapeados.
- Usar versões de teste compatíveis com Node 20 e Vite 8: `vitest@4.1.12` e `fake-indexeddb@6.2.9`.
- Não adicionar correspondência aproximada, regras de tradução, `source: 'user'`, alterações de UI, nem comportamento de recuperação para dados apagados por versões anteriores.
- Respeitar o fluxo do projeto e usar TDD: teste de regressão RED antes da alteração de comportamento, GREEN depois.

## Review Focus

- Exercício sem `builtin`/`source` com chave idêntica à Ascend: preservar ID, linha e referências — `preserves_unmarked_user_exercise_even_when_key_matches_ascend` (Tarefa 1).
- Semente elegível com diferença de caixa, acento ou espaços e apenas um candidato: remapear os três tipos de referência — `remaps_unique_builtin_match_in_routines_snapshots_and_sets` (Tarefa 2).
- Semente sem match ou com múltiplos candidatos: manter linha e IDs — `preserves_builtin_without_match` e `preserves_builtin_with_ambiguous_match` (Tarefa 2).
- Banco com marcadores antigos presentes e marcador novo ausente: ainda executar a migração corrigida — teste de preservação da Tarefa 1, com `base-ascend-purge` e `repair-v2` preexistentes.
- Falha durante a transação: não persistir remapeamentos parciais nem o novo marcador — `rolls_back_references_and_marker_when_migration_fails` (Tarefa 2).

---

## Estrutura de arquivos

- `vitest.config.ts` — configuração isolada do runner; não carrega plugins de build/PWA.
- `src/test/setup.ts` — instala IndexedDB falso antes de importar Dexie nos testes.
- `src/lib/maintenance.test.ts` — testes de integração da migração e isolamento do banco.
- `src/lib/maintenance.ts` — migração versionada e remapeamento atômico.
- `package.json` e `package-lock.json` — dependências dev e script `test`.
- Não alterar `src/lib/db.ts`, `src/lib/types.ts`, `src/main.tsx` ou a interface: a correção cabe no reparo existente, sem schema novo.

### Task 1: Estabelecer testes e impedir o purge de exercícios sem marca de semente

**Arquivos:**
- Criar: `vitest.config.ts`
- Criar: `src/test/setup.ts`
- Criar: `src/lib/maintenance.test.ts`
- Modificar: `package.json`
- Modificar: `package-lock.json`
- Modificar: `src/lib/maintenance.ts`

**Interfaces:**
- Consome: `db` e `repairData()` existentes em `src/lib/db.ts` e `src/lib/maintenance.ts`.
- Produz: comando `npm test` e cobertura automatizada para o comportamento de preservação.

- [ ] **Passo 1: Instalar as dependências de teste compatíveis com Node/Vite do projeto**

Run: `npm install --save-dev --save-exact vitest@4.1.12 fake-indexeddb@6.2.9`
Expected: `package.json` e `package-lock.json` registram as versões exatas, sem alterar dependências de produção.

- [ ] **Passo 2: Configurar Vitest em ambiente Node e fake-indexeddb**

Criar `vitest.config.ts` com `environment: 'node'`, `include: ['src/**/*.test.ts']`, `setupFiles: ['./src/test/setup.ts']` e `restoreMocks: true`. Criar `src/test/setup.ts` importando `fake-indexeddb/auto`. Adicionar `"test": "vitest run"` ao objeto `scripts` de `package.json`, mantendo todos os scripts existentes.

- [ ] **Passo 3: Escrever a regressão RED para preservar um exercício personalizado**

Em `src/lib/maintenance.test.ts`, criar `preserves_unmarked_user_exercise_even_when_key_matches_ascend`: semear um exercício custom sem `builtin`/`source` e um Ascend com a mesma chave normalizada; referenciar o custom em uma rotina, em `session.routineItems` e em `session.sets`. Também semear `meta['base-ascend-purge']` e `meta['repair-v2']`, sem o novo marcador.

Asserções: após `repairData()`, o exercício custom mantém o mesmo ID/nome e as três referências continuam apontando para esse ID. Isole o banco entre testes e resete o módulo de `maintenance` para reiniciar seu `repairPromise` em memória.

- [ ] **Passo 4: Rodar a regressão e confirmar RED**

Run: `npm test -- src/lib/maintenance.test.ts -t preserves_unmarked_user_exercise_even_when_key_matches_ascend`
Expected: FAIL na asserção do exercício custom, porque o purge atual o apaga; a falha deve ser de comportamento, não do setup do IndexedDB.

- [ ] **Passo 5: Substituir o purge amplo pelo limite versionado seguro**

Em `src/lib/maintenance.ts`, remover o bloco que apaga todo registro com `source !== 'ascend'`. Nesta fatia, preservar registros não Ascend em vez de apagá-los. Ainda não gravar o novo marcador de remapeamento; ele só pode ser introduzido na Tarefa 2, quando o comportamento completo estiver implementado. Deixar `base-ascend-purge` sem efeito sobre a preservação.

- [ ] **Passo 6: Rodar a regressão e confirmar GREEN**

Run: `npm test -- src/lib/maintenance.test.ts -t preserves_unmarked_user_exercise_even_when_key_matches_ascend`
Expected: PASS; registros e três referências continuam intactos mesmo com os marcadores antigos, sem alterar a estrutura das tabelas.

### Task 2: Remapear sementes com correspondência única e cobrir falha/ambiguidade

**Arquivos:**
- Modificar: `src/lib/maintenance.test.ts`
- Modificar: `src/lib/maintenance.ts`

**Interfaces:**
- Consome: marcador e limite de preservação implementados na Tarefa 1.
- Produz: correspondência estrita de `builtin` legado → um `Exercise` Ascend, aplicada às três estruturas de referência dentro da transação Dexie.

- [ ] **Passo 1: Escrever testes RED para match único, zero matches, ambiguidade, rollback e idempotência**

Adicionar os testes:
- `remaps_unique_builtin_match_in_routines_snapshots_and_sets`: uma semente `builtin: true` com exatamente um candidato Ascend, incluindo variação de caixa, acento e espaços; conferir que a semente some e que rotina, snapshot e séries usam o ID Ascend. Conferir também que ordem, metas, nota, cargas e reps permanecem iguais.
- `preserves_builtin_without_match`: uma semente sem candidato permanece com todas as referências.
- `preserves_builtin_with_ambiguous_match`: dois candidatos Ascend com a mesma chave não permitem remoção nem remapeamento.
- `rolls_back_references_and_marker_when_migration_fails`: forçar rejeição no update de sessão durante a migração; verificar que a transação preserva a linha legada, referências antigas e ausência do novo marcador.
- `is_idempotent_after_module_reload`: rodar uma vez, fechar/reabrir o banco e importar `repairData` de um módulo novo; a segunda execução não muda contagens, IDs, referências ou marcador.

- [ ] **Passo 2: Executar os novos testes antes da implementação do remapeamento**

Run: `npm test -- src/lib/maintenance.test.ts`
Expected: `remaps_unique_builtin_match_in_routines_snapshots_and_sets` falha porque a semente ainda não é remapeada/removida; o teste de rollback deve falhar se a migração não chega a aplicar o update forçado. Os casos de preservação devem continuar verdes. Falhas de import/setup invalidam o RED e devem ser corrigidas antes de tocar na lógica de produção.

- [ ] **Passo 3: Implementar a chave normalizada e exigir exatamente um candidato**

Em `src/lib/maintenance.ts`, criar helpers privados `normalizeAscendMatchText(value: string): string` e `exerciseMatchKey(exercise: Exercise): string`. Normalizar nome com NFD, remoção de diacríticos, minúsculas, trim e espaços consecutivos; compor a chave com `name`, `muscleGroup` e `equipment`. Indexar Ascend por chave com todos os candidatos, sem sobrescrever duplicatas.

Na migração, só considerar elegível registro `builtin === true && source !== 'ascend'`. Adicionar ao mapa `legacyId → ascendId` e à lista de remoção apenas quando a lista de candidatos tiver comprimento exatamente 1. Para zero ou vários candidatos, não alterar nem apagar o exercício.

- [ ] **Passo 4: Aplicar o mapa em todas as referências e apagar só após remapear**

Na transação existente sobre `exercises`, `routines`, `sessions` e `meta`, atualizar `routines.items`, `sessions.routineItems` quando presente e `sessions.sets`. Preservar todos os demais campos e a ordem dos arrays. Só então apagar IDs legados efetivamente mapeados; gravar `ascend-legacy-exercise-remap-v1` por último. Não alterar `repair-v2` nem executar remapeamento parcial fora da transação.

- [ ] **Passo 5: Rodar a suíte focada e confirmar GREEN**

Run: `npm test -- src/lib/maintenance.test.ts`
Expected: todos os testes de migração passam, incluindo match único, sem match, ambíguo, marcadores antigos, rollback e segunda execução após reabrir o módulo/banco.

### Task 3: Verificação final e revisão do diff

**Arquivos:**
- Revisar: `package.json`, `package-lock.json`, `vitest.config.ts`, `src/test/setup.ts`, `src/lib/maintenance.test.ts`, `src/lib/maintenance.ts`.

- [ ] **Passo 1: Conferir estado e diff**

Run: `git status --short && git diff --check`
Expected: somente os arquivos definidos neste plano aparecem como alterados/não rastreados; `git diff --check` não reporta erros nos arquivos rastreados. Inspecionar também os novos arquivos não rastreados. Não incluir alterações do usuário nem criar commit.

- [ ] **Passo 2: Conferir se não há checagens pesadas concorrentes**

Run: `pgrep -fl "tsc|vite|eslint|next"`
Expected: nenhum processo de verificação concorrente; se houver, aguardar antes de seguir.

- [ ] **Passo 3: Rodar verificações de projeto em sequência, uma vez**

Run, na ordem e sem paralelizar:
1. `npm test`
2. `npm run lint`
3. `npm run build`

Expected: suíte Vitest passa; lint sem novos erros (avisos preexistentes devem ser reportados separadamente); build termina com sucesso. Se um comando falhar, voltar ao passo focalizado correspondente antes de repetir o conjunto final.

- [ ] **Passo 4: Confirmar critérios de aceite no diff final**

Conferir que não resta filtro destrutivo `source !== 'ascend'` usado para apagar exercícios em massa; que os três caminhos de referência estão cobertos; que apenas seeds `builtin === true` com match único são removidas; e que novo marcador é gravado depois dos updates/removals, dentro da transação.

## Execução pelo DeepSeek V4.1 Flash

O executor deve seguir uma tarefa por vez e não assumir que o teste RED é válido até confirmar que falha pela perda/remapeamento incorreto dos dados, não por configuração do Vitest. Manter as dependências de teste nas versões especificadas (compatíveis com Node 20 do Dockerfile), usar os helpers/tabelas Dexie existentes e não expandir o escopo para as imagens anexadas de resolução de mídia, que não fazem parte desta migração.

Ao terminar, reportar os comandos realmente executados, resultados, avisos remanescentes e arquivos alterados. Não fazer commit ou push.