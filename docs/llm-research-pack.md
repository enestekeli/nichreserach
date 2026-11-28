# Tek dosyalık LLM araştırması

Radar açıkken depo kökünde `pnpm research:export` çalıştır (Windows: `pnpm.cmd research:export`).
Windows'ta `llm-arastirma.cmd` dosyasına çift tıklamak da aynı işlemi yapar ve çıktıyı Explorer'da seçer.

Çıktı: `exports/llm-arastirma.json`. ChatGPT, Claude, Gemini veya dosya okuyabilen başka bir modele yükle.
"Dosyadaki araştırma talimatını uygula" demen yeterli. Canlı araştırma için modelin web erişimi olmalı.

Varsayılan paket ilk 100 aday, 20 izleme kanalı ve referansları içerir. Tüm aday ve izleme kanallarını
aktarmak için `pnpm.cmd research:export --all` kullan. Daha büyük paketler modelin bağlam sınırına
takılabilir. Elenen kanallar aktarılmaz; sayıları ve seçim yöntemi pakette belirtilir.
Video listesi kanal başına en yeni 8 uygun uzun video ve en çok izlenen gözlenen videoyu içerir.
Mevcut ham pazar örnekleri varsa aynı dosyaya eklenir; eski olabilecekleri gözlem tarihlerinden anlaşılır.

Bu komut yeni YouTube isteği, Ollama çağrısı, embedding veya görsel indirme yapmaz.
Mevcut keşif veritabanından okur ve tek JSON yazar. Eski yerel AI akışının çalıştırılması gerekmez.
Radarın kendisi değişmez. Öncelik puanı, canlı rekabet veya gelir tahmini üretmez.
