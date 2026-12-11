import { describe, expect, it } from 'vitest'
import { findDurations, formatClock, splitDurations, timerName } from '../../src/lib/durations.ts'

const secs = (text: string) => findDurations(text).map((d) => d.seconds)
const texts = (text: string) => findDurations(text).map((d) => d.text)
/** Namen aller Timer im Text, in Reihenfolge */
const names = (text: string) => findDurations(text).map((d) => timerName(text, d))

describe('findDurations', () => {
  it('erkennt Minuten, Stunden und Sekunden', () => {
    expect(secs('Linsen zugeben und 20 Minuten köcheln.')).toEqual([1200])
    expect(secs('Teig 2 Stunden gehen lassen.')).toEqual([7200])
    expect(secs('30 Sekunden rühren')).toEqual([30])
    expect(secs('1 Minute ruhen lassen')).toEqual([60])
    expect(secs('Bake for 25 minutes.')).toEqual([1500])
    expect(secs('Simmer for 1 hour.')).toEqual([3600])
  })

  it('erkennt Abkürzungen', () => {
    expect(texts('10 Min. backen')).toEqual(['10 Min.'])
    expect(secs('ca. 1 Std. ruhen')).toEqual([3600])
    expect(secs('2 h schmoren, dann 15min offen')).toEqual([7200, 900])
    expect(secs('45 Sek. pürieren')).toEqual([45])
    expect(secs('cook 3 mins, rest 2 hrs')).toEqual([180, 7200])
  })

  it('Dezimalzahlen und Brüche', () => {
    expect(secs('1,5 Stunden')).toEqual([5400])
    expect(secs('1.5 hours')).toEqual([5400])
    expect(secs('½ Stunde')).toEqual([1800])
    expect(secs('1 ½ Stunden')).toEqual([5400])
    expect(secs('1 1/2 Stunden')).toEqual([5400])
    expect(secs('3/4 Stunde')).toEqual([2700])
    expect(secs('⅛ Stunde')).toEqual([450])
    expect(secs('1,5 ½ Stunden')).toEqual([7200])
  })

  it('Zahlwörter', () => {
    expect(secs('eine Stunde ziehen lassen')).toEqual([3600])
    expect(secs('nach zwei Minuten wenden')).toEqual([120])
    expect(secs('fünfzehn Minuten')).toEqual([900])
    expect(secs('eine halbe Stunde')).toEqual([1800])
    expect(secs('nach einer halben Stunde')).toEqual([1800])
    expect(secs('eine Viertelstunde')).toEqual([900])
    expect(secs('eine Dreiviertelstunde')).toEqual([2700])
    expect(secs('anderthalb Stunden')).toEqual([5400])
    expect(secs('rest for an hour')).toEqual([3600])
    expect(secs('half an hour')).toEqual([1800])
    expect(secs('ten minutes')).toEqual([600])
  })

  it('Spannen: der kleinere Wert', () => {
    expect(secs('5–7 Minuten')).toEqual([300])
    expect(secs('20-25 Min.')).toEqual([1200])
    expect(secs('10 bis 12 Minuten')).toEqual([600])
    expect(secs('ein bis zwei Stunden')).toEqual([3600])
    expect(secs('8 to 10 minutes')).toEqual([480])
    expect(texts('5 – 7 Minuten garen')).toEqual(['5 – 7 Minuten'])
  })

  it('fasst „1 Std. 30 Min.“ zusammen', () => {
    expect(findDurations('1 Std. 30 Min. backen')).toEqual([{ start: 0, end: 14, text: '1 Std. 30 Min.', seconds: 5400 }])
    expect(secs('1 Stunde und 20 Minuten')).toEqual([4800])
    expect(secs('1 hour, 15 minutes')).toEqual([4500])
    // aber nicht zwei getrennte Angaben
    expect(secs('20 Minuten backen, dann 10 Minuten ruhen')).toEqual([1200, 600])
    expect(secs('10 Minuten und 2 Stunden')).toEqual([600, 7200])
  })

  it('ignoriert alles ohne Zeiteinheit', () => {
    expect(findDurations('Brötchen formen und bei 200 °C backen.')).toEqual([])
    expect(findDurations('ein paar Minuten warten')).toEqual([])
    expect(findDurations('Teig über Nacht reifen lassen.')).toEqual([])
    expect(findDurations('2 EL Öl erhitzen')).toEqual([])
    expect(findDurations('Minute für Minute')).toEqual([])
    expect(findDurations('mindestens 0 Minuten')).toEqual([])
    expect(findDurations('Ahornsirup und Mehl')).toEqual([])
  })

  it('erkennt keine Zahlen mitten in Wörtern oder Zahlen', () => {
    expect(findDurations('Typ405 min')).toEqual([])
    expect(texts('Ofen 1,5 Stunden')).toEqual(['1,5 Stunden'])
    expect(findDurations('Schritt5h')).toEqual([])
  })

  it('verwirft unplausibel lange Dauern', () => {
    expect(findDurations('3 Tage marinieren, 100 Stunden')).toEqual([])
  })

  it('liefert die Position im Text', () => {
    const text = 'Brötchen formen und 20 Minuten bei 200 °C backen.'
    const [d] = findDurations(text)
    expect(text.slice(d.start, d.end)).toBe('20 Minuten')
  })
})

