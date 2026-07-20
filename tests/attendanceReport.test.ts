import { beforeEach, describe, expect, it, vi } from 'vitest'

const pdfMocks = vi.hoisted(() => {
  const docs: MockPdfDocument[] = []
  const tableCalls: unknown[] = []

  class MockPdfDocument {
    lastAutoTable?: { finalY: number }
    savedFileName?: string
    textCalls: string[] = []

    setFillColor = vi.fn()
    rect = vi.fn()
    setTextColor = vi.fn()
    setFont = vi.fn()
    setFontSize = vi.fn()
    roundedRect = vi.fn()
    addPage = vi.fn()

    text = vi.fn((value: string | string[]) => {
      this.textCalls.push(Array.isArray(value) ? value.join(' ') : value)
    })

    save = vi.fn((fileName: string) => {
      this.savedFileName = fileName
    })

    constructor() {
      docs.push(this)
    }
  }

  return { MockPdfDocument, docs, tableCalls }
})

vi.mock('jspdf', () => ({
  default: pdfMocks.MockPdfDocument,
}))

vi.mock('jspdf-autotable', () => ({
  default: vi.fn((doc: { lastAutoTable?: { finalY: number } }, options: unknown) => {
    pdfMocks.tableCalls.push(options)
    doc.lastAutoTable = { finalY: (doc.lastAutoTable?.finalY ?? 180) + 80 }
  }),
}))

import {
  buildFinalSemesterReportSummary,
  generateFinalSemesterReportPdf,
} from '../src/lib/attendanceReport'

const subject = (id: string, name: string, minAttendance: number) => ({
  id,
  name,
  code: name.slice(0, 3).toUpperCase(),
  min_attendance_req: minAttendance,
  credits: 4,
  present: 0,
  absent: 0,
  cancelled: 0,
  percentage: 0,
})

const log = (
  id: string,
  subjectId: string,
  status: 'present' | 'absent' | 'cancelled',
  markedAt: string,
) => ({
  id,
  subject_id: subjectId,
  user_id: 'user-1',
  status,
  marked_at: markedAt,
  session_number: 1,
})

describe('attendance final semester reports', () => {
  beforeEach(() => {
    pdfMocks.docs.length = 0
    pdfMocks.tableCalls.length = 0
  })

  it('builds final semester stats from logs inside the semester range', () => {
    const summary = buildFinalSemesterReportSummary({
      subjects: [subject('math', 'Mathematics', 75), subject('physics', 'Physics', 80)],
      attendanceLogs: [
        log('1', 'math', 'present', '2026-01-10'),
        log('2', 'math', 'present', '2026-01-11'),
        log('3', 'math', 'present', '2026-01-12'),
        log('4', 'math', 'absent', '2026-01-13'),
        log('5', 'math', 'cancelled', '2026-01-14'),
        log('6', 'math', 'absent', '2025-12-31'),
        log('7', 'physics', 'present', '2026-02-01'),
        log('8', 'physics', 'absent', '2026-02-02'),
        log('9', 'physics', 'absent', '2026-02-03'),
      ],
      semester: {
        startDate: '2026-01-01',
        endDate: '2026-05-31',
      },
      events: [
        {
          id: 'event-1',
          user_id: 'user-1',
          name: 'Internal Assessment',
          start_date: '2026-03-01',
          end_date: '2026-03-02',
          event_type: 'exam',
          counts_attendance: false,
          description: null,
          created_at: '2026-02-20',
        },
        {
          id: 'event-2',
          user_id: 'user-1',
          name: 'Previous Term Fest',
          start_date: '2025-12-01',
          end_date: '2025-12-01',
          event_type: 'event',
          counts_attendance: false,
          description: null,
          created_at: '2025-12-01',
        },
      ],
      holidays: [
        {
          id: 'holiday-1',
          user_id: 'user-1',
          name: 'Founders Day',
          date: '2026-04-10',
          created_at: '2026-04-01',
        },
      ],
      placementSessions: [
        {
          id: 'placement-1',
          user_id: 'user-1',
          name: 'Mock Interview',
          date: '2026-04-20',
          start_time: null,
          end_time: null,
          notes: null,
          status: 'attended',
          created_at: '2026-04-01',
        },
        {
          id: 'placement-2',
          user_id: 'user-1',
          name: 'Resume Review',
          date: '2026-04-21',
          start_time: null,
          end_time: null,
          notes: null,
          status: 'missed',
          created_at: '2026-04-01',
        },
      ],
    })

    expect(summary.overall).toMatchObject({
      present: 4,
      absent: 3,
      cancelled: 1,
      attendedClasses: 7,
    })
    expect(summary.overall.percentage).toBeCloseTo(57.1, 1)
    expect(summary.subjects[0]).toMatchObject({
      id: 'math',
      present: 3,
      absent: 1,
      cancelled: 1,
      bunkBuffer: 0,
    })
    expect(summary.subjects[1]).toMatchObject({
      id: 'physics',
      present: 1,
      absent: 2,
      cancelled: 0,
      bunkBuffer: -7,
    })
    expect(summary.events).toHaveLength(1)
    expect(summary.holidays).toHaveLength(1)
    expect(summary.placement).toMatchObject({
      total: 2,
      attended: 1,
      missed: 1,
      pending: 0,
    })
  })

  it('generates a final semester PDF with a clear final report filename and optional sections', async () => {
    await generateFinalSemesterReportPdf({
      userName: 'Asha Student',
      userEmail: 'asha@example.com',
      subjects: [subject('math', 'Mathematics', 75)],
      attendanceLogs: [log('1', 'math', 'present', '2026-01-10')],
      semester: {
        startDate: '2026-01-01',
        endDate: '2026-05-31',
      },
      events: [
        {
          id: 'event-1',
          user_id: 'user-1',
          name: 'Project Expo',
          start_date: '2026-03-15',
          end_date: '2026-03-15',
          event_type: 'event',
          counts_attendance: false,
          description: 'Department event',
          created_at: '2026-03-01',
        },
      ],
      holidays: [
        {
          id: 'holiday-1',
          user_id: 'user-1',
          name: 'May Day',
          date: '2026-05-01',
          created_at: '2026-04-01',
        },
      ],
      placementSessions: [
        {
          id: 'placement-1',
          user_id: 'user-1',
          name: 'Aptitude Round',
          date: '2026-04-20',
          start_time: null,
          end_time: null,
          notes: null,
          status: 'attended',
          created_at: '2026-04-01',
        },
      ],
      generatedAt: new Date(2026, 4, 20, 10, 30),
    })

    const doc = pdfMocks.docs.at(-1)
    expect(doc?.savedFileName).toBe('final-semester-report-2026-05-20_10-30.pdf')
    expect(doc?.textCalls.join(' ')).toContain('Final Semester Report')

    const serializedTables = JSON.stringify(pdfMocks.tableCalls)
    expect(serializedTables).toContain('Bunk / Recovery')
    expect(serializedTables).toContain('Events & Holidays')
    expect(serializedTables).toContain('Placement Summary')
  })
})
