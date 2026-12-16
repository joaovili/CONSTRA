# Melhorias pós-auditoria Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Executar as 9 melhorias aprovadas da auditoria do CONSTRA: CSV de rotinas seguro e íntegro com suíte de testes, react-router atualizado, testes de UI da sessão, lint/build limpos e três ajustes da substituição de exercício.

**Architecture:** Cada frente vive em um módulo/arquivo já existente e mantém a lógica de domínio pura fora dos componentes. CSV de backup continua em `src/lib/backup.ts`; substituição continua em `src/lib/sessionSubstitution.ts`; a UI continua derivando ações e persistindo patches em `src/pages/Session.tsx`. Não há mudança de schema Dexie.

**Tech Stack:** React 19, TypeScript 6, Vite 8, Dexie 4, React Router 7, Vitest 4.1.12, fake-indexeddb 6.2.9, Testing Library/jsdom (Task 5), oxlint, npm.

**Spec:** `docs/superpowers/specs/2026-12-16-melhorias-pos-auditoria-design.md`

## Global Constraints

- Cada Task será executada por um subagente próprio; o subagente só altera os arquivos listados na sua Task e não faz commit nem push.
- O coordenador integra, revisa e executa as verificações finais; commit/push só quando o usuário autorizar.
- Toda mudança de comportamento segue RED → GREEN: escrever o teste, rodar para ver falhar, implementar, rodar para ver passar.
- Verificações completas são sequenciais e só no final de cada integração: `npm test`, `npm run lint`, `npm run build` e, na Task 3, `npm audit --omit=dev --audit-level=moderate`. Nunca rodar builds/testes completos em paralelo ou em background.
- Não alterar schema Dexie, não criar migração de dados, não mudar a regra de negócio da substituição de exercício, não trocar o major do react-router.
- `react-router-dom` deve ser atualizado para `7.18.8` (primeira linha 7.x corrigida disponível) e o audit deve ficar sem vulnerabilidades conhecidas.
- Cabeçalho CSV novo: `rotina,exercicio,id_exercicio,grupo_muscular,equipamento,unilateral,series,reps,obs`. CSVs legados sem `id_exercicio` continuam aceitos; não usar posição como fallback de recuperação.
- Frentes que tocam arquivos compartilhados (1–4 em backup; 5–8 em Session/UI; 7 e 9 em sessionSubstitution) são executadas em sequência; não dispare subagentes concorrentes nesses grupos.
- Nenhum subagente pode alterar `src/lib/maintenance.ts`, `src/lib/sessionSubstitution.ts` (exceto Task 9) ou `src/pages/Session.tsx` (exceto Tasks 5/6/8 quando listado), nem adicionar dependências fora da Task 5/Task 3.

## Review Focus

- CSV editado/reordenado com exercícios ausentes: o histórico deve continuar ligado ao exercício correto, nunca ao nome da linha vizinha.
- Texto de rotina/exercício/observação iniciado por `=`, `+`, `-`, `@`, tab ou CR: o CSV exportado não pode virar fórmula no Excel/Sheets e o roundtrip precisa recuperar o texto original.
- Sessão com X tendo séries feitas e nenhuma pendente: X mantém o histórico, Y recebe a meta restante e nenhuma série é inventada para Y.
- Sessão aberta em tela pequena com falha de substituição: a mensagem de erro deve aparecer dentro do painel, não abaixo da lista de exercícios.
- Rotas lazy-loaded e PWA offline: abrir uma rota direta (`/progresso`, `/sessao/:id`, etc.) e o precache do service worker devem continuar funcionando com os chunks separados.

---

### Task 1: Identidade estável de exercício no CSV

**Files:**
- Modify: `src/lib/backup.ts`
- Create: `src/lib/backup.test.ts`

**Interfaces:**
- Produces: `HEADER` com `id_exercicio`; `CsvColumns` com `iExerciseId: number`; exportação grava `item.exerciseId`; importação aceita `id_exercicio` opcional.
- Consumes: `db`, `Exercise`, `Routine`, `RoutineItem` existentes.

