import { useEffect, useState, useMemo, useRef, lazy, Suspense } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Plus, BookOpen, Home, TrendingUp, Calendar, Zap, History, Settings, Briefcase } from 'lucide-react'
import { useAuthStore } from '@/stores/authStore'
import { useAttendanceStore } from '@/stores/attendanceStore'
import { useSemesterStore, getViewingSemesterRange } from '@/stores/semesterStore'
import { startOfWeek, addDays, subDays, format } from 'date-fns'
import { SubjectCard } from '@/components/SubjectCard'
import { calculateBunkBuffer } from '@/hooks/useAttendance'
import Dock from '@/components/Dock'
import PillNav from '@/components/PillNav'
import { TimetableSection } from '@/components/TimetableSection'
import { PartyPopper } from 'lucide-react'
import { getCurrentPosition, getDistanceMeters, getMidpointClassCandidate } from '@/lib/locationAttendance'
import { getLocalDateString, isWithinSemester } from '@/lib/date'
import { notificationActions } from '@/stores/notificationStore'

// ponytail: nothing below is needed to paint the dashboard — the WebGL
// backdrop pulls in three.js/postprocessing, and the rest only mount on click.
const PixelBlast = lazy(() => import('@/components/PixelBlast'))
const AddSubjectModal = lazy(() => import('@/components/AddSubjectModal').then(m => ({ default: m.AddSubjectModal })))
const AddClassModal = lazy(() => import('@/components/AddClassModal').then(m => ({ default: m.AddClassModal })))
const SettingsModal = lazy(() => import('@/components/SettingsModal').then(m => ({ default: m.SettingsModal })))
const AttendanceHistoryModal = lazy(() => import('@/components/AttendanceHistoryModal').then(m => ({ default: m.AttendanceHistoryModal })))
const HolidaysModal = lazy(() => import('@/components/HolidaysModal').then(m => ({ default: m.HolidaysModal })))
const EventsModal = lazy(() => import('@/components/EventsModal').then(m => ({ default: m.EventsModal })))
const PlacementPage = lazy(() => import('@/pages/PlacementPage').then(m => ({ default: m.PlacementPage })))

/**
 * Renders children only once `open` first becomes true, then keeps them
 * mounted so the modal's own exit animation still plays on close.
 * Keeps each lazy chunk off the wire until the feature is actually used.
 */
function LazyMount({ open, children }: { open: boolean; children: React.ReactNode }) {
    const [everOpened, setEverOpened] = useState(open)
    // Render-phase state adjustment (the "derive state from props" escape
    // hatch): latches on first open, never resets, so nothing cascades.
    if (open && !everOpened) setEverOpened(true)
    return open || everOpened ? <>{children}</> : null
}

