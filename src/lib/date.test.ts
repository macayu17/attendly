import { describe, expect, it } from 'vitest'
import { isWithinSemester } from '@/lib/date'

describe('isWithinSemester', () => {
  const range = { startDate: '2026-01-05', endDate: '2026-05-20' }

  it('excludes dates after the end date so classes stop showing', () => {
    expect(isWithinSemester('2026-05-21', range)).toBe(false)
    expect(isWithinSemester('2026-05-20', range)).toBe(true)
  })

  it('excludes dates before the start date', () => {
    expect(isWithinSemester('2026-01-04', range)).toBe(false)
    expect(isWithinSemester('2026-01-05', range)).toBe(true)
  })

  it('treats an unset end date as an open, ongoing semester', () => {
    expect(isWithinSemester('2099-12-31', { startDate: '2026-01-05', endDate: null })).toBe(true)
    expect(isWithinSemester('2020-01-01', { startDate: null, endDate: null })).toBe(true)
  })
})
