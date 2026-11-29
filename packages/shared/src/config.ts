import { z } from 'zod';

/**
 * Dile göre varsayılan tohum terimleri.
 *
 * Neden dile göre: tohum, taramanın İLK videosunu belirliyor. Yürüyüş dili
 * Türkçeyken sabit İngilizce tohum kullanmak, taramayı daha ilk adımda
 * filtrenin dışında bir yerden başlatır ve motor oradan Türkçeye geçmek için
 * boşuna dolaşır.
 *
 * Konular kasten geniş ve gündelik: dar bir tohum, grafın küçük bir köşesine
 * hapsolmak demek.
 */
const SEED_QUERIES: Record<string, readonly string[]> = {
  en: [
    'documentary',
    'how it works',
    'cooking recipe',
    'travel vlog',
    'science explained',
    'diy project',
    'history story',
    'tech review',
    'nature',
  ],
  tr: [
    'belgesel',
    'nasıl yapılır',
    'yemek tarifi',
    'gezi vlog',
    'bilim',
    'kendin yap',
    'tarih',
    'teknoloji inceleme',
    'doğa',
  ],
  de: [
    'dokumentation',
    'wie funktioniert',
    'rezept',
    'reise vlog',
    'wissenschaft erklärt',
    'selber machen',
    'geschichte',
    'technik test',
    'natur',
  ],
  fr: ['documentaire', 'recette cuisine', 'voyage vlog', 'science expliquée', 'histoire', 'nature'],
  es: [
    'documental',
    'receta de cocina',
    'viaje vlog',
    'ciencia explicada',
    'historia',
    'naturaleza',
  ],
  it: ['documentario', 'ricetta', 'viaggio vlog', 'scienza', 'storia', 'natura'],
  pt: ['documentário', 'receita', 'viagem vlog', 'ciência', 'história', 'natureza'],
  ru: ['документальный фильм', 'рецепт', 'путешествие влог', 'наука', 'история', 'природа'],
  ar: ['وثائقي', 'وصفة طبخ', 'رحلة', 'علوم', 'تاريخ', 'طبيعة'],
  ja: ['ドキュメンタリー', 'レシピ', '旅行 vlog', '科学', '歴史', '自然'],
  ko: ['다큐멘터리', '레시피', '여행 브이로그', '과학', '역사', '자연'],
  zh: ['纪录片', '食谱', '旅行 vlog', '科学', '历史', '自然'],
  hi: ['वृत्तचित्र', 'रेसिपी', 'यात्रा व्लॉग', 'विज्ञान', 'इतिहास', 'प्रकृति'],
};

/**
 * Kanal radarının başlangıç sorguları — ÖLÇÜMLE budandı.
 *
 * 81 kartlık havuzda tohum başına verim şöyle çıktı:
 *   luxury industry documentary  11 kanal, ort. 16.6x  <- en verimli damar
 *   engineering explained         6 kanal, ort.  7.6x
 *   business documentary          5 kanal, ort. 10.1x
 *   the rise and fall of          3 kanal, ort. 16.9x
 * Buna karşılık `geopolitics explained` 28 kart üretip HİÇBİRİ havuzda
 * kalmadı (hepsi haber/sunuculu çıktı), `true crime case explained` 12,
 * `internet mystery explained` ve `medical science explained` neredeyse
 * sıfır. Beş verimsiz tohum, kanıtlanmış damarın (üretim süreci, mühendislik,
 * havacılık) sorgularıyla değiştirildi.
 *
 * Liste 30 ile sınırlı: eklemek çıkarmayı gerektiriyor, o yüzden karar
 * tahmine değil bu tabloya dayanıyor.
 *
 * DÜZELTME: ilk budamada `medical science explained` ve `economics
 * explained` de atılmıştı, çünkü havuzdaki çarpanları düşüktü (1.6x, 3.6x).
 * Kullanıcının beğeni listesi bunu çürüttü: üçü de gerçekten beğenilen
 * kanal üretmişti (Dr. Elias Senior Health, Dr. Ares Senior, Sahel Horizon).
 * Yani ÇARPAN, beğeniyi ölçmüyor — düşük çarpanlı bir kanal da doğru
 * formatta olabilir. İkisi geri kondu; yerlerine en zayıf iki yeni tohum
 * (`megaproject`, `mass production process`) çıkarıldı.
 */
/*
 * REVİZYON 2026-10-23 — üretim modeline göre yeniden kuruldu.
 *
 * Hat: yüzsüz, 20-30 dk, yapay zekâ sesi + suluboya SABİT görseller. Kanıtlı
 * formül: bilinen bir hikâyede somut, beklenmedik bir NESNE + "Why ...?"
 * sorusu ("Why Did God Tell Moses to Take Off His SHOES?").
 *
 * Çıkarılanlar ölçüme dayanıyor: `inside the factory process`, `how its made
 * factory`, `food/luxury industry documentary` havuza en çok kanal getiren
 * tohumlardı (27/14/23/23) ama getirdikleri GERÇEK ÇEKİM kanallarıydı —
 * sabit çizimle üretilemiyor. Kalanlar formüle yakın tarih/gizem damarı;
 * kullanıcının adayları (Rome Unscrolled, Senin Devrin) bunlardan geldi.
 *
 * Diller: kanıt, EN dini kazananların İspanyolcasının başka bir kanalda
 * 190B/95B/55B yaptığını gösteriyor — arzın düşük olduğu diller aranıyor.
 * Liste tek dilde ama çok dilli: tohum dili `crawlLanguages[0]`'dan türüyor ve
 * diğer dillerin karşılıkları da aynı listede olmalı ki sorgulansın.
 */
