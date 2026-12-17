import { useState } from 'react'
import { orgLabel, parseRoster, sortedOrgs, type Dataset, type RosterEntry } from './calc'
import type { Org } from './types'
import { registerRoster } from './data'
import { Dialog, today } from './ui'

const ACTION_LABEL: Record<RosterEntry['action'], string> = {
  new: '新規',
  move: '移動',
  same: '変更なし',
}

/**
 * 名簿をまとめて登録する。1行に「チーム名」と「氏名」を書くと、各チームに分けて登録する。
 * すでにいる人(社員番号か、無ければ氏名が同じ在籍者)は新しく作らず、書いたチームへ移す。
 */
export function RosterDialog({
  data,
  onClose,
  onSaved,
}: {
  data: Dataset
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [text, setText] = useState('')
  const [date, setDate] = useState(today())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()

  const plan = parseRoster(data, text)
  const changes = plan.entries.filter((e) => e.action !== 'same')
  const canSave = changes.length > 0 && plan.errors.length === 0 && !!date && !saving

  // 確認用: チームごとにまとめる(チームの並び順)
  const byOrg = new Map<string, RosterEntry[]>()
  for (const e of plan.entries) byOrg.set(e.org.id, [...(byOrg.get(e.org.id) ?? []), e])
  const groups: { org: Org; entries: RosterEntry[] }[] = sortedOrgs(data)
    .filter((o) => byOrg.has(o.id))
    .map((o) => ({ org: o, entries: byOrg.get(o.id)! }))
  const count = (a: RosterEntry['action']) => plan.entries.filter((e) => e.action === a).length

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError(undefined)
    try {
      const r = await registerRoster(data, plan.entries, date)
      onSaved(
        `名簿を登録しました（新規 ${r.added}名・移動 ${r.moved}名` + (r.same ? `・変更なし ${r.same}名` : '') + '）',
      )
      onClose()
    } catch (err) {
      setError(`登録できませんでした。入力内容はそのまま残っています。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  return (
    <Dialog title="名簿をまとめて登録" onClose={onClose} wide>
      <p className="hint">
        1行に1人ずつ、<b>チーム名</b>と<b>氏名</b>をタブかカンマで区切って書きます（Excel の2列をコピーして貼り付けられます）。
        3列目に社員番号を書くこともできます。同じ名前のチームが複数の部門にあるときは「部門名/チーム名」と書いてください。
      </p>
      <div className="structure-grid">
        <div className="field">
          <label htmlFor="roster-text">入力</label>
          <textarea
            id="roster-text"
            rows={16}
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            placeholder={'例）\n製造チーム\t佐藤 一郎\n製造チーム\t鈴木 花子\n品質管理チーム\t田中 次郎'}
          />
          <div className="field roster-date">
            <label htmlFor="roster-date">配属日</label>
            <input id="roster-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ width: 'auto' }} />
          </div>
        </div>
        <div className="field">
          <span className="field-label" id="roster-preview">
            登録される内容（新規 {count('new')}名・移動 {count('move')}名・変更なし {count('same')}名）
          </span>
          {groups.length === 0 ? (
            <p className="structure-preview muted">左に入力すると、ここにチームごとに分けて表示します。</p>
          ) : (
            <ul className="structure-preview" aria-labelledby="roster-preview">
              {groups.map((g) => (
                <li key={g.org.id}>
                  <b>{orgLabel(data, g.org)}</b>（{g.entries.length}名）
                  <ul>
                    {g.entries.map((e) => (
                      <li key={e.line}>
                        {e.name}
                        {e.empNo && <small className="muted">（{e.empNo}）</small>}{' '}
                        <span className={`roster-tag roster-${e.action}`}>{ACTION_LABEL[e.action]}</span>
                        {e.action === 'move' && <small className="muted"> {orgLabel(data, e.fromOrg)} から</small>}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p className="hint">
        すでに登録されている人（社員番号、無ければ氏名が同じ在籍者）は新しく作らず、書いたチームへ移します（前のチームは配属日で終了）。
        社員番号や雇用区分は、あとから各人のページの「編集」で入れられます。
      </p>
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
