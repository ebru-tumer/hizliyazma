# VURUŞ_

Arkadaşlarla aynı anda yarışılan Türkçe 10 parmak klavye hız testi
([m5bilisim](https://www.m5bilisim.com/tr/on-parmak/hiz-testi/) hız testinden esinlenilmiştir).

- Türkçe'de sık kullanılan **200 kelime**, **1 dakika**
- **Oda kur**, linki gönder; herkes kullanıcı adıyla girer, aynı kelimeler gelir
- Herkes "Hazırım" deyince **3-2-1** geri sayım, herkesin dakikası aynı anda başlar
- Oyun sırasında herkes birbirinin ilerlemesini (doğru/yanlış sayısı) canlı görür
- **Cümle yarışı** modu: odada kurucu modu seçer; herkese aynı anlamlı Türkçe cümle gelir, noktalama ve büyük/küçük harf dahil harfi harfine yazılır, **ilk bitiren kazanır**; yazarken herkesin cümlenin neresinde olduğu renkli işaretçilerle görünür
- Bitişte her oyuncunun sonuç kartı (DBK, doğru/yanlış, hata oranı, klavye ısı haritası)
- İki liderlik tablosu: **Tek başına** ve **Arkadaşlarla**

Sonuçlar (DBK, hata oranı vb.) sunucuda hesaplanır; formüller m5bilisim ile aynıdır:
DBK = doğru yazılan kelimelerin karakter sayısı (boşluk dahil) ÷ 5.

## Yerelde çalıştırma

```powershell
npm install
npm start
```

Sonra http://localhost:3000 adresini aç. `DATABASE_URL` tanımlı değilse sonuçlar `data.db` (SQLite) dosyasına yazılır.

## Yayınlama (Render + Supabase, ücretsiz)

1. **Veritabanı:** [supabase.com](https://supabase.com) → yeni proje → *Project Settings → Database → Connection string (URI)* kopyala.
   (Render ücretsiz planında IPv4 gerekiyorsa Supabase'in "Session pooler" adresini kullan.)
2. **Sunucu:** [render.com](https://render.com) → *New → Web Service* → bu GitHub reposunu seç.
   - Build command: `npm install`
   - Start command: `npm start`
   - *Environment* bölümüne `DATABASE_URL` = kopyaladığın adres
3. Render'ın verdiği `https://...onrender.com` adresi sitenin adresi. Oda linkleri otomatik bu adresle oluşur.

> Ücretsiz Render planı 15 dk kullanılmayınca uyur; ilk açılış ~30 sn sürebilir. Aktif bir oda varken sunucu uyumaz.

**Gizlilik:** Şifre/anahtar repoya yazılmaz. `.env` ve veritabanı dosyaları `.gitignore` içindedir; bağlantı adresi sadece Render ortam değişkeninde durur.

## Dosyalar

| Dosya | Görev |
| --- | --- |
| `server.js` | Express + WebSocket: odalar, hazır/geri sayım, canlı ilerleme, sonuç |
| `scoring.js` | m5 formülleriyle sonuç hesabı, doğrulama |
| `db.js` | Postgres (yayın) / SQLite (yerel) leaderboard |
| `words.js` | 200 kelimelik liste |
| `public/` | Arayüz (HTML, CSS, JS) |
