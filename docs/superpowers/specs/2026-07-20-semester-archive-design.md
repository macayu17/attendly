# Semester Archive & Restore — Design

Date: 2026-07-20
Status: Approved (pending spec review)

## 1. Goal

Let the user end a semester without losing its data:

- Archive the entire current semester (subjects, timetable, attendance logs, holidays, events, placement sessions).
- Start the next semester completely empty.
- Browse any archived semester **read-only** inside the app (stats, subjects, history, exports).
- Explicitly **restore** an archived semester to active (the current one becomes archived in its place).
- Delete an archived semester permanently (double-confirmed).

## 2. Hard constraints

- **No UI theme/visual changes.** Reuse existing components, card styles, colors, spacing, and modal patterns exactly as they are. New UI is limited to: a semester section inside the existing Settings "Academic" view, and a read-only banner + hidden mutation controls when viewing an archive. No redesign, no restyling of anything existing.
- **Existing production data must survive.** The migration backfills all current rows into a seeded active semester per user.
- Follow existing code patterns: Zustand stores, Supabase JS calls from stores, `database.types.ts` row types, vitest with mocked Supabase (see `attendanceStore.test.ts`).

## 3. Data model (Supabase/Postgres)

### 3.1 New table: `semesters`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `user_id` | uuid FK → `auth.users(id)` ON DELETE CASCADE | owner |
| `name` | text NOT NULL | e.g. "Semester 1" |
| `start_date` | date | default `CURRENT_DATE` |
| `end_date` | date NULL | set when archived |
| `is_active` | boolean NOT NULL default `false` | exactly one active per user |
| `created_at` | timestamptz | default `now()` |

Constraint: partial unique index enforcing one active semester per user:

```sql
CREATE UNIQUE INDEX idx_semesters_one_active_per_user
  ON semesters(user_id) WHERE is_active;
```

### 3.2 `semester_id` added to existing tables

Add `semester_id uuid NOT NULL REFERENCES semesters(id) ON DELETE CASCADE` to:

- `subjects`
- `attendance_logs` (direct column, so history queries filter without joining subjects)
- `holidays`
- `events`
- `placement_sessions`

`timetable` is unchanged — it joins through `subjects`, and timetable fetches already go through the loaded (semester-filtered) subject ids.

Indexes: `semester_id` index on each of the five tables.

### 3.3 RLS

- `semesters`: standard per-user CRUD policies, same shape as existing tables (`(select auth.uid()) = user_id`).
- Existing policies on the other tables stay `user_id`-based (still correct; `semester_id` is scoping, not authorization).

### 3.4 Atomic transitions via RPC

Supabase JS cannot run multi-statement transactions, and the one-active index makes "deactivate old, activate new" order-sensitive. Two `security invoker` plpgsql functions (single-transaction, RLS still applies):

```sql
create or replace function start_new_semester(p_name text)
returns semesters language plpgsql security invoker as $$
declare v_new semesters;
begin
  update semesters set is_active = false, end_date = current_date
   where user_id = (select auth.uid()) and is_active;
  insert into semesters (user_id, name, start_date, is_active)
  values ((select auth.uid()), p_name, current_date, true)
  returning * into v_new;
  return v_new;
end $$;

create or replace function set_active_semester(p_semester_id uuid)
returns void language plpgsql security invoker as $$
begin
  -- Guard: target must exist and belong to the caller, otherwise the
  -- deactivation below would leave the user with zero active semesters.
  if not exists (
    select 1 from semesters
    where id = p_semester_id and user_id = (select auth.uid())
  ) then
    raise exception 'Semester not found';
  end if;

  update semesters set is_active = false, end_date = current_date
   where user_id = (select auth.uid()) and is_active and id <> p_semester_id;
  update semesters set is_active = true, end_date = null
   where user_id = (select auth.uid()) and id = p_semester_id;
end $$;
```

Both verify `user_id = auth.uid()` in every statement, so users can only touch their own rows. `set_active_semester` is used for restore; reactivating clears `end_date`.

### 3.5 Migration (`supabase/migrations/20260720_create_semesters.sql`)

1. Create `semesters` table, index, RLS, RPCs.
2. Backfill: for every distinct `user_id` appearing in any of the five data tables, insert one semester named `'Semester 1'`, `is_active = true`, `start_date =` earliest known date (earliest `attendance_logs.marked_at`, falling back to `current_date`).
3. Add `semester_id` columns nullable, backfill each table from the user's seeded semester, then `ALTER ... SET NOT NULL`.
4. Users with zero rows get nothing from SQL — the client auto-creates their first semester on next load (§4.3).

Also update:

- `supabase/schema.sql` — create `semesters` (with index, RLS, RPCs) **before** `subjects`, since the five data tables reference it.
- `supabase/reset.sql` — append `DROP TABLE IF EXISTS semesters CASCADE;` after the existing drops (all statements use CASCADE, so dependents are unaffected by order).
- README Database section.

## 4. Client architecture

### 4.1 New `semesterStore` (Zustand + persist)

State:

- `semesters: Semester[]`
- `activeSemesterId: string | null`
- `viewingSemesterId: string | null` — which semester's data is loaded; defaults to active. `viewingSemesterId !== activeSemesterId` ⇒ **read-only archive mode**.
- `loading`, `error`

Actions:

- `fetchSemesters(userId)` — select all, order by `created_at`.
- `ensureActiveSemester(userId)` — if none exists, insert "Semester 1" (active) and return it. Handles brand-new accounts and zero-row legacy users.
- `startNewSemester(name)` — calls `start_new_semester` RPC, then resets + reloads the data stores (§4.4).
- `viewSemester(id)` — sets `viewingSemesterId`, reloads data stores for that semester.
- `restoreSemester(id)` — calls `set_active_semester` RPC, sets viewing = id, reloads.
- `deleteSemester(id)` — delete (only allowed when `id !== activeSemesterId`; FK cascade removes all its data).
- `updateSemesterDates(id, { start_date, end_date })` — backs the existing Academic date pickers.

