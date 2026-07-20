import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AttendanceLog } from '@/lib/database.types'

type AttendanceStatus = 'present' | 'absent' | 'cancelled'

interface AttendanceInsert {
  subject_id: string
  user_id: string
  status: AttendanceStatus
  marked_at: string
  session_number: number
  semester_id?: string
}

const db = vi.hoisted(() => ({
  insertedRows: [] as AttendanceInsert[],
  from: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: db.from,
  },
}))

import { useAttendanceStore } from '@/stores/attendanceStore'

const makeSelectChain = () => {
  const selectChain = {
    eq: vi.fn(),
    maybeSingle: vi.fn(async () => ({ data: null, error: null })),
  }
  selectChain.eq.mockReturnValue(selectChain)
  return selectChain
}

const makeInsertChain = () => {
  const insertChain = {
    select: vi.fn(),
    single: vi.fn(async () => {
      const inserted = db.insertedRows.at(-1)
      return {
        data: {
          id: 'log-1',
          ...inserted,
        } as AttendanceLog,
        error: null,
      }
    }),
  }
  insertChain.select.mockReturnValue(insertChain)
  return insertChain
}

describe('attendanceStore markAttendance date defaults', () => {
  beforeEach(() => {
    db.insertedRows.length = 0
    db.from.mockReset()
    db.from.mockImplementation((table: string) => {
      if (table !== 'attendance_logs') {
        throw new Error(`Unexpected table: ${table}`)
      }

      const selectChain = makeSelectChain()
      const insertChain = makeInsertChain()

      return {
        select: vi.fn(() => selectChain),
        insert: vi.fn((row: AttendanceInsert) => {
          db.insertedRows.push(row)
          return insertChain
        }),
      }
    })

    useAttendanceStore.getState().reset()
    useAttendanceStore.setState({
      subjects: [
        {
          id: 'subject-1',
          user_id: 'user-1',
          name: 'Mathematics',
          code: 'MATH',
          color_code: '#38bdf8',
          min_attendance_req: 75,
          credits: 4,
          semester_id: 'sem-1',
          created_at: '2026-01-01T00:00:00.000Z',
          present: 0,
          absent: 0,
          cancelled: 0,
          percentage: 0,
        },
      ],
      attendanceLogs: [],
    })
    useAttendanceStore.setState({ semesterId: 'sem-1', readOnly: false })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('uses the local calendar date when marking attendance near a UTC day boundary', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 4, 28, 0, 30))

    const result = await useAttendanceStore
      .getState()
      .markAttendance('subject-1', 'user-1', 'present')

    expect(result).toBe(true)
    expect(db.insertedRows).toHaveLength(1)
    expect(db.insertedRows[0]).toMatchObject({
      subject_id: 'subject-1',
      user_id: 'user-1',
      status: 'present',
      marked_at: '2026-05-28',
      session_number: 1,
      semester_id: 'sem-1',
    })
  })

  it('rejects marking when the loaded semester is read-only', async () => {
    useAttendanceStore.setState({ readOnly: true })

    const result = await useAttendanceStore
      .getState()
      .markAttendance('subject-1', 'user-1', 'present')

    expect(result).toBe(false)
    expect(db.insertedRows).toHaveLength(0)
    expect(useAttendanceStore.getState().error).toMatch(/read-only/i)
  })
})