- [ ] **Step 1: Criar o teste RED de exportação com `id_exercicio` e importação legada**

Criar `src/lib/backup.test.ts` com helpers de banco limpo (seguir o padrão de `openFreshDatabase` de `src/lib/maintenance.test.ts`) e os casos:

```ts
it('exporta cabecalho com id_exercicio e uma linha por item', async () => {
  // seed: rotina "Ficha A" com supino (ex_supino) e remada (ex_remada)
  const csv = await exportRoutinesCSV()
  expect(csv.split('\n')[0]).toBe('rotina,exercicio,id_exercicio,grupo_muscular,equipamento,unilateral,series,reps,obs')
  expect(csv).toContain(',ex_supino,')
  expect(csv).toContain(',ex_remada,')
})

it('importa csv legado sem id_exercicio', async () => {
  const legacy = 'rotina,exercicio,grupo_muscular,equipamento,unilateral,series,reps,obs\nPush,Supino,Peito,Barra,nao,3,8-12,'
  const result = await importRoutinesCSV(legacy)
  expect(result.routines).toBe(1)
  expect((await db.routines.toArray())[0].name).toBe('Push')
})

it('nao usa posicao quando o csv com id_exercicio esta reordenado', async () => {
  // seed exercícios ex_supino="Supino" e ex_remada="Remada", rotina e sessão com routineItems nessa ordem
  // exportar, inverter as duas linhas de dados, apagar apenas db.exercises, importar
  // esperar: db.exercises.get('ex_supino')?.name === 'Supino' e get('ex_remada')?.name === 'Remada'
})
```

- [ ] **Step 2: Rodar o teste para confirmar falha**

Run: `npm test -- src/lib/backup.test.ts`
Expected: FAIL porque o cabeçalho não contém `id_exercicio` e/ou há recuperação posicional.

- [ ] **Step 3: Implementar a coluna e a recuperação por id em `src/lib/backup.ts`**

- Alterar `HEADER` para `['rotina', 'exercicio', 'id_exercicio', 'grupo_muscular', 'equipamento', 'unilateral', 'series', 'reps', 'obs']`.
- Em `exportRoutinesCSV`, inserir `item.exerciseId` na linha correspondente.
- Em `importRoutinesCSV`, ler `const iExerciseId = header.indexOf('id_exercicio')` e passar `{ iExercise, iGroup, iEquipment, iUnilateral, iExerciseId }` para `recoverMissingExercises`.
- Em `CsvColumns`, adicionar `iExerciseId: number`. Em `recoverMissingExercises`, quando `cols.iExerciseId >= 0`, percorrer as linhas de cada grupo e preencher `recovered` com `id = cell(row, cols.iExerciseId)`, `name = cell(row, cols.iExercise)` e metadados da mesma linha; não usar o comprimento/ordem de `routine.items` nem `session.routineItems`. Quando `iExerciseId < 0`, pular a recuperação posicional e manter o import normal por nome.
- Manter o restante de `recoverMissingExercises` (reaproveitar por nome, priorizar `source === 'ascend'`, remapear ids) e o retorno de `importRoutinesCSV`.

- [ ] **Step 4: Rodar o teste para confirmar verde**

Run: `npm test -- src/lib/backup.test.ts`
Expected: PASS.

- [ ] **Step 5: Verificação do subagente**

Run: `npm test -- src/lib/backup.test.ts && git diff --check`
Expected: exit 0; reportar arquivos alterados; não commitar.

### Task 2: Proteção contra injeção de fórmula no CSV

**Files:**
- Modify: `src/lib/backup.ts`
- Modify: `src/lib/backup.test.ts` (casos de fórmula)

**Interfaces:**
- Produces: sanitização de célula de texto na exportação com prefixo `'`; dessanitização de campos de texto na importação; helper de texto para colunas controladas pelo usuário.
- Consumes: export/import e helpers já criados na Task 1.

- [ ] **Step 1: Acrescentar testes RED de fórmula**