const FACELESS_CHANNEL_SEED_QUERIES: Record<string, readonly string[]> = {
  en: [
    // Formüle en yakın — kullanıcının verdiği terimler.
    'the real reason why',
    'was never a',
    'what it actually meant',
    'hidden detail history',
    'ancient objects explained',
    'archaeology mystery explained',
    'history of everyday objects',
    'word origins explained',
    'mythology explained',
    'church history explained',
    'saints stories',
    'why did ancient people',
    'medieval life explained',
    'what life was like in',
    // Önceki listeden formüle yakın olup aday getirenler.
    'ancient history explained',
    'untold history documentary',
    'animated history documentary',
    'mystery stories explained',
    'what happened to explained',
    'the rise and fall of',
    // İspanyolca
    'la verdadera razón por la que',
    'objetos antiguos explicados',
    'misterios de la arqueología',
    'historia de la iglesia',
    'vidas de santos',
    'mitología explicada',
    'cómo era la vida en la edad media',
    // Portekizce
    'o verdadeiro motivo',
    'objetos antigos explicados',
    'mistérios da arqueologia',
    'história da igreja',
    'histórias de santos',
    'mitologia explicada',
    'como era a vida na idade média',
    // Almanca
    'der wahre grund warum',
    'antike gegenstände erklärt',
    'archäologie rätsel',
    'kirchengeschichte erklärt',
    'heiligenlegenden',
    'mythologie erklärt',
    'leben im mittelalter',
    // Türkçe
    'asıl sebebi',
    'antik eşyalar',
    'arkeoloji gizemleri',
    'kilise tarihi',
    'azizlerin hikayeleri',
    'mitoloji anlatımı',
    'ortaçağda hayat',
  ],
  tr: [
    'iş hikayeleri belgesel',
    'tarih anlatımı',
    'gizemli olaylar',
    'bilim belgeseli',
    'teknoloji anlatımı',
    'ilginç bilgiler',
    'finans anlatımı',
    'yapay zeka araçları',
  ],
  de: [
    'wirtschaft dokumentation',
    'geschichte erklärt',
    'mysteriöse geschichten',
    'wissenschaft dokumentation',
    'technik erklärt',
    'finanzen erklärt',
  ],
  fr: [
    'documentaire entreprise',
    'histoire expliquée',
    'histoires mystérieuses',
    'science expliquée',
    'technologie expliquée',
  ],
  es: [
    'documental de empresas',
    'historia explicada',
    'historias de misterio',
    'ciencia explicada',
    'tecnología explicada',
  ],
  it: ['documentario aziende', 'storia spiegata', 'storie misteriose', 'scienza spiegata'],
  pt: [
    'documentário de negócios',
    'história explicada',
    'histórias misteriosas',
    'ciência explicada',
  ],
};

/** Az tohumlu dillerde arama grafına erken düşmemek için yerel sorgu varyantları. */
const FACELESS_QUERY_MODIFIERS: Record<string, readonly string[]> = {
  tr: ['belgesel', 'anlatım', 'hikayesi'],
  de: ['dokumentation', 'kurz erklärt', 'fakten', 'geschichte'],
  fr: ['documentaire', 'expliqué', 'faits', 'histoire', 'animation'],
  es: ['documental', 'explicado', 'datos', 'historia', 'animado'],
  it: ['documentario', 'spiegato', 'fatti', 'storia', 'animato', 'racconto'],
  pt: ['documentário', 'explicado', 'fatos', 'história', 'animado', 'relato'],
};

/**
 * Kanal radarının varsayılan yasak terimleri.
 *
 * Bu terimlerden biri başlıkta ya da KANAL ADINDA geçerse dal anında kapanır —
 * bedava, hiç istek harcamaz. İki grup var ve sebepleri farklı:
 *
 * • Format dışı olanlar (müzik, vlog, reaction…): aranan şey anlatıcılı
 *   belgesel; bunlar başka bir tür.
 * • HABER kelimeleri: haber kanalları iki kapıdan da geçiyor (yeni + çok
 *   izleniyor) ama kopyalanabilir bir format değiller — gündem bitince
 *   izlenme de biter. Canlı ölçümde tam olarak bunlar geliyordu:
 *   "Inconnect News", "News Nexus".
 */
