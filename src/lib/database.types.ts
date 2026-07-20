export type Json =
    | string
    | number
    | boolean
    | null
    | { [key: string]: Json | undefined }
    | Json[]

export interface Database {
    public: {
        Tables: {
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
            subjects: {
                Row: {
                    id: string
                    user_id: string
                    name: string
                    code: string | null
                    color_code: string
                    min_attendance_req: number
                    credits: number
                    semester_id: string
                    created_at: string
                }
                Insert: {
                    id?: string
                    user_id: string
                    name: string
                    code?: string | null
                    color_code?: string
                    min_attendance_req?: number
                    credits?: number
                    semester_id?: string
                    created_at?: string
                }
                Update: {
                    id?: string
                    user_id?: string
                    name?: string
                    code?: string | null
                    color_code?: string
                    min_attendance_req?: number
                    credits?: number
                    semester_id?: string
                    created_at?: string
                }
            }
            timetable: {
                Row: {
                    id: string
                    subject_id: string
                    day_of_week: number
                    start_time: string
                    end_time: string
                }
                Insert: {
                    id?: string
                    subject_id: string
                    day_of_week: number
                    start_time: string
                    end_time: string
                }
                Update: {
                    id?: string
                    subject_id?: string
                    day_of_week?: number
                    start_time?: string
                    end_time?: string
                }
            }
            attendance_logs: {
                Row: {
                    id: string
                    subject_id: string
                    user_id: string
                    status: 'present' | 'absent' | 'cancelled'
                    marked_at: string
                    session_number: number
                    semester_id: string
                }
                Insert: {
                    id?: string
                    subject_id: string
                    user_id: string
                    status: 'present' | 'absent' | 'cancelled'
                    marked_at?: string
                    session_number?: number
                    semester_id?: string
                }
                Update: {
                    id?: string
                    subject_id?: string
                    user_id?: string
                    status?: 'present' | 'absent' | 'cancelled'
                    marked_at?: string
                    session_number?: number
                    semester_id?: string
                }
            }
            events: {
                Row: {
                    id: string
                    user_id: string
                    name: string
                    start_date: string
                    end_date: string
                    event_type: 'exam' | 'event' | 'placement' | 'other'
                    counts_attendance: boolean
                    description: string | null
                    semester_id: string
                    created_at: string
                }
                Insert: {
                    id?: string
                    user_id: string
                    name: string
                    start_date: string
                    end_date: string
                    event_type?: 'exam' | 'event' | 'placement' | 'other'
                    description?: string | null
                    semester_id?: string
                    created_at?: string
                }
                Update: {
                    id?: string
                    user_id?: string
                    name?: string
                    start_date?: string
                    end_date?: string
                    event_type?: 'exam' | 'event' | 'placement' | 'other'
                    description?: string | null
                    semester_id?: string
                    created_at?: string
                }
            }
            holidays: {
                Row: {
                    id: string
                    user_id: string
                    name: string
                    date: string
                    semester_id: string
                    created_at: string
                }
                Insert: {
                    id?: string
                    user_id: string
                    name: string
                    date: string
                    semester_id?: string
                    created_at?: string
                }
                Update: {
                    id?: string
                    user_id?: string
                    name?: string
                    date?: string
                    semester_id?: string
                    created_at?: string
                }
            }
            placement_sessions: {
                Row: {
                    id: string
                    user_id: string
                    name: string
                    date: string
                    start_time: string | null
                    end_time: string | null
                    notes: string | null
                    status: 'pending' | 'attended' | 'missed'
                    semester_id: string
                    created_at: string
                }
                Insert: {
                    id?: string
                    user_id: string
                    name: string
                    date: string
                    start_time?: string | null
                    end_time?: string | null
                    notes?: string | null
                    status?: 'pending' | 'attended' | 'missed'
                    semester_id?: string
                    created_at?: string
                }
                Update: {
                    id?: string
                    user_id?: string
                    name?: string
                    date?: string
                    start_time?: string | null
                    end_time?: string | null
                    notes?: string | null
                    status?: 'pending' | 'attended' | 'missed'
                    semester_id?: string
                    created_at?: string
                }
            }
        }
        Views: Record<string, never>
        Functions: Record<string, never>
        Enums: Record<string, never>
    }
}

// Convenience types
export type Semester = Database['public']['Tables']['semesters']['Row']
export type Subject = Database['public']['Tables']['subjects']['Row']
export type TimetableEntry = Database['public']['Tables']['timetable']['Row']
export type AttendanceLog = Database['public']['Tables']['attendance_logs']['Row']
export type Event = Database['public']['Tables']['events']['Row']
export type Holiday = Database['public']['Tables']['holidays']['Row']
export type PlacementSession = Database['public']['Tables']['placement_sessions']['Row']
