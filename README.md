# YouTube Hype Radar

YouTube'un öneri ağında otonom gezinerek iki şey arayan yerel araç: **patlayan
videolar** ve **yükselen kanallar**. InnerTube tabanlı tarayıcı + canlı web paneli.

## Çalıştırma

```bash
pnpm install
pnpm dev:all      # sunucu (127.0.0.1:5178) + arayüz (127.0.0.1:5179)
pnpm forever      # sürekli tarama gözcüsü (ayrı terminalde)
```

**Windows’ta en kolayı:** `baslat.cmd` dosyasına çift tıkla — sunucuyu, paneli
ve gözcüyü GİZLİ başlatır (çıktılar `logs/` altında) ve `HypeRadar-Nobetci`
zamanlanmış görevini kurar. Görev oturum açılışında ve her 5 dakikada bir
`nobetci.ps1`'i çalıştırır: kapanan süreci yeniden başlatır, 10 dakikadan uzun
süre tarama açmayan (donmuş) gözcüyü yeniler. Bilgisayar yeniden başlasa da
tarama kendiliğinden geri gelir. Durdurmak için `durdur.cmd` (görevi de kapatır).

Neden pencere yok: Windows'ta konsol penceresine tıklamak onu seçim (QuickEdit)
moduna sokar ve o pencereye log yazan süreç seçim kalkana kadar donar — gözcü
canlı ölçümde tam böyle 86 dakika tarama açmadan durdu.

Panel: **http://localhost:5179** (ya da http://127.0.0.1:5179)

Yalnızca loopback'e bağlanır — ağdan erişilemez. Veritabanı `data/hype.db`.

## İki av modu

Panelden **Av modu** ile seçilir. Gezinme, hız yönetimi ve eleme kapılarının çoğu
ortaktır; ayrıldıkları yer *neyin* skorlandığıdır.

### Video avı — patlayan tek videolar

Bir videonun, KENDİ kanalının normalinin kaç katını aldığını arar. Çıktı: video.

### Kanal avı — yükselen kanallar

Kısa sürede açılmış ve videoları istikrarlı biçimde çok izlenen kanalları arar.
Çıktı: **kanal başına tek kart**, en çok izlenen videosu temsilci.

Bu, video avının yapısal olarak göremediği şeydir: her videosu tutan bir kanalın
medyanı zaten yüksektir, dolayısıyla hiçbir videosu sivrilmez ve kanal 1–2x
skorlarla elenir.

Modun **iki karar kapısı** vardır:

| Ayar | Varsayılan | Ne sorar |
|---|---|---|
| `maxChannelAgeDays` | 180 (kanal radarı önayarında 90) | Kanal ne kadar yeni? |
| `minChannelMedianViews` | 10.000 | Videolarının **medyanı** kaç izleniyor? |

Bir de kapı sayılmayacak bir **olabilirlik sınırı** var: `maxSubs` (kanal
radarında 500.000). Kalite eşiği değil — 90 günde 500 binden fazla abone
toplanmıyor. Alt sınır kapalıdır; küçük kanal aranan şeyin ta kendisidir.

Bilinçli olarak ikiye indirildi. Önceden bir "isabet oranı" eşiği ve ayrı bir
"başarı tabanı" da vardı; ikisi de aynı fikrin farklı yüzleriydi ve üç sayının
birbirini nasıl etkilediğini kestirmek imkânsızdı. İsabet oranı hâlâ kartta
gösteriliyor ama hiçbir şeyi elemiyor.

İki tasarım kararı özellikle önemli:

- **Kapı medyanda durur, maksimumda değil.** Tek videosu patlamış bir kanal
  maksimumla geçerdi; medyanla geçemez. "İstikrarlı biçimde çok izleniyor" fikri
  böylece ayrı bir istikrar eşiğine gerek kalmadan tek sayının içinde durur.