export const FACELESS_DEFAULT_EXCLUDES = [
  'music',
  'müzik',
  'musik',
  'remix',
  'karaoke',
  'vlog',
  'reaction',
  'podcast',
  'interview',
  'q&a',
  'day in my life',
  'get ready with me',
  // haber ve gündem
  'news',
  'haber',
  'nachrichten',
  'noticias',
  'breaking',
  'son dakika',
  'live update',
  'daily update',
  'headlines',
  'bulletin',
  /*
   * FİLM / DİZİ / DRAMA — ayrı bir grup, ayrı bir sebep.
   *
   * Film özeti ve drama kanalları iki kapıdan da geçiyor (yeni + çok
   * izleniyor) ve çarpanları çok yüksek çıkıyor, ama aranan format değiller.
   * Canlı ölçümde havuzdaki 131 kartın 22’si bu gruptandı; başlıkları
   * "Full African Movie", "Movie Explained in Hindi", "Full Bible Movie"
   * gibi kendini açıkça söylüyor, o yüzden başlık/kanal adı eşleşmesi
   * yeterli. 22 kartın hiçbiri yanlış pozitif değildi.
   *
   * Bu bir DİL meselesi değil tür meselesi: aynı liste Türkçe "dizi" ile
   * İngilizce "movie" kanalını aynı sebeple eliyor.
   */
  'dizi',
  'film',
  'movie',
  'drama',
  'trailer',
  'fragman',
  'sinema',
  'netflix',
  'recap',
  'kdrama',
  'cdrama',
  /*
   * MÜZİK / ÇOCUK / DERLEME — üçüncü grup.
   *
   * "music" zaten listedeydi ama şarkı sözü kanalları o kelimeyi hiç
   * kullanmıyor: "Alex Warren – Ordinary (Lyrics)" kartı havuzun EN ÜST
   * sırasına kadar çıkmıştı (31x). Aynı şekilde "Try not to laugh"
   * derlemeleri ve çocuk şarkısı kanalları da yüksek çarpan üretiyor.
   *
   * `kdrama` ayrı bir terim olmak zorunda: eşleştirme kelime BAŞINDAN
   * yapılıyor, yani `drama` kökü `kdrama` bileşiğini yakalamıyor.
   */
  'lyrics',
  'song',
  'nursery',
  'try not to laugh',
  'compilation',
  'funniest',
  /*
   * ÜRETİM MODELİ DIŞI — dördüncü grup (revizyon 2026-10-23).
   *
   * 400 kanallık listenin yaklaşık yarısı ilgisizdi: Roblox, Minecraft, çocuk
   * animasyonu, kısa dizi, bodycam. Bunlar artık KANAL düzeyinde de bakılıyor
   * (son başlıkların %25'i), yani tek bir masum başlıkla sızamıyorlar.
   *
   * Eşleşme kök-önek ile yapıldığı için `cartoons` seçildi (`cartoon` kökü
   * "cartography"yi yakalardı — harita tarihi kanalları hedefimizde).
   */
  'roblox',
  'minecraft',
  'fortnite',
  'gameplay',
  'gaming',
  "let's play",
  'kids',
  'cartoons',
  'toddler',
  'cocomelon',
  'bodycam',
  'body cam',
] as const;

/**
 * BİZİM KANALLAR — rakip sayılmaz, aday olmaz (revizyon 2026-10-24, madde 3).
 *
 * Tarayıcı Beneath The Verse'i yakalayıp niş raporunda "doğrudan rakip" diye
 * yazmıştı. Bu kanallar taramada hiç değerlendirilmez (istek harcanmaz),
 * dışa aktarımda "bizim kanal (referans)" olarak ayrı görünür.
 */
export const OWN_CHANNEL_IDS: readonly string[] = [
  'UCGH1GXDCNTTHkhPiLBQ3sLw', // Beneath the Verse (EN)
  'UCKssyQDdDL1R4eGxfz5ARVw', // Bajo el Versículo (ES)
];

/** Bilinmeyen dil için İngilizceye düşer — uydurma terim üretilmez. */
export function defaultSeedQueries(language: string | null | undefined): string[] {
  const key = typeof language === 'string' ? language.toLowerCase() : 'en';
  return [...(SEED_QUERIES[key] ?? SEED_QUERIES.en ?? [])];
}

/** Bilinmeyen dilde İngilizce faceless formatlara düşer. */
export function defaultFacelessChannelSeedQueries(language: string | null | undefined): string[] {
  const key = typeof language === 'string' ? language.toLowerCase() : 'en';
  const base = [...(FACELESS_CHANNEL_SEED_QUERIES[key] ?? FACELESS_CHANNEL_SEED_QUERIES.en ?? [])];
  // Sınır `seedQueries` şemasının tavanı (50): çok dilli liste 48 terim.
  if (base.length >= 30) return base.slice(0, 50);

  const modifiers = FACELESS_QUERY_MODIFIERS[key] ?? [];
  const expanded = new Set(base);
  for (const modifier of modifiers) {
    for (const query of base) {
      expanded.add(`${query} ${modifier}`);
      if (expanded.size === 30) return [...expanded];
    }
  }
  return [...expanded];
}

/*
 * Üst sınır 30 -> 60: varsayılan yasak listesi kendisi 31 terime çıktı (format
 * dışı türler + haber + film/dizi) ve eski sınır artık ürünün KENDİ
 * varsayılanını reddediyordu. Sınır bir kullanıcı koruması olarak duruyor,
 * ürünün önünde bir engel olarak değil.
 */
const TopicTermsSchema = z
  .array(z.string().trim().min(2).max(80))
  .max(60)
  .transform((terms) => [...new Set(terms.map((term) => term.trim()).filter(Boolean))]);

/**
 * Tarama yapılandırması. Varsayılanlar araştırma bulgularından:
 * sektör pratikleri (1of10/Apify/Outlier Finder) + yt-dlp misafir limitleri.
 * UI eşiği 5.0x gösterir; tarayıcı crawlThreshold=3.0x'te kaydeder ki
 * sonradan eşiği düşürmek yeni tarama gerektirmesin.
 */
