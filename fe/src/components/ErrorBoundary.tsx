import { Component, type ReactNode } from 'react'
import { EmptyState } from './ui/EmptyState'
import { Button } from './ui/Button'
import { isMissingChunkError, reloadOnceForNewVersion } from '../lib/chunk-reload'

type Props = {
  children: ReactNode
  /** Đổi giá trị (VD sang trang khác) thì thử hiện lại nội dung. */
  resetKey?: string
}
type State = { failed: boolean; missingChunk: boolean; reloading: boolean; resetKey: string | undefined }

/**
 * Lỗi khi hiện trang → thông báo + nút "Tải lại", thay vì cả màn hình trắng.
 * Tab mở từ trước lần deploy mới: file của trang đã đổi tên nên tải không được → tự tải lại web một lần.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, missingChunk: false, reloading: false, resetKey: this.props.resetKey }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { failed: true, missingChunk: isMissingChunkError(error) }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey === state.resetKey) return null
    return { failed: false, missingChunk: false, reloading: false, resetKey: props.resetKey }
  }

  componentDidCatch(error: unknown): void {
    if (isMissingChunkError(error) && reloadOnceForNewVersion()) this.setState({ reloading: true })
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    if (this.state.reloading) {
      return (
        <div className="grid min-h-[40vh] place-items-center text-sm text-ink-muted" role="status">
          Đang tải bản mới…
        </div>
      )
    }
    return (
      <div role="alert" className="grid min-h-[60vh] place-items-center p-6">
        <EmptyState
          title={this.state.missingChunk ? 'Web vừa có bản mới hoặc mạng chập chờn' : 'Trang này gặp lỗi khi hiển thị'}
          description={
            this.state.missingChunk
              ? 'Chưa tải được trang này. Kiểm tra mạng rồi bấm Tải lại.'
              : 'Bấm Tải lại để thử lần nữa. Nếu vẫn lỗi, báo Admin kèm tên trang đang mở.'
          }
          action={<Button onClick={() => window.location.reload()}>Tải lại</Button>}
        />
      </div>
    )
  }
}
