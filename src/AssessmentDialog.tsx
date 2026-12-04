import { useMemo, useState, type FormEvent } from 'react'
import { criteriaAt, currentAssessment, currentAssignment, isStaleCriteria, skillAssessors, type Dataset } from './calc'
import { addAssessment, touchOrgs } from './data'
import { Dialog, LevelBadge, today } from './ui'
import { LEVELS, type Level } from './types'


export function AssessmentDialog({
  data,
  personId,
  skillId,
  onClose,
  onSaved,
}: {
  data: Dataset
  personId: string
  skillId: string
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const person = data.persons.find((p) => p.id === personId)!
  const skill = data.skills.find((s) => s.id === skillId)!
  const current = currentAssessment(data.assessments, personId, skillId)

  const [level, setLevel] = useState<Level | undefined>(current?.level)
  /** 今の評価を取り消して未評価に戻す(選んでいたレベルをもう一度押して外した) */
  const clearing = level === undefined && !!current
  const [assessedOn, setAssessedOn] = useState(today())
  // 評価者は、そのスキルがレベル4(指導可)の人から選ぶ。4の人がいないときだけ自由記入
  const assessors = useMemo(() => skillAssessors(data, skillId, personId), [data, skillId, personId])
  const [noAssessor, setNoAssessor] = useState(assessors.length === 0)
  // 評価者は毎回空欄から選ぶ(前回の評価者は引き継がない)
  const [assessor, setAssessor] = useState('')
  const switchNoAssessor = (on: boolean) => {
    setNoAssessor(on)
    setAssessor('')
  }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [touched, setTouched] = useState(false)

  const history = useMemo(
    () =>
      data.assessments
        .filter((a) => a.personId === personId && a.skillId === skillId)
        .sort((a, b) => b.assessedOn.localeCompare(a.assessedOn) || b.createdAt - a.createdAt),
    [data.assessments, personId, skillId],
  )

  const problems = {
    // 今の評価があるときは、レベルを外して保存すると「取り消し」(未評価に戻す)
    level: level === undefined && !current ? 'レベルを選んでください' : '',
    date: assessedOn ? '' : '評価日を入力してください',
    assessor:
      assessor.trim() || clearing ? '' : noAssessor ? '評価者を入力してください' : '評価者を選んでください',
  }
  const invalid = Object.values(problems).some(Boolean)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (invalid || (level === undefined && !clearing) || saving) return
    setSaving(true)
    setError(undefined)
    try {
      await addAssessment({
        personId,
        skillId,
        level: level ?? null,
        assessedOn,
        assessor: assessor.trim(),
        basis: '', // 根拠の記入はしない運用(項目は過去の記録との互換のため残す)
        skillVersion: skill.version ?? 1,
      })
      // 評価はその人の現所属チームのマトリクスに出るので、そのチームの更新日を更新する
      await touchOrgs([currentAssignment(data.assignments, personId)?.orgId])
      onSaved(
        clearing
          ? `${person.name} さんの「${skill.name}」の評価を取り消しました（未評価に戻しました）`
          : `${person.name} さんの「${skill.name}」を評価として保存しました`,
      )
      onClose()
    } catch (err) {
      // 入力内容は保持したまま、再試行できるようにする
      setError(`保存できませんでした。入力内容はそのまま残っています。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  return (
    <Dialog title="スキル評価を登録" onClose={onClose} wide>
      <form onSubmit={submit} noValidate>
        <p className="dialog-sub">
          <b>{person.name}</b> さん ／ <b>{skill.name}</b>
        </p>

        <p className="now">
          現在の評価:{' '}
          {current ? (
            <>
              <LevelBadge level={current.level} /> <span className="muted">{current.assessedOn} / {current.assessor}</span>
            </>
          ) : (
            <span className="unrated">未評価</span>
          )}
        </p>

        <fieldset className="field">
          <legend>レベル</legend>
          <div className="level-choices">
            {LEVELS.map((l) => (
              <label key={l.level} className={level === l.level ? 'choice selected' : 'choice'}>
                <input
                  type="radio"
                  name="level"
                  value={l.level}
                  checked={level === l.level}
                  onChange={() => setLevel(l.level)}
                  // 選んでいるレベルをもう一度押すと選択を外す(未評価に戻す)
                  onClick={() => {
                    if (level === l.level) setLevel(undefined)
                  }}
                />
                <LevelBadge level={l.level} compact />
                <span className="choice-text">
                  <b>{l.short}</b>
                  <small>{l.description}</small>
                </span>
              </label>
            ))}
          </div>
          <p className="muted hint">選んでいるレベルをもう一度押すと、選択を外せます。</p>
          {clearing && (
            <p className="note-box" role="status">
              レベルを選んでいません。このまま保存すると、今の評価を取り消して「未評価（ー）」に戻します。
            </p>
          )}
          {touched && problems.level && <p className="error-text">{problems.level}</p>}
        </fieldset>

        <div className="field-row">
          <div className="field">
            <label htmlFor="assessedOn">評価日</label>
            <input id="assessedOn" type="date" value={assessedOn} onChange={(e) => setAssessedOn(e.target.value)} />
            {touched && problems.date && <p className="error-text">{problems.date}</p>}
          </div>
          <div className="field">
            <label htmlFor="assessor">評価者</label>
            {noAssessor ? (
              <input
                id="assessor"
                value={assessor}
                onChange={(e) => setAssessor(e.target.value)}
                placeholder="例: 山田 太郎"
                autoComplete="off"
              />
            ) : (
              <select id="assessor" value={assessor} onChange={(e) => setAssessor(e.target.value)}>
                <option value="">評価者を選択…（同じチームのレベル4の人）</option>
                {assessors.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <label className="check-inline">
              <input type="checkbox" checked={noAssessor} onChange={(e) => switchNoAssessor(e.target.checked)} />
              レベル4の評価者がいない（自由記入）
            </label>
            {!noAssessor && (
              <small className="muted">同じチームで、このスキルがレベル4（指導可）の人だけ選べます</small>
            )}
            {noAssessor && assessors.length === 0 && (
              <small className="muted">同じチームに、このスキルがレベル4（指導可）の人がいません</small>
            )}
            {touched && problems.assessor && <p className="error-text">{problems.assessor}</p>}
          </div>
        </div>

        {history.length > 0 && (
          <details className="history">
            <summary>この人・このスキルの評価履歴（{history.length}件）</summary>
            <ul>
              {history.map((h) => (
                <li key={h.id}>
                  {h.level === null ? <span className="tag">取り消し</span> : <LevelBadge level={h.level} compact />}{' '}
                  <span className="tag">基準 v{h.skillVersion ?? 1}</span>
                  {isStaleCriteria(data, h) && <span className="tag tag-draft">旧基準</span>}{' '}
                  <span className="muted">
                    {h.assessedOn} / {h.assessor}
                  </span>
                  {isStaleCriteria(data, h) && <div className="basis">当時の基準: {criteriaAt(data, h)}</div>}
                  {h.basis && <div className="basis">{h.basis}</div>}
                </li>
              ))}
            </ul>
          </details>
        )}

        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            キャンセル
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? '保存中…' : error ? '再試行して保存' : clearing ? '評価を取り消して保存' : '保存'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