export const CrawlConfigSchema = z
  .object({
    /**
     * AV MODU — ne aradığımız.
     *
     * `video`: bir videonun, KENDİ kanalının medyanının kaç katını aldığı.
     * `channel`: kısa sürede açılmış ve neredeyse her videosu tutan KANALLAR.
     *
     * İkisi ayrı mod olmak zorunda, çünkü video modu kanal modunun aradığı şeyi
     * yapısal olarak göremiyor: her videosu tutan bir kanalın medyanı zaten
     * yüksektir, dolayısıyla hiçbir videosu kendi normalinin katına çıkmaz ve
     * kanal 1–2x skorlarla elenir. Yani bu bir eşik meselesi değil, farklı bir
     * kabul birimi (video yerine kanal) meselesi.
     */
    mode: z.enum(['video', 'channel']).default('video'),

    /** Sonucun ait olması gereken niş. Boşsa konu kapısı uygulanmaz. */
    topicIncludeTerms: TopicTermsSchema.default([]),
    /** Bu terimlerden biri başlık/kanalda geçerse dal anında kapanır. */
    topicExcludeTerms: TopicTermsSchema.default([]),
    /** Eşleşmeyen öneriler üzerinden kaç köprü adımı yürünebileceği. */
    topicStrictness: z.enum(['strict', 'balanced', 'explore']).default('balanced'),

    /*
     * KANAL MODUNUN İKİ KAPISI. Başka kapı yok — mod bilinçli olarak iki
     * soruya indirgendi: kanal ne kadar yeni, videoları ne kadar izleniyor.
     */
    /** Kanal bundan yaşlıysa aranan "yeni kanal" değildir. */
    maxChannelAgeDays: z.number().int().min(7).max(3650).default(180),
    /**
     * Kanalın MEDYAN izlenmesi bundan az olmamalı.
     *
     * Medyan, maksimum değil: tek videosu patlamış bir kanal maksimumla geçerdi
     * ama medyanla geçemez. Yani "istikrarlı biçimde çok izleniyor" fikri, ayrı
     * bir istikrar eşiğine gerek kalmadan bu tek sayının içinde duruyor.
     */
    minChannelMedianViews: z.number().int().min(0).default(10_000),
    /**
     * İstatistiğin anlamlı olması için gereken en az yükleme.
     *
     * Kapı değil, ölçüm zemini: iki videosu olan bir kanalın "medyanı" hakkında
     * konuşmak yanıltıcı olur.
     */
    minChannelUploads: z.number().int().min(2).max(30).default(4),
    /**
     * Kanal istatistiğine girecek en kısa video (saniye). `null` = süre sınırı yok.
     *
     * Hedef hat 20-30 dk uzun video; 2-3 dakikalık yatay klipler ve Shorts'a
     * yakın içerik medyanı şişiriyor, kanalın UZUN video gücünü saklıyordu.
     * Kanal radarında 480 (8 dk) — revizyon 2026-10-23.
     */
    minLongVideoSec: z.number().int().min(0).max(7200).nullable().default(null),
    /** Kanal modu: kuruluş tarihi okunamayan kanallar kabul edilsin mi? */
    allowUnknownChannelAge: z.boolean().default(false),

    /**
     * Kanalın başlıklarında en sık geçen terim bu oranı aşarsa kart
     * "tek konu" diye İŞARETLENİR. Eleme yapmaz.
     *
     * Bir süre kapıydı, ölçüm sonucu işarete çevrildi. Ölçüm tek olayın üstüne
     * binen kanalları gerçekten buluyor ("nolan" %97) ama tür kelimelerini de
     * aynı orana çıkarıyor ("factory" %97, "thriller" %97) — ikisini kelime
     * sıklığıyla ayırmak semantik bir soru ve bu ölçüm onu çözemiyor. Sert kapı
     * olarak isabeti 3/7 çıktı ve elenenler arasında aranan kanallar vardı.
     *
     * `null` = işaret hiç konmaz. Ölçüm bedava (başlıklar anlık görüntüyle
     * geliyor) ve yalnızca yeterli başlığı olan kanallara uygulanır.
     */
    subjectFocusFlagRatio: z.number().min(0.1).max(1).nullable().default(0.7),

    /**
     * Üst sınır 10: dil filtresi açıkken derin zincirler ARANAN şey oluyor.
     * Filtresiz taramada derinlik bir yankı fanusu riskiydi; dil filtresiyle
     * birlikte fanusun kendisi hedef — o dilin alt-grafında kalmak istiyoruz.
     */
    maxDepth: z.number().int().min(2).max(10).default(4),
    maxVideosScanned: z.number().int().min(50).max(20_000).default(1000),
    channelRequestBudget: z.number().int().min(10).max(2000).default(300),
    requestBudget: z.number().int().min(100).max(10_000).default(1500),

    /**
     * Sınırlar KAPATILABİLİR: `null` = o yönde sınır yok.
     *
     * İkisi birden null ise abone sayısı hiç filtrelenmez — kullanıcı bazen
     * "kanal boyutu ne olursa olsun, sadece çarpanı yüksek olanları göster"
     * demek ister.
     */
    minSubs: z.number().int().min(0).max(10_000_000).nullable().default(1000),
    maxSubs: z.number().int().min(100).max(50_000_000).nullable().default(50_000),

    hypeThreshold: z.number().min(2).max(25).default(5.0),
    crawlThreshold: z.number().min(1).max(25).default(3.0),
    vsrThreshold: z.number().min(1).max(25).default(3.0),

    maxVideoAgeDays: z.number().min(1).max(3650).nullable().default(30),
    minVideoAgeHours: z.number().min(0).max(168).nullable().default(18),
    minViews: z.number().int().min(0).nullable().default(10_000),
    /**
     * İzlenme tavanı — kanal isteği bütçesinin en önemli ücretsiz koruması.
     *
     * Canlı testte ortaya çıktı: öneri grafı sürekli dev kanalları önerdiği için
     * taranan 60 videonun 18'i pahalı kanal isteği harcadı ve HEPSİ aralık dışı
     * çıktı. Bir kanalın abone sayısını sormadan bilemeyiz, ama videonun kendi
     * izlenmesi bedava bir vekil: 1k–50k aboneli bir kanalın videosunun 2 milyonu
     * aşması, 100 katı aşan bir çarpan demek — gerçekçi aralığın çok ötesinde.
     */
    maxViews: z.number().int().min(1000).nullable().default(2_000_000),
    minVpd: z.number().min(0).nullable().default(500),

    epsilon: z.number().min(0).max(1).default(0.2),
    paceMinMs: z.number().int().min(500).max(30_000).default(1200),
    paceMaxMs: z.number().int().min(500).max(60_000).default(3200),

    baselineSize: z.number().int().min(3).max(30).default(12),
    baselineLookbackDays: z.number().int().min(30).max(3650).default(365),
    baselineFloor: z.number().min(1).default(400),
    baselineMinN: z.number().int().min(2).max(20).default(5),

    /**
     * TARAMA BÖLGESİ — hangi ülkenin algoritmasına soruyoruz. ISO-3166-1 alpha-2.
     *
     * `countries` ile KARIŞTIRILMAMALI, ikisi farklı sorulara cevap veriyor:
     *   region    = YouTube'a hangi ülkedeymişiz gibi görünüyoruz (İLK istekten
     *               itibaren; öneri ve arama sonuçlarını o bölgeye kaydırır)
     *   countries = sonuçta hangi ülkenin kanallarını kabul ediyoruz (en son kapı)
     * "TR algoritması ama global kanallar" meşru bir kombinasyon.
     *
     * ÖLÇÜLDÜ (`@hype/innertube` `tools/region-probe.ts`, 8 Ağu 2026) ve etkisi
     * SINIRLI çıktı — abartılmamalı:
     *   • Bölge beyanı YouTube'un IP tabanlı çıkarımını geçersiz kılıyor (kesin).
     *   • Arama sonuçlarını 4 sorgudan 1'inde gürültünün ötesinde değiştiriyor.
     *   • Öneri grafını kaydırmıyor: her kol kendi ülkesinin kanallarını
     *     yalnızca ~5 puan öne çıkarıyor (kabul eşiği 15 puandı).
     * Ölçüm TAZE kimliklerle yapıldı, yani zayıf sonuç birikmiş kişiselleştirme
     * yüzünden değil. İçerik bölgesini pratikte hâlâ `seedQueries`'in dili
     * belirliyor; gerçek coğrafi yönlendirme için IP değiştirmek gerekir.
     *
     * `null` = bugüne kadarki davranış (US). DİL alanı BİLEREK YOK: `hl`
     * değiştirilemez, çünkü `@hype/innertube`'un metin ayrıştırıcıları
     * İngilizceye çivili ("3 days ago", "12.3K subscribers") ve `hl` değişirse
     * hepsi sessizce bozulur. İçeriğin dili tohum terimleriyle seçilir.
     */
    region: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, 'İki harfli ülke kodu bekleniyor (örn. TR, DE)')
      .nullable()
      .default(null),

    /**
     * Yalnızca bu ülkelerdeki kanallar. null / boş = ülke filtresi yok.
     *
     * Bilerek en sona konan filtre: ülke bilgisi ayrı bir istek gerektiriyor,
     * bu yüzden ancak abone aralığını ve skor eşiğini geçmiş adaylar için
     * sorulur. Sonuç kalıcı önbelleğe girer — bir kanalın ülkesi değişmez.
     */
    countries: z.array(z.string().min(2).max(60)).max(20).nullable().default(null),
    /**
     * Bu ülkelerdeki kanallar ELENİR. `countries`'in aynası değil, tersi.
     *
     * İkisi ayrı sorular ve birlikte kullanılabilirler: "ülke fark etmez ama
     * Hindistan çıkmasın" ancak bu alanla ifade edilebilir — `countries`
     * kullanmak, dünyanın geri kalanını tek tek yazmayı gerektirirdi.
     *
     * Ülkesi bilinmeyen kanal yasaklanmaz: yasak bir kanıt ister.
     */
    excludeCountries: z.array(z.string().min(2).max(60)).max(50).nullable().default(null),
    /** Ülkesini beyan etmemiş kanallar da kabul edilsin mi? */
    allowUnknownCountry: z.boolean().default(false),

    /**
     * YÜRÜYÜŞ DİLİ — öneri grafında hangi kenardan yürüyeceğimiz.
     *
     * Bölge beyanının öneri grafını kaydırmadığını ölçtük (bkz. `region`). Ama
     * hangi komşuya "tıkladığımız" tamamen bizim elimizde: Türkçe bir videonun
     * komşuları zaten Türkçedir, yalnızca o kenarlardan yürürsek tarama
     * kendiliğinden o dilin alt-grafına yerleşir ve derinlik arttıkça saflaşır.
     * Mekanizma "algoritmanın öğrenmesi" değil, grafın kendi yapısı.
     *
     * Başlık zaten kartta olduğu için bu filtre BEDAVA — kanal isteği harcamaz.
     *
     * Yalnızca YÜRÜMEYİ engeller, ELEMEZ: dil tutmayan bir video yolda
     * bulunduysa havuza girebilir. Sıkı davranmak için `countries` var.
     */
    crawlLanguages: z.array(z.string().min(2).max(5)).max(5).nullable().default(null),
    /** Dili ayırt edilemeyen videoların üstünden yürünsün mü? */
    allowUnknownLanguage: z.boolean().default(true),

    /**
     * Hint alt kıtası içeriğini (dizi/film/hikâye kanalları) ele.
     *
     * Ülke yasağı ve yürüyüş dili bu kanalları tutamıyordu: çoğu ülkesini
     * beyan etmiyor ve Latin harfli Hintçe ("Hindi Kahani") dil algılayıcısında
     * "bilinmiyor" çıkıp sızıyordu. Bu kapı alfabeye, nişin kendi
     * kelimelerine ve kanalın son başlıklarına bakıyor — hepsi bedava.
     */
    excludeIndianContent: z.boolean().default(true),

    enrichOnExport: z.boolean().default(true),

    /**
     * Tohum arama terimleri.
     *
     * Anonim oturumda YouTube ana sayfası video yerine "giriş yap" kartı
     * döndürüyor (canlı testte doğrulandı), bu yüzden asıl tohum kaynağı arama.
     * Bu liste taramanın DİLİNİ ve KONUSUNU belirler.
     *
     * BOŞ bırakılırsa aşağıdaki `transform` yürüyüş diline (yoksa bölgeye)
     * uygun varsayılanları koyuyor. Eskiden burada sabit İngilizce bir liste
     * vardı ve Türkçe filtreyle birlikte ilk video İngilizce çıkıyordu — yani
     * tarama daha ilk adımda filtrenin dışında bir yerden başlıyordu.
     */
    seedQueries: z.array(z.string().min(1).max(100)).max(50).default([]),
    /** Automatic discovery runs separate search phrases from hard topic gates. */
    discoveryProfile: z.enum(['broad', 'early', 'related', 'language']).optional(),
  })
  /*
   * Boş tohum listesi, taramanın DİLİNE göre doldurulur. Kullanıcı özel
   * tohumlar yazmış ama hedef terimleri boş bırakmışsa aynı terimler konu
   * kapısına da aktarılır; varsayılan geniş taramada konu kapısı açılmaz.
   *
   * Transform refine'lardan ÖNCE: aşağıdaki kurallar dolu bir liste görmeli.
   */
  .transform((c) => {
    const language = c.crawlLanguages?.[0] ?? languageForRegion(c.region) ?? 'en';
    const legacySeeds = FACELESS_CHANNEL_SEED_QUERIES[language] ?? FACELESS_CHANNEL_SEED_QUERIES.en;
    const hasLegacySeeds =
      c.mode === 'channel' &&
      c.seedQueries.length === legacySeeds?.length &&
      c.seedQueries.every((query, index) => query === legacySeeds?.[index]);
    const hasLegacyVideoGates =
      c.mode === 'channel' &&
      c.minViews === 10_000 &&
      c.minVpd === 500 &&
      c.minVideoAgeHours === 18;
    const hasLegacyExcludes =
      c.mode === 'channel' &&
      c.topicExcludeTerms.length === 5 &&
      c.topicExcludeTerms.every((term, index) => term === FACELESS_DEFAULT_EXCLUDES[index]);
    const migrated = {
      ...c,
      ...(hasLegacySeeds ? { seedQueries: [] } : {}),
      ...(hasLegacyVideoGates ? { minViews: null, minVpd: null, minVideoAgeHours: null } : {}),
      ...(hasLegacyExcludes ? { topicExcludeTerms: [...FACELESS_DEFAULT_EXCLUDES] } : {}),
    };
    const defaults =
      migrated.mode === 'channel'
        ? defaultFacelessChannelSeedQueries(language)
        : defaultSeedQueries(language);
    if (migrated.seedQueries.length > 0) {
      const generatedDefaults =
        migrated.seedQueries.length === defaults.length &&
        migrated.seedQueries.every((query, index) => query === defaults[index]);
      return {
        ...migrated,
        topicIncludeTerms:
          migrated.topicIncludeTerms.length > 0 || generatedDefaults || migrated.discoveryProfile
            ? migrated.topicIncludeTerms
            : [...migrated.seedQueries],
      };
    }
    return { ...migrated, seedQueries: defaults };
  })
  // Karşılaştırmalar yalnızca iki uç da açıkken yapılır; kapalı bir sınır
  // hiçbir zaman "geçersiz" olamaz.
  .refine((c) => c.minViews === null || c.maxViews === null || c.minViews < c.maxViews, {
    message: 'Min izlenme, maks izlenmeden küçük olmalı',
    path: ['minViews'],
  })
  .refine((c) => c.minSubs === null || c.maxSubs === null || c.minSubs < c.maxSubs, {
    message: 'Min abone, maks aboneden küçük olmalı',
    path: ['minSubs'],
  })
  .refine((c) => c.paceMinMs <= c.paceMaxMs, {
    message: 'paceMinMs, paceMaxMs değerini aşamaz',
    path: ['paceMinMs'],
  })
  .refine((c) => c.crawlThreshold <= c.hypeThreshold, {
    message:
      'crawlThreshold, hypeThreshold değerini aşamaz (kayıt eşiği görüntüleme eşiğinden gevşek olmalı)',
    path: ['crawlThreshold'],
  })
  .refine(
    (c) =>
      c.minVideoAgeHours === null ||
      c.maxVideoAgeDays === null ||
      c.minVideoAgeHours / 24 < c.maxVideoAgeDays,
    {
      message: 'Min yaş, maks yaş penceresinin içinde kalmalı',
      path: ['minVideoAgeHours'],
    },
  );

