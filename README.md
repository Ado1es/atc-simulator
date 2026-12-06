# ATC Kule POV & Ground Radar Simülatörü (v2 — Online Oda, Mobil & GitHub Pages Uyumlu)

Paralel pistli (`03L/21R` ve `03R/21L`) meydan chart'ına göre modellenmiş, **3D Kule POV** ve **Profesyonel Ground/Pattern Radar (SMR)** ekranlarından oluşan gerçek zamanlı ATC simülatörü.

## Yenilikler (v2)
- **⚡ `IŞINLA` (Teleport) Butonu**: Seçili uçağı haritada tıkladığınız herhangi bir Kırmızı (Yer) veya Mavi (Hava) noktaya tek tuşla anında ışınlar.
- **🎯 Sıfır Taşmalı (Zero-Overshoot) "Fly-By" Dönüş Geometrisi**: Gerçek FMS/RNAV uçuş bilgisayarları gibi köşe noktasından önce (`d = R * tan(Δθ/2)`) dönüşe başlar, keskin dönüşlerde hızını otomatik düşürür ve dönüş bittiğinde milimetrik olarak çizdiğiniz hattın tam üstüne oturur.
- **🛫 Gerçekçi Kalkış & İniş Fiziği**: Kalkışta pist üzerinde hızlanma koşusu (`z=0`) -> `Vr` burun kaldırma (rotation) -> tırmanış hipotenüsü; inişte alçalma açısı -> 50 ft altında **Flare** (burun kaldırma ve süzülme yumuşatma) -> teker koyma ve pist içi frenleme.
- **🌐 Bilgisayarsız / Sunucusuz Online Oda Sistemi (Mobil & GitHub Pages)**: Uzaktaki arkadaşlarınızla telefon, tablet veya bilgisayardan sadece **Oda Kodu** paylaşarak (WebRTC P2P üzerinden) eşzamanlı oynama imkanı.

---

## GitHub Pages Üzerinden Ücretsiz Yayınlama (Bilgisayar Açık Olmadan Telefondan/Uzaktan Kullanım)

Proje klasörü doğrudan GitHub Pages ile %100 uyumlu statik mimaride hazırlanmıştır:

1. [github.com](https://github.com) hesabınızda yeni bir **Public** repository oluşturun (örneğin `atc-simulator`).
2. Bu klasörün (`C:\Users\easaf\.gemini\antigravity\scratch\atc-simulator`) içindeki tüm dosya ve klasörleri (`index.html`, `radar.html`, `tower.html`, `dual.html`, `.nojekyll`, `css/`, `js/`, `shared/`) repository'ye yükleyin (**Add file -> Upload files** ile sürükleyip bırakabilirsiniz).
3. Repository sayfasında **Settings** -> sol menüden **Pages** sekmesine girin.
4. **Build and deployment -> Branch** kısmında `main` (veya `master`) dalını ve `/ (root)` klasörünü seçip **Save** butonuna basın.
5. 1 dakika içinde siteniz `https://KULLANICI_ADINIZ.github.io/atc-simulator/` adresinde yayına girer!

### Uzaktaki Arkadaşınla Nasıl Bağlanırsın?
1. Sen (veya arkadaşın) telefondan/bilgisayardan GitHub Pages linkini açar.
2. **Yeni Online Oda Kur** kutusundaki kodu (ör. `LTAC-4821`) arkadaşına gönderir (veya **Davet Linkini Kopyala** butonuna basıp WhatsApp/Discord'dan atar) ve **Radar Olarak Kur** (veya **Kule Olarak Kur**) butonuna basar.
3. Uzaktaki arkadaşın aynı linkten girip **Arkadaşının Odasına Katıl** kısmına `LTAC-4821` yazar ve **Kule POV Katıl** (veya **Radar Katıl**) butonuna basar. Bilgisayar sunucusuna ihtiyaç olmadan doğrudan birbirinize bağlanırsınız!
