'use client'

import { useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { Card, CardHeader, CardBody } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { adminMe, changeMultiCategory, fetchMultiCategoryAccounts } from '@/lib/api/client'

export type MultiCategoryView = {
  ownerUserId: string
  status: string
  displayName: string | null
  primaryVendorId: string | null
  kitchens: Array<{ vendorId: string; category: string; status: string }>
}

type Action = 'grant' | 'designate' | 'revoke'

const grantLabel: Record<string, string> = {
  none: 'غير ممنوحة',
  designated: 'بانتظار التحقق والاعتماد',
  active: 'مفعّلة',
  revoked: 'مسحوبة',
}
const actionLabel: Record<Action, string> = {
  grant: 'منح الصلاحية',
  designate: 'تعيين مسبق',
  revoke: 'سحب الصلاحية',
}
const inputClass =
  'w-full rounded-card border border-border-default bg-surface-default px-3 py-2 text-text-primary focus:outline-none focus:ring-2 focus:ring-primary'

function useIsSuperAdmin() {
  const { data: me } = useSWR('admin-me', adminMe)
  return me?.role === 'super_admin'
}

function StatusBadge({ status }: { status: string | null }) {
  const key = status ?? 'none'
  return <Badge variant={key === 'active' ? 'success' : key === 'revoked' ? 'danger' : key === 'designated' ? 'warning' : 'default'}>{grantLabel[key] ?? key}</Badge>
}

function DecisionForm({ userId, actions, initialName, onDone }: {
  userId: string
  actions: Action[]
  initialName: string
  onDone: () => Promise<unknown>
}) {
  const [displayName, setDisplayName] = useState(initialName)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const needsName = actions.some((a) => a !== 'revoke')

  async function run(action: Action) {
    setBusy(true)
    setMessage(null)
    try {
      await changeMultiCategory(userId, action, action === 'revoke' ? { reason } : { displayName, reason })
      setReason('')
      await onDone()
      setMessage('تم حفظ القرار')
    } catch (e) {
      setMessage('فشل: ' + (e instanceof Error ? e.message : ''))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 text-sm">
      {needsName && (
        <label className="block space-y-1">
          <span className="text-text-secondary">الاسم المعتمد الظاهر للعملاء</span>
          <input className={inputClass} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
      )}
      <label className="block space-y-1">
        <span className="text-text-secondary">سبب القرار</span>
        <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button
            key={action}
            size="sm"
            variant={action === 'revoke' ? 'danger' : 'primary'}
            disabled={busy || !reason.trim() || (action !== 'revoke' && displayName.trim().length < 2)}
            onClick={() => run(action)}
          >
            {actionLabel[action]}
          </Button>
        ))}
      </div>
      {message && <p role="status" className="text-text-secondary">{message}</p>}
    </div>
  )
}

