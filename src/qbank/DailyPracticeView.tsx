import { useEffect, useMemo, useState } from 'react'
import { soundFx } from '../game/sound'
import QuestionRenderer from './QuestionRenderer'
import type { useQuestionBank } from './store'
import {
  DIFFICULTY_LABELS,
  QUESTION_FORMAT_META,
  type AssignedWorksheetItem,
  type DifficultyLevel,
  type EvaluationOutcome,
  type QuestionAnswerSubmission,
  type RichQuestion,
} from './types'

interface DailyPracticeViewProps {
  qbank: ReturnType<typeof useQuestionBank>
  selectedGrade: number
  onSelectGrade: (grade: number) => void
  totalXp: number
  currentStreak: number
  unlockedBadgesCount: number
  soundMuted: boolean
  onAwardPracticeXp: (xp: number, reason: string) => void
  onOpenWorldMap: () => void
  initialFocusQuestionId?: string | null
  onClearFocusQuestion?: () => void
}

const GRADES = Array.from({ length: 12 }, (_, i) => i + 1)

interface ActiveSession {
  mode: 'daily' | 'worksheet' | 'revision' | 'format_lab'
  title: string
  questions: RichQuestion[]
  assignment?: AssignedWorksheetItem
  timeLimitSeconds?: number
}

