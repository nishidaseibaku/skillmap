import { useMemo, useState } from 'react'
import {
  ALL_TAB,
  currentOrgs,
  orgLabel,
  orgLabels,
  parseSkillGrid,
  parseTsv,
  skillImportAssessments,
  teamTabs,
  trimGrid,
  unifyLevelMarks,
  type Dataset,
  type SkillImportChoices,
} from './calc'
import { registerSkillImport } from './data'
import { SkillImportGrid } from './SkillImportGrid'
import { Dialog, today } from './ui'

const PERSON_LABEL = { team: 'このチーム', other: '別のチーム', new: '新規' } as const

/**
 * Excel で作ったスキルマップを、コピーして貼り付けるだけでこのチームに取り込む。
 * スキル(作業工程・作業内容・基準・頻度・適正人数)、氏名、各マスのレベルを読む。
 * 貼り付けた表は罫線付きの表で出し、取り込む前にその場で直せる。
 */
export function SkillImportDialog({
  data,
  orgId,
  initialTabId,
  onClose,
  onSaved,
}: {
  data: Dataset
  orgId: string
  /** チーム画面で開いていたタブ(all のときは未選択) */
  initialTabId?: string
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const org = data.orgs.find((o) => o.id === orgId)
  // 貼り付けた表(行×列)。画面で直すとここが変わる
  const [grid, setGrid] = useState<string[][]>([])
  const [assessedOn, setAssessedOn] = useState(today())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [onlyErrors, setOnlyErrors] = useState(false)
  const tabs = teamTabs(data, orgId)
  const [tabId, setTabId] = useState(
    initialTabId && initialTabId !== ALL_TAB && tabs.some((t) => t.id === initialTabId) ? initialTabId : '',
  )
  const tabName = tabs.find((t) => t.id === tabId)?.name

  // 別のチームに同じ氏名の人がいるとき、兼務にするか別の人として登録するか
  const [choices, setChoices] = useState<SkillImportChoices>({})
  const plan = useMemo(() => parseSkillGrid(data, orgId, grid, choices), [data, orgId, grid, choices])
  const others = plan.people.filter((p) => p.status === 'other')
  const adds = useMemo(() => skillImportAssessments(data, plan), [data, plan])
  const newSkills = plan.rows.filter((r) => !r.existing).length
  const errorRows = plan.rows.filter((r) => r.problems.length > 0)
  const canSave = plan.rows.length > 0 && plan.errors.length === 0 && !!assessedOn && !saving

  /** at のマスから右下へ書き込む。表の右・下にはみ出す分は行・列を増やす */
  function writeCells(at: { r: number; c: number }, values: string[][]) {
    setGrid((cur) => {
      const width = Math.max(cur[0]?.length ?? 0, ...values.map((v) => at.c + v.length))
      const height = Math.max(cur.length, at.r + values.length)
      const next = Array.from({ length: height }, (_, r) =>
        Array.from({ length: width }, (_, c) => values[r - at.r]?.[c - at.c] ?? cur[r]?.[c] ?? ''),
      )
      return unifyLevelMarks(next)
    })
  }

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError(undefined)
    try {
      const r = await registerSkillImport(data, orgId, plan, assessedOn, tabId || null)
      onSaved(
        `Excel から取り込みました（スキル 新規 ${r.newSkills}件・更新 ${r.updatedSkills}件、評価 ${r.assessments}件` +
          (r.newPeople ? `、新しい人 ${r.newPeople}名` : '') +
          (r.joined ? `、兼務などでこのチームに加えた人 ${r.joined}名` : '') +
          '）',
      )
      onClose()
    } catch (err) {
      setError(`取り込めませんでした。入力内容はそのまま残っています。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  return (
    <Dialog title={`Excel から取り込む（${orgLabel(data, org)}）`} onClose={onClose} wide>
      <p className="hint">
        Excel のスキルマップを、<b>見出しの行（作業工程・作業(スキル)内容・作業(スキル)基準・頻度・適正人数…）と氏名の行から、最後のスキルの行まで</b>
        まとめて選んでコピーし、下の欄に貼り付けてください。結合したセルもそのまま貼り付けて大丈夫です。
      </p>
      {grid.length === 0 ? (
        <div className="field">
          <label htmlFor="import-text">貼り付け</label>
          <textarea
            id="import-text"
            rows={8}
            value=""
            onChange={(e) => setGrid(unifyLevelMarks(trimGrid(parseTsv(e.target.value))))}
            spellCheck={false}
            placeholder="ここに Excel からコピーした表を貼り付けます（Ctrl+V）"
            className="import-text"
          />
          <p className="hint">貼り付けると、Excel のような罫線付きの表になり、その場で直せます。</p>
        </div>
      ) : (
        <section className="import-preview" aria-labelledby="import-preview-title">
          <div className="import-grid-head">
            <h3 id="import-preview-title">
              取り込む内容：スキル {plan.rows.length}件（新規 {newSkills}・更新 {plan.rows.length - newSkills}）、氏名 {plan.people.length}名、評価 {adds.length}件
            </h3>
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => {
                setGrid([])
                setChoices({})
                setOnlyErrors(false)
              }}
            >
              表を消して貼り直す
            </button>
          </div>
          {errorRows.length > 0 && (
            <div className="import-error-summary" role="alert">
              <b>取り込めない行が {errorRows.length}行あります。</b>
              下の表の<span className="import-bad-sample">赤いマス</span>
              が原因です（左の「状態」に理由を出しています）。マスを押すと、その場で直せます。
              <label className="import-only-errors">
                <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />
                エラーの行だけ表示
              </label>
            </div>
          )}
          {plan.people.length > 0 && (
            <p className="import-people">
              {plan.people.map((p) => (
                <span key={p.name} className="import-person">
                  {p.name} <span className={`roster-tag import-${p.status}`}>{PERSON_LABEL[p.status]}</span>
                </span>
              ))}
            </p>
          )}
          {others.length > 0 && (
            <div className="import-same-name">
              <b>別のチームに、同じ氏名の人が登録されています。</b>同じ人（兼務）か、同姓同名の別の人かを確かめてください。
              <ul>
                {others.map((p) => (
                  <li key={p.name}>
                    <label>
                      <b>{p.name}</b>
                      <select
                        value={p.person?.id ?? 'new'}
                        onChange={(e) => setChoices((c) => ({ ...c, [p.name]: e.target.value }))}
                      >
                        {p.candidates.map((x) => {
                          const orgs = currentOrgs(data, x.id)
                          return (
                            <option key={x.id} value={x.id}>
                              {`同じ人：${orgs.length ? `${orgLabels(data, orgs)} と兼務にする` : 'このチームに入れる（今は所属なし）'}${x.empNo ? `（${x.empNo}）` : ''}`}
                            </option>
                          )
                        })}
                        <option value="new">同姓同名の別の人：新しく登録する</option>
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <SkillImportGrid grid={grid} plan={plan} onlyErrors={onlyErrors && errorRows.length > 0} onChange={writeCells} />
          <p className="hint">
            マスを押すと直せます（Enter で下、Tab で右へ。Esc で取り消し）。Excel の一部をコピーして、マスに貼り付けることもできます。
            評価の「0」「－」「空欄」は、OJT をしていないものとして「ー」にそろえています。灰色の列（習得人数など）はアプリが計算するので取り込みません。黄色のマスは、読めない頻度や氏名の無い列の値です（そのままでも取り込めますが、その値は入りません）。
          </p>
        </section>
      )}
      <div className="field">
        <label htmlFor="import-tab">入れるタブ</label>
        <select id="import-tab" value={tabId} onChange={(e) => setTabId(e.target.value)} style={{ width: 'auto' }}>
          <option value="">タブに入れない（all にだけ表示）</option>
          {tabs.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <p className="hint">
          {tabs.length === 0
            ? 'このチームにはまだタブがありません。先にチーム画面でタブを作ると、取り込んだスキルをタブに入れられます。'
            : tabName
              ? `取り込んだスキルは「${tabName}」タブに入り、all にも表示されます（まだどのタブにも入っていない既存のスキルも「${tabName}」へ入れます。別のタブに入っているスキルは動かしません）。`
              : 'all にだけ表示されます。あとからチーム画面でタブに入れることもできます。'}
        </p>
      </div>
      <div className="field">
        <label htmlFor="import-date">評価日</label>
        <input id="import-date" type="date" value={assessedOn} onChange={(e) => setAssessedOn(e.target.value)} style={{ width: 'auto' }} />
        <p className="hint">各マスのレベルは、この日付の評価として登録します（評価者は空欄、根拠は「Excel から取込」）。</p>
      </div>

      <p className="hint">
        すでにこのチームにある同じスキル（作業工程・内容・基準が同じ）は新しく作らず、頻度と適正人数を更新し、レベルが変わったマスだけ評価を追加します（評価の履歴は残ります）。
        「ー」のマスは評価なし（未評価）です。すでにアプリに評価がある人のマスが「ー」でも、その評価は消えません。コアスキルと CCP/O-PRP は取り込み後にチーム画面でチェックしてください。
      </p>
      {plan.warnings.map((w) => (
        <p key={w} className="warn-text">
          {w}
        </p>
      ))}
      {plan.errors.map((e) => (
        <p key={e} className="error-text">
          {e}
        </p>
      ))}
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose} disabled={saving}>
          キャンセル
        </button>
        <button type="button" className="btn primary" onClick={save} disabled={!canSave}>
          {saving ? '取り込み中…' : '取り込む'}
        </button>
      </div>
    </Dialog>
  )
}
