import { useEffect, useRef } from 'react'

// Keyboard behaviour shared by the map's dialogs. Focus moves into the box
// when it opens and back to wherever it was when it closes, and Tab stays
// inside it meanwhile -- otherwise a keyboard or screen-reader visitor is left
// behind the overlay, in a page they can't see. Escape closes it.
// `dialogRef` goes on the box, `initialRef` on the control to focus first.
export default function useDialogFocus(onClose) {
  const dialogRef = useRef(null)
  const initialRef = useRef(null)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])

  useEffect(() => {
    const opener = document.activeElement
    initialRef.current?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') { closeRef.current(); return }
      if (e.key !== 'Tab') return
      const focusable = dialogRef.current?.querySelectorAll('button, a[href]')
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [])

  return { dialogRef, initialRef }
}
