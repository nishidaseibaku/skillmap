import { Fragment } from 'react'
import { dashboard, type Dataset, type Ratio, type TeamDashboardRow } from './calc'
import { teamHref } from './router'
import { today } from './ui'

/**
 * ダッシュボード。全チームの主な指標を1つの表で比べる。
 * 上段は全体の数字(全チームの合計)と、KGI/KPI の枠(今は枠だけで、目標値の登録は今後)。
 */
export function DashboardPage({ data }: { data: Dataset }) {
  const dash = dashboard(data, today())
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

      <section className="dash-overview" aria-labelledby="dash-total-title">
        <h2 id="dash-total-title" className="stats-group-title">
          全体（全チームの合計・在籍 {t.members}名）
        </h2>
        <div className="dash-tiles">
          <Tile label="一人前比率" ratio={t.ichininmae} detail={`一人前パートナー ${t.ichininmae.num} / ${t.ichininmae.den}名`} />
          <Tile label="コア習得率" ratio={t.core} detail={`充足 ${t.core.num} / コア ${t.core.den}`} />
          <Tile label="適正人数を満たす項目" ratio={t.items} detail={`${t.items.num} / ${t.items.den} 項目（習得 ${t.people.num} / 適正 ${t.people.den}人）`} />
          {t.trainings.map((tr) => (
            <Tile key={tr.name} label={`${tr.name} 受講率`} ratio={tr.ratio} detail={`修了 ${tr.ratio.num} / 対象 ${tr.ratio.den}名`} />
          ))}
        </div>
      </section>

      <section className="dash-kgi" aria-labelledby="dash-kgi-title">
        <h2 id="dash-kgi-title" className="stats-group-title">
          全体の進捗度（KGI／KPI）
        </h2>
        <div className="dash-kgi-grid">
          <div className="dash-placeholder">
            <span className="dash-placeholder-label">KGI</span>
            <span className="muted">未設定</span>
          </div>
          <div className="dash-placeholder">
            <span className="dash-placeholder-label">KPI</span>
            <span className="muted">未設定</span>
          </div>
        </div>
        <p className="hint">目標（KGI・KPI）の登録と進捗の計算は今後追加します。いまは枠だけです。</p>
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
                    <th key={n} scope="col" title="推奨受講時期に入っている人のうち修了した人の割合">
                      {n}
                      <small>受講率</small>
                    </th>
                  ))}
                  <th scope="col">KPI進捗度</th>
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
                      <TeamRow key={r.org.id} row={r} trainingNames={dash.trainingNames} />
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">
          一人前比率は研修画面の「パートナー区分」が一人前パートナーの人の割合です。コア習得率はチーム画面の「コアスキル充足率」と同じです。
          研修の受講率は、研修を管理で推奨受講時期を入れた研修について、推奨時期に入っている人のうち修了した人の割合です。
        </p>
      </section>
    </>
  )
}

function TeamRow({ row: r, trainingNames }: { row: TeamDashboardRow; trainingNames: string[] }) {
  return (
    <tr>
      <th scope="row" className="dash-team-col">
        <a href={teamHref(r.org.id)}>{r.org.name}</a>
      </th>
      <td className="num-col">{r.members}名</td>
      <td>
        <RateCell ratio={r.ichininmae} detail={`${r.ichininmae.num} / ${r.ichininmae.den}名`} />
      </td>
      <td>
        <RateCell ratio={r.core} detail={`${r.core.num} / ${r.core.den}`} empty="コアなし" />
      </td>
      <td>
        <RateCell ratio={r.items} detail={`${r.items.num} / ${r.items.den} 項目`} empty="項目なし" />
        {r.people.den > 0 && (
          <small className="dash-sub">
            習得 {r.people.num} / 適正 {r.people.den}人
          </small>
        )}
      </td>
      {trainingNames.map((n) => {
        const tr = r.trainings.find((x) => x.name === n)
        return (
          <td key={n}>
            <RateCell ratio={tr?.ratio ?? { num: 0, den: 0 }} detail={tr ? `${tr.ratio.num} / ${tr.ratio.den}名` : ''} empty="対象者なし" />
          </td>
        )
      })}
      <td>
        <span className="dash-kpi-slot">未設定</span>
      </td>
    </tr>
  )
}

/** 割合を数字と細い棒で出す。分母が 0 なら empty の文言 */
function RateCell({ ratio, detail, empty = '—' }: { ratio: Ratio; detail: string; empty?: string }) {
  if (ratio.rate === undefined) return <span className="muted dash-empty">{empty}</span>
  const pct = Math.round(ratio.rate * 100)
  return (
    <div className="dash-rate">
      <span className="dash-rate-value">{pct}%</span>
      <span className="dash-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      <small>{detail}</small>
    </div>
  )
}

function Tile({ label, ratio, detail }: { label: string; ratio: Ratio; detail: string }) {
  return (
    <div className="stat-card dash-tile">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{ratio.rate === undefined ? '—' : `${Math.round(ratio.rate * 100)}%`}</span>
      {ratio.rate !== undefined && (
        <div className="stat-bar" aria-hidden="true">
          <div style={{ width: `${ratio.rate * 100}%` }} />
        </div>
      )}
      <small>{ratio.den ? detail : 'データなし'}</small>
    </div>
  )
}
