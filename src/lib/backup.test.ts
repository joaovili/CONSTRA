import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Exercise, Routine, RoutineItem, WorkoutSession } from './types'

const now = 1_700_000_000_000

function exercise(id: string, name: string, overrides: Partial<Exercise> = {}): Exercise {
  return {
    id,
    name,
    muscleGroup: 'Peito',
    equipment: 'Barra',
    unilateral: false,
    createdAt: now,
    ...overrides,
  }
}

function routine(items: RoutineItem[], overrides: Partial<Routine> = {}): Routine {
  return { id: 'rt_1', name: 'Ficha A', items, createdAt: now, updatedAt: now, ...overrides }
}

function session(items: RoutineItem[], overrides: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id: 'ws_1',
    routineId: 'rt_1',
    routineName: 'Ficha A',
    routineItems: items,
    startedAt: now,
    sets: [],
    ...overrides,
  }
}

const routineItems: RoutineItem[] = [
  { exerciseId: 'ex_supino', targetSets: 3, targetReps: '8-12' },
  { exerciseId: 'ex_remada', targetSets: 3, targetReps: '8-12' },
]

async function openFreshDatabase() {
  vi.resetModules()
  const { db } = await import('./db')
  await db.delete()
  db.close()
  vi.resetModules()
  const fresh = await import('./db')
  const backup = await import('./backup')
  return { db: fresh.db, ...backup }
}

