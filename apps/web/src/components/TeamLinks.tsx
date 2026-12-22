import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, errorMessage } from '../lib/api'
import { useToast } from './toast'
import { Button, ConfirmDialog, ErrorState, LoadingState, Modal } from './ui'

interface TeamLink {
  ownerId: string
  teamName: string
  ownerName: string
  url: string | null
}

/** Admin: view-only links that let each owner follow the auction without signing in. */
export function TeamLinks({ auctionId, onClose }: { auctionId: string; onClose(): void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [confirm, setConfirm] = useState<{ kind: 'replace' | 'off'; link: TeamLink } | null>(null)
  const key = ['team-links', auctionId]
  const links = useQuery({ queryKey: key, queryFn: () => api.get<TeamLink[]>(`/auctions/${auctionId}/team-links`) })
  const change = useMutation({
    mutationFn: ({ kind, ownerId }: { kind: 'all' | 'replace' | 'off'; ownerId?: string }) => {
      if (kind === 'all') return api.post<TeamLink[]>(`/auctions/${auctionId}/team-links`)
      const path = `/auctions/${auctionId}/owners/${ownerId}/team-link`
      return kind === 'off' ? api.del<TeamLink[]>(path) : api.post<TeamLink[]>(path)
    },
    onSuccess: (data, { kind }) => {
      qc.setQueryData(key, data)
      setConfirm(null)
      toast.success(kind === 'off' ? 'Link turned off' : kind === 'all' ? 'Links created' : 'New link created')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(done)
    } catch {
      toast.error('Could not copy. Open the link and copy it from the address bar.')
    }
  }
  const all = links.data ?? []
  const ready = all.filter((l) => l.url)

  return (
    <>
      <Modal
        open={!confirm}
        title="Owner links (no login)"
        onClose={onClose}
        footer={
          <>
            {ready.length > 0 && (
              <Button variant="secondary" onClick={() => void copy(ready.map((l) => `${l.teamName}: ${l.url}`).join('\n'), 'All links copied')}>
                Copy all
              </Button>
            )}
            {ready.length < all.length && (
              <Button loading={change.isPending} onClick={() => change.mutate({ kind: 'all' })}>
                {ready.length ? 'Create missing links' : 'Create links for all teams'}
              </Button>
            )}
          </>
        }
      >
        <p className="text-sm text-slate-500">Each owner opens their link to see their purse, players and the live auction. View only: it cannot bid or change anything. Anyone with the link can open it, so send it only to that owner.</p>
        {links.isLoading ? (
          <LoadingState />
        ) : links.error ? (
          <ErrorState message={errorMessage(links.error)} onRetry={() => void links.refetch()} />
        ) : all.length === 0 ? (
          <p className="mt-4 text-sm">Add owners first.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {all.map((l) => (
              <li key={l.ownerId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <span className="min-w-36 flex-1">
                  <span className="block text-sm font-semibold">{l.teamName}</span>
                  <span className="text-[13px] text-slate-500">{l.ownerName}</span>
                </span>
                {l.url ? (
                  <span className="flex items-center gap-1">
                    <Button size="sm" variant="secondary" aria-label={`Copy link for ${l.teamName}`} onClick={() => void copy(l.url!, `Link for ${l.teamName} copied`)}>
                      Copy
                    </Button>
                    <a href={l.url} target="_blank" rel="noreferrer" aria-label={`Open link for ${l.teamName}`} className="px-2 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
                      Open
                    </a>
                    <Button size="sm" variant="ghost" aria-label={`Replace link for ${l.teamName}`} onClick={() => setConfirm({ kind: 'replace', link: l })}>
                      Replace
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Turn off link for ${l.teamName}`} onClick={() => setConfirm({ kind: 'off', link: l })}>
                      Turn off
                    </Button>
                  </span>
                ) : (
                  <span className="text-[13px] text-slate-500">No link</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Modal>
      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === 'off' ? 'Turn off this link?' : 'Replace this link?'}
        message={`The current link for ${confirm?.link.teamName ?? ''} stops working at once.${confirm?.kind === 'replace' ? ' You will need to send the new one.' : ''}`}
        confirmLabel={confirm?.kind === 'off' ? 'Turn off' : 'Replace'}
        danger
        loading={change.isPending}
        onConfirm={() => confirm && change.mutate({ kind: confirm.kind, ownerId: confirm.link.ownerId })}
        onCancel={() => setConfirm(null)}
      />
    </>
  )
}
