import { useEffect, useRef, useState, type ReactNode } from 'react'

// Charts are the slowest thing on a long page. Hold their space and build each
// one shortly before it scrolls into view (or before printing).
export function WhenVisible({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (visible || !ref.current) return
    const show = () => setVisible(true)
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) show() }, { rootMargin: '300px' })
    observer.observe(ref.current)
    window.addEventListener('beforeprint', show)
    return () => { observer.disconnect(); window.removeEventListener('beforeprint', show) }
  }, [visible])
  return <div ref={ref} className="h-full w-full">{visible ? children : null}</div>
}