describe('backup CSV de rotinas', () => {
  let context: Awaited<ReturnType<typeof openFreshDatabase>>

  beforeEach(async () => {
    context = await openFreshDatabase()
  })

  it('exporta uma linha por item e escapa virgula, aspas e quebra de linha', async () => {
    const { db, exportRoutinesCSV } = context
    await db.exercises.bulkAdd([exercise('ex_supino', 'Supino'), exercise('ex_remada', 'Remada')])
    await db.routines.add(
      routine(
        [
          {
            exerciseId: 'ex_supino',
            targetSets: 3,
            targetReps: '8-12',
            note: 'nota, com "aspas" e\nquebra',
          },
          { exerciseId: 'ex_remada', targetSets: 3, targetReps: '8-12' },
        ],
        { name: 'Push' },
      ),
    )

    const csv = await exportRoutinesCSV()
    expect(csv).toBe(
      [
        'rotina,exercicio,id_exercicio,grupo_muscular,equipamento,unilateral,series,reps,obs',
        'Push,Supino,ex_supino,Peito,Barra,nao,3,8-12,"nota, com ""aspas"" e\nquebra"',
        'Push,Remada,ex_remada,Peito,Barra,nao,3,8-12,',
      ].join('\n'),
    )
  })

  it('mescla rotina existente pelo nome e preserva as demais', async () => {
    const { db, importRoutinesCSV } = context
    await db.exercises.add(exercise('ex_supino', 'Supino'))
    await db.routines.bulkAdd([
      routine([{ exerciseId: 'ex_antigo', targetSets: 2, targetReps: '5' }], {
        id: 'rt_push',
        name: 'Push',
        createdAt: now - 1000,
        updatedAt: now - 1000,
      }),
      routine([{ exerciseId: 'ex_agacha', targetSets: 4, targetReps: '6' }], {
        id: 'rt_pernas',
        name: 'Pernas',
        createdAt: now - 1000,
        updatedAt: now - 1000,
      }),
    ])

    const csv =
      'rotina,exercicio,id_exercicio,grupo_muscular,equipamento,unilateral,series,reps,obs\n' +
      'Push,Supino,ex_supino,Peito,Barra,nao,4,10-12,'
    const result = await importRoutinesCSV(csv)

    expect(result.routines).toBe(1)
    const routines = await db.routines.toArray()
    expect(routines).toHaveLength(2)
    const push = await db.routines.get('rt_push')
    expect(push?.name).toBe('Push')
    expect(push?.createdAt).toBe(now - 1000)
    expect(push?.items).toEqual([{ exerciseId: 'ex_supino', targetSets: 4, targetReps: '10-12' }])
    const pernas = await db.routines.get('rt_pernas')
    expect(pernas?.items).toEqual([{ exerciseId: 'ex_agacha', targetSets: 4, targetReps: '6' }])
  })

  it('cria exercicio quando o nome nao existe e reutiliza quando existe', async () => {
    const { db, importRoutinesCSV } = context
    await db.exercises.add(exercise('ex_supino', 'Supino'))

    const csv =
      'rotina,exercicio,id_exercicio,grupo_muscular,equipamento,unilateral,series,reps,obs\n' +
      'Push,Supino,,Peito,Barra,nao,3,8-12,\n' +
      'Push,Rosca Direta,,Bíceps,Haltere,sim,3,10,'
    const first = await importRoutinesCSV(csv)

    expect(first).toEqual({ routines: 1, exercises: 1 })
    const exercises = await db.exercises.toArray()
    expect(exercises).toHaveLength(2)
    expect(exercises.find((e) => e.id === 'ex_supino')?.name).toBe('Supino')
    const created = exercises.find((e) => e.name === 'Rosca Direta')
    expect(created).toMatchObject({
      muscleGroup: 'Bíceps',
      equipment: 'Haltere',
      unilateral: true,
    })
    expect(created?.id).toMatch(/^ex_/)
    expect(created?.id).not.toBe('ex_supino')

    const push = (await db.routines.toArray()).find((r) => r.name === 'Push')
    expect(push?.items.map((it) => it.exerciseId)).toEqual(['ex_supino', created?.id])

    await db.routines.clear()
    const second = await importRoutinesCSV(csv)

    expect(second).toEqual({ routines: 1, exercises: 0 })
    expect(await db.exercises.count()).toBe(2)
    const secondPush = (await db.routines.toArray()).find((r) => r.name === 'Push')
    expect(secondPush?.items.map((it) => it.exerciseId)).toEqual(['ex_supino', created?.id])
  })

  it('recupera exercicio ausente usando id_exercicio sem inventar nome', async () => {
    const { db, exportRoutinesCSV, importRoutinesCSV } = context
    await db.exercises.bulkAdd([exercise('ex_supino', 'Supino'), exercise('ex_remada', 'Remada')])
    await db.routines.add(routine(routineItems))
    await db.sessions.add(
      session(routineItems, {
        sets: [
          {
            id: 'set_1',
            exerciseId: 'ex_supino',
            setIndex: 0,
            kind: 'normal',
            weight: 40,
            reps: 10,
            done: true,
            createdAt: now,
          },
        ],
      }),
    )

    const csv = await exportRoutinesCSV()
    const [header, ...data] = csv.split('\n')
    expect(data).toHaveLength(2)
    const reordered = [header, data[1], data[0]].join('\n')

    await db.exercises.clear()
    const result = await importRoutinesCSV(reordered)

    expect(result).toEqual({ routines: 1, exercises: 0 })
    const exercises = await db.exercises.toArray()
    expect(exercises).toHaveLength(2)
    expect(exercises.find((e) => e.id === 'ex_supino')?.name).toBe('Supino')
    expect(exercises.find((e) => e.id === 'ex_remada')?.name).toBe('Remada')

    const savedRoutine = (await db.routines.toArray())[0]
    expect(savedRoutine.items.map((it) => it.exerciseId)).toEqual(['ex_remada', 'ex_supino'])
    const savedSession = await db.sessions.get('ws_1')
    expect(savedSession?.routineItems?.map((it) => it.exerciseId)).toEqual([
      'ex_supino',
      'ex_remada',
    ])
    expect(savedSession?.sets[0].exerciseId).toBe('ex_supino')
  })

  it('remapeia id ausente para exercicio ascend existente pelo nome', async () => {
    const { db, importRoutinesCSV } = context
    await db.exercises.add(
      exercise('asc_supino', 'Supino', { source: 'ascend', gifUrl: 'https://example.test/supino.gif' }),
    )
    await db.routines.add(
      routine([{ exerciseId: 'ex_legacy', targetSets: 3, targetReps: '8-12' }], {
        id: 'rt_historico',
        name: 'Historico',
      }),
    )
    await db.sessions.add(
      session([{ exerciseId: 'ex_legacy', targetSets: 3, targetReps: '8-12' }], {
        routineId: 'rt_historico',
        routineName: 'Historico',
        sets: [
          {
            id: 'set_legacy',
            exerciseId: 'ex_legacy',
            setIndex: 0,
            kind: 'normal',
            weight: 30,
            reps: 8,
            done: true,
            createdAt: now,
          },
        ],
      }),
    )

    const csv =
      'rotina,exercicio,id_exercicio,grupo_muscular,equipamento,unilateral,series,reps,obs\n' +
      'Push,Supino,ex_legacy,Peito,Barra,nao,3,8-12,'
    const result = await importRoutinesCSV(csv)

    expect(result).toEqual({ routines: 1, exercises: 0 })
    const exercises = await db.exercises.toArray()
    expect(exercises).toHaveLength(1)
    expect(exercises[0].id).toBe('asc_supino')
    expect(await db.exercises.get('ex_legacy')).toBeUndefined()

    const historico = await db.routines.get('rt_historico')
    expect(historico?.items.map((it) => it.exerciseId)).toEqual(['asc_supino'])
    const push = (await db.routines.toArray()).find((r) => r.name === 'Push')
    expect(push?.items.map((it) => it.exerciseId)).toEqual(['asc_supino'])
    const savedSession = await db.sessions.get('ws_1')
    expect(savedSession?.sets[0].exerciseId).toBe('asc_supino')
    expect(savedSession?.routineItems?.map((it) => it.exerciseId)).toEqual(['asc_supino'])
  })

  it('importa cabecalho legado sem id_exercicio sem recuperacao posicional', async () => {
    const { db, importRoutinesCSV } = context
    await db.routines.add(
      routine([{ exerciseId: 'ex_antigo', targetSets: 3, targetReps: '8-12' }], {
        id: 'rt_historico',
        name: 'Historico',
      }),
    )
    await db.sessions.add(
      session([{ exerciseId: 'ex_antigo', targetSets: 3, targetReps: '8-12' }], {
        routineId: 'rt_historico',
        routineName: 'Historico',
      }),
    )

    const legacy =
      'rotina,exercicio,grupo_muscular,equipamento,unilateral,series,reps,obs\n' +
      'Push,Supino,Peito,Barra,nao,3,8-12,'
    const result = await importRoutinesCSV(legacy)

    expect(result).toEqual({ routines: 1, exercises: 1 })
    const exercises = await db.exercises.toArray()
    expect(exercises).toHaveLength(1)
    expect(exercises[0].name).toBe('Supino')
    expect(exercises[0].id).not.toBe('ex_antigo')
    expect(await db.exercises.get('ex_antigo')).toBeUndefined()

    const push = (await db.routines.toArray()).find((r) => r.name === 'Push')
    expect(push?.items[0].exerciseId).toBe(exercises[0].id)
    const historico = await db.routines.get('rt_historico')
    expect(historico?.items[0].exerciseId).toBe('ex_antigo')
    const savedSession = await db.sessions.get('ws_1')
    expect(savedSession?.routineItems?.[0].exerciseId).toBe('ex_antigo')
  })

  it('preserva ids no roundtrip exportar-importar', async () => {
    const { db, exportRoutinesCSV, importRoutinesCSV } = context
    await db.exercises.bulkAdd([
      exercise('ex_supino', 'Supino'),
      exercise('ex_remada', 'Remada', { muscleGroup: 'Costas' }),
    ])
    await db.routines.add(routine(routineItems))

    const csv = await exportRoutinesCSV()
    await db.routines.clear()
    await db.exercises.clear()
    const result = await importRoutinesCSV(csv)

    expect(result).toEqual({ routines: 1, exercises: 0 })
    const exercises = await db.exercises.toArray()
    expect(exercises.map((e) => e.id).sort()).toEqual(['ex_remada', 'ex_supino'])
    expect(await db.exercises.get('ex_supino')).toMatchObject({
      name: 'Supino',
      muscleGroup: 'Peito',
      equipment: 'Barra',
    })
    expect(await db.exercises.get('ex_remada')).toMatchObject({
      name: 'Remada',
      muscleGroup: 'Costas',
    })
    const savedRoutine = (await db.routines.toArray())[0]
    expect(savedRoutine.items.map((it) => it.exerciseId)).toEqual(['ex_supino', 'ex_remada'])
  })

  it('protege formula e desfaz protecao no roundtrip', async () => {
    const { db, exportRoutinesCSV, importRoutinesCSV } = context
    await db.exercises.bulkAdd([exercise('ex_1', '+Supino'), exercise('ex_2', 'Remada')])
    await db.routines.bulkAdd([
      routine(
        [{ exerciseId: 'ex_1', targetSets: 3, targetReps: '@reps', note: '\t-obs' }],
        { id: 'rt_1', name: '=cmd' },
      ),
      routine(
        [{ exerciseId: 'ex_2', targetSets: 3, targetReps: '8-12', note: '\r@cr' }],
        { id: 'rt_2', name: '-Pernas' },
      ),
    ])

    const csv = await exportRoutinesCSV()
    expect(csv).toContain("'=cmd")
    expect(csv).toContain("'+Supino")
    expect(csv).toContain("'@reps")
    expect(csv).toContain("'\t-obs")
    expect(csv).toContain("'-Pernas")
    expect(csv).toContain("'\r@cr")

    await db.routines.clear()
    await db.exercises.clear()
    await importRoutinesCSV(csv)

    expect((await db.exercises.get('ex_1'))?.name).toBe('+Supino')
    expect((await db.exercises.get('ex_2'))?.name).toBe('Remada')
    const routines = await db.routines.toArray()
    const cmd = routines.find((r) => r.name === '=cmd')
    expect(cmd?.items[0]).toEqual({
      exerciseId: 'ex_1',
      targetSets: 3,
      targetReps: '@reps',
      note: '\t-obs',
    })
    const pernas = routines.find((r) => r.name === '-Pernas')
    expect(pernas?.items[0]).toEqual({
      exerciseId: 'ex_2',
      targetSets: 3,
      targetReps: '8-12',
      note: '\r@cr',
    })
  })

  it('nao protege texto normal nem series/id', async () => {
    const { db, exportRoutinesCSV } = context
    await db.exercises.add(exercise('ex_1', 'Supino'))
    await db.routines.add(
      routine([{ exerciseId: 'ex_1', targetSets: 3, targetReps: '8-12' }], { name: 'Push' }),
    )

    const csv = await exportRoutinesCSV()
    expect(csv).toContain('Push')
    expect(csv).toContain('8-12')
    expect(csv).toContain('ex_1')
    expect(csv).not.toContain("'ex_1")
  })
})
