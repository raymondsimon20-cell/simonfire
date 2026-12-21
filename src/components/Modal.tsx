import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

const openDialogs:HTMLDivElement[]=[]
let previousOverflow=''
const focusableSelector='button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 'max-w-md',
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  width?: string
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose }, [onClose])
  useEffect(() => {
    if (!open || !dialogRef.current) return
    const dialog=dialogRef.current
    const previous=document.activeElement as HTMLElement|null
    if(!openDialogs.length){previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden'}
    openDialogs.push(dialog)
    const isTop=()=>openDialogs.at(-1)===dialog
    const controls=()=>Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter(el=>el.tabIndex>=0&&el.getClientRects().length>0&&!el.closest('[inert]'))
    const focusFirst=()=>{const input=controls().find(el=>el.matches('input,textarea,select'));(input??controls()[0]??dialog).focus()}
    const timer=window.setTimeout(()=>{if(isTop()&&!dialog.contains(document.activeElement))focusFirst()},0)
    const key=(event:KeyboardEvent)=>{
      if(!isTop())return
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onCloseRef.current();return}
      if(event.key!=='Tab')return
      const items=controls(),first=items[0],last=items.at(-1),active=document.activeElement
      if(!first){event.preventDefault();dialog.focus();return}
      if(event.shiftKey&&(active===first||!dialog.contains(active)||active===dialog)){event.preventDefault();last!.focus()}
      else if(!event.shiftKey&&(active===last||!dialog.contains(active)||active===dialog)){event.preventDefault();first.focus()}
    }
    const containFocus=(event:FocusEvent)=>{if(isTop()&&event.target instanceof Node&&!dialog.contains(event.target))focusFirst()}
    document.addEventListener('keydown',key)
    document.addEventListener('focusin',containFocus)
    return ()=>{
      window.clearTimeout(timer)
      document.removeEventListener('keydown',key);document.removeEventListener('focusin',containFocus)
      const wasTop=isTop(),index=openDialogs.indexOf(dialog)
      if(index>=0)openDialogs.splice(index,1)
      if(!openDialogs.length)document.body.style.overflow=previousOverflow
      if(wasTop){const top=openDialogs.at(-1);if(previous?.isConnected&&(!top||top.contains(previous)))previous.focus();else top?.focus()}
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`relative z-10 w-full ${width} max-h-[90vh] overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl fadein`}
      >
        <button
          onClick={onClose}
          className="absolute right-4 top-4 text-faint hover:text-ink"
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
        <h2 className="text-xl font-bold">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        <div className="mt-5">{children}</div>
        {footer && <div className="mt-6 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