export function Dashboard() {
    const { user } = useAuthStore()
    const {
        subjects,
        timetable,
        events,
        holidays,
        autoLocationAttendance,
    } = useAttendanceStore()
    const {
        semesters,
        activeSemesterId,
        viewingSemesterId,
        initialize: initializeSemesters,
        viewSemester,
    } = useSemesterStore()
    const {
        enabled,
        campusLat,
        campusLng,
        radiusMeters,
        midpointWindowMinutes,
    } = autoLocationAttendance
    const isViewingArchive = viewingSemesterId !== null && viewingSemesterId !== activeSemesterId
    const viewingSemester = semesters.find(s => s.id === viewingSemesterId)
    const userId = user?.id
    const [showAddModal, setShowAddModal] = useState(false)
    const [showAddClassModal, setShowAddClassModal] = useState(false)
    const [showSettings, setShowSettings] = useState(false)
    const [showHistory, setShowHistory] = useState(false)
    const [showHolidays, setShowHolidays] = useState(false)
    const [showEvents, setShowEvents] = useState(false)
    const [activeView, setActiveView] = useState<'dashboard' | 'placement'>('dashboard')
    const autoMarkingInFlight = useRef(false)
    const lastAutoNoticeKey = useRef<string | null>(null)
    const [wantsBackdrop, setWantsBackdrop] = useState(false)

    // Desktop + motion-friendly users only: the backdrop is decoration that
    // costs a permanent WebGL render loop.
    useEffect(() => {
        const query = window.matchMedia('(min-width: 768px) and (prefers-reduced-motion: no-preference)')
        const sync = () => setWantsBackdrop(query.matches)
        sync()
        query.addEventListener('change', sync)
        return () => query.removeEventListener('change', sync)
    }, [])

    useEffect(() => {
        if (userId) {
            void initializeSemesters(userId)
        }
    }, [userId, initializeSemesters])

    // Calc Stats
    const totalPresent = subjects.reduce((sum, s) => sum + s.present, 0)
    const totalAbsent = subjects.reduce((sum, s) => sum + s.absent, 0)
    const totalClasses = totalPresent + totalAbsent
    const overallPercentage = totalClasses > 0 ? (totalPresent / totalClasses) * 100 : 0
    const overallBunkBuffer = calculateBunkBuffer(totalPresent, totalClasses, 75)

    // Date
    // Date
    const [currentTime, setCurrentTime] = useState(new Date())

    useEffect(() => {
        const timer = setInterval(() => setCurrentTime(new Date()), 30_000)
        return () => clearInterval(timer)
    }, [])

    // Auto-attendance polling.
    //
    // Deps are deliberately limited to the settings that decide *whether* to
    // poll. The class/log/holiday data is read from the store at tick time via
    // getState(): as effect deps they re-created the interval on every data
    // change — including the change caused by marking attendance — which fired
    // an immediate extra tick and a fresh GPS fix each time.
    useEffect(() => {
        if (!userId || !enabled || campusLat == null || campusLng == null) return
        if (isViewingArchive) return

        let cancelled = false

        const tryAutoMark = async () => {
            if (cancelled || autoMarkingInFlight.current) return

            const { timetable, attendanceLogs, subjects, holidays, events, markAttendance } =
                useAttendanceStore.getState()

            const candidate = getMidpointClassCandidate({
                now: new Date(),
                timetable,
                attendanceLogs,
                windowMinutes: midpointWindowMinutes,
            })

            if (!candidate) return
            const dateStr = getLocalDateString()
            if (!isWithinSemester(dateStr, getViewingSemesterRange())) return
            const isHoliday = holidays.some(h => h.date === dateStr)
            const blockingEvent = events.find(e =>
                dateStr >= e.start_date &&
                dateStr <= e.end_date &&
                !e.counts_attendance
            )

            if (isHoliday || blockingEvent) return

            autoMarkingInFlight.current = true
            try {
                const current = await getCurrentPosition()
                const distance = getDistanceMeters(
                    current.lat,
                    current.lng,
                    campusLat,
                    campusLng,
                )

                if (distance <= radiusMeters) {
                    const ok = await markAttendance(
                        candidate.entry.subject_id,
                        userId,
                        'present',
                        dateStr,
                        candidate.sessionNumber,
                    )

                    if (ok) {
                        const subject = subjects.find(s => s.id === candidate.entry.subject_id)
                        const noticeKey = `${dateStr}:${candidate.entry.id}:${candidate.sessionNumber}:present`
                        if (subject && lastAutoNoticeKey.current !== noticeKey) {
                            lastAutoNoticeKey.current = noticeKey
                            void notificationActions.sendEndSessionNotice({
                                subjectName: subject.name,
                                status: 'present',
                                sessionNumber: candidate.sessionNumber,
                                percentage: subject.percentage,
                                url: '#schedule',
                            })
                        }
                    }
                }
            } catch {
                const noticeKey = `${dateStr}:${candidate.entry.id}:location-error`
                if (lastAutoNoticeKey.current !== noticeKey) {
                    lastAutoNoticeKey.current = noticeKey
                    void notificationActions.sendEndSessionNotice({
                        subjectName: 'Auto attendance',
                        status: 'cancelled',
                        sessionNumber: candidate.sessionNumber,
                        url: '#settings',
                    }, { browser: false })
                }
            } finally {
                autoMarkingInFlight.current = false
            }
        }

        // run once immediately and then every minute
        void tryAutoMark()
        const interval = setInterval(() => {
            void tryAutoMark()
        }, 60_000)

        return () => {
            cancelled = true
            clearInterval(interval)
        }
    }, [userId, enabled, campusLat, campusLng, radiusMeters, midpointWindowMinutes, isViewingArchive])

    const today = currentTime.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })


    const hour = currentTime.getHours()

    // Fun hourly greetings - different for each hour!
    const hourlyGreetings: Record<number, string> = {
        0: "Still Awake?",
        1: "Night Owl Mode",
        2: "Sleep is Overrated",
        3: "3 AM Thoughts",
        4: "Early Bird?",
        5: "Rise & Grind",
        6: "Fresh Start",
        7: "Wakey Wakey",
        8: "Let's Get It",
        9: "Coffee Time",
        10: "Mid-Morning",
        11: "Almost Lunch",
        12: "Noon O'Clock",
        13: "Post-Lunch Vibes",
        14: "Afternoon Hustle",
        15: "Tea Break?",
        16: "Golden Hour",
        17: "Almost Done",
        18: "Evening Mode",
        19: "Sunset Vibes",
        20: "Night Time",
        21: "Winding Down",
        22: "Late Night",
        23: "Burning Midnight Oil",
    }
    const greeting = hourlyGreetings[hour] || 'Hey There'

    // Calculate Next Class
    // Calculate Next Class
    const nextClass = useMemo(() => {
        if (!timetable.length) return null

        const dateStr = format(currentTime, 'yyyy-MM-dd')
        const isHoliday = holidays.some(h => h.date === dateStr)
        // Find blocking event (one that does NOT count attendance)
        const blockingEvent = events.find(e =>
            dateStr >= e.start_date &&
            dateStr <= e.end_date &&
            !e.counts_attendance
        )

        if (isHoliday || blockingEvent) return null

        const now = new Date()
        const currentDay = now.getDay()
        const currentMinutes = now.getHours() * 60 + now.getMinutes()

        // Filter for today's classes
        const todayClasses = timetable
            .filter(t => t.day_of_week === currentDay)
            .map(t => {
                const [h, m] = t.start_time.split(':').map(Number)
                return { ...t, minutes: h * 60 + m }
            })
            .sort((a, b) => a.minutes - b.minutes)

        // Find next class
        const upcoming = todayClasses.find(t => t.minutes > currentMinutes)

        if (!upcoming) return null

        const subject = subjects.find(s => s.id === upcoming.subject_id)
        if (!subject) return null

        // Calculate time difference
        const diff = upcoming.minutes - currentMinutes
        const timeDisplay = diff < 60 ? `in ${diff} min` : `at ${upcoming.start_time.slice(0, 5)}`

        return { subject, timeDisplay }
    }, [timetable, subjects, currentTime, holidays, events])

    // Week Navigation State
    const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }))

    const handleNextWeek = () => setWeekStart(prev => addDays(prev, 7))
    const handlePrevWeek = () => setWeekStart(prev => subDays(prev, 7))
    const handleJumpToToday = () => setWeekStart(startOfWeek(new Date(), { weekStartsOn: 1 }))

    // Memoize nav items to prevent re-renders causing PillNav glitches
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

    const navItems = useMemo(() => [
        { label: 'Overview', href: '#overview', onClick: () => { setActiveView('dashboard'); window.scrollTo({ top: 0, behavior: 'smooth' }) } },
        { label: 'Subjects', href: '#subjects', onClick: () => { setActiveView('dashboard'); setTimeout(() => document.getElementById('subjects-section')?.scrollIntoView({ behavior: 'smooth' }), 50) } },
        { label: 'Schedule', href: '#schedule', onClick: () => { setActiveView('dashboard'); setTimeout(() => document.getElementById('schedule')?.scrollIntoView({ behavior: 'smooth' }), 50) } },
        { label: 'Placements', href: '#placements', onClick: () => { setActiveView('placement'); window.scrollTo({ top: 0, behavior: 'smooth' }) } },
        { label: 'Settings', href: '#settings', onClick: () => setShowSettings(true) },
    ], [])

    return (
        <div className="min-h-screen bg-premium text-foreground pb-40">
            {/* PixelBlast Background - not mounted on mobile or reduced-motion.
                It used to be `hidden md:block`, which still ran the WebGL loop
                behind a display:none element. */}
            {wantsBackdrop && (
                <div className="fixed inset-0 -z-10 pointer-events-none opacity-30">
                    <Suspense fallback={null}>
                        <PixelBlast
                            variant="circle"
                            pixelSize={4}
                            color="#6366f1"
                            patternScale={3}
                            patternDensity={0.4}
                            enableRipples={false}
                            edgeFade={0.5}
                            speed={0.1}
                        />
                    </Suspense>
                </div>
            )}

            {/* Navigation Area - Sticky, not overlapping content */}
            <div className="sticky top-0 z-50 pt-4 md:pt-6 pb-2 md:pb-4 relative">
                <div className="container flex items-center justify-between">
                    <PillNav
                        items={navItems}
                        logo="/logo.svg"
                        logoAlt="Attendly"
                        baseColor="#000"
                        pillColor="#0A0A0A"
                        pillTextColor="#888"
                        hoveredPillTextColor="#fff"
                        navHeight="54px"
                    />

                    <div className="block">
                        <div className="flex items-center gap-2 md:gap-3 bg-[#0A0A0A] rounded-full px-3 md:px-5 py-2 md:py-2.5 border border-white/5">
                            <Calendar className="w-3.5 h-3.5 md:w-4 md:h-4 text-muted" />
                            <div className="text-right">
                                <p className="text-white font-medium text-xs md:text-sm leading-tight">{today}</p>
                                <p className="text-[10px] text-muted uppercase tracking-wider hidden md:block">
                                    {currentTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })} • {greeting}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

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

            {activeView === 'placement' ? (
                <Suspense fallback={<div className="container py-16 text-center text-muted text-sm">Loading placements…</div>}>
                    <PlacementPage />
                </Suspense>
            ) : (
                <>
                    {/* Timetable Section */}
                    <div id="schedule" className="container mb-16 md:mb-96 relative z-10">
                        <TimetableSection
                            weekStart={weekStart}
                            onNextWeek={handleNextWeek}
                            onPrevWeek={handlePrevWeek}
                            onJumpToToday={handleJumpToToday}
                        />
                    </div>

                    {/* Hero Section with Welcome */}
                    <div className="container pt-4 pb-8 md:pt-8 md:pb-16 relative z-10">
                        <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.5 }}
                            className="mb-6 md:mb-8"
                        >
                            <h1 className="text-2xl md:text-5xl font-bold text-white mb-2 md:mb-3 tracking-tight leading-tight">
                                {greeting}, <span className="text-white/50 block md:inline">{user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Student'}</span>
                            </h1>
                            <div className="flex flex-wrap items-center gap-2 md:gap-4 text-white/60 mb-2">
                                <p className="hidden md:block text-sm md:text-lg font-medium">{today}</p>
                                {nextClass ? (
                                    <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-sm animate-in fade-in slide-in-from-left-4">
                                        <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: nextClass.subject.color_code }} />
                                        <span className="text-white">Next: {nextClass.subject.name}</span>
                                        <span className="text-white/40">{nextClass.timeDisplay}</span>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-sm">
                                        {events.some(e => format(currentTime, 'yyyy-MM-dd') >= e.start_date && format(currentTime, 'yyyy-MM-dd') <= e.end_date && !e.counts_attendance) ? (
                                            <span className="text-indigo-400">📅 Event Day</span>
                                        ) : holidays.some(h => h.date === format(currentTime, 'yyyy-MM-dd')) ? (
                                            <span className="text-pink-400">🎉 Holiday</span>
                                        ) : (
                                            <span className="text-white/40">No more classes today</span>
                                        )}
                                    </div>
                                )}
                            </div>
                            <p className="text-muted text-sm md:text-lg">Track your attendance and BUNK smartly.</p>                </motion.div>

                        {/* Stats Row */}
                        <div id="overview" className="grid grid-cols-3 gap-2 md:gap-6 mb-10">
                            {/* Main Stat Card */}
                            <motion.div
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.5, delay: 0.1 }}
                                className="col-span-1 card p-3 md:p-8 flex flex-col justify-between relative overflow-hidden min-h-0 md:min-h-[200px] group hover:border-white/10 transition-colors"
                            >
                                <div className="absolute -top-10 -right-10 w-32 h-32 bg-gradient-to-br from-indigo-500/20 to-purple-600/10 blur-3xl rounded-full pointer-events-none group-hover:scale-150 transition-transform duration-500" />
                                <div className="flex items-center gap-1.5 md:gap-2 mb-2 md:mb-4">
                                    <div className="w-6 h-6 md:w-8 md:h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center">
                                        <TrendingUp className="w-3 h-3 md:w-4 md:h-4 text-white" />
                                    </div>
                                    <span className="text-[10px] md:text-xs text-muted font-medium uppercase tracking-wider">Overall</span>
                                </div>
                                <div>
                                    <span className="text-2xl md:text-6xl font-bold text-white tracking-tighter block">
                                        {totalClasses > 0 ? Math.round(overallPercentage) : '--'}%
                                    </span>
                                    {totalClasses > 0 && (
                                        <span className={`hidden md:inline-block mt-3 text-xs font-medium px-3 py-1.5 rounded-full ${overallPercentage >= 75 ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}`}>
                                            {overallPercentage >= 75 ? '✓ On Track' : '! Needs Work'}
                                        </span>
                                    )}
                                </div>
                            </motion.div>

                            {/* Bunks Card */}
                            <motion.div
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.5, delay: 0.2 }}
                                className="card p-3 md:p-8 flex flex-col justify-between min-h-0 md:min-h-[200px] group hover:border-white/10 transition-colors"
                            >
                                <div className="flex items-center gap-1.5 md:gap-2 mb-2 md:mb-4">
                                    <div className="w-6 h-6 md:w-8 md:h-8 rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center">
                                        <Zap className="w-3 h-3 md:w-4 md:h-4 text-white" />
                                    </div>
                                    <span className="text-[10px] md:text-xs text-muted font-medium uppercase tracking-wider">Bunks</span>
                                </div>
                                <div>
                                    <span className="text-2xl md:text-6xl font-bold text-white tracking-tighter">{overallBunkBuffer}</span>
                                    <p className="text-muted text-xs md:text-sm mt-1 md:mt-2 hidden md:block">classes you can skip</p>
                                </div>
                            </motion.div>

                            {/* Classes Card */}
                            <motion.div
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.5, delay: 0.3 }}
                                className="card p-3 md:p-8 flex flex-col justify-between min-h-0 md:min-h-[200px] group hover:border-white/10 transition-colors"
                            >
                                <div className="flex items-center gap-1.5 md:gap-2 mb-2 md:mb-4">
                                    <div className="w-6 h-6 md:w-8 md:h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center">
                                        <Calendar className="w-3 h-3 md:w-4 md:h-4 text-white" />
                                    </div>
                                    <span className="text-[10px] md:text-xs text-muted font-medium uppercase tracking-wider">Present</span>
                                </div>
                                <div>
                                    <span className="text-2xl md:text-6xl font-bold text-white tracking-tighter">{totalPresent}</span>
                                    <p className="text-muted text-xs md:text-sm mt-1 md:mt-2 hidden md:block">classes attended</p>
                                </div>
                            </motion.div>
                        </div>

                        {/* Subjects Section */}
                        <div id="subjects-section" className="mb-8 flex items-center justify-between">
                            <h2 className="text-2xl font-bold text-white">
                                My Subjects
                            </h2>
                            <span className="text-xs text-muted font-mono bg-white/5 px-3 py-1.5 rounded-full">{subjects.length} TRACKED</span>
                        </div>

                        {subjects.length === 0 ? (
                            <motion.div
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="card p-16 text-center border-dashed border-2 border-white/10 bg-transparent"
                            >
                                <div className="w-20 h-20 bg-gradient-to-br from-white/5 to-white/10 rounded-2xl flex items-center justify-center mx-auto mb-8">
                                    <BookOpen className="w-10 h-10 text-muted" />
                                </div>
                                <h3 className="text-2xl font-semibold text-white mb-3">
                                    {isViewingArchive ? 'No subjects in this semester' : 'No subjects tracked yet'}
                                </h3>
                                <p className="text-muted text-base mb-8 max-w-md mx-auto">
                                    {isViewingArchive
                                        ? 'This archived semester has no subjects to show.'
                                        : 'Add your first subject to start tracking attendance and calculating safe bunks.'}
                                </p>
                                {!isViewingArchive && (
                                    <button
                                        onClick={() => setShowAddModal(true)}
                                        className="inline-flex items-center gap-2 bg-white text-black font-semibold px-6 py-3 rounded-full hover:bg-white/90 transition-colors"
                                    >
                                        <Plus className="w-5 h-5" />
                                        Add First Subject
                                    </button>
                                )}
                            </motion.div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6">
                                <AnimatePresence mode='popLayout'>
                                    {subjects.map((subject, index) => (
                                        <SubjectCard key={subject.id} subject={subject} index={index} />
                                    ))}
                                </AnimatePresence>
                            </div>
                        )}
                    </div>
                </>)
            }

            <Dock items={dockItems} />

            <Suspense fallback={null}>
                <LazyMount open={showAddModal}>
                    <AddSubjectModal isOpen={showAddModal} onClose={() => setShowAddModal(false)} />
                </LazyMount>
                <LazyMount open={showAddClassModal}>
                    <AddClassModal isOpen={showAddClassModal} onClose={() => setShowAddClassModal(false)} />
                </LazyMount>
                <LazyMount open={showSettings}>
                    <SettingsModal isOpen={showSettings} onClose={() => setShowSettings(false)} />
                </LazyMount>
                <LazyMount open={showHistory}>
                    <AttendanceHistoryModal isOpen={showHistory} onClose={() => setShowHistory(false)} />
                </LazyMount>
                <LazyMount open={showHolidays}>
                    <HolidaysModal isOpen={showHolidays} onClose={() => setShowHolidays(false)} />
                </LazyMount>
                <LazyMount open={showEvents}>
                    <EventsModal isOpen={showEvents} onClose={() => setShowEvents(false)} />
                </LazyMount>
            </Suspense>
        </div>
    )
}
