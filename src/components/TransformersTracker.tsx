import { useEffect, useMemo, useRef, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  BarChart2,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderPlus,
  Layers,
  ListChecks,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../services/api'
import { useLive } from '../hooks'
import type { Goal, WeeklyTask, WeeklyTopic } from '../lib/types'
import { addDays, calcTransformersStats, fmtD, goalWeeks, today, weekStart } from '../lib/utils'
import { Badge, Button, Field, Input, Progress, Select, Textarea } from './ui'

type Tab = 'checklist' | 'pending' | 'graph'
type SyllabusRow = { key: string; week_start: string; topic: string; tasksText: string }

export default function TransformersTracker({
  goal,
  mine,
  dailyOnly = false,
  initialWeek,
  onSync,
  onGoalCompleted,
}: {
  goal: Goal
  mine: boolean
  dailyOnly?: boolean
  initialWeek?: string
  onSync?: () => void
  onGoalCompleted?: (title: string) => void
}) {
  const [tab, setTab] = useState<Tab>('checklist')
  const [dailyWeekIdx, setDailyWeekIdx] = useState(0)
  const [openWeeks, setOpenWeeks] = useState<Record<string, boolean>>({})
  const [newTopics, setNewTopics] = useState<Record<string, string>>({})
  const [editTopicId, setEditTopicId] = useState<string | null>(null)
  const [editTopicTitle, setEditTopicTitle] = useState('')
  const [taskInputs, setTaskInputs] = useState<Record<string, string>>({})
  const [editTaskId, setEditTaskId] = useState<string | null>(null)
  const [editTaskTitle, setEditTaskTitle] = useState('')
  const [err, setErr] = useState('')

  // Method 4: Plan Syllabus modal state
  const [syllabusOpen, setSyllabusOpen] = useState(false)
  const [syllabusSaving, setSyllabusSaving] = useState(false)
  const [syllabusRows, setSyllabusRows] = useState<SyllabusRow[]>([])

  // Method 2: Keep focus in task inputs for continuous Enter-to-add
  const taskInputRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const pendingFocusTopicRef = useRef<string | null>(null)

  const { data: topics, reload: reloadTopics } = useLive<WeeklyTopic>(
    'weekly_topics',
    () => (goal.id ? api.topics(goal.id) : Promise.resolve([])),
    [goal.id]
  )
  const { data: tasks, reload: reloadTasks } = useLive<WeeklyTask>(
    'weekly_tasks',
    () => (goal.id ? api.tasks(goal.id) : Promise.resolve([])),
    [goal.id]
  )

  const weeks = useMemo(
    () =>
      goalWeeks(goal.start_date, goal.end_date, [
        ...topics.map(t => t.week_start),
        ...tasks.map(t => t.week_start),
      ]),
    [goal.start_date, goal.end_date, topics, tasks]
  )

  // Auto-open the active week (or Week 1 if outside goal range) and align compact daily slider
  useEffect(() => {
    const targetWs = weekStart(initialWeek || today())
    const idx = weeks.indexOf(targetWs)
    if (idx >= 0) {
      setDailyWeekIdx(idx)
    } else if (weeks.length) {
      setDailyWeekIdx(targetWs > weeks[weeks.length - 1] ? weeks.length - 1 : 0)
    }
    const active = idx >= 0 ? weeks[idx] : weeks[0]
    if (active) {
      setOpenWeeks(prev => ({ ...prev, [active]: true }))
    }
  }, [initialWeek, weeks.join(',')])

  // Auto-focus newly added topic's task input
  useEffect(() => {
    if (!pendingFocusTopicRef.current) return
    const id = pendingFocusTopicRef.current
    const el = taskInputRefs.current[id]
    if (el) {
      el.focus()
      pendingFocusTopicRef.current = null
    }
  }, [topics])

  const stats = useMemo(() => calcTransformersStats(tasks), [tasks])

  const topicMap = useMemo(() => {
    const m = new Map<string, WeeklyTopic>()
    topics.forEach(t => {
      if (t.id) m.set(t.id, t)
    })
    return m
  }, [topics])

  const graphData = useMemo(() => {
    return weeks.map((w, idx) => {
      const found = stats.weeklyBreakdown.find(x => x.week_start === w)
      return (
        found ?? {
          week_start: w,
          week: `W${idx + 1}`,
          completed: 0,
          pending: 0,
          total: 0,
          pct: 0,
        }
      )
    }).map((item, idx) => ({ ...item, week: `W${idx + 1}` }))
  }, [weeks, stats.weeklyBreakdown])

  const syncAll = async () => {
    await reloadTasks()
    await api.syncTransformersGoalProgress(goal)
    onSync?.()
  }

  const addTopic = async (ws: string) => {
    const title = (newTopics[ws] ?? '').trim()
    if (!title || !goal.id) return
    setErr('')
    const weekTopics = topics.filter(t => t.week_start === ws)
    const { data, error } = await api.saveTopic({
      user_id: goal.user_id,
      goal_id: goal.id,
      week_start: ws,
      title,
      sort_order: weekTopics.length,
    })
    if (error) return setErr(error.message)
    setNewTopics(prev => ({ ...prev, [ws]: '' }))
    if (data?.id) pendingFocusTopicRef.current = data.id
    reloadTopics()
  }

  const saveTopicEdit = async (topic: WeeklyTopic) => {
    const title = editTopicTitle.trim()
    if (!title) return
    setErr('')
    const { error } = await api.saveTopic({ ...topic, title })
    if (error) return setErr(error.message)
    setEditTopicId(null)
    reloadTopics()
  }

  const removeTopic = async (topic: WeeklyTopic) => {
    if (!topic.id) return
    const count = tasks.filter(t => t.topic_id === topic.id).length
    const msg = count
      ? `Delete topic "${topic.title}"? Its ${count} task(s) will remain under General Tasks.`
      : `Delete topic "${topic.title}"?`
    if (!confirm(msg)) return
    const { error } = await api.deleteTopic(topic.id)
    if (error) return setErr(error.message)
    reloadTopics()
    reloadTasks()
  }

  const addTask = async (ws: string, topicId: string | null) => {
    const key = topicId ?? `general:${ws}`
    const title = (taskInputs[key] ?? '').trim()
    if (!title || !goal.id) return
    setErr('')
    const { error } = await api.saveTask({
      user_id: goal.user_id,
      goal_id: goal.id,
      week_start: ws,
      topic_id: topicId,
      title,
      link: null,
      is_done: false,
    })
    if (error) return setErr(error.message)
    setTaskInputs(prev => ({ ...prev, [key]: '' }))
    await syncAll()
    requestAnimationFrame(() => taskInputRefs.current[key]?.focus())
  }

  const toggleTask = async (t: WeeklyTask) => {
    if (!mine) return
    setErr('')
    const nextDone = !t.is_done
    const { error } = await api.saveTask({ ...t, is_done: nextDone })
    if (error) return setErr(error.message)
    if (nextDone && tasks.length > 0 && tasks.every(x => (x.id === t.id ? true : x.is_done))) {
      onGoalCompleted?.(goal.title)
    }
    await syncAll()
  }

  const saveTaskEdit = async (t: WeeklyTask) => {
    const title = editTaskTitle.trim()
    if (!title) return
    setErr('')
    const { error } = await api.saveTask({ ...t, title })
    if (error) return setErr(error.message)
    setEditTaskId(null)
    reloadTasks()
  }

  const removeTask = async (t: WeeklyTask) => {
    if (!t.id) return
    const { error } = await api.deleteTask(t.id)
    if (error) return setErr(error.message)
    await syncAll()
  }

  const openSyllabusModal = () => {
    const defaultWs = weeks.includes(weekStart(initialWeek || today()))
      ? weekStart(initialWeek || today())
      : weeks[0]
    setSyllabusRows([
      { key: String(Date.now()), week_start: defaultWs, topic: '', tasksText: '' },
    ])
    setErr('')
    setSyllabusOpen(true)
  }

  const saveSyllabus = async () => {
    if (!goal.id) return
    const cleanRows = syllabusRows
      .map(r => ({
        ...r,
        topic: r.topic.trim(),
        tasks: r.tasksText
          .split(/\r?\n/)
          .map(line => line.replace(/^[-*•]\s*/, '').trim())
          .filter(Boolean),
      }))
      .filter(r => r.topic || r.tasks.length)

    if (!cleanRows.length) {
      return setErr('Enter at least one topic or subtopic.')
    }

    setSyllabusSaving(true)
    setErr('')
    try {
      const opened: Record<string, boolean> = {}
      for (const row of cleanRows) {
        opened[row.week_start] = true
        let topicId: string | null = null
        if (row.topic) {
          const existing = topics.find(
            t => t.week_start === row.week_start && t.title.toLowerCase() === row.topic.toLowerCase()
          )
          if (existing?.id) {
            topicId = existing.id
          } else {
            const { data, error } = await api.saveTopic({
              user_id: goal.user_id,
              goal_id: goal.id,
              week_start: row.week_start,
              title: row.topic,
              sort_order: topics.filter(t => t.week_start === row.week_start).length,
            })
            if (error) throw error
            topicId = data?.id ?? null
          }
        }
        if (row.tasks.length) {
          const { error } = await api.saveTasks(
            row.tasks.map(title => ({
              user_id: goal.user_id,
              goal_id: goal.id!,
              week_start: row.week_start,
              topic_id: topicId,
              title,
              link: null,
              is_done: false,
            }))
          )
          if (error) throw error
        }
      }
      setOpenWeeks(prev => ({ ...prev, ...opened }))
      setSyllabusOpen(false)
      reloadTopics()
      await syncAll()
    } catch (e: any) {
      setErr(e.message ?? 'Could not save syllabus')
    }
    setSyllabusSaving(false)
  }

  const allExpanded = weeks.every(w => openWeeks[w])
  const toggleAllWeeks = () => {
    const nextVal = !allExpanded
    const next: Record<string, boolean> = {}
    weeks.forEach(w => {
      next[w] = nextVal
    })
    setOpenWeeks(next)
  }

  const renderTaskRow = (t: WeeklyTask, showWeek = false, allowEdit = true) => {
    const isEditing = allowEdit && editTaskId === t.id
    return (
      <div
        key={t.id}
        className="flex flex-wrap items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition hover:bg-brand-bg/70"
      >
        <input
          type="checkbox"
          disabled={!mine}
          checked={t.is_done}
          onChange={() => toggleTask(t)}
          className={`h-4 w-4 cursor-pointer rounded ${t.is_done ? 'animate-check-pop' : ''}`}
        />
        {isEditing ? (
          <div className="flex flex-1 items-center gap-2">
            <Input
              className="h-8 flex-1"
              value={editTaskTitle}
              onChange={e => setEditTaskTitle(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && saveTaskEdit(t)}
              placeholder="Subtopic / task title"
            />
            <button
              type="button"
              onClick={() => saveTaskEdit(t)}
              className="rounded-md bg-brand-deep p-1.5 text-white"
              title="Save"
            >
              <Check size={13} />
            </button>
            <button
              type="button"
              onClick={() => setEditTaskId(null)}
              className="rounded-md p-1.5 text-brand-muted hover:bg-brand-soft"
              title="Cancel"
            >
              <X size={13} />
            </button>
          </div>
        ) : (
          <>
            <span className={`flex-1 ${t.is_done ? 'line-through text-brand-muted' : 'text-brand-ink'}`}>
              {t.title}
              {showWeek && (
                <Badge className="ml-2">
                  {fmtD(t.week_start)}
                  {t.topic_id && topicMap.get(t.topic_id) ? ` · ${topicMap.get(t.topic_id)!.title}` : ''}
                </Badge>
              )}
            </span>
            {t.link && (
              <a
                href={t.link}
                target="_blank"
                rel="noreferrer"
                className="rounded p-1 text-brand-deep hover:bg-brand-soft"
                title={t.link}
              >
                <ExternalLink size={13} />
              </a>
            )}
            {mine && allowEdit && (
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditTaskId(t.id!)
                    setEditTaskTitle(t.title)
                  }}
                  className="rounded p-1 text-brand-muted hover:bg-brand-soft hover:text-brand-ink"
                  title="Edit task"
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => removeTask(t)}
                  className="rounded p-1 text-brand-muted hover:bg-red-50 hover:text-red-600"
                  title="Delete task"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  if (dailyOnly) {
    const safeIdx = Math.max(0, Math.min(weeks.length - 1, dailyWeekIdx))
    const activeWs = weeks[safeIdx] ?? weekStart(initialWeek || today())
    const todayWs = weekStart(initialWeek || today())
    const todayIdx = weeks.indexOf(todayWs)
    const dayTopics = topics.filter(t => t.week_start === activeWs)
    const dayTasks = tasks.filter(t => t.week_start === activeWs)
    const dDone = dayTasks.filter(t => t.is_done).length
    const dPct = dayTasks.length ? Math.round((dDone / dayTasks.length) * 100) : 0
    const ungroupedDay = dayTasks.filter(t => !t.topic_id || !dayTopics.some(tp => tp.id === t.topic_id))

    return (
      <div className="space-y-4 border-t border-brand-line pt-4">
        <div className="space-y-2 rounded-lg bg-brand-bg/80 px-3.5 py-2.5">
          <div className="tabular-nums flex flex-wrap items-center justify-between gap-2 text-xs text-brand-body">
            <span>
              Week {safeIdx + 1} of {weeks.length}: <strong className="text-brand-ink">{dPct}%</strong> ({dDone}/{dayTasks.length})
            </span>
            <span>
              Overall Goal: <strong className="text-brand-ink">{stats.overallPct}%</strong> ({stats.done}/{stats.total})
            </span>
          </div>
          <Progress value={stats.overallPct} />
        </div>

        {/* Compact arrow + small slider across full goal timeline */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-line bg-brand-bg/40 px-2.5 py-1.5 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safeIdx <= 0}
              onClick={() => setDailyWeekIdx(Math.max(0, safeIdx - 1))}
              className="rounded p-1 text-brand-body transition hover:bg-white disabled:opacity-35"
              title="Previous week"
            >
              <ChevronLeft size={15} />
            </button>
            <span className="tabular-nums font-medium text-brand-ink">
              W{safeIdx + 1} · {fmtD(activeWs)} – {fmtD(addDays(activeWs, 6))}
            </span>
            <button
              type="button"
              disabled={safeIdx >= weeks.length - 1}
              onClick={() => setDailyWeekIdx(Math.min(weeks.length - 1, safeIdx + 1))}
              className="rounded p-1 text-brand-body transition hover:bg-white disabled:opacity-35"
              title="Next week"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {weeks.length > 1 && (
              <input
                type="range"
                min={0}
                max={weeks.length - 1}
                step={1}
                value={safeIdx}
                onChange={e => setDailyWeekIdx(Number(e.target.value))}
                aria-label="Slide across goal weeks"
                className="h-1.5 w-24 cursor-pointer accent-[#2F7A6E] sm:w-32"
              />
            )}
            {todayIdx >= 0 && safeIdx !== todayIdx && (
              <button
                type="button"
                onClick={() => setDailyWeekIdx(todayIdx)}
                className="rounded-md bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand-deep hover:bg-brand-hover"
              >
                Today
              </button>
            )}
          </div>
        </div>

        {err && <p className="text-xs text-red-600">{err}</p>}

        {!dayTopics.length && !ungroupedDay.length ? (
          <p className="rounded-lg border border-brand-line bg-brand-bg/40 p-4 text-center text-xs text-brand-muted">
            No tasks planned for this period. Add topics and tasks from the Goals page.
          </p>
        ) : (
          <div className="space-y-3">
            {dayTopics.map(topic => {
              const tTasks = dayTasks.filter(t => t.topic_id === topic.id)
              const tDone = tTasks.filter(t => t.is_done).length
              const tPct = tTasks.length ? Math.round((tDone / tTasks.length) * 100) : 0
              return (
                <div key={topic.id} className="overflow-hidden rounded-lg border border-brand-line bg-white">
                  <div className="flex items-center justify-between border-b border-brand-line bg-brand-bg/50 px-3 py-2">
                    <span className="text-sm font-medium text-brand-ink">{topic.title}</span>
                    <Badge tone={tPct === 100 && tTasks.length ? 'mint' : 'neutral'}>
                      {tDone}/{tTasks.length} · {tPct}%
                    </Badge>
                  </div>
                  <div className="divide-y divide-brand-line/60 px-1.5 py-1">
                    {tTasks.map(t => renderTaskRow(t, false, false))}
                    {!tTasks.length && (
                      <p className="px-2 py-2 text-xs text-brand-muted">No tasks under this topic.</p>
                    )}
                  </div>
                </div>
              )
            })}

            {!!ungroupedDay.length && (
              <div className="overflow-hidden rounded-lg border border-brand-line bg-white">
                <div className="flex items-center justify-between border-b border-brand-line bg-brand-bg/40 px-3 py-2">
                  <span className="text-xs font-medium text-brand-body">Tasks</span>
                  <span className="tabular-nums text-xs text-brand-muted">
                    {ungroupedDay.filter(t => t.is_done).length}/{ungroupedDay.length}
                  </span>
                </div>
                <div className="divide-y divide-brand-line/60 px-1.5 py-1">
                  {ungroupedDay.map(t => renderTaskRow(t, false, false))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4 border-t border-brand-line pt-4">
      <div className="space-y-2 rounded-lg bg-brand-bg/80 px-3.5 py-2.5">
        <div className="tabular-nums flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-brand-body">
            <span>
              Overall: <strong className="text-brand-ink">{stats.overallPct}%</strong> ({stats.done}/{stats.total})
            </span>
            <span className="text-brand-line">|</span>
            <span>
              Pending: <strong className="text-amber-700">{stats.pendingCount}</strong>
            </span>
            <span className="text-brand-line">|</span>
            <span>
              Weeks: <strong className="text-brand-ink">{weeks.length}</strong>
            </span>
          </div>
          <span className="text-[11px] text-brand-muted">Auto-synced</span>
        </div>
        <Progress value={stats.overallPct} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-brand-bg p-0.5">
          {(
            [
              ['checklist', `All Weeks (${weeks.length})`, ListChecks],
              ['pending', `Pending (${stats.pendingCount})`, Layers],
              ['graph', 'Progress', BarChart2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                tab === id ? 'bg-white text-brand-ink shadow-sm' : 'text-brand-muted hover:text-brand-ink'
              }`}
            >
              <Icon size={13} />
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {tab === 'checklist' && weeks.length > 1 && (
            <button
              type="button"
              onClick={toggleAllWeeks}
              className="rounded-md px-2 py-1 text-xs font-medium text-brand-muted hover:bg-brand-bg hover:text-brand-ink"
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          )}
          {mine && (
            <Button type="button" variant="secondary" onClick={openSyllabusModal} className="h-8 px-3 text-xs">
              <BookOpen size={13} />
              Plan Syllabus
            </Button>
          )}
        </div>
      </div>

      {err && <p className="text-xs text-red-600">{err}</p>}

      {/* Method 1: All-Weeks Accordion + Method 2: Enter-to-add */}
      {tab === 'checklist' && (
        <div className="space-y-3">
          {weeks.map((ws, idx) => {
            const isOpen = !!openWeeks[ws]
            const weekTopics = topics.filter(t => t.week_start === ws)
            const weekTasks = tasks.filter(t => t.week_start === ws)
            const wDone = weekTasks.filter(t => t.is_done).length
            const wPct = weekTasks.length ? Math.round((wDone / weekTasks.length) * 100) : 0
            const ungrouped = weekTasks.filter(t => !t.topic_id || !weekTopics.some(tp => tp.id === t.topic_id))
            const genKey = `general:${ws}`

            return (
              <div key={ws} className="overflow-hidden rounded-xl border border-brand-line bg-white">
                <button
                  type="button"
                  onClick={() => setOpenWeeks(prev => ({ ...prev, [ws]: !prev[ws] }))}
                  className="flex w-full items-center justify-between gap-3 bg-brand-bg/50 px-3.5 py-2.5 text-left transition hover:bg-brand-soft/40"
                >
                  <div className="flex items-center gap-2">
                    {isOpen ? (
                      <ChevronDown size={15} className="text-brand-deep" />
                    ) : (
                      <ChevronRight size={15} className="text-brand-muted" />
                    )}
                    <span className="text-sm font-semibold text-brand-ink">Week {idx + 1}</span>
                    <span className="tabular-nums text-xs text-brand-muted">
                      {fmtD(ws)} – {fmtD(addDays(ws, 6))}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {!!weekTopics.length && (
                      <span className="text-[11px] text-brand-muted">{weekTopics.length} topics</span>
                    )}
                    <Badge tone={wPct === 100 && weekTasks.length ? 'mint' : 'neutral'}>
                      {wDone}/{weekTasks.length} · {wPct}%
                    </Badge>
                  </div>
                </button>

                {isOpen && (
                  <div className="space-y-3 border-t border-brand-line p-3.5">
                    {mine && (
                      <div className="flex gap-2">
                        <Input
                          className="h-9 flex-1"
                          placeholder={`Add topic for Week ${idx + 1} and press Enter...`}
                          value={newTopics[ws] ?? ''}
                          onChange={e => setNewTopics(prev => ({ ...prev, [ws]: e.target.value }))}
                          onKeyDown={e => e.key === 'Enter' && addTopic(ws)}
                        />
                        <Button type="button" variant="secondary" onClick={() => addTopic(ws)} className="h-9 text-xs">
                          <FolderPlus size={14} />
                          Add Topic
                        </Button>
                      </div>
                    )}

                    {weekTopics.map(topic => {
                      const tTasks = weekTasks.filter(t => t.topic_id === topic.id)
                      const tDone = tTasks.filter(t => t.is_done).length
                      const tPct = tTasks.length ? Math.round((tDone / tTasks.length) * 100) : 0
                      const isEd = editTopicId === topic.id
                      const tKey = topic.id!

                      return (
                        <div key={topic.id} className="overflow-hidden rounded-lg border border-brand-line bg-white">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-line bg-brand-bg/50 px-3 py-2">
                            {isEd ? (
                              <div className="flex flex-1 items-center gap-2">
                                <Input
                                  className="h-8 flex-1"
                                  value={editTopicTitle}
                                  onChange={e => setEditTopicTitle(e.target.value)}
                                  onKeyDown={e => e.key === 'Enter' && saveTopicEdit(topic)}
                                />
                                <button
                                  type="button"
                                  onClick={() => saveTopicEdit(topic)}
                                  className="rounded-md bg-brand-deep p-1.5 text-white"
                                  title="Save topic"
                                >
                                  <Check size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditTopicId(null)}
                                  className="rounded-md p-1.5 text-brand-muted hover:bg-brand-soft"
                                  title="Cancel"
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium text-brand-ink">{topic.title}</span>
                                  <Badge tone={tPct === 100 && tTasks.length ? 'mint' : 'neutral'}>
                                    {tDone}/{tTasks.length} · {tPct}%
                                  </Badge>
                                </div>
                                {mine && (
                                  <div className="flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditTopicId(topic.id!)
                                        setEditTopicTitle(topic.title)
                                      }}
                                      className="rounded p-1 text-brand-muted hover:bg-white hover:text-brand-ink"
                                      title="Edit topic"
                                    >
                                      <Pencil size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeTopic(topic)}
                                      className="rounded p-1 text-brand-muted hover:bg-red-50 hover:text-red-600"
                                      title="Delete topic"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </div>

                          <div className="divide-y divide-brand-line/60 px-1.5 py-1">
                            {tTasks.map(t => renderTaskRow(t))}
                            {!tTasks.length && (
                              <p className="px-2 py-2 text-xs text-brand-muted">
                                Type a subtopic below and press Enter to add.
                              </p>
                            )}
                          </div>

                          {mine && (
                            <div className="flex gap-2 border-t border-brand-line/80 bg-brand-bg/30 px-3 py-2">
                              <Input
                                ref={el => {
                                  taskInputRefs.current[tKey] = el
                                }}
                                className="h-8 flex-1"
                                placeholder={`Add subtopic / task to "${topic.title}" (Enter to add)`}
                                value={taskInputs[tKey] ?? ''}
                                onChange={e => setTaskInputs(prev => ({ ...prev, [tKey]: e.target.value }))}
                                onKeyDown={e => e.key === 'Enter' && addTask(ws, topic.id!)}
                              />
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => addTask(ws, topic.id!)}
                                className="h-8 px-3 text-xs"
                              >
                                <Plus size={13} />
                                Add
                              </Button>
                            </div>
                          )}
                        </div>
                      )
                    })}

                    {(!!ungrouped.length || (!weekTopics.length && mine)) && (
                      <div className="overflow-hidden rounded-lg border border-brand-line bg-white">
                        <div className="flex items-center justify-between border-b border-brand-line bg-brand-bg/40 px-3 py-2">
                          <span className="text-xs font-medium text-brand-body">
                            {weekTopics.length ? 'General Tasks' : 'Quick Tasks (or add a topic above)'}
                          </span>
                          <span className="tabular-nums text-xs text-brand-muted">
                            {ungrouped.filter(t => t.is_done).length}/{ungrouped.length}
                          </span>
                        </div>
                        <div className="divide-y divide-brand-line/60 px-1.5 py-1">
                          {ungrouped.map(t => renderTaskRow(t))}
                          {!ungrouped.length && (
                            <p className="px-2 py-2 text-xs text-brand-muted">No tasks for this week yet.</p>
                          )}
                        </div>
                        {mine && (
                          <div className="flex gap-2 border-t border-brand-line/80 bg-brand-bg/30 px-3 py-2">
                            <Input
                              ref={el => {
                                taskInputRefs.current[genKey] = el
                              }}
                              className="h-8 flex-1"
                              placeholder="Add a task and press Enter..."
                              value={taskInputs[genKey] ?? ''}
                              onChange={e => setTaskInputs(prev => ({ ...prev, [genKey]: e.target.value }))}
                              onKeyDown={e => e.key === 'Enter' && addTask(ws, null)}
                            />
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => addTask(ws, null)}
                              className="h-8 px-3 text-xs"
                            >
                              <Plus size={13} />
                              Add
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {tab === 'pending' && (
        <div className="divide-y divide-brand-line rounded-lg border border-brand-line bg-white px-2">
          {!stats.pending.length ? (
            <p className="p-4 text-center text-xs text-brand-deep">All checklist tasks for this goal are completed.</p>
          ) : (
            stats.pending.map(t => renderTaskRow(t, true))
          )}
        </div>
      )}

      {tab === 'graph' && (
        <div className="rounded-lg border border-brand-line bg-white p-3.5">
          <p className="mb-2 text-xs font-medium text-brand-muted">Weekly completion</p>
          {graphData.length ? (
            <div className="h-48">
              <ResponsiveContainer>
                <BarChart data={graphData}>
                  <CartesianGrid stroke="#E2ECE6" vertical={false} />
                  <XAxis dataKey="week" stroke="#617D70" fontSize={11} />
                  <YAxis stroke="#617D70" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{ background: '#fff', border: '1px solid #E2ECE6', borderRadius: 8, fontSize: 12 }}
                    formatter={(val: any, name: string, item: any) =>
                      name === 'Completed' ? [`${val} (${item?.payload?.pct ?? 0}%)`, name] : [val, name]
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="completed" name="Completed" stackId="a" fill="#2F7A6E" />
                  <Bar dataKey="pending" name="Pending" stackId="a" fill="#DDF3E7" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-xs text-brand-muted">Add weekly topics and tasks to see weekly progress.</p>
          )}
        </div>
      )}

      {/* Method 4: Plan Syllabus Modal */}
      {syllabusOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-ink/30 p-4"
          onClick={() => setSyllabusOpen(false)}
        >
          <div
            className="animate-pop max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-brand-line bg-white p-6 shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b border-brand-line pb-3">
              <div>
                <h3 className="text-lg font-semibold text-brand-ink">Plan Syllabus · {goal.title}</h3>
                <p className="text-xs text-brand-muted">
                  Enter topics and list subtopics/tasks (one per line) across any week.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSyllabusOpen(false)}
                className="rounded-lg p-1.5 text-brand-muted hover:bg-brand-bg hover:text-brand-ink"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4">
              {syllabusRows.map((row, idx) => (
                <div key={row.key} className="space-y-3 rounded-xl border border-brand-line bg-brand-bg/40 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-brand-muted">
                      Topic Block #{idx + 1}
                    </span>
                    {syllabusRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSyllabusRows(prev => prev.filter(r => r.key !== row.key))}
                        className="text-xs text-red-500 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Week">
                      <Select
                        value={row.week_start}
                        onChange={e =>
                          setSyllabusRows(prev =>
                            prev.map(r => (r.key === row.key ? { ...r, week_start: e.target.value } : r))
                          )
                        }
                      >
                        {weeks.map((w, wi) => (
                          <option key={w} value={w}>
                            Week {wi + 1} ({fmtD(w)})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Topic name">
                      <Input
                        placeholder="e.g. Self-Attention"
                        value={row.topic}
                        onChange={e =>
                          setSyllabusRows(prev =>
                            prev.map(r => (r.key === row.key ? { ...r, topic: e.target.value } : r))
                          )
                        }
                      />
                    </Field>
                  </div>
                  <Field label="Subtopics / Checklist tasks (one per line)">
                    <Textarea
                      rows={4}
                      placeholder={'Scaled Dot-Product Attention\nMulti-Head Attention\nPositional Encoding'}
                      value={row.tasksText}
                      onChange={e =>
                        setSyllabusRows(prev =>
                          prev.map(r => (r.key === row.key ? { ...r, tasksText: e.target.value } : r))
                        )
                      }
                    />
                  </Field>
                </div>
              ))}

              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setSyllabusRows(prev => [
                    ...prev,
                    {
                      key: String(Date.now()),
                      week_start: prev[prev.length - 1]?.week_start ?? weeks[0],
                      topic: '',
                      tasksText: '',
                    },
                  ])
                }
              >
                <Plus size={14} />
                Add Another Topic
              </Button>

              {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{err}</p>}

              <div className="flex items-center justify-end gap-2 border-t border-brand-line pt-4">
                <Button type="button" variant="secondary" onClick={() => setSyllabusOpen(false)}>
                  Cancel
                </Button>
                <Button type="button" onClick={saveSyllabus} disabled={syllabusSaving}>
                  {syllabusSaving ? 'Saving…' : 'Save Syllabus'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