export type CrawlConfig = z.infer<typeof CrawlConfigSchema>;
export type CrawlConfigInput = z.input<typeof CrawlConfigSchema>;

export const DEFAULT_CRAWL_CONFIG: CrawlConfig = CrawlConfigSchema.parse({});

/** Web/API ürün varsayılanı: son üç ayda açılmış, istikrarlı yeni kanallar. */
export const CHANNEL_RADAR_DEFAULT_CONFIG: CrawlConfig = CrawlConfigSchema.parse({
  mode: 'channel',
  maxDepth: 2,
  /*
   * 90 -> 180 (revizyon 2026-10-23): "kanal yaşı ≤ 180 gün olanları öne al"
   * isteği, 90 günlük kapıyla imkânsızdı — 90-180 gün arası kanallar hiç
   * yakalanmıyordu. Öne alma sıralaması dışa aktarımda yapılıyor.
   */
  maxChannelAgeDays: 180,
  minLongVideoSec: 480,
  minChannelMedianViews: 10_000,
  minChannelUploads: 4,
  minViews: null,
  minVpd: null,
  minVideoAgeHours: null,
  minSubs: null,
  /*
   * Abone tavanı — kanal modunda bir KALİTE eşiği değil, olabilirlik kapısı.
   *
   * 90 günde 500 binden fazla abone toplayan bir kanal pratikte yok; canlı
   * logda 1.4M, 4.3M aboneli kanallar tek tek çekilip sonra "çok yaşlı" diye
   * atılıyordu. Tavan, bunları anlık görüntü elde edilir edilmez eler ve
   * "Hakkında" isteğini hiç harcatmaz. Üstelik `out_of_range` verdikti 7 gün
   * önbelleğe girdiği için sonraki taramalarda tamamen bedava eleniyorlar.
   *
   * Alt sınır yine null: küçük kanal aranan şeyin ta kendisi.
   */
  maxSubs: 500_000,
  /*
   * KULLANICI TERCİHİ, evrensel bir kural değil: Hint kanalları kanal
   * radarının hedef formatına (anlatıcılı belgesel) uymayan biçimde sık
   * geliyordu ve kullanıcı bunları istemiyor. Panelden temizlenebilir.
   *
   * Ek istek maliyeti YOK: kanal modu "Hakkında" isteğini yaş için zaten
   * atıyor, ülke aynı yanıttan geliyor.
   */
  excludeCountries: ['India'],
  /*
   * YÜRÜYÜŞ DİLİ — ülke filtresinin yapamadığı işi yapan asıl kaldıraç.
   *
   * Ülke yasağı Hint hikâye kanallarını tutamadı, çünkü kanal ülkesini beyan
   * ETMEK ZORUNDA değil: canlı veride yakalanan 73 kanalın 23'ü ülkesiz, bir
   * kısmı da 'United States' yazıyordu. Yasak bir kanıt istiyor, o kanıt yok.
   *
   * Dil ise kartın kendisinde: Devanagari başlıklı bir kart alfabesinden
   * tanınıyor ve üstünden hiç yürünmüyor. Bedava, çünkü başlık zaten kartta.
   *
   * 'tr' listede: kullanıcının beğendiği Türkçe kanallar (4K Dizi Kuşağı,
   * Yazlık Dizi Kulübü) bu filtreyle elenmemeli. Tohum dili yine ilk öğeden
   * türüyor, yani tohumlar İngilizce kalıyor.
   */
  crawlLanguages: ['en', 'tr', 'es', 'pt', 'de'],
  /*
   * Tarama bütçeleri, ÖLÇÜLEN darboğaza göre yükseltildi.
   *
   * Son taramalar iki kendi sınırımıza birden toslayarak bitti: 1020 video
   * (`maxVideosScanned`) ve tükenmiş kanal bütçesi — 62 kart değerlendirilmeden
   * düştü. İkisi de YouTube'un değil bizim koyduğumuz sayılardı ve 5197 istek
   * boyunca tek bir kısıtlama sinyali (429 / boş feed / login) görülmedi.
   *
   * Yükseltmek risksiz değil ama körlemesine de değil: kısıtlama sezici
   * yerinde duruyor ve ilk sinyalde 15-45 dakikalık molayı kendisi veriyor.
   * Saatlik tavan ayrı bir fren olarak `HYPE_HOURLY_CAP` ile duruyor.
   */
  maxVideosScanned: 3000,
  channelRequestBudget: 800,
  requestBudget: 4000,
  maxVideoAgeDays: 60,
  topicExcludeTerms: [...FACELESS_DEFAULT_EXCLUDES],
});