export function MultiCategoryCard({ view, vendorId, vendorName, ready, categoryLabel, statusLabel, onChanged }: {
  view: MultiCategoryView
  vendorId: string
  vendorName: string
  ready: boolean
  categoryLabel: Record<string, string>
  statusLabel: Record<string, string>
  onChanged: () => Promise<unknown>
}) {
  const isSuper = useIsSuperAdmin()
  if (!isSuper && view.status === 'none') return null
  const actions: Action[] =
    view.status === 'active' ? ['revoke']
      : view.status === 'designated' ? (ready ? ['grant', 'revoke'] : ['revoke'])
        : ready ? ['grant']
          : view.primaryVendorId ? [] : ['designate']
  return (
    <Card className="lg:col-span-2">
      <CardHeader title="مقدم خدمة متعدد الفئات" />
      <CardBody>
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={view.status} />
            <span className="text-text-secondary">معرّف الحساب: <span dir="ltr" className="font-mono">{view.ownerUserId}</span></span>
          </div>
          <p className="text-text-secondary">صلاحية داخلية تتيح للحساب النشر في الفئات الأربع. تبقى محمية من الحذف بعد تفعيلها، ويسري إيقاف الحساب الأساسي وتعليق البوفيه على كل فئاته.</p>
          {view.kitchens.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {view.kitchens.map((k) => (
                <li key={k.vendorId}>
                  <Link href={`/vendors/${k.vendorId}`} aria-current={k.vendorId === vendorId ? 'page' : undefined} className="inline-block rounded-md border border-border-default px-3 py-1.5 text-text-primary">
                    {categoryLabel[k.category] ?? k.category} · {statusLabel[k.status] ?? k.status}{k.vendorId === view.primaryVendorId ? ' · الأساسية' : ''}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {isSuper && actions.length > 0 && (
            <DecisionForm userId={view.ownerUserId} actions={actions} initialName={view.displayName ?? vendorName} onDone={onChanged} />
          )}
        </div>
      </CardBody>
    </Card>
  )
}

export function MultiCategoryAccounts() {
  const isSuper = useIsSuperAdmin()
  const [input, setInput] = useState('')
  const [email, setEmail] = useState('')
  const { data, error, mutate } = useSWR(isSuper ? ['/admin/multi-category', email] : null, () => fetchMultiCategoryAccounts(email), { keepPreviousData: true })
  if (!isSuper) return null
  const match = data?.match
  return (
    <Card className="mt-6">
      <CardHeader title="الحسابات متعددة الفئات" />
      <CardBody>
        <div className="space-y-4 text-sm">
          {error && <p className="text-text-primary">فشل تحميل البيانات: {error.message}</p>}
          {data && data.accounts.length === 0 && <p className="text-text-secondary">لا توجد حسابات بعد.</p>}
          <ul className="space-y-2">
            {data?.accounts.map((a) => (
              <li key={a.userId} className="flex flex-wrap items-center gap-3">
                <span dir="ltr">{a.email}</span>
                <span>{a.displayName}</span>
                <StatusBadge status={a.status} />
                {a.primaryVendorId ? (
                  <Link className="underline" href={`/vendors/${a.primaryVendorId}`}>فتح الحساب</Link>
                ) : (
                  <button type="button" className="underline" onClick={() => { setInput(a.email); setEmail(a.email) }}>إدارة</button>
                )}
              </li>
            ))}
          </ul>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setEmail(input.trim()) }}>
            <label className="min-w-64 flex-1 space-y-1">
              <span className="block text-text-secondary">بحث عن حساب قائم بالبريد</span>
              <input type="email" dir="ltr" required className={inputClass} value={input} onChange={(e) => setInput(e.target.value)} />
            </label>
            <Button type="submit" variant="outline" size="sm">بحث</Button>
          </form>
          {email && data && !match && <p className="text-text-secondary">لا يوجد حساب بهذا البريد. يسجّل صاحبه أولًا من تطبيق الشيف.</p>}
          {match && (
            <div className="space-y-3 rounded-md border border-border-default p-3">
              <div className="flex flex-wrap items-center gap-3">
                <span dir="ltr" className="font-mono">{match.userId}</span>
                <StatusBadge status={match.status} />
                <span>البريد: {match.emailVerified ? 'موثّق' : 'غير موثّق'}</span>
              </div>
              {match.primaryVendorId ? (
                <Link className="underline" href={`/vendors/${match.primaryVendorId}`}>فتح الحساب</Link>
              ) : (
                <>
                  <p className="text-text-secondary">لا تسري الصلاحية قبل توثيق البريد واعتماد المطبخ. إن لم يكن للحساب مطبخ، يستخدم صاحبه «نسيت كلمة المرور» في تطبيق الشيف ثم يسجّل بكلمة المرور نفسها.</p>
                  <DecisionForm key={match.userId} userId={match.userId} actions={match.status === 'designated' ? ['revoke'] : ['designate']} initialName={match.displayName ?? ''} onDone={() => mutate()} />
                </>
              )}
            </div>
          )}
        </div>
      </CardBody>
    </Card>
  )
}
