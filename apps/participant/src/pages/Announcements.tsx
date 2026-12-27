import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCheck, Mail, Megaphone, Pin, Siren } from 'lucide-react'
import { Card, PageHeader } from '../components/ui/Card'
import { Tabs } from '../components/ui/Tabs'
import { EmptyState } from '../components/ui/Misc'
import { Pill } from '../components/ui/Badge'
import { useFeed, useMessages } from '../lib/live'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import { tr } from '../i18n/strings'

/** Message text, with links to this app made clickable (invitations and check links). */
const withLinks = (text: string) =>
  text.split(/(https?:\/\/\S+)/).map((part, i) =>
    part.startsWith(`${location.origin}/`) ? <a key={i} href={part} className="break-all font-semibold text-brand-600 hover:underline">{part}</a> : part,
  )

/** Feed with pinned + emergency styles; opening an item marks it seen (plan S8, M13). Messages are the person's own notes. */
export default function Announcements() {
  const qc = useQueryClient()
  const { items, isLoading } = useFeed()
  const messages = useMessages()
  const [filter, setFilter] = useState<'all' | 'unread' | 'emergency' | 'messages'>('all')
  const list = items.filter((a) => filter === 'all' || (filter === 'unread' ? !a.seen : a.emergency))
  const unread = items.filter((a) => !a.seen).length
  const markSeen = async (ids: string[]) => {
    await Promise.all(ids.map((id) => api(`/announcements/${id}/seen`, { body: {} }).catch(() => undefined)))
    await qc.invalidateQueries({ queryKey: ['/feed'] })
  }
  const seen = (id: string) => { if (items.find((a) => a.id === id && !a.seen)) void markSeen([id]) }
  const sorted = [...list].sort((a, b) => Number(!!b.emergency) - Number(!!a.emergency) || Number(!!b.pinned) - Number(!!a.pinned))
  return (
    <div className="space-y-5">
      <PageHeader title={tr("Announcements")} subtitle={tr("Updates from the organizers, and messages for you.")} actions={<button className="btn-secondary" disabled={!unread} onClick={() => void markSeen(items.filter((a) => !a.seen).map((a) => a.id))}><CheckCheck size={16} /> {tr("Mark all as seen")}</button>} />

      <Tabs value={filter} onChange={setFilter} tabs={[{ id: 'all', label: tr("All"), count: items.length }, { id: 'unread', label: tr("Unread"), count: unread }, { id: 'emergency', label: tr("Emergency"), count: items.filter((a) => a.emergency).length }, { id: 'messages', label: tr("Messages"), count: messages.items.length }]} />

      {filter === 'messages' ? (
        messages.items.length === 0 ? (
          <Card><EmptyState icon={<Mail size={28} />} title={messages.isLoading ? tr("Loading…") : tr("No messages yet")} description={tr("Reminders, receipts and invitations will show up here.")} /></Card>
        ) : (
          <div className="space-y-3">
            {messages.items.map((m) => (
              <Card key={m.id} className="flex items-start gap-4 p-5">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-600"><Mail size={20} /></span>
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{withLinks(m.text)}</p>
                  <p className="mt-2 text-xs text-faint">{m.time}</p>
                </div>
              </Card>
            ))}
          </div>
        )
      ) : sorted.length === 0 ? (
        <Card><EmptyState icon={<CheckCheck size={28} />} title={isLoading ? tr("Loading…") : tr("You’re all caught up")} description={tr("New announcements will show up here.")} /></Card>
      ) : (
        <div className="space-y-3">
          {sorted.map((a) => (
            <button key={a.id} onClick={() => seen(a.id)} className={cn('card block w-full p-5 text-left transition hover:-translate-y-0.5', a.emergency && 'border-rose-200! bg-rose-50 ring-2 ring-rose-300', a.pinned && !a.emergency && 'ring-1 ring-brand-200')}>
              <div className="flex items-start gap-4">
                <span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-2xl', a.emergency ? 'bg-rose-500 text-white' : 'bg-brand-50 text-brand-600')}>{a.emergency ? <Siren size={20} /> : <Megaphone size={20} />}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {a.emergency && <Pill tone="rose">{tr("Emergency")}</Pill>}
                    {a.pinned && <Pill tone="indigo"><Pin size={11} /> {tr("Pinned")}</Pill>}
                    <h3 className={cn('text-base font-bold', a.emergency ? 'text-rose-700' : 'text-ink')}>{a.title}</h3>
                    {!a.seen && <span className="h-2 w-2 rounded-full bg-brand-500" aria-label={tr("Unread")} />}
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{a.body}</p>
                  <p className="mt-2 text-xs text-faint">{a.time} · {a.audience} {a.seen && tr("· Seen")}</p>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