export interface BuiltinPreset {
  name: string;
  /** Ayarın ne işe yaradığı — arayüzde seçilince gösterilir. */
  description: string;
  config: CrawlConfigInput;
}

/**
 * Arayüzde hazır gelen ayarlar.
 *
 * Hiçbirini seçmek zorunlu değil: form zaten varsayılanlarla dolu gelir ve
 * doğrudan Başlat'a basmak çalışır. Presetler yalnızca sık kullanılan
 * kombinasyonlara kısayol.
 */
/**
 * Arayüzün sunduğu tarama bölgeleri.
 *
 * Burada, `@hype/innertube`'da değil: web paketi yalnızca shared'ı import
 * edebiliyor. Adaptör tarafındaki zaman dilimi eşlemesi ayrı bir tablo ve
 * burada olmayan bir kod orada UTC'ye düşüyor — yani listeler ayrışsa bile
 * davranış güvenli kalıyor.
 *
 * `region` alanı serbest metin DEĞİL, iki harfli kodla doğrulanıyor; bu liste
 * yalnızca "hangi ülkeleri öneriyoruz" sorusuna cevap.
 */
export const REGIONS: readonly { code: string; label: string; lang: string | null }[] = [
  { code: 'TR', label: 'Türkiye', lang: 'tr' },
  { code: 'US', label: 'Amerika Birleşik Devletleri', lang: 'en' },
  { code: 'GB', label: 'Birleşik Krallık', lang: 'en' },
  { code: 'DE', label: 'Almanya', lang: 'de' },
  { code: 'FR', label: 'Fransa', lang: 'fr' },
  // Hollandaca henüz algılanamıyor; dil önerisi uydurulmuyor.
  { code: 'NL', label: 'Hollanda', lang: null },
  { code: 'ES', label: 'İspanya', lang: 'es' },
  { code: 'IT', label: 'İtalya', lang: 'it' },
  { code: 'RU', label: 'Rusya', lang: 'ru' },
  { code: 'IN', label: 'Hindistan', lang: 'hi' },
  { code: 'JP', label: 'Japonya', lang: 'ja' },
  { code: 'KR', label: 'Güney Kore', lang: 'ko' },
  { code: 'ID', label: 'Endonezya', lang: null },
  { code: 'SA', label: 'Suudi Arabistan', lang: 'ar' },
  { code: 'AE', label: 'Birleşik Arap Emirlikleri', lang: 'ar' },
  { code: 'EG', label: 'Mısır', lang: 'ar' },
  { code: 'BR', label: 'Brezilya', lang: 'pt' },
  { code: 'MX', label: 'Meksika', lang: 'es' },
  { code: 'AR', label: 'Arjantin', lang: 'es' },
  { code: 'CA', label: 'Kanada', lang: 'en' },
  { code: 'AU', label: 'Avustralya', lang: 'en' },
];

