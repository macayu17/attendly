import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { format } from 'date-fns'
import type { AttendanceLog } from '@/lib/database.types'

interface ReportSubject {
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

interface AttendanceReportPayload {
  userName: string
  userEmail?: string
  subjects: ReportSubject[]
  attendanceLogs: AttendanceLog[]
  generatedAt?: Date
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

export const generateAttendanceReportPdf = ({
  userName,
  userEmail,
  subjects,
  attendanceLogs,
  generatedAt = new Date(),
}: AttendanceReportPayload) => {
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
    startY: (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY
      ? ((doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 24)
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
