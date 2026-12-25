import { useRef, useState } from 'react'
import { Dialog } from './components'

export function Compatibility() {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return <aside className="compatibility-banner">
    <button ref={trigger} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      Live requires Meta Ray-Ban Display · <u>Compatibility</u>
    </button>
    {open && <Dialog title="Glasses compatibility" onClose={() => setOpen(false)} returnFocus={trigger}>
      <p>Studio runs in your browser. To see your cues in Oculyr Live, you need Meta Ray-Ban Display. Ray-Ban Meta glasses without a display cannot show cues.</p>
      <p>Use the touchpad on the right side of the glasses to navigate and select. Meta Neural Band is optional and lets you control Live with subtle hand gestures.</p>
    </Dialog>}
  </aside>
}
