import { Fragment, useState } from 'react'
import {
  daysUntil,
  orgLabel,
  orgsByDepartment,
  expiryState,
  trainingCellAlert,
  trainingSummary,
  type TrainingSummary,
  licenseRows,
  licensesByName,
  licensesByPerson,
  trainingMatrix,
  trainingStatus,
  type Dataset,
  type LicenseHolders,
  type OrgFilter,
  type PersonLicensesRow,
  type TrainingColumn,
} from './calc'
import { TrainingStatusMark } from './TrainingStatusMark'
import type { Org, Person, PersonLicense, Training } from './types'
import { personHref } from './router'
import { setYearsOfService } from './data'
import { today } from './ui'

// 研修・資格を全員分まとめて見る画面。登録・修正もここからできる(研修の取り消しは各人の人財画面で行う)。

/** 現所属で絞り込むセレクト */
function OrgFilterSelect({
  data,
  value,
  onChange,
}: {
  data: Dataset
  value: OrgFilter
  onChange: (v: OrgFilter) => void
}) {
  // 部門ごとにまとめて選べるようにする(同じ名前のチームが部門ごとにあるため)
  return (
    <label className="filter">
      <span>所属</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="all">すべて</option>
        {orgsByDepartment(data).map((g) => (
          <optgroup key={g.department?.id ?? 'none'} label={g.department?.name ?? '部門なし'}>
            {g.orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </optgroup>
        ))}
        <option value="none">未所属</option>
      </select>
    </label>
  )
}

type LicenseView = 'person' | 'license'

export function LicensesPage({
  data,
  onAddLicense,
  onEditLicense,
  onManageLicenseTypes,
}: {
  data: Dataset
  onAddLicense: (personId: string) => void
  /** 修正ダイアログ(取り消しもそこから行う) */
  onEditLicense: (personId: string, licenseId: string) => void
  onManageLicenseTypes: () => void
}) {
  const [filter, setFilter] = useState<OrgFilter>('all')
  const [view, setView] = useState<LicenseView>('person')
  const [query, setQuery] = useState('')
  const todayIso = today()
  const q = query.trim()
  const all = licenseRows(data, filter, todayIso)
  const expired = all.filter((r) => expiryState(r.record.expiresOn, todayIso) === 'expired').length
  const soon = all.filter((r) => expiryState(r.record.expiresOn, todayIso) === 'soon').length
  const personHit = (p: { name: string; empNo: string }) => p.name.includes(q) || p.empNo.includes(q)

  return (
    <>
      <header className="page-head list-head">
        <div>
          <h1>資格</h1>
          <p className="muted">資格のタグを押すと修正・取り消し、「＋ 登録」でその社員の資格を登録できます。</p>
        </div>
        <div className="filters">
          <label className="filter">
            <span>資格名・氏名</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <OrgFilterSelect data={data} value={filter} onChange={setFilter} />
          <button type="button" className="btn" onClick={onManageLicenseTypes}>
            資格を管理
          </button>
        </div>
      </header>

      <div className="cards">
        <div className={expired > 0 ? 'card card-alert' : 'card'}>
          <span className="card-num">{expired}</span>
          <span className="card-label">期限切れ</span>
          <small>有効期限を過ぎている</small>
        </div>
        <div className={soon > 0 ? 'card card-warn' : 'card'}>
          <span className="card-num">{soon}</span>
          <span className="card-label">まもなく期限</span>
          <small>60日以内に期限が切れる</small>
        </div>
      </div>

      <div className="view-toggle" role="group" aria-label="表示の切り替え">
        <button type="button" aria-pressed={view === 'person'} onClick={() => setView('person')}>
          社員ごと
        </button>
        <button type="button" aria-pressed={view === 'license'} onClick={() => setView('license')}>
          資格ごと
        </button>
      </div>

      {view === 'person' ? (
        <ByPerson
          data={data}
          groups={licensesByPerson(data, filter, todayIso)
            .map((g) => ({
              ...g,
              // 氏名・社員番号に当たればその人の資格をすべて、当たらなければ資格名に当たるものだけ出す
              // 件数は検索で絞る前の保有数を出す
              rows: g.rows
                .map((r) => ({
                  ...r,
                  total: r.licenses.length,
                  licenses: !q || personHit(r.person) ? r.licenses : r.licenses.filter((l) => l.name.includes(q)),
                }))
                .filter((r) => !q || r.licenses.length > 0 || personHit(r.person)),
            }))
            .filter((g) => g.rows.length > 0)}
          todayIso={todayIso}
          onAdd={onAddLicense}
          onEdit={onEditLicense}
        />
      ) : (
        <ByLicense
          data={data}
          items={licensesByName(data, filter, todayIso)
            .map((item) =>
              !q || item.name.includes(q) ? item : { ...item, holders: item.holders.filter((h) => personHit(h.person)) },
            )
            .filter((item) => item.holders.length > 0)}
          todayIso={todayIso}
          onEdit={onEditLicense}
        />
      )}
    </>
  )
}

/** 案A: 社員ごとに保有資格をタグで並べる。所属ごとにまとめる */
function ByPerson({
  data,
  groups,
  todayIso,
  onAdd,
  onEdit,
}: {
  data: Dataset
  /** rows は検索で資格を絞ったもの。total は絞る前の保有数 */
  groups: { org?: Org; rows: (PersonLicensesRow & { total: number })[] }[]
  todayIso: string
  onAdd: (personId: string) => void
  onEdit: (personId: string, licenseId: string) => void
}) {
  if (groups.length === 0) return <p className="empty">該当する社員はいません。</p>
  return (
    <div className="table-wrap">
      <table className="list license-table">
        <thead>
          <tr>
            <th scope="col" className="lic-name-col">
              氏名
            </th>
            <th scope="col">保有資格・免許（期限が近いものから）</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g, gi) => (
            <Fragment key={g.org?.id ?? 'none'}>
              {gi > 0 && (
                <tr className="group-gap" aria-hidden="true">
                  <td colSpan={2} />
                </tr>
              )}
              <tr className="group-head">
                <th scope="colgroup" colSpan={2}>
                  {orgLabel(data, g.org)}　<small>{g.rows.length}名</small>
                </th>
              </tr>
              {g.rows.map(({ person, licenses, total }) => (
                <tr key={person.id}>
                  <th scope="row" className="lic-name-col">
                    <a href={personHref(person.id)}>{person.name}</a>
                    <small className="lic-sub">
                      {person.empNo}・{total}件
                    </small>
                  </th>
                  <td>
                    <ul className="chips">
                      {licenses.map((l) => (
                        <li key={l.id}>
                          <button
                            type="button"
                            className="chip-btn"
                            aria-label={`${person.name}の${l.name}を修正`}
                            onClick={() => onEdit(person.id, l.id)}
                          >
                            <LicenseChip label={l.name} license={l} todayIso={todayIso} />
                          </button>
                        </li>
                      ))}
                      <li>
                        <button
                          type="button"
                          className="chip-add"
                          aria-label={`${person.name}の資格・免許を登録`}
                          onClick={() => onAdd(person.id)}
                        >
                          ＋ 登録
                        </button>
                      </li>
                    </ul>
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 案B: 資格ごとに保有者を並べる */
function ByLicense({
  data,
  items,
  todayIso,
  onEdit,
}: {
  data: Dataset
  items: LicenseHolders[]
  todayIso: string
  onEdit: (personId: string, licenseId: string) => void
}) {
  if (items.length === 0) return <p className="empty">該当する資格・免許はありません。</p>
  return (
    <div className="license-cards">
      {items.map((item) => (
        <section key={item.name} className="license-card" aria-label={item.name}>
          <h2>
            {item.name} <small>{item.holders.length}名</small>
          </h2>
          <ul className="chips">
            {item.holders.map(({ record, person, org }) => (
              <li key={record.id}>
                <button
                  type="button"
                  className="chip-btn"
                  aria-label={`${person.name}の${item.name}を修正`}
                  onClick={() => onEdit(person.id, record.id)}
                >
                  <LicenseChip label={person.name} license={record} todayIso={todayIso} org={org ? orgLabel(data, org) : undefined} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** 資格のタグ。期限切れは赤、まもなく期限は黄。色だけに頼らず期限の状態を文字でも出す */
function LicenseChip({
  label,
  license: l,
  todayIso,
  org,
}: {
  label: string
  license: PersonLicense
  todayIso: string
  org?: string
}) {
  const state = expiryState(l.expiresOn, todayIso)
  const detail =
    state === 'expired'
      ? `期限切れ ${l.expiresOn}`
      : state === 'soon'
        ? `あと${daysUntil(l.expiresOn!, todayIso)}日（${l.expiresOn}）`
        : state === 'ok'
          ? `〜${l.expiresOn}`
          : '期限なし'
  return (
    <span className={`chip chip-${state}`} title={`${l.name}　取得日 ${l.acquiredOn}${org ? `　${org}` : ''}`}>
      {state === 'expired' && <span aria-hidden="true">! </span>}
      {label}
      <small>{detail}</small>
    </span>
  )
}

export function TrainingsPage({
  data,
  onOpenCell,
  onManageCourses,
  onToast,
}: {
  data: Dataset
  /** セルを押したとき。記録があればその記録の修正、無ければその研修の新規登録を開く */
  onOpenCell: (personId: string, column: TrainingColumn, existing: Training | undefined) => void
  onManageCourses: () => void
  onToast: (message: string) => void
}) {
  const [filter, setFilter] = useState<OrgFilter>('all')
  const [query, setQuery] = useState('')
  const todayIso = today()
  const matrix = trainingMatrix(data, filter)
  const q = query.trim()
  // 氏名・社員番号で絞り込む(列は所属の絞り込みで決まり、検索では変えない)
  const groups = matrix.groups
    .map((g) => ({
      ...g,
      rows: q ? g.rows.filter((r) => r.person.name.includes(q) || r.person.empNo.includes(q)) : g.rows,
    }))
    .filter((g) => g.rows.length > 0)
  const allRows = groups.flatMap((g) => g.rows)
  const colCount = matrix.columns.length + 2

  return (
    <>
      <header className="page-head list-head">
        <div>
          <h1>研修</h1>
          <p className="muted">マス目を押すと、その社員の受講を登録・修正できます。受講状況は期間から自動で判定します。</p>
        </div>
        <div className="filters">
          <label className="filter">
            <span>氏名・社員番号</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <OrgFilterSelect data={data} value={filter} onChange={setFilter} />
          <button type="button" className="btn" onClick={onManageCourses}>
            研修を管理
          </button>
        </div>
      </header>

      <TrainingSummaryTable summary={trainingSummary(data, matrix, todayIso)} />

      <p className="legend" aria-label="凡例">
        <TrainingStatusMark status="修了" /> <TrainingStatusMark status="受講中" />{' '}
        <TrainingStatusMark status="受講予定" /> <TrainingStatusMark status="未受講" />
        <span className="legend-swatch tm-due">推奨受講時期</span>
        <span className="legend-swatch tm-overdue">推奨時期を過ぎて未受講</span>
      </p>

      {matrix.columns.length === 0 ? (
        <div className="empty">
          研修がまだ登録されていません。「研修を管理」から研修名を追加すると、ここに列として並びます。
        </div>
      ) : allRows.length === 0 ? (
        <p className="empty">該当する社員はいません。</p>
      ) : (
        <div className="table-wrap training-matrix">
          <table className="matrix">
            <thead>
              <tr>
                <th scope="col" className="sticky-col tm-name">
                  氏名
                </th>
                <th scope="col" className="tm-years-col">
                  勤続年数
                </th>
                {matrix.columns.map((col) => {
                  const done = allRows.filter((r) => {
                    const t = r.cells.get(col.name)
                    return t !== undefined && trainingStatus(t, todayIso) === '修了'
                  }).length
                  return (
                    <th key={col.name} scope="col" className="tm-col">
                      <span className="tm-col-name">{col.name}</span>
                      <small>
                        {col.course ? `修了 ${done} / ${allRows.length}` : '削除済みの研修'}
                      </small>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {groups.map((g, gi) => (
                <Fragment key={g.org?.id ?? 'none'}>
                  {gi > 0 && (
                    <tr className="group-gap" aria-hidden="true">
                      <td colSpan={colCount} />
                    </tr>
                  )}
                  <tr className="group-head">
                    <th scope="colgroup" colSpan={colCount}>
                      <span className="sticky-label">
                        {orgLabel(data, g.org)}　<small>{g.rows.length}名</small>
                      </span>
                    </th>
                  </tr>
                  {g.rows.map(({ person, cells }) => (
                    <tr key={person.id}>
                      <th scope="row" className="sticky-col tm-name">
                        <a href={personHref(person.id)}>{person.name}</a>
                      </th>
                      <td className="tm-years">
                        {/* 保存値が変わったら(読み込み完了・他の画面での更新)入力欄を作り直して最新を表示する */}
                        <YearsOfServiceInput key={`${person.id}:${person.yearsOfService ?? ""}`} person={person} onToast={onToast} />
                      </td>
                      {matrix.columns.map((col) => {
                        const t = cells.get(col.name)
                        // 削除済みの研修で記録が無いマスは、新規登録できないので押せない
                        if (!t && !col.course) {
                          return (
                            <td key={col.name} className="tm-cell">
                              <span className="tm-none" aria-label="未受講">
                                —
                              </span>
                            </td>
                          )
                        }
                        const status = t ? trainingStatus(t, todayIso) : '未受講'
                        // 推奨受講時期の中で未修了 → 薄い黄、推奨時期を過ぎても未受講 → 薄い赤
                        const alert = trainingCellAlert(col.course, person.yearsOfService, status)
                        return (
                          <td
                            key={col.name}
                            className={`tm-cell${alert ? ` tm-${alert}` : ''}`}
                            title={
                              alert === 'due'
                                ? '推奨受講時期です'
                                : alert === 'overdue'
                                  ? '推奨受講時期を過ぎていますが、まだ受講していません'
                                  : undefined
                            }
                          >
                            <button
                              type="button"
                              className={`cell-btn${t ? '' : ' empty-cell'}`}
                              aria-label={`${person.name} ${col.name}: ${status}。${t ? '期間を修正' : '受講を登録'}`}
                              onClick={() => onOpenCell(person.id, col, t)}
                            >
                              {t ? (
                                <TrainingStatusMark status={status} />
                              ) : (
                                <span className="tm-none" aria-hidden="true">
                                  —
                                </span>
                              )}
                              {t ? (
                                <small className="tm-date">{formatPeriod(t)}</small>
                              ) : (
                                <small className="tm-add" aria-hidden="true">
                                  ＋ 登録
                                </small>
                              )}
                            </button>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

/** 推奨受講時期のある研修(SA・SC・SGA など)の進捗表 */
function TrainingSummaryTable({ summary }: { summary: TrainingSummary }) {
  if (summary.columns.length === 0) return null
  const cols = [...summary.columns, summary.total]
  const monthLabel = (ym: string) => `${Number(ym.slice(5))}月受講予定者`
  const pct = (r?: number) => (r === undefined ? '—' : `${Math.round(r * 100)}%`)
  return (
    <section className="training-summary" aria-labelledby="ts-title">
      <h2 id="ts-title">推奨研修の進捗</h2>
      <div className="table-wrap">
        <table className="list summary-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">項目</span>
              </th>
              {cols.map((c) => (
                <th key={c.name} scope="col" className={c === summary.total ? 'total-col' : undefined}>
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summary.months.map((ym, i) => (
              <tr key={ym}>
                <th scope="row">{monthLabel(ym)}</th>
                {cols.map((c) => (
                  <td key={c.name} className={c === summary.total ? 'total-col' : undefined}>
                    {c.monthly[i]}名
                  </td>
                ))}
              </tr>
            ))}
            <tr className="summary-sep">
              <th scope="row" title="勤続年数が推奨受講時期に入っている人">
                今期受講対象者
              </th>
              {cols.map((c) => (
                <td key={c.name} className={c === summary.total ? 'total-col' : undefined}>
                  {c.target}名
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" title="対象者のうち修了している人">
                今期受講済
              </th>
              {cols.map((c) => (
                <td key={c.name} className={c === summary.total ? 'total-col' : undefined}>
                  {c.done}名
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">進捗率</th>
              {cols.map((c) => (
                <td key={c.name} className={c === summary.total ? 'total-col' : undefined}>
                  <b>{pct(c.rate)}</b>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint">
        研修を管理で推奨受講時期を設定した研修を集計します。対象者は勤続年数が推奨受講時期に入っている人、受講済はそのうち修了している人です。所属の絞り込みに合わせて数えます。
      </p>
    </section>
  )
}

/** 勤続年数の手入力。入力欄を離れるか Enter で保存する(空欄は未入力) */
function YearsOfServiceInput({ person, onToast }: { person: Person; onToast: (message: string) => void }) {
  const saved = person.yearsOfService ?? null
  const [text, setText] = useState(saved === null ? '' : String(saved))
  const [busy, setBusy] = useState(false)
  async function commit() {
    const t = text.trim()
    const n = Number(t)
    const value = t === '' ? null : n
    if (value !== null && (!Number.isInteger(n) || n < 1 || n > 70)) {
      onToast('勤続年数は 1〜70 の整数（入社◯年目）で入力してください')
      setText(saved === null ? '' : String(saved))
      return
    }
    if (value === saved) return
    setBusy(true)
    try {
      await setYearsOfService(person.id, value)
      onToast(value === null ? `${person.name} さんの勤続年数を消しました` : `${person.name} さんの勤続年数を ${value}年目にしました`)
    } catch (err) {
      onToast(`勤続年数を保存できませんでした。もう一度お試しください。(${(err as Error).message})`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="years-input">
      <input
        type="number"
        min={1}
        max={70}
        step={1}
        value={text}
        disabled={busy}
        aria-label={`${person.name}の勤続年数`}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      年目
    </span>
  )
}

/** 期間の表示。同じ年なら終了日の年を省く(例: 2026-04-01〜09-30) */
function formatPeriod(t: Training): string {
  if (!t.endDate || t.endDate === t.attendedOn) return t.attendedOn
  const end = t.endDate.slice(0, 4) === t.attendedOn.slice(0, 4) ? t.endDate.slice(5) : t.endDate
  return `${t.attendedOn}〜${end}`
}
