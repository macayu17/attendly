import type jsPDFType from 'jspdf'
import { format } from 'date-fns'
import type {
  AttendanceLog,
  Event as AttendanceEvent,
  Holiday,
  PlacementSession,
} from '@/lib/database.types'

type ReportDateInput = string | Date | null | undefined

export interface ReportSubject {
  id: string
  name: string
  code: string | null
  min_attendance_req: number
  credits?: number
  present: number
  absent: number
  cancelled: number
  percentage: number
}

export interface AttendanceReportPayload {
  userName: string
  userEmail?: string
  subjects: ReportSubject[]
  attendanceLogs: AttendanceLog[]
  generatedAt?: Date
}

export interface FinalSemesterDateRange {
  startDate: ReportDateInput
  endDate: ReportDateInput
}

export interface FinalSemesterReportPayload extends AttendanceReportPayload {
  semester: FinalSemesterDateRange
  events?: AttendanceEvent[]
  holidays?: Holiday[]
  placementSessions?: PlacementSession[]
}

export interface FinalSemesterSubjectStats extends ReportSubject {
  attendedClasses: number
  bunkBuffer: number
}

export interface FinalSemesterOverallStats {
  present: number
  absent: number
  cancelled: number
  attendedClasses: number
  percentage: number
}

export interface FinalSemesterPlacementStats {
  total: number
  attended: number
  missed: number
  pending: number
  sessions: PlacementSession[]
}

export interface FinalSemesterReportSummary {
  semester: {
    startDate: Date | null
    endDate: Date | null
    label: string
  }
  subjects: FinalSemesterSubjectStats[]
  overall: FinalSemesterOverallStats
  events: AttendanceEvent[]
  holidays: Holiday[]
  placement?: FinalSemesterPlacementStats
}

const calcBunkBuffer = (present: number, total: number, threshold: number) => {
  if (total === 0) return 0
  if ((present / total) * 100 < threshold) {
    const required = Math.ceil((threshold * total - 100 * present) / (100 - threshold))
    return -required
  }
  const allowed = Math.floor((100 * present - threshold * total) / threshold)
  return allowed
}

