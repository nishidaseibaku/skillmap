import { useState, type FormEvent } from 'react'
import { type Dataset } from './calc'
import { addOrg } from './data'
import { Dialog } from './ui'

/** 左メニューから開くチーム追加ダイアログ。部門を選んで1チーム追加し、そのチームの画面を開く */
export function AddOrgDialog({
  data,
  initialDepartmentId,
  onClose,
  onSaved,
  onCreated,
}: {
  data: Dataset
  initialDepartmentId?: string
  onClose: () => void
  onSaved: (message: string) => void
  onCreated: (orgId: string) => void
}) {
  const departments = data.departments.filter((d) => d.isActive).sort((a, b) => a.order - b.order)
  const [departmentId, setDepartmentId] = useState(initialDepartmentId ?? departments[0]?.id ?? '')
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [touched, setTouched] = useState(false)

  const n = name.trim().replace(/\s+/g, ' ')
  const deptName = departments.find((d) => d.id === departmentId)?.name
  // 同じ名前のチームは部門が違えば作れる(例: 醸造部門と飼料部門の「製造チーム」)
  const sameDept = data.orgs.filter((o) => o.isActive && (o.departmentId || '') === departmentId)
  const problem = !n
    ? 'チーム名を入力してください'
    : sameDept.some((o) => o.name === n)
      ? `「${n}」は${deptName ?? '部門なし'}にすでにあります`
      : ''

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (problem || saving) return
    setSaving(true)
    setError(undefined)
    try {
      const order = Math.max(0, ...sameDept.map((o) => o.order ?? 0)) + 1
      const id = await addOrg(n, departmentId || null, order)
      onSaved(`チーム「${deptName ? `${deptName} / ` : ''}${n}」を追加しました`)
      onCreated(id)
      onClose()
    } catch (err) {
      setError(`保存できませんでした。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  return (
    <Dialog title="チームを追加" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="org-dept">部門</label>
          <select id="org-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} style={{ width: 'auto' }}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
            <option value="">部門なし</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="org-name">チーム名</label>
          <input
            id="org-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            placeholder="例：製造チーム"
          />
          {touched && problem && <p className="error-text">{problem}</p>}
        </div>
        <p className="hint">部門とチームをいっぺんに登録するときは、左メニューの「まとめて登録」を使ってください。</p>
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
            {saving ? '保存中…' : '追加'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
