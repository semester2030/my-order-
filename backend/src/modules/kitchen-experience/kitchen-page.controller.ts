import { Controller, Get, Header, Param, Res } from '@nestjs/common';
import { Response } from 'express';
import * as QRCode from 'qrcode';
import { KitchenExperienceService } from './kitchen-experience.service';

@Controller()
export class KitchenPageController {
  constructor(private readonly service: KitchenExperienceService) {}

  @Get('k/:slug/qr.svg')
  @Header('Content-Type', 'image/svg+xml; charset=utf-8')
  async qr(@Param('slug') slug: string, @Res() res: Response) {
    const vendor = await this.service.findBySlug(slug);
    if (!vendor) {
      res.status(404).send('missing');
      return;
    }
    const url = this.service.absoluteShareUrl(vendor.kitchenSlug || vendor.id);
    const payload = url.startsWith('http')
      ? url
      : `http://127.0.0.1:3001/k/${vendor.kitchenSlug || vendor.id}`;
    const svg = await QRCode.toString(payload, { type: 'svg', margin: 1, width: 240 });
    res.status(200).send(svg);
  }

  @Get('k/:slug')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async page(@Param('slug') slug: string, @Res() res: Response) {
    const vendor = await this.service.findBySlug(slug);
    if (!vendor) {
      res.status(404).send(this.html('المطبخ غير موجود', 'تحقق من الرابط أو الرمز.'));
      return;
    }
    const scene = await this.service.getPublicScene(vendor.id);
    const shareUrl = this.service.absoluteShareUrl(vendor.kitchenSlug || vendor.id);
    if (!scene.enabled) {
      res
        .status(200)
        .send(
          this.html(
            vendor.tradeName || vendor.name,
            'هذا المطبخ ما زال على واجهته الحالية. تجربة المشهد الجديدة غير مفعّلة له.',
          ),
        );
      return;
    }
    if (scene.suspended) {
      res
        .status(200)
        .send(this.html(scene.name, 'هذا المطبخ موقوف حاليًا ولا يستقبل طلبات جديدة.'));
      return;
    }
    const circles = (scene.circles || [])
      .map((circle: { nameAr: string; offers: { name: string }[] }) => {
        const offers = circle.offers.map((offer) => `<li>${escapeHtml(offer.name)}</li>`).join('');
        return `<section><h2>${escapeHtml(circle.nameAr)}</h2><ul>${offers}</ul></section>`;
      })
      .join('');
    res.status(200).send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${escapeHtml(scene.name)}</title>
  <style>
    body { font-family: sans-serif; margin: 0; background: #f6f3ee; color: #1c1916; }
    main { max-width: 42rem; margin: 0 auto; padding: 1.25rem; }
    h1 { margin-top: 0; }
    img.qr { width: 180px; height: 180px; background: #fff; }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtml(scene.name)}</h1>
    <p>رابط المطبخ الثابت. افتح تطبيق العميل لمتابعة الطلب.</p>
    <p dir="ltr">${escapeHtml(shareUrl)}</p>
    <p><a href="matbakhbeit://app/k/${escapeHtml(vendor.kitchenSlug || vendor.id)}">افتح في تطبيق مطبخ البيت</a></p>
    <p><img class="qr" alt="رمز المطبخ" src="/k/${escapeHtml(vendor.kitchenSlug || vendor.id)}/qr.svg"/></p>
    ${circles}
  </main>
</body>
</html>`);
  }

  private html(title: string, message: string) {
    return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${escapeHtml(title)}</title></head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main></body></html>`;
  }
}

function escapeHtml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
