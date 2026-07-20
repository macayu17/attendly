import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({
  insertedRows: [] as Record<string, unknown>[],
  eqCalls: [] as Array<[string, unknown]>,
  from: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: db.from,
  },
}))

import { usePlacementStore } from '@/stores/placementStore'

const makeSelectChain = () => {
  const chain = {
    eq: vi.fn(),
    order: vi.fn(async () => ({ data: [], error: null })),
  }
  chain.eq.mockImplementation((col: string, val: unknown) => {
    db.eqCalls.push([col, val])
    return chain
  })
  return chain
}

const makeInsertChain = () => {
  const chain = {
    select: vi.fn(),
    single: vi.fn(async () => ({
      data: { id: 'session-1', ...db.insertedRows.at(-1) },
      error: null,
    })),
  }
  chain.select.mockReturnValue(chain)
  return chain
}

describe('placementStore semester scoping', () => {
  beforeEach(() => {
    db.insertedRows.length = 0
    db.eqCalls.length = 0
    db.from.mockReset()
    db.from.mockImplementation((table: string) => {
      if (table !== 'placement_sessions') {
        throw new Error(`Unexpected table: ${table}`)
      }
      return {
        select: vi.fn(() => makeSelectChain()),
        insert: vi.fn((row: Record<string, unknown>) => {
          db.insertedRows.push(row)
          return makeInsertChain()
        }),
      }
    })
    usePlacementStore.getState().reset()
    usePlacementStore.setState({ semesterId: 'sem-1', readOnly: false })
  })

  it('filters fetches by semester', async () => {
    await usePlacementStore.getState().fetchSessions('user-1', 'sem-1')

    expect(db.eqCalls).toContainEqual(['semester_id', 'sem-1'])
  })

  it('injects semester_id on insert', async () => {
    const ok = await usePlacementStore.getState().addSession({
      user_id: 'user-1',
      name: 'Aptitude',
      date: '2026-07-21',
      status: 'pending',
    })

    expect(ok).toBe(true)
    expect(db.insertedRows[0]).toMatchObject({ semester_id: 'sem-1' })
  })

  it('rejects inserts when read-only', async () => {
    usePlacementStore.setState({ readOnly: true })

    const ok = await usePlacementStore.getState().addSession({
      user_id: 'user-1',
      name: 'Aptitude',
      date: '2026-07-21',
      status: 'pending',
    })

    expect(ok).toBe(false)
    expect(db.insertedRows).toHaveLength(0)
    expect(usePlacementStore.getState().error).toMatch(/read-only/i)
  })
})
