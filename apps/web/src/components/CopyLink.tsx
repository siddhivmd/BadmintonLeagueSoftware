import { Button } from './ui'
import { useToast } from './toast'

/** One-time links (account setup) shown to the admin to share until WhatsApp delivery is connected. */
export function CopyLink({ url, label = 'Login setup link' }: { url: string; label?: string }) {
  const toast = useToast()
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Share this {label.toLowerCase()} with the person. It works once and expires in 7 days.
      </p>
      <div className="flex gap-2">
        <input readOnly value={url} aria-label={label} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
        <Button variant="secondary" onClick={() => navigator.clipboard.writeText(url).then(() => toast.success('Link copied'), () => toast.error('Copy failed'))}>
          Copy
        </Button>
      </div>
    </div>
  )
}
