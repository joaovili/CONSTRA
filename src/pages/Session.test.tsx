// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { RestTimerProvider } from '../lib/RestTimerProvider'
import { db } from '../lib/db'
import type { Exercise, RoutineItem, SetEntry, WorkoutSession } from '../lib/types'
import SessionPage from './Session'

const now = 1_700_000_000_000

function exercise(id: string, name: string): Exercise {
  return {
    id,
    name,
    muscleGroup: id === 'ex_supino' ? 'Peito' : 'Costas',
    equipment: 'Barra',
    unilateral: false,
    createdAt: now,
  }
}

function setEntry(
  exerciseId: string,
  id: string,
  setIndex: number,
  overrides: Partial<SetEntry> = {},
): SetEntry {
  return {
    id,
    exerciseId,
    setIndex,
    kind: 'normal',
    weight: 40,
    reps: 10,
    done: false,
    createdAt: now,
    ...overrides,
  }
}

interface SeedOptions {
  routineItems?: RoutineItem[]
  sets?: SetEntry[]
  finishedAt?: number
}

async function seedSession(options: SeedOptions = {}): Promise<WorkoutSession> {
  await db.delete()
  await db.open()
  await db.exercises.bulkAdd([exercise('ex_supino', 'Supino Reto'), exercise('ex_remada', 'Remada')])
  const session: WorkoutSession = {
    id: 'ws_1',
    routineName: 'Push',
    routineItems: options.routineItems ?? [
      { exerciseId: 'ex_supino', targetSets: 3, targetReps: '8-12' },
    ],
    startedAt: now,
    finishedAt: options.finishedAt,
    sets: options.sets ?? [
      setEntry('ex_supino', 'set_supino_1', 1, { done: true }),
      setEntry('ex_supino', 'set_supino_2', 2),
      setEntry('ex_supino', 'set_supino_3', 3),
    ],
  }
  await db.sessions.add(session)
  return session
}

function renderSession() {
  return render(
    <RestTimerProvider>
      <MemoryRouter initialEntries={['/sessao/ws_1']}>
        <Routes>
          <Route path="/sessao/:id" element={<SessionPage />} />
        </Routes>
      </MemoryRouter>
    </RestTimerProvider>,
  )
}

async function openAddPanel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Adicionar ou substituir exercício/i }))
  return screen.findByPlaceholderText('Buscar exercício...')
}

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 0))
  localStorage.clear()
  await db.delete()
  db.close()
})

describe('SessionPage substituição de exercício', () => {
  it('mostra o botao Adicionar ou substituir exercicio', async () => {
    await seedSession()
    renderSession()

    expect(
      await screen.findByRole('button', { name: /Adicionar ou substituir exercício/i }),
    ).toBeInTheDocument()
  })

  it('mostra Adicionar e Substituir nos resultados elegiveis', async () => {
    await seedSession()
    const user = userEvent.setup()
    renderSession()

    await openAddPanel(user)

    expect(
      await screen.findByRole('button', { name: 'Adicionar Remada à sessão' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Substituir exercício por Remada' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Adicionar Supino Reto à sessão' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Substituir exercício por Supino Reto' }),
    ).not.toBeInTheDocument()
  })

  it('substitui X por Y, persiste sets e routineItems e fecha o painel', async () => {
    await seedSession()
    const user = userEvent.setup()
    renderSession()

    await openAddPanel(user)
    await user.click(await screen.findByRole('button', { name: 'Substituir exercício por Remada' }))
    expect(
      await screen.findByText('Substituir qual exercício por Remada?'),
    ).toBeInTheDocument()

    const panel = screen.getByText('Substituir qual exercício por Remada?').parentElement
    if (!panel) throw new Error('Painel de substituição não encontrado')
    await user.click(within(panel).getByRole('button', { name: /Supino Reto/ }))

    await waitFor(async () => {
      const saved = await db.sessions.get('ws_1')
      expect(saved?.routineItems).toEqual([
        { exerciseId: 'ex_supino', targetSets: 1, targetReps: '8-12' },
        { exerciseId: 'ex_remada', targetSets: 2, targetReps: '8-12' },
      ])
      expect(saved?.sets.map((s) => [s.exerciseId, s.setIndex])).toEqual([
        ['ex_supino', 1],
        ['ex_remada', 1],
        ['ex_remada', 2],
      ])
    })

    expect(screen.queryByPlaceholderText('Buscar exercício...')).not.toBeInTheDocument()
    expect(screen.queryByText('Substituir qual exercício por Remada?')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Adicionar ou substituir exercício/i }),
    ).toBeInTheDocument()
    expect(await screen.findByText('Remada')).toBeInTheDocument()
  })

  it('nao oferece Substituir para sessao encerrada', async () => {
    await seedSession({ finishedAt: now + 3_600_000 })
    const user = userEvent.setup()
    renderSession()

    expect(await screen.findByText('Treino concluído')).toBeInTheDocument()
    await openAddPanel(user)

    expect(
      await screen.findByRole('button', { name: 'Adicionar Remada à sessão' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Substituir exercício por/ }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Substituir/)).not.toBeInTheDocument()
  })

  it('mostra estado vazio quando nenhum exercicio planejado e elegivel', async () => {
    const seeded = await seedSession()
    const user = userEvent.setup()
    renderSession()

    await openAddPanel(user)
    await user.click(await screen.findByRole('button', { name: 'Substituir exercício por Remada' }))
    const panel = screen.getByText('Substituir qual exercício por Remada?').parentElement
    if (!panel) throw new Error('Painel de substituição não encontrado')
    expect(within(panel).getByRole('button', { name: /Supino Reto/ })).toBeInTheDocument()

    await act(async () => {
      await db.sessions.update('ws_1', {
        sets: seeded.sets.map((s) => ({ ...s, done: true })),
      })
    })

    expect(
      await within(panel).findByText('Nenhum exercício planejado restante para substituir.'),
    ).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: /Supino Reto/ })).not.toBeInTheDocument()
    await waitFor(async () => {
      const saved = await db.sessions.get('ws_1')
      expect(saved?.sets.every((s) => s.done)).toBe(true)
    })
  })

  it('mostra erro de substituicao dentro do painel e limpa ao voltar', async () => {
    await seedSession()
    const user = userEvent.setup()
    renderSession()

    await openAddPanel(user)
    await user.click(await screen.findByRole('button', { name: 'Substituir exercício por Remada' }))
    const heading = await screen.findByText('Substituir qual exercício por Remada?')
    const panel = heading.parentElement
    if (!panel) throw new Error('Painel de substituição não encontrado')

    // Torna a substituição inválida: Remada passa a existir na sessão.
    await act(async () => {
      await db.sessions.update('ws_1', {
        routineItems: [
          { exerciseId: 'ex_supino', targetSets: 3, targetReps: '8-12' },
          { exerciseId: 'ex_remada', targetSets: 3, targetReps: '8-12' },
        ],
      })
    })
    await within(panel).findByRole('button', { name: /Remada/ })

    await user.click(within(panel).getByRole('button', { name: /Supino Reto/ }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Não foi possível substituir este exercício.')
    expect(panel).toContainElement(alert)

    await user.click(within(panel).getByRole('button', { name: 'Voltar para busca' }))
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
    expect(screen.queryByText('Não foi possível substituir este exercício.')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
