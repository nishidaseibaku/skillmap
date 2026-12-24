import { useState } from 'react'
import { currentOrgs, orgLabels, sameNamePersons, type Dataset } from './calc'
import { mergePersons } from './data'
import { planMerge } from './mergePerson'
import { Dialog, today } from './ui'

const levelText = (l?: number) => (l === undefined ? '未評価' : String(l))

/** 2人に分かれて登録された同じ人を、記録を残したまま1人にまとめる。元に戻せないので、内容を見せてから行う */
export function MergeDialog({
  data,
  personId,
  onClose,
  onSaved,
}: {
  data: Dataset
  /** 残す人 */
  personId: string
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const keep = data.persons.find((p) => p.id === personId)
  const others = keep ? sameNamePersons(data, keep.name).filter((p) => p.id !== keep.id) : []
  const [otherId, setOtherId] = useState(others[0]?.id ?? '')
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const plan = planMerge(data, personId, otherId)

  async function save() {
    if (!plan || !confirmed || saving) return
    setSaving(true)
    setError(undefined)
    try {
      await mergePersons(plan, today())
      onSaved(`${plan.keep.name} さんを1人にまとめました`)
      onClose()
    } catch (err) {
      setError(`まとめられませんでした。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  const describe = (id: string) => {
    const p = data.persons.find((x) => x.id === id)!
    return `${orgLabels(data, currentOrgs(data, id))}${p.empNo ? `（社員番号 ${p.empNo}）` : '（社員番号 未入力）'}`
  }
  const empNoDiffers = plan?.conflicts.some((c) => c.label === '社員番号')

  return (
    <Dialog title="1人にまとめる" onClose={onClose} wide>
      {!keep || !plan ? (
        // 保存が終わって一覧から消えた直後か、同じ氏名の人がいないとき
        <p className="empty">{saving ? 'まとめています…' : '同じ氏名の人はいません。'}</p>
      ) : (
        <>
          <p className="hint">
            同じ人が2人に分かれて登録されているとき、評価・研修・資格を残したまま1人にします。
          </p>
          <dl className="merge-pair">
            <dt>残す</dt>
            <dd>
              <b>{keep.name}</b> {describe(keep.id)}
            </dd>
            <dt>まとめて一覧から消す</dt>
            <dd>
              {others.length > 1 ? (
                <select
                  aria-label="まとめる人"
                  value={otherId}
                  onChange={(e) => {
                    setOtherId(e.target.value)
                    setConfirmed(false)
                  }}
                >
                  {others.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {describe(p.id)}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <b>{plan.other.name}</b> {describe(plan.other.id)}
                </>
              )}
            </dd>
          </dl>
          {empNoDiffers && (
            <p className="error-box">社員番号が違います。同姓同名の別の人ではないか、確かめてください。</p>
          )}
          <h3 className="merge-title">まとめたあと</h3>
          <ul className="merge-list">
            <li>
              所属：<b>{orgLabels(data, data.orgs.filter((o) => plan.orgIds.includes(o.id)))}</b>
            </li>
            <li>
              評価：{plan.addedLevels}件のスキルの評価が加わります（履歴も {plan.copies.length}件引き継ぎます）
            </li>
            <li>
              資格 {plan.licenseIds.length}件・研修 {plan.trainingIds.length}件を引き継ぎます
              {plan.duplicateRecords > 0 && `（両方にある同じ記録 ${plan.duplicateRecords}件は1つにします）`}
            </li>
          </ul>
          {plan.levelChanges.length > 0 && (
            <>
              <p>評価が違うスキルが {plan.levelChanges.length}件あります。評価日の新しい方になります。</p>
              <div className="table-wrap merge-changes">
                <table className="list">
                  <thead>
                    <tr>
                      <th scope="col">スキル</th>
                      <th scope="col">残す人</th>
                      <th scope="col">まとめる人</th>
                      <th scope="col">まとめたあと</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.levelChanges.map((c) => (
                      <tr key={c.skill.id}>
                        <td>
                          {c.skill.name}
                          {c.skill.workContent && <small>　{c.skill.workContent}</small>}
                        </td>
                        <td>{levelText(c.keep)}</td>
                        <td>{levelText(c.other)}</td>
                        <td>
                          <b>{levelText(c.result)}</b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {plan.conflicts.map((c) => (
            <p key={c.label} className="warn-text">
              {c.label}が違います。残す人の「{c.keep}」になります（まとめる人は「{c.other}」）。
            </p>
          ))}
          <label className="check merge-confirm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            同じ人です。1人にまとめます（元に戻せません）
          </label>
        </>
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
        <button type="button" className="btn primary" onClick={save} disabled={!plan || !confirmed || saving}>
          {saving ? 'まとめています…' : '1人にまとめる'}
        </button>
      </div>
    </Dialog>
  )
}
