import { useMemo } from 'react'
import { pictoFor } from '../lib/pictos.ts'

/** Emoji passend zum Zutatennamen, sonst der Anfangsbuchstabe auf einer Kachel */
export function Picto({ name }: { name: string }) {
  const emoji = useMemo(() => pictoFor(name), [name])
  return (
    <span className={`picto ${emoji ? '' : 'is-letter'}`} aria-hidden="true">
      {emoji ?? name.trim().charAt(0).toUpperCase()}
    </span>
  )
}
