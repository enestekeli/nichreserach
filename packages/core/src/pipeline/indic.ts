/**
 * Hint alt kıtası içeriğinin tespiti — Hint dizi/film/hikâye kanallarını elemek için.
 *
 * Neden ayrı bir kapı: mevcut üç savunma bu kanalları tutamıyordu.
 * • Ülke yasağı (`excludeCountries: ['India']`) bir KANIT istiyor; kanalların
 *   çoğu ülkesini beyan etmiyor ya da 'United States' yazıyor.
 * • Yürüyüş dili Devanagari başlığı yakalıyor ama Latin harfli Hintçeyi
 *   ("Garib Ki Beti | Hindi Kahani") tanımıyor — dil "bilinmiyor" çıkıyor ve
 *   `allowUnknownLanguage` varsayılan açık olduğu için kart içeri sızıyor.
 * • Yasak terim listesi "film", "drama" gibi tür kelimelerini tutuyor ama
 *   "kahani", "bhabhi", "hindi dubbed" gibi bu nişe özgü kelimeleri bilmiyor.
 *
 * Tamamen BEDAVA: başlık ve kanal adı kartta, kanalın son başlıkları da anlık
 * görüntüyle zaten geliyor. Hiçbir istek harcanmıyor — tersine, kanal isteğinden
 * ÖNCE elediği için istek tasarrufu sağlıyor.
 */

/**
 * Hint alfabeleri: Devanagari, Bengalce, Gurmukhi, Gucarati, Oriya, Tamil,
 * Telugu, Kannada, Malayalam, Sinhala (U+0900–U+0DFF bitişik blok).
 * Urduca Arap alfabesi kullanıyor ama o alfabe Arap kanallarıyla ortak; bilerek
 * dışarıda.
 */
const INDIC_SCRIPT = /[ऀ-෿]/;

/**
 * Tek başına yeterli kelimeler: bu nişin kendini adlandırdığı terimler.
 *
 * Tam kelime eşleşmesi yapılıyor (önek değil), yani "tamil" "tamiler"i
 * yakalamaz. Türkçe ya da İngilizcede gündelik anlamı olan kelimeler bilerek
 * yok ("desi" — Türkçe "desibel"; "dil" — Türkçe "dil").
 */
const STRONG_MARKERS: ReadonlySet<string> = new Set([
  'hindi',
  'hindustani',
  'hinglish',
  'bollywood',
  'tollywood',
  'kollywood',
  'mollywood',
  'bhojpuri',
  'haryanvi',
  'rajasthani',
  'tamil',
  'telugu',
  'malayalam',
  'kannada',
  'marathi',
  'punjabi',
  'gujarati',
  'kahani',
  'kahaniya',
  'kahaniyan',
  'kahaaniya',
  'bhabhi',
  'bhabi',
  'devar',
  'bahu',
  'sasural',
  'natak',
  'chudail',
  'dubbed',
]);

/** Çok kelimeli işaretler; normalize edilmiş metinde boşluklu olarak aranıyor. */
const STRONG_PHRASES: readonly string[] = [
  'web series',
  'south movie',
  'south indian',
  'moral story',
  'moral stories',
];

/**
 * Latin harfli Hintçenin işlev kelimeleri.
 *
 * Tek başına karar verdirmiyor — EN AZ İKİ farklı kelime gerekiyor. Diğer
 * dillerle çakışanlar bilerek dışarıda: "ki" (Türkçe bağlaç), "ka/ke/ko/se/me",
 * "ye" (Türkçe "yemek"), "kar" (Türkçe), "hum", "log", "beta", "maa".
 * "saas" güçlü işaret DEĞİL: İngilizce "SaaS" iş/teknoloji başlıklarında geçiyor.
 */
const HINGLISH_WORDS: ReadonlySet<string> = new Set([
  'saas',
  'hai',
  'hain',
  'aur',
  'mein',
  'kya',
  'kyu',
  'kyun',
  'kyon',
  'nahi',
  'nahin',
  'kaise',
  'kaisa',
  'wala',
  'wali',
  'wale',
  'bhi',
  'tha',
  'thi',
  'hota',
  'hoti',
  'karna',
  'karke',
  'apna',
  'apni',
  'apne',
  'sabse',
  'yeh',
  'woh',
  'mujhe',
  'tujhe',
  'pyaar',
  'pyar',
  'zindagi',
  'ladki',
  'ladka',
  'gaon',
  'ghar',
  'beti',
  'bahan',
  'shaadi',
  'dulhan',
  'rishta',
  'garib',
  'gareeb',
  'ameer',
  'bhoot',
  'paisa',
  'paise',
  'sach',
]);

const WORD_SPLIT = /[^\p{L}\p{N}]+/u;

/** İki alfabe dışı işaretin aynı metinde bulunması gereken eşik. */
const MIN_HINGLISH_HITS = 2;

/**
 * Kanalın son başlıklarının bu oranı Hint içeriğiyse kanal elenir.
 *
 * %25: bir kanal arada bir "... in Hindi" başlığı atabilir, ama dört
 * videodan biri Hint içeriğiyse kanalın kitlesi ve formatı oradadır.
 */
export const INDIC_CHANNEL_SHARE = 0.25;

/** Metin (başlık ya da kanal adı) Hint içeriği işareti taşıyor mu? */
export function isIndicText(text: string | null | undefined): boolean {
  if (typeof text !== 'string' || text.length === 0) return false;
  if (INDIC_SCRIPT.test(text)) return true;

  const words = text
    .toLowerCase()
    .split(WORD_SPLIT)
    .filter((w) => w.length > 0);
  let hinglish = 0;
  const seen = new Set<string>();
  for (const word of words) {
    if (STRONG_MARKERS.has(word)) return true;
    if (HINGLISH_WORDS.has(word) && !seen.has(word)) {
      seen.add(word);
      hinglish += 1;
      if (hinglish >= MIN_HINGLISH_HITS) return true;
    }
  }

  const spaced = ` ${words.join(' ')} `;
  return STRONG_PHRASES.some((phrase) => spaced.includes(` ${phrase} `));
}

/** Kart düzeyi: başlık ya da kanal adı. */
export function isIndicCard(
  title: string | null | undefined,
  channelName?: string | null,
): boolean {
  return isIndicText(title) || isIndicText(channelName);
}

/**
 * Kanal düzeyi: adı ya da son başlıklarının yeterli bir kısmı.
 *
 * Kart düzeyindeki kontrolün kaçırdığını yakalıyor: İngilizce başlıklı tek bir
 * videoyla öneri rafına düşen bir Hint film kanalının DİĞER başlıkları
 * kendini ele veriyor.
 */
export function isIndicChannel(snapshot: {
  name: string | null;
  recentUploads: readonly { title: string }[];
}): boolean {
  if (isIndicText(snapshot.name)) return true;
  const titles = snapshot.recentUploads;
  if (titles.length === 0) return false;
  let hits = 0;
  for (const upload of titles) if (isIndicText(upload.title)) hits += 1;
  return hits / titles.length >= INDIC_CHANNEL_SHARE;
}
