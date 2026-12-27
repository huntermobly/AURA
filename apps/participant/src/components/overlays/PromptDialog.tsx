import { useState } from 'react'
import { Modal } from '../ui/Overlay'
import { Field, Input } from '../ui/Form'
import { tr } from '../../i18n/strings'

export interface PromptOptions {
  title: string
  label: string
  initial?: string
  placeholder?: string
  confirmLabel?: string
  /** Allows saving an empty answer (to clear a value). */
  allowEmpty?: boolean
  onSubmit: (value: string) => void
}

/** Asks for one line of text. */
export function PromptDialog({ options, onClose }: { options: PromptOptions; onClose: () => void }) {
  const [value, setValue] = useState(options.initial ?? '')
  const ok = options.allowEmpty || Boolean(value.trim())
  return (
    <Modal open onClose={onClose} width="max-w-md" title={options.title}>
      <form onSubmit={(e) => { e.preventDefault(); if (!ok) return; options.onSubmit(value.trim()); onClose() }}>
        <Field label={options.label}><Input autoFocus value={value} maxLength={500} placeholder={options.placeholder} onChange={(e) => setValue(e.target.value)} /></Field>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" className="btn-secondary" onClick={onClose}>{tr("Cancel")}</button>
          <button type="submit" className="btn-primary" disabled={!ok}>{options.confirmLabel ?? tr("Save")}</button>
        </div>
      </form>
    </Modal>
  )
}
