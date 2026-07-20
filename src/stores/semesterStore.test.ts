import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Semester } from '@/lib/database.types'
import { getLocalDateString } from '@/lib/date'

const db = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  tables: {} as Record<string, Record<string, unknown>[]>,
  inserted: [] as Array<{ table: string; row: Record<string, unknown> }>,
  deleted: [] as Array<{ table: string; id: string }>,
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: db.from,
    rpc: db.rpc,
  },
}))

import { useSemesterStore } from '@/stores/semesterStore'
import { useAttendanceStore } from '@/stores/attendanceStore'
import { usePlacementStore } from '@/stores/placementStore'

const SEM1: Semester = {
  id: 'sem-1',
  user_id: 'user-1',
  name: 'Semester 1',
  start_date: '2026-01-05',
  end_date: '2026-05-30',
  is_active: false,
  created_at: '2026-01-01T00:00:00.000Z',
}

const SEM2: Semester = {
  id: 'sem-2',
  user_id: 'user-1',
  name: 'Semester 2',
  start_date: '2026-07-20',
  end_date: null,
  is_active: true,
  created_at: '2026-07-20T00:00:00.000Z',
}

const SEM3: Semester = {
  id: 'sem-3',
  user_id: 'user-1',
  name: 'Semester 3',
  start_date: '2026-07-20',
  end_date: null,
  is_active: true,
  created_at: '2026-07-20T00:00:00.000Z',
}

const makeSelectChain = (table: string) => {
  const chain = {
    eq: vi.fn(),
    in: vi.fn(),
    order: vi.fn(async () => ({ data: db.tables[table] ?? [], error: null })),
    maybeSingle: vi.fn(async () => ({ data: (db.tables[table] ?? [])[0] ?? null, error: null })),
    single: vi.fn(async () => ({ data: (db.tables[table] ?? [])[0] ?? null, error: null })),
  }
  chain.eq.mockReturnValue(chain)
  chain.in.mockReturnValue(chain)
  return chain
}

const makeInsertChain = (table: string) => {
  const chain = {
    select: vi.fn(),
    single: vi.fn(async () => ({
      data: { id: `new-${table}-1`, ...db.inserted.at(-1)?.row },
      error: null,
    })),
  }
  chain.select.mockReturnValue(chain)
  return chain
}

beforeEach(() => {
  db.tables = {}
  db.inserted.length = 0
  db.deleted.length = 0
  db.from.mockReset()
  db.rpc.mockReset()
  db.from.mockImplementation((table: string) => ({
    select: vi.fn(() => makeSelectChain(table)),
    insert: vi.fn((row: Record<string, unknown>) => {
      db.inserted.push({ table, row })
      return makeInsertChain(table)
    }),
    update: vi.fn(() => ({
      eq: vi.fn(async () => ({ data: null, error: null })),
    })),
    delete: vi.fn(() => ({
      eq: vi.fn(async (_col: string, val: string) => {
        db.deleted.push({ table, id: val })
        return { data: null, error: null }
      }),
    })),
  }))
  useSemesterStore.setState({
    semesters: [],
    activeSemesterId: null,
    viewingSemesterId: null,
    loading: false,
    error: null,
  })
  useAttendanceStore.getState().reset()
  usePlacementStore.getState().reset()
})