/**
 * Yürüyüş dili olarak seçilebilen diller — algılayıcının GERÇEKTEN ayırt
 * edebildikleri (`@hype/core` `pipeline/language.ts`). Liste kasten kısa:
 * ayırt edemediğimiz bir dili sunmak, kullanıcıya çalışmayan bir filtre vaat
 * etmek olurdu.
 */
export const CRAWL_LANGUAGES: readonly { code: string; label: string }[] = [
  { code: 'tr', label: 'Türkçe' },
  { code: 'en', label: 'İngilizce' },
  { code: 'de', label: 'Almanca' },
  { code: 'fr', label: 'Fransızca' },
  { code: 'es', label: 'İspanyolca' },
  { code: 'it', label: 'İtalyanca' },
  { code: 'pt', label: 'Portekizce' },
  { code: 'ru', label: 'Rusça' },
  { code: 'ar', label: 'Arapça' },
  { code: 'ja', label: 'Japonca' },
  { code: 'ko', label: 'Korece' },
  { code: 'zh', label: 'Çince' },
  { code: 'hi', label: 'Hintçe' },
];

/** Bölgenin baskın içerik dili; algılayamadığımız diller için `null`. */
export function languageForRegion(region: string | null | undefined): string | null {
  if (typeof region !== 'string') return null;
  const upper = region.toUpperCase();
  return REGIONS.find((r) => r.code === upper)?.lang ?? null;
}

