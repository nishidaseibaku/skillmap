import { useState, type FormEvent } from 'react'
import { MAX_CERTIFICATE_BYTES, addLicense, cancelRecord, updateLicense } from './data'
import { Dialog, today } from './ui'
import type { Person, PersonLicense } from './types'

/**
 * 資格・免許の登録・修正ダイアログ。証明書ファイルは任意(研修受講は TrainingDialog)。
 * existing を渡すと、その記録を修正する(誤記の修正など)。取り消し(物理削除しない)もここからできる。
 */
export function PersonRecordDialog({
  person,
  existing,
  nameSuggestions = [],
  onClose,
  onSaved,
}: {
  person: Person
  existing?: PersonLicense
  /** 資格名の入力候補(登録済みの資格名)。表記のばらつきを防ぐ */
  nameSuggestions?: string[]
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [name, setName] = useState(existing?.name ?? '')
  const [date, setDate] = useState(existing?.acquiredOn ?? today())
  const [expiresOn, setExpiresOn] = useState(existing?.expiresOn ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [touched, setTouched] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)

  const problems = {
    name: name.trim() ? '' : '資格・免許の名称を入力してください',
    date: date ? '' : '取得日を入力してください',
    expires: expiresOn && expiresOn < date ? '有効期限は取得日より後にしてください' : '',
    file: file && file.size > MAX_CERTIFICATE_BYTES ? 'ファイルは10MBまでです' : '',
  }
  const invalid = Object.values(problems).some(Boolean)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (invalid || saving) return
    setSaving(true)
    setError(undefined)
    const fields = { personId: person.id, name: name.trim(), acquiredOn: date, expiresOn: expiresOn || null, file }
    try {
      if (existing) {
        await updateLicense({ id: existing.id, ...fields })
        onSaved(`${person.name} さんの資格・免許「${fields.name}」を修正しました`)
      } else {
        await addLicense(fields)
        onSaved(`${person.name} さんの資格・免許「${fields.name}」を登録しました`)
      }
      onClose()
    } catch (err) {
      setError(`保存できませんでした。入力内容はそのまま残っています。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  async function cancel() {
    if (!existing || saving) return
    setSaving(true)
    try {
      await cancelRecord('personLicenses', existing.id)
      onSaved(`${person.name} さんの資格・免許「${existing.name}」を取り消しました`)
      onClose()
    } catch (err) {
      setError(`取り消せませんでした。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  return (
    <Dialog title={existing ? '資格・免許を修正' : '資格・免許を登録'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <p className="dialog-sub">
          <b>{person.name}</b> さん
        </p>
        <div className="field">
          <label htmlFor="rec-name">資格・免許</label>
          <input
            id="rec-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            list="license-names"
          />
          <datalist id="license-names">
            {nameSuggestions.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          {touched && problems.name && <p className="error-text">{problems.name}</p>}
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="rec-date">取得日</label>
            <input id="rec-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            {touched && problems.date && <p className="error-text">{problems.date}</p>}
          </div>
          <div className="field">
            <label htmlFor="rec-expires">有効期限（なければ空欄）</label>
            <input id="rec-expires" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
            {touched && problems.expires && <p className="error-text">{problems.expires}</p>}
          </div>
        </div>
        {existing && (
          <p className="hint">
            資格を更新（再取得）した場合は、ここで直さずに新しく登録し、古い記録を取り消してください。履歴が残ります。
          </p>
        )}
        <div className="field">
          <label htmlFor="rec-file">
            {existing?.certificate ? '証明書（登録済み。追加する場合のみ選択）' : '証明書（任意）'}
          </label>
          <input
            id="rec-file"
            type="file"
            accept="application/pdf,image/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          {touched && problems.file && <p className="error-text">{problems.file}</p>}
        </div>
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {existing &&
            (confirmCancel ? (
              <span className="spacer">
                <button type="button" className="btn small danger" onClick={cancel} disabled={saving}>
                  取り消す（確定）
                </button>{' '}
                <button type="button" className="btn small" onClick={() => setConfirmCancel(false)}>
                  戻る
                </button>
              </span>
            ) : (
              <button type="button" className="btn small spacer" onClick={() => setConfirmCancel(true)}>
                この記録を取り消す
              </button>
            ))}
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            キャンセル
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? '保存中…' : error ? '再試行して保存' : existing ? '修正' : '登録'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