describe('semesterStore', () => {
  it('creates "Semester 1" when the user has no semesters', async () => {
    await useSemesterStore.getState().initialize('user-1')

    expect(db.inserted.some(r => r.table === 'semesters' && r.row.is_active === true)).toBe(true)
    expect(useSemesterStore.getState().activeSemesterId).toBe('new-semesters-1')
    expect(useSemesterStore.getState().viewingSemesterId).toBe('new-semesters-1')
    expect(useAttendanceStore.getState().semesterId).toBe('new-semesters-1')
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })

  it('keeps a persisted archive selection and marks data stores read-only', async () => {
    db.tables.semesters = [SEM2, SEM1]
    useSemesterStore.setState({ viewingSemesterId: 'sem-1' })

    await useSemesterStore.getState().initialize('user-1')

    expect(useSemesterStore.getState().activeSemesterId).toBe('sem-2')
    expect(useSemesterStore.getState().viewingSemesterId).toBe('sem-1')
    expect(useAttendanceStore.getState().semesterId).toBe('sem-1')
    expect(useAttendanceStore.getState().readOnly).toBe(true)
    expect(usePlacementStore.getState().readOnly).toBe(true)
  })

  it('falls back to the active semester when the persisted viewing id is gone', async () => {
    db.tables.semesters = [SEM2]
    useSemesterStore.setState({ viewingSemesterId: 'sem-deleted' })

    await useSemesterStore.getState().initialize('user-1')

    expect(useSemesterStore.getState().viewingSemesterId).toBe('sem-2')
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })

  it('startNewSemester calls the RPC and resets the data stores', async () => {
    db.tables.semesters = [SEM2]
    useSemesterStore.setState({ semesters: [SEM2], activeSemesterId: 'sem-2', viewingSemesterId: 'sem-2' })
    useAttendanceStore.setState({ semesterId: 'sem-2' })
    db.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      expect(fn).toBe('start_new_semester')
      expect(args).toEqual({ p_name: 'Semester 3' })
      return { data: SEM3, error: null }
    })

    const ok = await useSemesterStore.getState().startNewSemester('Semester 3')

    expect(ok).toBe(true)
    const state = useSemesterStore.getState()
    expect(state.activeSemesterId).toBe('sem-3')
    expect(state.viewingSemesterId).toBe('sem-3')
    expect(state.semesters.find(s => s.id === 'sem-2')?.is_active).toBe(false)
    expect(state.semesters.find(s => s.id === 'sem-2')?.end_date).toBe(getLocalDateString())
    expect(useAttendanceStore.getState().semesterId).toBe('sem-3')
    expect(useAttendanceStore.getState().subjects).toEqual([])
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })

  it('restoreSemester flips the active flag and loads it editable', async () => {
    db.tables.semesters = [SEM2, SEM1]
    useSemesterStore.setState({ semesters: [SEM2, SEM1], activeSemesterId: 'sem-2', viewingSemesterId: 'sem-2' })
    db.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      expect(fn).toBe('set_active_semester')
      expect(args).toEqual({ p_semester_id: 'sem-1' })
      return { data: null, error: null }
    })

    const ok = await useSemesterStore.getState().restoreSemester('sem-1')

    expect(ok).toBe(true)
    const state = useSemesterStore.getState()
    expect(state.activeSemesterId).toBe('sem-1')
    expect(state.viewingSemesterId).toBe('sem-1')
    expect(state.semesters.find(s => s.id === 'sem-1')?.is_active).toBe(true)
    expect(state.semesters.find(s => s.id === 'sem-2')?.is_active).toBe(false)
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })

  it('deleteSemester refuses to delete the active semester', async () => {
    useSemesterStore.setState({ semesters: [SEM2], activeSemesterId: 'sem-2', viewingSemesterId: 'sem-2' })

    const ok = await useSemesterStore.getState().deleteSemester('sem-2')

    expect(ok).toBe(false)
    expect(db.deleted).toHaveLength(0)
    expect(useSemesterStore.getState().error).toMatch(/active/i)
  })

  it('deleteSemester on a viewed archive falls back to the active semester', async () => {
    db.tables.semesters = [SEM2, SEM1]
    useSemesterStore.setState({ semesters: [SEM2, SEM1], activeSemesterId: 'sem-2', viewingSemesterId: 'sem-1' })
    useAttendanceStore.setState({ semesterId: 'sem-1', readOnly: true })

    const ok = await useSemesterStore.getState().deleteSemester('sem-1')

    expect(ok).toBe(true)
    expect(db.deleted).toEqual([{ table: 'semesters', id: 'sem-1' }])
    expect(useSemesterStore.getState().viewingSemesterId).toBe('sem-2')
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })
})
