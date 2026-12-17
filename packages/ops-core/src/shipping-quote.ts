import { asRecord, pickNumber, pickString } from './parse'

/** Báo giá vận chuyển cho một nhóm đơn (`GET /shipping/quote/:groupId`). */
export type ShippingServiceQuote = {
  carrierCode: string
  carrierName: string
  serviceCode: string
  serviceName: string
  etaMinDays: number
  etaMaxDays: number
  totalCostVnd: number
  isSample: boolean
  isLive: boolean
  unavailableReason: string | null
  assumptions: string[]
}

export type ShippingGroupQuote = {
  quotes: ShippingServiceQuote[]
  recommended: { carrierCode: string; serviceCode: string } | null
}

export function mapGroupQuote(res: unknown): ShippingGroupQuote {
  const row = asRecord(res)
  const quotes = Array.isArray(row?.quotes)
    ? row.quotes.flatMap((item): ShippingServiceQuote[] => {
        const quote = asRecord(item)
        if (!quote) return []
        const carrierCode = pickString(quote.carrierCode)
        const serviceCode = pickString(quote.serviceCode)
        if (!carrierCode || !serviceCode) return []
        const assumptions = Array.isArray(quote.assumptions)
          ? quote.assumptions.filter((line): line is string => typeof line === 'string')
          : []
        return [
          {
            carrierCode,
            carrierName: pickString(quote.carrierName) || carrierCode,
            serviceCode,
            serviceName: pickString(quote.serviceName) || serviceCode,
            etaMinDays: pickNumber(quote.etaMinDays),
            etaMaxDays: pickNumber(quote.etaMaxDays),
            totalCostVnd: pickNumber(quote.totalCostVnd),
            isSample: quote.isSample === true,
            isLive: quote.isLive === true,
            unavailableReason:
              typeof quote.unavailableReason === 'string' && quote.unavailableReason
                ? quote.unavailableReason
                : null,
            assumptions,
          },
        ]
      })
    : []
  const recommended = asRecord(row?.recommended)
  return {
    quotes,
    recommended:
      recommended && pickString(recommended.carrierCode) && pickString(recommended.serviceCode)
        ? {
            carrierCode: pickString(recommended.carrierCode),
            serviceCode: pickString(recommended.serviceCode),
          }
        : null,
  }
}
