import { useMemo } from 'react'
import type { useQuestionBank } from './store'
import { DIFFICULTY_LABELS, QUESTION_FORMAT_META, type DifficultyLevel } from './types'

interface AnalyticsViewProps {
  qbank: ReturnType<typeof useQuestionBank>
  onPracticeQuestion: (questionId: string) => void
}

interface BucketStat {
  label: string
  subLabel?: string
  attempted: number
  correct: number
  pending: number
  accuracyPct: number
  mastered: boolean
  avgSeconds: number
}

export function AnalyticsView({ qbank, onPracticeQuestion }: AnalyticsViewProps) {
  const attempts = qbank.attempts

  const summary = useMemo(() => {
    const uniqueAttempted = new Set<string>()
    const uniqueCorrect = new Set<string>()
    const correctCountPerQ = new Map<string, number>()
    const totalCountPerQ = new Map<string, number>()
    let gradedCount = 0
    let gradedCorrect = 0
    let totalTime = 0
    let hintsUsed = 0
    let explanationsViewed = 0

    for (const a of attempts) {
      uniqueAttempted.add(a.questionId)
      totalTime += a.timeTakenSeconds
      if (a.hintUsed) hintsUsed++
      if (a.explanationViewed) explanationsViewed++
      if (a.isCorrect !== null) {
        gradedCount++
        totalCountPerQ.set(a.questionId, (totalCountPerQ.get(a.questionId) ?? 0) + 1)
        if (a.isCorrect) {
          gradedCorrect++
          uniqueCorrect.add(a.questionId)
          correctCountPerQ.set(a.questionId, (correctCountPerQ.get(a.questionId) ?? 0) + 1)
        }
      }
    }

    // Mastered = answered correctly at least 2 times AND >= 80% accuracy on that question
    let masteredQuestions = 0
    for (const qid of uniqueAttempted) {
      const c = correctCountPerQ.get(qid) ?? 0
      const t = totalCountPerQ.get(qid) ?? 0
      if (c >= 2 && t > 0 && c / t >= 0.8) masteredQuestions++
    }

    return {
      totalAttempts: attempts.length,
      uniqueAttempted: uniqueAttempted.size,
      uniqueCorrect: uniqueCorrect.size,
      masteredQuestions,
      overallAccuracy: gradedCount > 0 ? Math.round((gradedCorrect / gradedCount) * 100) : 0,
      avgSeconds: attempts.length > 0 ? Math.round(totalTime / attempts.length) : 0,
      hintRatePct: attempts.length > 0 ? Math.round((hintsUsed / attempts.length) * 100) : 0,
      explanationViews: explanationsViewed,
      pendingReviews: qbank.pendingReviews.length,
    }
  }, [attempts, qbank.pendingReviews.length])

  const bySubject = useMemo<BucketStat[]>(() => {
    const map = new Map<string, { attempted: number; correct: number; pending: number; time: number }>()
    for (const a of attempts) {
      const cur = map.get(a.subject) ?? { attempted: 0, correct: 0, pending: 0, time: 0 }
      cur.attempted++
      cur.time += a.timeTakenSeconds
      if (a.isCorrect === true) cur.correct++
      else if (a.isCorrect === null) cur.pending++
      map.set(a.subject, cur)
    }
    return Array.from(map.entries())
      .map(([label, v]) => {
        const graded = v.attempted - v.pending
        const acc = graded > 0 ? Math.round((v.correct / graded) * 100) : 0
        return {
          label,
          attempted: v.attempted,
          correct: v.correct,
          pending: v.pending,
          accuracyPct: acc,
          mastered: v.correct >= 3 && acc >= 80,
          avgSeconds: Math.round(v.time / Math.max(1, v.attempted)),
        }
      })
      .sort((a, b) => b.attempted - a.attempted)
  }, [attempts])

  const byTopic = useMemo<BucketStat[]>(() => {
    const map = new Map<
      string,
      { subject: string; topic: string; attempted: number; correct: number; pending: number; time: number }
    >()
    for (const a of attempts) {
      const key = `${a.subject}::${a.topic}`
      const cur = map.get(key) ?? {
        subject: a.subject,
        topic: a.topic,
        attempted: 0,
        correct: 0,
        pending: 0,
        time: 0,
      }
      cur.attempted++
      cur.time += a.timeTakenSeconds
      if (a.isCorrect === true) cur.correct++
      else if (a.isCorrect === null) cur.pending++
      map.set(key, cur)
    }
    return Array.from(map.values())
      .map((v) => {
        const graded = v.attempted - v.pending
        const acc = graded > 0 ? Math.round((v.correct / graded) * 100) : 0
        return {
          label: v.topic,
          subLabel: v.subject,
          attempted: v.attempted,
          correct: v.correct,
          pending: v.pending,
          accuracyPct: acc,
          mastered: v.correct >= 2 && acc >= 80,
          avgSeconds: Math.round(v.time / Math.max(1, v.attempted)),
        }
      })
      .sort((a, b) => a.accuracyPct - b.accuracyPct)
  }, [attempts])

  const byDifficulty = useMemo(() => {
    return ([1, 2, 3, 4, 5] as DifficultyLevel[]).map((level) => {
      const list = attempts.filter((a) => a.difficultyLevel === level && a.isCorrect !== null)
      const correct = list.filter((a) => a.isCorrect === true).length
      const acc = list.length > 0 ? Math.round((correct / list.length) * 100) : 0
      return {
        level,
        label: DIFFICULTY_LABELS[level],
        attempted: list.length,
        correct,
        accuracyPct: acc,
      }
    })
  }, [attempts])

  const repeatedMistakes = useMemo(() => {
    const missCount = new Map<string, number>()
    for (const a of attempts) {
      if (a.isCorrect === false) {
        missCount.set(a.questionId, (missCount.get(a.questionId) ?? 0) + 1)
      }
    }
    return Array.from(missCount.entries())
      .map(([qid, misses]) => ({
        question: qbank.questions.find((q) => q.id === qid),
        misses,
      }))
      .filter((x) => Boolean(x.question))
      .sort((a, b) => b.misses - a.misses)
  }, [attempts, qbank.questions])

  return (
    <section className="qb-analytics">
      <div className="gm-section-head">
        <div>
          <p className="gm-eyebrow">Question Evaluation &amp; Mastery Intelligence</p>
          <h2 className="gm-section-title">Learning Analytics &amp; Progress Map</h2>
        </div>
        <div className="qb-studio-metrics">
          <span>
            Attempted: <strong>{summary.uniqueAttempted}</strong>
          </span>
          <span>
            Answered Correctly: <strong>{summary.uniqueCorrect}</strong>
          </span>
          <span>
            Mastered (≥2× @ ≥80%): <strong>{summary.masteredQuestions}</strong>
          </span>
        </div>
      </div>

      {/* Explicit Distinction: Attempted vs Answered Correctly vs Mastered */}
      <div className="qb-kpi-strip">
        <div className="qb-kpi-card">
          <span className="qb-kpi-label">Questions Attempted</span>
          <strong className="qb-kpi-val">{summary.uniqueAttempted}</strong>
          <span className="qb-kpi-sub">{summary.totalAttempts} total submission(s)</span>
        </div>
        <div className="qb-kpi-card">
          <span className="qb-kpi-label">Answered Correctly</span>
          <strong className="qb-kpi-val">{summary.uniqueCorrect}</strong>
          <span className="qb-kpi-sub">{summary.overallAccuracy}% graded accuracy</span>
        </div>
        <div className="qb-kpi-card">
          <span className="qb-kpi-label">Verified Mastered</span>
          <strong className="qb-kpi-val">{summary.masteredQuestions}</strong>
          <span className="qb-kpi-sub">≥2 correct attempts at ≥80%</span>
        </div>
        <div className="qb-kpi-card">
          <span className="qb-kpi-label">Avg Time &amp; Hints</span>
          <strong className="qb-kpi-val">{summary.avgSeconds}s</strong>
          <span className="qb-kpi-sub">
            {summary.hintRatePct}% hint usage · {summary.pendingReviews} pending review
          </span>
        </div>
      </div>

      {attempts.length === 0 ? (
        <div className="qb-panel">
          <h3>No Attempt Analytics Yet</h3>
          <p className="gm-muted">
            Complete questions in Daily Practice, Assigned Worksheets, or Adventure Atlas missions to populate subject accuracy, difficulty breakdown (L1–L5), time metrics, and repeated-mistake revision queues.
          </p>
        </div>
      ) : (
        <div className="qb-analytics-grid">
          {/* Accuracy by Subject */}
          <div className="qb-panel">
            <h3>Accuracy by Subject</h3>
            <div className="qb-bar-list">
              {bySubject.map((row) => (
                <div key={row.label} className="qb-bar-row">
                  <div className="qb-bar-head">
                    <strong>{row.label}</strong>
                    <span>
                      {row.correct}/{row.attempted - row.pending} ({row.accuracyPct}%) · {row.avgSeconds}s avg
                    </span>
                  </div>
                  <div className="qb-bar-track">
                    <div className="qb-bar-fill" style={{ width: `${row.accuracyPct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Accuracy by Difficulty Level 1-5 */}
          <div className="qb-panel">
            <h3>Accuracy by Difficulty (L1–L5)</h3>
            <div className="qb-bar-list">
              {byDifficulty.map((d) => (
                <div key={d.level} className="qb-bar-row">
                  <div className="qb-bar-head">
                    <strong>{d.label}</strong>
                    <span>
                      {d.attempted > 0 ? `${d.correct}/${d.attempted} (${d.accuracyPct}%)` : 'No attempts'}
                    </span>
                  </div>
                  <div className="qb-bar-track">
                    <div className="qb-bar-fill is-accent" style={{ width: `${d.accuracyPct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Topic Mastery Matrix */}
          <div className="qb-panel">
            <h3>Topic Mastery Matrix</h3>
            <div className="qb-table-scroll">
              <table className="qb-bulk-table">
                <thead>
                  <tr>
                    <th>Topic</th>
                    <th>Subject</th>
                    <th>Attempts</th>
                    <th>Accuracy</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {byTopic.map((t) => (
                    <tr key={`${t.subLabel}-${t.label}`}>
                      <td>{t.label}</td>
                      <td>{t.subLabel}</td>
                      <td>{t.attempted}</td>
                      <td>{t.accuracyPct}%</td>
                      <td>
                        <span
                          className={`qb-status-tag ${
                            t.mastered
                              ? 'is-published'
                              : t.accuracyPct >= 60
                                ? 'is-approved'
                                : 'is-under_review'
                          }`}
                        >
                          {t.mastered ? 'Mastered' : t.accuracyPct >= 60 ? 'Practising' : 'Needs Revision'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Repeated Mistakes & Revision Queue */}
          <div className="qb-panel">
            <h3>Repeated Mistakes &amp; Revision Required</h3>
            {repeatedMistakes.length === 0 ? (
              <p className="gm-muted">Zero missed questions right now — great precision!</p>
            ) : (
              <div className="qb-rev-list">
                {repeatedMistakes.map(({ question, misses }) =>
                  question ? (
                    <div key={question.id} className="qb-rev-row">
                      <div>
                        <strong>
                          {question.subject} · {question.topic}
                        </strong>
                        <p className="gm-muted">
                          Missed {misses}× · {QUESTION_FORMAT_META[question.questionFormat].shortLabel} · Grade {question.grade}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="gm-btn gm-btn-primary qb-btn-sm"
                        onClick={() => onPracticeQuestion(question.id)}
                      >
                        Practise Now
                      </button>
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </div>

          {/* Detailed Attempt Audit Log */}
          <div className="qb-panel qb-span-2">
            <h3>Detailed Attempt Log (Last 15 Submissions)</h3>
            <div className="qb-table-scroll">
              <table className="qb-bulk-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Subject / Topic</th>
                    <th>Format</th>
                    <th>Attempt #</th>
                    <th>Result</th>
                    <th>Marks</th>
                    <th>Duration</th>
                    <th>Signals</th>
                  </tr>
                </thead>
                <tbody>
                  {attempts.slice(0, 15).map((a) => (
                    <tr key={a.id}>
                      <td>{new Date(a.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                      <td>
                        <strong>{a.subject}</strong> · {a.topic}
                        {a.teacherFeedback && (
                          <div className="gm-muted">Teacher: {a.teacherFeedback}</div>
                        )}
                      </td>
                      <td>{QUESTION_FORMAT_META[a.questionFormat].shortLabel}</td>
                      <td>#{a.attemptNumber}</td>
                      <td>
                        <span
                          className={`qb-status-tag ${
                            a.isCorrect === true
                              ? 'is-published'
                              : a.isCorrect === null
                                ? 'is-under_review'
                                : 'is-archived'
                          }`}
                        >
                          {a.isCorrect === true
                            ? 'Correct'
                            : a.isCorrect === null
                              ? 'Pending Review'
                              : 'Incorrect'}
                        </span>
                      </td>
                      <td>
                        {a.marksAwarded}/{a.maxMarks}
                      </td>
                      <td>{a.timeTakenSeconds}s</td>
                      <td>
                        {a.hintUsed ? 'Hint ' : ''}
                        {a.explanationViewed ? 'Explanation' : ''}
                        {!a.hintUsed && !a.explanationViewed ? 'Independent' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
