import { format } from 'date-fns'
import type { TimetableEntry, AttendanceLog } from '@/lib/database.types'

export interface MidpointCandidate {
  entry: TimetableEntry
  sessionNumber: number
  midpointMinutes: number
}

const hhmmToMinutes = (value: string) => {
  const [h, m] = value.slice(0, 5).split(':').map(Number)
  return h * 60 + m
}

export const getDistanceMeters = (
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
) => {
  const R = 6371000
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(toLat - fromLat)
  const dLng = toRad(toLng - fromLng)
  const lat1 = toRad(fromLat)
  const lat2 = toRad(toLat)

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.sin(dLng / 2) * Math.sin(dLng / 2) * Math.cos(lat1) * Math.cos(lat2)

  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export const parseGoogleMapsLink = (
  link: string,
): { lat: number; lng: number } | null => {
  const raw = link.trim()
  if (!raw) return null

  const patterns = [
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&]q=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&]ll=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
  ]

  for (const pattern of patterns) {
    const m = raw.match(pattern)
    if (m) {
      return { lat: Number(m[1]), lng: Number(m[2]) }
    }
  }

  return null
}

export const getMidpointClassCandidate = ({
  now,
  timetable,
  attendanceLogs,
  windowMinutes,
}: {
  now: Date
  timetable: TimetableEntry[]
  attendanceLogs: AttendanceLog[]
  windowMinutes: number
}): MidpointCandidate | null => {
  const day = now.getDay()
  const currentMinutes = now.getHours() * 60 + now.getMinutes()
  const today = format(now, 'yyyy-MM-dd')

  const todaysEntries = timetable
    .filter((t) => t.day_of_week === day)
    .sort((a, b) => a.start_time.localeCompare(b.start_time))

  const perSubjectCounter: Record<string, number> = {}

  for (const entry of todaysEntries) {
    perSubjectCounter[entry.subject_id] = (perSubjectCounter[entry.subject_id] || 0) + 1
    const sessionNumber = perSubjectCounter[entry.subject_id]

    const startMins = hhmmToMinutes(entry.start_time)
    const endMins = hhmmToMinutes(entry.end_time)
    const midpoint = Math.floor((startMins + endMins) / 2)

    if (Math.abs(currentMinutes - midpoint) > windowMinutes) continue

    const alreadyMarked = attendanceLogs.some(
      (l) =>
        l.subject_id === entry.subject_id &&
        l.marked_at === today &&
        l.session_number === sessionNumber,
    )

    if (alreadyMarked) continue

    return {
      entry,
      sessionNumber,
      midpointMinutes: midpoint,
    }
  }

  return null
}

/**
 * A campus-radius check is a coarse question, so this asks for a coarse fix:
 * high accuracy powers up the GPS radio and costs seconds plus battery, while
 * network positioning is accurate to well within a typical campus radius.
 *
 * `maximumAge` lets a fix taken since the last poll be reused instead of
 * triggering a new hardware lookup on every tick.
 */
export const getCurrentPosition = (
  { highAccuracy = false, maxAgeMs = 120_000 } = {},
): Promise<{ lat: number; lng: number }> => {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation not supported'))
      return
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        })
      },
      (err) => reject(err),
      {
        enableHighAccuracy: highAccuracy,
        timeout: 10_000,
        maximumAge: maxAgeMs,
      },
    )
  })
}
