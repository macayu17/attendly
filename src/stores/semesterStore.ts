import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'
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
 *
 * Contract: fetchSubjects runs first because it is the fetch that clears
 * the attendance store's error state on entry.
 * The reset-skip keys on attendance.semesterId — correct because placement
 * has no persist layer and both stores are set in the same synchronous block.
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

const toRange = (s: SemesterState) => {
    const sem = s.semesters.find(x => x.id === s.viewingSemesterId)
    return { startDate: sem?.start_date ?? null, endDate: sem?.end_date ?? null }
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
                if (get().loading) return false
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
                const previousActiveId = get().activeSemesterId
                const today = getLocalDateString()
                set(s => ({
                    semesters: [
                        created,
                        ...s.semesters.map(sem => ({
                            ...sem,
                            is_active: false,
                            end_date: sem.id === previousActiveId ? today : sem.end_date,
                        })),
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
                if (get().loading) return false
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

/**
 * Date window of the semester currently being viewed. Single source of truth
 * for "does this date belong to this semester" — the schedule, the history
 * view and auto-attendance all gate on it, so classes stop appearing (and
 * stop being auto-marked) once the semester's end date has passed.
 */
export const useViewingSemesterRange = () => useSemesterStore(useShallow(toRange))

export const getViewingSemesterRange = () => toRange(useSemesterStore.getState())
