import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Exercise, Routine, RoutineItem, SetEntry, WorkoutSession } from './types'

const now = 1_700_000_000_000

function ascendExercise(id: string, name: string, overrides: Partial<Exercise> = {}): Exercise {
  return {
    id,
    name,
    muscleGroup: 'Peito',
    equipment: 'Barra',
    unilateral: false,
    builtin: true,
    source: 'ascend',
    ascendId: `asc_${id}`,
    createdAt: now,
    ...overrides,
  }
}

function legacySeed(id: string, name: string, overrides: Partial<Exercise> = {}): Exercise {
  return {
    id,
    name,
    muscleGroup: 'Ombros',
    equipment: 'Haltere',
    unilateral: false,
    builtin: true,
    createdAt: now,
    ...overrides,
  }
}

function routine(items: RoutineItem[]): Routine {
  return { id: 'rt_1', name: 'Ficha A', items, createdAt: now, updatedAt: now }
}

function session(items: RoutineItem[], sets: SetEntry[]): WorkoutSession {
  return {
    id: 'ws_1',
    routineId: 'rt_1',
    routineName: 'Ficha A',
    routineItems: items,
    startedAt: now,
    sets,
  }
}

function setFor(exerciseId: string, id = 'set_1', overrides: Partial<SetEntry> = {}): SetEntry {
  return {
    id,
    exerciseId,
    setIndex: 1,
    kind: 'normal',
    weight: 12.5,
    reps: 10,
    done: true,
    createdAt: now,
    ...overrides,
  }
}

async function openFreshDatabase() {
  vi.resetModules()
  const { db } = await import('./db')
  await db.delete()
  db.close()
  vi.resetModules()
  const fresh = await import('./db')
  const { repairData } = await import('./maintenance')
  return { db: fresh.db, repairData }
}

