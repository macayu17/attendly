# Semester Archive & Restore Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user archive a finished semester (keeping all its data), start a fresh empty semester, browse archived semesters read-only, and restore or delete them — per `docs/superpowers/specs/2026-07-20-semester-archive-design.md`.

**Architecture:** New `semesters` table (one active per user) + `semester_id` FK on all five data tables. New Zustand `semesterStore` orchestrates switching; `attendanceStore`/`placementStore` gain `semesterId` + `readOnly` fields (one-directional imports: semesterStore → data stores, never the reverse). Atomic transitions happen in Postgres RPCs. No UI theme changes — only additive UI in existing styles.

**Tech Stack:** React 19, TypeScript 5.9, Vite 7, Zustand 5, Supabase JS 2, Postgres (plpgsql RPC), vitest.

**Key conventions in this repo:**
- Tests mock `@/lib/supabase` with `vi.hoisted` chain builders (see `src/stores/attendanceStore.test.ts`).
- Supabase query chains: `.select('*').eq(...).eq(...).order(...)` / `.insert(row).select().single()` / `.update(u).eq('id', id)` / `.delete().eq('id', id)`.
- Fetch params take an **optional** `semesterId` (falling back to the store's own `semesterId` state, no filter when unset) so existing call sites keep compiling at every intermediate commit.
- Verify after each task: `npm run lint && npm test && npm run build` (run from repo root `F:\attendance tracker`).

---

### Task 1: Database types

**Files:**
- Modify: `src/lib/database.types.ts`

- [ ] **Step 1: Add `semester_id` to the five data tables**

In `subjects` Row add after `credits: number`:
```ts
                    semester_id: string
```
In `subjects` Insert add after `credits?: number`:
```ts
                    semester_id?: string
```
In `subjects` Update add after `credits?: number`:
```ts
                    semester_id?: string
```

In `attendance_logs` Row add after `session_number: number`:
```ts
                    semester_id: string
```
In `attendance_logs` Insert add after `session_number?: number`:
```ts
                    semester_id?: string
```
In `attendance_logs` Update add after `session_number?: number`:
```ts
                    semester_id?: string
```

In `events` Row add after `created_at: string`:
```ts
                    semester_id: string
```
Move the just-added line so the Row block ends:
```ts
                    counts_attendance: boolean
                    description: string | null
                    semester_id: string
                    created_at: string
```
In `events` Insert add after `description?: string | null`:
```ts
                    semester_id?: string
```
In `events` Update add after `description?: string | null`:
```ts
                    semester_id?: string
```

In `holidays` Row add after `date: string`:
```ts
                    semester_id: string
```
In `holidays` Insert add after `date: string`:
```ts
                    semester_id?: string
```
In `holidays` Update add after `date?: string`:
```ts
                    semester_id?: string
```

In `placement_sessions` Row add after `created_at: string` (then reorder so it reads):
```ts
                    status: 'pending' | 'attended' | 'missed'
                    semester_id: string
                    created_at: string
```
In `placement_sessions` Insert add after `status?: 'pending' | 'attended' | 'missed'`:
```ts
                    semester_id?: string
```
In `placement_sessions` Update add after `status?: 'pending' | 'attended' | 'missed'`:
```ts
                    semester_id?: string
```

- [ ] **Step 2: Add the `semesters` table definition**

Insert this block directly above the `subjects: {` entry inside `Tables:`:
```ts
            semesters: {
                Row: {
                    id: string
                    user_id: string
                    name: string
                    start_date: string | null
                    end_date: string | null
                    is_active: boolean
                    created_at: string
                }
                Insert: {
                    id?: string
                    user_id: string
                    name: string
                    start_date?: string | null
                    end_date?: string | null
                    is_active?: boolean
                    created_at?: string
                }
                Update: {
                    id?: string
                    user_id?: string
                    name?: string
                    start_date?: string | null
                    end_date?: string | null
                    is_active?: boolean
                    created_at?: string
                }
            }
```

At the bottom, add the convenience type above `export type Subject = ...`:
```ts
export type Semester = Database['public']['Tables']['semesters']['Row']
```

- [ ] **Step 3: Verify types compile**

Run: `npx tsc -b`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/lib/database.types.ts
git commit -m "feat: add semesters table and semester_id types"
```

---

### Task 2: SQL migration, schema.sql, reset.sql

**Files:**
- Create: `supabase/migrations/20260720_create_semesters.sql`
- Modify: `supabase/schema.sql`
- Modify: `supabase/reset.sql`

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/20260720_create_semesters.sql` with exactly:

```sql
-- =========================================
-- SEMESTERS: archive & restore support
-- Adds the semesters table, scopes all data tables by semester_id,
-- backfills existing data into an active "Semester 1" per user,
-- and creates atomic RPCs for semester transitions.
-- Run once in the Supabase SQL Editor for existing projects.
-- =========================================

CREATE TABLE IF NOT EXISTS semesters (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  start_date DATE DEFAULT CURRENT_DATE,
  end_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed one active semester per user that has any existing data
INSERT INTO semesters (user_id, name, start_date, is_active)
SELECT u.user_id, 'Semester 1', COALESCE(l.first_date, CURRENT_DATE), TRUE
FROM (
  SELECT user_id FROM subjects
  UNION SELECT user_id FROM attendance_logs
  UNION SELECT user_id FROM holidays
  UNION SELECT user_id FROM events
  UNION SELECT user_id FROM placement_sessions
) u
LEFT JOIN (
  SELECT user_id, MIN(marked_at) AS first_date
  FROM attendance_logs
  GROUP BY user_id
) l ON l.user_id = u.user_id
WHERE NOT EXISTS (
  SELECT 1 FROM semesters s WHERE s.user_id = u.user_id
);

-- Scope existing tables by semester
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE subjects s SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = s.user_id AND sem.is_active AND s.semester_id IS NULL;
ALTER TABLE subjects ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_subjects_semester_id ON subjects(semester_id);

ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE attendance_logs l SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = l.user_id AND sem.is_active AND l.semester_id IS NULL;
ALTER TABLE attendance_logs ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_attendance_logs_semester_id ON attendance_logs(semester_id);

ALTER TABLE holidays ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE holidays h SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = h.user_id AND sem.is_active AND h.semester_id IS NULL;
ALTER TABLE holidays ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_holidays_semester_id ON holidays(semester_id);

ALTER TABLE events ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE events e SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = e.user_id AND sem.is_active AND e.semester_id IS NULL;
ALTER TABLE events ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_events_semester_id ON events(semester_id);

ALTER TABLE placement_sessions ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE placement_sessions p SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = p.user_id AND sem.is_active AND p.semester_id IS NULL;
ALTER TABLE placement_sessions ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_placement_sessions_semester_id ON placement_sessions(semester_id);

-- Exactly one active semester per user
CREATE UNIQUE INDEX IF NOT EXISTS idx_semesters_one_active_per_user
  ON semesters(user_id) WHERE is_active;

-- RLS
ALTER TABLE semesters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own semesters" ON semesters;
DROP POLICY IF EXISTS "Users can create their own semesters" ON semesters;
DROP POLICY IF EXISTS "Users can update their own semesters" ON semesters;
DROP POLICY IF EXISTS "Users can delete their own semesters" ON semesters;

CREATE POLICY "Users can view their own semesters"
  ON semesters FOR SELECT
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can create their own semesters"
  ON semesters FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can update their own semesters"
  ON semesters FOR UPDATE
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete their own semesters"
  ON semesters FOR DELETE
  USING ((select auth.uid()) = user_id);

-- Atomic: archive current active semester and start a new one
CREATE OR REPLACE FUNCTION start_new_semester(p_name TEXT)
RETURNS semesters
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_new semesters;
BEGIN
  IF NULLIF(TRIM(p_name), '') IS NULL THEN
    RAISE EXCEPTION 'Semester name must not be empty';
  END IF;

  UPDATE semesters
     SET is_active = FALSE, end_date = CURRENT_DATE
   WHERE user_id = (select auth.uid()) AND is_active;

  INSERT INTO semesters (user_id, name, start_date, is_active)
  VALUES ((select auth.uid()), TRIM(p_name), CURRENT_DATE, TRUE)
  RETURNING * INTO v_new;

  RETURN v_new;
END;
$$;

-- Atomic: restore an archived semester to active (archives the current one)
CREATE OR REPLACE FUNCTION set_active_semester(p_semester_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM semesters
    WHERE id = p_semester_id AND user_id = (select auth.uid())
  ) THEN
    RAISE EXCEPTION 'Semester not found';
  END IF;

  UPDATE semesters
     SET is_active = FALSE, end_date = CURRENT_DATE
   WHERE user_id = (select auth.uid()) AND is_active AND id <> p_semester_id;

  UPDATE semesters
     SET is_active = TRUE, end_date = NULL
   WHERE user_id = (select auth.uid()) AND id = p_semester_id;
END;
$$;
```

- [ ] **Step 2: Update `supabase/schema.sql` (current-state script)**

1. Immediately after the `CREATE EXTENSION` lines and `-- TABLES` header, before `CREATE TABLE IF NOT EXISTS subjects`, insert the full `semesters` table definition (same as Step 1's `CREATE TABLE IF NOT EXISTS semesters (...)` block).
2. In `CREATE TABLE IF NOT EXISTS subjects`, add before `created_at`:
```sql
  semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE NOT NULL,
```
3. Same addition inside the `attendance_logs`, `holidays`, `events`, and `placement_sessions` CREATE TABLE statements (before `created_at` where one exists; for `attendance_logs` add it after `session_number ...` line, keeping the trailing `UNIQUE(...)` last).
4. In the INDEXES section add:
```sql
CREATE INDEX IF NOT EXISTS idx_semesters_user_id ON semesters(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_semesters_one_active_per_user ON semesters(user_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_subjects_semester_id ON subjects(semester_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_semester_id ON attendance_logs(semester_id);
CREATE INDEX IF NOT EXISTS idx_holidays_semester_id ON holidays(semester_id);
CREATE INDEX IF NOT EXISTS idx_events_semester_id ON events(semester_id);
CREATE INDEX IF NOT EXISTS idx_placement_sessions_semester_id ON placement_sessions(semester_id);
```
5. In the RLS section: `ALTER TABLE semesters ENABLE ROW LEVEL SECURITY;` plus the four `semesters` policies (same text as Step 1).
6. At the end of the file, append both RPC functions from Step 1 verbatim.

- [ ] **Step 3: Update `supabase/reset.sql`**

Append at the end:
```sql
DROP TABLE IF EXISTS semesters CASCADE;
DROP FUNCTION IF EXISTS start_new_semester(TEXT);
DROP FUNCTION IF EXISTS set_active_semester(UUID);
```

- [ ] **Step 4: Manual step (user) — cannot be automated here**

Tell the user: run `supabase/migrations/20260720_create_semesters.sql` in the Supabase SQL Editor against the real project. The app's semester features require it. Verification: `select name, is_active from semesters;` should show one active "Semester 1" per existing user, and `\d subjects` should show `semester_id`.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20260720_create_semesters.sql supabase/schema.sql supabase/reset.sql
git commit -m "feat: add semesters migration with backfill and transition RPCs"
```

---

### Task 3: attendanceStore semester scoping (TDD)

**Files:**
- Modify: `src/stores/attendanceStore.ts`
- Modify: `src/stores/attendanceStore.test.ts`

- [ ] **Step 1: Update the existing test + add failing tests**

In `src/stores/attendanceStore.test.ts`:

1. Extend the insert interface:
```ts
interface AttendanceInsert {
  subject_id: string
  user_id: string
  status: AttendanceStatus
  marked_at: string
  session_number: number
  semester_id?: string
}
```
2. In `beforeEach`, after the existing `useAttendanceStore.setState({...})` call, add:
```ts
    useAttendanceStore.setState({ semesterId: 'sem-1', readOnly: false })
```
3. In the existing test's `toMatchObject`, add `semester_id: 'sem-1',`.
4. Append a new test inside the same `describe`:
```ts
  it('rejects marking when the loaded semester is read-only', async () => {
    useAttendanceStore.setState({ readOnly: true })

    const result = await useAttendanceStore
      .getState()
      .markAttendance('subject-1', 'user-1', 'present')

    expect(result).toBe(false)
    expect(db.insertedRows).toHaveLength(0)
    expect(useAttendanceStore.getState().error).toMatch(/read-only/i)
  })
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- src/stores/attendanceStore.test.ts`
Expected: FAIL — existing test now expects `semester_id: 'sem-1'` (insert lacks it); new test fails because markAttendance inserts anyway.

- [ ] **Step 3: Implement store changes**

In `src/stores/attendanceStore.ts`:

1. In `AttendanceState` add fields (after `events: Event[]`):
```ts
    semesterId: string | null
    readOnly: boolean
```
2. Change fetch signatures:
```ts
    fetchSubjects: (userId: string, semesterId?: string) => Promise<void>
    fetchAttendanceLogs: (userId: string, semesterId?: string) => Promise<void>
    fetchEvents: (userId: string, semesterId?: string) => Promise<void>
    fetchHolidays: (userId: string, semesterId?: string) => Promise<void>
```
3. Change insert-action signatures (semester_id is injected by the store):
```ts
    addSubject: (subject: Omit<Subject, 'id' | 'created_at' | 'semester_id'>) => Promise<void>
    addHoliday: (holiday: Omit<Holiday, 'id' | 'created_at' | 'semester_id'>) => Promise<void>
    addEvent: (event: Omit<Event, 'id' | 'created_at' | 'semester_id'>) => Promise<void>
```
4. In `initialState` add:
```ts
    semesterId: null,
    readOnly: false,
```
5. Add this guard helper above the `useAttendanceStore` definition:
```ts
const readOnlyError = { error: 'This semester is archived (read-only)', loading: false } as const
```
6. `fetchSubjects`: at the top compute `const sid = semesterId ?? get().semesterId`. Change the subjects query to:
```ts
                    let subjectsQuery = supabase
                        .from('subjects')
                        .select('*')
                        .eq('user_id', userId)
                    if (sid) subjectsQuery = subjectsQuery.eq('semester_id', sid)
                    const { data: subjects, error } = await subjectsQuery
                        .order('created_at', { ascending: false })
```
Change the logs query identically (`.eq('semester_id', sid)` when set, no `.order`). In the final `set(...)` include `...(sid ? { semesterId: sid } : {}),`.
7. `fetchAttendanceLogs` / `fetchHolidays` / `fetchEvents`: same pattern — optional `semesterId` param, `const sid = semesterId ?? get().semesterId`, conditional `.eq('semester_id', sid)` before `.order(...)`.
8. `markAttendance`: as the first statement add:
```ts
                if (get().readOnly) {
                    set(readOnlyError)
                    return false
                }
```
and in the insert object add `...(get().semesterId ? { semester_id: get().semesterId! } : {}),`.
9. `deleteAttendanceLog`: same readOnly guard at the top (returns `false`).
10. `addSubject` / `addHoliday` / `addEvent`: guard at top:
```ts
                if (get().readOnly) {
                    set(readOnlyError)
                    return
                }
```
and insert `{ ...subject, ...(get().semesterId ? { semester_id: get().semesterId! } : {}) }` (same shape for holiday/event).
11. `updateSubject` / `deleteSubject` / `addTimetableEntry` / `deleteTimetableEntry` / `deleteHoliday` / `deleteEvent`: add the same early-return guard (`return`, no value).
12. In `partialize`, add `semesterId: state.semesterId,` (do NOT persist `readOnly`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- src/stores/attendanceStore.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Verify lint + build**

Run: `npm run lint && npx tsc -b`
Expected: clean (all existing call sites still compile because the new params are optional).

- [ ] **Step 6: Commit**

```bash
git add src/stores/attendanceStore.ts src/stores/attendanceStore.test.ts
git commit -m "feat: scope attendance store by semester with read-only guard"
```

---

### Task 4: placementStore semester scoping (TDD)

**Files:**
- Modify: `src/stores/placementStore.ts`
- Create: `src/stores/placementStore.test.ts`

- [ ] **Step 1: Write the failing test file**

Create `src/stores/placementStore.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/stores/placementStore.test.ts`
Expected: FAIL — `reset()`/types mismatch (`semesterId`/`readOnly` don't exist yet) and no `semester_id` behavior.

- [ ] **Step 3: Implement store changes**

In `src/stores/placementStore.ts`:

1. In `PlacementState` add fields and signature changes:
```ts
    semesterId: string | null
    readOnly: boolean
    fetchSessions: (userId: string, semesterId?: string) => Promise<void>
    addSession: (session: Omit<PlacementSession, 'id' | 'created_at' | 'semester_id'>) => Promise<boolean>
```
2. In `initialState` add `semesterId: null,` and `readOnly: false,`.
3. `fetchSessions`:
```ts
    fetchSessions: async (userId: string, semesterId?: string) => {
        const sid = semesterId ?? get().semesterId
        set({ loading: true, error: null })
        try {
            let query = supabase
                .from('placement_sessions')
                .select('*')
                .eq('user_id', userId)
            if (sid) query = query.eq('semester_id', sid)
            const { data, error } = await query.order('date', { ascending: false })

            if (error) throw error
            set({ sessions: data || [], ...(sid ? { semesterId: sid } : {}), loading: false })
        } catch (err) {
            set({ error: getErrorMessage(err), loading: false })
        }
    },
```
(`get()` requires the store creator's second parameter — change `(set) => ({...})` to `(set, get) => ({...})`.)
4. `addSession`: first statement —
```ts
        if (get().readOnly) {
            set({ error: 'This semester is archived (read-only)', loading: false })
            return false
        }
```
and insert `{ ...session, ...(get().semesterId ? { semester_id: get().semesterId! } : {}) }`.
5. `updateSessionStatus` / `deleteSession`: same early guard, `return false`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/stores/placementStore.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Verify lint + build, then commit**

Run: `npm run lint && npx tsc -b`
Expected: clean.

```bash
git add src/stores/placementStore.ts src/stores/placementStore.test.ts
git commit -m "feat: scope placement store by semester with read-only guard"
```

---

### Task 5: semesterStore (TDD)

**Files:**
- Create: `src/stores/semesterStore.ts`
- Create: `src/stores/semesterStore.test.ts`

- [ ] **Step 1: Write the failing test file**

Create `src/stores/semesterStore.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Semester } from '@/lib/database.types'

const db = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  tables: {} as Record<string, Record<string, unknown>[]>,
  inserted: [] as Array<{ table: string; row: Record<string, unknown> }>,
  deleted: [] as Array<{ table: string; id: string }>,
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: db.from,
    rpc: db.rpc,
  },
}))

