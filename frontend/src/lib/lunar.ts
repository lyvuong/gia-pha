/**
 * Vietnamese lunar <-> solar calendar conversion (Hồ Ngọc Đức's astronomical algorithm,
 * computed at UTC+7 — which is what makes it differ from the Chinese calendar in a few years).
 * Valid for roughly 1800–2199; outside that the result is unreliable.
 */

const TZ = 7
const PI = Math.PI
const SYNODIC = 29.530588853
const EPOCH = 2415021.076998695

export interface SolarDate {
  day: number
  month: number
  year: number
}

export interface LunarDate {
  day: number
  month: number
  year: number
  isLeapMonth: boolean
}

function jdFromDate(dd: number, mm: number, yy: number): number {
  const a = Math.floor((14 - mm) / 12)
  const y = yy + 4800 - a
  const m = mm + 12 * a - 3
  let jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045
  if (jd < 2299161) jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083
  return jd
}

function jdToDate(jd: number): SolarDate {
  let b: number
  let c: number
  if (jd > 2299160) {
    const a = jd + 32044
    b = Math.floor((4 * a + 3) / 146097)
    c = a - Math.floor((b * 146097) / 4)
  } else {
    b = 0
    c = jd + 32083
  }
  const d = Math.floor((4 * c + 3) / 1461)
  const e = c - Math.floor((1461 * d) / 4)
  const m = Math.floor((5 * e + 2) / 153)
  return {
    day: e - Math.floor((153 * m + 2) / 5) + 1,
    month: m + 3 - 12 * Math.floor(m / 10),
    year: b * 100 + d - 4800 + Math.floor(m / 10),
  }
}

/** ΔT (TT − UT) in seconds, Espenak & Meeus polynomial fits for 1900–2100. */
function deltaTSeconds(year: number): number {
  if (year < 1941) {
    const t = Math.max(year, 1920) - 1920
    return 21.2 + 0.84493 * t - 0.0761 * t * t + 0.0020936 * t ** 3
  }
  if (year < 1961) {
    const t = year - 1950
    return 29.07 + 0.407 * t - (t * t) / 233 + t ** 3 / 2547
  }
  if (year < 1986) {
    const t = year - 1975
    return 45.45 + 1.067 * t - (t * t) / 260 - t ** 3 / 718
  }
  if (year < 2005) {
    const t = year - 2000
    return 63.86 + 0.3345 * t - 0.060374 * t ** 2 + 0.0017275 * t ** 3 + 0.000651814 * t ** 4 + 0.00002373599 * t ** 5
  }
  const t = year - 2000
  return 62.92 + 0.32217 * t + 0.005589 * t * t
}

/**
 * Civil day number (Julian day, noon-based) of the new moon with index `k` (counted from
 * the 1900 epoch the rest of this file uses), as observed at UTC+7. Uses the full Meeus
 * (Astronomical Algorithms ch. 49) series: the truncated one in the classic algorithm runs
 * ~45 minutes early, which moves a month start by a day whenever the new moon falls just
 * after local midnight.
 */
function newMoonDay(kOld: number): number {
  const k = kOld - 1237 // Meeus counts from the new moon of 2000-01-06
  const dr = PI / 180
  const T = k / 1236.85
  const T2 = T * T
  const T3 = T2 * T
  const T4 = T3 * T
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4
  const E = 1 - 0.002516 * T - 0.0000074 * T2
  const M = (2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3) * dr
  const Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4) * dr
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4) * dr
  const Om = (124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3) * dr
  const s = Math.sin
  jde +=
    -0.4072 * s(Mp) +
    0.17241 * E * s(M) +
    0.01608 * s(2 * Mp) +
    0.01039 * s(2 * F) +
    0.00739 * E * s(Mp - M) -
    0.00514 * E * s(Mp + M) +
    0.00208 * E * E * s(2 * M) -
    0.00111 * s(Mp - 2 * F) -
    0.00057 * s(Mp + 2 * F) +
    0.00056 * E * s(2 * Mp + M) -
    0.00042 * s(3 * Mp) +
    0.00042 * E * s(M + 2 * F) +
    0.00038 * E * s(M - 2 * F) -
    0.00024 * E * s(2 * Mp - M) -
    0.00017 * s(Om) -
    0.00007 * s(Mp + 2 * M) +
    0.00004 * s(2 * Mp - 2 * F) +
    0.00004 * s(3 * M) +
    0.00003 * s(Mp + M - 2 * F) +
    0.00003 * s(2 * Mp + 2 * F) -
    0.00003 * s(Mp + M + 2 * F) +
    0.00003 * s(Mp - M + 2 * F) -
    0.00002 * s(Mp - M - 2 * F) -
    0.00002 * s(3 * Mp + M) +
    0.00002 * s(4 * Mp)
  const A = [
    [299.77 + 0.107408 * k - 0.009173 * T2, 0.000325],
    [251.88 + 0.016321 * k, 0.000165],
    [251.83 + 26.651886 * k, 0.000164],
    [349.42 + 36.412478 * k, 0.000126],
    [84.66 + 18.206239 * k, 0.00011],
    [141.74 + 53.303771 * k, 0.000062],
    [207.14 + 2.453732 * k, 0.00006],
    [154.84 + 7.30686 * k, 0.000056],
    [34.52 + 27.261239 * k, 0.000047],
    [207.19 + 0.121824 * k, 0.000042],
    [291.34 + 1.844379 * k, 0.00004],
    [161.72 + 24.198154 * k, 0.000037],
    [239.56 + 25.513099 * k, 0.000035],
    [331.55 + 3.592518 * k, 0.000023],
  ]
  for (const [arg, coef] of A) jde += coef * s(arg * dr)
  const year = 2000 + (jde - 2451545) / 365.25
  const jdUt = jde - deltaTSeconds(year) / 86400
  return Math.floor(jdUt + 0.5 + TZ / 24)
}

