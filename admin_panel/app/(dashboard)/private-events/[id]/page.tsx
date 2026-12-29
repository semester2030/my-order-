'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import useSWR from 'swr'
import { PageHeader } from '@/components/ui/PageHeader'
import { Card, CardHeader, CardBody } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { fetchPrivateEventRequest, verifyPrivateEventPayment } from '@/lib/api/client'

export default function PrivateEventDetailPage() {
  const params = useParams()
  const id = params?.id as string
  const [message, setMessage] = useState<string | null>(null)
  const { data, error, isLoading, mutate } = useSWR(id ? `/admin/private-event-requests/${id}` : null, () => fetchPrivateEventRequest(id))

  if (isLoading || !data) {
    return <PageHeader title="تفاصيل الحجز" description={error ? error.message : 'جاري التحميل...'} />
  }

  const timeline = (data.timeline as Array<Record<string, unknown>> | undefined) ?? []

  return (
    <>
      <PageHeader title="تفاصيل حجز المناسبة" description={String(data.id)} />
      <Card className="mb-4">
        <CardHeader title="الحجز" />
        <CardBody>
          <p>رقم الحجز: {String(data.id)}</p>
          <p>المطبخ: {String(data.vendorName ?? '—')}</p>
          <p>الباقة: {String(data.offerTitle ?? '—')}</p>
          <p>معرّف الباقة: {String(data.offerId ?? '—')}</p>
          <p>الوحدة: {String(data.offerUnit ?? '—')}</p>
          <p>الشروط: {String(data.offerTerms ?? '—')}</p>
          <p>الموعد: {String(data.eventDate)} {String(data.eventTime)}</p>
          <p>الضيوف: {String(data.guestsCount)}</p>
          <p>الحالة: <Badge variant="info">{String(data.status)}</Badge></p>
          <p>آخر إجراء مطلوب من: {String(data.nextActor ?? 'لا أحد')}</p>
          <p>المبلغ: {data.quotedAmount == null ? '—' : String(data.quotedAmount)}</p>
          {data.quoteVersion != null && <p>نسخة العرض: {String(data.quoteVersion)}</p>}
          {data.customerPrompt != null && <p>{String(data.customerPrompt)}</p>}
          {data.status === 'payment_pending' && Boolean(data.paymentDeclaredAt) && data.nextActor === 'admin' && (
            <Button
              size="sm"
              onClick={async () => {
                try {
                  await verifyPrivateEventPayment(id)
                  await mutate()
                  setMessage('تم تأكيد الدفع')
                } catch (e) {
                  setMessage(e instanceof Error ? e.message : 'فشل التأكيد')
                }
              }}
            >
              تأكيد الدفع
            </Button>
          )}
          {message && <p className="mt-2 text-sm">{message}</p>}
          <Link href="/private-events" className="mt-3 inline-block text-sm">العودة للقائمة</Link>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="السجل الزمني" />
        <CardBody>
          {timeline.length === 0 ? <p>لا أحداث بعد.</p> : (
            <ul className="space-y-2 text-sm">
              {timeline.map((event) => (
                <li key={String(event.id)}>
                  {String(event.createdAt)} · {String(event.actorType)} · {String(event.action)} · {String(event.fromStatus ?? '—')} → {String(event.toStatus ?? '—')}
                  {event.note ? ` · ${String(event.note)}` : ''}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  )
}
