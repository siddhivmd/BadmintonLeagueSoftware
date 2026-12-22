import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, LoadingState, PageHeader, Pagination } from '../components/ui'
import { useToast } from '../components/toast'
import { api, errorMessage } from '../lib/api'
import { dateTime } from '../lib/format'
import { useAuction } from '../lib/useAuction'

type Status = 'TEST' | 'SKIPPED' | 'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED'

interface Message {
  id: string
  ownerId: string | null
  owner: { teamName: string } | null
  toNumber: string | null
  template: string
  preview: string
  status: Status
  attempts: number
  error: string | null
  createdAt: string
  sentAt: string | null
}

interface WhatsAppStatus {
  mode: 'test' | 'live'
  counts: Partial<Record<Status, number>>
  owners: { total: number; optedIn: number; withMobile: number }
}

const STATUS: Record<Status, { label: string; tone: 'neutral' | 'green' | 'amber' | 'red' | 'blue' }> = {
  TEST: { label: 'Test only', tone: 'blue' },
  SKIPPED: { label: 'Not sent', tone: 'neutral' },
  QUEUED: { label: 'Waiting', tone: 'amber' },
  SENT: { label: 'Sent', tone: 'green' },
  DELIVERED: { label: 'Delivered', tone: 'green' },
  READ: { label: 'Read', tone: 'green' },
  FAILED: { label: 'Failed', tone: 'red' },
}

/** Shows only the last 4 digits: the full number is not needed to read the log. */
const masked = (n: string | null) => (n ? `•••• ${n.slice(-4)}` : '—')

export function WhatsAppPage() {
  const { auctionId } = useAuction()
  const toast = useToast()
  const qc = useQueryClient()
  const [page, setPage] = useState(1)
  const [confirm, setConfirm] = useState(false)
  const status = useQuery({ queryKey: ['whatsapp-status', auctionId], queryFn: () => api.get<WhatsAppStatus>(`/auctions/${auctionId}/whatsapp/status`) })
  const messages = useQuery({
    queryKey: ['whatsapp', auctionId, page],
    queryFn: () => api.page<Message>(`/auctions/${auctionId}/whatsapp/messages?page=${page}&pageSize=25`),
    placeholderData: keepPreviousData,
    refetchInterval: status.data?.mode === 'live' ? 10_000 : false,
  })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['whatsapp', auctionId] })
    void qc.invalidateQueries({ queryKey: ['whatsapp-status', auctionId] })
  }
  const reminder = useMutation({
    mutationFn: () => api.post<{ queued: number; test: number; skipped: number }>(`/auctions/${auctionId}/whatsapp/reminder`),
    onSuccess: (r) => {
      setConfirm(false)
      toast.success(status.data?.mode === 'live' ? `Reminder queued for ${r.queued} owner(s); ${r.skipped} skipped` : `Test mode: ${r.test} recorded, ${r.skipped} skipped. Nothing was sent.`)
      refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const retry = useMutation({
    mutationFn: (id: string) => api.post(`/auctions/${auctionId}/whatsapp/messages/${id}/retry`),
    onSuccess: () => {
      toast.success('Message queued again')
      refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (status.isLoading) return <LoadingState />
  if (status.error || !status.data) return <ErrorState message={errorMessage(status.error)} onRetry={() => status.refetch()} />
  const s = status.data

  return (
    <div className="space-y-6">
      <PageHeader
        title="WhatsApp"
        description="Messages to owners through the official WhatsApp Cloud API: players bought, payments received and reminders."
        actions={<Button onClick={() => setConfirm(true)}>Send reminder to owners</Button>}
      />

      {s.mode === 'test' ? (
        <Alert tone="blue">
          <strong>Test mode.</strong> Messages are recorded here but never sent. To send for real, add the WhatsApp Cloud API settings on the server and set
          WHATSAPP_MODE=live (see docs/whatsapp.md).
        </Alert>
      ) : (
        <Alert tone="green">
          <strong>Live.</strong> Messages are sent through the WhatsApp Cloud API.
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-sm text-slate-500">Owners opted in</p>
          <p className="text-2xl font-semibold tabular-nums">
            {s.owners.optedIn} <span className="text-base font-normal text-slate-500">of {s.owners.total}</span>
          </p>
          {s.owners.withMobile < s.owners.total && <p className="text-xs text-amber-600">{s.owners.total - s.owners.withMobile} without a mobile number</p>}
        </Card>
        <Card className="p-4">
          <p className="text-sm text-slate-500">{s.mode === 'test' ? 'Recorded (test)' : 'Sent'}</p>
          <p className="text-2xl font-semibold tabular-nums">{s.mode === 'test' ? (s.counts.TEST ?? 0) : (s.counts.SENT ?? 0) + (s.counts.DELIVERED ?? 0) + (s.counts.READ ?? 0)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-slate-500">Failed / not sent</p>
          <p className="text-2xl font-semibold tabular-nums">
            {s.counts.FAILED ?? 0} / {s.counts.SKIPPED ?? 0}
          </p>
        </Card>
      </div>

      <Card>
        {messages.isLoading ? (
          <LoadingState />
        ) : messages.error ? (
          <ErrorState message={errorMessage(messages.error)} onRetry={() => messages.refetch()} />
        ) : !messages.data?.data.length ? (
          <EmptyState title="No messages yet" description="Messages appear here when a player is sold, a payment is recorded or you send a reminder." />
        ) : (
          <>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {messages.data.data.map((m) => (
                <li key={m.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium">
                      {m.owner?.teamName ?? 'Removed team'} <span className="font-normal text-slate-500">{masked(m.toNumber)}</span>
                    </p>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{m.preview}</p>
                    {m.error && <p className="text-xs text-red-600">{m.error}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end">
                    <Badge tone={STATUS[m.status].tone}>{STATUS[m.status].label}</Badge>
                    <time className="text-xs text-slate-500" dateTime={m.createdAt}>
                      {dateTime(m.createdAt)}
                    </time>
                    {m.status === 'FAILED' && s.mode === 'live' && (
                      <Button size="sm" variant="secondary" loading={retry.isPending && retry.variables === m.id} onClick={() => retry.mutate(m.id)}>
                        Retry
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={page} totalPages={messages.data.meta.totalPages} onChange={setPage} />
          </>
        )}
      </Card>

      <ConfirmDialog
        open={confirm}
        title="Send reminder to owners?"
        message={`Every owner who opted in gets the auction date and venue on WhatsApp.${s.mode === 'test' ? ' Test mode: nothing is actually sent.' : ''}`}
        confirmLabel="Send reminder"
        loading={reminder.isPending}
        onConfirm={() => reminder.mutate()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  )
}
