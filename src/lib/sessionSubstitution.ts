import type { RoutineItem, SetEntry, WorkoutSession } from './types'

export interface SubstitutionCandidate {
  exerciseId: string
  doneSets: number
  targetSets: number
}

export interface SessionSubstitutionPatch {
  routineItems: RoutineItem[]
  sets: SetEntry[]
}

export function getSubstitutionCandidates(session: WorkoutSession): SubstitutionCandidate[] {
  if (session.finishedAt) return []
  const seen = new Set<string>()
  const candidates: SubstitutionCandidate[] = []
  for (const item of session.routineItems ?? []) {
    if (seen.has(item.exerciseId)) continue
    seen.add(item.exerciseId)
    const doneSets = session.sets.filter((set) => set.exerciseId === item.exerciseId && set.done).length
    if (doneSets < item.targetSets) {
      candidates.push({ exerciseId: item.exerciseId, doneSets, targetSets: item.targetSets })
    }
  }
  return candidates
}

export function canSubstituteExercise(session: WorkoutSession, targetExerciseId: string): boolean {
  if (session.finishedAt) return false
  if ((session.routineItems ?? []).some((item) => item.exerciseId === targetExerciseId)) return false
  if (session.sets.some((set) => set.exerciseId === targetExerciseId)) return false
  return getSubstitutionCandidates(session).length > 0
}

export function substituteExerciseInSession(
  session: WorkoutSession,
  fromExerciseId: string,
  toExerciseId: string,
): SessionSubstitutionPatch | null {
  if (session.finishedAt) return null
  if (fromExerciseId === toExerciseId) return null

  const items = session.routineItems ?? []
  const first = items.find((item) => item.exerciseId === fromExerciseId)
  if (!first) return null
  if (items.some((item) => item.exerciseId === toExerciseId)) return null
  if (session.sets.some((set) => set.exerciseId === toExerciseId)) return null

  const doneCount = session.sets.filter((set) => set.exerciseId === fromExerciseId && set.done).length
  if (doneCount >= first.targetSets) return null
  const pendingCount = session.sets.filter((set) => set.exerciseId === fromExerciseId && !set.done).length

  const routineItems: RoutineItem[] = []
  if (doneCount === 0) {
    let placed = false
    for (const item of items) {
      if (item.exerciseId === fromExerciseId) {
        if (!placed) {
          routineItems.push({ ...first, exerciseId: toExerciseId })
          placed = true
        }
        continue
      }
      routineItems.push(item)
    }
  } else {
    const remaining = Math.max(first.targetSets - doneCount, pendingCount)
    let placed = false
    for (const item of items) {
      if (item.exerciseId !== fromExerciseId) {
        routineItems.push(item)
        continue
      }
      if (!placed) {
        routineItems.push({ ...first, targetSets: doneCount })
        routineItems.push({ ...first, exerciseId: toExerciseId, targetSets: remaining })
        placed = true
      }
    }
  }

  let doneIndex = 0
  let pendingIndex = 0
  const sets = session.sets.map((set) => {
    if (set.exerciseId !== fromExerciseId) return set
    if (set.done) {
      doneIndex += 1
      return { ...set, setIndex: doneIndex }
    }
    pendingIndex += 1
    return { ...set, exerciseId: toExerciseId, setIndex: pendingIndex }
  })

  return { routineItems, sets }
}