- **Yaş asla bir kanal "verdikt"i değildir.** Verdiktler kalıcı yazılır; yaş
  verdikt olsaydı kullanıcı eşiği gevşetince eski karar yapışırdı. `joined_at`
  yalnızca VERİ olarak saklanır, karar her taramada config'ten türetilir.

`minChannelUploads` (varsayılan 4) bir kalite eşiği değil, ölçüm zeminidir: iki
videosu olan bir kanalın "medyanı" hakkında konuşmak yanıltıcı olur.

### Tek konu işareti — neden kapı değil

Yaş ve medyan kapılarının yapısal olarak göremediği bir yanlış pozitif var: tek
bir güncel olayın üstüne binen kanallar. Yeni açılmışlar, videoları çok
izleniyor — ama bir format değil, bir dalga; olay kapanınca izlenme de kapanır.
Canlı ölçümde yakalanan iki kanalın başlıklarının %97'si ve %75'i tek bir kişinin
adını taşıyordu.

Ölçüm bunu buluyor: başlıklarda en sık geçen terimin oranı (kanal adındaki
kelimeler, hashtag'ler, sayılar ve dile ait kelimeler ayıklandıktan sonra).
Bedava — başlıklar anlık görüntüyle zaten geliyor.

**Ama eleme yapmıyor, işaret koyuyor.** Kapı olarak denendi ve isabeti **3/7**
çıktı: "factory", "thriller" gibi tür kelimeleri de %97'ye çıkıyor ve bunları
kelime sıklığıyla konu adlarından ayırmak mümkün değil — semantik bir soru. Elenenler
arasında aranan kanallar vardı; hatta *Beyond Process TV* elenirken aynı formatı
paylaşan *Beyond Factory Infinite* yalnızca daha az videosu olduğu için ölçülemeyip
geçti. Bir tarama 3–5 kart çıkardığı için yanlış eleme, yanlış işaretten çok daha
pahalı: biri kanalı sessizce yok ediyor, diğeri kartın makbuzuna bir şerh düşüyor.

Aynı karar isabet oranı için de verilmişti; ölçüm yeterince keskin değilse son söz
kullanıcının olur.

### Yaşın maliyeti — üç kaynak, biri pahalı

Kanal yaşı taramanın en pahalı bilgisiydi: canlı bir ölçümde taranan kartların
**%56'sı** "çok yaşlı" diye eleniyordu ve her biri istek harcayarak öğreniliyordu.
Aynı karar artık üç yerden çıkabiliyor, ucuzdan pahalıya:

1. **Önbellekteki kuruluş tarihi — 0 istek.** `joined_at` kalıcı ve değişmez;
   bir kez öğrenilen kanal bir daha satın alınmaz. Ölçüm: bir taramanın "çok
   yaşlı" elemelerinin **%65'i** yaşı zaten kayıtlı kanallara aitti.
2. **Anlık görüntüdeki en eski yükleme — 0 ek istek.** Bir video kanal
   kurulmadan yüklenemez, yani en eski yüklemenin yaşı kanal yaşının alt
   sınırıdır. Yalnızca ELEME yönünde geçerli (hepsi tazeyse kanal genç
   *demek değildir*, sık yükleyen eski bir kanal da öyle görünür). 378 kanalda
   ölçüldü: yaşlı kanalların **%63'ü** böyle, *Hakkında* isteği harcanmadan
   eleniyor.
3. **`getAbout`'un kuruluş tarihi — 1 istek.** Kabul kararı hâlâ yalnızca buradan
   çıkar; ilk ikisi yalnızca elemek için kullanılır.

Eleme sebebi üçünde de `channel_too_old`; hangisinin çalıştığı olayın `stage`
alanından okunur (`channel_cache` = bedava, `score` = kanıt ya da istek).

Kanal başına maliyet: en fazla 2 istek (anlık görüntü) + 1 istek (Hakkında,
yalnızca medyan kapısını, abone tavanını ve yaş kanıtını geçenler için).

## Nasıl çalışıyor

1. **Tohumlama.** Arama üzerinden başlar (`seedQueries`). Ana sayfa da denenir ama
   anonim oturumda YouTube video yerine "giriş yap" kartı döndürür — canlı testte
   doğrulandı. **Tohum terimleri taramanın dilini belirler:** Türkçe içerik için
   Türkçe yazın.
2. **Gezinme.** Öneri rafından epsilon-greedy ile dallanır (%80 en hızlı komşu,
   %20 rastgele — yankı fanusuna girmemek için). Derinlik sınırına gelince yeni
   tohum alır.
3. **Eleme (5 kapı, ucuzdan pahalıya).** Shorts/canlı/liste → yaş, izlenme ve hız
   ön filtresi → kanal önbelleği → kanal isteği → skor eşiği. İlk iki kapı graf
   trafiğinin ~%90'ını bedava eler; kanal isteği tek pahalı adımdır.
4. **Skorlama.** *Video avında* ana metrik: yaş-normalize izlenme ÷ kanalın son
   videolarının **medyanı**. Ortalama kullanılmaz — kanalın önceki tek viral
   videosu ortalamayı zehirler ve tam aradığımız kanalları gizler. Kanal geçmişi
   yoksa abone-oranı (VSR) yedeği devreye girer ve arayüzde **ayrı renkte**
   gösterilir. *Kanal avında* skorlanan birim video değil kanaldır: yukarıdaki
   iki kapı uygulanır, kart mor rozetle ayrılır.

## Bölge ve dil

İkisi de panelde ayrı ayarlardır ve **etkileri eşit değildir** — bu ölçülerek
saptandı, varsayılmadı.

- **Bölge (algoritma)** — istek başlıklarına ülke/saat dilimi/dil beyanı basar.
  YouTube bunu gerçekten görüyor (`/sw.js_data` üzerinden doğrulandı) ama öneri
  grafını kayda değer biçimde **yönlendirmiyor**: ölçümde 15 puanlık eşiğe karşı
  yalnızca +5 puan fark üretti. Panelde de böyle yazıyor; sahte bir vaat
  vermemek için.
- **Yürüyüş dili** — asıl kaldıraç budur. Yandaki önerilerden yalnızca hedef
  dildeki kartların üstünden yürünür. Canlı ölçümde `language_mismatch`
  elemeleri, tohumlar da hedef dilde yazılınca 44'ten 13'e düştü.
- **Ülke (kanal filtresi)** — kanalın *beyan ettiği* ülkeye bakar. Dil filtresi
  yürüyüşü daraltırken (bir taramada 1011 kartın 565'i reddedildi) bu filtre
  yürüyüşü serbest bırakıp elemeyi kanal düzeyinde yapar.

Tohum alanı boş bırakılırsa seçili dile uygun varsayılan konulara düşülür —
Almanca seçiliyken Türkçe "belgesel" yazmak zorunda değilsiniz.

## Havuz görünümü

Sonuç listesinde **görünüm filtresi yoktur.** Elemeyi tarama zaten yapıyor ve bir
taramadan 3–5 kart çıkıyor; onları ikinci bir filtre katmanıyla dilimlemek eleme
değil, kaybetme riski üretiyordu. Nitekim öyle de oldu: görünmeyen bir 5x çarpan
varsayılanı, yakalanan bütün kanalları gizledi (kanal skoru bir video çarpanı
değil, medyan izlenme/abone oranıdır — 320B aboneli gerçek bir yükselen kanalın
oranı 0.05 çıkıyor).

Liste en yeni yakalama başta sıralanır. `geçmiş` düğmesi tüm taramaların
sonuçlarını yükler, `canlıya dön` geri getirir.

## Veri politikası

**Hiçbir şey silinmez.** Elenen videolar bile metrikleriyle saklanır, çünkü asıl
değer sonradan çıkar: "eşiği 3'e düşürseydim geçen ay ne gelirdi?" sorusu ancak
o veri dururken cevaplanabilir. Budama yalnızca açık istek üzerine çalışır
(`pruneArchive`).

## Ban riskine karşı

İstekler arası 1,2–3,2 sn jitter, saatlik tavanlar (700 toplam / 200 pahalı sınıf),
tek kalıcı misafir kimliği (rotasyon yok — geri dönen misafir daha az bot gibi
görünür), proxy yok, giriş yok. InnerTube kısıtlarken çoğu zaman temiz 429
döndürmez, sessizce bozulur; sistem bunu semantik olarak sezip 15–45 dakikalık
mola verir ve mola süresi yeniden başlatmayla sıfırlanmaz.

## Mimari

pnpm monorepo, hexagonal çekirdek:

- `packages/shared` — Zod şemaları, domain tipleri, WS protokolü
- `packages/core` — saf tarama motoru (durum makinesi, filtreler, skorlama); I/O yok
- `packages/innertube` — youtubei.js adaptörü (hız yöneticisi, normalizer)
- `packages/db` — SQLite + Drizzle kalıcılık
- `apps/server` — Fastify REST + WebSocket olay akışı
- `apps/web` — React paneli

`@hype/core` hiçbir altyapı kütüphanesi import etmez; bu sayede tam bir tarama
sahte gateway ve sanal saatle milisaniyede deterministik test edilir.

```bash
pnpm verify   # lint + typecheck + test
pnpm --filter @hype/innertube capture   # canlı YouTube'dan golden fixture yenile
```

## Önemli not (ToS / gayriresmî API)

Bu araç YouTube'un resmî olmayan InnerTube API'sini kullanır ve yalnızca herkese
açık metadata okur; medya indirmez, giriş yapmaz, proxy kullanmaz. İstekler
kasıtlı olarak insan-hızında sınırlandırılmıştır. YouTube Hizmet Şartları'yla
çelişebilir; kişisel araştırma amaçlı, kendi sorumluluğunuzda kullanın.

## LLM ile tek dosyadan niş araştırması

Radar panelindeki **LLM araştırma dosyasını indir** bağlantısını kullan veya Windows'ta
`llm-arastirma.cmd` çalıştır. `exports/llm-arastirma.json` dosyasını web erişimli bir LLM'e ver.
Yerel Ollama, embedding, kümeleme ve pazar puanlama kaldırıldı. [Kullanım ve kapsam](docs/llm-research-pack.md).

### Araştırma uygunluğu ve adaptif keşif (Faz 12–15)

`llm-arastirma.json` artık her kanal için `researchFit` ve havuz için `researchFitSummary` içerir. Strong: en az 8 olgun uzun video, en az %50 hedef süre ve 10 bin medyan; promising: en az 3 olgun video, en az 2 hedef süreli video, %35 hedef süre ve 5 bin medyan. Tek viral video, olası fiziksel çekim veya oyun sinyalleri incelemeye ayrılır. Bayat/eksik veri yeterli sayılmaz. Bunlar başlık ve performans temelli aday sınıflarıdır, faceless üretimin doğrulaması değildir. Mevcut kayıtlar ve takip geçmişi korunur.

Otomatik gözcü aynı dilde güçlü/umut verici kanalların olgun başlıklarından tekrar eden 2–3 kelimelik sorgu adayları çıkarır. Tur başına en çok iki deneme slotu, aday yoksa statik havuz kullanılır. Sorgu ödülü son 80 uygun turun benzersiz saklanan kanallarına dayanır (strong=1, promising=0.5, diğerleri=0); güncel sınıflandırma kullanılır, tarihsel nedensellik veya gerçek HTTP sayısı değildir. Mevcut 120 sorgu ve dil rotasyonu korunur. Yeni sorgular en çok 60 aday/dil ile sınırlıdır; AI kullanılmaz. Veritabanı migrasyonu gerekmez.
