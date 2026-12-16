import { describe, expect, it } from 'vitest'
import type { RoutineItem, SetEntry, WorkoutSession } from './types'
import {
  canSubstituteExercise,
  getSubstitutionCandidates,
  substituteExerciseInSession,
} from './sessionSubstitution'

function item(exerciseId: string, targetSets: number, overrides: Partial<RoutineItem> = {}): RoutineItem {
  return { exerciseId, targetSets, targetReps: '8-12', ...overrides }
}

function setEntry(exerciseId: string, id: string, overrides: Partial<SetEntry> = {}): SetEntry {
  return {
    id,
    exerciseId,
    setIndex: 1,
    kind: 'normal',
    weight: 10,
    reps: 8,
    done: false,
    createdAt: 1,
    ...overrides,
  }
}

function makeSession(overrides: Partial<WorkoutSession> = {}): WorkoutSession {
  return { id: 'ws_1', routineName: 'Ficha', startedAt: 1, sets: [], ...overrides }
}

describe('session substitution eligibility', () => {
  it('lists_unique_planned_exercises_with_remaining_sets', () => {
    const session = makeSession({
      routineItems: [item('A', 3), item('B', 2), item('A', 5)],
      sets: [
        setEntry('A', 'a1', { done: true }),
        setEntry('A', 'a2', { done: true }),
        setEntry('A', 'a3'),
        setEntry('B', 'b1', { done: true }),
        setEntry('B', 'b2', { done: true }),
        setEntry('C', 'c1'),
      ],
    })

    expect(getSubstitutionCandidates(session)).toEqual([{ exerciseId: 'A', doneSets: 2, targetSets: 3 }])
  })

  it('counts_done_sets_of_any_kind', () => {
    const session = makeSession({
      routineItems: [item('A', 3)],
      sets: [
        setEntry('A', 'a1', { done: true, kind: 'warmup' }),
        setEntry('A', 'a2', { done: true, kind: 'normal' }),
      ],
    })

    expect(getSubstitutionCandidates(session)).toEqual([{ exerciseId: 'A', doneSets: 2, targetSets: 3 }])
  })

  it('returns_empty_candidates_when_all_planned_exercises_are_done', () => {
    const session = makeSession({
      routineItems: [item('A', 2)],
      sets: [setEntry('A', 'a1', { done: true }), setEntry('A', 'a2', { done: true })],
    })

    expect(getSubstitutionCandidates(session)).toEqual([])
  })

  it('returns_empty_candidates_when_session_finished', () => {
    const session = makeSession({
      routineItems: [item('A', 3)],
      sets: [setEntry('A', 'a1', { done: true })],
      finishedAt: 2,
    })

    expect(getSubstitutionCandidates(session)).toEqual([])
  })

  it('allows_substitution_only_when_open_target_is_new_and_source_can_remain', () => {
    const base = makeSession({
      routineItems: [item('A', 3)],
      sets: [setEntry('A', 'a1', { done: true })],
    })

    expect(canSubstituteExercise(base, 'Y')).toBe(true)
    expect(canSubstituteExercise({ ...base, finishedAt: 2 }, 'Y')).toBe(false)
    expect(canSubstituteExercise({ ...base, routineItems: [...(base.routineItems ?? []), item('Y', 3)] }, 'Y')).toBe(false)
    expect(canSubstituteExercise({ ...base, sets: [...base.sets, setEntry('Y', 'y1')] }, 'Y')).toBe(false)

    const noRemaining = makeSession({
      routineItems: [item('A', 1)],
      sets: [setEntry('A', 'a1', { done: true })],
    })
    expect(canSubstituteExercise(noRemaining, 'Y')).toBe(false)
  })
})