import { useSemesterStore } from '@/stores/semesterStore'
import { useAttendanceStore } from '@/stores/attendanceStore'
import { usePlacementStore } from '@/stores/placementStore'

const SEM1: Semester = {
  id: 'sem-1',
  user_id: 'user-1',
  name: 'Semester 1',
  start_date: '2026-01-05',
  end_date: '2026-05-30',
  is_active: false,
  created_at: '2026-01-01T00:00:00.000Z',
}

const SEM2: Semester = {
  id: 'sem-2',
  user_id: 'user-1',
  name: 'Semester 2',
  start_date: '2026-07-20',
  end_date: null,
  is_active: true,
  created_at: '2026-07-20T00:00:00.000Z',
}

const SEM3: Semester = {
  id: 'sem-3',
  user_id: 'user-1',
  name: 'Semester 3',
  start_date: '2026-07-20',
  end_date: null,
  is_active: true,
  created_at: '2026-07-20T00:00:00.000Z',
}

const makeSelectChain = (table: string) => {
  const chain = {
    eq: vi.fn(),
    in: vi.fn(),
    order: vi.fn(async () => ({ data: db.tables[table] ?? [], error: null })),
    maybeSingle: vi.fn(async () => ({ data: (db.tables[table] ?? [])[0] ?? null, error: null })),
    single: vi.fn(async () => ({ data: (db.tables[table] ?? [])[0] ?? null, error: null })),
  }
  chain.eq.mockReturnValue(chain)
  chain.in.mockReturnValue(chain)
  return chain
}

