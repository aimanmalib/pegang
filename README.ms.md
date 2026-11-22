<p align="center">
  <img src="evidence/submission/logo-512.png" width="112" height="112" alt="Logo Pegang">
</p>

<h1 align="center">Pegang</h1>

<p align="center">
  <b>The agent for people who already hold.</b><br>
  <i>Ejen untuk orang yang sudah memegang.</i>
</p>

<p align="center">
  <a href="https://pegang.sasateguh.com">Aplikasi</a> ·
  <a href="https://pegang.sasateguh.com/skill.md">skill.md</a> ·
  <a href="https://pegang.sasateguh.com/openapi.json">OpenAPI</a> ·
  <a href="docs/ARCHITECTURE.md">Seni bina</a> ·
  <a href="docs/SECURITY.md">Keselamatan</a> ·
  <a href="README.md">English</a>
</p>

Dompet di Base memegang saham bertoken Coinbase seperti NVDAc, AAPLc dan TSLAc. Bila syarikat membayar dividen, token
itu tidak menghantar wang tunai: pengganda (multiplier) naik, jadi setiap token mewakili sedikit lebih banyak saham. Tiada apa-apa
sampai ke dompet untuk memberitahu. Harga kolam di bursa terdesentralisasi juga boleh menyimpang daripada harga rujukan, dan
aplikasi dompet tidak menunjukkan jurang itu.

Pegang ialah ejen untuk orang yang sudah memegang saham bertoken Coinbase di Base: ia menunjukkan apa yang token mereka wakili
hari ini dan memberitahu bila ia berubah. Tampal alamat dompet dan lihat unit setara saham selepas pengganda, setiap agihan yang
sampai melalui pengganda, dan harga kolam di sebelah harga rujukan. Setiap angka menyebut blok, kontrak atau suapan asalnya.

Dibina untuk Stocks Maxxing Season (Base Builder Quest), trek Agentic Stock Finance.

![Halaman utama Pegang](evidence/submission/01-home.png)

## Apa yang berfungsi hari ini

- **Halaman dompet** (`/w/<alamat>`): setiap token saham bertoken yang dipegang dompet, dalam token dan dalam unit setara saham,
  dengan sejarah pengganda dan nota sumber pada setiap angka.
- **Halaman token** (`/t/<simbol>`): perubahan pengganda, kolam berbanding harga rujukan, dan notis ejen bagi token itu.
- **Ejen**: menyemak setiap token pada kitaran tetap dan menulis notis bila token baharu muncul, kemas kini pengganda dijadualkan,
  ditarik balik atau berkuat kuasa, atau ciri yang dijeda berubah. Notis dipapar di `/feed`.
- **Laporan mingguan** (`/weekly`): dibina setiap Isnin dari detik harga hujung minggu sebelumnya.
- **Tanya Pegang** (`/ask`): soalan dalam bahasa biasa tentang pengganda, agihan dan jurang kolam, dijawab dari data laman
  ini sendiri. Ia tidak menjawab soalan nasihat, ramalan harga, cukai atau undang-undang.
- **Untuk ejen lain**: API JSON baca sahaja di bawah `/v1`, diterangkan dalam `/openapi.json` dan `/skill.md`.
- **Bahasa Inggeris dan Bahasa Melayu** di seluruh aplikasi; semua teks antara muka dalam `config/i18n/`.

Sudah dibina dan diuji tetapi dimatikan sehingga kontrak berada di Base mainnet (`config/flags.json`): Holder Pass, peti masuk
pemegang dengan taklimat peribadi, dan resit dividen. Sehingga itu `/pass` menunjukkan pratonton kad kongsi dengan simbol contoh,
tanpa alamat dan tanpa nombor pas.

## Cara ia berfungsi

![Seni bina](evidence/architecture.png)

Enjin membaca baki dan pengganda terus dari Base melalui titik RPC awam, senarai token dari Coinbase dan data kolam dari
GeckoTerminal. Ejen membandingkan setiap kitaran dengan kitaran lepas dan merekod apa yang berubah. Aplikasi web dan API membaca
pangkalan data yang sama. Dua kontrak kecil, `PegangAgent` (daftar token dan log notis) dan `PegangPass` (pas percuma yang tidak
boleh dipindah dan resit dividen EIP-712), berada dalam `contracts/`. Butiran lanjut: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Kontrak

