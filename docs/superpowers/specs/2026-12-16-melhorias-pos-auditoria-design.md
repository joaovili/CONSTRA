# Melhorias pós-auditoria — Design

**Status:** proposta para aprovação
**Data:** 2026-12-16
**Repositório:** CONSTRA

## Intenção

Transformar em nove frentes de trabalho as melhorias levantadas na auditoria e nas revisões do CONSTRA: integridade do CSV de rotinas, segurança da exportação, dependência vulnerável, cobertura de testes, limpeza de warnings/bundle e três ajustes menores da substituição de exercício na sessão.

Cada frente será executada por um subagente responsável, com escopo e critérios de aceite próprios. O plano de execução definirá ordem e isolamento para evitar conflitos entre frentes que tocam os mesmos arquivos.

## Fora de escopo

- Alterar o schema do banco Dexie ou criar migração de dados.
- Mudar a semântica de mesclagem de rotinas no CSV (rotinas com o mesmo nome continuam sendo atualizadas; as demais são preservadas).
- Atualização de major do `react-router`; a correção deve ficar dentro da linha 7.x corrigida.
- Redesenhar a interface da sessão além do necessário para a mensagem de erro.
- Alterar a regra de negócio da substituição de exercício (séries feitas ficam em X; pendentes e meta restante vão para Y).

## Decisões de design

### 1. Importação CSV com identidade estável de exercício

**Problema:** `recoverMissingExercises` em `src/lib/backup.ts` casa os `routineItems`/`sets` de uma rotina ou sessão com as linhas do CSV pela posição. Se a rotina for reordenada ou o CSV for editado/reordenado, o histórico pode ser religado ao exercício errado.

**Design:**

- `exportRoutinesCSV` passa a incluir a coluna opcional `id_exercicio` logo após `exercicio`. O cabeçalho exportado fica:
  `rotina,exercicio,id_exercicio,grupo_muscular,equipamento,unilateral,series,reps,obs`.
- Cada linha exportada grava `item.exerciseId` em `id_exercicio`, inclusive quando o exercício não existe mais na tabela `exercises`.
- `importRoutinesCSV` lê `id_exercicio` quando presente e passa a coluna para `recoverMissingExercises`.
- Quando `id_exercicio` existe, a recuperação monta o mapa `id → metadados` diretamente pelas linhas do CSV. Não há mais alinhamento por posição entre itens e linhas.
- Quando `id_exercicio` não existe (CSV legado), a importação continua funcionando pelo cabeçalho antigo, mas não tenta recuperar exercícios ausentes por posição. O import normal por nome permanece.
- O comportamento de reaproveitar exercício por nome, priorizar `source: 'ascend'` e remapear ids para o catálogo embutido continua igual.

**Arquivos:** `src/lib/backup.ts`, testes em `src/lib/backup.test.ts`.

**Testes obrigatórios:**

- CSV legado sem `id_exercicio` ainda importa rotinas e exercícios.
- Exportar e importar novamente preserva os ids dos exercícios.
- Reordenar as linhas do CSV ou a ordem dos itens da rotina não associa um id ao exercício errado.
- Exercício ausente com `id_exercicio` conhecido é recuperado ou remapeado para o exercício existente pelo nome.
- Rotinas com o mesmo nome continuam sendo atualizadas, e as outras são preservadas.

### 2. Exportação CSV segura contra injeção de fórmulas

**Problema:** `escapeCSV` em `src/lib/backup.ts` não neutraliza valores que começam com caracteres de fórmula (`=`, `+`, `-`, `@`, tab ou CR). Nome de rotina, exercício, repetições ou observação podem ser interpretados como fórmula ao abrir o CSV no Excel/Sheets.

**Design:**

- Criar uma sanitização específica para campos de texto exportados: depois de escapar aspas/quebras de linha, prefixar com apóstrofo (`'`) valores cujo conteúdo, ignorando espaços à esquerda, começa com `=`, `+`, `-`, `@`, tab ou CR.
- Aplicar a proteção somente aos campos de texto controlados pelo usuário: `rotina`, `exercicio`, `grupo_muscular`, `equipamento`, `reps` e `obs`. Não aplicar a `id_exercicio`, `series` ou `unilateral`.
- Na importação, campos de texto que cheguem com o prefixo de proteção recuperam o valor original (remover um apóstrofo inicial quando o restante começa com caractere de fórmula), preservando o roundtrip de um valor como `=cmd`.
- Valores normais não podem ganhar prefixo; aspas e quebras de linha continuam sendo escapadas como hoje.

**Arquivos:** `src/lib/backup.ts`, testes em `src/lib/backup.test.ts`.

**Testes obrigatórios:**

