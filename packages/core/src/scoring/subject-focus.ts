import type { ChannelSnapshot } from '@hype/shared';

/**
 * Kanal tek bir KONUYA mı kilitlenmiş?
 *
 * Kanal avının göremediği bir yanlış pozitif var: tek bir güncel olayın üstüne
 * binen "haber-avcısı" kanallar. Yeni açılmışlar (evet), videoları çok
 * izleniyor (evet), yani iki kapıdan da geçiyorlar — ama bir FORMAT değiller,
 * bir dalga. Olay kapandığında izlenme de kapanır ve kopyalanacak bir şey
 * kalmaz. Canlı ölçümde yakalanan kanalların başlıklarının %97'si tek bir
 * kişinin adını taşıyordu; aranan belgesel kanallarında aynı oran %18-45.
 *
 * Ölçüm tamamen BEDAVA: başlıklar anlık görüntüyle zaten geliyor.
 *
 * Yöntem "en sık geçen terim, başlıkların yüzde kaçında var" — ama üç şey
 * ÖNCE ayıklanıyor, yoksa ölçüm kanalın markasını ya da başlık kalıbını konu
 * sanır:
 *   • kanal adındaki kelimeler ("Extinct World" kanalının her başlığında
 *     "extinct" geçer; bu konu değil, imza)
 *   • hashtag'ler (#sciencedocumentary her videoda tekrarlanır)
 *   • dile ait kelimeler (bkz. `LANGUAGE_WORDS`) — "Every X Explained in 8
 *     Minutes" gibi bir kalıp, tek konuya kilitlenmenin değil, sağlam bir
 *     faceless FORMATIN işaretidir; canlı ölçümde bunlar yanlışlıkla
 *     eleniyordu.
 */

/**
 * Bu sayıdan az başlıkla konu yoğunluğu ölçülmez.
 *
 * Yeni açılmış bir kanalın 4 videosunun ikisi aynı konudaysa bu "tek konuya
 * kilitlenmiş" demek değil — sadece henüz az video var. Ölçüm zemini, kapı
 * değil; altında kalan kanal ELENMEZ, yalnızca bu soru sorulmaz.
 */
export const SUBJECT_FOCUS_MIN_TITLES = 8;

/** Bu uzunluğun altındaki belirteçler konu taşımaz. */
const MIN_TOKEN_LENGTH = 4;

/**
 * Konuya DEĞİL, DİLE ait kelimeler.
 *
 * Kapının en kritik listesi. Ölçüm ilk sürümde şu kanalları eliyordu:
 *   "The Life and Art of Klimt: Art History Explained"   → "life" %100
 *   "Every USB Port Explained in 8 Minutes"              → "every" %100
 * Oysa bunlar tek konuya kilitlenmiş kanallar değil, BAŞLIK KALIBI olan
 * kanallar — ve o kalıp, aradığımız faceless formatın imzası. Yani ölçüm
 * aradığı şeyin en net sinyalini ceza olarak okuyordu.
 *
 * Ayrımı ORAN yapamaz: "nolan" da %97 çıkıyor, "every" de %100. Ayrım
 * kelimenin cinsinde: konu adları (nolan, india, skibidi) dilin ortak
 * kelimeleri değildir, kalıp kelimeleri (every, life, minutes) ise tam olarak
 * odur. Bu yüzden liste "yaygın kelime + tür/format" olarak tutuluyor;
 * bir konu adı buraya ASLA girmemeli, girerse o konudaki gerçek bir
 * tek-konu kanalı görünmez olur.
 */
