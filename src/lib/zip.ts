// Minimaler ZIP-Schreiber (ohne Kompression, „stored“) für den Export.
// Bilder sind ohnehin JPEGs, die Texte klein – Kompression lohnt sich kaum und so braucht es
// keine zusätzliche Bibliothek. Dateinamen als UTF-8 (Flag 0x0800), damit Umlaute ankommen.

export interface ZipEntry {
  path: string
  data: Uint8Array | string
}

let crcTable: Uint32Array | undefined

export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** Datum und Uhrzeit im DOS-Format (lokale Zeit, 2-Sekunden-Schritte, ab 1980) */
function dosTime(d: Date) {
  const year = Math.max(1980, d.getFullYear())
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  }
}

const UTF8 = 0x0800

/** ZIP-Archiv aus Dateien bauen; Pfade mit „/“ (Ordner entstehen beim Entpacken von selbst) */
export function createZip(entries: ZipEntry[], modified = new Date()): Blob {
  const enc = new TextEncoder()
  const { time, date } = dosTime(modified)
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0

  for (const e of entries) {
    const name = enc.encode(e.path.replace(/^\/+/, ''))
    const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data
    const crc = crc32(data)

    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true) // benötigte Version 2.0
    lv.setUint16(6, UTF8, true)
    lv.setUint16(8, 0, true) // stored
    lv.setUint16(10, time, true)
    lv.setUint16(12, date, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, data.length, true)
    lv.setUint16(26, name.length, true)
    lv.setUint16(28, 0, true)
    local.set(name, 30)

    const dir = new Uint8Array(46 + name.length)
    const dv = new DataView(dir.buffer)
    dv.setUint32(0, 0x02014b50, true)
    dv.setUint16(4, 20, true)
    dv.setUint16(6, 20, true)
    dv.setUint16(8, UTF8, true)
    dv.setUint16(10, 0, true)
    dv.setUint16(12, time, true)
    dv.setUint16(14, date, true)
    dv.setUint32(16, crc, true)
    dv.setUint32(20, data.length, true)
    dv.setUint32(24, data.length, true)
    dv.setUint16(28, name.length, true)
    // Extra, Kommentar, Datenträger, Attribute: alles 0
    dv.setUint32(42, offset, true)
    dir.set(name, 46)

    parts.push(local, data)
    central.push(dir)
    offset += local.length + data.length
  }

  const dirSize = central.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, dirSize, true)
  ev.setUint32(16, offset, true)

  return new Blob([...parts, ...central, end] as BlobPart[], { type: 'application/zip' })
}
