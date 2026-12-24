import { useState } from 'react'
import { TEXT_SIZES, readTextSize, saveTextSize } from './textSize'

/** 文字サイズの切り替え(左メニューの下) */
export function TextSizePicker() {
  const [size, setSize] = useState(readTextSize)
  return (
    <div className="text-size" role="group" aria-label="文字サイズ">
      <span aria-hidden="true">文字サイズ</span>
      {TEXT_SIZES.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={size === s}
          onClick={() => {
            saveTextSize(s)
            setSize(s)
          }}
        >
          {s}
        </button>
      ))}
    </div>
  )
}