const LANGUAGE_WORDS = new Set([
  // tür / format
  'explained',
  'explain',
  'documentary',
  'documentaire',
  'dokumentation',
  'belgesel',
  'story',
  'stories',
  'history',
  'episode',
  'series',
  'review',
  'official',
  'video',
  'movie',
  'shorts',
  'part',
  'full',
  'compilation',
  'edition',
  'update',
  'recap',
  // dil / dublaj etiketleri — her başlıkta tekrarlanır, konu bildirmez
  'hindi',
  'english',
  'urdu',
  'tamil',
  'telugu',
  'bangla',
  'arabic',
  'deutsch',
  'español',
  'francais',
  'français',
  'türkçe',
  'dubbed',
  'subtitles',
  // ölçü ve sayı kalıpları ("… in 8 Minutes")
  'minutes',
  'minute',
  'seconds',
  'hours',
  'hour',
  'days',
  'years',
  'times',
  // yaygın İngilizce
  'about',
  'after',
  'again',
  'against',
  'almost',
  'along',
  'already',
  'also',
  'always',
  'among',
  'another',
  'answer',
  'anyone',
  'around',
  'because',
  'become',
  'been',
  'before',
  'begin',
  'behind',
  'being',
  'below',
  'best',
  'better',
  'between',
  'beyond',
  'biggest',
  'both',
  'bring',
  'came',
  'cannot',
  'change',
  'come',
  'could',
  'crazy',
  'days',
  'didn',
  'does',
  'doesn',
  'done',
  'down',
  'during',
  'each',
  'early',
  'even',
  'ever',
  'every',
  'everyone',
  'everything',
  'fact',
  'facts',
  'find',
  'first',
  'from',
  'gets',
  'give',
  'goes',
  'going',
  'gone',
  'good',
  'great',
  'greatest',
  'half',
  'happen',
  'happened',
  'hard',
  'have',
  'here',
  'hidden',
  'himself',
  'into',
  'inside',
  'just',
  'keep',
  'kind',
  'know',
  'known',
  'largest',
  'last',
  'late',
  'later',
  'least',
  'left',
  'less',
  'life',
  'like',
  'little',
  'live',
  'long',
  'look',
  'made',
  'make',
  'making',
  'many',
  'means',
  'might',
  'more',
  'most',
  'much',
  'must',
  'name',
  'near',
  'need',
  'never',
  'next',
  'nobody',
  'note',
  'nothing',
  'only',
  'other',
  'others',
  'ourselves',
  'over',
  'people',
  'perfect',
  'place',
  'point',
  'real',
  'really',
  'reason',
  'right',
  'said',
  'same',
  'says',
  'secret',
  'secrets',
  'seen',
  'shocking',
  'should',
  'show',
  'shows',
  'side',
  'since',
  'small',
  'some',
  'someone',
  'something',
  'still',
  'stop',
  'such',
  'sure',
  'take',
  'takes',
  'than',
  'that',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'thing',
  'things',
  'think',
  'this',
  'those',
  'though',
  'through',
  'time',
  'today',
  'together',
  'took',
  'true',
  'truth',
  'turn',
  'under',
  'until',
  'used',
  'using',
  'very',
  'want',
  'watch',
  'well',
  'went',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'whole',
  'whose',
  'will',
  'with',
  'without',
  'work',
  'works',
  'world',
  'worst',
  'would',
  'your',
  'yourself',
  'have',
  'here',
  'been',
  'were',
  'been',
  'they',
  'them',
  'that',
  'this',
  // yaygın Türkçe / Almanca / İspanyolca
  'nasıl',
  'neden',
  'için',
  'gibi',
  'daha',
  'kadar',
  'sonra',
  'önce',
  'yapılır',
  'anlatım',
  'hikayesi',
  'oldu',
  'olan',
  'bütün',
  'büyük',
  'wurde',
  'werden',
  'wirklich',
  'nicht',
  'eine',
  'einer',
  'einen',
  'kurz',
  'immer',
  'alles',
  'diese',
  'dieser',
  'warum',
  'wieso',
  'como',
  'para',
  'porque',
  'todos',
  'todo',
  'esta',
  'este',
  'mundo',
  'mejor',
  'historia',
  'nunca',
  'siempre',
]);

/** Küçük harfe indirger; aksanlı harfler korunur (konu adları onlarda saklı). */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= MIN_TOKEN_LENGTH && !isNumeric(token));
}

/**
 * Salt sayı olan belirteçler ASLA konu değildir.
 *
 * Canlı ölçümde iki kanal yalnızca başlıklarındaki yıl yüzünden %93 ve %100
 * çıkmıştı: "France in 2026", "Maldives in 2026" — konu her başlıkta
 * değişiyor, sabit olan sadece yıl.
 */
function isNumeric(token: string): boolean {
  return /^\p{N}+$/u.test(token);
}

/** `#etiket` bloklarını, noktalama silinmeden ÖNCE toplar. */
function hashtagTokens(title: string): string[] {
  const tags = title.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return tags.flatMap((tag) => tokenize(tag.slice(1)));
}

export interface SubjectFocus {
  /** En sık geçen konu teriminin başlıklardaki oranı (0..1). */
  ratio: number;
  /** O terim — makbuz metni için; kullanıcıya "neden elendi" demek gerekiyor. */
  term: string;
  /** Kaç başlıkta geçtiği. */
  hits: number;
  /** Ölçümün paydası. */
  n: number;
}

/**
 * Kanalın konu yoğunluğunu ölçer. EŞİK UYGULAMAZ — karar motorun.
 *
 * Ölçülemiyorsa (yeterli başlık yok, ya da her şey ayıklandıktan sonra geriye
 * konu terimi kalmadı) `null` döner. Ölçülemeyen bir kanal ELENMEZ: elimizde
 * kanıt yokken uydurmak, aranan kanalı kaybetmenin en sessiz yolu olurdu.
 */
export function subjectFocus(snapshot: ChannelSnapshot): SubjectFocus | null {
  const titles = snapshot.recentUploads
    .map((upload) => upload.title)
    .filter((title): title is string => typeof title === 'string' && title.trim().length > 0);

  if (titles.length < SUBJECT_FOCUS_MIN_TITLES) return null;

  // Kanal adı KONU DEĞİL İMZADIR: "Extinct World" kanalının her başlığında
  // "extinct" geçmesi, kanalın tek konuya kilitlendiğini göstermez.
  const nameTokens = new Set(tokenize(snapshot.name));

  const documentFrequency = new Map<string, number>();
  for (const title of titles) {
    const tags = new Set(hashtagTokens(title));
    const seen = new Set<string>();
    for (const token of tokenize(title)) {
      if (nameTokens.has(token) || tags.has(token) || LANGUAGE_WORDS.has(token)) continue;
      seen.add(token);
    }
    for (const token of seen) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }

  let term: string | null = null;
  let hits = 0;
  for (const [token, count] of documentFrequency) {
    // Eşitlikte alfabetik olarak önce gelen kazanır: sonuç deterministik olmalı,
    // yoksa aynı kanal aynı veriyle farklı makbuz üretir.
    if (count > hits || (count === hits && term !== null && token < term)) {
      term = token;
      hits = count;
    }
  }

  if (term === null) return null;
  return { ratio: hits / titles.length, term, hits, n: titles.length };
}
