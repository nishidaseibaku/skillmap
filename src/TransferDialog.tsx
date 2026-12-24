import { useState, type FormEvent } from 'react'
import { currentAssignments, currentOrgs, orgLabel, orgLabels, sameNamePersons, sortedOrgs, type Dataset } from './calc'
import { endAssignment, touchOrgs, transferPerson } from './data'
import { Dialog, today } from './ui'

/** move: 今の所属を終えて移る / add: 今の所属を残して加える / end: 兼務の1つを終える */
type Mode = 'move' | 'add' | 'end'

/** 異動と、兼務(2つ以上のチームに所属すること)の追加・終了 */
export function TransferDialog({
  data,
  personId,
  onClose,
  onSaved,
}: {
  data: Dataset
  personId: string
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const person = data.persons.find((p) => p.id === personId)!
  const curs = currentAssignments(data.assignments, personId)
  const orgName = (id: string) => orgLabel(data, data.orgs.find((o) => o.id === id))
  const candidates = sortedOrgs(data).filter((o) => !curs.some((a) => a.orgId === o.id))

  const [mode, setMode] = useState<Mode>('move')
  // 終える所属(異動元、または終える兼務)。所属が1つならそれに決まる
  const [fromId, setFromId] = useState(curs.length === 1 ? curs[0].id : '')
  const from = curs.find((a) => a.id === fromId)
  const needFrom = mode === 'end' || (mode === 'move' && curs.length > 0)
  const needTo = mode !== 'end'
  const [toOrgId, setToOrgId] = useState('')
  // 移る先・兼務先に同じ氏名の人がいれば、2人に分かれて登録されている可能性が高い
  const twin =
    !!toOrgId &&
    sameNamePersons(data, person.name).some((p) => p.id !== personId && currentOrgs(data, p.id).some((o) => o.id === toOrgId))
  const [date, setDate] = useState(today())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [touched, setTouched] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if ((needTo && !toOrgId) || (needFrom && !from) || !date || saving) return
    setSaving(true)
    setError(undefined)
    try {
      if (mode === 'end') {
        await endAssignment(from!.id, date)
        await touchOrgs([from!.orgId])
        onSaved(`${person.name} さんの「${orgName(from!.orgId)}」の所属を終えました。これまでのスキルは保持されます`)
      } else {
        const leaving = mode === 'move' ? from : undefined
        await transferPerson({ personId, currentAssignmentId: leaving?.id, toOrgId, date })
        // 異動元・異動先の両方のメンバーが変わる
        await touchOrgs([leaving?.orgId, toOrgId])
        onSaved(
          mode === 'move'
            ? `${person.name} さんを「${orgName(toOrgId)}」へ異動しました。これまでのスキルは保持されます`
            : `${person.name} さんを「${orgName(toOrgId)}」の兼務にしました`,
        )
      }
      onClose()
    } catch (err) {
      setError(`保存できませんでした。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  return (
    <Dialog title="異動・兼務" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <p className="dialog-sub">
          <b>{person.name}</b> さん ／ 現所属: <b>{orgLabels(data, currentOrgs(data, personId))}</b>
        </p>
        {curs.length > 0 && (
          <fieldset className="field">
            <legend>内容</legend>
            <label className="check-inline">
              <input type="radio" name="mode" checked={mode === 'move'} onChange={() => setMode('move')} />
              異動する（今の所属を終えて、別のチームへ移る）
            </label>
            <label className="check-inline">
              <input type="radio" name="mode" checked={mode === 'add'} onChange={() => setMode('add')} />
              兼務を追加する（今の所属はそのまま）
            </label>
            {curs.length > 1 && (
              <label className="check-inline">
                <input type="radio" name="mode" checked={mode === 'end'} onChange={() => setMode('end')} />
                兼務を終える
              </label>
            )}
          </fieldset>
        )}
        {needFrom && curs.length > 1 && (
          <div className="field">
            <label htmlFor="fromOrg">{mode === 'move' ? '異動元チーム' : '終えるチーム'}</label>
            <select id="fromOrg" value={fromId} onChange={(e) => setFromId(e.target.value)}>
              <option value="">選択してください</option>
              {curs.map((a) => (
                <option key={a.id} value={a.id}>
                  {orgName(a.orgId)}
                </option>
              ))}
            </select>
            {touched && !from && <p className="error-text">チームを選んでください</p>}
          </div>
        )}
        {needTo && (
          <div className="field">
            <label htmlFor="toOrg">{mode === 'move' ? '異動先チーム' : '兼務するチーム'}</label>
            <select id="toOrg" value={toOrgId} onChange={(e) => setToOrgId(e.target.value)}>
              <option value="">選択してください</option>
              {candidates.map((o) => (
                <option key={o.id} value={o.id}>
                  {orgLabel(data, o)}
                </option>
              ))}
            </select>
            {touched && !toOrgId && <p className="error-text">チームを選んでください</p>}
            {twin && (
              <p className="warn-text">
                このチームには、同じ氏名の人がすでに登録されています。同じ人なら、ここで追加せず、この人の画面の「1人にまとめる」を使ってください。
              </p>
            )}
          </div>
        )}
        <div className="field">
          <label htmlFor="transferDate">{mode === 'move' ? '異動日' : mode === 'add' ? '兼務の開始日' : '終了日'}</label>
          <input id="transferDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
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
            {saving ? '保存中…' : error ? '再試行して保存' : mode === 'move' ? '異動する' : mode === 'add' ? '兼務を追加' : '兼務を終える'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
