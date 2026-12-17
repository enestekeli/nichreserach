/**
 * InnerTube sayıları ve tarihleri yerelleştirilmiş METİN olarak döndürür:
 * "1.2M views", "3 days ago", "12.3K subscribers". Oturum `lang: 'en'` ve
 * `location: 'US'` ile sabitlendiği için biçim öngörülebilir.
 *
 * Bu modülün tamamı saf ve yoğun test edilmiş: ayrıştırma hatası, sistemin en
 * sessiz bozulma yolu. Okunamayan bir değer ASLA 0 varsayılmaz — null döner ve
 * çağıran onu ayrı bir eleme sebebi olarak sayar.
 */

const UNIT_MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  mil: 1e3,
  bin: 1e3,
  m: 1e6,
  million: 1e6,
  mn: 1e6,
  milyon: 1e6,
  b: 1e9,
  billion: 1e9,
  万: 1e4,
};

/** Kısaltılmış birimler. `m` DAKİKA, `mo` AY — YouTube'un kendi ayrımı. */
const SHORT_AGE_UNIT_DAYS: Record<string, number> = {
  s: 1 / 86_400,
  m: 1 / 1440,
  h: 1 / 24,
  d: 1,
  w: 7,
  mo: 30.44,
  y: 365.25,
};

const AGE_UNIT_DAYS: Record<string, number> = {
  second: 1 / 86_400,
  minute: 1 / 1440,
  hour: 1 / 24,
  day: 1,
  week: 7,
  month: 30.44,
  year: 365.25,
};

/** "1.2M views" → 1200000 · "1,234 views" → 1234 · "No views" → 0 · çöp → null */
export function parseCompactNumber(text: string | null | undefined): number | null {
  if (typeof text !== 'string') return null;
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[\u00a0\u202f]/g, ' ');
  if (/^no (?:views?|subscribers?)$/.test(normalized)) return 0;

  // Remove only an explicit, known count label, never arbitrary surrounding text.
  const count = normalized.replace(/\s+(?:views?|subscribers?|likes?|videos?)$/, '');
  const compact =
    /^(\d+(?:[.,]\d+)?)\s*(k|thousand|mil|bin|m|million|mn|milyon|b|billion|万)$/.exec(count);
  if (compact) {
    const amount = compact[1] ?? '';
    // A comma followed by three digits is ambiguous with grouping. Fail closed.
    if (/^\d+,\d{3}$/.test(amount)) return null;
    const multiplier = UNIT_MULTIPLIERS[compact[2] ?? ''];
    if (multiplier === undefined) return null;
    const value = Math.round(Number(amount.replace(',', '.')) * multiplier);
    return Number.isSafeInteger(value) ? value : null;
  }

  // English session: accept integers and consistent comma/space thousands groups.
  // A bare decimal or malformed group is not a valid count.
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)$/.test(count)) return null;
  const value = Number(count.replace(/[, ]/g, ''));
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * "3 days ago" → 3 · "Streamed 2 hours ago" → 0.083 · "LIVE" → null
 *
 * Ay ve yıl kaba yaklaşıklıklardır (30.44 / 365.25). Bu yüzden 60 günün
 * ötesinde YouTube'un metni "2 months ago"a düşer ve hassasiyet ±15 güne
 * çıkar — varsayılan 30 günlük yaş penceresinin sebeplerinden biri budur.
 */