Belum dipasang di Base mainnet. Kontrak diuji dengan Foundry, termasuk ujian invarian dan larian atas salinan rangkaian
tempatan. Bahagian ini akan menyenaraikan alamat dan pautan pengesahan Sourcify selepas dipasang.

## Apa yang Pegang tidak buat

- Tidak berdagang: tiada tukaran, tiada butang beli atau jual, tiada penghalaan pesanan, tiada pautan ke venue dagangan.
- Tidak memegang dana: tiada kontrak yang menerima ether atau memindah token, dan tiada sesiapa memberi Pegang kebenaran
  membelanjakan apa-apa.
- Tidak mengeluarkan token, tidak menjual apa-apa dan tidak mengambil royalti. Holder Pass percuma dan tidak boleh dipindah.
- Tidak memberi nasihat: tiada penarafan, ramalan, jangkaan harga atau cadangan untuk beli, jual atau pegang.
- Tidak mendakwa hak: pas bukan saham, bukan undi dan bukan apa-apa hubungan dengan penerbit, Coinbase atau Base.

## Ujian dan angka

| Apa | Arahan |
| --- | --- |
| Kontrak (unit, fuzz, invarian) | `cd contracts && forge test` |
| API dan enjin | `pnpm --filter api exec vitest run` |
| Aplikasi web | `pnpm --filter web exec vitest run` |
| Semakan pelayar, desktop dan WebKit iPhone 13 | `python3 e2e/web_shots.py <folder>` |
| Gerbang penuh repositori | `bash scripts/gerbang-ujian.sh` |

Angka yang diukur ada dalam [`docs/MEASURED.md`](docs/MEASURED.md), dijana oleh `scripts/measure/`. Carian dompet sejuk melalui laman
awam, bagi dompet yang memegang 3 token atau lebih, mempunyai p95 2.94 s berbanding sasaran 4 s.

## Had

- Kontrak belum berada di Base mainnet, jadi Holder Pass, taklimat dan resit belum hidup.
- Tanya Pegang memakai model bahasa. Semakan keselamatannya ialah larian atas 18 soalan simpanan, setiap satu ditolak
  (`evidence/ask-eval.md`); penapis corak di depan model hanya menangkap ayat yang diketahui, jadi ayat baharu sampai ke model.
- Amaran Telegram belum dibina.
- Data datang dari titik RPC awam dan GeckoTerminal. Bila ia lambat atau menolak permintaan, angka ditanda lapuk, bukan diteka.
- Holder Pass menyemak baki ketika pas diambil, bukan selepas itu. Seorang boleh memegang beberapa alamat.

Senarai penuh dalam [`docs/SECURITY.md`](docs/SECURITY.md).

## Pengisytiharan AI

Saya membina dengan ejen pengekodan AI (Claude Code) yang saya jalankan di pelayan sendiri. Ejen menulis kod, ujian dan dokumentasi
daripada spesifikasi bertulis, dan sesi semakan AI berasingan mencabar reka bentuk sebelum dan semasa pembinaan. Saya mengendalikan
perkhidmatan ini dan saya bertanggungjawab atas projek ini.

## Penafian

Pegang ialah alat maklumat bebas. Ia tidak bergabung dengan atau disokong oleh Coinbase, Base, atau mana-mana syarikat yang sahamnya
dirujuk. Holder Pass menunjukkan bahawa dompet memegang token ketika pas dikeluarkan. Ia tidak memberi apa-apa hak dalam mana-mana
syarikat dan tiada nilai kewangan. Pegang tidak berdagang, tidak memegang dana dan tidak memberi nasihat pelaburan. Saham bertoken
Coinbase hanya tersedia untuk orang dalam bidang kuasa yang layak di luar Amerika Syarikat.

## Lesen

Kontrak dalam `contracts/` akan dikeluarkan di bawah lesen MIT. Selebihnya: hak cipta terpelihara, sehingga pemilik memutuskan
sebaliknya.
