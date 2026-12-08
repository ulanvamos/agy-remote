# AGY Remote — Antigravity 2.0 Android Tablet App & Termux Bridge

Android tabletler (ve telefonlar) için **Antigravity 2.0 masaüstü** tasarımına uyarlanmış, **Termux** üzerinde çalışan yerel **Antigravity CLI (`agy`)** kontrol uygulaması.

> **Doğrudan Son Sürüm APK İndir (`v3.1.0`):**
> **[⬇️ AgyRemote.apk İndir (Latest Release)](https://github.com/ulanvamos/agy-remote/releases/download/latest/AgyRemote.apk)**

---

## Öne Çıkan Özellikler

### Antigravity 2.0 Dokunmatik Tablet Arayüzü
- **Temiz Masaüstü Estetiği:** Katmanlı koyu obsidian yüzeyler, sol kenar çubuğu (`New Conversation`, `Automations`, `Plugins & MCP`, sohbet arama, `Unread` / `Idle` gruplaması), üst başlıksız sade yanıt akışı (`Thought for Xs ›`) ve sol kenarda tıklanabilir konuşma minimap noktaları.
- **Model & Reasoning Effort Seçici:** Prompt kartı içinden tek dokunuşla `agy models` çıktısını canlı okuyup model, düşünme seviyesi (`Auto` / `Low` / `Medium` / `High`) veya özel model ID seçimi.
- **Onay / Çalışma Modu Seçici:** Prompt kutusundan anında `Auto`, `Accept Edits`, `Plan` ve `YOLO (Skip Permissions)` geçişi.
- **Zengin Markdown & Kod Kartları:** Tablolar, alıntı blokları, checklist kutucukları, kod bloklarında tek tıkla kopyala + **terminalde çalıştır (`>_`)**, yanıtı **Android Paylaş**, ham metin görünümü ve yeniden üretme (`↻`).
- **Görsel / Dosya Ekleme & Otomatik Tamamlama:**
  - `+` menüsünden Android galerisinden ekran görüntüsü/dosya seçip Termux'a yükleme ve önizleme çipiyle prompta ekleme.
  - Prompt içinde `/` yazdığında **slash komutları**, `@` yazdığında aktif çalışma alanındaki **dosyalar** otomatik tamamlanır.

### Sürüklenebilir Sağ Yardımcı Panel (Yatay Tablette Bölünmüş Ekran)
- **Canlı Terminal (PTY + Offline `xterm.js`):** Gerçek Linux `pty` üzerinde kalıcı `agy TUI`, `agy -c` ve `Termux Shell` oturumları; uygulama arka plana geçse bile kopmayan oturum + 64 KB scrollback + tablet dokunmatik tuş barı (`ESC`, `TAB`, `CTRL+C`, `CTRL+D`, ok tuşları, `ENTER`, `/help`, `/model`, `/clear`, `A-/A+`).
- **Changes (Git Diff Review + Commit & Push):** Yanıt altında otomatik görünen `X files changed +N -M [Review]` özeti, aktif branch rozeti, renkli diff görüntüleyici (untracked dosyalar dahil) ve doğrudan panelden **Commit & Push**.
- **Files:** Termux proje klasörlerinde gezinme, dosya önizleme ve tek dokunuşla `@dosya` olarak prompta ekleme.
- **Plugins & MCP:** Canlı `agy mcp list`, `agy plugin list` ve `agy agents` görünümü.

### Native Android & Arka Plan Termux Otomasyonu
- **Termux'u Açmadan Arka Planda Otomatik Çalışma:** Uygulama açıldığında veya öne geldiğinde köprüyü kontrol eder; kapalıysa `com.termux.RUN_COMMAND` ile Termux'u ekrana getirmeden arka planda sessizce başlatır.
- **4 Adımlı Termux Kurulum Sihirbazı:** Termux kurulu değilse resmi GitHub APK sayfasını açar, arka plan iznini ister, köprüyü tek dokunuşla otomatik kurar ve `agy` CLI'yı doğrular.
- **Native Android Özellikleri:** Mikrofon butonuna bağlı Android sesli dikte, arka planda görev bitince yerel bildirim, dokunsal geri bildirim (haptic), Android paylaşım menüsü ve **Uzun İşlemlerde Ekranı Açık Tut** ayarı.

---

## Hızlı Kurulum

### 1. APK'yı Kur
1. Tablette **[AgyRemote.apk](https://github.com/ulanvamos/agy-remote/releases/download/latest/AgyRemote.apk)** dosyasını indirip kur.
2. Uygulamayı açtığında **Termux Kurulum Sihirbazı** seni 4 adımda otomatik yönlendirecektir (Termux kurulumu → Arka plan izni → Otomatik köprü kurulumu → `agy` doğrulama).

### 2. Manuel Termux Kurulumu / Güncelleme (Opsiyonel)
Termux içinde elle kurmak veya köprüyü güncellemek istersen:

```bash
mkdir -p ~/agy-remote/termux-bridge && \
curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/agy_bridge.py -o ~/agy-remote/termux-bridge/agy_bridge.py && \
curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/install.sh -o ~/agy-remote/termux-bridge/install.sh && \
bash ~/agy-remote/termux-bridge/install.sh && agy-bridge start
```

Köprü yönetim komutları:
```bash
agy-bridge start      # Arka planda başlatır (http://127.0.0.1:8787)
agy-bridge status     # Çalışma durumunu gösterir
agy-bridge logs       # Canlı logları izler
agy-bridge restart    # Yeniden başlatır
agy-bridge stop       # Durdurur
```

### Aynı Wi-Fi / Tailscale Üzerinden Erişim (Opsiyonel)
```bash
AGY_BRIDGE_HOST=0.0.0.0 AGY_BRIDGE_TOKEN=gizli-pin agy-bridge restart
```
Ardından uygulamadaki `⚙ Settings` ekranından Köprü Adresi (`http://<cihaz-ip>:8787`) ve Token bilgisini gir.

---

## Mimari
- **`termux-bridge/agy_bridge.py`**: Sıfır harici `pip` bağımlılıklı saf Python 3 `asyncio` sunucusu (REST API + RFC 6455 WebSocket + Linux PTY + Git/FS/Upload servisleri).
- **`android-app/`**: Native Kotlin Android uygulaması (`WebViewAssetLoader`, `TermuxBridge`, sesli dikte, dosya seçici, bildirimler) + çevrimdışı gömülü `xterm.js` tablet arayüzü.
- **`.github/workflows/build-apk.yml`**: Python/Bash sözdizimi doğrulaması, resmi `@xterm/xterm` + `@xterm/addon-fit` paketleme, Gradle APK derlemesi ve otomatik GitHub Release yayını.

---

## Sürüm Geçmişi (Changelog)

### `v3.1.0`
- 4 adımlı etkileşimli **Termux Kurulum Sihirbazı** eklendi (Termux algılama, resmi GitHub APK indirme, runtime `RUN_COMMAND` izni, sıfır kopyala-yapıştır otomatik köprü kurulumu ve `agy` doğrulaması).
- Uygulamaya dönüşte (`onResume`) canlı durum yenileme eklendi.

### `v3.0.0`
- **Arka planda sessiz otomatik Termux başlatma** (`com.termux.permission.RUN_COMMAND` runtime izin akışı + açılış/dönüş otomatik başlatıcı).
- **Tabletten görsel ve dosya yükleme** (`POST /api/uploads` + Android `onShowFileChooser` + composer önizleme çipleri).
- Canlı **`/` slash komut** ve **`@dosya`** otomatik tamamlama.
- **Git Commit & Push** ve branch rozeti (Changes sekmesi).
- Yatay tablette **sürüklenebilir split-pane** ayırıcısı, konuşma minimap noktaları, aşağı in butonu, zengin Markdown (tablolar/alıntılar/checklist), Android Paylaş ve "Ekranı Açık Tut" ayarı.
- Akıllı sohbet bağlamı koruma ve yerel `<dialog>` yeniden adlandırma ekranı.

### `v2.0.0`
- **Antigravity 2.0 masaüstü** tasarımına geçiş (üst başlıksız temiz yanıtlar, `Thought for Xs`, `Unread`/`Idle` gruplaması).
- Canlı **Model & Reasoning Effort seçici** (`agy models`) ve **Mod seçici** (`Auto` / `Accept Edits` / `Plan` / `YOLO`).
- Sağ yardımcı panel: **Terminal**, **Changes (Git Diff)**, **Files** ve **Plugins & MCP** sekmeleri + **Automations**.

### `v1.0.0`
- İlk sürüm: Saf Python 3 Termux köprüsü, RFC 6455 WebSocket, Linux PTY, Android APK ve GitHub Actions otomatik APK derleme hattı.

---

## Kullanım Notu
Bu proje herhangi bir OAuth token çıkarma, dahili API taklidi veya üçüncü parti API proxy işlemi **yapmaz**; yalnızca kullanıcının kendi cihazındaki yerel resmi `agy` CLI komutunu (`127.0.0.1`) dokunmatik arayüz üzerinden yönetir. Kişisel ve yerel kullanım için tasarlanmıştır.
