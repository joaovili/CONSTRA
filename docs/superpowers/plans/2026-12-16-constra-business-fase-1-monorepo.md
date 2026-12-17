# CONSTRA Business — Fase 1: Monorepo Implementation Plan

**Status:** aprovado — PENDENTE DE EXECUÇÃO (não iniciar ainda)
**Aprovado em:** 2026-12-16
**Próximo passo:** aguardar autorização explícita do usuário antes de começar.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reestruturar o CONSTRA em um monorepo npm workspaces com o app pessoal em `apps/personal` e um núcleo compartilhado inicial em `packages/core`, preservando o comportamento local/offline e todos os testes atuais.

**Architecture:** A raiz passa a ser apenas o workspace (`apps/*`, `packages/*`) com scripts de orquestração. O app atual é movido inteiro para `apps/personal` sem ganhar backend ou login. Os módulos puros que o Business também vai usar (`types`, `search`, `stats`, `sessionSubstitution`) passam para `packages/core` como `@constra/core`, consumidos pelo app pessoal via workspace.

**Tech Stack:** npm workspaces, React 19, TypeScript 6, Vite 8, Dexie 4, Vitest 4, fake-indexeddb, Testing Library, oxlint, Docker/nginx.

**Spec:** `docs/superpowers/specs/2026-12-16-constra-business-design.md`

## Global Constraints

- O CONSTRA pessoal continua 100% local/offline, sem Supabase, sem login e sem mudar comportamento de treino.
- Esta fase não implementa nenhuma tela, tabela ou chamada do Business; entrega apenas a estrutura de monorepo e o núcleo compartilhado.
- Não alterar schema Dexie, regra de negócio de treino, CSV de backup ou rotas do app pessoal.
- Nenhum subagente faz commit nem push; o coordenador integra e só commita quando o usuário autorizar.
- Antes de qualquer build/typecheck, conferir `pgrep -fl "tsc|vite|eslint|next"`; verificações completas rodam em sequência e nunca em paralelo.
- Preservar a suíte atual: 37 testes passando (4 arquivos), lint 0 erros/0 warnings, build limpo e `npm audit --omit=dev --audit-level=moderate` com 0 vulnerabilidades.
- Cada task altera apenas os arquivos listados; arquivos de documentação da spec/plano permanecem na raiz em `docs/`.

## Review Focus

- Mover o app para `apps/personal` não pode quebrar imports relativos, config do Vite/Tailwind, assets de `public/` ou o service worker PWA.
- O pacote `@constra/core` precisa resolver em `vite`, `vitest` e `tsc -b` sem duplicar código no app pessoal.
- Testes de lógica continuam em ambiente `node`; o teste de UI continua em `jsdom` com `fake-indexeddb` no setup correto.
- `npm ci` e o `Dockerfile` precisam funcionar a partir da raiz com o lockfile único de workspaces.
- Nenhuma dependência ou chamada do Business/Supabase entra no app pessoal.

---

### Task 1: Criar o workspace raiz e mover o app pessoal

**Files:**
- Create: `package.json` (raiz)
- Create: `apps/personal/package.json`
- Move: `index.html` → `apps/personal/index.html`
- Move: `src/` → `apps/personal/src/`
- Move: `public/` → `apps/personal/public/`
- Move: `vite.config.ts` → `apps/personal/vite.config.ts`
- Move: `vitest.config.ts` → `apps/personal/vitest.config.ts`
- Move: `.oxlintrc.json` → `apps/personal/.oxlintrc.json`
- Move: `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json` → `apps/personal/`
- Modify: `package-lock.json` (regenerar na raiz)

**Interfaces:**
- Produces: workspace npm com `apps/personal`, scripts raiz `dev`, `build`, `lint`, `test` delegando ao app pessoal; nome do pacote do app `@constra/personal`.
- Consumes: app atual intacto em comportamento.

- [ ] **Step 1: Criar a raiz do workspace**

Substituir o `package.json` raiz por:

```json
{
  "name": "constra",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "workspaces": ["apps/*", "packages/*"],
  "scripts": {
    "dev": "npm run dev --workspace @constra/personal",
    "build": "npm run build --workspace @constra/personal",
    "lint": "npm run lint --workspace @constra/personal",
    "preview": "npm run preview --workspace @constra/personal",
    "test": "npm run test --workspace @constra/personal"
  }
}
```