Em `src/lib/backup.test.ts`, adicionar:

```ts
it('protege textos iniciados por caracteres de formula', async () => {
  // rotina com nome =1+1, observação =HYPERLINK("x") e reps "+2"
  const csv = await exportRoutinesCSV()
  expect(csv).toContain("'=1+1")
  expect(csv).toContain("'=HYPERLINK(\"\"x\"\")")
  expect(csv).toContain("'+2")
})

it('nao protege texto normal nem series/id', async () => {
  // nome "Push", reps "8-12", id "ex_1", series 3
  const csv = await exportRoutinesCSV()
  expect(csv).toContain('Push')
  expect(csv).toContain('8-12')
  expect(csv).toContain('ex_1')
  expect(csv).not.toContain("'ex_1")
})

it('faz roundtrip de texto com formula', async () => {
  // exportar rotina "=cmd" e observação "=HYPERLINK(\"x\")"; limpar e importar
  // esperar db.routines[0].name === '=cmd' e item.note === '=HYPERLINK("x")'
})
```

- [ ] **Step 2: Rodar para confirmar falha**

Run: `npm test -- src/lib/backup.test.ts -t 'formula'`
Expected: FAIL porque células saem sem apóstrofo / roundtrip incorreto.

- [ ] **Step 3: Implementar sanitização em `src/lib/backup.ts`**

- Criar `sanitizeFormula(value: string): string`: se `value` (após ignorar espaços à esquerda) começar com `=`, `+`, `-`, `@`, tab (`\t`) ou CR (`\r`), retornar `'${value}`; caso contrário, retornar `value`.
- Criar `unescapeFormula(value: string): string`: se começar com `'` seguido (após espaços à esquerda) de um dos caracteres acima, remover o primeiro apóstrofo; caso contrário, manter.
- Exportar campos de texto com `escapeCSV(sanitizeFormula(String(value)))`: `rotina`, `exercicio`, `grupo_muscular`, `equipamento`, `reps` e `obs`. Não sanitizar `id_exercicio`, `series` ou `unilateral`.
- Na importação, aplicar `unescapeFormula` aos campos de texto lidos (`rotina`, `exercicio`, grupo, equipamento, reps, obs), mantendo o `trim` atual.
- Preservar aspas/quebras de linha já tratadas por `escapeCSV`.

- [ ] **Step 4: Rodar os testes de backup e a suíte atual**

Run: `npm test -- src/lib/backup.test.ts && npm test`
Expected: PASS em `backup.test.ts` e suíte existente.

- [ ] **Step 5: Verificação do subagente**

Run: `git diff --check`
Expected: exit 0; reportar; não commitar.

### Task 3: Atualizar react-router para a versão corrigida

**Files:**
- Modify: `package.json` (se necessário)
- Modify: `package-lock.json`

**Interfaces:**
- Consumes: `npm audit` atual acusando `react-router@7.0.0-7.18.4`.
- Produces: `react-router-dom@7.18.8` e `react-router` sem advisories conhecidos no lockfile.

- [ ] **Step 1: Instalar a versão corrigida dentro do major 7**

Run: `npm install react-router-dom@7.18.8`
Expected: `package.json` com `^7.18.8` e lockfile atualizado; não instalar `react-router-dom@8`.

- [ ] **Step 2: Verificar a auditoria**

Run: `npm audit --omit=dev --audit-level=moderate`
Expected: exit 0, sem vulnerabilidades conhecidas. Se a correção exigir major ou ainda acusar advisories, parar e reportar sem forçar upgrade.

- [ ] **Step 3: Verificar build, testes e lint**

Run: `npm test && npm run lint && npm run build`
Expected: todos exit 0; nenhuma alteração funcional nas rotas.

- [ ] **Step 4: Verificação do subagente**

Run: `git diff -- package.json package-lock.json`
Expected: somente mudança de versão/dependências; reportar; não commitar.

### Task 4: Consolidar a suíte de testes do backup CSV

**Files:**
- Modify: `src/lib/backup.test.ts`