const parseReportDate = (value: ReportDateInput): Date | null => {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value

  const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (dateOnly) {
    const [, year, month, day] = dateOnly
    return new Date(Number(year), Number(month) - 1, Number(day))
  }

  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const startOfReportDay = (date: Date | null) => {
  if (!date) return null
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

const endOfReportDay = (date: Date | null) => {
  if (!date) return null
  const next = new Date(date)
  next.setHours(23, 59, 59, 999)
  return next
}

const isDateInSemesterRange = (
  value: ReportDateInput,
  startDate: Date | null,
  endDate: Date | null,
) => {
  const date = parseReportDate(value)
  if (!date) return false

  const start = startOfReportDay(startDate)
  const end = endOfReportDay(endDate)

  if (start && date < start) return false
  if (end && date > end) return false
  return true
}

const doesDateRangeOverlapSemester = (
  itemStart: ReportDateInput,
  itemEnd: ReportDateInput,
  semesterStart: Date | null,
  semesterEnd: Date | null,
) => {
  const start = startOfReportDay(parseReportDate(itemStart))
  const end = endOfReportDay(parseReportDate(itemEnd) ?? parseReportDate(itemStart))
  const rangeStart = startOfReportDay(semesterStart)
  const rangeEnd = endOfReportDay(semesterEnd)

  if (!start || !end) return false
  if (rangeStart && end < rangeStart) return false
  if (rangeEnd && start > rangeEnd) return false
  return true
}

const formatReportDate = (date: ReportDateInput) => {
  const parsed = parseReportDate(date)
  return parsed ? format(parsed, 'PP') : 'Not set'
}

const formatSemesterRange = (semester: FinalSemesterDateRange) => {
  const startDate = parseReportDate(semester.startDate)
  const endDate = parseReportDate(semester.endDate)
  return `${formatReportDate(startDate)} - ${formatReportDate(endDate)}`
}

const formatBunkRecovery = (buffer: number) => {
  if (buffer < 0) return `Need +${Math.abs(buffer)} recovery`
  if (buffer === 1) return '1 safe bunk'
  return `${buffer} safe bunks`
}

const getLastAutoTableY = (doc: jsPDFType) =>
  (doc as jsPDFType & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY

const getNextTableY = (doc: jsPDFType, fallback: number) => {
  const y = getLastAutoTableY(doc) ? getLastAutoTableY(doc)! + 24 : fallback
  if (y > 720) {
    doc.addPage()
    return 60
  }
  return y
}

export const buildFinalSemesterReportSummary = ({
  subjects,
  attendanceLogs,
  semester,
  events,
  holidays,
  placementSessions,
}: Omit<FinalSemesterReportPayload, 'userName' | 'userEmail' | 'generatedAt'>): FinalSemesterReportSummary => {
  const startDate = parseReportDate(semester.startDate)
  const endDate = parseReportDate(semester.endDate)
  const useLogsForStats = attendanceLogs.length > 0
  const semesterLogs = attendanceLogs.filter((log) =>
    isDateInSemesterRange(log.marked_at, startDate, endDate)
  )

  const subjectStats = subjects.map((subject) => {
    const subjectLogs = semesterLogs.filter((log) => log.subject_id === subject.id)
    const present = useLogsForStats
      ? subjectLogs.filter((log) => log.status === 'present').length
      : subject.present
    const absent = useLogsForStats
      ? subjectLogs.filter((log) => log.status === 'absent').length
      : subject.absent
    const cancelled = useLogsForStats
      ? subjectLogs.filter((log) => log.status === 'cancelled').length
      : subject.cancelled
    const attendedClasses = present + absent
    const percentage = attendedClasses > 0 ? (present / attendedClasses) * 100 : 0
    const bunkBuffer = calcBunkBuffer(present, attendedClasses, subject.min_attendance_req)

    return {
      ...subject,
      present,
      absent,
      cancelled,
      percentage,
      attendedClasses,
      bunkBuffer,
    }
  })

  const totalPresent = subjectStats.reduce((sum, subject) => sum + subject.present, 0)
  const totalAbsent = subjectStats.reduce((sum, subject) => sum + subject.absent, 0)
  const totalCancelled = subjectStats.reduce((sum, subject) => sum + subject.cancelled, 0)
  const attendedClasses = totalPresent + totalAbsent

  const semesterEvents = (events ?? [])
    .filter((event) =>
      doesDateRangeOverlapSemester(event.start_date, event.end_date, startDate, endDate)
    )
    .sort((a, b) => a.start_date.localeCompare(b.start_date))

  const semesterHolidays = (holidays ?? [])
    .filter((holiday) => isDateInSemesterRange(holiday.date, startDate, endDate))
    .sort((a, b) => a.date.localeCompare(b.date))

  const filteredPlacementSessions = placementSessions
    ?.filter((session) => isDateInSemesterRange(session.date, startDate, endDate))
    .sort((a, b) => a.date.localeCompare(b.date))

  return {
    semester: {
      startDate,
      endDate,
      label: formatSemesterRange(semester),
    },
    subjects: subjectStats,
    overall: {
      present: totalPresent,
      absent: totalAbsent,
      cancelled: totalCancelled,
      attendedClasses,
      percentage: attendedClasses > 0 ? (totalPresent / attendedClasses) * 100 : 0,
    },
    events: semesterEvents,
    holidays: semesterHolidays,
    placement: filteredPlacementSessions
      ? {
          total: filteredPlacementSessions.length,
          attended: filteredPlacementSessions.filter((session) => session.status === 'attended').length,
          missed: filteredPlacementSessions.filter((session) => session.status === 'missed').length,
          pending: filteredPlacementSessions.filter((session) => session.status === 'pending').length,
          sessions: filteredPlacementSessions,
        }
      : undefined,
  }
}

// ponytail: jspdf + autotable are ~380 kB and only needed when a report is
// actually generated, so they load on demand instead of in the main bundle.
const loadPdf = async () => {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  return { jsPDF, autoTable }
}

export const generateAttendanceReportPdf = async ({
  userName,
  userEmail,
  subjects,
  attendanceLogs,
  generatedAt = new Date(),
}: AttendanceReportPayload) => {
  const { jsPDF, autoTable } = await loadPdf()
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })

  const totalPresent = subjects.reduce((sum, s) => sum + s.present, 0)
  const totalAbsent = subjects.reduce((sum, s) => sum + s.absent, 0)
  const totalCancelled = subjects.reduce((sum, s) => sum + s.cancelled, 0)
  const totalClasses = totalPresent + totalAbsent
  const overall = totalClasses > 0 ? (totalPresent / totalClasses) * 100 : 0

  doc.setFillColor(10, 14, 24)
  doc.rect(0, 0, 595, 120, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(24)
  doc.text('Attendly Elite', 40, 50)

  doc.setFontSize(13)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(198, 208, 227)
  doc.text('Attendance Report', 40, 72)

  doc.setFontSize(10)
  doc.text(`Generated: ${format(generatedAt, 'PPP p')}`, 40, 92)
  doc.text(`Student: ${userName}${userEmail ? ` (${userEmail})` : ''}`, 40, 107)

  doc.setTextColor(20, 24, 33)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.text('Overview', 40, 150)

  const summaryCards = [
    { label: 'Overall %', value: `${overall.toFixed(1)}%` },
    { label: 'Present', value: `${totalPresent}` },
    { label: 'Absent', value: `${totalAbsent}` },
    { label: 'Cancelled', value: `${totalCancelled}` },
  ]

  let cardX = 40
  summaryCards.forEach((card) => {
    doc.setFillColor(245, 248, 255)
    doc.roundedRect(cardX, 162, 125, 62, 8, 8, 'F')
    doc.setTextColor(85, 96, 115)
    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.text(card.label, cardX + 12, 184)
    doc.setTextColor(17, 24, 39)
    doc.setFontSize(18)
    doc.setFont('helvetica', 'bold')
    doc.text(card.value, cardX + 12, 208)
    cardX += 134
  })

  autoTable(doc, {
    startY: 250,
    theme: 'grid',
    head: [[
      'Subject',
      'Code',
      'Present',
      'Absent',
      'Cancelled',
      'Attendance %',
      'Required %',
      'Bunk Buffer',
    ]],
    body: subjects.map((s) => {
      const total = s.present + s.absent
      const buffer = calcBunkBuffer(s.present, total, s.min_attendance_req)
      return [
        s.name,
        s.code ?? '-',
        String(s.present),
        String(s.absent),
        String(s.cancelled),
        `${s.percentage.toFixed(1)}%`,
        `${s.min_attendance_req}%`,
        buffer < 0 ? `Need +${Math.abs(buffer)}` : `${buffer} safe`,
      ]
    }),
    styles: {
      fontSize: 9,
      cellPadding: 6,
      textColor: [31, 41, 55],
      lineColor: [229, 231, 235],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: { fillColor: [249, 250, 251] },
  })

  const subjectNameById = new Map(subjects.map((s) => [s.id, s.code || s.name]))
  const sortedLogs = [...attendanceLogs].sort((a, b) => b.marked_at.localeCompare(a.marked_at)).slice(0, 30)

  autoTable(doc, {
    startY: (doc as jsPDFType & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY
      ? ((doc as jsPDFType & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 24)
      : 520,
    theme: 'striped',
    head: [['Recent Attendance Logs (last 30)', '', '', '']],
    body: sortedLogs.map((l) => [
      format(new Date(l.marked_at), 'dd MMM yyyy'),
      l.status.toUpperCase(),
      `Session ${l.session_number}`,
      subjectNameById.get(l.subject_id) ?? l.subject_id,
    ]),
    styles: {
      fontSize: 8,
      cellPadding: 5,
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      halign: 'left',
    },
  })

  const fileDate = format(generatedAt, 'yyyy-MM-dd_HH-mm')
  doc.save(`attendance-report-${fileDate}.pdf`)
}

export const generateFinalSemesterReportPdf = async ({
  userName,
  userEmail,
  subjects,
  attendanceLogs,
  semester,
  events,
  holidays,
  placementSessions,
  generatedAt = new Date(),
}: FinalSemesterReportPayload) => {
  const { jsPDF, autoTable } = await loadPdf()
  const summary = buildFinalSemesterReportSummary({
    subjects,
    attendanceLogs,
    semester,
    events,
    holidays,
    placementSessions,
  })
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })

  doc.setFillColor(10, 14, 24)
  doc.rect(0, 0, 595, 132, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(24)
  doc.text('Attendly Elite', 40, 48)

  doc.setFontSize(13)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(198, 208, 227)
  doc.text('Final Semester Report', 40, 70)
  doc.text(`Semester: ${summary.semester.label}`, 40, 91)

  doc.setFontSize(10)
  doc.text(`Generated: ${format(generatedAt, 'PPP p')}`, 40, 111)
  doc.text(`Student: ${userName}${userEmail ? ` (${userEmail})` : ''}`, 40, 126)

  doc.setTextColor(20, 24, 33)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.text('Overall Stats', 40, 162)

  const summaryCards = [
    { label: 'Overall %', value: `${summary.overall.percentage.toFixed(1)}%` },
    { label: 'Present', value: `${summary.overall.present}` },
    { label: 'Absent', value: `${summary.overall.absent}` },
    { label: 'Cancelled', value: `${summary.overall.cancelled}` },
    { label: 'Subjects', value: `${summary.subjects.length}` },
  ]

  let cardX = 40
  summaryCards.forEach((card) => {
    doc.setFillColor(245, 248, 255)
    doc.roundedRect(cardX, 174, 96, 62, 8, 8, 'F')
    doc.setTextColor(85, 96, 115)
    doc.setFontSize(8)
    doc.setFont('helvetica', 'normal')
    doc.text(card.label, cardX + 10, 196)
    doc.setTextColor(17, 24, 39)
    doc.setFontSize(16)
    doc.setFont('helvetica', 'bold')
    doc.text(card.value, cardX + 10, 219)
    cardX += 104
  })

  autoTable(doc, {
    startY: 266,
    theme: 'grid',
    head: [[
      'Subject',
      'Code',
      'Credits',
      'Present',
      'Absent',
      'Cancelled',
      'Attendance %',
      'Required %',
      'Bunk / Recovery',
    ]],
    body: summary.subjects.map((subject) => [
      subject.name,
      subject.code ?? '-',
      subject.credits != null ? String(subject.credits) : '-',
      String(subject.present),
      String(subject.absent),
      String(subject.cancelled),
      `${subject.percentage.toFixed(1)}%`,
      `${subject.min_attendance_req}%`,
      formatBunkRecovery(subject.bunkBuffer),
    ]),
    styles: {
      fontSize: 8,
      cellPadding: 5,
      textColor: [31, 41, 55],
      lineColor: [229, 231, 235],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: { fillColor: [249, 250, 251] },
  })

  autoTable(doc, {
    startY: getNextTableY(doc, 520),
    theme: 'grid',
    head: [['Metric', 'Value']],
    body: [
      ['Semester Range', summary.semester.label],
      ['Attended Classes', String(summary.overall.attendedClasses)],
      ['Present', String(summary.overall.present)],
      ['Absent', String(summary.overall.absent)],
      ['Cancelled', String(summary.overall.cancelled)],
      ['Overall Attendance', `${summary.overall.percentage.toFixed(1)}%`],
    ],
    styles: {
      fontSize: 8,
      cellPadding: 5,
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
    },
  })

  if (events || holidays) {
    const eventRows = summary.events.map((event) => [
      'Event',
      event.name,
      `${formatReportDate(event.start_date)} - ${formatReportDate(event.end_date)}`,
      event.event_type,
      event.counts_attendance ? 'Counts attendance' : 'Blocks attendance',
    ])
    const holidayRows = summary.holidays.map((holiday) => [
      'Holiday',
      holiday.name,
      formatReportDate(holiday.date),
      'holiday',
      'No classes',
    ])
    const body = [...eventRows, ...holidayRows]

    autoTable(doc, {
      startY: getNextTableY(doc, 620),
      theme: 'striped',
      head: [['Events & Holidays', 'Name', 'Date Range', 'Type', 'Attendance Impact']],
      body: body.length > 0
        ? body
        : [['-', 'No events or holidays in this semester range', '-', '-', '-']],
      styles: {
        fontSize: 8,
        cellPadding: 5,
      },
      headStyles: {
        fillColor: [67, 56, 202],
        textColor: [255, 255, 255],
      },
    })
  }

  if (summary.placement) {
    autoTable(doc, {
      startY: getNextTableY(doc, 700),
      theme: 'grid',
      head: [['Placement Summary', 'Total', 'Attended', 'Missed', 'Pending']],
      body: [[
        'Sessions',
        String(summary.placement.total),
        String(summary.placement.attended),
        String(summary.placement.missed),
        String(summary.placement.pending),
      ]],
      styles: {
        fontSize: 8,
        cellPadding: 5,
      },
      headStyles: {
        fillColor: [4, 120, 87],
        textColor: [255, 255, 255],
      },
    })

    if (summary.placement.sessions.length > 0) {
      autoTable(doc, {
        startY: getNextTableY(doc, 760),
        theme: 'striped',
        head: [['Placement Sessions', 'Date', 'Status', 'Notes']],
        body: summary.placement.sessions.map((session) => [
          session.name,
          formatReportDate(session.date),
          session.status,
          session.notes ?? '-',
        ]),
        styles: {
          fontSize: 8,
          cellPadding: 5,
        },
        headStyles: {
          fillColor: [6, 95, 70],
          textColor: [255, 255, 255],
        },
      })
    }
  }

  const fileDate = format(generatedAt, 'yyyy-MM-dd_HH-mm')
  doc.save(`final-semester-report-${fileDate}.pdf`)
}