describe('substituteExerciseInSession', () => {
  it('replaces_exercise_at_same_position_when_no_sets_done', () => {
    const a = item('A', 3)
    const x = item('X', 4, { targetReps: '8-12', note: 'pesado' })
    const b = item('B', 2)
    const otherSet = setEntry('A', 'a1', {
      setIndex: 7,
      weight: 15,
      reps: 10,
      kind: 'warmup',
      done: true,
      createdAt: 9,
    })
    const xSet1 = setEntry('X', 'x1', {
      setIndex: 3,
      weight: 20,
      reps: 6,
      kind: 'normal',
      done: false,
      createdAt: 10,
    })
    const xSet2 = setEntry('X', 'x2', {
      setIndex: 5,
      weight: 22.5,
      reps: 8,
      kind: 'drop',
      done: false,
      createdAt: 11,
    })
    const session = makeSession({ routineItems: [a, x, b], sets: [otherSet, xSet1, xSet2] })

    expect(substituteExerciseInSession(session, 'X', 'Y')).toEqual({
      routineItems: [a, { ...x, exerciseId: 'Y' }, b],
      sets: [
        otherSet,
        { ...xSet1, exerciseId: 'Y', setIndex: 1 },
        { ...xSet2, exerciseId: 'Y', setIndex: 2 },
      ],
    })
    expect(session.routineItems).toEqual([a, x, b])
    expect(session.sets).toEqual([otherSet, xSet1, xSet2])
  })

  it('replaces_exercise_without_sets_in_same_position', () => {
    const a = item('A', 3)
    const x = item('X', 4, { targetReps: '10', note: 'meta' })
    const b = item('B', 2)
    const otherSet = setEntry('A', 'a1', { done: true })
    const session = makeSession({ routineItems: [a, x, b], sets: [otherSet] })

    expect(substituteExerciseInSession(session, 'X', 'Y')).toEqual({
      routineItems: [a, { ...x, exerciseId: 'Y' }, b],
      sets: [otherSet],
    })
  })

  it('splits_done_and_pending_sets_when_source_has_done_sets', () => {
    const a = item('A', 3)
    const x = item('X', 4, { targetReps: '6-8', note: 'pesado' })
    const b = item('B', 2)
    const otherSet = setEntry('A', 'a1', {
      setIndex: 2,
      weight: 40,
      reps: 10,
      done: true,
      createdAt: 2,
    })
    const xDone1 = setEntry('X', 'x1', {
      setIndex: 3,
      weight: 20,
      reps: 10,
      kind: 'warmup',
      done: true,
      createdAt: 3,
    })
    const xPending1 = setEntry('X', 'x2', {
      setIndex: 4,
      weight: 22.5,
      reps: 8,
      kind: 'normal',
      done: false,
      createdAt: 4,
    })
    const xDone2 = setEntry('X', 'x3', {
      setIndex: 5,
      weight: 25,
      reps: 6,
      kind: 'normal',
      done: true,
      createdAt: 5,
    })
    const xPending2 = setEntry('X', 'x4', {
      setIndex: 6,
      weight: 20,
      reps: 12,
      kind: 'drop',
      done: false,
      createdAt: 6,
    })
    const bSet = setEntry('B', 'b1', {
      setIndex: 1,
      weight: 50,
      reps: 5,
      done: false,
      createdAt: 7,
    })
    const session = makeSession({
      routineItems: [a, x, b],
      sets: [otherSet, xDone1, xPending1, xDone2, xPending2, bSet],
    })

    expect(substituteExerciseInSession(session, 'X', 'Y')).toEqual({
      routineItems: [
        a,
        { ...x, targetSets: 2 },
        { ...x, exerciseId: 'Y', targetSets: 2 },
        b,
      ],
      sets: [
        otherSet,
        { ...xDone1, exerciseId: 'X', setIndex: 1 },
        { ...xPending1, exerciseId: 'Y', setIndex: 1 },
        { ...xDone2, exerciseId: 'X', setIndex: 2 },
        { ...xPending2, exerciseId: 'Y', setIndex: 2 },
        bSet,
      ],
    })
  })

  it('uses_pending_count_as_minimum_target_for_substitute', () => {
    const x = item('X', 3)
    const sets = [
      setEntry('X', 'd1', { done: true }),
      setEntry('X', 'd2', { done: true }),
      setEntry('X', 'p1'),
      setEntry('X', 'p2'),
      setEntry('X', 'p3'),
    ]
    const session = makeSession({ routineItems: [x], sets })

    expect(substituteExerciseInSession(session, 'X', 'Y')?.routineItems).toEqual([
      { ...x, targetSets: 2 },
      { ...x, exerciseId: 'Y', targetSets: 3 },
    ])
  })

  it('consolidates_duplicate_source_items', () => {
    const xFirst = item('X', 4, { note: 'primeira' })
    const b = item('B', 2)
    const xDup = item('X', 6, { note: 'duplicada' })

    const withoutDone = makeSession({ routineItems: [xFirst, b, xDup], sets: [] })
    expect(substituteExerciseInSession(withoutDone, 'X', 'Y')?.routineItems).toEqual([
      { ...xFirst, exerciseId: 'Y' },
      b,
    ])

    const withDone = makeSession({
      routineItems: [xFirst, b, xDup],
      sets: [
        setEntry('X', 'done', { done: true }),
        setEntry('X', 'pending'),
      ],
    })
    expect(substituteExerciseInSession(withDone, 'X', 'Y')?.routineItems).toEqual([
      { ...xFirst, targetSets: 1 },
      { ...xFirst, exerciseId: 'Y', targetSets: 3 },
      b,
    ])
  })

  it('returns_null_for_ineligible_substitutions', () => {
    const base = makeSession({
      routineItems: [item('A', 3)],
      sets: [setEntry('A', 'a1', { done: true })],
    })

    expect(
      substituteExerciseInSession(makeSession({ routineItems: [], sets: [setEntry('X', 'x1')] }), 'X', 'Y'),
    ).toBeNull()
    expect(substituteExerciseInSession(base, 'A', 'A')).toBeNull()
    expect(
      substituteExerciseInSession(
        makeSession({ routineItems: [item('A', 3), item('Y', 3)], sets: [setEntry('A', 'a1', { done: true })] }),
        'A',
        'Y',
      ),
    ).toBeNull()
    expect(
      substituteExerciseInSession(
        makeSession({ routineItems: [item('A', 3)], sets: [setEntry('A', 'a1', { done: true }), setEntry('Y', 'y1')] }),
        'A',
        'Y',
      ),
    ).toBeNull()
    expect(
      substituteExerciseInSession(
        makeSession({
          routineItems: [item('A', 2)],
          sets: [setEntry('A', 'a1', { done: true }), setEntry('A', 'a2', { done: true })],
        }),
        'A',
        'Y',
      ),
    ).toBeNull()
  })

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

  it('returns_null_for_finished_session', () => {
    const session = makeSession({
      routineItems: [item('X', 4)],
      sets: [setEntry('X', 'x1')],
      finishedAt: 2,
    })

    expect(substituteExerciseInSession(session, 'X', 'Y')).toBeNull()
  })
})
