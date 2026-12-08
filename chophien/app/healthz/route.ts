// AOFP-378 — probe k8s: không gọi API, để storefront không bị restart khi BE đang khởi động lại.
export const dynamic = 'force-dynamic';

export function GET() {
  return new Response('ok');
}