**Interfaces:**
- Consumes: `exportRoutinesCSV`, `importRoutinesCSV` das Tasks 1 e 2.
- Produces: cobertura completa de backup CSV; nenhuma mudança de produção esperada.

- [ ] **Step 1: Adicionar os casos que faltam em `src/lib/backup.test.ts`**

Cobrir, com nomes de teste autoexplicativos:

```ts
it('exporta uma linha por item e escapa virgula, aspas e quebra de linha')
it('mescla rotina existente pelo nome e preserva as demais')
it('cria exercicio quando o nome nao existe e reutiliza quando existe')
it('recupera exercicio ausente usando id_exercicio sem inventar nome')
it('remapeia id ausente para exercicio ascend existente pelo nome')
it('importa cabecalho legado sem id_exercicio sem recuperacao posicional')
it('preserva ids no roundtrip exportar-importar')
it('protege formula e desfaz protecao no roundtrip')
```

Para cada caso, usar `openFreshDatabase`-style reset e asserções sobre `db.routines` e `db.exercises`; não depender de ordem de testes.

- [ ] **Step 2: Rodar para detectar lacunas (RED quando aplicável)**

Run: `npm test -- src/lib/backup.test.ts`
Expected: os novos casos de comportamento já implementado passam; se algum caso revelar falha real, corrigir somente o mínimo em `src/lib/backup.ts` e voltar ao passo 1 da Task correspondente antes de seguir.

- [ ] **Step 3: Rodar suíte completa e validar isolamento**

Run: `npm test`
Expected: todos os testes passando, sem resíduo entre arquivos de teste.

- [ ] **Step 4: Verificação do subagente**

Run: `git diff --check`
Expected: exit 0; reportar cobertura adicionada; não commitar.

### Task 5: Infraestrutura e testes de UI da sessão

**Files:**
- Modify: `package.json`, `package-lock.json` (devDependencies de UI)
- Modify: `vitest.config.ts`
- Modify: `src/test/setup.ts` (se necessário para matchers DOM)
- Create: `src/pages/Session.test.tsx`

**Interfaces:**
- Consumes: `SessionPage` default export, `db` (`exercises`, `sessions`, `settings`), `RestTimerProvider`, `MemoryRouter`, `fake-indexeddb`.
- Produces: suíte Vitest/jsdom para `SessionPage`; helper de seed de sessão; testes de adicionar/substituir. A Task 8 adicionará o caso da mensagem de erro no mesmo arquivo.

- [ ] **Step 1: Instalar dependências de teste de UI**

Run: `npm install -D jsdom @testing-library/react @testing-library/user-event @testing-library/jest-dom`
Expected: devDependencies registradas no `package.json` e lockfile atualizado.

- [ ] **Step 2: Configurar Vitest para `.test.tsx` sem afetar testes node**

- Alterar `vitest.config.ts` para `include: ['src/**/*.test.{ts,tsx}']` e manter `environment: 'node'`.
- No topo de `src/pages/Session.test.tsx`, usar `// @vitest-environment jsdom`.
- Importar matchers de `@testing-library/jest-dom/vitest` no teste de UI; manter `fake-indexeddb/auto` em `src/test/setup.ts`.

- [ ] **Step 3: Criar o harness de teste em `src/pages/Session.test.tsx`**

Criar helper `seedSession` que reseta o banco, adiciona exercícios `ex_supino` (“Supino Reto”) e `ex_remada` (“Remada”), uma sessão aberta com `routineItems` de Supino e `sets` iniciais; renderizar:

```tsx
render(
  <RestTimerProvider>
    <MemoryRouter initialEntries={['/sessao/ws_1']}>
      <Routes>
        <Route path="/sessao/:id" element={<SessionPage />} />
      </Routes>
    </MemoryRouter>
  </RestTimerProvider>,
)
```

Limpar DOM/banco em `afterEach` com `cleanup` e reset de módulo/Dexie.

- [ ] **Step 4: Escrever os testes de comportamento existente**

Cobrir:

