import { useEffect, useState, type ReactNode } from 'react'
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import { auth, microsoftProvider } from './firebase'

// Microsoft 365(社内テナント)でのログイン。
// ログインは別ウィンドウ(ポップアップ)方式。リダイレクト方式は web.app と認証ドメイン(firebaseapp.com)が別なため
// ブラウザのストレージ分離で「ログインしたのに戻ってこない」ことがあるので使わない。
// データの読み書きの可否は Firestore ルール側で「Microsoft でログインした人だけ」に絞っている。

type AuthState = { phase: 'checking' } | { phase: 'signedOut' } | { phase: 'signedIn'; user: User }

function useAuthState(): AuthState {
  const [state, setState] = useState<AuthState>({ phase: 'checking' })
  useEffect(
    () => onAuthStateChanged(auth, (user) => setState(user ? { phase: 'signedIn', user } : { phase: 'signedOut' })),
    [],
  )
  return state
}

/** ログインしていればアプリ本体を、していなければログイン画面を出す */
export function AuthGate({ children }: { children: (user: User) => ReactNode }) {
  const state = useAuthState()
  if (state.phase === 'checking') {
    return (
      <div className="center-screen" role="status">
        <div className="spinner" aria-hidden="true" />
        読み込み中…
      </div>
    )
  }
  if (state.phase === 'signedOut') return <LoginScreen />
  return <>{children(state.user)}</>
}

function LoginScreen() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  function login() {
    setBusy(true)
    setError(undefined)
    // クリックの処理の中で、await を挟まずにすぐポップアップを開く(挟むとポップアップがブロックされる)
    signInWithPopup(auth, microsoftProvider)
      .catch((err: { code?: string; message?: string }) => {
        const message = loginErrorMessage(err.code, err.message)
        if (message) setError(message)
      })
      .finally(() => setBusy(false))
  }

  return (
    <main className="center-screen login-screen">
      <h1>スキルマップ</h1>
      <p className="muted">会社の Microsoft アカウントでログインしてください。</p>
      <button type="button" className="btn primary login-btn" onClick={login} disabled={busy}>
        <MicrosoftLogo />
        {busy ? 'ログイン中…' : 'Microsoft アカウントでログイン'}
      </button>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <p className="hint">ログイン用の別ウィンドウが開きます。うまくいかないときはシステムチームへご連絡ください。</p>
    </main>
  )
}

/** ログイン失敗の案内。自分でウィンドウを閉じた場合は何も出さない */
function loginErrorMessage(code: string | undefined, raw: string | undefined): string | undefined {
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return undefined
    case 'auth/popup-blocked':
      return 'ログイン用のウィンドウがブロックされました。このサイトのポップアップを許可してから、もう一度お試しください。'
    case 'auth/network-request-failed':
      return 'ネットワークにつながっていないため、ログインできませんでした。接続を確認してもう一度お試しください。'
    case 'auth/unauthorized-domain':
      return 'このアドレスからはログインできません。システムチームへご連絡ください。'
    default:
      return `ログインできませんでした。会社の Microsoft アカウントか確認して、もう一度お試しください。(${code ?? raw ?? '不明なエラー'})`
  }
}

/** 左メニューの下に出す、ログイン中の人とログアウト */
export function UserBar({ user }: { user: User }) {
  const name = user.displayName || user.email || 'ログイン中'
  return (
    <div className="user-bar">
      <span className="user-name" title={user.email ?? undefined}>
        {name}
      </span>
      <button type="button" className="btn small" onClick={() => void signOut(auth)}>
        ログアウト
      </button>
    </div>
  )
}

function MicrosoftLogo() {
  return (
    <svg width="16" height="16" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  )
}