describe('splitDurations', () => {
  it('zerlegt den Text in Text und Zeitangaben', () => {
    const parts = splitDurations('Teig 2 Stunden gehen lassen, dann 10 Min. backen')
    expect(parts.map((p) => (typeof p === 'string' ? p : `[${p.text}]`)).join('')).toBe('Teig [2 Stunden] gehen lassen, dann [10 Min.] backen')
    expect(splitDurations('ohne Zeit')).toEqual(['ohne Zeit'])
  })
})

describe('formatClock', () => {
  it('Minuten:Sekunden, ab einer Stunde mit Stunden', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(59_001)).toBe('1:00')
    expect(formatClock(9 * 60_000 + 5_000)).toBe('9:05')
    expect(formatClock(3_723_000)).toBe('1:02:03')
    expect(formatClock(-500)).toBe('0:00')
  })
})

describe('timerName', () => {
  it('nimmt den Satz ohne die Zeitangabe', () => {
    expect(names('Teig 2 Stunden gehen lassen.')).toEqual(['Teig gehen lassen'])
    expect(names('Brötchen formen und 20 Minuten bei 200 °C backen.')).toEqual(['Brötchen formen und bei 200 °C backen'])
    expect(names('Kartoffeln, Möhren und Sellerie 20 Minuten kochen.')).toEqual(['Kartoffeln, Möhren und Sellerie kochen'])
    expect(names('Bake for 25 minutes until golden.')).toEqual(['Bake until golden'])
  })

  it('nur der Satz mit der Zeitangabe', () => {
    expect(names('Ofen auf 200 °C vorheizen. Kuchen ca. 40 Min. backen. Auskühlen lassen.')).toEqual(['Kuchen backen'])
    expect(names('Für die Sauce: Zwiebeln 5 Min. in Butter dünsten')).toEqual(['Zwiebeln in Butter dünsten'])
    expect(names('Teig 40 Min. ruhen lassen. Danach ausrollen.')).toEqual(['Teig ruhen lassen'])
    expect(names('Ofen vorheizen.\nTeig 1 Std. backen')).toEqual(['Teig backen'])
  })

  it('Abkürzungen beenden keinen Satz', () => {
    expect(names('Gemüse, z. B. Möhren, ca. 10 Min. dünsten')).toEqual(['Gemüse, z. B. Möhren, dünsten'])
    expect(names('Bei 180 °C ca. 25–30 Min. backen.')).toEqual(['Bei 180 °C backen'])
    expect(names('Die 2. Hälfte 10 Minuten mitkochen.')).toEqual(['Die 2. Hälfte mitkochen'])
    expect(names('Mit 1 Pck. Vanillezucker 30 Min. ziehen lassen.')).toEqual(['Mit 1 Pck. Vanillezucker ziehen lassen'])
    // Spanne mit Gedankenstrich trennt nichts
    expect(names('Kartoffeln schälen und 20 – 25 Minuten kochen.')).toEqual(['Kartoffeln schälen und kochen'])
  })

  it('lässt Füllwörter um die Zeitangabe weg', () => {
    expect(names('Nach 10 Minuten umrühren.')).toEqual(['Umrühren'])
    expect(names('Für weitere ca. 5 Minuten köcheln lassen.')).toEqual(['Köcheln lassen'])
    expect(names('10 Minuten lang kräftig rühren')).toEqual(['Kräftig rühren'])
    expect(names('In den letzten 10 Minuten ohne Deckel garen.')).toEqual(['Ohne Deckel garen'])
    expect(names('Im Ofen (ca. 20 Min.) goldbraun backen.')).toEqual(['Im Ofen goldbraun backen'])
    expect(names('Dann 1 Stunde und 30 Minuten schmoren.')).toEqual(['Schmoren'])
    expect(names('Von beiden Seiten je 3 Minuten braten.')).toEqual(['Von beiden Seiten braten'])
    expect(names('Im Kühlschrank über Nacht oder mindestens 8 Stunden marinieren.')).toEqual(['Im Kühlschrank über Nacht marinieren'])
    expect(names('Bake in the oven for 30 minutes or until golden brown.')).toEqual(['Bake in the oven until golden brown'])
  })

  it('mehrere Zeitangaben: jeweils der eigene Teilsatz, nie zwei gleiche Namen', () => {
    const cases: [string, string[]][] = [
      ['Den Reis 20 Minuten im Ofen, das Gemüse 10 Minuten in der Pfanne garen.', ['Den Reis im Ofen', 'Das Gemüse in der Pfanne garen']],
      ['Zuerst 5 Minuten bei starker Hitze, dann 20 Minuten bei schwacher Hitze köcheln.', ['Zuerst bei starker Hitze', 'Bei schwacher Hitze köcheln']],
      ['Die Kartoffeln 20 Minuten und die Möhren 10 Minuten kochen.', ['Die Kartoffeln', 'Die Möhren kochen']],
      ['Fleisch anbraten (ca. 5 Min.), dann 1 Std. schmoren.', ['Fleisch anbraten', 'Schmoren']],
      ['Bei Umluft 160 °C 20 Min., bei Ober-/Unterhitze 180 °C 25 Min. backen.', ['Bei Umluft 160 °C', 'Bei Ober-/Unterhitze 180 °C backen']],
      // nicht zu trennen: lieber „Schritt N“ als zweimal derselbe Name
      ['Teig 10 Min. kneten 5 Min. ruhen lassen.', ['', '']],
    ]
    for (const [text, expected] of cases) expect(names(text), text).toEqual(expected)
    expect(names('Nudeln 10 Minuten kochen und die Sauce 5 Minuten köcheln lassen.'))
      .toEqual(['Nudeln kochen', 'Die Sauce köcheln lassen'])
    expect(names('Kartoffeln 20 Minuten kochen, abgießen und 5 Minuten ausdampfen lassen.'))
      .toEqual(['Kartoffeln kochen', 'Abgießen und ausdampfen lassen'])
  })

  it('lange Sätze: Teilsatz, sonst gekürzt', () => {
    expect(names('Den Teig abdecken und 1 Stunde an einem warmen Ort gehen lassen, bis er sich verdoppelt hat.'))
      .toEqual(['An einem warmen Ort gehen lassen'])
    expect(names('Das Fleisch scharf anbraten, herausnehmen und im Ofen bei 160 °C 2 Stunden schmoren.'))
      .toEqual(['Im Ofen bei 160 °C schmoren'])
    // in der Mitte gekürzt – das Verb am Ende bleibt
    expect(names('Den Teig zugedeckt an einem warmen Ort 1 Stunde gehen lassen, bis er sich verdoppelt hat.'))
      .toEqual(['Den Teig … gehen lassen'])
    expect(names('Die Nudeln in reichlich Salzwasser nach Packungsanweisung ca. 8–10 Minuten bissfest kochen.'))
      .toEqual(['Die Nudeln … bissfest kochen'])
    // schon das erste Wort zu lang: nur das Ende, großgeschrieben
    expect(names('Schweinefiletmedaillons in der heißen Pfanne von beiden Seiten je 3 Minuten scharf anbraten.'))
      .toEqual(['Scharf anbraten'])
    // Klammern fallen zuerst weg, dann vordere Teile bis zum Komma
    expect(names('Alles 30 Minuten bei mittlerer Hitze ziehen lassen (dabei gelegentlich umrühren).'))
      .toEqual(['Alles bei mittlerer Hitze ziehen lassen'])
    expect(names('Mindestens 30 Minuten, besser über Nacht, im Kühlschrank ruhen lassen.'))
      .toEqual(['Im Kühlschrank ruhen lassen'])
  })

  it('Aufzählungen trennen keine Teilsätze', () => {
    expect(names('Zwiebeln, Möhren und Lauch 10 Minuten dünsten.')).toEqual(['Zwiebeln, Möhren und Lauch dünsten'])
    expect(names('Die Zwiebeln, den Knoblauch und die Möhren 10 Min. dünsten.')).toEqual(['Den Knoblauch und die Möhren dünsten'])
    expect(names('Zwiebeln, Knoblauch, Paprika und Zucchini in Olivenöl 5 Minuten anbraten.'))
      .toEqual(['Zwiebeln, Knoblauch … anbraten'])
  })

  it('leer, wenn außer der Zeit nichts dasteht', () => {
    expect(names('20 Minuten.')).toEqual([''])
    expect(names('ca. 5 Min.')).toEqual([''])
    expect(names('Dann noch 2 Minuten.')).toEqual([''])
    expect(names('Und nochmal 5 Minuten.')).toEqual([''])
    expect(names('Then another 5 minutes.')).toEqual([''])
  })
})
