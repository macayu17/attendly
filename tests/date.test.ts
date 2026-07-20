import { describe, expect, it } from 'vitest'
import { getLocalDateString } from '../src/lib/date'

describe('getLocalDateString', () => {
  it('formats the calendar day from local Date fields', () => {
    expect(getLocalDateString(new Date(2026, 0, 2, 0, 30))).toBe('2026-01-02')
  })
})
