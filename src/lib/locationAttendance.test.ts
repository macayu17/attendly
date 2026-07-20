import { describe, expect, it, vi } from 'vitest'
import type { AttendanceLog, TimetableEntry } from '@/lib/database.types'
import {
  getDistanceMeters,
  getCurrentPosition,
  getMidpointClassCandidate,
  parseGoogleMapsLink,
} from '@/lib/locationAttendance'

const makeEntry = (overrides: Partial<TimetableEntry>): TimetableEntry => ({
  id: 'entry-1',
  subject_id: 'subject-1',
  day_of_week: 1,
  start_time: '09:00',
  end_time: '10:00',
  ...overrides,
})

const makeLog = (overrides: Partial<AttendanceLog>): AttendanceLog => ({
  id: 'log-1',
  subject_id: 'subject-1',
  user_id: 'user-1',
  status: 'present',
  marked_at: '2026-05-25',
  session_number: 1,
  semester_id: 'semester-1',
  ...overrides,
})

describe('parseGoogleMapsLink', () => {
  it.each([
    [
      '@ coordinates',
      'https://www.google.com/maps/place/Campus/@12.9716,77.5946,17z/data=!4m5',
    ],
    ['q coordinates', 'https://www.google.com/maps?q=12.9716,77.5946&z=18'],
    ['ll coordinates', 'https://maps.google.com/?ll=12.9716,77.5946'],
  ])('parses %s', (_label, link) => {
    expect(parseGoogleMapsLink(link)).toEqual({ lat: 12.9716, lng: 77.5946 })
  })

  it('returns null when a link has no coordinate pair', () => {
    expect(parseGoogleMapsLink('https://www.google.com/maps/place/Campus')).toBeNull()
  })
})

describe('getMidpointClassCandidate', () => {
  it('skips an already-marked session and returns the next matching midpoint candidate', () => {
    const now = new Date(2026, 4, 25, 10, 0)
    const day = now.getDay()

    const candidate = getMidpointClassCandidate({
      now,
      timetable: [
        makeEntry({ id: 'first-session', day_of_week: day, start_time: '09:00', end_time: '10:00' }),
        makeEntry({ id: 'second-session', day_of_week: day, start_time: '10:00', end_time: '11:00' }),
      ],
      attendanceLogs: [makeLog({ marked_at: '2026-05-25', session_number: 1 })],
      windowMinutes: 31,
    })

    expect(candidate?.entry.id).toBe('second-session')
    expect(candidate?.sessionNumber).toBe(2)
    expect(candidate?.midpointMinutes).toBe(630)
  })
})

describe('getDistanceMeters', () => {
  it('returns zero for identical coordinates', () => {
    expect(getDistanceMeters(12.9716, 77.5946, 12.9716, 77.5946)).toBeCloseTo(0)
  })

  it('keeps one degree of longitude at the equator near 111.2 km and symmetric', () => {
    const eastward = getDistanceMeters(0, 0, 0, 1)
    const westward = getDistanceMeters(0, 1, 0, 0)

    expect(eastward).toBeGreaterThan(111_000)
    expect(eastward).toBeLessThan(112_000)
    expect(westward).toBeCloseTo(eastward, 6)
  })
})

describe('getCurrentPosition', () => {
  const withStubbedGeolocation = async (
    args?: Parameters<typeof getCurrentPosition>[0],
  ) => {
    let captured: PositionOptions | undefined
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (
          onSuccess: PositionCallback,
          _onError: PositionErrorCallback,
          options: PositionOptions,
        ) => {
          captured = options
          onSuccess({ coords: { latitude: 1, longitude: 2 } } as GeolocationPosition)
        },
      },
    })
    const position = await getCurrentPosition(args)
    vi.unstubAllGlobals()
    return { captured, position }
  }

  it('defaults to a cheap cached fix so the attendance poll does not wake the GPS every tick', async () => {
    const { captured, position } = await withStubbedGeolocation()

    expect(position).toEqual({ lat: 1, lng: 2 })
    expect(captured?.enableHighAccuracy).toBe(false)
    expect(captured?.maximumAge).toBeGreaterThanOrEqual(60_000)
  })

  it('honours an explicit request for a precise, uncached fix', async () => {
    const { captured } = await withStubbedGeolocation({ highAccuracy: true, maxAgeMs: 0 })

    expect(captured?.enableHighAccuracy).toBe(true)
    expect(captured?.maximumAge).toBe(0)
  })
})
