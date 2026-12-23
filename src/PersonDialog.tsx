import { useState, type FormEvent } from 'react'
import { currentAssignments, currentOrgs, orgLabel, orgLabels, sameEmpNo, sameNamePersons, type Dataset } from './calc'
import { addPersonToTeam, removePerson, touchOrgs, transferPerson, updatePerson } from './data'
import { Dialog, today } from './ui'

/** 雇用区分の選択肢。登録済みのデータにある区分もあわせて出す */
const BASE_TYPES = ['正社員', 'パート', '派遣']

/**
 * 氏名の追加(チーム画面から。開いているチームに今日付けで配属)と、編集・削除(人財画面から)。
 * 削除は物理削除せず isActive=false にし、現所属を今日付けで終える。評価や研修・資格の記録は残る。
 */
export function PersonDialog({
  data,
  orgId,
  personId,
  onClose,
  onSaved,
  onRemoved,
}: {
  data: Dataset
  /** 追加先のチーム(追加時) */
  orgId?: string
  /** 編集する人(編集時) */
  personId?: string
  onClose: () => void
  onSaved: (message: string) => void
  /** 削除したあとに呼ぶ(元のチーム画面へ戻すため) */
  onRemoved?: (orgId: string | undefined) => void
}) {
  const person = personId ? data.persons.find((p) => p.id === personId) : undefined
  const editing = !!person
  const org = data.orgs.find((o) => o.id === orgId)
  const types = [...new Set([...BASE_TYPES, ...data.persons.map((p) => p.employmentType).filter(Boolean)])]

  const [name, setName] = useState(person?.name ?? '')
  const [empNo, setEmpNo] = useState(person?.empNo ?? '')
  const [employmentType, setEmploymentType] = useState(person?.employmentType || BASE_TYPES[0])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [touched, setTouched] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const n = name.trim().replace(/\s+/g, ' ')
  const no = empNo.trim()
  // 「0001」と「00001」のように先頭の0だけが違う番号も同じ番号として扱う
  const duplicate = no
    ? data.persons.find((p) => p.isActive && p.id !== personId && sameEmpNo(p.empNo, no))
    : undefined
  // 追加のとき、同じ氏名の人がすでにいれば、その人の兼務か、同姓同名の別の人かを選んでもらう
  const sameName = editing ? [] : sameNamePersons(data, name)
  const inTeam = (id: string) => currentOrgs(data, id).some((o) => o.id === orgId)
  const joinable = sameName.filter((p) => !inTeam(p.id))
  const [picked, setPicked] = useState('')
  const joining = joinable.find((p) => p.id === picked)
  const problems = {
    choice: joinable.length > 0 && !joining && picked !== 'new' ? 'どちらかを選んでください' : '',
    name: n ? '' : '氏名を入力してください',
    // 社員番号は任意。入れたときだけ、ほかの人と同じ番号でないかを確かめる
    empNo: duplicate && !joining ? `社員番号 ${no} は ${duplicate.name} さん（${duplicate.empNo}）と同じ番号です` : '',
  }
  const invalid = Object.values(problems).some(Boolean)

  async function run(action: () => Promise<void>, message: string, after?: () => void) {
    setSaving(true)
    setError(undefined)
    try {
      await action()
      // 追加はそのチーム、編集・削除はその人の現所属チームの更新日を更新する
      await touchOrgs(org ? [org.id] : person ? currentAssignments(data.assignments, person.id).map((a) => a.orgId) : [])
      onSaved(message)
      onClose()
      after?.()
    } catch (err) {
      setError(`保存できませんでした。入力内容はそのまま残っています。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (invalid || saving) return
    const input = { empNo: no, name: n, employmentType }
    if (person) return run(() => updatePerson(person.id, input), `${n} さんの情報を更新しました`)
    if (!org) return
    if (joining) {
      return run(
        () => transferPerson({ personId: joining.id, currentAssignmentId: undefined, toOrgId: org.id, date: today() }),
        `${joining.name} さんを「${orgLabel(data, org)}」にも入れました`,
      )
    }
    return run(
      () => addPersonToTeam({ ...input, orgId: org.id, startDate: today() }),
      `${n} さんを「${orgLabel(data, org)}」に追加しました`,
    )
  }

  function remove() {
    if (!person) return
    const curs = currentAssignments(data.assignments, person.id)
    return run(
      () => removePerson(person.id, curs.map((a) => a.id), today()),
      `${person.name} さんを削除しました`,
      () => onRemoved?.(curs[0]?.orgId),
    )
  }

  return (
    <Dialog title={editing ? '氏名を編集' : '氏名を追加'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {org && !editing && (
          <p className="dialog-sub">
            追加先: <b>{orgLabel(data, org)}</b>
          </p>
        )}
        <div className="field">
          <label htmlFor="pd-name">氏名</label>
          <input id="pd-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" placeholder="例：山田 太郎" />
          {touched && problems.name && <p className="error-text">{problems.name}</p>}
          {sameName.length > joinable.length && (
            <p className="warn-text">このチームに、同じ氏名の人がすでにいます。追加すると別の人として登録します。</p>
          )}
        </div>
        {joinable.length > 0 && (
          <fieldset className="field same-name">
            <legend>同じ氏名の人が登録されています</legend>
            {joinable.map((p) => {
              const orgs = currentOrgs(data, p.id)
              return (
                <label key={p.id} className="check-inline">
                  <input type="radio" name="same-name" checked={picked === p.id} onChange={() => setPicked(p.id)} />
                  <span>
                    同じ人：{orgs.length ? 'このチームとの兼務にする' : 'このチームに入れる'}
                    <small className="muted">
                      （今の所属：{orgLabels(data, orgs)}
                      {p.empNo && `、社員番号 ${p.empNo}`}）
                    </small>
                  </span>
                </label>
              )
            })}
            <label className="check-inline">
              <input type="radio" name="same-name" checked={picked === 'new'} onChange={() => setPicked('new')} />
              同姓同名の別の人：新しく登録する
            </label>
            {touched && problems.choice && <p className="error-text">{problems.choice}</p>}
          </fieldset>
        )}
        {!joining && (
          <>
            <div className="field">
              <label htmlFor="pd-empno">社員番号（任意）</label>
              <input
                id="pd-empno"
                value={empNo}
                onChange={(e) => setEmpNo(e.target.value)}
                autoComplete="off"
                inputMode="numeric"
                style={{ width: 160 }}
              />
              {(touched || duplicate) && problems.empNo && <p className="error-text">{problems.empNo}</p>}
            </div>
            <div className="field">
              <label htmlFor="pd-type">雇用区分</label>
              <select id="pd-type" value={employmentType} onChange={(e) => setEmploymentType(e.target.value)} style={{ width: 'auto' }}>
                {types.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        {!editing && <p className="hint">ほかのチームの人をこのチームへ移すとき（兼務ではなく異動）は、その人の画面の「異動・兼務」から行ってください。</p>}
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {editing && confirmRemove ? (
            <>
              <span className="spacer">
                「<b>{person.name}</b>」さんを削除します。チーム・研修・資格の一覧から消えます（評価などの記録は残ります）。
              </span>
              <button type="button" className="btn" onClick={() => setConfirmRemove(false)} disabled={saving}>
                戻る
              </button>
              <button type="button" className="btn danger" onClick={remove} disabled={saving}>
                {saving ? '処理中…' : '削除する'}
              </button>
            </>
          ) : (
            <>
              {editing && (
                <button
                  type="button"
                  className="btn danger spacer"
                  onClick={() => setConfirmRemove(true)}
                  disabled={saving}
                >
                  この人を削除
                </button>
              )}
              <button type="button" className="btn" onClick={onClose} disabled={saving}>
                キャンセル
              </button>
              <button type="submit" className="btn primary" disabled={saving}>
                {saving ? '保存中…' : error ? '再試行して保存' : editing ? '保存' : '追加'}
              </button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  )
}