export function DailyPracticeView({
  qbank,
  selectedGrade,
  onSelectGrade,
  totalXp,
  currentStreak,
  unlockedBadgesCount,
  soundMuted,
  onAwardPracticeXp,
  onOpenWorldMap,
  initialFocusQuestionId,
  onClearFocusQuestion,
}: DailyPracticeViewProps) {
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null)
  const [qIndex, setQIndex] = useState(0)
  const [lastOutcome, setLastOutcome] = useState<EvaluationOutcome | null>(null)
  const [sessionStats, setSessionStats] = useState({
    answered: 0,
    correct: 0,
    pendingReview: 0,
    marksEarned: 0,
    maxMarks: 0,
    xpEarned: 0,
  })
  const [sessionDone, setSessionDone] = useState(false)
  const [showTeacherControls, setShowTeacherControls] = useState(false)
  const [competitiveOnly, setCompetitiveOnly] = useState(false)
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null)

  // Launch single focused question if requested from Analytics ("Revise Now")
  useEffect(() => {
    if (!initialFocusQuestionId) return
    const target = qbank.publishedQuestions.find((q) => q.id === initialFocusQuestionId)
    if (target) {
      startSession({
        mode: 'revision',
        title: `Targeted Revision — ${target.topic}`,
        questions: [target],
      })
      onClearFocusQuestion?.()
    }
  }, [initialFocusQuestionId, qbank.publishedQuestions, onClearFocusQuestion])

  // Countdown timer for timed assigned worksheets
  useEffect(() => {
    if (!activeSession || sessionDone || remainingSeconds === null) return
    if (remainingSeconds <= 0) {
      setSessionDone(true)
      return
    }
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev !== null && prev > 0 ? prev - 1 : 0))
    }, 1000)
    return () => window.clearInterval(id)
  }, [activeSession, sessionDone, remainingSeconds])

  const dailySet = useMemo(() => {
    const base = qbank.buildDailyPracticeSet(selectedGrade, true)
    if (selectedGrade >= 11 && competitiveOnly) {
      const comp = qbank.publishedQuestions.filter((q) => q.isCompetitiveCategory)
      return comp.length > 0 ? comp : base
    }
    return base
  }, [qbank, selectedGrade, competitiveOnly])

  const revisionQuestions = useMemo(() => {
    const missedIds = new Set(
      qbank.attempts.filter((a) => a.isCorrect === false).map((a) => a.questionId),
    )
    const masteredIds = new Set<string>()
    const correctCounts = new Map<string, number>()
    for (const a of qbank.attempts) {
      if (a.isCorrect === true) {
        correctCounts.set(a.questionId, (correctCounts.get(a.questionId) ?? 0) + 1)
      }
    }
    for (const [qid, cnt] of correctCounts.entries()) {
      if (cnt >= 2) masteredIds.add(qid)
    }
    return qbank.publishedQuestions.filter((q) => missedIds.has(q.id) && !masteredIds.has(q.id))
  }, [qbank.attempts, qbank.publishedQuestions])

  const weakTopics = useMemo(() => {
    const byTopic = new Map<string, { subject: string; total: number; correct: number }>()
    for (const a of qbank.attempts) {
      if (a.isCorrect === null) continue
      const key = `${a.subject}::${a.topic}`
      const cur = byTopic.get(key) ?? { subject: a.subject, total: 0, correct: 0 }
      cur.total++
      if (a.isCorrect) cur.correct++
      byTopic.set(key, cur)
    }
    return Array.from(byTopic.entries())
      .map(([key, v]) => ({
        subject: v.subject,
        topic: key.split('::')[1] ?? '',
        accuracy: Math.round((v.correct / v.total) * 100),
        total: v.total,
      }))
      .filter((t) => t.accuracy < 75)
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 4)
  }, [qbank.attempts])

  const todayAttemptsCount = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return qbank.attempts.filter((a) => a.createdAt.slice(0, 10) === today).length
  }, [qbank.attempts])

  const gradeSubjects = useMemo(
    () => qbank.getGradeSubjects(selectedGrade),
    [qbank, selectedGrade],
  )

  const bandLabel =
    selectedGrade <= 5
      ? 'Primary School · Visual & Guided Mode'
      : selectedGrade <= 8
        ? 'Middle School · Conceptual & Analytical Mode'
        : selectedGrade <= 10
          ? 'Secondary · Board Exam Preparation Mode'
          : 'Senior Secondary · Subject-Deepening & Exam Mode'

  function startSession(sess: ActiveSession) {
    if (sess.questions.length === 0) return
    setActiveSession(sess)
    setQIndex(0)
    setLastOutcome(null)
    setSessionDone(false)
    setSessionStats({
      answered: 0,
      correct: 0,
      pendingReview: 0,
      marksEarned: 0,
      maxMarks: sess.questions.reduce((acc, q) => acc + q.marks, 0),
      xpEarned: 0,
    })
    setRemainingSeconds(sess.timeLimitSeconds ?? null)
  }

  function handleEvaluateCurrent(
    submission: QuestionAnswerSubmission,
    timeTakenSeconds: number,
    hintUsed: boolean,
    explanationViewed: boolean,
  ): EvaluationOutcome {
    const currentQ = activeSession?.questions[qIndex]
    if (!currentQ) {
      return {
        isCorrect: false,
        reviewStatus: 'auto_graded',
        marksAwarded: 0,
        maxMarks: 1,
        feedback: 'Question unavailable.',
      }
    }
    const { outcome } = qbank.recordAttempt({
      question: currentQ,
      submission,
      timeTakenSeconds,
      hintUsed,
      explanationViewed,
    })
    return outcome
  }

  function handleQuestionSubmitted(params: {
    submission: QuestionAnswerSubmission
    outcome: EvaluationOutcome
    timeTakenSeconds: number
    hintUsed: boolean
    explanationViewed: boolean
  }) {
    if (!activeSession) return
    const currentQ = activeSession.questions[qIndex]
    if (!currentQ) return
    const { outcome } = params
    setLastOutcome(outcome)

    let earnedXp = 0
    if (outcome.isCorrect === true) {
      earnedXp = 15 + currentQ.difficultyLevel * 5
      if (!soundMuted) soundFx.correct()
      onAwardPracticeXp(earnedXp, `Correct: ${currentQ.subject} — ${currentQ.topic}`)
    } else if (outcome.isCorrect === null) {
      earnedXp = 10
      if (!soundMuted) soundFx.select()
      onAwardPracticeXp(earnedXp, `Submitted for teacher review: ${currentQ.topic}`)
    } else {
      if (!soundMuted) soundFx.incorrect()
    }

    setSessionStats((prev) => ({
      ...prev,
      answered: prev.answered + 1,
      correct: prev.correct + (outcome.isCorrect === true ? 1 : 0),
      pendingReview: prev.pendingReview + (outcome.isCorrect === null ? 1 : 0),
      marksEarned: prev.marksEarned + outcome.marksAwarded,
      xpEarned: prev.xpEarned + earnedXp,
    }))
  }

  function handleNextQuestion() {
    if (!activeSession) return
    if (qIndex + 1 >= activeSession.questions.length) {
      setSessionDone(true)
      if (!soundMuted) soundFx.victory()
      if (activeSession.assignment) {
        const pct =
          sessionStats.maxMarks > 0
            ? Math.round((sessionStats.marksEarned / sessionStats.maxMarks) * 100)
            : 0
        const passed = pct >= activeSession.assignment.passingPercentage
        qbank.markAssignmentScore(activeSession.assignment.id, pct, passed)
        if (passed && !activeSession.assignment.completed) {
          onAwardPracticeXp(
            activeSession.assignment.xpReward,
            `Completed worksheet: ${activeSession.assignment.title}`,
          )
        }
      }
      return
    }
    setQIndex((i) => i + 1)
    setLastOutcome(null)
  }

  function startAssignedWorksheet(ws: AssignedWorksheetItem) {
    const qs = ws.questionIds
      .map((id) => qbank.publishedQuestions.find((q) => q.id === id))
      .filter((q): q is RichQuestion => Boolean(q))
    if (qs.length === 0) return
    startSession({
      mode: 'worksheet',
      title: ws.title,
      questions: qs,
      assignment: ws,
      timeLimitSeconds: ws.timeLimitMinutes ? ws.timeLimitMinutes * 60 : undefined,
    })
  }

  // ===================== ACTIVE INTERACTIVE PRACTICE RUNNER =====================
  if (activeSession) {
    const currentQ = activeSession.questions[qIndex]
    const total = activeSession.questions.length
    const progressPct = Math.round(((qIndex + (sessionDone ? 1 : 0)) / total) * 100)

    return (
      <section className="qb-runner">
        <div className="qb-runner-header">
          <div>
            <p className="gm-eyebrow">{activeSession.mode === 'worksheet' ? 'Assigned Worksheet' : 'Daily Practice Session'}</p>
            <h2 className="gm-section-title">{activeSession.title}</h2>
          </div>
          <div className="qb-runner-meta">
            {remainingSeconds !== null && !sessionDone && (
              <span className="qb-timer-badge" aria-live="polite">
                Time Left: {Math.floor(remainingSeconds / 60)}:
                {String(remainingSeconds % 60).padStart(2, '0')}
              </span>
            )}
            <span className="qb-step-badge">
              Question {Math.min(qIndex + 1, total)} / {total}
            </span>
            <button
              type="button"
              className="gm-btn gm-btn-ghost qb-btn-sm"
              onClick={() => setActiveSession(null)}
            >
              Exit Session
            </button>
          </div>
        </div>

        <div className="qb-progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
          <div className="qb-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>

        {sessionDone ? (
          <div className="qb-panel qb-complete-card">
            <p className="gm-eyebrow">Practice Complete</p>
            <h3>Session Summary — {activeSession.title}</h3>
            <div className="qb-report-grid">
              <div className="qb-metric-tile">
                <span>Questions Answered</span>
                <strong>{sessionStats.answered} / {total}</strong>
              </div>
              <div className="qb-metric-tile is-good">
                <span>Auto-Graded Correct</span>
                <strong>{sessionStats.correct}</strong>
              </div>
              <div className="qb-metric-tile">
                <span>Pending Teacher Review</span>
                <strong>{sessionStats.pendingReview}</strong>
              </div>
              <div className="qb-metric-tile">
                <span>Marks Earned</span>
                <strong>{sessionStats.marksEarned} / {sessionStats.maxMarks}</strong>
              </div>
              <div className="qb-metric-tile is-good">
                <span>Verified XP Earned</span>
                <strong>+{sessionStats.xpEarned} XP</strong>
              </div>
            </div>
            <div className="qb-studio-cta-row">
              <button
                type="button"
                className="gm-btn gm-btn-primary"
                onClick={() => setActiveSession(null)}
              >
                Back to Daily Practice Hub
              </button>
              <button
                type="button"
                className="gm-btn gm-btn-ghost"
                onClick={() => startSession(activeSession)}
              >
                Retry Set
              </button>
            </div>
          </div>
        ) : (
          currentQ && (
            <div className="qb-runner-body">
              <QuestionRenderer
                key={currentQ.id + '-' + qIndex}
                question={currentQ}
                onEvaluate={handleEvaluateCurrent}
                onSubmitted={handleQuestionSubmitted}
              />
              {lastOutcome && (
                <div className="qb-runner-next">
                  <button
                    type="button"
                    className="gm-btn gm-btn-primary"
                    onClick={handleNextQuestion}
                  >
                    {qIndex + 1 >= total ? 'Finish & View Summary' : 'Next Question →'}
                  </button>
                </div>
              )}
            </div>
          )
        )}
      </section>
    )
  }

  // ===================== DAILY PRACTICE DASHBOARD =====================
  return (
    <section className="qb-daily">
      <div className="gm-section-head">
        <div>
          <p className="gm-eyebrow">{bandLabel}</p>
          <h2 className="gm-section-title">Daily Practice &amp; Assignments — Grade {selectedGrade}</h2>
        </div>
        <div className="qb-daily-controls-bar">
          <label className="qb-inline-select">
            <span>Grade</span>
            <select
              value={selectedGrade}
              onChange={(e) => onSelectGrade(Number(e.target.value))}
              aria-label="Select Grade 1 to 12"
            >
              {GRADES.map((g) => (
                <option key={g} value={g}>
                  Grade {g}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="gm-btn gm-btn-ghost qb-btn-sm"
            onClick={() => setShowTeacherControls((s) => !s)}
          >
            {showTeacherControls ? 'Hide Daily Policy' : 'Teacher Daily Policy'}
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="qb-kpi-strip">
        <div className="qb-kpi-card">
          <span className="qb-kpi-label">Daily Goal</span>
          <strong className="qb-kpi-val">
            {todayAttemptsCount} / {qbank.dailyPolicy.dailyQuestionTarget}
          </strong>
          <span className="qb-kpi-sub">questions attempted today</span>
        </div>
        <div className="qb-kpi-card">
          <span className="qb-kpi-label">Daily Streak</span>
          <strong className="qb-kpi-val">{currentStreak} days</strong>
          <span className="qb-kpi-sub">verified practice streak</span>
        </div>
        <div className="qb-kpi-card">
          <span className="qb-kpi-label">Verified XP</span>
          <strong className="qb-kpi-val">{totalXp.toLocaleString()} XP</strong>
          <span className="qb-kpi-sub">{unlockedBadgesCount} badges unlocked</span>
        </div>
        <div className="qb-kpi-card">
          <span className="qb-kpi-label">Revision Queue</span>
          <strong className="qb-kpi-val">{revisionQuestions.length}</strong>
          <span className="qb-kpi-sub">questions needing review</span>
        </div>
      </div>

      {/* Collapsible Teacher Daily Practice Controls */}
      {showTeacherControls && (
        <div className="qb-panel qb-policy-panel">
          <h3>Teacher Daily Practice Configuration</h3>
          <p className="gm-muted">
            Control daily question volume, curriculum alignment, difficulty range (L1–L5), revision mix, and allowed subjects. Only approved &amp; published questions enter the daily queue.
          </p>
          <div className="qb-form-grid">
            <label>
              Daily Question Target
              <input
                type="number"
                min={2}
                max={25}
                value={qbank.dailyPolicy.dailyQuestionTarget}
                onChange={(e) =>
                  qbank.updateDailyPolicy({
                    dailyQuestionTarget: Math.max(2, Math.min(25, Number(e.target.value) || 6)),
                  })
                }
              />
            </label>
            <label>
              Curriculum Profile
              <select
                value={qbank.dailyPolicy.curriculumId}
                onChange={(e) => qbank.updateDailyPolicy({ curriculumId: e.target.value })}
              >
                {qbank.curricula.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.syllabusVersion})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Min Difficulty
              <select
                value={qbank.dailyPolicy.minDifficulty}
                onChange={(e) =>
                  qbank.updateDailyPolicy({ minDifficulty: Number(e.target.value) as DifficultyLevel })
                }
              >
                {([1, 2, 3, 4, 5] as DifficultyLevel[]).map((d) => (
                  <option key={d} value={d}>
                    {DIFFICULTY_LABELS[d]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Max Difficulty
              <select
                value={qbank.dailyPolicy.maxDifficulty}
                onChange={(e) =>
                  qbank.updateDailyPolicy({ maxDifficulty: Number(e.target.value) as DifficultyLevel })
                }
              >
                {([1, 2, 3, 4, 5] as DifficultyLevel[]).map((d) => (
                  <option key={d} value={d}>
                    {DIFFICULTY_LABELS[d]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Practice Frequency
              <select
                value={qbank.dailyPolicy.frequency}
                onChange={(e) =>
                  qbank.updateDailyPolicy({
                    frequency: e.target.value as typeof qbank.dailyPolicy.frequency,
                  })
                }
              >
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays (Mon–Fri)</option>
                <option value="three_per_week">3 Days / Week</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>
            <label>
              Revision Mix (%)
              <input
                type="number"
                min={0}
                max={80}
                step={5}
                value={qbank.dailyPolicy.revisionRatioPct}
                onChange={(e) =>
                  qbank.updateDailyPolicy({
                    revisionRatioPct: Math.max(0, Math.min(80, Number(e.target.value) || 0)),
                  })
                }
              />
            </label>
          </div>
        </div>
      )}

      {/* Main Two-Column Personalized Daily Hub */}
      <div className="qb-daily-grid">
        {/* Left: Today's Daily Set & 20-Format Practice Lab */}
        <div className="qb-stack">
          <div className="qb-panel qb-hero-daily">
            <div className="qb-panel-head">
              <div>
                <p className="gm-eyebrow">Recommended For Today</p>
                <h3>Personalized Daily Practice Set ({dailySet.length} Questions)</h3>
              </div>
              {selectedGrade >= 11 && (
                <label className="qb-checkbox-line">
                  <input
                    type="checkbox"
                    checked={competitiveOnly}
                    onChange={(e) => setCompetitiveOnly(e.target.checked)}
                  />
                  <span>Competitive Prep Only</span>
                </label>
              )}
            </div>
            <p className="gm-muted">
              Curated from teacher-published Grade {selectedGrade} &amp; curriculum-aligned questions with adaptive revision and LaTeX mathematical evaluation.
            </p>
            <div className="qb-subject-strip">
              {gradeSubjects.map((sub) => (
                <span key={sub} className="qb-subject-tag">
                  {sub}
                </span>
              ))}
            </div>
            <div className="qb-studio-cta-row">
              <button
                type="button"
                className="gm-btn gm-btn-primary"
                disabled={dailySet.length === 0}
                onClick={() =>
                  startSession({
                    mode: 'daily',
                    title: `Grade ${selectedGrade} Daily Practice Set`,
                    questions: dailySet,
                  })
                }
              >
                Start Today&apos;s Practice ({dailySet.length} Qs)
              </button>
              <button
                type="button"
                className="gm-btn gm-btn-ghost"
                onClick={() =>
                  startSession({
                    mode: 'format_lab',
                    title: 'All 20 Interactive Question Formats Showcase',
                    questions: qbank.publishedQuestions.slice(0, 20),
                  })
                }
              >
                Explore All 20 Question Formats ({Math.min(20, qbank.publishedQuestions.length)})
              </button>
              <button type="button" className="gm-btn gm-btn-ghost" onClick={onOpenWorldMap}>
                Open Adventure Atlas
              </button>
            </div>
          </div>

          {/* Assigned Worksheets & Upcoming Assessments */}
          <div className="qb-panel">
            <h3>Assigned Worksheets &amp; Assessments ({qbank.assignedWorksheets.length})</h3>
            <div className="qb-assign-list">
              {qbank.assignedWorksheets.map((ws) => (
                <article key={ws.id} className="qb-assign-card">
                  <div className="qb-assign-top">
                    <div>
                      <strong>{ws.title}</strong>
                      <p className="gm-muted">
                        Grade {ws.grade} · {ws.subject} · {ws.topic} · {ws.questionIds.length} Qs · {ws.totalMarks} marks
                      </p>
                    </div>
                    <span className={`qb-status-tag ${ws.completed ? 'is-published' : 'is-under_review'}`}>
                      {ws.completed ? `Passed (${ws.bestScorePct ?? 100}%)` : `Due ${ws.dueAt}`}
                    </span>
                  </div>
                  <div className="qb-assign-foot">
                    <span>
                      Pass ≥ {ws.passingPercentage}% ·{' '}
                      {ws.timeLimitMinutes ? `${ws.timeLimitMinutes} min timed` : 'Untimed'} · +{ws.xpReward} XP
                    </span>
                    <button
                      type="button"
                      className="gm-btn gm-btn-primary qb-btn-sm"
                      onClick={() => startAssignedWorksheet(ws)}
                    >
                      {ws.completed ? 'Retry Worksheet' : 'Start Worksheet'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Revision Queue & Weak Topics */}
        <div className="qb-stack">
          <div className="qb-panel">
            <h3>Revision Missions &amp; Repeated Mistakes</h3>
            {revisionQuestions.length === 0 ? (
              <p className="gm-muted">
                No pending mistake revisions yet. Any missed question automatically enters your adaptive revision queue until you master it twice.
              </p>
            ) : (
              <>
                <p className="gm-muted">
                  You have <strong>{revisionQuestions.length}</strong> question(s) to re-solve for mastery.
                </p>
                <div className="qb-rev-list">
                  {revisionQuestions.slice(0, 5).map((q) => (
                    <div key={q.id} className="qb-rev-row">
                      <div>
                        <strong>{q.subject} · {q.topic}</strong>
                        <p className="gm-muted">
                          {QUESTION_FORMAT_META[q.questionFormat].shortLabel} · {DIFFICULTY_LABELS[q.difficultyLevel]}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="gm-btn gm-btn-ghost qb-btn-sm"
                        onClick={() =>
                          startSession({
                            mode: 'revision',
                            title: `Revision — ${q.topic}`,
                            questions: [q],
                          })
                        }
                      >
                        Revise
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="gm-btn gm-btn-primary qb-btn-sm"
                  style={{ marginTop: 12 }}
                  onClick={() =>
                    startSession({
                      mode: 'revision',
                      title: 'Adaptive Revision Pack',
                      questions: revisionQuestions.slice(0, 6),
                    })
                  }
                >
                  Launch Full Revision Pack ({Math.min(6, revisionQuestions.length)} Qs)
                </button>
              </>
            )}
          </div>

          <div className="qb-panel">
            <h3>Topics Needing Focus</h3>
            {weakTopics.length === 0 ? (
              <p className="gm-muted">
                Complete a few daily practice questions to reveal subject and topic mastery recommendations.
              </p>
            ) : (
              <div className="qb-weak-list">
                {weakTopics.map((wt) => (
                  <div key={`${wt.subject}-${wt.topic}`} className="qb-weak-row">
                    <div>
                      <strong>{wt.topic}</strong>
                      <span className="gm-muted"> · {wt.subject}</span>
                    </div>
                    <strong className="qb-acc-low">{wt.accuracy}% ({wt.total} attempts)</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
