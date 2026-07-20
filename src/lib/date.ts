import { format } from 'date-fns'

export const getLocalDateString = (date: Date = new Date()) => format(date, 'yyyy-MM-dd')
