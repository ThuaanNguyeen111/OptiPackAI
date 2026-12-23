type Props = {
  amount: number
  /** true = cửa hàng đã hoàn; false = số dự kiến, yêu cầu đang xử lý. */
  done: boolean
  note: string
}

/** 23/12/2026 — tiền hoàn của yêu cầu trả hàng (không gồm phí vận chuyển). */
export function RefundSummary({ amount, done, note }: Props) {
  return <div className={done ? 'refund-summary done' : 'refund-summary'} role="status">
    <div className="refund-summary-line"><span>{done ? 'Đã hoàn tiền' : 'Số tiền dự kiến hoàn'}</span><strong>{amount.toLocaleString('en-US')}₫</strong></div>
    <p>{note}</p>
  </div>
}
