import { useState } from 'react'
import { parseStructure, type Dataset } from './calc'
import { registerStructure } from './data'
import { Dialog } from './ui'

/** 最初に入っている例(この会社の部門・チーム構成) */
const TEMPLATE = `醸造部門
　製造チーム
　営業チーム
飼料部門
　製造チーム
　営業チーム
食品部門
　食品(グラ等)チーム
　押麦チーム
　営業チーム
　事務チーム
　企画開発チーム
　＆AttA
管理部門
　システムチーム
　メンテチーム
　経理チーム
　品質管理チーム
　営業倉庫チーム
　総務・人事
　生産管理チーム
　人財開発チーム
`

/**
 * 部門とチームをまとめて登録する。1行1件で、字下げなしの行が部門、字下げした行がその部門のチーム。
 * すでにあるものは飛ばすので、何度登録しても重複しない。
 */
export function StructureDialog({
  data,
  onClose,
  onSaved,
}: {
  data: Dataset
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [text, setText] = useState(TEMPLATE)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()

  const plan = parseStructure(text)
  const teamCount = plan.departments.reduce((n, d) => n + d.teams.length, 0)
  const canSave = plan.departments.length > 0 && plan.errors.length === 0 && !saving

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError(undefined)
    try {
      const r = await registerStructure(data, plan.departments)
      onSaved(
        `部門 ${r.newDepartments}件・チーム ${r.newTeams}件を登録しました` +
          (r.movedTeams ? `。部門なしだった同名チーム ${r.movedTeams}件はその部門へ入れました` : '') +
          (r.skipped ? `。すでにある ${r.skipped}件は飛ばしました` : ''),
      )
      onClose()
    } catch (err) {
      setError(`登録できませんでした。入力内容はそのまま残っています。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  return (
    <Dialog title="部門・チームをまとめて登録" onClose={onClose} wide>
      <p className="hint">
        1行に1つずつ書きます。<b>字下げなしの行が部門</b>、<b>先頭に空白（全角・半角）を入れた行がその部門のチーム</b>です。
        すでにある部門・チームは飛ばすので、足りない分だけ登録されます。
      </p>
      <div className="structure-grid">
        <div className="field">
          <label htmlFor="structure-text">入力</label>
          <textarea
            id="structure-text"
            rows={18}
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
          />
        </div>
        <div className="field">
          <span className="field-label" id="structure-preview">
            登録される内容（部門 {plan.departments.length}・チーム {teamCount}）
          </span>
          <ul className="structure-preview" aria-labelledby="structure-preview">
            {plan.departments.map((d) => (
              <li key={d.name}>
                <b>{d.name}</b>
                {d.teams.length > 0 ? (
                  <ul>
                    {d.teams.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                ) : (
                  <small className="muted">（チームなし）</small>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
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
          {saving ? '登録中…' : 'まとめて登録'}
        </button>
      </div>
    </Dialog>
  )
}
