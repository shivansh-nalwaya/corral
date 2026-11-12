import { useState } from 'react'

/** Double-click to rename. (window.prompt is not supported in Electron.) */
export function EditableTitle({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  if (!editing) {
    return (
      <h2
        title="Double-click to rename"
        onDoubleClick={() => {
          setDraft(value)
          setEditing(true)
        }}
      >
        {value}
        <span className="rename-hint" aria-hidden="true">
          ✎
        </span>
      </h2>
    )
  }
  const commit = () => {
    setEditing(false)
    if (draft.trim() && draft !== value) onSave(draft.trim())
  }
  return (
    <input
      className="title-input"
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setEditing(false)
      }}
    />
  )
}
