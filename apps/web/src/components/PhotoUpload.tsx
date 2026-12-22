import { useRef, useState } from 'react'
import { Button } from './ui'
import { useToast } from './toast'
import { errorMessage } from '../lib/api'

const MAX_BYTES = 2 * 1024 * 1024

/** Picks an image, checks it in the browser (the server checks again) and uploads it. */
export function PhotoUpload({ onUpload, label = 'Upload photo' }: { onUpload(file: File): Promise<unknown>; label?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  async function pick(file: File | undefined) {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return toast.error('Choose a JPG, PNG or WebP image')
    if (file.size > MAX_BYTES) return toast.error('Images must be 2 MB or smaller')
    setBusy(true)
    try {
      await onUpload(file)
      toast.success('Photo uploaded')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} tabIndex={-1} aria-hidden="true" />
      <Button variant="secondary" size="sm" loading={busy} onClick={() => input.current?.click()}>
        {label}
      </Button>
    </>
  )
}