function sunLongitude(jdn: number): number {
  const T = (jdn - 2451545.5 - TZ / 24) / 36525
  const T2 = T * T
  const dr = PI / 180
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2
  const DL =
    (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M) +
    (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) +
    0.00029 * Math.sin(dr * 3 * M)
  let L = (L0 + DL) * dr
  L -= PI * 2 * Math.floor(L / (PI * 2))
  return Math.floor((L / PI) * 6)
}

/** Start (as a Julian day) of the lunar month containing the winter solstice of `yy`. */
function lunarMonth11(yy: number): number {
  const off = jdFromDate(31, 12, yy) - 2415021
  const k = Math.floor(off / SYNODIC)
  let nm = newMoonDay(k)
  if (sunLongitude(nm) >= 9) nm = newMoonDay(k - 1)
  return nm
}

function leapMonthOffset(a11: number): number {
  const k = Math.floor((a11 - EPOCH) / SYNODIC + 0.5)
  let last: number
  let i = 1
  let arc = sunLongitude(newMoonDay(k + i))
  do {
    last = arc
    i++
    arc = sunLongitude(newMoonDay(k + i))
  } while (arc !== last && i < 14)
  return i - 1
}

export function solarToLunar(day: number, month: number, year: number): LunarDate {
  const dayNumber = jdFromDate(day, month, year)
  const k = Math.floor((dayNumber - EPOCH) / SYNODIC)
  let monthStart = newMoonDay(k + 1)
  if (monthStart > dayNumber) monthStart = newMoonDay(k)
  let a11 = lunarMonth11(year)
  let b11 = a11
  let lunarYear: number
  if (a11 >= monthStart) {
    lunarYear = year
    a11 = lunarMonth11(year - 1)
  } else {
    lunarYear = year + 1
    b11 = lunarMonth11(year + 1)
  }
  const lunarDay = dayNumber - monthStart + 1
  const diff = Math.floor((monthStart - a11) / 29)
  let isLeapMonth = false
  let lunarMonth = diff + 11
  if (b11 - a11 > 365) {
    const leapDiff = leapMonthOffset(a11)
    if (diff >= leapDiff) {
      lunarMonth = diff + 10
      if (diff === leapDiff) isLeapMonth = true
    }
  }
  if (lunarMonth > 12) lunarMonth -= 12
  if (lunarMonth >= 11 && diff < 4) lunarYear -= 1
  return { day: lunarDay, month: lunarMonth, year: lunarYear, isLeapMonth }
}

/** Solar date of a lunar date, or `null` if no such lunar date exists (a month has only 29
 * or 30 days, and not every year has a leap version of every month). */
export function lunarToSolar(day: number, month: number, year: number, isLeapMonth = false): SolarDate | null {
  let a11: number
  let b11: number
  if (month < 11) {
    a11 = lunarMonth11(year - 1)
    b11 = lunarMonth11(year)
  } else {
    a11 = lunarMonth11(year)
    b11 = lunarMonth11(year + 1)
  }
  const k = Math.floor(0.5 + (a11 - EPOCH) / SYNODIC)
  let off = month - 11
  if (off < 0) off += 12
  if (b11 - a11 > 365) {
    const leapOff = leapMonthOffset(a11)
    let leapMonth = leapOff - 2
    if (leapMonth < 0) leapMonth += 12
    if (isLeapMonth && month !== leapMonth) return null
    if (isLeapMonth || off >= leapOff) off += 1
  } else if (isLeapMonth) {
    return null
  }
  const solar = jdToDate(newMoonDay(k + off) + day - 1)
  // The algorithm happily runs past the end of a short month; reject that.
  const back = solarToLunar(solar.day, solar.month, solar.year)
  if (back.day !== day || back.month !== month || back.year !== year || back.isLeapMonth !== isLeapMonth) return null
  return solar
}
