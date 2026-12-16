import { db } from './db'
import {
  MUSCLE_GROUPS,
  uid,
  type Equipment,
  type Exercise,
  type MuscleGroup,
  type Routine,
  type RoutineItem,
} from './types'

const EQUIPMENT: Equipment[] = ['Barra', 'Haltere', 'Máquina', 'Cabo', 'Peso corporal', 'Kettlebell', 'Outro']

const HEADER = ['rotina', 'exercicio', 'id_exercicio', 'grupo_muscular', 'equipamento', 'unilateral', 'series', 'reps', 'obs']

export interface ImportResult {
  routines: number
  exercises: number
}

function escapeCSV(value: unknown): string {
  const s = value == null ? '' : String(value)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// Caracteres que fazem Excel/Sheets interpretarem a célula como fórmula.
const FORMULA_START = /^ *[=+\-@\t\r]/

/** Prefixa com apóstrofo textos que começariam uma fórmula na planilha. */
function sanitizeFormula(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value
}

/** Remove o apóstrofo protetor adicionado por `sanitizeFormula` no roundtrip. */
function unescapeFormula(value: string): string {
  return /^' *[=+\-@\t\r]/.test(value) ? value.slice(1) : value
}

/** Célula textual exportada: sanitiza fórmula e escapa aspas/quebras para CSV. */
function textCSV(value: unknown): string {
  return escapeCSV(sanitizeFormula(value == null ? '' : String(value)))
}

function normalizeHeader(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_')
}

function parseCSV(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const s = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += c
      }
    } else if (c === '"') {
      quoted = true
    } else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += c
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

/** Exporta as fichas de treino (rotinas + exercícios alvo) em CSV, uma linha por exercício. */
export async function exportRoutinesCSV(): Promise<string> {
  const [routines, exercises] = await Promise.all([db.routines.toArray(), db.exercises.toArray()])
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const lines = [HEADER.join(',')]
  for (const routine of routines.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))) {
    for (const item of routine.items) {
      const ex = byId.get(item.exerciseId)
      lines.push(
        [
          textCSV(routine.name),
          textCSV(ex?.name ?? ''),
          escapeCSV(item.exerciseId),
          textCSV(ex?.muscleGroup ?? ''),
          textCSV(ex?.equipment ?? ''),
          ex?.unilateral ? 'sim' : 'nao',
          String(item.targetSets),
          textCSV(item.targetReps),
          textCSV(item.note ?? ''),
        ].join(','),
      )
    }
  }
  return lines.join('\n')
}

/**
 * Importa fichas de treino a partir de um CSV. Mescla por nome de rotina:
 * rotinas com o mesmo nome são atualizadas, as demais são preservadas.
 * Exercícios são reaproveitados pelo nome ou criados quando não existem.
 */
export async function importRoutinesCSV(text: string): Promise<ImportResult> {
  const rows = parseCSV(text).filter((r) => r.some((c) => c.trim() !== ''))
  if (rows.length < 2) throw new Error('CSV vazio')

  const header = rows[0].map(normalizeHeader)
  const iRoutine = header.indexOf('rotina')
  const iExercise = header.indexOf('exercicio')
  if (iRoutine < 0 || iExercise < 0) throw new Error('Cabeçalho inválido: faltam as colunas "rotina" e "exercicio"')
  const iExerciseId = header.indexOf('id_exercicio')
  const iGroup = header.indexOf('grupo_muscular')
  const iEquipment = header.indexOf('equipamento')
  const iUnilateral = header.indexOf('unilateral')
  const iSets = header.indexOf('series')
  const iReps = header.indexOf('reps')
  const iNote = header.indexOf('obs')

  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '')
  // Campos textuais podem vir com o apóstrofo protetor de fórmula; removê-lo
  // mantém o roundtrip e evita que ele vire parte do nome/observação.
  const textCell = (r: string[], i: number) => unescapeFormula(cell(r, i))

  const groups = new Map<string, { name: string; rows: string[][] }>()
  for (const r of rows.slice(1)) {
    const name = textCell(r, iRoutine)
    const exercise = textCell(r, iExercise)
    if (!name || !exercise) continue
    const key = name.toLowerCase()
    let group = groups.get(key)
    if (!group) {
      group = { name, rows: [] }
      groups.set(key, group)
    }
    group.rows.push(r)
  }
  if (groups.size === 0) throw new Error('Nenhuma ficha encontrada no CSV')

  // Antes de importar, recupera exercícios que existiam no histórico. As
  // rotinas/treinos guardam só o `exerciseId`; a coluna `id_exercicio` do CSV
  // reconstrói id → metadados e recria o exercício com o MESMO id. Assim
  // histórico e rotinas religam sozinhos, mesmo com linhas reordenadas.
  await recoverMissingExercises(groups, { iExercise, iGroup, iEquipment, iUnilateral, iExerciseId })

  let createdExercises = 0
  await db.transaction('rw', [db.exercises, db.routines], async () => {
    const exercises = await db.exercises.toArray()
    const exerciseByName = new Map<string, Exercise>()
    for (const e of exercises) {
      const keys = [e.name]
      // CSVs antigos traziam o nome em inglês.
      if (e.nameEn) keys.push(e.nameEn)
      for (const raw of keys) {
        const key = raw.trim().toLowerCase()
        const current = exerciseByName.get(key)
        // A base embutida (com GIF) vence exercícios recuperados/criados.
        if (!current || e.source === 'ascend') exerciseByName.set(key, e)
      }
    }
    const routines = await db.routines.toArray()
    const routineByName = new Map(routines.map((r) => [r.name.trim().toLowerCase(), r]))

    for (const { name, rows: groupRows } of groups.values()) {
      const items: RoutineItem[] = []
      for (const r of groupRows) {
        const exerciseName = textCell(r, iExercise)
        const exerciseKey = exerciseName.toLowerCase()
        let exercise = exerciseByName.get(exerciseKey)
        if (!exercise) {
          const group = textCell(r, iGroup)
          const equipment = textCell(r, iEquipment)
          const unilateral = cell(r, iUnilateral).toLowerCase()
          exercise = {
            id: uid('ex_'),
            name: exerciseName,
            muscleGroup: (MUSCLE_GROUPS as string[]).includes(group) ? (group as MuscleGroup) : 'Corpo todo',
            equipment: (EQUIPMENT as string[]).includes(equipment) ? (equipment as Equipment) : 'Outro',
            unilateral: ['sim', 's', '1', 'true', 'verdadeiro', 'yes'].includes(unilateral),
            createdAt: Date.now(),
          }
          await db.exercises.add(exercise)
          exerciseByName.set(exerciseKey, exercise)
          createdExercises++
        }
        const sets = parseInt(cell(r, iSets), 10)
        const note = textCell(r, iNote)
        items.push({
          exerciseId: exercise.id,
          targetSets: Number.isFinite(sets) && sets > 0 ? sets : 3,
          targetReps: textCell(r, iReps),
          ...(note ? { note } : {}),
        })
      }

      const existing = routineByName.get(name.toLowerCase())
      if (existing) {
        await db.routines.update(existing.id, { items, updatedAt: Date.now() })
      } else {
        const now = Date.now()
        const routine: Routine = { id: uid('rt_'), name, items, createdAt: now, updatedAt: now }
        await db.routines.add(routine)
        routineByName.set(name.toLowerCase(), routine)
      }
    }
  })

  return { routines: groups.size, exercises: createdExercises }
}

