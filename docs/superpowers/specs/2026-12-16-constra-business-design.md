# CONSTRA Business — Design

**Status:** aprovada — implementação pendente
**Data:** 2026-12-16
**Repositório:** CONSTRA
**Plano de implementação:** `docs/superpowers/plans/2026-12-16-constra-business-fase-1-monorepo.md` — aprovado, pendente de execução

## Intenção

Criar o **CONSTRA Business** como um produto separado do CONSTRA pessoal, para treinadores autônomos e academias: cadastrar alunos, montar e atribuir planos de treino, acompanhar frequência e evolução de cargas e controlar matrícula/plano/vigência — sem processar pagamentos.

O **CONSTRA pessoal** continua sendo o logbook local, offline, single-user e sem backend que já existe. Ele não deve ficar mais pesado nem passar a exigir conta. O Business é outro produto dentro do mesmo monorepo, compartilhando o catálogo de exercícios e a lógica de domínio que fizer sentido.

## O que o usuário quer

- Eu, como treinador, quero montar os treinos das minhas alunas e atribuir um plano a elas.
- A aluna quer abrir o app no próprio celular, escolher qual treino do plano vai fazer naquele dia e registrar séries, cargas e repetições — inclusive sem internet.
- Eu quero acompanhar quais dias ela treinou, se faltou e compensou em outro dia, e ver a evolução das cargas para decidir ajustes no treino.
- A academia quer cadastrar alunos e treinadores, controlar matrícula, plano, status de pagamento e vigência, podendo bloquear o acesso manualmente se precisar.
- O produto precisa atender treinador independente e academia desde o início, com isolamento total entre clientes.

## Goals

- Manter o CONSTRA pessoal 100% local e sem backend.
- Entregar um PWA offline-first e mobile-first para aluno e treinador.
- Suportar dois tipos de espaço: academia (com gestor e treinadores) e treinador independente (que é gestor do próprio espaço).
- Permitir que o treinador crie treinos, monte planos com meta semanal de frequência e atribua alunos.
- Permitir que o aluno escolha livremente qual treino do plano fazer a cada sessão.
- Registrar séries/cargas/reps do aluno localmente e sincronizar com a nuvem.
- Dar ao treinador um painel de acompanhamento: calendário de treinos, adesão à meta semanal, faltas/compensações e evolução de carga por exercício.
- Permitir gestão de matrícula: plano contratado, pago/não pago, validade e bloqueio opcional de acesso.
- Garantir isolamento de dados por academia/espaço e por treinador/aluno.

## Non-goals

- Processar pagamentos, emitir cobrança, Pix, cartão, nota fiscal ou conciliação financeira.
- Bloquear acesso automaticamente por plano vencido ou não pago.
- Agenda com dias fixos da semana; o aluno escolhe quando e qual treino do plano fazer.
- Chat, mensagens em tempo real, videochamada ou comunidade.
- App nativo para App Store/Play Store; o canal inicial é PWA.
- Marketplace público de treinadores ou planos.
- White-label por academia no primeiro momento.
- Substituir ou exigir login no CONSTRA pessoal.

## Anti-goals (o que faria o projeto falhar)

- Deixar o app pessoal dependente de internet, conta ou Supabase.
- Misturar dados de academias, treinadores ou alunos.
- Perder séries registradas offline por conflito de sincronização.
- Transformar o Business em um ERP financeiro antes de validar o fluxo de treino.
- Fazer o aluno depender de sinal dentro da academia.

## Approach escolhido

Foram considerados três caminhos:

1. App Business separado + Supabase.
2. **Monorepo com núcleo compartilhado desde o início + Supabase (escolhido).**
3. App único com modo Business.

O caminho escolhido mantém o CONSTRA pessoal isolado, mas compartilha desde já o que é comum: catálogo de exercícios, tipos, busca, estatísticas e lógica de sessão/substituição. O custo é uma reorganização inicial do repositório, aceita para evitar duplicação e facilitar a evolução dos dois produtos.

### Estrutura do monorepo

- `apps/personal` — o CONSTRA atual, movido para cá mantendo comportamento local/offline.
- `apps/business` — PWA do Business, com rotas e experiência por papel (gestor, treinador, aluno).
- `packages/core` — tipos, catálogo de exercícios, busca, estatísticas e lógica pura compartilhada.
- `supabase/` — migrations SQL, políticas RLS e funções do backend do Business.
- Raiz com npm workspaces e scripts para desenvolver, testar, fazer build e publicar cada app.

O app pessoal continua podendo ser publicado separadamente (Vercel/Railway); o Business terá seu próprio deploy de frontend e um projeto Supabase.

## Papéis e permissões

### Academia (tenant)