```tsx
it('mostra o botao Adicionar ou substituir exercicio')
it('mostra Adicionar e Substituir nos resultados elegiveis')
it('substitui X por Y, persiste sets e routineItems e fecha o painel')
it('nao oferece Substituir para sessao encerrada')
it('mostra estado vazio quando nenhum exercicio planejado e elegivel')
```

Usar `userEvent` e `findByRole`/`findByLabelText`; verificar o estado persistido com `db.sessions.get('ws_1')`, não apenas o DOM.

- [ ] **Step 5: Rodar testes de UI e suíte existente**

Run: `npm test -- src/pages/Session.test.tsx && npm test`
Expected: PASS; testes `maintenance`/`sessionSubstitution` continuam em ambiente node.

- [ ] **Step 6: Verificação do subagente**

Run: `npm run lint && git diff --check`
Expected: lint sem novos erros/warnings introduzidos; reportar; não commitar.

### Task 6: Zerar warnings do oxlint e fazer code-splitting das rotas

**Files:**
- Modify: `src/pages/RoutineDetail.tsx`
- Modify: `src/components/ExerciseInfo.tsx`
- Modify: `src/pages/CardioSession.tsx`
- Modify: `src/pages/Session.tsx`
- Modify: `src/pages/Home.tsx`
- Modify: `src/pages/Cardio.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: rotas atuais de `App.tsx`, todos os componentes/páginas existentes, `Session.test.tsx` da Task 5.
- Produces: 0 warnings no `npm run lint`; roteamento lazy com `React.lazy` + `Suspense`; chunk inicial abaixo de 500 kB.

- [ ] **Step 1: Corrigir os 7 warnings sem mudar comportamento**

- `RoutineDetail.tsx:35`: eliminar a chamada impura marcada (usar timestamp capturado no evento/helper equivalente, mantendo o valor de `updatedAt`).
- `RoutineDetail.tsx:216`: remover o `setState` síncrono dentro de `useEffect` em `SetsInput`, derivando o texto ou resetando por identidade/key sem alterar a digitação normalizada.
- `ExerciseInfo.tsx:29`: remover setState em efeito por derivação/key, mantendo reset ao abrir/trocar exercício.
- `CardioSession.tsx:36`: evitar `Date.now()` no caminho de render, mantendo o horário inicial padrão.
- `Session.tsx:87`: eliminar a chamada impura em `blankSet` sem alterar `createdAt`.
- `Home.tsx:123`: eliminar setState síncrono no efeito de `location.state.flash`, mantendo o flash por 5 segundos e a limpeza da state.
- `Cardio.tsx:20`: remover setState síncrono no efeito, preservando o filtro/carregamento atual.

Não adicionar `eslint-disable`/`oxlint-disable` para silenciar; corrigir a causa.

- [ ] **Step 2: Validar lint zerado**

Run: `npm run lint`
Expected: exit 0, nenhuma linha `warning` e nenhuma linha `error`.

- [ ] **Step 3: Aplicar lazy loading em `src/App.tsx`**

Importar `lazy` e `Suspense` de `react`; converter as páginas (`Home`, `Library`, `RoutineDetail`, `SessionPage`, `Cardio`, `CardioSessionPage`, `Progress`, `Settings`) para `const Page = lazy(() => import('./pages/...'))`. Manter `BrowserRouter`, `ErrorBoundary`, `PwaProvider`, `RestTimerProvider` e `Layout` externos; envolver `Routes` em `Suspense` com fallback textual acessível (ex.: `Carregando...`). Garantir que pelo menos `Progress`/`recharts` fique em chunk próprio.

- [ ] **Step 4: Verificar bundle, rotas, testes e PWA**

Run: `npm run build`
Expected: exit 0, sem aviso de chunk acima de 500 kB; conferir que os chunks separados aparecem em `dist/assets/` e no precache do service worker.

Run: `npm test && npm run lint`
Expected: PASS e lint 0/0.

- [ ] **Step 5: Verificação do subagente**

Run: `git diff --check`
Expected: exit 0; reportar arquivos e tamanho do chunk principal; não commitar.

### Task 7: Teste do caso D > 0 com P === 0

**Files:**
- Modify: `src/lib/sessionSubstitution.test.ts`

**Interfaces:**
- Consumes: `substituteExerciseInSession`, `makeSession`, `item`, `setEntry` do arquivo de teste.
- Produces: regressão explícita para X com séries feitas e nenhuma pendente; nenhuma mudança de produção esperada.

- [ ] **Step 1: Adicionar o teste**

```ts
it('keeps_done_sets_and_assigns_remaining_target_when_no_pending_sets', () => {
  const x = item('X', 5)
  const done = [
    setEntry('X', 'd1', { done: true, setIndex: 1 }),
    setEntry('X', 'd2', { done: true, setIndex: 2 }),
    setEntry('X', 'd3', { done: true, setIndex: 3 }),
  ]
  const session = makeSession({ routineItems: [x], sets: done })

  const patch = substituteExerciseInSession(session, 'X', 'Y')
  expect(patch).toEqual({
    routineItems: [
      { ...x, targetSets: 3 },
      { ...x, exerciseId: 'Y', targetSets: 2 },
    ],
    sets: done.map((set, i) => ({ ...set, setIndex: i + 1 })),
  })
  expect(session.routineItems).toEqual([x])
})
```

- [ ] **Step 2: Rodar o teste**

Run: `npm test -- src/lib/sessionSubstitution.test.ts -t 'keeps_done_sets'`
Expected: PASS. Se falhar, corrigir apenas o comportamento divergente em `src/lib/sessionSubstitution.ts` com base na spec (X com `targetSets: D`; Y com `targetSets: max(target-D, 0)`; nenhum set de Y).

- [ ] **Step 3: Rodar a suíte do módulo**

Run: `npm test -- src/lib/sessionSubstitution.test.ts`
Expected: PASS.

- [ ] **Step 4: Verificação do subagente**

Run: `git diff --check`
Expected: exit 0; reportar; não commitar.

### Task 8: Mensagem de erro dentro do seletor de origem

**Files:**
- Modify: `src/pages/Session.tsx`
- Modify: `src/pages/Session.test.tsx` (caso da mensagem)

**Interfaces:**
- Consumes: `Session.test.tsx` e helpers da Task 5; `substituteExercise`/`closeAddPanel` atuais.
- Produces: estado local de erro de substituição; alerta com `role="alert"` renderizado dentro do painel de origem; limpeza nos caminhos de saída.

- [ ] **Step 1: Escrever o teste RED da mensagem no painel**

Em `src/pages/Session.test.tsx`, adicionar caso que:

1. abre o painel e pesquisa/aciona “Substituir” para Y;
2. com o seletor de origem aberto, atualiza a sessão no Dexie para inserir Y em `routineItems` (tornando a substituição inválida pelo helper);
3. clica no exercício X da lista de origens;
4. espera `const alert = await screen.findByRole('alert')` e verifica que o texto “Não foi possível substituir este exercício.” está dentro do container do painel (“Substituir qual exercício por ...?”), não no rodapé;
5. fecha/volta e verifica que o alerta some.

- [ ] **Step 2: Rodar para confirmar falha**

Run: `npm test -- src/pages/Session.test.tsx -t 'erro|substituir'`
Expected: FAIL porque a mensagem atual é escrita no `notice` do rodapé/fora do painel.

- [ ] **Step 3: Implementar `substitutionError` em `src/pages/Session.tsx`**

- Adicionar `const [substitutionError, setSubstitutionError] = useState('')`.
- Em `substituteExercise`, quando `patch` for `null`, chamar `setSubstitutionError('Não foi possível substituir este exercício.')` (e não depender do `notice` do rodapé); em sucesso, limpar `substitutionError` e `notice`.
- Renderizar, dentro do bloco `substituteForId`, antes da lista de origens:

```tsx
{substitutionError && (
  <p role="alert" className="mb-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-sm text-amber-300">
    {substitutionError}
  </p>
)}
```

- Limpar `substitutionError` em `closeAddPanel`, ao clicar “Voltar para busca” e ao abrir uma nova origem (`setSubstituteForId(e.id)`).
- Manter o `notice` existente para mensagens fora do painel (ex.: `reopen` com outra sessão aberta).

- [ ] **Step 4: Rodar os testes de UI e suíte**

Run: `npm test -- src/pages/Session.test.tsx && npm test`
Expected: PASS.

- [ ] **Step 5: Verificação do subagente**

Run: `npm run lint && git diff --check`
Expected: lint sem novos avisos; reportar; não commitar.

### Task 9: Renumeração de séries pela ordem antiga de `setIndex`

**Files:**
- Modify: `src/lib/sessionSubstitution.ts`
- Modify: `src/lib/sessionSubstitution.test.ts`

**Interfaces:**
- Consumes: `substituteExerciseInSession`, tipos `SetEntry`, `SessionSubstitutionPatch`.
- Produces: atribuição de novos índices baseada no `setIndex` antigo ascendente (empate pela posição original no array), preservando a ordem do array de saída; teste com array fora de ordem.

- [ ] **Step 1: Escrever o teste RED com array fora de ordem**

```ts
it('renumbers_sets_by_old_set_index_not_array_order', () => {
  const x = item('X', 4)
  const sets = [
    setEntry('X', 'd2', { done: true, setIndex: 2 }),
    setEntry('X', 'd1', { done: true, setIndex: 1 }),
    setEntry('X', 'p2', { setIndex: 2 }),
    setEntry('X', 'p1', { setIndex: 1 }),
  ]
  const session = makeSession({ routineItems: [x], sets })

  const patch = substituteExerciseInSession(session, 'X', 'Y')
  expect(patch?.sets).toEqual([
    { ...sets[0], exerciseId: 'X', setIndex: 2 },
    { ...sets[1], exerciseId: 'X', setIndex: 1 },
    { ...sets[2], exerciseId: 'Y', setIndex: 2 },
    { ...sets[3], exerciseId: 'Y', setIndex: 1 },
  ])
})
```

- [ ] **Step 2: Rodar para confirmar falha**

Run: `npm test -- src/lib/sessionSubstitution.test.ts -t 'renumbers_sets'`
Expected: FAIL, pois a implementação atual atribui índices pela ordem do array.

- [ ] **Step 3: Implementar a ordenação por `setIndex` em `src/lib/sessionSubstitution.ts`**

- Para cada grupo (feitas e pendentes), montar as entradas de X com `{ set, arrayIndex }`, ordenar por `a.set.setIndex - b.set.setIndex || a.arrayIndex - b.arrayIndex` e atribuir `1..N` em um `Map<number, number>` indexado pela posição original no array.
- Fazer o `sets.map((set, index) => ...)` final usando o novo índice mapeado, preservando a ordem dos objetos no array de saída; séries pendentes continuam recebendo `exerciseId: toExerciseId`.
- Manter inalterados `routineItems`, contagem `D`/`P`, metas e os demais exercícios/séries.

- [ ] **Step 4: Rodar os testes do módulo e a suíte**

Run: `npm test -- src/lib/sessionSubstitution.test.ts && npm test`
Expected: PASS; teste antigo `splits_done_and_pending_sets_when_source_has_done_sets` continua passando.

- [ ] **Step 5: Verificação do subagente**

Run: `git diff --check`
Expected: exit 0; reportar; não commitar.

---

## Integração final (coordenador, após as 9 Tasks)

- [ ] Revisar diffs acumulados e garantir que cada Task ficou no escopo correto.
- [ ] Rodar a verificação completa em sequência: `npm test && npm run lint && npm run build`.
- [ ] Na Task 3, confirmar `npm audit --omit=dev --audit-level=moderate` sem vulnerabilidades.
- [ ] Reportar arquivos alterados, resultados, avisos remanescentes e se há decisão de commit/push a pedir ao usuário.