export function parseRelativeAgeDays(text: string | null | undefined): number | null {
  if (typeof text !== 'string') return null;

  const long = /(\d+)\s*(second|minute|hour|day|week|month|year)s?/i.exec(text);
  if (long !== null) {
    const amount = Number.parseInt(long[1] ?? '', 10);
    const unit = long[2]?.toLowerCase();
    if (!Number.isFinite(amount) || unit === undefined) return null;
    const days = AGE_UNIT_DAYS[unit];
    return days === undefined ? null : amount * days;
  }

  /*
   * KISALTILMIŞ biçim: "3w ago", "2mo ago", "5d ago".
   *
   * YouTube öneri rafını `LockupView` bileşenine taşırken metni kısalttı ve
   * uzun biçim beklediğimiz için o kartların TAMAMI okunamaz oldu — canlı
   * ölçümde taranan kartların %57'si. Başlık okunuyordu, sayılar okunmuyordu.
   *
   * "ago" zorunlu: bu kalıp olmadan "1.2M" gibi bir izlenme metni yanlışlıkla
   * "1 ay" diye ayrıştırılırdı. Tek harfli birimler ancak bu bağlamda güvenli.
   * `mo` alternatifi tek harflilerden ÖNCE: yoksa "2mo" önce "m"ye (dakika)
   * düşerdi.
   */
  const short = /(\d+)\s*(mo|[smhdwy])\s+ago\b/i.exec(text);
  if (short === null) return null;

  const amount = Number.parseInt(short[1] ?? '', 10);
  const unit = short[2]?.toLowerCase();
  if (!Number.isFinite(amount) || unit === undefined) return null;

  const days = SHORT_AGE_UNIT_DAYS[unit];
  return days === undefined ? null : amount * days;
}

/** "12:34" → 754 · "1:02:03" → 3723 · "LIVE" → null */
export function parseDurationText(text: string | null | undefined): number | null {
  if (typeof text !== 'string') return null;
  const parts = text.trim().split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  let seconds = 0;
  for (const part of parts) {
    const value = Number.parseInt(part, 10);
    if (!Number.isFinite(value) || value < 0) return null;
    seconds = seconds * 60 + value;
  }
  return seconds;
}

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

/**
 * "Joined Mar 4, 2024" → epoch ms · çöz&uuml;lemezse null
 *
 * Kanal modunun "kısa sürede açılmış" iddiasının tek güvenilir kaynağı.
 * Kanalın son yüklemelerinin yaşına bakmak yanıltıcı olurdu: Videos sekmesinin
 * yalnızca ilk sayfasını (~30 video) görüyoruz, yani sık yükleyen ESKİ bir
 * kanal da tamamen genç videolarla görünür.
 *
 * `Date.parse` KULLANILMIYOR: yerel saat dilimine ve motora göre değişiyor,
 * bir günlük kayma bile "5 ay 29 gün" ile "6 ay 1 gün" arasındaki kararı
 * çevirebilir. Ay adı tablosu + `Date.UTC` ile deterministik ayrıştırıyoruz.
 *
 * Oturum `lang: 'en'` ile sabitlendiği için biçim öngörülebilir; "Joined" öneki
 * yine de opsiyonel bırakıldı (savunmacı).
 */
export function parseJoinedDate(text: string | null | undefined): number | null {
  if (typeof text !== 'string') return null;
  const match = /([a-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(text);
  if (match === null) return null;

  const month = MONTHS[(match[1] ?? '').slice(0, 3).toLowerCase()];
  const day = Number.parseInt(match[2] ?? '', 10);
  const year = Number.parseInt(match[3] ?? '', 10);
  if (month === undefined || !Number.isFinite(day) || !Number.isFinite(year)) return null;
  if (day < 1 || day > 31 || year < 2005 || year > 2100) return null;

  return Date.UTC(year, month, day);
}

/**
 * "12.3K subscribers" → 12300
 *
 * YouTube abone sayısını üç anlamlı basamağa yuvarlar; gerçek değer
 * 12.250–12.349 arasında herhangi bir şey olabilir. Bu yüzden 1.000–50.000
 * bandının kenarları doğası gereği bulanıktır ve sayı arayüzde asla "kesin"
 * gibi sunulmaz.
 */
export function parseSubscriberCount(text: string | null | undefined): number | null {
  if (typeof text !== 'string') return null;
  if (/\bhidden\b/i.test(text)) return null;
  return parseCompactNumber(text);
}

/** Kanalın gizli abone sayısı beyanı — reddetme sebebi değil, yalnızca bir bayrak. */
export function looksLikeHiddenSubscribers(text: string | null | undefined): boolean {
  return typeof text === 'string' && /\bhidden\b/i.test(text);
}