- [ ] **Step 2: Mover o app atual para `apps/personal` preservando histórico de arquivos**

Usar `git mv` para os arquivos/diretórios rastreados: `src`, `public`, `index.html`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `.oxlintrc.json`. Mover o conteúdo do antigo `package.json` para `apps/personal/package.json`, alterando apenas `"name": "@constra/personal"` e mantendo os demais campos/scripts/dependências. Manter `docs/`, `.gitignore`, `Dockerfile`, `nginx.conf` e `README.md` na raiz por enquanto.

- [ ] **Step 3: Regenerar o lockfile único na raiz**

Run: `npm install`
Expected: `package-lock.json` na raiz contendo o workspace `apps/personal`; sem `package-lock.json` dentro de `apps/personal`.

- [ ] **Step 4: Verificar o app pessoal pela raiz**

Run: `npm test`
Expected: 4 arquivos / 37 testes passando.

Run: `npm run lint`
Expected: exit 0, 0 erros e 0 warnings.

Run: `npm run build`
Expected: build do app pessoal passando, chunk principal < 500 kB, PWA precache gerado em `apps/personal/dist`.

Run: `git diff --check`
Expected: exit 0; nenhum arquivo de produção alterado além dos movimentos/configs.

- [ ] **Step 5: Verificação do subagente**

Reportar arquivos movidos/criados, saída dos testes/lint/build e concerns; não commitar.

### Task 2: Extrair o núcleo compartilhado para `packages/core`

**Files:**
- Create: `packages/core/package.json`
- Create: `packages/core/tsconfig.json`
- Create: `packages/core/vitest.config.ts`
- Create: `packages/core/.oxlintrc.json`
- Create: `packages/core/src/index.ts`
- Move: `apps/personal/src/lib/types.ts` → `packages/core/src/types.ts`
- Move: `apps/personal/src/lib/search.ts` → `packages/core/src/search.ts`
- Move: `apps/personal/src/lib/stats.ts` → `packages/core/src/stats.ts`
- Move: `apps/personal/src/lib/sessionSubstitution.ts` → `packages/core/src/sessionSubstitution.ts`
- Move: `apps/personal/src/lib/sessionSubstitution.test.ts` → `packages/core/src/sessionSubstitution.test.ts`
- Modify: `apps/personal/package.json` (dependência `@constra/core`)
- Modify: imports em `apps/personal/src/**` que apontam para `types`, `search`, `stats`, `sessionSubstitution`

**Interfaces:**
- Produces: pacote `@constra/core` com `types.ts`, `search.ts`, `stats.ts`, `sessionSubstitution.ts` e `index.ts` reexportando todos os exports públicos; teste de `sessionSubstitution` rodando no workspace core.
- Consumes: `apps/personal` passando a importar `@constra/core` em vez dos arquivos locais.

- [ ] **Step 1: Criar `packages/core/package.json`**

```json
{
  "name": "@constra/core",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "test": "vitest run",
    "lint": "oxlint"
  }
}
```

Criar `packages/core/vitest.config.ts` com `environment: 'node'` e `include: ['src/**/*.test.ts']`; copiar `.oxlintrc.json` da raiz do app pessoal para o core; criar `packages/core/tsconfig.json` com `strict`/`moduleResolution: "bundler"` compatível com o app (sem emitir build próprio).

- [ ] **Step 2: Mover os módulos puros com `git mv`**

Mover `types.ts`, `search.ts`, `stats.ts`, `sessionSubstitution.ts` e `sessionSubstitution.test.ts` de `apps/personal/src/lib/` para `packages/core/src/`. Ajustar imports internos do core para permanecerem relativos (`./types`). Criar `packages/core/src/index.ts` reexportando:

```ts
export * from './types'
export * from './search'
export * from './stats'
export * from './sessionSubstitution'
```

Adicionar `"@constra/core": "*"` às dependencies de `apps/personal/package.json` e rodar `npm install`.

- [ ] **Step 3: Atualizar os imports do app pessoal**

