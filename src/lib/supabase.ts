import { createClient } from '@supabase/supabase-js'

const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

const PRIMARY_URL = import.meta.env.VITE_SUPABASE_URL
const FALLBACK_URL = 'https://attendly.jiobase.com'

if (!PRIMARY_URL || !supabaseAnonKey) {
    console.warn('⚠️ Supabase credentials not found. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.')
}

async function getSupabaseClient() {
    const url = PRIMARY_URL || FALLBACK_URL
    
    if (PRIMARY_URL && typeof window !== 'undefined') {
        try {
            const response = await fetch(`${PRIMARY_URL}/rest/v1/`, { 
                method: 'HEAD',
                cache: 'no-cache'
            })
            if (!response.ok) throw new Error('Primary unreachable')
            return createClient(PRIMARY_URL, supabaseAnonKey || 'placeholder-key')
        } catch {
            console.warn('Primary Supabase URL unreachable, using fallback:', FALLBACK_URL)
            return createClient(FALLBACK_URL, supabaseAnonKey || 'placeholder-key')
        }
    }
    
    return createClient(url, supabaseAnonKey || 'placeholder-key')
}

export const supabase = await getSupabaseClient()