- **Dono/gestor**: gerencia a academia, cria/convida treinadores, cadastra alunos, atribui ou altera matrícula/plano/status/validade, bloqueia e desbloqueia acesso, vê todos os treinadores e alunos da academia.
- **Treinador da academia**: vê e acompanha apenas os alunos atribuídos a ele; cria treinos, planos e atribui planos aos seus alunos; não altera matrícula, status de pagamento, validade nem bloqueio de acesso.
- **Aluno**: vê apenas o próprio plano, histórico e dados; registra treinos; não vê outros alunos nem informações administrativas.
- **Biblioteca de treinos**: cada treinador tem sua biblioteca própria; o gestor tem leitura dos treinos da academia, mas não edita treinos de outro treinador no primeiro release. Biblioteca compartilhada entre treinadores fica fora do v1.
- **Exercícios personalizados**: cada treinador pode criar exercícios próprios; o gestor da academia pode criar exercícios do espaço visíveis aos treinadores da academia; o treinador independente é dono do próprio espaço. Todos convivem com o catálogo compartilhado, que continua somente leitura.
- **Progresso**: o gestor pode consultar, somente leitura, o progresso dos alunos da sua academia; a edição de treinos/planos continua com o treinador responsável.

### Treinador independente

- É o **dono/gestor do próprio espaço**: pode cadastrar alunos, atribuir planos, gerenciar matrícula/status/validade e bloquear acesso, além de montar treinos e acompanhar progresso.
- Pode convidar alunos por link/convite ou cadastrá-los diretamente.

### Regras de vínculo

- A academia pode cadastrar o aluno diretamente ou o treinador pode enviar um convite/link; ao aceitar, o aluno fica vinculado à academia e ao treinador que o convidou.
- Um aluno pertence a um espaço (academia ou treinador independente) e tem um treinador responsável.
- O gestor pode transferir/remanejar um aluno entre treinadores da mesma academia.
- Bloqueio de acesso é uma ação explícita do gestor/dono (ou do treinador independente), nunca automática por vencimento ou status de pagamento.
- A identidade do aluno é global (conta de usuário); o histórico pertence ao aluno. Ao sair/arquivar, o histórico é preservado e o aluno pode ser arquivado ou bloqueado; transferência entre espaços diferentes fica fora do v1.

## Modelo de domínio inicial

Os nomes finais de tabelas/campos ficam para o plano de implementação, mas o desenho precisa contemplar:

- **Espaço/tenant**: academia ou espaço de treinador independente.
- **Perfil/Membership**: usuário autenticado, papel no espaço (gestor, treinador) e vínculo com o espaço.
- **Aluno**: dados de identificação, espaço, treinador responsável, situação (ativo/arquivado) e flag de acesso bloqueado.
- **Matrícula/Plano do aluno**: nome do plano contratado, status pago/não pago, data de validade, observações e histórico de alterações; sem integração de pagamento.
- **Treino/rotina**: título, itens (exercício, séries, reps, observação) e metadados de autoria/atualização.
- **Exercício personalizado**: exercício criado por treinador ou pela academia, com campos equivalentes aos do catálogo (nome, grupo, equipamento, unilateral etc.), escopo de tenant/treinador e sincronização para os alunos que tenham treinos/planos usando esse exercício.
- **Plano de treino do aluno**: conjunto de treinos atribuídos, meta semanal de dias (ex.: 3, 4, 5) e status ativo; o aluno pode escolher qualquer treino desse conjunto a cada sessão.
- **Sessão de treino**: cópia congelada do treino escolhido (como no CONSTRA pessoal), aluno, plano, início/fim e séries com carga/reps/feito.
- **Histórico de progresso**: sessões e séries do aluno, agregadas por exercício para evolução de carga, e por semana para frequência/adesão.

## Regras de acompanhamento

- **Semana**: segunda a domingo, no fuso local do aluno; cada semana é independente, sem dívida entre semanas.
- **Meta semanal**: número de dias distintos com pelo menos uma sessão no plano, no fuso local do aluno (ex.: 4 dias). O aluno pode treinar em qualquer dia; dias de descanso não são fixos; duas sessões no mesmo dia contam como um dia para a meta.
- **Faltas e compensações**: a adesão é derivada da meta semanal e dos dias distintos treinados. Se o aluno treinou menos dias que a meta, a semana fica abaixo da meta; se treinou a meta em outros dias (inclusive em dias que seriam descanso), a semana conta como meta batida. O calendário mostra os dias treinados, a quantidade de dias e o status da semana.
- **Evolução de carga**: para cada exercício do aluno, mostrar histórico de carga máxima, volume e 1RM estimado (reaproveitando a lógica de estatísticas do núcleo), com filtro por período e comparação entre sessões; o treinador usa isso para ajustar o treino.
- **Correções**: o aluno pode corrigir uma sessão/série registrada por ele; edições e exclusões lógicas usam `updated_at` e tombstones na sincronização. Não é um histórico append-only rígido.
- **Sessão**: o aluno vê o plano ativo, escolhe o treino, registra as séries; a sessão herda a cópia do treino no momento em que começou, para que mudanças posteriores do treinador não alterem o histórico registrado.

