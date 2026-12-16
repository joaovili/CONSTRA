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

  // Renumeração: os novos índices são atribuídos em ordem crescente do setIndex
  // antigo, com empates resolvidos pela posição original no array. Séries feitas
  // recebem 1..D em X e séries pendentes recebem 1..P em Y; a ordem dos objetos
  // no array de saída é preservada.
  const nextIndexByArrayIndex = new Map<number, number>()
  const assignIndexes = (entries: { set: SetEntry; arrayIndex: number }[]) => {
    const ordered = [...entries].sort(
      (a, b) => a.set.setIndex - b.set.setIndex || a.arrayIndex - b.arrayIndex,
    )
    ordered.forEach(({ arrayIndex }, position) => {
      nextIndexByArrayIndex.set(arrayIndex, position + 1)
    })
  }
  const doneEntries: { set: SetEntry; arrayIndex: number }[] = []
  const pendingEntries: { set: SetEntry; arrayIndex: number }[] = []
  session.sets.forEach((set, arrayIndex) => {
    if (set.exerciseId !== fromExerciseId) return
    if (set.done) doneEntries.push({ set, arrayIndex })
    else pendingEntries.push({ set, arrayIndex })
  })
  assignIndexes(doneEntries)
  assignIndexes(pendingEntries)

  const sets = session.sets.map((set, index) => {
    if (set.exerciseId !== fromExerciseId) return set
    const setIndex = nextIndexByArrayIndex.get(index) ?? set.setIndex
    if (set.done) return { ...set, setIndex }
    return { ...set, exerciseId: toExerciseId, setIndex }
  })

  return { routineItems, sets }
}