Atualizar todos os imports de `src/lib/types`, `src/lib/search`, `src/lib/stats` e `src/lib/sessionSubstitution` (incluindo `backup.test.ts`, `maintenance.test.ts` e `Session.test.tsx`) para `@constra/core`. Não deixar cópias antigas dos módulos em `apps/personal/src/lib/`.

Run: `rg -n "from '(\\.\\./)*lib/(types|search|stats|sessionSubstitution)|from '\\./(types|search|stats|sessionSubstitution)" apps/personal/src`
Expected: nenhuma ocorrência (ou apenas imports internos dentro de `packages/core`).

- [ ] **Step 4: Atualizar os scripts da raiz para incluir o core**

No `package.json` raiz, ajustar `lint` e `test` para rodar `packages/core` e `apps/personal` em sequência:

```json
"lint": "npm run lint --workspace @constra/core && npm run lint --workspace @constra/personal",
"test": "npm run test --workspace @constra/core && npm run test --workspace @constra/personal"
```

- [ ] **Step 5: Verificar core, app, lint e build**

Run: `npm run test --workspace @constra/core`
Expected: `sessionSubstitution.test.ts` com todos os testes passando (incluindo o teste de `setIndex` antigo e D>0/P=0).

Run: `npm test`
Expected: core + app pessoal passando; total continua 37 testes (4 arquivos no total, sendo 1 no core e 3 no app).

Run: `npm run lint`
Expected: exit 0, 0 erros e 0 warnings.

Run: `npm run build`
Expected: `tsc -b` e Vite do app pessoal passando; `@constra/core` resolvido sem erro; build/PWA inalterados.

Run: `git diff --check`
Expected: exit 0.

- [ ] **Step 6: Verificação do subagente**

Reportar arquivos movidos, imports atualizados, saída dos comandos e concerns; não commitar.

### Task 3: Ajustar deploy, README e fechamento da fase

**Files:**
- Modify: `Dockerfile`
- Modify: `README.md`
- Modify: `.gitignore` (se necessário)
- Verify: `packages/core/`, `apps/personal/`, `package.json`, `package-lock.json`

**Interfaces:**
- Produces: Dockerfile multi-stage funcionando com workspaces e documentação de como rodar/testar/buildar cada workspace.
- Consumes: estrutura criada nas Tasks 1 e 2.

- [ ] **Step 1: Atualizar o `Dockerfile` para o monorepo**

Copiar os `package.json` da raiz, de `apps/personal` e de `packages/core` antes do `npm ci`; depois copiar o restante do contexto e rodar `npm run build` na raiz. Copiar `apps/personal/dist` para o nginx e manter `nginx.conf` na raiz. Exemplo de estágio de build:

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY apps/personal/package.json apps/personal/
COPY packages/core/package.json packages/core/
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/personal/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

- [ ] **Step 2: Atualizar o README**

Documentar a estrutura `apps/personal` + `packages/core` + `docs/` e os comandos raiz `npm run dev`, `npm test`, `npm run lint`, `npm run build`. Remover referências antigas a rodar o app diretamente na raiz; manter instruções de PWA/instalação/deploy válidas.

- [ ] **Step 3: Verificar instalação limpa e build final**

Run: `npm ci`
Expected: instalação a partir da raiz usando o lockfile único, sem erro de workspace.

Run: `npm test && npm run lint && npm run build`
Expected: todos passando em sequência; 37 testes; lint 0/0; build pessoal limpo e PWA precache gerado.

Run: `npm audit --omit=dev --audit-level=moderate`
Expected: 0 vulnerabilidades.

Run: `git diff --check`
Expected: exit 0.

- [ ] **Step 4: Verificação do subagente**

Reportar Dockerfile/README atualizados, saída dos comandos e concerns; não commitar.

---

## Integração final (coordenador, após as 3 Tasks)

- [ ] Revisar os diffs acumulados e confirmar que o app pessoal não ganhou dependência/rota de Business.
- [ ] Rodar em sequência `npm test && npm run lint && npm run build` e `npm audit --omit=dev --audit-level=moderate`.
- [ ] Confirmar que `apps/personal/dist` e o precache PWA foram gerados.
- [ ] Reportar arquivos alterados, resultados e decisão de commit/push ao usuário.