- Exportação de textos iniciados por `=`, `+`, `-`, `@`, tab e CR produz célula protegida.
- Exportação de texto normal não altera o valor.
- Roundtrip de rotina/observação com `=HYPERLINK(...)` mantém o valor original na importação.
- Campos numéricos/id não recebem apóstrofo.

### 3. Atualização corrigida do react-router

**Problema:** `npm audit --omit=dev --audit-level=moderate` acusa vulnerabilidades em `react-router`/`react-router-dom` `^7.18.3` (1 alta e 1 moderada), com correção disponível.

**Design:**

- Atualizar `react-router-dom` e a dependência transitiva `react-router` para a primeira versão corrigida disponível na linha 7.x, usando `npm audit fix` ou instalação equivalente que preserve o major.
- Atualizar `package.json`/`package-lock.json` conforme necessário; não introduzir upgrade de major nem trocar o roteador.
- Validar `npm audit --omit=dev --audit-level=moderate` sem vulnerabilidades conhecidas. Se a correção exigir major ou quebrar a build, parar e reportar em vez de forçar a atualização.

**Critérios de aceite:** auditoria limpa, `npm test`, `npm run lint` e `npm run build` passando; nenhuma alteração funcional nas rotas.

### 4. Testes automatizados do backup CSV

**Problema:** a importação/exportação de rotinas não tem cobertura automatizada, deixando os riscos das frentes 1 e 2 sem regressão.

**Design:**

- Criar `src/lib/backup.test.ts` usando Dexie + `fake-indexeddb` já configurados em `src/test/setup.ts`.
- Limpar as tabelas relevantes entre os testes para garantir isolamento.
- Cobrir exportação, importação legada, importação com `id_exercicio`, roundtrip, mesclagem de rotinas, criação/reaproveitamento de exercícios, remapeamento para exercício Ascend existente e regressões de injeção de fórmula.
- Os testes descrevem o comportamento final das frentes 1 e 2; não devem depender de ordem de execução nem de dados residuais.

**Dependência:** executar depois das frentes 1 e 2, ou isolar em worktree e integrar somente após ambas.

### 5. Testes de UI de componente para a sessão

**Problema:** a substituição de exercício na sessão não tem teste automatizado de interface; o repo só tem testes de lógica pura.

**Design:**

- Adicionar devDependencies de teste de UI: `jsdom`, `@testing-library/react`, `@testing-library/user-event` e `@testing-library/jest-dom`.
- Ajustar `vitest.config.ts` para incluir `src/**/*.test.{ts,tsx}`. Os testes existentes de lógica continuam em ambiente `node`; arquivos de UI usam `// @vitest-environment jsdom` (ou configuração equivalente por arquivo).
- Manter `fake-indexeddb/auto` no setup e configurar os matchers do jest-dom para os testes de DOM.
- Criar `src/pages/Session.test.tsx` cobrindo, com Dexie semeado e `MemoryRouter`:
  - rótulo “Adicionar ou substituir exercício”;
  - resultado de busca com Adicionar e Substituir conforme elegibilidade;
  - escolha de Y, abertura da lista de origens e escolha de X;
  - gravação de `sets` e `routineItems` e fechamento do painel;
  - sessão encerrada bloqueando a substituição;
  - estado vazio quando não há origem elegível;
  - mensagem de erro do seletor de origem visível dentro do painel.
- Evitar acoplamento a detalhes irrelevantes de layout; preferir roles, labels e texto acessível.

**Dependência:** pode ser escrito em paralelo, mas deve ser integrado depois da frente 8 para cobrir a nova mensagem de erro; se executado antes, incluir o teste da mensagem como caso pendente e completar na integração.

### 6. Zerar warnings do oxlint e code-splitting das rotas

**Problema:** `npm run lint` ainda tem 7 warnings preexistentes, e o bundle principal passa de 500 kB porque `recharts` (usado em `Progress.tsx`) está no chunk inicial.

**Design:**

- Corrigir os 7 warnings sem mudar comportamento:
  - `src/pages/RoutineDetail.tsx:35` e `:216`;
  - `src/components/ExerciseInfo.tsx:29`;
  - `src/pages/CardioSession.tsx:36`;
  - `src/pages/Session.tsx:87`;
  - `src/pages/Home.tsx:123`;
  - `src/pages/Cardio.tsx:20`.