Persisted: `activeSemesterId`, `viewingSemesterId` (ids only, no row data).

### 4.2 `attendanceStore` / `placementStore` changes

- Every fetch takes a `semesterId` and adds `.eq('semester_id', semesterId)`.
- Every insert includes `semester_id` of the **active** semester.
- `attendanceStore` keeps a `semesterId` field recording which semester its loaded data belongs to (persisted alongside subjects/timetable). On rehydrate, if it doesn't match the current viewing semester, the store resets and refetches — so persisted data never bleeds across semesters.
- Read-only guard: mutations (`markAttendance`, `addSubject`, `addTimetableEntry`, `addHoliday`, `addEvent`, deletes, and all placement mutations) check `useSemesterStore.getState()` — if viewing ≠ active, they fail immediately with a "read-only archive" error. UI also hides the controls (§5.3), so the guard is defense-in-depth.
- Existing local `semesterSettings` (start/end dates in localStorage) is superseded by the semester row. One-time sync on load: if local dates exist and the active semester row has none, push them up via `updateSemesterDates`. The Academic view then edits the semester row directly.

### 4.3 App/Dashboard init flow

1. After auth resolves: `fetchSemesters` → `ensureActiveSemester`.
2. If persisted `viewingSemesterId` no longer exists (e.g. deleted on another device), fall back to active.
3. Load attendance/placement data for the viewing semester.
4. The existing Dashboard data-fetch effect keys off `viewingSemesterId` in addition to `user`.

### 4.4 Semester switch/reset sequence (shared by start-new, view, restore)

1. Perform the store/RPC transition.
2. `attendanceStore.reset()` + `placementStore.reset()` (clears in-memory and persisted slices).
3. Fetch data for the new viewing semester.
4. Auto-attendance effect re-evaluates naturally because timetable/logs are replaced.

### 4.5 Auto-attendance gating

The Dashboard auto-mark effect already runs off loaded timetable/logs. Add one early return: if viewing ≠ active, skip. Archived semesters can never be auto-marked.

### 4.6 Exports & reports

- JSON export includes the semesters list and the current semester's name/dates.
- `generateAttendanceReportPdf` / `generateFinalSemesterReportPdf` accept an optional `semesterName` shown in the header. Exports work in read-only archive mode (pure read operations).

## 5. Flows & UI surfaces

### 5.1 Start New Semester

Settings → Academic → new "Semesters" section (existing settings-row styling):

1. "Start New Semester" button → `confirm()` dialog: "Archive 'Semester 1' and start fresh? Its data is kept and can be viewed or restored later."
2. `prompt()` for the name, pre-filled suggestion `Semester {count + 1}`; empty input cancels.
3. RPC → reset → refetch (empty state). Success/error shown via the existing `actionMessage` pattern.
4. Optionally offer the existing "Final semester report" PDF first — the section already has that button; no flow change, just visual proximity.

### 5.2 Semester list (archive browser)

Same Academic section lists all semesters, newest first, each row showing: name, date range, "Active" or "Archived" badge (existing badge/pill styles), and actions:

- **View** (archived only) → load read-only.
- **Make Active** (archived only) → `confirm()` ("Archive the current semester and restore 'Semester 1'?") → restore RPC.
- **Delete** (archived only) → double `confirm()` ("Permanently delete 'Semester 1' and all its data? This cannot be undone.") → cascade delete; if it was being viewed, switch back to active.

### 5.3 Read-only archive mode

When viewing an archive:

- A banner at the top of the Dashboard (existing `card` styling, muted text): "Viewing **Semester 1** (archived) — read-only · [Back to current semester]". The button returns to the active semester.
- Mutation controls hidden (not merely disabled): subject-card mark buttons, timetable mark/delete buttons, Add Subject / Add Class / Holidays / Events add forms, placement status buttons, Add placement session. Each component reads `isReadOnly` from the semester store (small hook or selector).
- History modal, stats, exports remain fully usable.
- PlacementPage gets the same banner + hidden mutations.

### 5.4 Types

`database.types.ts`: add `semesters` table definition, `semester_id: string` on the five affected row/insert types, and `export type Semester = Database['public']['Tables']['semesters']['Row']`.

## 6. Error handling

- RPC failure mid-transition is impossible (single transaction); on RPC error the store surfaces the message via existing `error` state and the Settings `actionMessage`.
- `ensureActiveSemester` insert race (two tabs): on unique-violation, refetch and adopt the existing active semester.
- Deleting the semester currently being viewed is prevented (§5.2 falls back to active first).
- All store mutations in read-only mode fail fast with a clear message (§4.2).

## 7. Testing

Following the existing vitest + mocked-Supabase pattern (`attendanceStore.test.ts`, `tests/`):

- `semesterStore`: fetch ordering; `ensureActiveSemester` creates only when empty; start-new/view/restore/delete state transitions; viewing fallback when id disappears.
- `attendanceStore`: fetches include the semester filter; inserts carry `semester_id`; mutations rejected in read-only mode; reset clears semester-scoped data.
- `placementStore`: semester filter on fetch/insert; read-only rejection.
- Update existing store tests to pass a semester id through their mocks.
- SQL migration verified manually against a scratch Supabase project (backfill correctness, one-active index).

## 8. Out of scope

- Cross-semester analytics/comparison.
- Editing data inside an archived semester (only restore-then-edit).
- Renaming semesters after creation (can be added later; not needed for the core flow).
- Carrying subjects/timetable into a new semester (decided against — fresh start).
- Any visual/theme redesign.
