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
  /** [Schritttext, Namen aller Timer darin] */
  const check = (cases: [string, string[]][]) => {
    for (const [text, expected] of cases) expect(names(text), text).toEqual(expected)
  }

  it('die Tätigkeit hinter der Zeitangabe', () => {
    check([
      ['Linsen zugeben und 20 Minuten köcheln lassen.', ['Köcheln lassen']],
      ['Brötchen formen und 20 Minuten bei 200 °C backen.', ['Bei 200 °C backen']],
      ['Herausnehmen und mindestens 8 Stunden im Kühlschrank kalt stellen.', ['Im Kühlschrank kalt stellen']],
      ['Den Bräter verschließen und für 1 Stunde in den Backofen geben.', ['In den Backofen geben']],
      ['In den letzten 5 Minuten die Oliven dazugeben.', ['Die Oliven dazugeben']],
      ['Eier 7 Min. kochen', ['Eier kochen']],
      // Komma hinter dem Verb: dahinter beginnt eine andere Tätigkeit
      ['Teig 2 Stunden gehen lassen, über Nacht kühl stellen.', ['Teig gehen lassen']],
      ['Fleisch 5 Minuten anbraten, unter Rühren Mehl darüberstäuben.', ['Fleisch anbraten']],
      // Schrägstrich, Prozent, Anführungszeichen
      ['Im vorgeheizten Ofen 45 Minuten bei 180 °C Ober-/Unterhitze backen.', ['Bei 180 °C Ober-/Unterhitze backen']],
      ['Den Teig 30 Min. bei 50 % Leistung garen.', ['Den Teig bei 50 % Leistung garen']],
      ['Die Kartoffeln ca. 40 Min. „knusprig“ backen.', ['Die Kartoffeln knusprig backen']],
      ['Thermomix: 5 Min./Stufe 2 dünsten.', ['Stufe 2 dünsten']],
    ])
  })

  it('davor das Objekt vom Anfang des Satzteils', () => {
    check([
      ['Teig 2 Stunden gehen lassen.', ['Teig gehen lassen']],
      ['Ofen ausschalten und den Kuchen bei geschlossener Tür 2 Stunden im Ofen lassen.', ['Den Kuchen im Ofen lassen']],
      ['Öl erhitzen und den übrigen Knoblauch 1 Minute anbraten.', ['Den übrigen Knoblauch anbraten']],
      ['Nudeln in reichlich kochendem Salzwasser 1–2 Minuten garen, abgießen.', ['Nudeln garen']],
      ['Danach den Reis mit Wasser bedeckt für 30 Minuten ruhen lassen.', ['Den Reis ruhen lassen']],
    ])
  })

  it('kein Objekt bei Aufzählungen und Wörtern, die keins sind', () => {
    check([
      ['Zwiebel, Knoblauch und das übrige Gemüse ca. 5 Minuten anbraten.', ['Anbraten']],
      ['Knoblauch, Ingwer und Chilis 2 Minuten mitbraten.', ['Mitbraten']],
      ['Zwiebeln oder Schalotten 5 Minuten dünsten.', ['Dünsten']],
      ['Zugedeckt ca. 1 Stunde gehen lassen, bis sich das Volumen verdoppelt hat.', ['Gehen lassen']],
      ['Im vorgeheizten Backofen bei 200 °C 30–40 Minuten backen.', ['Backen']],
      ['Weitere 30 Minuten ruhen lassen.', ['Ruhen lassen']],
      ['Ca. 30 Minuten backen, bis das Brot hohl klingt.', ['Backen']],
    ])
  })

  it('lange Tätigkeiten: nur der Kern', () => {
    check([
      ['Den Reis ca. 18 Minuten unter häufigem Rühren schwach köcheln lassen.', ['Den Reis köcheln lassen']],
      ['Abgedeckt 2–3 Stunden bei Raumtemperatur bis zur Vollreife gehen lassen.', ['Gehen lassen']],
      ['Eier zugeben und ca. 10 Minuten zu einem glatten, geschmeidigen Teig kneten.', ['Teig kneten']],
      ['Mehl mischen und ca. 10 Minuten zu einem glatten, festen Teig kneten.', ['Zu einem glatten, festen Teig kneten']],
      ['Die Dönersoße für mindestens 30 Minuten im Kühlschrank durchziehen lassen.', ['Die Dönersoße durchziehen lassen']],
      ['Den Kuchen 45 Minuten bei 180 °C Ober-/Unterhitze backen.', ['Den Kuchen backen']],
      // nie zwei Nomen hintereinander
      ['Die Sahne 3 Minuten mit dem Handrührgerät zu steifem Schnee schlagen.', ['Schnee schlagen']],
      ['Eiweiß 3 Minuten zu steifem, glänzendem Schnee schlagen.', ['Schnee schlagen']],
    ])
  })

  it('Klammern, Füllwörter und Abkürzungen', () => {
    check([
      ['Nudeln übergießen, 2–3 Minuten (oder nach Packungsangabe) ziehen lassen – nicht zu weich.', ['Ziehen lassen']],
      ['Gemüse auf kleiner Flamme langsam (mind. 30 Minuten) darin garen, bis es weich ist.', ['Gemüse darin garen']],
      ['Pilze zwei bis drei Minuten lang goldbraun anbraten.', ['Pilze goldbraun anbraten']],
      ['Abgedeckt ca. 2 Stunden bei ca. 25 °C ruhen lassen.', ['Bei 25 °C ruhen lassen']],
      ['Auf der 2. Schiene bei 160 °C 25 Minuten backen.', ['Backen']],
      ['Milch zugießen und aufkochen. 10 Minuten bei kleiner Hitze köcheln lassen.', ['Bei kleiner Hitze köcheln lassen']],
      ['Teig 40 Min. ruhen lassen. Danach ausrollen.', ['Teig ruhen lassen']],
    ])
  })

  it('mehrere Zeitangaben: jede ihre eigene Tätigkeit', () => {
    check([
      ['15 Minuten bei 220 °C backen, dann auf 135 °C herunterschalten und 1 Stunde weiterbacken.', ['Bei 220 °C backen', 'Weiterbacken']],
      ['Reis aufkochen, zugedeckt 15 Minuten köcheln und anschließend 10 Minuten zugedeckt ruhen lassen.', ['Köcheln', 'Zugedeckt ruhen lassen']],
      ['Nudeln 10 Minuten kochen und die Sauce 5 Minuten köcheln lassen.', ['Nudeln kochen', 'Die Sauce köcheln lassen']],
      ['Teig 10 Min. kneten, 5 Min. ruhen lassen.', ['Teig kneten', 'Ruhen lassen']],
      // gleiche Namen im selben Schritt werden durchgezählt
      ['Von jeder Seite 3 Minuten braten, wenden und weitere 3 Minuten braten.', ['Braten', 'Braten (2)']],
      ['Die Teiglinge weitere 4–6 Stunden bei Raumtemperatur (oder 24 Stunden im Kühlschrank) reifen lassen.', ['Die Teiglinge reifen lassen', '']],
    ])
  })

  it('leer, wenn hinter der Zeit keine Tätigkeit steht – dann heißt der Timer „Schritt N“', () => {
    check([
      ['20 Minuten.', ['']],
      ['So lange köcheln lassen, bis die Soße eingedickt ist, das dauert etwa fünf bis zehn Minuten.', ['']],
      ['So fortfahren, bis der Reis gar ist (ca. 15–20 Minuten).', ['']],
      ['Ideal wären ca. 5 Stunden. Mindestens 2 Stunden sollte sie aber köcheln.', ['', '']],
      ['Notiz: Schiene 2, 150–170°, 25–35 Min. (gestrichen: Schiene 1, 170 °C, ca. 1 Std.).', ['', '']],
      ['Dann noch 2 Minuten.', ['']],
    ])
  })

  it('englisch: der Satzteil vor der Zeitangabe', () => {
    check([
      ['Simmer for 20 minutes, stirring occasionally.', ['Simmer']],
      ['Preheat the oven to 180°C. Bake in the preheated oven for 25 minutes until golden brown.', ['Bake in the preheated oven']],
      ['Let the dough rest for 1 hour.', ['Let the dough rest']],
      // ohne eindeutige Wörter: kein deutsches Verb dahinter, also englisch
      ['Simmer 10 min.', ['Simmer']],
      ['Bake 25 min.', ['Bake']],
    ])
  })
})
