import { format } from 'date-fns'

export const getLocalDateString = (date: Date = new Date()) => format(date, 'yyyy-MM-dd')

/**
 * Whether a yyyy-MM-dd date falls inside a semester's window.
 * Both bounds are optional — an unset end date means the semester is open,
 * which is the normal state for the semester you are currently in.
 */
export const isWithinSemester = (
    date: string,
    range: { startDate?: string | null; endDate?: string | null },
) => {
    if (range.startDate && date < range.startDate) return false
    if (range.endDate && date > range.endDate) return false
    return true
}
