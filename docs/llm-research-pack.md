# Radar + LLM: tek dosya

Radar çalışırken panelde **LLM araştırma dosyasını indir** bağlantısına tıkla.
Windows'ta `llm-arastirma.cmd` veya `pnpm.cmd research:export` aynı JSON'u
`exports/llm-arastirma.json` olarak yazar. Dosyayı ChatGPT, Claude veya Gemini'ye
yükle ve "Dosyadaki araştırma görevini uygula" de. Canlı rakip araştırması için web erişimi gerekir.

Paket, kanal modunda yakalanmış ve kullanıcı tarafından çöpe atılmamış tüm kanalları
tekilleştirerek aktarır. Kanal başına en yeni 15 gözlenen video, yakalama kartı,
uzun video metrikleri ve varsa aynı videonun iki son gerçek izlenme gözlemi bulunur.
Dil başlıklardan tahmindir. Kanal ülke beyanı izleyici ülkesi değildir.
Önceden toplanan ham pazar örnekleri varsa tarih ve bölgesiyle tarihsel kanıt olarak eklenir.
Büyük dosyalarda modelin bağlam sınırı olabilir; kapsamı ve okunabilen kayıtları raporlaması istenir.

Yerel model, embedding, semantik kümeleme, sorgu onayları, pazar örneklemesi ve
puanlama kodları kaldırılmıştır. Keşif, SQLite, gerçek izlenme gözlemleri, CSV/HTML
ve tekil video dışa aktarımı korunur. Mevcut veritabanı, yedekler ve eski raporlar silinmez.
Ollama ve modelleri bilgisayardan otomatik kaldırılmaz.

## V3: radar özeti

Panelde Radar özeti sekmesi, mevcut keşif ekranını kapatmadan takip kapsamını,
son yakalanan kanalları, gerçek izlenme artışını, başlık dili dağılımını, veri
kalitesini ve ölçülen sorgu verimini gösterir. Özet yalnız istendiğinde hesaplanır,
60 saniye önbelleğe alınır. İzlenme artışı kanal toplamı değildir: kanaldan bir
uzun video seçilir ve gözlenen artış gerçek geçen süreye göre sıralanır.
Yeni veriler geldikçe boş tablolar dolacaktır. Tek JSON dışa aktarımı korunur.

## Faz 16–20: Niş araştırması

Niche intelligence: güçlü/umut verici kanallar, 11 çok dilli konu sözlüğü; konu başına en az iki başlık ve %25 kapsama. Gruplar örtüşebilir, bilinmeyenler ayrı kalır. Mikro niş ifadeleri aynı dilde en az iki kanalda ve kanal başına en az iki videoda görülen iki kelimelik ifadelerdir. Benzerlik ortak ifadelerin Jaccard oranıdır; sahiplik, tercüme veya kopyalama kanıtı değildir. 40'tan fazla kanalda görülen ifadeler çift üretmez; çıktı 100 mikro niş ve 200 çift ile sınırlıdır. Diller arası boşluklar yalnız gözlenen havuzda keşif hipotezidir. Panel aynı rapordan güncel sınıfları, nişleri ve sorgu başına kalite verimini gösterir. Senaryo örneklemi varsayılan olarak strong/promising, 20–40 dakika; açık kanal ID seçiminde 8–60 dakika, her durumda açıkça format dışı başlıklar elenir. Metadata örneklemi üretim doğrulaması veya altyazı indirme değildir. Geçmiş kayıtlar değişmez.

## Canlı denetim

`pnpm.cmd research:audit 3` iki eşit 3 günlük zaman penceresini karşılaştırır (1–30 gün seçilebilir). Salt okunur bağlantı kullanır, tarama durdurulmaz. Tarihli `exports/kesif-denetimi-*.json` çıktısı saklanır. Tamamen pencere içinde kalan, geçerli tohum istatistiği bulunan tamamlanmış/iptal edilmiş otomatik turlar ölçülür. Kalite bugünkü snapshot üzerinden hesaplanır; geçmişteki kaliteyi yeniden kurmaz. Sonuç kontrollü A/B testi değildir. Tekrarlı parser olayları aynı tip/sınıf için dakikada bir ile sınırlanır, sonraki olay bastırılan sayıyı özetler. Kütüphanenin kendi doğrudan stderr uyarıları bu kapsamın dışında kalabilir.

Araştırma ve senaryo exportları ile otomatik sorgu planlama da salt okunur SQLite bağlantısını kullanır; güncel şema gerekir, eksik DB oluşturulmaz. Denetim, saklanan benzersiz kanal sayısının yanında ilk saklanan kartı ilgili pencereye düşen kanalları da ayrı sayar. Bu ilk görülme veya tarihsel sınıf değildir.

## Manuel kalite kontrolü ve diller arası tekrar adayları

`pnpm.cmd research:review 12` her sınıftan en fazla 12, toplam en fazla 60 kanal içeren `exports/kanal-inceleme.json` dosyası üretir. Dil tahminleri arasında dönüşümlü, performans sıralı seçimdir; rastgele örneklem değildir. Her kanalda beş video ve boş inceleme alanları bulunur. Salt okunur DB, ağ isteği yoktur. `crossLanguageCandidates` alanı en az üç farklı, tam eşit ve dakika sınırına yuvarlanmamış 8–60 dk süre; en az iki eşleşmede ortak uzun kelime veya dört haneli sayı ve farklı başlık dili tahmini arar. Bir kanalda aynı süreyi paylaşan videolar ve 12'den fazla kanalda görülen süreler dışarıda kalır. Bu yalnız inceleme adayıdır; çeviri, kopya, sahiplik veya yayın sırası doğrulaması değildir. Dublaj/süre değişimi olan içerikleri kaçırabilir. Mevcut kayıtlar değiştirilmez.

## Re-edited cross-language leads (P14)

The separate reeditedContentLeads report compares non-round long-video
durations within three seconds, with explicit multilingual entity/topic
anchors. A channel pair needs three unambiguous one-to-one video matches
and at least two distinct anchor IDs. At least one match must have a
nonzero duration difference. Crowded duration windows are skipped, shared
video IDs and ambiguous counterpart edges are excluded. Estimated earlier
publication is a separate hint with a minimum seven-day gap; mixed order
never establishes a source. The dictionary is intentionally limited and
does not constitute translation, audiovisual matching or copyright proof.
No network calls, additional requests or changes to channel verdicts.

### Combined competitor evidence

Metadata candidate pairs are joined to local authorized thumbnail and sampled
frame fingerprints by exact video AND channel IDs. Each report is parsed,
bounded and validated independently; malformed or missing files do not prevent
metadata export. Visual results are recomputed from fingerprints, not trusted
from precomputed flags. Unmeasured modalities remain unknown. Thumbnail
similarity alone is not footage evidence; sampled frame similarity alone is
not proof of copying. Conflicting owner IDs and ambiguous metadata matches
are excluded. Report counts refer to the bounded input candidate lists, not
the entire market. No new network calls or local AI.

### Local audio fingerprint evidence

Run `pnpm research:audio <local-video-manifest.json>` with the same authorized
local-video manifest as monetization:frames (up to 12 videos). Eight interior
eight-second windows are decoded by FFmpeg to 8 kHz mono signed 16-bit PCM.
Quiet/low-variation samples are omitted; SHA-256 identifies exactly matching
decoded samples, not perceptually similar audio. At least four informative
windows per video and two distinct matching hashes are required for a lead.
Repeated identical windows count once. This deliberately does not recognize
translation, dubbing, shifts or most re-encoding. No network calls or model.
The combined competitor report joins audio by exact video/channel IDs.
