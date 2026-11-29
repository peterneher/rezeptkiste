import { describe, expect, it } from 'vitest'
import { httpUrl } from '../../src/lib/url.ts'

describe('httpUrl', () => {
  it('akzeptiert http(s)-Adressen', () => {
    expect(httpUrl('https://www.chefkoch.de/rezept/1')?.hostname).toBe('www.chefkoch.de')
    expect(httpUrl(' http://example.org ')?.href).toBe('http://example.org/')
  })

  it.each([
    ['Omas Kochbuch, S. 42'],
    ['javascript:alert(1)'],
    ['data:text/html,<b>x</b>'],
    ['chefkoch.de/rezept'],
    [''],
    [undefined],
  ])('lehnt %s ab, ohne zu werfen', (input) => {
    expect(httpUrl(input)).toBeUndefined()
  })
})
