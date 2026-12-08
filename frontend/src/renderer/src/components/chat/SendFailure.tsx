import { RotateCcw } from 'lucide-react'

/** 终端风未送达提示：整行同字同色，循环符号即 Retry */
export function SendFailure({ onRetry }: { onRetry: () => void }): React.JSX.Element {
  return (
    <div className="send-failure">
      <button
        type="button"
        className="send-failure__retry"
        aria-label="Retry"
        title="Retry"
        onClick={onRetry}
      >
        <RotateCcw size={13} aria-hidden="true" />
      </button>
      <span className="send-failure__text">MESSAGE NOT DELIVERED</span>
      <span className="send-failure__sep" aria-hidden="true">
        ·
      </span>
      <button type="button" className="send-failure__link" onClick={onRetry}>
        Retry
      </button>
    </div>
  )
}
