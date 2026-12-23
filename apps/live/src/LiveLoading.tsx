import { useEffect, useState } from 'react'
import { IndeterminateLoader, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'

export function LiveLoading({ label }: { label: string }) {
  const [visible, setVisible] = useState(() => !document.hidden)
  const [reducedMotion, setReducedMotion] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setVisible(!document.hidden)
    const updateMotion = () => setReducedMotion(preference.matches)
    document.addEventListener('visibilitychange', update)
    preference.addEventListener('change', updateMotion)
    return () => {
      document.removeEventListener('visibilitychange', update)
      preference.removeEventListener('change', updateMotion)
    }
  }, [])
  return <div className="live-loading" role="status">
    {visible && !reducedMotion && <span aria-hidden="true"><IndeterminateLoader /></span>}
    <TextView as="p" textStyle={TextStyle.META1}>{label}</TextView>
  </div>
}
