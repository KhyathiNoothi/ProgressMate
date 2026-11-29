import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, Code2, Cpu, FileText, Trash2 } from 'lucide-react'
import { api } from '../services/api'
import { useCtx, useLive } from '../hooks'
import type { Goal, GoalDailyLog } from '../lib/types'
import {
  daysAgo,
  fmt,
  fmtD,
  isLeetCodeGoal,
  isTransformersGoal,
  parseQuestionNumbers,
  today,
} from '../lib/utils'
import { Badge, Button, Card, CelebrationBanner, Field, Input, Page, Progress } from '../components/ui'
import TransformersTracker from '../components/TransformersTracker'

export default function Daily() {
  const { uid } = useCtx()
  const [date, setDate] = useState(today())
  const [selectedGoalId, setSelectedGoalId] = useState<string>('')

  const [lcCount, setLcCount] = useState<string>('')
  const [lcNumbers, setLcNumbers] = useState<string>('')
  const [editingDayTotal, setEditingDayTotal] = useState(false)
  const [existsGoalLog, setExistsGoalLog] = useState<GoalDailyLog | null>(null)

  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [celebrate, setCelebrate] = useState<string | null>(null)

  const { data: goals, reload: reloadGoals } = useLive<Goal>('goals', () => api.allGoals(), [])
  const { data: allGoalLogs, reload: reloadGoalLogs } = useLive<GoalDailyLog>(
    'goal_daily_logs',
    () => api.goalLogs(),
    []
  )

  useEffect(() => {
    if (!celebrate) return
    const t = setTimeout(() => setCelebrate(null), 4000)
    return () => clearTimeout(t)
  }, [celebrate])

  const mineGoals = useMemo(() => goals.filter(g => g.user_id === uid), [goals, uid])
  const mineGoalLogs = useMemo(() => allGoalLogs.filter(l => l.user_id === uid), [allGoalLogs, uid])

  useEffect(() => {
    if (!mineGoals.length) {
      setSelectedGoalId('')
      return
    }
    if (!selectedGoalId || !mineGoals.some(g => g.id === selectedGoalId)) {
      setSelectedGoalId(mineGoals[0].id!)
    }
  }, [mineGoals, selectedGoalId])

  const selectedGoal = useMemo(
    () => mineGoals.find(g => g.id === selectedGoalId) ?? null,
    [selectedGoalId, mineGoals]
  )

  useEffect(() => {
    setMsg('')
    setEditingDayTotal(false)
    setLcCount('')
    setLcNumbers('')
    if (!selectedGoal?.id) {
      setExistsGoalLog(null)
      return
    }
    api.goalLogOn(uid, selectedGoal.id, date).then(l => {
      setExistsGoalLog(l)
    })
  }, [date, uid, selectedGoal?.id])

  const reloadAll = () => {
    reloadGoalLogs()
    reloadGoals()
  }

  const goalTitle = (id: string) => mineGoals.find(g => g.id === id)?.title ?? 'Goal'

  // Index all previously completed LeetCode question numbers across ALL user goals & dates.
  // In Add mode, also include today's already-saved numbers so adding a duplicate later the same day warns cleanly.
  const completedElsewhereMap = useMemo(() => {
    const map = new Map<string, { goalTitle: string; date: string; goalId: string }[]>()
    mineGoalLogs
      .filter(l => !l.is_draft && !(editingDayTotal && l.goal_id === selectedGoal?.id && l.date === date))
      .forEach(l => {
        const nums = parseQuestionNumbers(l.question_numbers ?? '')
        nums.forEach(q => {
          const list = map.get(q) ?? []
          list.push({
            goalTitle: goalTitle(l.goal_id),
            date: l.date,
            goalId: l.goal_id,
          })
          map.set(q, list)
        })
      })
    return map
  }, [mineGoalLogs, selectedGoal?.id, date, mineGoals, editingDayTotal])

  // All completed question numbers in any LeetCode log (for clickable quick inspection)
  const allCompletedQuestions = useMemo(() => {
    const map = new Map<string, { goalTitle: string; date: string }>()
    mineGoalLogs
      .filter(l => !l.is_draft)
      .forEach(l => {
        parseQuestionNumbers(l.question_numbers ?? '').forEach(q => {
          if (!map.has(q)) map.set(q, { goalTitle: goalTitle(l.goal_id), date: l.date })
        })
      })
    return Array.from(map.entries()).sort(([a], [b]) => {
      const na = Number(a)
      const nb = Number(b)
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
      return a.localeCompare(b)
    })
  }, [mineGoalLogs, mineGoals])

  const parsedEnteredNumbers = useMemo(() => parseQuestionNumbers(lcNumbers), [lcNumbers])
  const duplicateNumbers = useMemo(
    () =>
      parsedEnteredNumbers
        .filter(q => completedElsewhereMap.has(q))
        .map(q => ({ q, hits: completedElsewhereMap.get(q)! })),
    [parsedEnteredNumbers, completedElsewhereMap]
  )

  const lcPreview = useMemo(() => {
    if (!selectedGoal || !isLeetCodeGoal(selectedGoal)) return null
    const otherLogs = mineGoalLogs.filter(
      l => l.goal_id === selectedGoal.id && l.date !== date && !l.is_draft
    )
    const baseDone = otherLogs.reduce((a, l) => a + (Number(l.questions_solved) || 0), 0)
    const savedToday = editingDayTotal ? 0 : Math.max(0, Number(existsGoalLog?.questions_solved) || 0)
    const inputVal = lcCount === '' ? 0 : Math.max(0, Math.round(Number(lcCount) || 0))
    const completed = baseDone + savedToday + inputVal
    const target = Math.max(1, Number(selectedGoal.target) || 1)
    const remaining = Math.max(0, target - completed)
    const pct = Math.min(100, Math.round((completed / target) * 100))
    return { completed, target, remaining, pct }
  }, [selectedGoal, mineGoalLogs, date, lcCount, existsGoalLog?.questions_solved, editingDayTotal])

  const saveGoalEntry = async (draft: boolean) => {
    if (!selectedGoal?.id || !isLeetCodeGoal(selectedGoal)) return
    const parsedQ = lcCount === '' ? 0 : Math.max(0, Math.round(Number(lcCount) || 0))

    if (lcCount === '' && (!editingDayTotal || !lcNumbers.trim())) {
      return setMsg('Enter the number of questions solved.')
    }

    if (!draft && duplicateNumbers.length) {
      const list = duplicateNumbers.map(d => `#${d.q} (${d.hits[0].goalTitle})`).join(', ')
      if (!confirm(`Already completed: ${list}. Save anyway?`)) {
        return
      }
    }

    const nextQuestionsSolved = editingDayTotal
      ? parsedQ
      : Math.max(0, Number(existsGoalLog?.questions_solved) || 0) + parsedQ

    const mergedNumbers = editingDayTotal
      ? parseQuestionNumbers(lcNumbers)
      : Array.from(
          new Set([
            ...parseQuestionNumbers(existsGoalLog?.question_numbers ?? ''),
            ...parseQuestionNumbers(lcNumbers),
          ])
        )

    const wasCompleted = selectedGoal.status === 'completed'
    setBusy(true)
    setMsg('')
    try {
      const { error } = await api.saveGoalLog({
        user_id: uid,
        goal_id: selectedGoal.id,
        date,
        questions_solved: nextQuestionsSolved,
        question_numbers: mergedNumbers.join(', '),
        hours_spent: 0,
        learning_notes: '',
        is_draft: draft,
      })
      if (error) throw error
      await api.syncLeetCodeGoalProgress(selectedGoal)
      if (!draft && !wasCompleted && lcPreview && lcPreview.completed >= lcPreview.target) {
        setCelebrate(selectedGoal.title)
      }
      setMsg(editingDayTotal ? 'Updated total' : `Added +${parsedQ} to ${fmtD(date)}`)
      setEditingDayTotal(false)
      setLcCount('')
      setLcNumbers('')
      reloadAll()
      setExistsGoalLog(await api.goalLogOn(uid, selectedGoal.id, date))
    } catch (e: any) {
      setMsg(e.message ?? 'Save failed')
    }
    setBusy(false)
  }

  const logsOnSelectedDate = useMemo(
    () => mineGoalLogs.filter(l => l.date === date),
    [mineGoalLogs, date]
  )

  const recentLogs = useMemo(
    () =>
      mineGoalLogs
        .filter(l => l.date >= fmt(daysAgo(90)))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [mineGoalLogs]
  )

  return (
    <Page
      title="Daily Updates"
      sub="Select a goal to log your daily LeetCode count or Transformers checklist progress."
      right={
        <Input
          type="date"
          className="w-44"
          max={today()}
          value={date}
          onChange={e => setDate(e.target.value)}
        />
      }
    >
      {!mineGoals.length ? (
        <Card className="py-10 text-center">
          <p className="text-sm font-medium text-brand-ink">No goals created yet.</p>
          <p className="mt-1 text-xs text-brand-muted">
            Create a LeetCode, Transformers, or General goal on the Goals & Milestones page to log daily updates.
          </p>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-brand-line bg-white p-1.5 shadow-sm">
            {mineGoals.map(g => {
              const isLc = isLeetCodeGoal(g)
              const isTr = isTransformersGoal(g)
              const hasLog = logsOnSelectedDate.some(l => l.goal_id === g.id)
              const Icon = isLc ? Code2 : isTr ? Cpu : FileText
              const active = selectedGoalId === g.id
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGoalId(g.id!)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active ? 'bg-brand-deep text-white' : 'text-brand-body hover:bg-brand-bg'
                  }`}
                >
                  <Icon size={14} />
                  <span className="max-w-48 truncate">{g.title}</span>
                  {hasLog && <CheckCircle2 size={13} className={active ? 'text-brand-soft' : 'text-brand-primary'} />}
                </button>
              )
            })}
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-8">
              {selectedGoal && isLeetCodeGoal(selectedGoal) && lcPreview && (
                <Card className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-brand-line pb-3">
                    <div>
                      <Badge tone="mint">LeetCode Tracker</Badge>
                      <h2 className="mt-1.5 text-lg font-semibold text-brand-ink">{selectedGoal.title}</h2>
                      <p className="tabular-nums text-xs text-brand-muted">
                        {fmtD(selectedGoal.start_date!)} → {fmtD(selectedGoal.end_date!)}
                      </p>
                    </div>
                    <span className="tabular-nums text-sm font-semibold text-brand-deep">{lcPreview.pct}%</span>
                  </div>

                  <div className="space-y-2">
                    <Progress value={lcPreview.pct} />
                    <div className="tabular-nums flex items-center justify-between text-xs text-brand-body">
                      <span>
                        <strong className="text-brand-ink">{lcPreview.completed}</strong> completed
                      </span>
                      <span>
                        <strong className="text-amber-700">{lcPreview.remaining}</strong> remaining
                      </span>
                      <span>
                        <strong className="text-brand-ink">{lcPreview.target}</strong> target
                      </span>
                    </div>
                  </div>

                  {existsGoalLog && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-line bg-brand-bg/60 px-3 py-2 text-xs">
                      <span className="tabular-nums text-brand-body">
                        Logged on {fmtD(date)}:{' '}
                        <strong className="text-brand-ink">{existsGoalLog.questions_solved} solved</strong>
                        {existsGoalLog.question_numbers ? ` · Q: ${existsGoalLog.question_numbers}` : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        {!editingDayTotal ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDayTotal(true)
                              setLcCount(String(existsGoalLog.questions_solved ?? 0))
                              setLcNumbers(existsGoalLog.question_numbers ?? '')
                              setMsg('')
                            }}
                            className="font-medium text-brand-deep hover:underline"
                          >
                            Edit total
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDayTotal(false)
                              setLcCount('')
                              setLcNumbers('')
                              setMsg('')
                            }}
                            className="font-medium text-brand-muted hover:underline"
                          >
                            Cancel edit
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <form
                    className="space-y-4"
                    onSubmit={e => {
                      e.preventDefault()
                      saveGoalEntry(false)
                    }}
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field
                        label={
                          editingDayTotal
                            ? `Total questions solved on ${fmtD(date)} *`
                            : `Add questions solved on ${fmtD(date)} *`
                        }
                        hint={
                          editingDayTotal
                            ? 'Replaces the total for this date.'
                            : 'Adds to today’s count — enter multiple times a day.'
                        }
                      >
                        <Input
                          type="number"
                          min={0}
                          step={1}
                          placeholder="e.g. 3"
                          value={lcCount}
                          onChange={e => setLcCount(e.target.value)}
                        />
                      </Field>
                      <Field
                        label="Question numbers"
                        hint="e.g. 1, 15, 42, 206"
                      >
                        <Input
                          placeholder="e.g. 1, 15, 42"
                          value={lcNumbers}
                          onChange={e => setLcNumbers(e.target.value)}
                        />
                      </Field>
                    </div>

                    {!!parsedEnteredNumbers.length && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {parsedEnteredNumbers.map(q => {
                            const hits = completedElsewhereMap.get(q)
                            return hits ? (
                              <Badge key={q} tone="amber" className="gap-1">
                                <AlertCircle size={12} />#{q} · Already completed ({hits[0].goalTitle}, {fmtD(hits[0].date)})
                              </Badge>
                            ) : (
                              <Badge key={q} tone="mint">
                                #{q} · New
                              </Badge>
                            )
                          })}
                        </div>
                        {!!duplicateNumbers.length && (
                          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                            {duplicateNumbers.map(d => `#${d.q}`).join(', ')} already completed in your LeetCode logs.
                          </p>
                        )}
                      </div>
                    )}

                    {!!allCompletedQuestions.length && (
                      <div className="rounded-lg border border-brand-line bg-brand-bg/50 p-3">
                        <p className="mb-2 text-xs font-medium text-brand-muted">
                          Previously completed questions ({allCompletedQuestions.length})
                        </p>
                        <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                          {allCompletedQuestions.map(([q, info]) => {
                            const selected = parsedEnteredNumbers.includes(q)
                            return (
                              <button
                                key={q}
                                type="button"
                                title={`Already completed in ${info.goalTitle} on ${fmtD(info.date)}`}
                                onClick={() => {
                                  if (selected) return
                                  setLcNumbers(prev => (prev.trim() ? `${prev.trim()}, ${q}` : q))
                                }}
                                className={`tabular-nums rounded-full border px-2 py-0.5 text-xs transition ${
                                  selected
                                    ? 'border-amber-300 bg-amber-50 font-medium text-amber-700'
                                    : 'border-brand-line bg-white text-brand-body hover:border-brand-primary'
                                }`}
                              >
                                #{q}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button type="submit" disabled={busy}>
                        {busy ? 'Saving…' : editingDayTotal ? 'Update Total' : '+ Add Questions'}
                      </Button>
                      {existsGoalLog?.id && (
                        <Button
                          type="button"
                          variant="danger"
                          onClick={async () => {
                            if (confirm('Remove this LeetCode entry for this date?')) {
                              await api.deleteGoalLog(existsGoalLog.id!)
                              await api.syncLeetCodeGoalProgress(selectedGoal)
                              setEditingDayTotal(false)
                              setLcCount('')
                              setLcNumbers('')
                              setExistsGoalLog(null)
                              reloadAll()
                            }
                          }}
                        >
                          <Trash2 size={14} />
                          Remove
                        </Button>
                      )}
                      {msg && <span className="text-xs font-medium text-brand-deep">{msg}</span>}
                    </div>
                  </form>
                </Card>
              )}

              {selectedGoal && !isLeetCodeGoal(selectedGoal) && (
                <Card className="space-y-4">
                  <div>
                    <Badge tone="mint">{selectedGoal.category} Checklist</Badge>
                    <h2 className="mt-1.5 text-lg font-semibold text-brand-ink">{selectedGoal.title}</h2>
                    <p className="text-xs text-brand-muted">
                      Check off tasks below. Edit topics or syllabus from the Goals page.
                    </p>
                  </div>
                  <TransformersTracker
                    goal={selectedGoal}
                    mine={true}
                    dailyOnly={true}
                    initialWeek={date}
                    onSync={reloadAll}
                    onGoalCompleted={title => setCelebrate(title)}
                  />
                </Card>
              )}
            </div>

            <div className="space-y-5 lg:col-span-4">
              <Card className="space-y-3 p-5">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-muted">
                  Saved on {fmtD(date)}
                </h2>
                {!logsOnSelectedDate.length && (
                  <p className="text-xs text-brand-muted">No logs saved on this date yet.</p>
                )}
                <div className="space-y-2">
                  {logsOnSelectedDate.map(l => (
                    <div
                      key={l.id}
                      onClick={() => setSelectedGoalId(l.goal_id)}
                      className={`cursor-pointer rounded-lg border p-2.5 text-xs transition ${
                        selectedGoalId === l.goal_id
                          ? 'border-brand-deep bg-brand-soft/50'
                          : 'border-brand-line hover:bg-brand-bg'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-brand-ink">{goalTitle(l.goal_id)}</p>
                          <p className="tabular-nums text-brand-muted">
                            {[
                              l.questions_solved ? `${l.questions_solved} solved` : '',
                              l.question_numbers ? `Q: ${l.question_numbers}` : '',
                              l.hours_spent ? `${l.hours_spent}h` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'Logged'}
                          </p>
                        </div>
                        <button
                          type="button"
                          title="Delete goal log"
                          className="rounded p-1 text-brand-muted hover:bg-red-50 hover:text-red-600"
                          onClick={async e => {
                            e.stopPropagation()
                            if (confirm('Delete this goal log?')) {
                              await api.deleteGoalLog(l.id!)
                              const g = mineGoals.find(x => x.id === l.goal_id)
                              if (g && isLeetCodeGoal(g)) await api.syncLeetCodeGoalProgress(g)
                              reloadAll()
                            }
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="space-y-3 p-5">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-muted">
                  Recent History
                </h2>
                <div className="max-h-[420px] divide-y divide-brand-line overflow-y-auto pr-1">
                  {!recentLogs.length && <p className="py-2 text-xs text-brand-muted">No updates yet.</p>}
                  {recentLogs.map(l => (
                    <div key={l.id} className="py-2.5 text-xs">
                      <button
                        className="w-full text-left"
                        onClick={() => {
                          setDate(l.date)
                          setSelectedGoalId(l.goal_id)
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 font-medium text-brand-ink">
                          <span className="truncate">
                            {fmtD(l.date)} · {goalTitle(l.goal_id)}
                          </span>
                          <span className="tabular-nums shrink-0 text-brand-deep">
                            {l.questions_solved ? `${l.questions_solved} LC` : l.hours_spent ? `${l.hours_spent}h` : 'Notes'}
                          </span>
                        </div>
                        {l.question_numbers && (
                          <p className="mt-0.5 text-brand-muted">Questions: {l.question_numbers}</p>
                        )}
                        {l.learning_notes && (
                          <p className="mt-0.5 line-clamp-2 text-brand-body">{l.learning_notes}</p>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </div>
        </>
      )}

      <CelebrationBanner title={celebrate} onClose={() => setCelebrate(null)} />
    </Page>
  )
}
