import { useState, type FormEvent } from 'react'
import { sortedLicenseTypes, unlistedLicenseNames, type Dataset } from './calc'
import { addLicenseType, removeLicenseType, reorderLicenseTypes } from './data'
import { Dialog } from './ui'

/**
 * 資格マスタ(資格名の選択肢)の追加・並べ替え・削除。
 * 削除しても登録済みの資格・免許は消えない。新しく登録するときの候補から外れるだけ。
 */
export function LicenseTypesDialog({
  data,
  onClose,
  onSaved,
}: {
  data: Dataset
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const types = sortedLicenseTypes(data.licenseTypes)
  const unlisted = unlistedLicenseNames(data)
  const [name, setName] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string>()

  const holderCount = (licenseName: string) =>
    data.personLicenses.filter((l) => l.isActive && l.name === licenseName).length

  async function save(action: () => Promise<void>, message: string): Promise<boolean> {
    setBusy(true)
    setError(undefined)
    try {
      await action()
      onSaved(message)
      return true
    } catch (err) {
      setError(`保存できませんでした。もう一度お試しください。(${(err as Error).message})`)
      return false
    } finally {
      setBusy(false)
    }
  }

  function addName(raw: string) {
    const n = raw.trim().replace(/\s+/g, ' ')
    if (!n) {
      setError('資格名を入力してください')
      return Promise.resolve(false)
    }
    if (types.some((t) => t.name === n)) {
      setError(`「${n}」はすでにあります`)
      return Promise.resolve(false)
    }
    const inactive = data.licenseTypes.find((t) => !t.isActive && t.name === n)
    return save(() => addLicenseType(n, inactive?.id), `資格「${n}」を追加しました`)
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    if (await addName(name)) setName('')
  }

  function move(index: number, delta: -1 | 1) {
    const ids = types.map((t) => t.id)
    const j = index + delta
    if (j < 0 || j >= ids.length) return
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    void save(() => reorderLicenseTypes(ids), '資格の並び順を変えました')
  }

  async function remove(id: string, licenseName: string) {
    await save(() => removeLicenseType(id), `資格「${licenseName}」を一覧から削除しました`)
    setRemoving(undefined)
  }

  return (
    <Dialog title="資格を管理" onClose={onClose} wide>
      <form onSubmit={add} className="inline-field" noValidate>
        <label htmlFor="license-type-name" className="sr-only">
          追加する資格名
        </label>
        <input
          id="license-type-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
          placeholder="追加する資格名（例：フォークリフト運転技能講習）"
          autoComplete="off"
        />
        <button type="submit" className="btn primary" disabled={busy}>
          追加
        </button>
      </form>
      {error && <p className="error-text">{error}</p>}
      <p className="hint">
        ここに追加した資格名は、資格を登録するときの候補に出ます（まだ誰も持っていない資格も追加できます）。↑↓で「資格ごと」の表示順を変えられます。削除しても、登録済みの資格・免許は残ります。
      </p>

      {types.length === 0 ? (
        <p className="empty">資格はまだありません。上の欄から追加してください。</p>
      ) : (
        <ul className="course-list license-type-list">
          {types.map((t, i) => (
            <li key={t.id}>
              <span className="course-order">
                <button
                  type="button"
                  className="btn small icon"
                  aria-label={`${t.name}を上へ`}
                  disabled={busy || i === 0}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="btn small icon"
                  aria-label={`${t.name}を下へ`}
                  disabled={busy || i === types.length - 1}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
              </span>
              <span className="course-name">
                {t.name}
                <small>保有 {holderCount(t.name)}名</small>
              </span>
              {removing === t.id ? (
                <span>
                  <button type="button" className="btn small danger" disabled={busy} onClick={() => remove(t.id, t.name)}>
                    削除する（確定）
                  </button>{' '}
                  <button type="button" className="btn small" onClick={() => setRemoving(undefined)}>
                    戻る
                  </button>
                </span>
              ) : (
                <button type="button" className="btn small" onClick={() => setRemoving(t.id)}>
                  削除
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {unlisted.length > 0 && (
        <section className="unlisted-licenses" aria-labelledby="unlisted-title">
          <h3 id="unlisted-title">一覧にない資格名（登録済み）</h3>
          <p className="hint">社員に登録されているが、上の一覧に無い資格名です。「一覧に加える」で候補にそろえられます。</p>
          <ul className="course-list license-type-list">
            {unlisted.map((n) => (
              <li key={n}>
                <span className="course-name">
                  {n}
                  <small>保有 {holderCount(n)}名</small>
                </span>
                <button type="button" className="btn small" disabled={busy} onClick={() => void addName(n)}>
                  一覧に加える
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Dialog>
  )
}
