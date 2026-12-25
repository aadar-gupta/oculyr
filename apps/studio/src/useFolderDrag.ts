import { useEffect, useRef, useState } from 'react'
import type { DragEvent, PointerEvent, RefObject } from 'react'
import type { Workspace } from './model'
import type { StudioStorePort } from './store-types'
import { folderMoveAllowed, moveFolderConfirmed } from './library-moves'

const folderMime = 'application/x-oculyr-folder-move'
const interactive = (target: EventTarget | null) => target instanceof Element
  && Boolean(target.closest('input, textarea, select, button, [contenteditable="true"]'))

export function useFolderDrag(store: StudioStorePort, dialogOpen: boolean, heading: RefObject<HTMLElement | null>) {
  const drag = useRef<{ token: string; id: string; workspace: Workspace; element: HTMLElement } | null>(null)
  const pending = useRef(false)
  const blockedOrigin = useRef(false)
  const mounted = useRef(false)
  const [source, setSource] = useState<string | null>(null)
  const [over, setOver] = useState<string | null | undefined>(undefined)
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null)
  function clearDrag() {
    drag.current = null
    setSource(null); setOver(undefined)
  }
  useEffect(() => {
    mounted.current = true
    function clear() { drag.current = null; setSource(null); setOver(undefined) }
    function hidden() { if (document.hidden) clear() }
    function escape(event: KeyboardEvent) { if (event.key === 'Escape' && drag.current) clear() }
    const stop = store.subscribe(() => {
      const snapshot = store.getSnapshot()
      if (drag.current && (snapshot.workspace !== drag.current.workspace || snapshot.blocked || snapshot.status === 'saving')) clear()
    })
    document.addEventListener('visibilitychange', hidden)
    document.addEventListener('keydown', escape)
    return () => {
      mounted.current = false; drag.current = null; stop()
      document.removeEventListener('visibilitychange', hidden)
      document.removeEventListener('keydown', escape)
    }
  }, [store])
  function enabled(id: string) {
    const snapshot = store.getSnapshot()
    return !dialogOpen && !pending.current && !snapshot.blocked && snapshot.status !== 'saving'
      && ['saved', 'attention'].includes(store.folderStatus(id))
      && snapshot.workspace.folders.some(folder => folder.id === id && folder.ownerId === store.owner)
  }
  function accepts(event: DragEvent<HTMLElement>, destination: string | null) {
    const current = drag.current
    const snapshot = store.getSnapshot()
    return Boolean(current && !dialogOpen && !pending.current && !snapshot.blocked
      && snapshot.status !== 'saving' && snapshot.workspace === current.workspace
      && event.dataTransfer && Array.from(event.dataTransfer.types).includes(folderMime)
      && !Array.from(event.dataTransfer.types).includes('Files') && !interactive(event.target)
      && folderMoveAllowed(snapshot.workspace.folders, store.owner, current.id, destination))
  }
  async function drop(event: DragEvent<HTMLElement>, destination: string | null) {
    event.preventDefault(); event.stopPropagation()
    const current = drag.current
    let valid = accepts(event, destination)
    try { valid = valid && event.dataTransfer.getData(folderMime) === current?.token }
    catch { valid = false }
    clearDrag()
    if (!valid || !current) return
    pending.current = true
    setFeedback({ error: false, text: 'Moving folder…' })
    try {
      const issue = await moveFolderConfirmed(store, current.id, destination)
      if (!mounted.current) return
      setFeedback({ error: Boolean(issue), text: issue ?? 'Folder moved.' })
      if (!issue && (document.activeElement === document.body || current.element.contains(document.activeElement))) {
        heading.current?.focus()
      }
    } catch {
      if (mounted.current) setFeedback({ error: true, text: 'The move could not be confirmed. Check the folder location before trying again.' })
    } finally { pending.current = false }
  }
  function target(destination: string | null) {
    return {
      'data-folder-drop': over === destination ? 'ready' : undefined,
      onDragEnter(event: DragEvent<HTMLElement>) {
        event.preventDefault(); event.stopPropagation()
        const valid = accepts(event, destination)
        if (event.dataTransfer) event.dataTransfer.dropEffect = valid ? 'move' : 'none'
        setOver(valid ? destination : undefined)
      },
      onDragOver(event: DragEvent<HTMLElement>) {
        event.preventDefault(); event.stopPropagation()
        const valid = accepts(event, destination)
        if (event.dataTransfer) event.dataTransfer.dropEffect = valid ? 'move' : 'none'
        setOver(valid ? destination : undefined)
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
        setOver(current => current === destination ? undefined : current)
      },
      onDrop(event: DragEvent<HTMLElement>) { void drop(event, destination) },
    }
  }
  function card(id: string) {
    return {
      ...target(id),
      draggable: enabled(id),
      'data-folder-dragging': source === id ? 'true' : undefined,
      onPointerDownCapture(event: PointerEvent<HTMLElement>) { blockedOrigin.current = interactive(event.target) },
      onDragStart(event: DragEvent<HTMLElement>) {
        if (blockedOrigin.current || interactive(event.target) || !enabled(id) || !event.dataTransfer) {
          event.preventDefault(); return
        }
        try {
          const token = crypto.randomUUID()
          event.dataTransfer.clearData()
          event.dataTransfer.setData(folderMime, token)
          event.dataTransfer.effectAllowed = 'move'
          drag.current = { token, id, workspace: store.getSnapshot().workspace, element: event.currentTarget }
          setSource(id); setFeedback(null)
        } catch { event.preventDefault(); clearDrag() }
      },
      onDragEnd: clearDrag,
    }
  }
  return { card, target, feedback }
}
