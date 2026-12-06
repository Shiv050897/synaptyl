import { useState } from 'react'
import { Award, CheckCircle2, Lock, Shield, Sparkles, Trophy } from 'lucide-react'
import type {
  AchievementDefinition,
  AchievementTier,
  StudentAchievement,
  XpTransaction,
} from './types'

interface AchievementsViewProps {
  definitions: AchievementDefinition[]
  earned: StudentAchievement[]
  transactions: XpTransaction[]
  totalXp: number
  achievementPoints: number
}

type FilterMode = 'all' | 'earned' | 'locked' | AchievementTier

const CATEGORY_LABELS: Record<AchievementDefinition['category'], string> = {
  first_mission: 'First Mission',
  accuracy: 'Accuracy Milestone',
  perfect_score: 'Perfect Score',
  consistency: 'Consistent Practice',
  revision: 'Revision Recovery',
  mastery: 'Topic Mastery',
  improvement: 'Improvement',
  boss_battle: 'Boss Battle',
}

export default function AchievementsView({
  definitions,
  earned,
  transactions,
  totalXp,
  achievementPoints,
}: AchievementsViewProps) {
  const [filter, setFilter] = useState<FilterMode>('all')

  const earnedMap = new Map(earned.map((e) => [e.code, e]))
  const earnedCount = definitions.filter((d) => earnedMap.has(d.code)).length

  const visibleDefs = definitions.filter((def) => {
    const has = earnedMap.has(def.code)
    if (filter === 'earned') return has
    if (filter === 'locked') return !has
    if (filter === 'bronze' || filter === 'silver' || filter === 'gold' || filter === 'mythic') {
      return def.tier === filter
    }
    return true
  })

  return (
    <div className="gm-stack">
      <section className="gm-card" aria-label="Trophy Vault and Achievements">
        <div className="gm-block-head">
          <div>
            <p className="gm-kicker">Verified Learning Milestones</p>
            <h2>Trophy Vault & Badges</h2>
          </div>
          <div className="gm-vault-totals gm-tabular">
            <span>
              <strong>
                {earnedCount}/{definitions.length}
              </strong>{' '}
              badges earned
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong>{achievementPoints}</strong> achievement points
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong>{totalXp}</strong> verified XP
            </span>
          </div>
        </div>

        <div className="gm-filter-row" role="tablist" aria-label="Filter badges">
          {(
            [
              ['all', 'All badges'],
              ['earned', 'Unlocked'],
              ['locked', 'Locked'],
              ['bronze', 'Bronze'],
              ['silver', 'Silver'],
              ['gold', 'Gold'],
              ['mythic', 'Mythic'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={`gm-filter-btn ${filter === key ? 'is-active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="gm-badge-grid">
          {visibleDefs.map((def) => {
            const record = earnedMap.get(def.code)
            const unlocked = Boolean(record)
            return (
              <article
                key={def.id}
                className={`gm-badge-card is-tier-${def.tier} ${unlocked ? 'is-unlocked' : 'is-locked'}`}
              >
                <div className="gm-badge-icon" aria-hidden="true">
                  {def.category === 'boss_battle' ? (
                    <Shield size={22} />
                  ) : def.tier === 'mythic' || def.tier === 'gold' ? (
                    <Trophy size={22} />
                  ) : unlocked ? (
                    <Award size={22} />
                  ) : (
                    <Lock size={20} />
                  )}
                </div>
                <div className="gm-badge-body">
                  <div className="gm-badge-meta">
                    <span>{CATEGORY_LABELS[def.category]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{def.tier}</span>
                    {def.isRepeatable && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Repeatable</span>
                      </>
                    )}
                  </div>
                  <h3>{def.title}</h3>
                  <p>{def.description}</p>
                  <div className="gm-badge-foot">
                    <span className="gm-tabular">
                      +{def.xpReward} XP · +{def.pointsReward} pts
                    </span>
                    {unlocked ? (
                      <span className="gm-claimed-label">
                        <CheckCircle2 size={14} aria-hidden="true" /> Earned{' '}
                        {new Date(record!.awardedAt).toLocaleDateString(undefined, {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </span>
                    ) : (
                      <span className="gm-muted-note">Verify through practice</span>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      {/* Verifiable XP Transaction Ledger */}
      <section className="gm-card" aria-label="Verifiable XP Transaction Ledger">
        <div className="gm-block-head">
          <div>
            <p className="gm-kicker">Auditable Reward Ledger</p>
            <h2>Verified XP Transactions</h2>
          </div>
          <p className="gm-block-note">
            Every XP reward is recorded once per verified milestone with duplicate-submission protection.
          </p>
        </div>

        {transactions.length === 0 ? (
          <div className="gm-empty-box">
            <Sparkles size={18} aria-hidden="true" />
            <div>
              <strong>No XP transactions recorded yet.</strong>
              <p>Complete your first mission level in any world to record your first verified XP entry.</p>
            </div>
          </div>
        ) : (
          <div className="gm-table-scroll">
            <table className="gm-table">
              <thead>
                <tr>
                  <th>Milestone</th>
                  <th>Source</th>
                  <th>XP Delta</th>
                  <th>Points</th>
                  <th>Recorded</th>
                </tr>
              </thead>
              <tbody>
                {transactions.slice(0, 25).map((tx) => (
                  <tr key={tx.id}>
                    <td>
                      <strong>{tx.label}</strong>
                    </td>
                    <td>{tx.sourceType.replace(/_/g, ' ')}</td>
                    <td className="gm-tabular gm-xp-plus">+{tx.xpDelta} XP</td>
                    <td className="gm-tabular">+{tx.achievementPointsDelta}</td>
                    <td className="gm-tabular">
                      {new Date(tx.createdAt).toLocaleString(undefined, {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
