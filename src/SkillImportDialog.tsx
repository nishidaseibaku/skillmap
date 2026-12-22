import { useState } from 'react'
import { ALL_TAB, orgLabel, parseSkillImport, teamTabs, skillImportAssessments, type Dataset } from './calc'
import { registerSkillImport } from './data'
import { Dialog, today } from './ui'

const PERSON_LABEL = { team: 'このチーム', other: '別のチーム', new: '新規' } as const

/**
 * Excel で作ったスキルマップを、コピーして貼り付けるだけでこのチームに取り込む。
 * スキル(作業工程・作業内容・基準・頻度・適正人数)、氏名、各マスのレベルを読む。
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
  const [text, setText] = useState('')
  const [assessedOn, setAssessedOn] = useState(today())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [onlyErrors, setOnlyErrors] = useState(false)
  const tabs = teamTabs(data, orgId)
  const [tabId, setTabId] = useState(
    initialTabId && initialTabId !== ALL_TAB && tabs.some((t) => t.id === initialTabId) ? initialTabId : '',
  )
  const tabName = tabs.find((t) => t.id === tabId)?.name

  const plan = parseSkillImport(data, orgId, text)
  const adds = skillImportAssessments(data, plan)
  const newSkills = plan.rows.filter((r) => !r.existing).length
  const errorRows = plan.rows.filter((r) => r.problems.length > 0)
  // 表に出す行(エラーの行だけに絞れる)
  const shown = onlyErrors ? errorRows : plan.rows
  const canSave = plan.rows.length > 0 && plan.errors.length === 0 && !!assessedOn && !saving

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError(undefined)
    try {
      const r = await registerSkillImport(data, orgId, plan, assessedOn, tabId || null)
      onSaved(
        `Excel から取り込みました（スキル 新規 ${r.newSkills}件・更新 ${r.updatedSkills}件、評価 ${r.assessments}件` +
          (r.newPeople ? `、新しい人 ${r.newPeople}名` : '') +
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
      <div className="field">
        <label htmlFor="import-text">貼り付け</label>
        <textarea
          id="import-text"
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          placeholder="ここに Excel からコピーした表を貼り付けます（Ctrl+V）"
          className="import-text"
        />
      </div>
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

      {(plan.rows.length > 0 || plan.people.length > 0) && (
        <section className="import-preview" aria-labelledby="import-preview-title">
          {errorRows.length > 0 && (
            <div className="import-error-summary" role="alert">
              <b>取り込めない行が {errorRows.length}行あります。</b>
              下の表の<span className="import-bad-sample">赤い行・赤いマス</span>
              が原因です（左端の「状態」に理由を出しています）。Excel を直してから、もう一度貼り付けてください。
              <label className="import-only-errors">
                <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />
                エラーの行だけ表示
              </label>
            </div>
          )}
          <h3 id="import-preview-title">
            取り込む内容：スキル {plan.rows.length}件（新規 {newSkills}・更新 {plan.rows.length - newSkills}）、氏名 {plan.people.length}名、評価 {adds.length}件
          </h3>
          {plan.people.length > 0 && (
            <p className="import-people">
              {plan.people.map((p) => (
                <span key={p.name} className="import-person">
                  {p.name} <span className={`roster-tag import-${p.status}`}>{PERSON_LABEL[p.status]}</span>
                </span>
              ))}
            </p>
          )}
          <div className="table-wrap import-table-wrap">
            <table className="import-table">
              <thead>
                <tr>
                  <th scope="col">状態</th>
                  <th scope="col">作業工程</th>
                  <th scope="col">作業内容</th>
                  <th scope="col">基準</th>
                  <th scope="col">頻度</th>
                  <th scope="col">適正人数</th>
                  {plan.people.map((p) => (
                    <th key={p.name} scope="col" className="import-level">
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.line} className={r.problems.length ? 'import-error-row' : undefined}>
                    <td className="import-status">
                      {r.problems.length ? (
                        <span className="import-problem">{r.problems.join(' ／ ')}</span>
                      ) : (
                        <span className={`roster-tag ${r.existing ? 'import-team' : 'import-new'}`}>{r.existing ? '更新' : '新規'}</span>
                      )}
                    </td>
                    <td>
                      <small className="muted import-line">{r.line}行目</small>
                      {r.name || <span className="import-missing">（空欄）</span>}
                    </td>
                    <td>{r.workContent}</td>
                    <td className="import-criteria">{r.criteria}</td>
                    <td>{r.frequency ?? '—'}</td>
                    <td className={`num-col${r.badCount !== undefined ? ' import-bad' : ''}`}>{r.badCount ?? r.requiredCount}</td>
                    {plan.people.map((p, i) => {
                      const bad = r.badCells.get(i)
                      return (
                        <td
                          key={p.name}
                          className={`import-level${bad !== undefined ? ' import-bad' : ''}`}
                          title={bad !== undefined ? `「${bad}」はレベル（1〜4）ではありません` : undefined}
                        >
                          {bad ?? r.levels.get(i) ?? '－'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="hint">
        すでにこのチームにある同じスキル（作業工程・内容・基準が同じ）は新しく作らず、頻度と適正人数を更新し、レベルが変わったマスだけ評価を追加します（評価の履歴は残ります）。
        「－」と空欄のマスは何も登録しません。コアスキルと CCP/O-PRP は取り込み後にチーム画面でチェックしてください。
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
