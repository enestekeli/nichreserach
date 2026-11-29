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