const makeInsertChain = (table: string) => {
  const chain = {
    select: vi.fn(),
    single: vi.fn(async () => ({
      data: { id: `new-${table}-1`, ...db.inserted.at(-1)?.row },
      error: null,
    })),
  }
  chain.select.mockReturnValue(chain)
  return chain
}

beforeEach(() => {
  db.tables = {}
  db.inserted.length = 0
  db.deleted.length = 0
  db.from.mockReset()
  db.rpc.mockReset()
  db.from.mockImplementation((table: string) => ({
    select: vi.fn(() => makeSelectChain(table)),
    insert: vi.fn((row: Record<string, unknown>) => {
      db.inserted.push({ table, row })
      return makeInsertChain(table)
    }),
    update: vi.fn(() => ({
      eq: vi.fn(async () => ({ data: null, error: null })),
    })),
    delete: vi.fn(() => ({
      eq: vi.fn(async (col: string, val: string) => {
        db.deleted.push({ table, id: val })
        return { data: null, error: null }
      }),
    })),
  }))
  useSemesterStore.setState({
    semesters: [],
    activeSemesterId: null,
    viewingSemesterId: null,
    loading: false,
    error: null,
  })
  useAttendanceStore.getState().reset()
  usePlacementStore.getState().reset()
})

describe('semesterStore', () => {
  it('creates "Semester 1" when the user has no semesters', async () => {
    await useSemesterStore.getState().initialize('user-1')

    expect(db.inserted.some(r => r.table === 'semesters' && r.row.is_active === true)).toBe(true)
    expect(useSemesterStore.getState().activeSemesterId).toBe('new-semesters-1')
    expect(useSemesterStore.getState().viewingSemesterId).toBe('new-semesters-1')
    expect(useAttendanceStore.getState().semesterId).toBe('new-semesters-1')
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })

  it('keeps a persisted archive selection and marks data stores read-only', async () => {
    db.tables.semesters = [SEM2, SEM1]
    useSemesterStore.setState({ viewingSemesterId: 'sem-1' })

    await useSemesterStore.getState().initialize('user-1')

    expect(useSemesterStore.getState().activeSemesterId).toBe('sem-2')
    expect(useSemesterStore.getState().viewingSemesterId).toBe('sem-1')
    expect(useAttendanceStore.getState().semesterId).toBe('sem-1')
    expect(useAttendanceStore.getState().readOnly).toBe(true)
    expect(usePlacementStore.getState().readOnly).toBe(true)
  })

  it('falls back to the active semester when the persisted viewing id is gone', async () => {
    db.tables.semesters = [SEM2]
    useSemesterStore.setState({ viewingSemesterId: 'sem-deleted' })

    await useSemesterStore.getState().initialize('user-1')

    expect(useSemesterStore.getState().viewingSemesterId).toBe('sem-2')
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })

  it('startNewSemester calls the RPC and resets the data stores', async () => {
    db.tables.semesters = [SEM2]
    useSemesterStore.setState({ semesters: [SEM2], activeSemesterId: 'sem-2', viewingSemesterId: 'sem-2' })
    useAttendanceStore.setState({ semesterId: 'sem-2' })
    db.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      expect(fn).toBe('start_new_semester')
      expect(args).toEqual({ p_name: 'Semester 3' })
      return { data: SEM3, error: null }
    })

    const ok = await useSemesterStore.getState().startNewSemester('Semester 3')

    expect(ok).toBe(true)
    const state = useSemesterStore.getState()
    expect(state.activeSemesterId).toBe('sem-3')
    expect(state.viewingSemesterId).toBe('sem-3')
    expect(state.semesters.find(s => s.id === 'sem-2')?.is_active).toBe(false)
    expect(useAttendanceStore.getState().semesterId).toBe('sem-3')
    expect(useAttendanceStore.getState().subjects).toEqual([])
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })

  it('restoreSemester flips the active flag and loads it editable', async () => {
    db.tables.semesters = [SEM2, SEM1]
    useSemesterStore.setState({ semesters: [SEM2, SEM1], activeSemesterId: 'sem-2', viewingSemesterId: 'sem-2' })
    db.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      expect(fn).toBe('set_active_semester')
      expect(args).toEqual({ p_semester_id: 'sem-1' })
      return { data: null, error: null }
    })

    const ok = await useSemesterStore.getState().restoreSemester('sem-1')

    expect(ok).toBe(true)
    const state = useSemesterStore.getState()
    expect(state.activeSemesterId).toBe('sem-1')
    expect(state.viewingSemesterId).toBe('sem-1')
    expect(state.semesters.find(s => s.id === 'sem-1')?.is_active).toBe(true)
    expect(state.semesters.find(s => s.id === 'sem-2')?.is_active).toBe(false)
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })

  it('deleteSemester refuses to delete the active semester', async () => {
    useSemesterStore.setState({ semesters: [SEM2], activeSemesterId: 'sem-2', viewingSemesterId: 'sem-2' })

    const ok = await useSemesterStore.getState().deleteSemester('sem-2')

    expect(ok).toBe(false)
    expect(db.deleted).toHaveLength(0)
    expect(useSemesterStore.getState().error).toMatch(/active/i)
  })

  it('deleteSemester on a viewed archive falls back to the active semester', async () => {
    db.tables.semesters = [SEM2, SEM1]
    useSemesterStore.setState({ semesters: [SEM2, SEM1], activeSemesterId: 'sem-2', viewingSemesterId: 'sem-1' })
    useAttendanceStore.setState({ semesterId: 'sem-1', readOnly: true })

    const ok = await useSemesterStore.getState().deleteSemester('sem-1')

    expect(ok).toBe(true)
    expect(db.deleted).toEqual([{ table: 'semesters', id: 'sem-1' }])
    expect(useSemesterStore.getState().viewingSemesterId).toBe('sem-2')
    expect(useAttendanceStore.getState().readOnly).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/stores/semesterStore.test.ts`
Expected: FAIL — module `@/stores/semesterStore` not found.

- [ ] **Step 3: Implement `src/stores/semesterStore.ts`**

Write the complete file:

```ts
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { supabase } from '@/lib/supabase'
import { getLocalDateString } from '@/lib/date'
import type { Semester } from '@/lib/database.types'
import { useAttendanceStore } from '@/stores/attendanceStore'
import { usePlacementStore } from '@/stores/placementStore'

interface SemesterState {
    semesters: Semester[]
    activeSemesterId: string | null
    viewingSemesterId: string | null
    loading: boolean
    error: string | null

    initialize: (userId: string) => Promise<void>
    fetchSemesters: (userId: string) => Promise<Semester[]>
    ensureActiveSemester: (userId: string) => Promise<Semester | null>
    startNewSemester: (name: string) => Promise<boolean>
    viewSemester: (id: string) => Promise<void>
    restoreSemester: (id: string) => Promise<boolean>
    deleteSemester: (id: string) => Promise<boolean>
    updateSemesterDates: (id: string, dates: { start_date?: string | null; end_date?: string | null }) => Promise<boolean>
    clearError: () => void
    reset: () => void
}

/**
 * Points the data stores at a semester and loads its data.
 * Resets cached data only when switching to a different semester,
 * so a plain reload keeps the persisted cache for instant paint.
 */
const loadSemesterData = async (userId: string, semesterId: string, readOnly: boolean) => {
    const attendance = useAttendanceStore.getState()
    const placement = usePlacementStore.getState()

    if (attendance.semesterId !== semesterId) {
        attendance.reset()
        placement.reset()
    }

    useAttendanceStore.setState({ semesterId, readOnly })
    usePlacementStore.setState({ semesterId, readOnly })

    await Promise.all([
        useAttendanceStore.getState().fetchSubjects(userId, semesterId),
        useAttendanceStore.getState().fetchHolidays(userId, semesterId),
        useAttendanceStore.getState().fetchEvents(userId, semesterId),
        usePlacementStore.getState().fetchSessions(userId, semesterId),
    ])
}

export const useSemesterStore = create<SemesterState>()(
    persist(
        (set, get) => ({
            semesters: [],
            activeSemesterId: null,
            viewingSemesterId: null,
            loading: false,
            error: null,

            initialize: async (userId: string) => {
                if (!userId) return
                set({ loading: true, error: null })
                try {
                    await get().fetchSemesters(userId)
                    const active = await get().ensureActiveSemester(userId)
                    if (!active) throw new Error('Could not initialize a semester')

                    const persistedViewing = get().viewingSemesterId
                    const viewingExists = persistedViewing
                        ? get().semesters.some(s => s.id === persistedViewing)
                        : false
                    const viewingId = viewingExists ? persistedViewing! : active.id

                    set({
                        activeSemesterId: active.id,
                        viewingSemesterId: viewingId,
                        loading: false,
                    })

                    await loadSemesterData(userId, viewingId, viewingId !== active.id)
                } catch (err) {
                    set({
                        loading: false,
                        error: err instanceof Error ? err.message : 'Failed to initialize semesters',
                    })
                }
            },

            fetchSemesters: async (userId: string) => {
                const { data, error } = await supabase
                    .from('semesters')
                    .select('*')
                    .eq('user_id', userId)
                    .order('created_at', { ascending: false })

                if (error) {
                    set({ error: error.message })
                    return get().semesters
                }
                const rows = (data || []) as Semester[]
                set({ semesters: rows })
                return rows
            },

            ensureActiveSemester: async (userId: string) => {
                const existing = get().semesters.find(s => s.is_active)
                if (existing) return existing

                const { data, error } = await supabase
                    .from('semesters')
                    .insert({ user_id: userId, name: 'Semester 1', is_active: true })
                    .select()
                    .single()

                if (error) {
                    // Race with another tab: adopt whatever active semester now exists
                    const { data: rows } = await supabase
                        .from('semesters')
                        .select('*')
                        .eq('user_id', userId)
                        .eq('is_active', true)
                        .order('created_at', { ascending: false })
                    const adopted = (rows?.[0] ?? null) as Semester | null
                    if (adopted) {
                        set(s => ({
                            semesters: s.semesters.some(x => x.id === adopted.id)
                                ? s.semesters
                                : [adopted, ...s.semesters],
                        }))
                        return adopted
                    }
                    set({ error: error.message })
                    return null
                }

                const created = data as Semester
                set(s => ({ semesters: [created, ...s.semesters] }))
                return created
            },

            startNewSemester: async (name: string) => {
                const trimmed = name.trim()
                if (!trimmed) {
                    set({ error: 'Semester name is required' })
                    return false
                }
                set({ loading: true, error: null })
                const { data, error } = await supabase.rpc('start_new_semester', { p_name: trimmed })
                if (error) {
                    set({ loading: false, error: error.message })
                    return false
                }
                const created = data as Semester
                set(s => ({
                    semesters: [
                        created,
                        ...s.semesters.map(sem => ({ ...sem, is_active: false })),
                    ],
                    activeSemesterId: created.id,
                    viewingSemesterId: created.id,
                    loading: false,
                }))
                await loadSemesterData(created.user_id, created.id, false)
                return true
            },

            viewSemester: async (id: string) => {
                const target = get().semesters.find(s => s.id === id)
                if (!target) {
                    set({ error: 'Semester not found' })
                    return
                }
                set({ viewingSemesterId: id, error: null })
                await loadSemesterData(target.user_id, id, id !== get().activeSemesterId)
            },

            restoreSemester: async (id: string) => {
                if (id === get().activeSemesterId) return true
                const target = get().semesters.find(s => s.id === id)
                if (!target) {
                    set({ error: 'Semester not found' })
                    return false
                }
                set({ loading: true, error: null })
                const { error } = await supabase.rpc('set_active_semester', { p_semester_id: id })
                if (error) {
                    set({ loading: false, error: error.message })
                    return false
                }
                const previousActiveId = get().activeSemesterId
                const today = getLocalDateString()
                set(s => ({
                    semesters: s.semesters.map(sem => ({
                        ...sem,
                        is_active: sem.id === id,
                        end_date: sem.id === id
                            ? null
                            : sem.id === previousActiveId
                                ? today
                                : sem.end_date,
                    })),
                    activeSemesterId: id,
                    viewingSemesterId: id,
                    loading: false,
                }))
                await loadSemesterData(target.user_id, id, false)
                return true
            },

            deleteSemester: async (id: string) => {
                if (id === get().activeSemesterId) {
                    set({ error: 'Cannot delete the active semester' })
                    return false
                }
                set({ loading: true, error: null })
                const { error } = await supabase.from('semesters').delete().eq('id', id)
                if (error) {
                    set({ loading: false, error: error.message })
                    return false
                }
                const wasViewing = get().viewingSemesterId === id
                set(s => ({
                    semesters: s.semesters.filter(sem => sem.id !== id),
                    loading: false,
                }))
                const activeId = get().activeSemesterId
                if (wasViewing && activeId) {
                    await get().viewSemester(activeId)
                }
                return true
            },

            updateSemesterDates: async (id, dates) => {
                const { error } = await supabase.from('semesters').update(dates).eq('id', id)
                if (error) {
                    set({ error: error.message })
                    return false
                }
                set(s => ({
                    semesters: s.semesters.map(sem => sem.id === id ? { ...sem, ...dates } : sem),
                }))
                return true
            },

            clearError: () => set({ error: null }),

            reset: () => set({
                semesters: [],
                activeSemesterId: null,
                viewingSemesterId: null,
                loading: false,
                error: null,
            }),
        }),
        {
            name: 'attendly-semesters',
            partialize: (state) => ({
                activeSemesterId: state.activeSemesterId,
                viewingSemesterId: state.viewingSemesterId,
            }),
        }
    )
)
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/stores/semesterStore.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Verify lint + build, then commit**

Run: `npm run lint && npx tsc -b`
Expected: clean.

```bash
git add src/stores/semesterStore.ts src/stores/semesterStore.test.ts
git commit -m "feat: add semester store with archive, restore, and switching"
```

---

### Task 6: Dashboard wiring

**Files:**
- Modify: `src/pages/Dashboard.tsx`

- [ ] **Step 1: Swap the data-loading effect to semesterStore.initialize**

1. Add import:
```ts
import { useSemesterStore } from '@/stores/semesterStore'
```
2. In the `useAttendanceStore()` destructure, remove `fetchSubjects`, `fetchEvents`, `fetchHolidays` (keep `subjects`, `timetable`, `attendanceLogs`, `events`, `holidays`, `autoLocationAttendance`, `markAttendance`). After it add:
```ts
    const {
        semesters,
        activeSemesterId,
        viewingSemesterId,
        initialize: initializeSemesters,
        viewSemester,
    } = useSemesterStore()
    const isViewingArchive = viewingSemesterId !== null && viewingSemesterId !== activeSemesterId
    const viewingSemester = semesters.find(s => s.id === viewingSemesterId)
```
3. Replace the initial effect:
```ts
    useEffect(() => {
        if (user) {
            fetchSubjects(user.id)
            fetchEvents(user.id)
            fetchHolidays(user.id)
        }
    }, [user, fetchSubjects, fetchEvents, fetchHolidays])
```
with:
```ts
    useEffect(() => {
        if (user) {
            void initializeSemesters(user.id)
        }
    }, [user, initializeSemesters])
```

- [ ] **Step 2: Gate auto-attendance on live mode**

In the auto-mark effect, after:
```ts
        if (autoLocationAttendance.campusLat == null || autoLocationAttendance.campusLng == null) return
```
add:
```ts
        if (isViewingArchive) return
```
and add `isViewingArchive` to that effect's dependency array.

- [ ] **Step 3: Add the read-only archive banner**

Immediately after the closing `</div>` of the sticky nav block (the line before `{activeView === 'placement' ? (`), insert:
```tsx
            {isViewingArchive && viewingSemester && (
                <div className="container relative z-10 mb-4">
                    <div className="card p-3 md:p-4 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-white/70">
                            Viewing <span className="text-white font-medium">{viewingSemester.name}</span>
                            <span className="text-amber-400"> (archived)</span> — read-only
                        </p>
                        <button
                            onClick={() => activeSemesterId && void viewSemester(activeSemesterId)}
                            className="text-xs px-3 py-1.5 rounded-full bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 transition-colors font-medium"
                        >
                            Back to current semester
                        </button>
                    </div>
                </div>
            )}
```

- [ ] **Step 4: Hide Add Class / Add Subject dock items in archive mode**

In the `dockItems` useMemo, remove the `Add Class` and `Add Subject` object literals and build the list conditionally. Full replacement:
```ts
    const dockItems = useMemo(() => [
        {
            icon: <Home className="w-5 h-5 text-white" />,
            label: 'Home',
            onClick: () => { setActiveView('dashboard'); window.scrollTo({ top: 0, behavior: 'smooth' }) }
        },
        ...(!isViewingArchive ? [
            {
                icon: <BookOpen className="w-5 h-5 text-white" />,
                label: 'Add Class',
                onClick: () => setShowAddClassModal(true)
            },
            {
                icon: <Plus className="w-5 h-5 text-white" />,
                label: 'Add Subject',
                onClick: () => setShowAddModal(true)
            },
        ] : []),
        {
            icon: <Briefcase className={`w-5 h-5 ${activeView === 'placement' ? 'text-amber-400' : 'text-white'}`} />,
            label: 'Placements',
            onClick: () => { setActiveView(activeView === 'placement' ? 'dashboard' : 'placement'); window.scrollTo({ top: 0, behavior: 'smooth' }) }
        },
        {
            icon: <History className="w-5 h-5 text-white" />,
            label: 'History',
            onClick: () => setShowHistory(true)
        },
        {
            icon: <Calendar className="w-5 h-5 text-indigo-400" />,
            label: 'Events',
            onClick: () => setShowEvents(true)
        },
        {
            icon: <PartyPopper className="w-5 h-5 text-orange-400" />,
            label: 'Holidays',
            onClick: () => setShowHolidays(true)
        },
        {
            icon: <Settings className="w-5 h-5 text-white/70" />,
            label: 'Settings',
            onClick: () => setShowSettings(true)
        },
    ], [activeView, isViewingArchive])
```

- [ ] **Step 5: Hide the empty-state "Add First Subject" button in archive mode**

In the `subjects.length === 0` empty state, wrap the button:
```tsx
                                {!isViewingArchive && (
                                    <button
                                        onClick={() => setShowAddModal(true)}
                                        className="inline-flex items-center gap-2 bg-white text-black font-semibold px-6 py-3 rounded-full hover:bg-white/90 transition-colors"
                                    >
                                        <Plus className="w-5 h-5" />
                                        Add First Subject
                                    </button>
                                )}
```

- [ ] **Step 6: Verify + commit**

Run: `npm run lint && npm test && npx tsc -b`
Expected: clean; all tests pass.

```bash
git add src/pages/Dashboard.tsx
git commit -m "feat: load data via semester store and show read-only archive banner"
```

---

### Task 7: SettingsModal semester management

**Files:**
- Modify: `src/components/SettingsModal.tsx`

- [ ] **Step 1: Wire semesterStore**

1. Add import:
```ts
import { useSemesterStore } from '@/stores/semesterStore'
```
2. In the `useAttendanceStore()` destructure, remove `semesterSettings` and `setSemesterSettings` (keep the rest). After the notification store destructure add:
```ts
    const {
        semesters,
        activeSemesterId,
        viewingSemesterId,
        startNewSemester,
        viewSemester,
        restoreSemester,
        deleteSemester,
        updateSemesterDates,
        error: semesterError,
    } = useSemesterStore()
    const activeSemester = semesters.find(s => s.id === activeSemesterId)
    const viewingSemester = semesters.find(s => s.id === viewingSemesterId)
```

- [ ] **Step 2: Rebind the final report to the viewing semester**

In `handleEndSemester`, replace:
```ts
                semester: {
                    startDate: semesterSettings.startDate,
                    endDate: semesterSettings.endDate || new Date(),
                },
```
with:
```ts
                semester: {
                    startDate: viewingSemester?.start_date ?? null,
                    endDate: viewingSemester?.end_date || new Date(),
                },
```
and delete the `setSemesterSettings({...})` call that follows. (`getLocalDateString` import stays if still used elsewhere in the file; remove it if not.)

- [ ] **Step 3: Add the semester action handlers**

After `handleSaveCampusLink`, add:
```ts
    const handleStartNewSemester = async () => {
        if (!activeSemester) return
        if (!confirm(`Archive "${activeSemester.name}" and start a fresh semester? Its data is kept and can be viewed or restored later.`)) return
        const suggested = `Semester ${semesters.length + 1}`
        const name = prompt('Name for the new semester:', suggested)
        if (name === null) return
        setLoadingAction('new-semester')
        const ok = await startNewSemester(name.trim() || suggested)
        setActionMessage(ok
            ? { type: 'success', text: 'New semester started. Fresh slate!' }
            : { type: 'error', text: semesterError || 'Failed to start new semester.' })
        setLoadingAction(null)
    }

    const handleViewSemester = async (id: string) => {
        await viewSemester(id)
        handleClose()
    }

    const handleRestoreSemester = async (id: string) => {
        const target = semesters.find(s => s.id === id)
        if (!target) return
        if (!confirm(`Archive the current semester and make "${target.name}" active again?`)) return
        setLoadingAction('restore-semester')
        const ok = await restoreSemester(id)
        setActionMessage(ok
            ? { type: 'success', text: `"${target.name}" is now active.` }
            : { type: 'error', text: 'Failed to restore semester.' })
        setLoadingAction(null)
    }

    const handleDeleteSemester = async (id: string) => {
        const target = semesters.find(s => s.id === id)
        if (!target) return
        if (!confirm(`Permanently delete "${target.name}" and ALL its subjects, attendance, and placement data?`)) return
        if (!confirm('This cannot be undone. Really delete?')) return
        setLoadingAction('delete-semester')
        const ok = await deleteSemester(id)
        setActionMessage(ok
            ? { type: 'success', text: 'Semester deleted.' }
            : { type: 'error', text: 'Failed to delete semester.' })
        setLoadingAction(null)
    }
```

- [ ] **Step 4: Add the "Semesters" card and rebind the date pickers (Academic view)**

In `renderAcademicView`, insert this card as the FIRST child of the outer `<div className="space-y-4">`:
```tsx
            <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                <p className="text-white font-medium mb-3">Semesters</p>

                <div className="space-y-2 mb-3">
                    {semesters.map((sem) => (
                        <div
                            key={sem.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-black/20 border border-white/5"
                        >
                            <div className="min-w-0">
                                <p className="text-white text-sm font-medium truncate">
                                    {sem.name}
                                    {sem.is_active ? (
                                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-green-500/10 text-green-400 font-medium">Active</span>
                                    ) : (
                                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/50 font-medium">Archived</span>
                                    )}
                                </p>
                                <p className="text-white/30 text-[11px]">
                                    {sem.start_date || '—'} → {sem.end_date || 'present'}
                                </p>
                            </div>
                            {!sem.is_active && (
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        onClick={() => void handleViewSemester(sem.id)}
                                        className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs transition-colors"
                                    >
                                        View
                                    </button>
                                    <button
                                        onClick={() => void handleRestoreSemester(sem.id)}
                                        disabled={loadingAction === 'restore-semester'}
                                        className="px-2.5 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 text-indigo-300 text-xs transition-colors disabled:opacity-50"
                                    >
                                        Make Active
                                    </button>
                                    <button
                                        onClick={() => void handleDeleteSemester(sem.id)}
                                        disabled={loadingAction === 'delete-semester'}
                                        className="px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 text-xs transition-colors disabled:opacity-50"
                                    >
                                        Delete
                                    </button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>

                <button
                    onClick={() => void handleStartNewSemester()}
                    disabled={loadingAction === 'new-semester' || !activeSemester}
                    className="w-full p-3 rounded-xl bg-white text-black font-semibold text-sm hover:bg-white/90 transition-colors disabled:opacity-50"
                >
                    {loadingAction === 'new-semester' ? 'Starting...' : 'Start New Semester'}
                </button>
            </div>
```

In the existing "Semester Schedule" card, rebind both inputs to the **viewing** semester (falls back to active):

Replace the Start Date input's `value`/`onChange`:
```tsx
                            value={viewingSemester?.start_date ?? ''}
                            onChange={(e) => {
                                const sem = viewingSemester ?? activeSemester
                                if (sem) void updateSemesterDates(sem.id, { start_date: e.target.value || null })
                            }}
```
Replace the End Date input's `value`/`onChange`:
```tsx
                            value={viewingSemester?.end_date ?? ''}
                            onChange={(e) => {
                                const sem = viewingSemester ?? activeSemester
                                if (sem) void updateSemesterDates(sem.id, { end_date: e.target.value || null })
                            }}
```

- [ ] **Step 5: Verify + commit**

Run: `npm run lint && npx tsc -b`
Expected: clean. NOTE: `semesterSettings`/`setSemesterSettings` still exist in attendanceStore (removed in Task 8) — no usages should remain in this file.

```bash
git add src/components/SettingsModal.tsx
git commit -m "feat: manage semesters from academic settings"
```

---

### Task 8: Read-only UI across components + semesterSettings cleanup

**Files:**
- Modify: `src/components/SubjectCard.tsx`
- Modify: `src/components/TimetableSection.tsx`
- Modify: `src/components/AttendanceHistoryModal.tsx`
- Modify: `src/components/HolidaysModal.tsx`
- Modify: `src/components/EventsModal.tsx`
- Modify: `src/pages/PlacementPage.tsx`
- Modify: `src/stores/attendanceStore.ts` (remove `semesterSettings`)

- [ ] **Step 1: SubjectCard**

After `const { user } = useAuthStore()` add:
```ts
    const readOnly = useAttendanceStore(s => s.readOnly)
```
1. Change the name/header click target:
```tsx
                        onClick={() => !readOnly && setShowEditModal(true)}
```
2. Wrap the hover actions container (`<div className="absolute top-4 right-4 flex items-center gap-1 ...">...</div>`):
```tsx
                    {!readOnly && (
                        <div className="absolute top-4 right-4 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                            {/* existing Pencil + Trash2 buttons unchanged */}
                        </div>
                    )}
```
3. Wrap the mobile button row (`<div className="flex flex-row gap-1 shrink-0 ml-1">...</div>`) in `{!readOnly && ( ... )}`.
4. Wrap the desktop grid (`<div className="hidden md:grid grid-cols-3 gap-2">...</div>`) in `{!readOnly && ( ... )}`.

- [ ] **Step 2: TimetableSection**

In the `useAttendanceStore()` destructure add `semesterId` is NOT needed; instead add after the destructure:
```ts
    const readOnly = useAttendanceStore(s => s.readOnly)
```
1. In the scheduled-class row actions (`<div className="flex items-center gap-1 shrink-0">`), wrap the four buttons (present/absent/cancelled/remove-class — everything before the stats pills comment `{/* Stats pills - inline with buttons */}`) in:
```tsx
                                                        {!readOnly && (
                                                            <>
                                                                {/* the three mark buttons and the Trash2 button, unchanged */}
                                                            </>
                                                        )}
```
2. In the Extra Class row, wrap the delete button (`<button onClick={async () => { if (confirm('Remove this extra class log?')) ...`):
```tsx
                                                    {!readOnly && (
                                                        <button ...>...</button>
                                                    )}
```

- [ ] **Step 3: AttendanceHistoryModal — rebind semester range + hide mutations**

1. Add imports/derivations:
```ts
import { useSemesterStore } from '@/stores/semesterStore'
```
Replace the store destructure line (drop `semesterSettings`):
```ts
    const { subjects, attendanceLogs, timetable, holidays, events, markAttendance, deleteAttendanceLog, loading } = useAttendanceStore()
    const readOnly = useAttendanceStore(s => s.readOnly)
    const semesters = useSemesterStore(s => s.semesters)
    const viewingSemesterId = useSemesterStore(s => s.viewingSemesterId)
    const viewingSemester = semesters.find(s => s.id === viewingSemesterId)
```
2. In `scheduledSubjectIds` useMemo replace:
```ts
        if (semesterSettings.startDate && dateString < semesterSettings.startDate) return []
        if (semesterSettings.endDate && dateString > semesterSettings.endDate) return []
```
with:
```ts
        if (viewingSemester?.start_date && dateString < viewingSemester.start_date) return []
        if (viewingSemester?.end_date && dateString > viewingSemester.end_date) return []
```
and replace `semesterSettings` with `viewingSemester` in that memo's dependency array.
3. In the `attendanceForDate` useMemo replace:
```ts
            const isWithinSemester =
                (!semesterSettings.startDate || dateString >= semesterSettings.startDate) &&
                (!semesterSettings.endDate || dateString <= semesterSettings.endDate)
```
with:
```ts
            const isWithinSemester =
                (!viewingSemester?.start_date || dateString >= viewingSemester.start_date) &&
                (!viewingSemester?.end_date || dateString <= viewingSemester.end_date)
```
and replace `semesterSettings` with `viewingSemester` in that memo's dependency array.
4. Wrap the "Add session" button (`onClick={() => handleAddSession(subject.id)}`, `title="Add session"`) in `{!readOnly && ( ... )}`.
5. Wrap the empty-sessions status buttons container (`<div className="flex items-center gap-1">{(['present', 'absent', 'cancelled'] as const).map(...)}</div>`) in `{!readOnly && ( ... )}`.
6. Wrap each session row's buttons container (`<div className="flex items-center gap-1">` holding the three `handleStatusChange` buttons) in `{!readOnly && ( ... )}`.

- [ ] **Step 4: HolidaysModal**

Add:
```ts
    const readOnly = useAttendanceStore(s => s.readOnly)
```
Wrap the entire add `<form onSubmit={handleSubmit} ...>...</form>` in `{!readOnly && ( ... )}` and wrap each holiday row's delete `<button onClick={() => handleDelete(holiday.id)} ...>` in `{!readOnly && ( ... )}`.

- [ ] **Step 5: EventsModal**

Same as Step 4: add the `readOnly` selector; wrap the add `<form>` and each event row's delete button in `{!readOnly && ( ... )}`.

- [ ] **Step 6: PlacementPage**

After the `usePlacementStore()` destructure add:
```ts
    const readOnly = usePlacementStore(s => s.readOnly)
```
1. Wrap the header "Add" button (`onClick={() => setShowAddModal(true)}` with `<Plus .../> Add`) in `{!readOnly && ( ... )}`.
2. Wrap the empty-state "Add First Session" button in `{!readOnly && ( ... )}`.
3. Wrap each session row's action buttons container (`<div className="flex items-center gap-1 shrink-0">` holding the attended/missed/delete buttons) in `{!readOnly && ( ... )}`.

- [ ] **Step 7: Remove legacy `semesterSettings` from attendanceStore**

In `src/stores/attendanceStore.ts`:
1. Delete `semesterSettings: { startDate: string | null, endDate: string | null }` from the `AttendanceState` interface and the `setSemesterSettings` signature.
2. Delete the `semesterSettings: { startDate: null, endDate: null }` block from `initialState`.
3. Delete the `setSemesterSettings` action implementation.
4. Delete `semesterSettings: state.semesterSettings,` from `partialize`.

- [ ] **Step 8: Verify + commit**

Run: `npm run lint && npm test && npx tsc -b`
Expected: clean; tests pass; no remaining references to `semesterSettings` (confirm with a search for `semesterSettings` across `src/` — zero hits).

```bash
git add src/components/SubjectCard.tsx src/components/TimetableSection.tsx src/components/AttendanceHistoryModal.tsx src/components/HolidaysModal.tsx src/components/EventsModal.tsx src/pages/PlacementPage.tsx src/stores/attendanceStore.ts
git commit -m "feat: hide mutation controls in read-only archive mode"
```

---

### Task 9: README + full verification

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update README**

1. In the intro paragraph, append after "placement training,": `semester archiving with read-only browsing and restore,`.
2. In Features, add a bullet:
```markdown
- Semester archiving: end a semester without losing data, start fresh, browse archives read-only, restore or delete them.
```
3. In the Database table list, add as the first bullet:
```markdown
- `semesters`: per-user semesters with name, start/end dates, and a single active flag (partial unique index).
```
and append `Each row is scoped by semester_id.` at the end of the `subjects`, `attendance_logs`, `holidays`, `events`, and `placement_sessions` bullets.
4. In the migration order list, append:
```markdown
7. `supabase/migrations/20260720_create_semesters.sql`
```

- [ ] **Step 2: Full verification**

Run (from repo root):
```
npm run lint
npm test
npm run build
```
Expected: lint clean; all tests pass (attendanceStore 2, placementStore 3, semesterStore 7, plus pre-existing suites); build succeeds.

- [ ] **Step 3: Manual smoke checklist (user, after running the migration)**

1. Existing data still visible (backfilled "Semester 1", active).
2. Settings → Academic → "Start New Semester" → app goes empty; old data preserved (visible via View).
3. Archive banner shows on View; all mark/add/delete controls hidden; exports work.
4. "Make Active" restores; current semester becomes archived.
5. Auto-attendance does not mark while viewing an archive.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: document semester archiving"
```

---

## Self-Review Notes (resolved)

- **Spec coverage:** data model (Tasks 1-2), RPCs (2), semesterStore (5), store scoping + guards (3-4), Dashboard incl. banner/auto-attendance gate (6), Settings UI + flows (7), read-only UI (8), exports rebound to semester dates (7), legacy semesterSettings removal (8), README + verification (9). The spec's "one-time localStorage semesterSettings sync" was dropped: `start_date` is never null after backfill/creation, so the sync condition could never fire — noted here for traceability.
- **Type consistency:** `semesterId`/`readOnly` identical across stores; `Semester` row type matches SQL columns; RPC arg names `p_name`/`p_semester_id` match migration; `updateSemesterDates` payload keys match column names.
- **No circular imports:** `semesterStore` imports the two data stores; data stores never import `semesterStore` (read-only state is pushed via `setState`).
