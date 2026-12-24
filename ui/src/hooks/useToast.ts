import { useCallback, useEffect, useRef, useState } from 'react'
import type { ToastMessage } from '@/components/common/ActionToast'

/** One message at a time. Those that offer an action stay a little longer. */
export function useToast() {
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [paused, setPaused] = useState(false)
  const seq = useRef(0)

  const show = useCallback((text: string, action?: 'undo' | 'redo') => {
    seq.current += 1
    setPaused(false)
    setToast({ id: seq.current, text, action })
  }, [])
  const dismiss = useCallback(() => setToast(null), [])

  useEffect(() => {
    if (!toast || paused) return
    const timer = setTimeout(dismiss, toast.action ? 6000 : 4000)
    return () => clearTimeout(timer)
  }, [toast, paused, dismiss])

  return { toast, show, dismiss, setPaused }
}
