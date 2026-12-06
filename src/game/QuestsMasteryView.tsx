import {
  CheckCircle2,
  Compass,
  Flame,
  RefreshCw,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react'
import { soundFx } from './sound'
import type {
  DailyQuest,
  MasteryRecord,
  Mission,
  MissionLevel,
  StudentLevelProgress,
  StudentStreak,
  WeeklyChallenge,
  WorldDefinition,
} from './types'

interface QuestsMasteryViewProps {
  worlds: WorldDefinition[]
  missions: Mission[]
  adaptiveRevisionMissions: Mission[]
  dailyQuests: DailyQuest[]
  weeklyChallenges: WeeklyChallenge[]
  streak: StudentStreak
  masteryRecords: MasteryRecord[]
  totalXp: number
  isWorldUnlocked: (world: WorldDefinition) => boolean
  getLevelStatus: (mission: Mission, level: MissionLevel) => StudentLevelProgress
  onClaimQuest: (
    questId: string,
    xpReward: number,
    label: string,
    sourceType: 'daily_quest' | 'weekly_challenge',
  ) => void
  onLaunchLevel: (world: WorldDefinition, mission: Mission, level: MissionLevel) => void
}

export default function QuestsMasteryView({
  worlds,
  missions,
  adaptiveRevisionMissions,
  dailyQuests,
  weeklyChallenges,
  streak,
  masteryRecords,
  totalXp,
  isWorldUnlocked,
  getLevelStatus,
  onClaimQuest,
  onLaunchLevel,
}: QuestsMasteryViewProps) {
  const sortedMastery = [...masteryRecords].sort((a, b) => a.masteryScore - b.masteryScore)

  const handleClaim = (
    id: string,
    xp: number,
    label: string,
    type: 'daily_quest' | 'weekly_challenge',
  ) => {
    soundFx.victory()
    onClaimQuest(id, xp, label, type)
  }

  return (
    <div className="gm-stack">
      {/* Streaks & Weekly Momentum Summary */}
      <section className="gm-card" aria-label="Practice streak and momentum">
        <div className="gm-block-head">
          <div>
            <p className="gm-kicker">Consistent Practice & Momentum</p>
            <h2>Daily Streaks & Quests</h2>
          </div>
          <p className="gm-block-note">
            Quests and streaks update only from verified answers and completed levels.
          </p>
        </div>

        <div className="gm-metric-strip">
          <div className="gm-metric-box">
            <span className="gm-metric-label">
              <Flame size={15} aria-hidden="true" /> Current streak
            </span>
            <strong className="gm-tabular">
              {streak.currentStreak} {streak.currentStreak === 1 ? 'day' : 'days'}
            </strong>
            <small className="gm-tabular">Longest: {streak.longestStreak} days</small>
          </div>
          <div className="gm-metric-box">
            <span className="gm-metric-label">
              <Target size={15} aria-hidden="true" /> Verified today
            </span>
            <strong className="gm-tabular">{streak.dailyQuestionsToday}</strong>
            <small>Graded questions answered</small>
          </div>
          <div className="gm-metric-box">
            <span className="gm-metric-label">
              <Trophy size={15} aria-hidden="true" /> Weekly levels
            </span>
            <strong className="gm-tabular">{streak.weeklyLevelsCompleted}</strong>
            <small className="gm-tabular">+{streak.weeklyXp} XP earned this week</small>
          </div>
          <div className="gm-metric-box">
            <span className="gm-metric-label">
              <Compass size={15} aria-hidden="true" /> Worlds unlocked
            </span>
            <strong className="gm-tabular">
              {worlds.filter((w) => isWorldUnlocked(w)).length}/{worlds.length}
            </strong>
            <small className="gm-tabular">{totalXp} total verified XP</small>
          </div>
        </div>

        <div className="gm-quest-columns">
          <div className="gm-quest-col">
            <h3>Daily Quests</h3>
            <div className="gm-quest-list">
              {dailyQuests.map((q) => {
                const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.target)) * 100))
                const ready = q.progress >= q.target && !q.claimed
                return (
                  <article key={q.id} className={`gm-quest-row ${q.claimed ? 'is-claimed' : ''}`}>
                    <div className="gm-quest-copy">
                      <div className="gm-quest-top">
                        <strong>{q.title}</strong>
                        <span className="gm-tabular">+{q.xpReward} XP</span>
                      </div>
                      <p>{q.description}</p>
                      <div className="gm-bar-track">
                        <span className="gm-bar-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="gm-quest-action">
                      <span className="gm-tabular gm-quest-count">
                        {q.progress}/{q.target}
                      </span>
                      {q.claimed ? (
                        <span className="gm-claimed-label">
                          <CheckCircle2 size={15} aria-hidden="true" /> Claimed
                        </span>
                      ) : ready ? (
                        <button
                          type="button"
                          className="gm-btn gm-btn-world gm-btn-sm"
                          onClick={() => handleClaim(q.id, q.xpReward, `Daily Quest: ${q.title}`, 'daily_quest')}
                        >
                          Claim XP
                        </button>
                      ) : (
                        <span className="gm-muted-note">In progress</span>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </div>

          <div className="gm-quest-col">
            <h3>Weekly Challenges</h3>
            <div className="gm-quest-list">
              {weeklyChallenges.map((wc) => {
                const pct = Math.min(100, Math.round((wc.progress / Math.max(1, wc.target)) * 100))
                const ready = wc.progress >= wc.target && !wc.claimed
                return (
                  <article key={wc.id} className={`gm-quest-row ${wc.claimed ? 'is-claimed' : ''}`}>
                    <div className="gm-quest-copy">
                      <div className="gm-quest-top">
                        <strong>{wc.title}</strong>
                        <span className="gm-tabular">
                          +{wc.xpReward} XP · {wc.badgeTitle}
                        </span>
                      </div>
                      <p>{wc.description}</p>
                      <div className="gm-bar-track">
                        <span className="gm-bar-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="gm-quest-action">
                      <span className="gm-tabular gm-quest-count">
                        {wc.progress}/{wc.target}
                      </span>
                      {wc.claimed ? (
                        <span className="gm-claimed-label">
                          <CheckCircle2 size={15} aria-hidden="true" /> Claimed
                        </span>
                      ) : ready ? (
                        <button
                          type="button"
                          className="gm-btn gm-btn-world gm-btn-sm"
                          onClick={() =>
                            handleClaim(wc.id, wc.xpReward, `Weekly Challenge: ${wc.title}`, 'weekly_challenge')
                          }
                        >
                          Claim reward
                        </button>
                      ) : (
                        <span className="gm-muted-note">Active</span>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Adaptive Revision Missions */}
      <section className="gm-card" aria-label="Adaptive revision recommendations">
        <div className="gm-block-head">
          <div>
            <p className="gm-kicker">Adaptive Practice Engine</p>
            <h2>Recommended Revision Missions</h2>
          </div>
          <p className="gm-block-note">
            Generated automatically from missed questions, accuracy dips, and topic mastery scores.
          </p>
        </div>

        {adaptiveRevisionMissions.length === 0 ? (
          <div className="gm-empty-box">
            <strong>No revision alerts right now.</strong>
            <p>
              Complete mission levels in the Adventure Atlas. Whenever accuracy falls below 75% or mistakes repeat on a
              topic, targeted revision missions appear here automatically.
            </p>
          </div>
        ) : (
          <div className="gm-revision-grid">
            {adaptiveRevisionMissions.map((rev) => {
              const world = worlds.find((w) => w.id === rev.worldId) ?? worlds[0]
              const lvl = rev.levels[0]
              return (
                <article
                  key={rev.id}
                  className="gm-revision-card"
                  style={{ '--world-accent': world.accent } as React.CSSProperties}
                >
                  <div className="gm-revision-meta">
                    <span>{rev.subjectName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{rev.topicName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{rev.difficultyTier}</span>
                  </div>
                  <h3>{rev.title}</h3>
                  <p>{rev.description}</p>
                  <div className="gm-revision-foot">
                    <span className="gm-tabular">
                      {lvl.worksheet.questions.length} targeted questions · +{lvl.rules.xpReward} XP
                    </span>
                    <button
                      type="button"
                      className="gm-btn gm-btn-world gm-btn-sm"
                      onClick={() => {
                        soundFx.select()
                        onLaunchLevel(world, rev, lvl)
                      }}
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                      Launch revision
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {/* Topic Mastery Telemetry Table */}
      <section className="gm-card" aria-label="Topic mastery tracker">
        <div className="gm-block-head">
          <div>
            <p className="gm-kicker">Verified Learning Analytics</p>
            <h2>Topic Mastery & Difficulty Progression</h2>
          </div>
          <p className="gm-block-note">
            Tracks mastery, accuracy, attempts, repeated mistakes, average pace, and improvement over prior runs.
          </p>
        </div>

        {sortedMastery.length === 0 ? (
          <div className="gm-empty-box">
            <strong>Complete your first level to build your mastery profile.</strong>
            <p>
              Each submitted worksheet records verified accuracy, time spent, mistake patterns, and difficulty growth.
            </p>
          </div>
        ) : (
          <div className="gm-table-scroll">
            <table className="gm-table">
              <thead>
                <tr>
                  <th>Topic</th>
                  <th>Subject</th>
                  <th>Mastery</th>
                  <th>Accuracy</th>
                  <th>Attempts</th>
                  <th>Mistakes</th>
                  <th>Avg time</th>
                  <th>Difficulty</th>
                  <th>Trend</th>
                </tr>
              </thead>
              <tbody>
                {sortedMastery.map((m) => (
                  <tr key={m.topicId}>
                    <td>
                      <strong>{m.topicName}</strong>
                    </td>
                    <td>{m.subjectName}</td>
                    <td className="gm-tabular">
                      <div className="gm-inline-bar">
                        <span>{m.masteryScore}%</span>
                        <div className="gm-bar-track gm-bar-mini">
                          <span className="gm-bar-fill" style={{ width: `${m.masteryScore}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="gm-tabular">{m.accuracyPct}%</td>
                    <td className="gm-tabular">{m.totalAttempts}</td>
                    <td className="gm-tabular">{m.repeatedMistakes}</td>
                    <td className="gm-tabular">{m.avgTimeSeconds}s / q</td>
                    <td>{m.currentDifficulty}</td>
                    <td className="gm-tabular">
                      {m.improvementDelta > 0 ? (
                        <span className="gm-trend is-up">
                          <TrendingUp size={14} aria-hidden="true" /> +{m.improvementDelta}%
                        </span>
                      ) : m.improvementDelta < 0 ? (
                        <span className="gm-trend is-down">
                          <TrendingDown size={14} aria-hidden="true" /> {m.improvementDelta}%
                        </span>
                      ) : (
                        <span className="gm-muted-note">Baseline</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Personal Progress Map across all 5 K–12 Worlds */}
      <section className="gm-card" aria-label="Personal progress map across worlds">
        <div className="gm-block-head">
          <div>
            <p className="gm-kicker">Personal Progress Map</p>
            <h2>Universe Completion Overview</h2>
          </div>
          <p className="gm-block-note">Track cleared levels and unlock milestones across every K–12 realm.</p>
        </div>

        <div className="gm-progress-map">
          {worlds.map((w) => {
            const wMissions = missions.filter((m) => m.worldId === w.id)
            const totalLevels = wMissions.reduce((acc, m) => acc + m.levels.length, 0)
            const doneLevels = wMissions.reduce(
              (acc, m) => acc + m.levels.filter((l) => getLevelStatus(m, l).status === 'completed').length,
              0,
            )
            const pct = totalLevels > 0 ? Math.round((doneLevels / totalLevels) * 100) : 0
            const unlocked = isWorldUnlocked(w)

            return (
              <div
                key={w.id}
                className="gm-prog-world-row"
                style={{ '--world-accent': w.accent } as React.CSSProperties}
              >
                <div className="gm-prog-world-info">
                  <img src={w.artwork} alt={w.artworkAlt} referrerPolicy="no-referrer" className="gm-prog-thumb" />
                  <div>
                    <strong>{w.name}</strong>
                    <span>
                      {w.subjectName} · {unlocked ? 'Unlocked' : `Unlocks at ${w.requiredXp} XP`}
                    </span>
                  </div>
                </div>
                <div className="gm-prog-world-meter">
                  <div className="gm-prog-world-nums gm-tabular">
                    <span>
                      {doneLevels}/{totalLevels} levels cleared
                    </span>
                    <strong>{pct}%</strong>
                  </div>
                  <div className="gm-bar-track">
                    <span className="gm-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