## Offline-first e sincronização

- **Aluno e treinador** usam PWA com banco local Dexie e escrita local imediata; o app continua utilizável sem conexão.
- **Fila de sincronização**: alterações locais entram em uma outbox e são enviadas ao Supabase quando houver conectividade; o app também puxa mudanças do servidor ao abrir, voltar ao primeiro plano ou reconectar.
- **Autoridade por tipo de dado**:
  - Estruturas do espaço (academia, treinadores, alunos, matrícula, planos, treinos e bloqueio) são geridas pelo treinador/gestor e sincronizadas aos alunos; conflitos de edição são resolvidos por `updated_at` mais recente.
  - Sessões e séries são criadas pelo aluno, editáveis por ele, e sincronizadas por merge de id com `updated_at`/tombstones; o treinador não edita séries do aluno.
- **Bloqueio de acesso**: bloqueio é total. Quando o status sincroniza, o aluno não vê o plano nem inicia treinos e vê uma tela de acesso bloqueado; o histórico local não é apagado. Offline, vale o último estado conhecido até a próxima sincronização; sessões já gravadas antes de o bloqueio chegar ao aparelho permanecem locais e são preservadas, sem descartar séries já registradas.
- **Catálogo e exercícios personalizados**: o catálogo base compartilhado é somente leitura; exercícios personalizados criados por treinador/academia ficam no Supabase com RLS por tenant/treinador e são sincronizados ao aluno quando usados em seus treinos/planos.
- **Autenticação**: Supabase Auth para gestor, treinador e aluno. O aluno entra por convite/link ou por cadastro feito pela academia; acesso ao espaço é vinculado ao tenant e ao treinador responsável.
- **Segurança**: Row Level Security no PostgreSQL para isolar tenant, treinador e aluno; nunca confiar em filtro apenas no cliente. Chaves anon do frontend são públicas; nenhuma chave de serviço no app.
- **PWA**: service worker precarrega o app e assets; dados locais continuam disponíveis offline; o app do aluno deve continuar funcionando no celular durante o treino mesmo sem rede.

## Stack e decisões técnicas iniciais

- React 19 + TypeScript 6 + Vite 8 + Tailwind + React Router + Dexie + vite-plugin-pwa, como o CONSTRA atual.
- Supabase (Auth + PostgreSQL + RLS + APIs) como backend do Business; sem servidor próprio no primeiro momento.
- Vitest + Testing Library + fake-indexeddb para testes; testes de RLS/SQL no backend.
- O catálogo de exercícios e os GIFs continuam os mesmos do CONSTRA pessoal, compartilhados por `packages/core`/assets.
- Sem gateway de pagamento; status de pagamento e validade são dados administrativos.

## Fases de entrega sugeridas

1. Reestruturar o monorepo preservando o app pessoal e seus testes.
2. Fundação do Business: autenticação, espaços, papéis, RLS e estrutura de dados.
3. Gestão de alunos/matrícula/plano/vigência/bloqueio para gestor e treinador independente.
4. Treinos e planos: treinador cria, atribui e o aluno escolhe o treino do plano.
5. App do aluno offline-first: registro de sessão/séries e sincronização.
6. Painel do treinador mobile-first: calendário, adesão semanal e evolução de cargas.
7. Endurecimento de sincronização, testes de isolamento, convites e piloto com as 2 alunas.

## Critérios de sucesso

- O CONSTRA pessoal continua funcionando offline, local e sem conta, com os testes atuais passando.
- Uma academia/gestor consegue criar treinadores, cadastrar alunos, registrar plano/status/validade e bloquear/desbloquear acesso.
- Um treinador independente consegue fazer o mesmo no próprio espaço.
- Um treinador vê apenas seus alunos e o gestor vê todos os da sua academia; alunos de espaços diferentes nunca se enxergam.
- Um aluno consegue escolher qualquer treino do plano atribuído, registrar uma sessão completa offline e sincronizar depois sem perder séries.
- O treinador consegue abrir o aluno e ver dias treinados, meta semanal/compensações e evolução de carga por exercício.
- Um treinador ou uma academia consegue criar exercícios personalizados do seu escopo e usá-los em treinos/planos atribuídos.
- Nenhum fluxo do Business exige pagamento dentro do app.

## Decisões deixadas ao builder

- Layout visual e padrões de componentes do Business.
- Estrutura exata das tabelas, políticas RLS e mecanismo fino de sync/outbox.
- Mecanismo de convite (link mágico, código ou e-mail) e detalhes de onboarding.
- Estratégia de deploy do frontend e dos projetos Supabase (dev/prod).
