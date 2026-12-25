import { Fragment, useState } from 'react'
import { activeGoals, dashboard, goalMetricLabel, goalProgress, type Dashboard, type Dataset, type Ratio, type TeamDashboardRow } from './calc'
import { GoalDialog } from './GoalDialog'
import type { Goal } from './types'
import { teamHref, trainingsHref, trainingsOrgHref } from './router'
import { today } from './ui'

/**
 * ダッシュボード。全チームの主な指標を1つの表で比べる。
 * 一番上に人財育成の目標(全体の KGI・KPI)の進捗率、その下に全体の数字(全チームの合計)。
 * チームごとの表の右端に、そのチームの KPI の進捗率。
 */
export function DashboardPage({ data, onSaved }: { data: Dataset; onSaved: (message: string) => void }) {
  const dash = dashboard(data, today())
  const overall = activeGoals(data.goals, null)
  const [editing, setEditing] = useState<{ goal?: Goal; orgId?: string | null }>()
  const t = dash.total
  const teamCount = dash.groups.reduce((n, g) => n + g.rows.length, 0)
  const colCount = 7 + dash.trainingNames.length

  return (
    <>
      <header className="page-head">
        <div>
          <h1>ダッシュボード</h1>
          <p className="muted">全 {teamCount} チームの指標です。チーム名を押すと、そのチームのスキルマップを開きます。</p>
        </div>
      </header>

      <section className="dash-kgi" aria-labelledby="dash-kgi-title">
        <div className="dash-kgi-head">
          <h2 id="dash-kgi-title" className="stats-group-title">
            全体の進捗率（KGI／KPI）
          </h2>
          <button type="button" className="btn small primary" onClick={() => setEditing({ orgId: null })}>
            ＋ KGI・KPI を登録
          </button>
        </div>
        <div className="dash-kgi-grid">
          {(['KGI', 'KPI'] as const).map((k) => {
            const list = overall.filter((g) => g.kind === k)
            return (
              <div key={k} className="dash-kgi-col">
                <span className="dash-placeholder-label">{k}</span>
                {list.length === 0 ? (
                  <div className="dash-placeholder">
                    <span className="muted">未設定</span>
                  </div>
                ) : (
                  list.map((g) => <GoalCard key={g.id} goal={g} dash={dash} onEdit={() => setEditing({ goal: g })} />)
                )}
              </div>
            )
          })}
        </div>
        <p className="hint">目標を押すと修正・削除できます。目標進捗率は「現在値 ÷ 目標値」で、目標に届くと 100% になります。</p>
      </section>

      <section className="dash-overview" aria-labelledby="dash-total-title">
        <h2 id="dash-total-title" className="stats-group-title">
          全体（全チームの合計・在籍 {t.members}名）
        </h2>
        <div className="dash-tiles">
          <Tile href={trainingsHref} label="一人前比率" ratio={t.ichininmae} detail={`一人前パートナー ${t.ichininmae.num} / ${t.ichininmae.den}名`} />
          <Tile label="コア習得率" ratio={t.core} detail={`充足 ${t.core.num} / コア ${t.core.den}`} />
          <Tile label="適正人数を満たす項目" ratio={t.items} detail={`${t.items.num} / ${t.items.den} 項目`} />
          {t.trainings.map((tr) => (
            <Tile href={trainingsHref} key={tr.name} label={`${tr.name} 受講率`} ratio={tr.ratio} detail={`修了 ${tr.ratio.num} / 対象 ${tr.ratio.den}名`} />
          ))}
        </div>
      </section>

      <section aria-labelledby="dash-teams-title">
        <h2 id="dash-teams-title" className="dash-section-title">
          チームごと
        </h2>
        {teamCount === 0 ? (
          <p className="empty">チームが登録されていません。</p>
        ) : (
          <div className="table-wrap dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th scope="col" className="dash-team-col">
                    チーム
                  </th>
                  <th scope="col" className="num-col">
                    人数
                  </th>
                  <th scope="col">一人前比率</th>
                  <th scope="col" title="適正人数を満たしているコアスキル / コアスキル">
                    コア習得率
                  </th>
                  <th scope="col" title="適正人数を満たしている項目 / 項目数">
                    適正人数を満たす項目
                  </th>
                  {dash.trainingNames.map((n) => (
                    <th key={n} scope="col" title="推奨受講時期に入っている人と推奨時期を過ぎた人のうち、修了した人の割合">
                      {n}
                      <small>受講率</small>
                    </th>
                  ))}
                  <th scope="col">KPI進捗率</th>
                </tr>
              </thead>
              <tbody>
                {dash.groups.map((g) => (
                  <Fragment key={g.department?.id ?? 'none'}>
                    <tr className="group-head">
                      <th scope="colgroup" colSpan={colCount}>
                        {g.department?.name ?? '部門なし'}
                      </th>
                    </tr>
                    {g.rows.map((r) => (
                      <TeamRow
                        key={r.org.id}
                        row={r}
                        trainingNames={dash.trainingNames}
                        goals={activeGoals(data.goals, r.org.id)}
                        dash={dash}
                        onAdd={() => setEditing({ orgId: r.org.id })}
                        onEdit={(g) => setEditing({ goal: g })}
                      />
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">
          一人前比率は研修画面の「パートナー区分」が一人前パートナーの人の割合です。コア習得率はチーム画面の「コアスキル充足率」と同じです。
          研修の受講率は、研修を管理で推奨受講時期を入れた研修について、推奨時期に入っている人と推奨時期を過ぎた人のうち修了した人の割合です（必ず受ける研修なので、推奨時期を過ぎて未受講の人も数えます）。雇用区分がパート・派遣の人は、一人前比率と受講率には入れません（人数には入ります）。
        </p>
      </section>

      {editing && (
        <GoalDialog
          data={data}
          dash={dash}
          goal={editing.goal}
          initialOrgId={editing.orgId ?? null}
          onClose={() => setEditing(undefined)}
          onSaved={onSaved}
        />
      )}
    </>
  )
}

function TeamRow({
  row: r,
  trainingNames,
  goals,
  dash,
  onAdd,
  onEdit,
}: {
  row: TeamDashboardRow
  trainingNames: string[]
  goals: Goal[]
  dash: Dashboard
  onAdd: () => void
  onEdit: (goal: Goal) => void
}) {
  return (
    <tr>
      <th scope="row" className="dash-team-col">
        <a href={teamHref(r.org.id)}>{r.org.name}</a>
      </th>
      <td className="num-col">{r.members}名</td>
      <td>
        <RateCell href={trainingsOrgHref(r.org.id)} ratio={r.ichininmae} detail={`${r.ichininmae.num} / ${r.ichininmae.den}名`} />
      </td>
      <td>
        <RateCell href={teamHref(r.org.id)} ratio={r.core} detail={`${r.core.num} / ${r.core.den}`} empty="コアなし" />
      </td>
      <td>
        <RateCell href={teamHref(r.org.id)} ratio={r.items} detail={`${r.items.num} / ${r.items.den} 項目`} empty="項目なし" />
      </td>
      {trainingNames.map((n) => {
        const tr = r.trainings.find((x) => x.name === n)
        return (
          <td key={n}>
            <RateCell href={trainingsOrgHref(r.org.id)} ratio={tr?.ratio ?? { num: 0, den: 0 }} detail={tr ? `${tr.ratio.num} / ${tr.ratio.den}名` : ''} empty="対象者なし" />
          </td>
        )
      })}
      <td>
        <div className="dash-kpi-cell">
          {goals.map((g) => (
            <GoalCard key={g.id} goal={g} dash={dash} onEdit={() => onEdit(g)} compact />
          ))}
          <button type="button" className="btn small dash-kpi-add" onClick={onAdd} aria-label={`${r.org.name}の KPI を登録`}>
            ＋ KPI
          </button>
        </div>
      </td>
    </tr>
  )
}

/** 割合を数字と細い棒で出す。分母が 0 なら empty の文言 */
function RateCell({ ratio, detail, empty = '—', href }: { ratio: Ratio; detail: string; empty?: string; href: string }) {
  if (ratio.rate === undefined) return <span className="muted dash-empty">{empty}</span>
  const pct = Math.round(ratio.rate * 100)
  return (
    <a className="dash-rate dash-link" href={href} title={href.startsWith('#/team') ? '押すとチームのスキルマップを開きます' : '押すと研修画面（このチームに絞り込み）を開きます'}>
      <span className="dash-rate-value">{pct}%</span>
      <span className="dash-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      {detail && <small>{detail}</small>}
    </a>
  )
}

/** 目標1つ分。押すと修正のポップアップを開く */
function GoalCard({ goal, dash, onEdit, compact }: { goal: Goal; dash: Dashboard; onEdit: () => void; compact?: boolean }) {
  const p = goalProgress(goal, dash)
  // 四捨五入で、達成前に 100% と出ないようにする
  const pct = p.rate === undefined ? undefined : p.rate < 1 ? Math.min(Math.round(p.rate * 100), 99) : Math.round(p.rate * 100)
  const left = p.current === undefined ? undefined : Math.round((goal.target - p.current) * 10) / 10
  const fmt = (n: number) => `${n}${p.unit}`
  return (
    <button
      type="button"
      className={`goal-card${compact ? ' compact' : ''}${pct !== undefined && pct >= 100 ? ' done' : ''}`}
      onClick={onEdit}
      title="押すと修正・削除できます"
    >
      <span className="goal-title">{goal.title}</span>
      {!compact && <span className="goal-label">目標進捗率</span>}
      <span className="goal-progress">
        <span className="goal-pct">{pct === undefined ? '—' : `${pct}%`}</span>
        <span className="dash-bar" aria-hidden="true">
          <span style={{ width: `${Math.min(pct ?? 0, 100)}%` }} />
        </span>
      </span>
      {compact ? (
        <small>
          {p.current === undefined ? '現在値なし' : `現在 ${fmt(p.current)}`} / 目標 {fmt(goal.target)}
          {goal.dueDate && `・期限 ${goal.dueDate.replace(/-/g, '/')}`}
        </small>
      ) : (
        <>
          <span className="goal-values">
            <span>
              現在 <b>{p.current === undefined ? 'なし' : fmt(p.current)}</b>
            </span>
            <span aria-hidden="true">→</span>
            <span>
              目標 <b>{fmt(goal.target)}</b>
            </span>
            {left !== undefined && (
              <span className="goal-left">
                {left > 0 ? `あと ${left}${p.unit === '%' ? 'ポイント' : p.unit}` : '✓ 達成'}
              </span>
            )}
          </span>
          <small>
            {goalMetricLabel(goal.metric)}
            {goal.dueDate && `・期限 ${goal.dueDate.replace(/-/g, '/')}`}
          </small>
        </>
      )}
    </button>
  )
}

function Tile({ label, ratio, detail, href }: { label: string; ratio: Ratio; detail: string; href?: string }) {
  const body = (
    <>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{ratio.rate === undefined ? '—' : `${Math.round(ratio.rate * 100)}%`}</span>
      {ratio.rate !== undefined && (
        <div className="stat-bar" aria-hidden="true">
          <div style={{ width: `${ratio.rate * 100}%` }} />
        </div>
      )}
      {(detail || !ratio.den) && <small>{ratio.den ? detail : 'データなし'}</small>}
    </>
  )
  return href ? (
    <a className="stat-card dash-tile dash-link" href={href} title="押すと研修画面を開きます">
      {body}
    </a>
  ) : (
    <div className="stat-card dash-tile">{body}</div>
  )
}
