'use client'

import { useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { PageHeader } from '@/components/ui/PageHeader'
import { Card, CardHeader } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table'
import { EmptyState } from '@/components/ui/EmptyState'
import { fetchPrivateEventRequests } from '@/lib/api/client'

export default function PrivateEventsPage() {
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [vendorId, setVendorId] = useState('')
  const { data, error, isLoading, mutate } = useSWR(
    ['/admin/private-event-requests', q, status, vendorId],
    () => fetchPrivateEventRequests({ q, status, vendorId, limit: 50 }),
  )
  const items = data?.items ?? []

  return (
    <>
      <PageHeader title="حجوزات البوفيه والمناسبات" description="بحث برقم الحجز وتصفية بالمطبخ والحالة" />
      <Card className="mb-4">
        <CardHeader title="تصفية" />
        <div className="flex flex-wrap gap-3 p-4">
          <input className="rounded-md border px-3 py-2" placeholder="رقم الحجز أو اسم المطبخ" value={q} onChange={(e) => setQ(e.target.value)} />
          <input className="rounded-md border px-3 py-2" placeholder="معرّف المطبخ" value={vendorId} onChange={(e) => setVendorId(e.target.value)} />
          <select className="rounded-md border px-3 py-2" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">كل الحالات</option>
            <option value="pending">بانتظار رد المطبخ</option>
            <option value="accepted">مقبول</option>
            <option value="quoted">عرض سعر</option>
            <option value="payment_pending">بانتظار الدفع</option>
            <option value="confirmed">مؤكد</option>
            <option value="ready">جاهز</option>
            <option value="handed_over">تم التسليم</option>
            <option value="completed">مكتمل</option>
            <option value="rejected">مرفوض</option>
            <option value="cancelled">ملغى</option>
          </select>
          <Button variant="outline" size="sm" onClick={() => void mutate()}>تحديث</Button>
        </div>
      </Card>
      <Card>
        <CardHeader title="الطلبات" description={`عدد: ${items.length}`} />
        {isLoading ? (
          <div className="p-4 text-text-secondary">جاري التحميل...</div>
        ) : error ? (
          <div className="p-4 text-error">{error.message}</div>
        ) : items.length === 0 ? (
          <EmptyState title="لا حجوزات" description="تظهر هنا طلبات private-event-requests." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>رقم الحجز</TableHead>
                <TableHead>المطبخ</TableHead>
                <TableHead>الباقة</TableHead>
                <TableHead>الوحدة</TableHead>
                <TableHead>الحالة</TableHead>
                <TableHead>المطلوب منه التصرف</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={String(item.id)}>
                  <TableCell className="font-mono text-xs">
                    <Link href={`/private-events/${item.id}`}>{String(item.id)}</Link>
                  </TableCell>
                  <TableCell>{String(item.vendorName ?? '—')}</TableCell>
                  <TableCell>{String(item.offerTitle ?? '—')}</TableCell>
                  <TableCell>{String(item.offerUnit ?? '—')}</TableCell>
                  <TableCell><Badge variant="info">{String(item.status)}</Badge></TableCell>
                  <TableCell>{String(item.nextActor ?? '—')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  )
}
