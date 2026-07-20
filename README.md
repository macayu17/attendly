# Attendly Elite

Attendly Elite is a student attendance companion built with React 19, TypeScript, Vite 7, Tailwind CSS 4, Zustand, and Supabase. It tracks subjects, timetable sessions, holidays, events/exams, placement training, attendance history, PDF reports, raw JSON export, and optional campus-location based auto-attendance.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?logo=supabase)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-38B2AC?logo=tailwindcss)

## Features

- Supabase Auth sign up, sign in, profile update, password update, and password-reset email flow.
- Subject management with name, optional code, color, minimum attendance percentage, and credits. The current UI exposes credits from 0 to 4.
- Attendance marking as present, absent, or cancelled, with subject stats, bunk buffer, recovery count, and history editing.
- Multi-session attendance through `session_number`, so repeated classes for the same subject on the same date can be tracked separately.
- Weekly timetable with multiple class blocks per day.
- Holidays and events/exams. Holidays always block attendance marking; events block marking unless `counts_attendance` is enabled.
- Placement training sessions tracked separately from regular subject attendance.
- Settings for semester dates, JSON export, PDF attendance report generation, notification preferences, and campus-location auto-attendance.
- PWA assets and service-worker registration.

## Tech Stack

- React 19.2, React DOM 19.2, TypeScript 5.9, Vite 7.2
- Tailwind CSS 4, Framer Motion, lucide-react, Recharts
- Zustand for client state
- Supabase JS 2 with PostgreSQL and Supabase Auth
- jsPDF and jspdf-autotable for reports
- Three.js, postprocessing, and GSAP for visual effects

## Quick Start

### Prerequisites

- Node.js 20+ recommended
- npm
- A Supabase project

### Install

```bash
npm install
```

### Environment

Copy the example file and fill in your Supabase project values:

```bash
cp .env.example .env
```

Required variables:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

Keep `.env` local. It is ignored by git; `.env.example` is the tracked template.

### Supabase Setup

For a new Supabase project, open the SQL Editor and run:

```sql
-- supabase/schema.sql
```

`supabase/schema.sql` is the current-state setup script. It creates all app tables, indexes, and RLS policies.

For an existing project that already has older Attendly tables, run migrations in this order instead:

1. `supabase/migrations/add_session_number.sql`
2. `supabase/migrations/add_credits.sql`
3. `supabase/migrations/20260210_optimize_rls.sql`
4. `supabase/migrations/20260211_create_events_table.sql`
5. `supabase/migrations/20260211_add_counts_attendance_to_events.sql`
6. `supabase/migrations/20260219_create_placement_tables.sql`

`supabase/migrations/20260219_insert_placement_sessions.sql` is an optional sample seed. It contains a fixed user id for one existing account; replace that id with your own `auth.users.id` before running it in another project.

### Run Locally

```bash
npm run dev
```

### Verify

```bash
npm run lint
npm run build
```

## Database

Current app tables:

- `subjects`: per-user subjects with code, color, minimum attendance requirement, and credits.
- `timetable`: weekly schedule entries tied to subjects.
- `attendance_logs`: per-user attendance records with status, date, and session number.
- `holidays`: per-user single-date holidays that block attendance marking.
- `events`: per-user date ranges for exams/events/placement/other, with `counts_attendance` controlling whether attendance can still be marked.
- `placement_sessions`: per-user placement training sessions with pending, attended, or missed status.

RLS is enabled on every app table. Direct user-owned tables compare `auth.uid()` to `user_id`; `timetable` policies authorize through the owning row in `subjects`.

Use `supabase/reset.sql` only for local/dev resets. It drops all app tables and data, then you can rerun `supabase/schema.sql`.

## Project Structure

```text
attendance-tracker/
├── src/
│   ├── components/          # Modals, cards, timetable, settings, visual effects
│   ├── hooks/               # Attendance-related hooks
│   ├── lib/                 # Supabase client, DB types, reports, location helpers
│   ├── pages/               # Auth, dashboard, placement views
│   └── stores/              # Zustand stores for auth, attendance, placement
├── public/                  # PWA manifest, icons, service worker, static assets
├── supabase/
│   ├── migrations/          # Preserve-data upgrade scripts
│   ├── reset.sql            # Dev reset script
│   └── schema.sql           # Current-state setup script
└── package.json
```

## Deployment on Vercel

1. Import the repository into Vercel.
2. Use the default Vite settings:
   - Install command: `npm install`
   - Build command: `npm run build`
   - Output directory: `dist`
3. Add these environment variables in Vercel Project Settings:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy.
5. In Supabase Authentication settings, add the Vercel URL to Site URL and Redirect URLs. Include local development URLs such as `http://localhost:5173` when testing locally.

## Notes

- The notification and theme settings are currently client preferences stored in local storage; they are not server-backed settings.
- The password-reset email redirects to `/reset-password`; make sure the app route exists before relying on that flow in production.
- Do not commit `.env` or print its contents in logs.
