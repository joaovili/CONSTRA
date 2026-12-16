import { db } from './db'
import type { Exercise, RoutineItem, SetEntry } from './types'

const LEGACY_REMAP_KEY = 'ascend-legacy-exercise-remap-v1'

let repairPromise: Promise<void> | null = null

/** Reparo idempotente: remove duplicados e reconecta histórico/rotinas. Roda 1x. */
export function repairData(): Promise<void> {
  if (!repairPromise) repairPromise = runRepair()
  return repairPromise
}

function normalizeAscendMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

function exerciseMatchKey(exercise: Exercise): string {
  return `${normalizeAscendMatchText(exercise.name)}|${exercise.muscleGroup}|${exercise.equipment}`
}

function remapItems(items: RoutineItem[], remap: Map<string, string>): RoutineItem[] {
  let changed = false
  const mapped = items.map((item) => {
    const to = remap.get(item.exerciseId)
    if (!to || to === item.exerciseId) return item
    changed = true
    return { ...item, exerciseId: to }
  })
  return changed ? mapped : items
}

function remapSets(sets: SetEntry[], remap: Map<string, string>): SetEntry[] {
  let changed = false
  const mapped = sets.map((item) => {
    const to = remap.get(item.exerciseId)
    if (!to || to === item.exerciseId) return item
    changed = true
    return { ...item, exerciseId: to }
  })
  return changed ? mapped : sets
}

async function runRepair(): Promise<void> {
  await db.transaction('rw', [db.exercises, db.routines, db.sessions, db.meta], async () => {
    if (!(await db.meta.get(LEGACY_REMAP_KEY))) {
      const exercises = await db.exercises.toArray()
      const ascendByKey = new Map<string, Exercise[]>()
      for (const exercise of exercises) {
        if (exercise.source !== 'ascend') continue
        const key = exerciseMatchKey(exercise)
        const candidates = ascendByKey.get(key)
        if (candidates) candidates.push(exercise)
        else ascendByKey.set(key, [exercise])
      }

      const remap = new Map<string, string>()
      const toDelete: string[] = []
      for (const exercise of exercises) {
        if (exercise.builtin !== true || exercise.source === 'ascend') continue
        const candidates = ascendByKey.get(exerciseMatchKey(exercise)) ?? []
        if (candidates.length !== 1) continue
        remap.set(exercise.id, candidates[0].id)
        toDelete.push(exercise.id)
      }

      if (remap.size > 0) {
        for (const routine of await db.routines.toArray()) {
          const items = remapItems(routine.items, remap)
          if (items !== routine.items) await db.routines.update(routine.id, { items })
        }
        for (const session of await db.sessions.toArray()) {
          const sets = remapSets(session.sets, remap)
          const routineItems = session.routineItems ? remapItems(session.routineItems, remap) : undefined
          if (sets === session.sets && routineItems === session.routineItems) continue
          await db.sessions.update(session.id, {
            ...(sets !== session.sets ? { sets } : {}),
            ...(routineItems !== undefined && routineItems !== session.routineItems ? { routineItems } : {}),
          })
        }
        await db.exercises.bulkDelete(toDelete)
      }

      await db.meta.put({ id: LEGACY_REMAP_KEY, at: Date.now() })
    }

    if (await db.meta.get('repair-v2')) return

    // O usuário deve começar sem rotinas: remove os templates embutidos que
    // vinham semeados em versões anteriores (rotinas criadas por ele ficam).
    const builtinRoutines = await db.routines.filter((r) => r.builtin === true).toArray()
    if (builtinRoutines.length > 0) {
      const ids = new Set(builtinRoutines.map((r) => r.id))
      for (const s of await db.sessions.toArray()) {
        // Só solta o link: a estrutura do treino vive em session.routineItems.
        if (s.routineId && ids.has(s.routineId)) await db.sessions.update(s.id, { routineId: undefined })
      }
      await db.routines.bulkDelete(builtinRoutines.map((r) => r.id))
    }

    await db.meta.put({ id: 'repair-v2', at: Date.now() })
  })
}
