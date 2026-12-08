# AGY Remote (Android Tablet App + Termux Bridge)

Android tabletinde **Termux** içinde çalışan **Antigravity CLI (`agy`)** için OLED siyah, dokunmatik sohbet + canlı terminal (PTY) destekli yerel Android uygulaması ve sıfır-bağımlılıklı Termux arka plan köprüsü.

## Özellikler
- **Saf OLED Siyah Antigravity Arayüzü:** Sol tarafta proje/klasör ve sohbet listesi (geniş tablette sabit panel, dikeyde kayar menü), altta çok renkli ambient glow + sesli girişli prompt çubuğu, yanıt süreleri (`Worked for Xs`) ve açılır düşünme/araç izleme kartları.
- **İki Mod Tek Uygulamada (+ Yatay Tablette Split View):**
  - **Sohbet Modu:** `agy -p --output-format stream-json` ile canlı akış, Markdown/kod blokları, tek tıkla kopyalama, model/effort/mod seçimi.
  - **Canlı Terminal (PTY):** Gerçek Linux `pty` + offline gömülü `xterm.js` ile interaktif `agy` TUI veya Termux kabuğu + tablet özel tuş barı (`ESC`, `TAB`, `CTRL+C`, `↑/↓/←/→`, `/help`, `/model`, `A-/A+`).
  - **Bölünmüş Ekran (Split):** Yatay tablette (≥960dp) Sohbet ve Canlı Terminal yan yana.
- **Native Android Özellikleri:**
  - `com.termux.RUN_COMMAND` ile uygulama içinden **tek tıkla Termux köprüsünü başlatma/durdurma**.
  - Android yerel sesli dikte (mikrofon butonu).
  - Arka planda görev tamamlandığında yerel Android bildirimi.

---

## 1. Adım: Termux Köprüsünü Tablette Kur

Android tabletinde **Termux**'u aç ve bu repoyu klonladıktan sonra kurulum betiğini çalıştır:

```bash
pkg update -y && pkg install -y python git
git clone <REPO_URL> ~/agy-remote
cd ~/agy-remote/termux-bridge
bash install.sh
```

Kurulum sonrasında:
```bash
agy-bridge start      # Arka planda başlatır (http://127.0.0.1:8787)
agy-bridge status     # Çalışma durumunu kontrol eder
agy-bridge logs       # Canlı logları gösterir
agy-bridge stop       # Durdurur
```

> **Önemli:** `install.sh` otomatik olarak `~/.termux/termux.properties` dosyasına `allow-external-apps = true` ekler. Bu ayarın aktif olması için Termux'u bir kez tamamen kapatıp (`exit`) yeniden aç.

---

## 2. Adım: Android APK'yı Al ve Tablete Kur

Bu projeyi GitHub'a yüklediğinde `.github/workflows/build-apk.yml` otomatik olarak çalışır ve `xterm.js` dahil hazır **`AgyRemote-APK`** (`app-debug.apk`) dosyasını oluşturur:

1. GitHub reponda **Actions** sekmesine gir.
2. En son **Build Android APK** çalıştırmasına tıkla.
3. Alt kısımdaki **Artifacts** bölümünden **`AgyRemote-APK`** dosyasını doğrudan Android tabletine indir ve kur.

*(İsteğe bağlı olarak Android Studio / Gradle 8.11 + JDK 17 ile yerelde `cd android-app && gradle assembleDebug` çalıştırarak da APK üretebilirsin.)*

---

## 3. Adım: Kullanım
1. **AGY Remote** uygulamasını tablette aç.
2. Köprü henüz çalışmıyorsa üstteki **"Termux Bağlı Değil · Başlat"** hapına (veya sol alttaki `⚙` → **Termux Başlat**) dokun.
3. Sol menüden **"Klasör / Proje Ekle"** ile Termux proje klasörlerini ekle, **"New Chat"** ile sohbete başla veya üstteki hap anahtardan **Canlı Terminal (`agy TUI`)** / **Split** görünümüne geç!

### Aynı Wi-Fi / Tailscale Üzerinden Başka Cihazdan Bağlanmak İstersen
```bash
AGY_BRIDGE_HOST=0.0.0.0 AGY_BRIDGE_TOKEN=gizli-pin agy-bridge restart
```
Ardından uygulamadaki **Ayarlar (`⚙`)** ekranından Köprü Adresi (`http://<tablet-ip>:8787`) ve Token alanını doldur.