- Para pureza (`Date.now`), capturar o timestamp no evento ou usar helper equivalente fora do caminho de render, preservando o valor gravado. Para `setState` em efeito, derivar o estado quando possível ou reinicializar por identidade/key em vez de sincronizar com efeito.
- Em `src/App.tsx`, carregar as páginas com `React.lazy` e `Suspense` (pelo menos `Progress`, que traz `recharts`), mantendo `BrowserRouter`, providers e `Layout` no nível externo. O fallback pode ser um texto discreto e acessível.
- Validar que a navegação entre rotas continua funcionando, que o PWA continua precacheando os chunks (`globPatterns` já cobre `js`) e que o chunk inicial fica abaixo de 500 kB. Se o aviso de tamanho persistir em outro chunk, registrar a medição e ajustar o corte sem esconder o aviso.

**Critérios de aceite:** `npm run lint` com 0 erros e 0 warnings; `npm run build` sem aviso de chunk acima de 500 kB; rotas e fluxo de navegação preservados.

### 7. Teste do caso D > 0 com P === 0 na substituição

**Problema:** existe implementação para X com séries feitas e nenhuma pendente, mas falta teste explícito; uma regressão passaria despercebida.

**Design:**

- Adicionar teste em `src/lib/sessionSubstitution.test.ts` com X tendo, por exemplo, `targetSets: 5`, 3 séries `done: true` e nenhuma série pendente.
- Esperado:
  - X permanece em `routineItems` com `targetSets: 3`;
  - Y é inserido imediatamente depois de X com `targetSets: 2` (meta restante);
  - séries feitas permanecem em X, renumeradas `1..3`;
  - nenhuma série é criada para Y;
  - demais itens/séries e a sessão original permanecem intactos.
- Se o teste revelar divergência, corrigir a implementação para cumprir o contrato.

### 8. Mensagem de erro do seletor de origem visível no painel

**Problema:** quando `substituteExercise` falha, `setNotice` escreve a mensagem no fim da página; o painel pode cobrir a viewport e o usuário não vê o motivo.

**Design:**

- Introduzir um estado local `substitutionError` (ou equivalente) para erros do fluxo de substituição.
- Renderizar a mensagem dentro do painel de substituição, próximo ao título “Substituir qual exercício por ...?” e antes da lista de origens, com `role="alert"`.
- Limpar o erro ao voltar para a busca, fechar o painel, escolher uma nova origem ou concluir uma substituição com sucesso.
- Manter o `notice` existente para mensagens fora do painel, como o erro de reabrir treino com outra sessão aberta.

**Teste:** coberto pela suíte de UI da frente 5 (ou teste específico equivalente), garantindo que a mensagem aparece dentro do painel e não depende de rolagem até o fim da página.

### 9. Renumeração de séries independente da ordem do array

**Problema:** `substituteExerciseInSession` atribui novos `setIndex` iterando o array `sets`; na prática o array está em ordem de `setIndex`, mas isso é uma premissa implícita.

**Design:**

- Para séries de X, calcular os novos índices com base no `setIndex` antigo em ordem crescente; empates são resolvidos pela posição original no array.
- Séries feitas recebem `1..D`; pendentes recebem `1..P`; a ordem dos objetos no array de saída é preservada.
- Documentar a regra no código e adicionar teste com array fora de ordem (por exemplo, `setIndex` 2 antes de `setIndex` 1) provando que a numeração segue o `setIndex` antigo, não a posição no array.
- Não alterar o comportamento dos demais campos nem a semântica de divisão entre X e Y.

### Estratégia de execução com subagentes

- Cada uma das 9 frentes terá um subagente responsável, com prompt contendo o trecho desta spec, os arquivos permitidos, os testes esperados e a proibição de alterar escopo.
- Frentes que compartilham arquivos serão serializadas ou isoladas em worktrees e integradas pelo agente coordenador:
  - 1, 2 e 4 compartilham `src/lib/backup.ts`/`backup.test.ts`;
  - 5, 6 e 8 compartilham `src/pages/Session.tsx` e/ou configuração de testes/UI;
  - 7 e 9 compartilham `src/lib/sessionSubstitution.ts`/`.test.ts`.
- O agente coordenador fará a revisão e as verificações finais depois da integração de cada grupo; nenhum subagente fará commit ou push.
- Toda mudança de comportamento seguirá TDD (teste RED antes da correção) e as verificações finais serão executadas em sequência: `npm test`, `npm run lint`, `npm run build` e, na frente 3, `npm audit --omit=dev --audit-level=moderate`.

## Critérios de aceite globais

- As 9 frentes entregues com seus testes e critérios específicos atendidos.
- `npm test` passando com os testes existentes e os novos.
- `npm run lint` com 0 erros e 0 warnings.
- `npm run build` passando sem aviso de chunk inicial acima de 500 kB.
- `npm audit --omit=dev --audit-level=moderate` sem vulnerabilidades conhecidas.
- Nenhuma alteração de schema, de rotina original ou de histórico existente fora dos casos explicitados nesta spec.