export const BUILTIN_PRESETS: readonly BuiltinPreset[] = [
  {
    name: 'Yeni kanallar · 30 gün',
    description: 'Son bir ayda açılmış ve videoları istikrarlı biçimde izlenen en taze kanallar.',
    config: {
      mode: 'channel',
      maxChannelAgeDays: 30,
      minSubs: null,
      maxSubs: null,
      maxVideoAgeDays: 60,
    },
  },
  {
    name: 'Yeni kanallar · 60 gün',
    description: 'Son iki ayda açılmış, en az dört yüklemesi ve güçlü medyanı olan kanallar.',
    config: {
      mode: 'channel',
      maxChannelAgeDays: 60,
      minSubs: null,
      maxSubs: null,
      maxVideoAgeDays: 60,
    },
  },
  {
    name: 'Yeni kanallar · 90 gün',
    description: 'Varsayılan kanal radarı: son üç ayda açılmış istikrarlı kanallar.',
    config: {
      mode: 'channel',
      maxChannelAgeDays: 90,
      minSubs: null,
      maxSubs: null,
      maxVideoAgeDays: 60,
    },
  },
  {
    name: 'Küçük kanallar (1B–10B abone)',
    description:
      'En dar av alanı. Yeni başlayan kanalların patlayan videolarını arar; bulması en zor ama en "keşif" hissi veren ayar.',
    config: { minSubs: 1000, maxSubs: 10_000, minViews: 5000 },
  },
  {
    name: 'Dengeli (1B–50B abone)',
    description:
      'Varsayılan. Küçük ama tamamen yeni olmayan kanallar; hem yeterince sonuç bulur hem de dev kanallara boğulmaz.',
    config: {},
  },
  {
    name: 'Büyüyen kanallar (10B–250B abone)',
    description:
      'Oturmuş ama hâlâ küçük sayılan kanallar. Daha çok sonuç verir, çarpanlar genelde daha düşüktür.',
    config: { minSubs: 10_000, maxSubs: 250_000, minViews: 25_000 },
  },
  {
    name: 'Türkçe içerik',
    description:
      'Dengeli ayarın Türkçe hâli. İçeriği asıl belirleyen tohum terimlerinin dili; bölge beyanı ek bir sinyal.',
    config: {
      // Preset artık iki kaldıracı birlikte kuruyor: tohum dili İÇERİĞİ,
      // bölge ise ALGORİTMAYI Türkiye'ye çekiyor.
      region: 'TR',
      seedQueries: [
        'belgesel',
        'yemek tarifi',
        'köy hayatı',
        'gezi vlog',
        'tarih',
        'nasıl yapılır',
        'doğa',
        'teknoloji inceleme',
        'kısa film',
      ],
    },
  },
] as const;
