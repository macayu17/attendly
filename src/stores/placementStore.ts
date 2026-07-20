import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import type { Database, PlacementSession } from '@/lib/database.types'

type PlacementSessionInsert = Database['public']['Tables']['placement_sessions']['Insert']

interface PlacementState {
    sessions: PlacementSession[]
    loading: boolean
    error: string | null
    semesterId: string | null
    readOnly: boolean

    fetchSessions: (userId: string, semesterId?: string) => Promise<void>
    addSession: (session: Omit<PlacementSessionInsert, 'id' | 'created_at' | 'semester_id'>) => Promise<boolean>
    updateSessionStatus: (id: string, status: 'pending' | 'attended' | 'missed') => Promise<boolean>
    deleteSession: (id: string) => Promise<boolean>
    clearError: () => void
    reset: () => void
}

const getErrorMessage = (err: unknown): string =>
    err instanceof Error ? err.message : 'Unexpected error'

const initialState = {
    sessions: [] as PlacementSession[],
    loading: false,
    error: null as string | null,
    semesterId: null,
    readOnly: false,
}

const readOnlyError = { error: 'This semester is archived (read-only)', loading: false } as const

export const usePlacementStore = create<PlacementState>()((set, get) => ({
    ...initialState,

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
            if (sid && get().semesterId !== sid) return
            set({ sessions: data || [], loading: false })
        } catch (err) {
            set({ error: getErrorMessage(err), loading: false })
        }
    },

    addSession: async (session) => {
        if (get().readOnly) {
            set(readOnlyError)
            return false
        }
        const sid = get().semesterId
        set({ loading: true, error: null })
        try {
            const { data, error } = await supabase
                .from('placement_sessions')
                .insert({ ...session, ...(sid ? { semester_id: sid } : {}) })
                .select()
                .single()

            if (error) throw error

            set((state) => ({
                sessions: [data, ...state.sessions],
                loading: false,
            }))
            return true
        } catch (err) {
            set({ error: getErrorMessage(err), loading: false })
            return false
        }
    },

    updateSessionStatus: async (id, status) => {
        if (get().readOnly) {
            set(readOnlyError)
            return false
        }
        set({ loading: true, error: null })
        try {
            const { error } = await supabase
                .from('placement_sessions')
                .update({ status })
                .eq('id', id)

            if (error) throw error

            set((state) => ({
                sessions: state.sessions.map((s) =>
                    s.id === id ? { ...s, status } : s
                ),
                loading: false,
            }))
            return true
        } catch (err) {
            set({ error: getErrorMessage(err), loading: false })
            return false
        }
    },

    deleteSession: async (id) => {
        if (get().readOnly) {
            set(readOnlyError)
            return false
        }
        set({ loading: true, error: null })
        try {
            const { error } = await supabase
                .from('placement_sessions')
                .delete()
                .eq('id', id)

            if (error) throw error

            set((state) => ({
                sessions: state.sessions.filter((s) => s.id !== id),
                loading: false,
            }))
            return true
        } catch (err) {
            set({ error: getErrorMessage(err), loading: false })
            return false
        }
    },

    clearError: () => set({ error: null }),
    reset: () => set(initialState),
}))