interface CsvColumns {
  iExercise: number
  iGroup: number
  iEquipment: number
  iUnilateral: number
  iExerciseId: number
}

/**
 * Recria exercícios perdidos a partir do CSV, preservando o `id` original.
 * Monta `id → metadados` diretamente pela coluna `id_exercicio` de cada linha
 * do CSV — sem depender da ordem/quantidade de itens das rotinas ou treinos.
 * Se a coluna não existir (CSV legado), não tenta recuperar por posição.
 */
async function recoverMissingExercises(
  groups: Map<string, { name: string; rows: string[][] }>,
  cols: CsvColumns,
): Promise<void> {
  if (cols.iExerciseId < 0) return
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '')
  const textCell = (r: string[], i: number) => unescapeFormula(cell(r, i))
  const recovered = new Map<string, { name: string; group: string; equipment: string; unilateral: string }>()

  for (const { rows: csvRows } of groups.values()) {
    for (const row of csvRows) {
      const id = cell(row, cols.iExerciseId)
      const name = textCell(row, cols.iExercise)
      if (!id || !name || recovered.has(id)) continue
      recovered.set(id, {
        name,
        group: textCell(row, cols.iGroup),
        equipment: textCell(row, cols.iEquipment),
        unilateral: cell(row, cols.iUnilateral),
      })
    }
  }
  if (recovered.size === 0) return

  const exercises = await db.exercises.toArray()
  const existingIds = new Set(exercises.map((e) => e.id))
  // Nome do CSV que já existe na base embutida: remapeia o id antigo para o
  // exercício do catálogo (com GIF) em vez de criar uma cópia sem mídia.
  const byName = new Map<string, Exercise>()
  for (const e of exercises) {
    const keys = [e.name]
    if (e.nameEn) keys.push(e.nameEn)
    for (const raw of keys) {
      const key = raw.trim().toLowerCase()
      if (!byName.has(key) || e.source === 'ascend') byName.set(key, e)
    }
  }

  const remap = new Map<string, string>()
  const toAdd: Exercise[] = []
  for (const [id, info] of recovered) {
    if (existingIds.has(id)) continue
    const match = byName.get(info.name.trim().toLowerCase())
    if (match) {
      remap.set(id, match.id)
      continue
    }
    toAdd.push({
      id,
      name: info.name,
      muscleGroup: (MUSCLE_GROUPS as string[]).includes(info.group) ? (info.group as MuscleGroup) : 'Corpo todo',
      equipment: (EQUIPMENT as string[]).includes(info.equipment) ? (info.equipment as Equipment) : 'Outro',
      unilateral: ['sim', 's', '1', 'true', 'verdadeiro', 'yes'].includes(info.unilateral.toLowerCase()),
      createdAt: Date.now(),
    })
  }
  if (toAdd.length > 0) await db.exercises.bulkAdd(toAdd)
  if (remap.size === 0) return

  const mapId = (id: string) => remap.get(id) ?? id
  await db.transaction('rw', [db.routines, db.sessions], async () => {
    for (const r of await db.routines.toArray()) {
      const items = r.items.map((it) => ({ ...it, exerciseId: mapId(it.exerciseId) }))
      if (items.some((it, i) => it.exerciseId !== r.items[i].exerciseId)) {
        await db.routines.update(r.id, { items, updatedAt: Date.now() })
      }
    }
    for (const s of await db.sessions.toArray()) {
      const sets = s.sets.map((st) => ({ ...st, exerciseId: mapId(st.exerciseId) }))
      const routineItems = s.routineItems?.map((it) => ({ ...it, exerciseId: mapId(it.exerciseId) }))
      if (sets.some((st, i) => st.exerciseId !== s.sets[i].exerciseId) || routineItems?.some((it, i) => it.exerciseId !== s.routineItems?.[i].exerciseId)) {
        await db.sessions.update(s.id, { sets, ...(routineItems ? { routineItems } : {}) })
      }
    }
  })
}

export function downloadFile(filename: string, content: string, mime = 'text/csv') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