describe('repairData migration', () => {
  let context: Awaited<ReturnType<typeof openFreshDatabase>>

  beforeEach(async () => {
    context = await openFreshDatabase()
  })

  it('preserves_unmarked_user_exercise_even_when_key_matches_ascend', async () => {
    const { db, repairData } = context

    await db.exercises.bulkAdd([
      {
        id: 'ex_asc_supino',
        name: 'Supino Reto',
        muscleGroup: 'Peito',
        equipment: 'Barra',
        unilateral: false,
        builtin: true,
        source: 'ascend',
        ascendId: 'asc_supino',
        createdAt: now,
      },
      {
        id: 'ex_custom_supino',
        name: ' supino   reto ',
        muscleGroup: 'Peito',
        equipment: 'Barra',
        unilateral: false,
        createdAt: now + 1,
      },
    ])
    await db.routines.add({
      id: 'rt_1',
      name: 'Ficha A',
      items: [{ exerciseId: 'ex_custom_supino', targetSets: 3, targetReps: '8-12', note: 'nota' }],
      createdAt: now,
      updatedAt: now,
    })
    await db.sessions.add({
      id: 'ws_1',
      routineId: 'rt_1',
      routineName: 'Ficha A',
      routineItems: [{ exerciseId: 'ex_custom_supino', targetSets: 3, targetReps: '8-12' }],
      startedAt: now,
      sets: [
        {
          id: 'set_1',
          exerciseId: 'ex_custom_supino',
          setIndex: 1,
          kind: 'normal',
          weight: 40,
          reps: 8,
          done: true,
          createdAt: now,
        },
      ],
    })
    await db.meta.bulkAdd([
      { id: 'repair-v2', at: now },
    ])

    await repairData()

    expect(await db.exercises.get('ex_custom_supino')).toMatchObject({
      id: 'ex_custom_supino',
      name: ' supino   reto ',
    })
    expect((await db.routines.get('rt_1'))?.items[0].exerciseId).toBe('ex_custom_supino')
    const saved = await db.sessions.get('ws_1')
    expect(saved?.routineItems?.[0].exerciseId).toBe('ex_custom_supino')
    expect(saved?.sets[0].exerciseId).toBe('ex_custom_supino')
  })

  it('remaps_unique_builtin_match_in_routines_snapshots_and_sets', async () => {
    const { db, repairData } = context
    const mappedItems: RoutineItem[] = [
      { exerciseId: 'ex_legacy_elev', targetSets: 4, targetReps: '10', note: 'pesado' },
      { exerciseId: 'ex_other', targetSets: 3, targetReps: '8-12' },
    ]
    const mappedSets: SetEntry[] = [
      setFor('ex_legacy_elev', 'set_1', { weight: 12.5, reps: 10 }),
      setFor('ex_other', 'set_2', { setIndex: 2, kind: 'drop', weight: 8, reps: 12, done: false }),
    ]

    await db.exercises.bulkAdd([
      ascendExercise('ex_asc_elev', 'Elevação Lateral', { muscleGroup: 'Ombros', equipment: 'Haltere' }),
      legacySeed('ex_legacy_elev', '  ELEVACAO   lateral ', {
        muscleGroup: 'Ombros',
        equipment: 'Haltere',
      }),
      { id: 'ex_other', name: 'Rosca Direta', muscleGroup: 'Bíceps', equipment: 'Barra', unilateral: false, createdAt: now },
    ])
    const beforeRoutine = routine(mappedItems)
    const beforeSession = session(mappedItems, mappedSets)
    await db.routines.add(beforeRoutine)
    await db.sessions.add(beforeSession)
    await db.meta.bulkAdd([
      { id: 'base-ascend-purge', at: now },
      { id: 'repair-v2', at: now },
    ])

    await repairData()

    expect(await db.exercises.get('ex_legacy_elev')).toBeUndefined()
    expect(await db.exercises.get('ex_asc_elev')).toMatchObject({ id: 'ex_asc_elev' })
    expect(await db.routines.get('rt_1')).toEqual({
      ...beforeRoutine,
      items: [
        { ...mappedItems[0], exerciseId: 'ex_asc_elev' },
        mappedItems[1],
      ],
    })
    expect(await db.sessions.get('ws_1')).toEqual({
      ...beforeSession,
      routineItems: [
        { ...mappedItems[0], exerciseId: 'ex_asc_elev' },
        mappedItems[1],
      ],
      sets: [
        { ...mappedSets[0], exerciseId: 'ex_asc_elev' },
        mappedSets[1],
      ],
    })
    expect(await db.meta.get('ascend-legacy-exercise-remap-v1')).toBeTruthy()
  })

  it('preserves_builtin_without_match', async () => {
    const { db, repairData } = context
    const items: RoutineItem[] = [{ exerciseId: 'ex_legacy_no_match', targetSets: 3, targetReps: '8' }]

    await db.exercises.bulkAdd([
      ascendExercise('ex_asc_supino', 'Supino Reto'),
      legacySeed('ex_legacy_no_match', 'Supino Desconhecido', { muscleGroup: 'Peito', equipment: 'Barra' }),
    ])
    await db.routines.add(routine(items))
    await db.sessions.add(session(items, [setFor('ex_legacy_no_match')]))
    await db.meta.bulkAdd([
      { id: 'base-ascend-purge', at: now },
      { id: 'repair-v2', at: now },
    ])

    await repairData()

    expect(await db.exercises.get('ex_legacy_no_match')).toMatchObject({ id: 'ex_legacy_no_match' })
    expect((await db.routines.get('rt_1'))?.items[0].exerciseId).toBe('ex_legacy_no_match')
    const saved = await db.sessions.get('ws_1')
    expect(saved?.routineItems?.[0].exerciseId).toBe('ex_legacy_no_match')
    expect(saved?.sets[0].exerciseId).toBe('ex_legacy_no_match')
    expect(await db.meta.get('ascend-legacy-exercise-remap-v1')).toBeTruthy()
  })

  it('preserves_builtin_with_ambiguous_match', async () => {
    const { db, repairData } = context
    const items: RoutineItem[] = [{ exerciseId: 'ex_legacy_ambiguous', targetSets: 3, targetReps: '10' }]

    await db.exercises.bulkAdd([
      ascendExercise('ex_asc_remada_a', 'Remada Baixa', { muscleGroup: 'Costas', equipment: 'Cabo' }),
      ascendExercise('ex_asc_remada_b', 'Remada Baixa', { muscleGroup: 'Costas', equipment: 'Cabo' }),
      legacySeed('ex_legacy_ambiguous', ' remada   baixa ', { muscleGroup: 'Costas', equipment: 'Cabo' }),
    ])
    await db.routines.add(routine(items))
    await db.sessions.add(session(items, [setFor('ex_legacy_ambiguous')]))
    await db.meta.bulkAdd([
      { id: 'base-ascend-purge', at: now },
      { id: 'repair-v2', at: now },
    ])

    await repairData()

    expect(await db.exercises.get('ex_legacy_ambiguous')).toMatchObject({ id: 'ex_legacy_ambiguous' })
    expect((await db.routines.get('rt_1'))?.items[0].exerciseId).toBe('ex_legacy_ambiguous')
    const saved = await db.sessions.get('ws_1')
    expect(saved?.routineItems?.[0].exerciseId).toBe('ex_legacy_ambiguous')
    expect(saved?.sets[0].exerciseId).toBe('ex_legacy_ambiguous')
    expect(await db.meta.get('ascend-legacy-exercise-remap-v1')).toBeTruthy()
  })

  it('rolls_back_references_and_marker_when_migration_fails', async () => {
    const { db, repairData } = context
    const items: RoutineItem[] = [{ exerciseId: 'ex_legacy_rollback', targetSets: 4, targetReps: '8' }]

    await db.exercises.bulkAdd([
      ascendExercise('ex_asc_rollback', 'Elevação Lateral', { muscleGroup: 'Ombros', equipment: 'Haltere' }),
      legacySeed('ex_legacy_rollback', 'elevacao lateral', { muscleGroup: 'Ombros', equipment: 'Haltere' }),
    ])
    await db.routines.add(routine(items))
    await db.sessions.add(session(items, [setFor('ex_legacy_rollback')]))
    await db.meta.bulkAdd([
      { id: 'base-ascend-purge', at: now },
      { id: 'repair-v2', at: now },
    ])

    vi.spyOn(db.sessions, 'update').mockRejectedValueOnce(new Error('falha forçada'))
    await expect(repairData()).rejects.toThrow('falha forçada')

    expect(await db.exercises.get('ex_legacy_rollback')).toMatchObject({ id: 'ex_legacy_rollback' })
    expect((await db.routines.get('rt_1'))?.items[0].exerciseId).toBe('ex_legacy_rollback')
    const saved = await db.sessions.get('ws_1')
    expect(saved?.routineItems?.[0].exerciseId).toBe('ex_legacy_rollback')
    expect(saved?.sets[0].exerciseId).toBe('ex_legacy_rollback')
    expect(await db.meta.get('ascend-legacy-exercise-remap-v1')).toBeUndefined()
  })

  it('is_idempotent_after_module_reload', async () => {
    const { db, repairData } = context
    const items: RoutineItem[] = [{ exerciseId: 'ex_legacy_elev', targetSets: 3, targetReps: '10' }]

    await db.exercises.bulkAdd([
      ascendExercise('ex_asc_elev', 'Elevação Lateral', { muscleGroup: 'Ombros', equipment: 'Haltere' }),
      legacySeed('ex_legacy_elev', 'Elevacao lateral', { muscleGroup: 'Ombros', equipment: 'Haltere' }),
    ])
    await db.routines.add(routine(items))
    await db.sessions.add(session(items, [setFor('ex_legacy_elev')]))
    await db.meta.bulkAdd([
      { id: 'base-ascend-purge', at: now },
      { id: 'repair-v2', at: now },
    ])

    await repairData()
    const beforeReload = {
      exerciseCount: await db.exercises.count(),
      routine: await db.routines.get('rt_1'),
      session: await db.sessions.get('ws_1'),
      marker: await db.meta.get('ascend-legacy-exercise-remap-v1'),
    }

    db.close()
    vi.resetModules()
    const fresh = await import('./db')
    const { repairData: repairAgain } = await import('./maintenance')
    await repairAgain()

    expect(await fresh.db.exercises.count()).toBe(beforeReload.exerciseCount)
    expect(await fresh.db.routines.get('rt_1')).toEqual(beforeReload.routine)
    expect(await fresh.db.sessions.get('ws_1')).toEqual(beforeReload.session)
    expect(await fresh.db.meta.get('ascend-legacy-exercise-remap-v1')).toEqual(beforeReload.marker)
    fresh.db.close()
  })

  it('preserves_unmarked_user_exercise_with_both_old_markers_present', async () => {
    const { db, repairData } = context
    const items: RoutineItem[] = [{ exerciseId: 'ex_custom_old_markers', targetSets: 3, targetReps: '10' }]

    await db.exercises.bulkAdd([
      ascendExercise('ex_asc_supino', 'Supino Reto'),
      {
        id: 'ex_custom_old_markers',
        name: ' supino   reto ',
        muscleGroup: 'Peito',
        equipment: 'Barra',
        unilateral: false,
        createdAt: now + 1,
      },
    ])
    await db.routines.add(routine(items))
    await db.sessions.add(session(items, [setFor('ex_custom_old_markers')]))
    await db.meta.bulkAdd([
      { id: 'base-ascend-purge', at: now },
      { id: 'repair-v2', at: now },
    ])

    await repairData()

    expect(await db.exercises.get('ex_custom_old_markers')).toMatchObject({ id: 'ex_custom_old_markers' })
    expect((await db.routines.get('rt_1'))?.items[0].exerciseId).toBe('ex_custom_old_markers')
    const saved = await db.sessions.get('ws_1')
    expect(saved?.routineItems?.[0].exerciseId).toBe('ex_custom_old_markers')
    expect(saved?.sets[0].exerciseId).toBe('ex_custom_old_markers')
    expect(await db.meta.get('ascend-legacy-exercise-remap-v1')).toBeTruthy()
  })

  it('preserves_custom_and_unmatched_builtin_records_without_repair_v2_marker', async () => {
    const { db, repairData } = context
    const items: RoutineItem[] = [
      { exerciseId: 'ex_custom_dup', targetSets: 3, targetReps: '8-12' },
      { exerciseId: 'ex_seed_dup', targetSets: 4, targetReps: '6' },
    ]
    const sets: SetEntry[] = [
      setFor('ex_custom_dup', 'set_1'),
      setFor('ex_seed_dup', 'set_2', { setIndex: 2 }),
    ]

    await db.exercises.bulkAdd([
      {
        id: 'ex_custom_dup',
        name: 'Supino Reto',
        muscleGroup: 'Peito',
        equipment: 'Barra',
        unilateral: false,
        createdAt: now,
      },
      legacySeed('ex_seed_dup', 'supino reto', { muscleGroup: 'Peito', equipment: 'Barra' }),
    ])
    await db.routines.add(routine(items))
    await db.sessions.add(session(items, sets))
    await db.meta.add({ id: 'base-ascend-purge', at: now })

    await repairData()

    expect(await db.exercises.get('ex_custom_dup')).toMatchObject({ id: 'ex_custom_dup' })
    expect(await db.exercises.get('ex_seed_dup')).toMatchObject({ id: 'ex_seed_dup' })
    expect((await db.routines.get('rt_1'))?.items).toEqual(items)
    const saved = await db.sessions.get('ws_1')
    expect(saved?.routineItems).toEqual(items)
    expect(saved?.sets).toEqual(sets)
    expect(await db.meta.get('ascend-legacy-exercise-remap-v1')).toBeTruthy()
  })
})
