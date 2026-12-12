<p align="center"><img src="evidence/submission/logo-512.png" width="112" height="112" alt="Logo Pegang"></p>

<h1 align="center">Pegang</h1>

<p align="center"><!-- video:start --><a href="https://youtu.be/CRYd3v8kPPE">▶︎ video, 116 s</a><!-- video:end --></p>

<p align="center"><a href="https://pegang.sasateguh.com"><img src="https://img.shields.io/website?url=https%3A%2F%2Fpegang.sasateguh.com&label=live%20app" alt="Status aplikasi hidup"></a> <img src="https://img.shields.io/badge/Stocks%20Maxxing%20Season-Agentic%20Stock%20Finance-1F5C46" alt="Stocks Maxxing Season, trek Agentic Stock Finance"></p>

<p align="center"><b>The agent for people who already hold.</b> · <i>Ejen untuk orang yang sudah memegang.</i><br>
<a href="https://pegang.sasateguh.com">Aplikasi</a> · <a href="#juri-dalam-2-minit">Juri dalam 2 minit</a> · <a href="#mula-pantas">Mula pantas</a> · <a href="https://pegang.sasateguh.com/skill.md">Kemahiran ejen</a> · <a href="https://pegang.sasateguh.com/openapi.json">OpenAPI</a> · <a href="docs/ARCHITECTURE.md">Seni bina</a> · <a href="docs/SECURITY.md">Keselamatan</a> · <a href="README.md">English</a><br>
Dibina di Malaysia oleh <a href="https://aimanmalib.com">Aiman Malib</a> · <a href="https://sasateguh.com">Sasa Teguh</a></p>

Diukur pada 11 Dis 2026: Pegang membaca 236 token saham bertoken di Base dan telah menulis 173 notis ejen, 3 daripadanya juga di Base Sepolia (testnet). Program luar membuat 14 panggilan MCP dalam 7 hari lepas.

<p align="center"><img src="evidence/submission/01-home.png" alt="Halaman utama Pegang di laman hidup, desktop"></p>

Dompet di Base memegang saham bertoken Coinbase seperti NVDAc, AAPLc dan TSLAc. Bila syarikat membayar dividen, token
itu tidak menghantar wang tunai: pengganda (multiplier) naik, jadi setiap token mewakili sedikit lebih banyak saham. Tiada apa-apa
sampai ke dompet untuk memberitahu. Harga kolam di bursa terdesentralisasi juga boleh menyimpang daripada harga rujukan, dan
aplikasi dompet tidak menunjukkan jurang itu.

Pegang ialah ejen untuk orang yang sudah memegang saham bertoken Coinbase di Base: ia menunjukkan apa yang token mereka wakili
hari ini dan memberitahu bila ia berubah. Tampal alamat dompet dan lihat unit setara saham selepas pengganda, setiap agihan yang
sampai melalui pengganda, dan harga kolam di sebelah harga rujukan. Setiap angka menyebut blok, kontrak atau suapan asalnya.

Dibina untuk Stocks Maxxing Season (Base Builder Quest), trek Agentic Stock Finance.


## Juri dalam 2 minit

| Kriteria | Di mana melihatnya |
| --- | --- |
| **Traction, 50 %**: penggunaan sebenar, disahkan onchain | Belum di Base mainnet. Di Base Sepolia (testnet), kontrak cermin [`PegangAgent`](https://base-sepolia.blockscout.com/address/0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7) dan [`PegangPass`](https://base-sepolia.blockscout.com/address/0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C) merekod Holder Pass, ikutan token dan notis ejen, setiap transaksi dengan Builder Code `bc_odn9ipy6`. [/stats](https://pegang.sasateguh.com/stats) mengira dompet berbeza yang ada pas atau ikutan, menyenaraikan dompet projek yang dikecualikan, dan memapar notis ejen secara berasingan sebagai kerja ejen. Audit 11 Disember 2026 pada blok Base Sepolia 70409631 ([`evidence/measured/sepolia-audit-20261211-1543.json`](evidence/measured/sepolia-audit-20261211-1543.json)): 0 dompet dengan pas atau ikutan, dan 3 notis ejen, yang pertama [perubahan multiplier JNJc](https://base-sepolia.blockscout.com/tx/0x157c51463a0f17c2acb39d87928878661e3e5a65114443165e68317e98b1ffde) (kerja ejen, bukan pengguna). Di luar rantaian, dikira tanpa menyimpan sebarang alamat, dalam 7 hari hingga 11 Disember 2026: 14 panggilan MCP, 22 bacaan fail kemahiran ejen, 2 carian dompet dan 1 panggilan API daripada program, tanpa ukuran kami sendiri ([`/v1/stats`](https://pegang.sasateguh.com/v1/stats), `usage`). Cara mengira semula, termasuk pertanyaan CDP SQL: [`docs/hantar/TRACTION.md`](docs/hantar/TRACTION.md). |
| **Product, 25 %**: kegunaan, kreativiti, pelaksanaan | [Dompet pemegang sebenar](https://pegang.sasateguh.com/w/0x8e740d5fa742b763cd82159894b9919ed57e4f70) (skrin di bawah), [halaman token NVDAc](https://pegang.sasateguh.com/t/NVDAc), [notis ejen](https://pegang.sasateguh.com/feed), API baca sahaja untuk ejen lain ([https://pegang.sasateguh.com/skill.md](https://pegang.sasateguh.com/skill.md)), dan [Ujian dan angka](#ujian-dan-angka). |
| **Build in public, 25 %**: pos kemajuan bertarikh dan pertumbuhan komuniti | [`docs/BUILD-LOG.md`](docs/BUILD-LOG.md), satu baris bertarikh bagi setiap langkah binaan sejak 15 November 2026, dan sejarah komit. Draf pos kemajuan, setiap satu dengan ukuran di sebalik angkanya, ada dalam [`docs/bip/`](docs/bip/). Pos yang diterbitkan di X dipautkan di bawah [Bina secara terbuka](#bina-secara-terbuka). README ini tidak mendakwa angka komuniti. |

Untuk menjalankannya sendiri, lihat [Mula pantas](#mula-pantas): satu arahan dari klon baharu.

<p align="center"><img src="evidence/submission/02-wallet.png" width="620" alt="Halaman dompet di laman hidup, desktop: satu pegangan NVDAc dengan unit token, unit setara saham, nilai, unit dari peristiwa dividen dan kolam berbanding harga rujukan, setiap satu dengan blok Base"> <img src="evidence/submission/06-wallet-iphone13.png" width="182" alt="Halaman dompet yang sama di iPhone 13 (WebKit)"></p>

## Bina secara terbuka

Pos kemajuan yang diterbitkan dari akaun projek di X, yang terawal dahulu. Senarai ini ditulis oleh
[`scripts/bip/readme-bip.mjs`](scripts/bip/readme-bip.mjs) daripada `config/bip.json`; setiap langkah binaan bertarikh dalam
[`docs/BUILD-LOG.md`](docs/BUILD-LOG.md).

<!-- bip:start -->
- 2026-12-09: [Hari 25](https://x.com/aimanmalib_/status/2130649211217781212)
- 2026-12-11: [Hari 26](https://x.com/aimanmalib_/status/2131179937952600395)
- 2026-12-12: [Hari 28](https://x.com/aimanmalib_/status/2131547983099633852)
- 2026-12-12: [Pos hantaran](https://x.com/aimanmalib_/status/2131592819534180862)
<!-- bip:end -->

## Apa yang berfungsi hari ini

- **Halaman dompet** (`/w/<alamat>`): setiap token saham bertoken yang dipegang dompet, dalam token dan dalam unit setara saham,
  dengan sejarah pengganda dan nota sumber pada setiap angka.
- **Halaman token** (`/t/<simbol>`): perubahan pengganda, kolam berbanding harga rujukan, dan notis ejen bagi token itu.
- **Ejen**: menyemak setiap token pada kitaran tetap dan menulis notis bila token baharu muncul, kemas kini pengganda dijadualkan,
  ditarik balik atau berkuat kuasa, atau ciri yang dijeda berubah. Notis dipapar di `/feed`.
- **Laporan mingguan** (`/weekly`): dibina setiap Isnin dari detik harga hujung minggu sebelumnya.
- **Tanya Pegang** (`/ask`): soalan dalam bahasa biasa tentang pengganda, agihan dan jurang kolam, dijawab dari data laman
  ini sendiri. Ia tidak menjawab soalan nasihat, ramalan harga, cukai atau undang-undang.
- **Untuk ejen lain**: API JSON baca sahaja di bawah `/v1`, diterangkan dalam https://pegang.sasateguh.com/openapi.json dan
  https://pegang.sasateguh.com/skill.md. Bacaan yang sama juga ialah pelayan MCP baca sahaja di
  `POST https://pegang.sasateguh.com/mcp` dengan empat alat (`wallet_units`, `token_multiplier`, `notices`, `ask`); tiada satu pun
  menulis, menandatangani atau menghantar transaksi. Diterbitkan dalam MCP Registry rasmi sebagai
  [`io.github.aimanmalib/pegang`](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.aimanmalib/pegang).
  Turut disenaraikan di Glama: https://glama.ai/mcp/connectors/io.github.aimanmalib/pegang.
  Penggunaan percuma ialah 60 permintaan seminit bagi setiap IP klien. Selepas itu, `/v1` dan `/mcp` menjawab HTTP 402 dengan
  terma x402: tunggu, atau bayar USD 0.001 dalam USDC ujian di Base Sepolia (testnet). Bayaran adalah pilihan dan diselesaikan
  hanya selepas jawapan 2xx.
- **Skill Bankr** (`/bankr`): bacaan yang sama sebagai fail skill baca sahaja untuk ejen yang dibina atas Bankr; dihantar ke
  katalog skill Bankr (sedang disemak) dalam [BankrBot/skills#915](https://github.com/BankrBot/skills/pull/915). Pegang tidak bergabung dengan Bankr.
- **Bahasa Inggeris dan Bahasa Melayu** di seluruh aplikasi; semua teks antara muka dalam `config/i18n/`.

- **Holder Pass, ikutan dan resit dividen di Base Sepolia (testnet)** (`/pass`, `/t/<simbol>`): dompet log masuk, Pegang
  menyemak bakinya di Base mainnet, dan relayer projek menghantar transaksi ke kontrak testnet, jadi dompet tidak memerlukan ether
  ujian dan tidak bertukar rangkaian. Setiap pas ada metadata di `/api/pass/sepolia/<id>`.

Aliran yang sama di Base mainnet, dan taklimat peribadi, menunggu kontrak di Base mainnet.

## Mula pantas

Anda perlukan Node.js 22 atau lebih baharu (dengan corepack, yang datang bersama Node) dan akses internet, kerana ejen membaca Base
melalui titik RPC awam.

```bash
git clone https://github.com/aimanmalib/pegang.git
cd pegang
bash scripts/start-local.sh
```

Skrip ini memasang kebergantungan yang dikunci, membina aplikasi web dan API, kemudian menghidupkan ejen dan proses web/API
bersama. Buka http://127.0.0.1:8080 selepas http://127.0.0.1:8080/api/health menjawab `{"status":"ok",…}`; letak `PORT=3000` di
depan arahan untuk port lain, dan Ctrl-C menghentikan kedua-duanya. Pada 29 November 2026 arahan ini dijalankan dari `git archive`
repositori yang bersih: semakan kesihatan, halaman utama, halaman dompet dan halaman kemahiran ejen masing-masing menjawab HTTP 200
dalam masa dua minit selepas arahan bermula (termasuk pemasangan dan binaan), dan ejen sudah membaca senarai token dalam setengah
minit berikutnya.

## Cara ia berfungsi

![Seni bina](evidence/architecture.png)

Enjin membaca baki dan pengganda terus dari Base melalui titik RPC awam, senarai token dari Coinbase dan data kolam dari
GeckoTerminal. Ejen membandingkan setiap kitaran dengan kitaran lepas dan merekod apa yang berubah. Aplikasi web dan API membaca
pangkalan data yang sama. Dua kontrak kecil, `PegangAgent` (daftar token dan log notis) dan `PegangPass` (pas percuma yang tidak
boleh dipindah dan resit dividen EIP-712), berada dalam `contracts/`. Butiran lanjut: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Kontrak

Belum dipasang di Base mainnet. Kontrak diuji dengan Foundry, termasuk ujian invarian dan larian atas salinan rangkaian
tempatan.

Pemasangan cermin di Base Sepolia (testnet), 7 Disember 2026: `PegangAgentMirror` [`0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7`](https://base-sepolia.blockscout.com/address/0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7) dan
`PegangPassMirror` [`0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C`](https://base-sepolia.blockscout.com/address/0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C), kedua-duanya padanan tepat runtime di Sourcify. Transaksi, semakan kod pembina dan
laluan dana dalam [`evidence/sepolia.md`](evidence/sepolia.md); `node scripts/chain/audit-sepolia.mjs` mengira semula pengguna dan
notis daripada log kontrak.

## Apa yang Pegang tidak buat

- Tidak berdagang: tiada tukaran, tiada butang beli atau jual, tiada penghalaan pesanan, tiada pautan ke venue dagangan.
- Tidak memegang dana: tiada kontrak yang menerima ether atau memindah token, dan tiada sesiapa memberi Pegang kebenaran
  membelanjakan apa-apa.
- Tidak mengeluarkan token, tidak menjual apa-apa dan tidak mengambil royalti. Holder Pass percuma dan tidak boleh dipindah.
- Tidak memberi nasihat: tiada penarafan, ramalan, jangkaan harga atau cadangan untuk beli, jual atau pegang.
- Tidak mendakwa hak: pas bukan saham, bukan undi dan bukan apa-apa hubungan dengan penerbit, Coinbase atau Base.

## Ujian dan angka

Kiraan dari gerbang penuh repositori (`bash scripts/gerbang-ujian.sh`) di Depot CI, larian `zmgj7ckw7w`, 29 November 2026. Semua
ujian berjalan luar talian atas rakaman data.

| Apa | Arahan | Keputusan, 29 Nov 2026 |
| --- | --- | --- |
| Lint dan semakan jenis | `pnpm lint`, `pnpm typecheck` | lulus |
| Ujian unit API, enjin dan pelayan web | `pnpm --filter api test` | 264 ujian dalam 27 fail, semua lulus |
| Semakan repositori (config, i18n, frasa terlarang) | `pnpm test` | 50 ujian dalam 9 fail, semua lulus |
| Main semula spike data dan skrip build in public | `pnpm test:spike`, `pnpm test:bip` | 5 dan 4 ujian, semua lulus |
| Kontrak (unit, fuzz, invarian) | `cd contracts && forge test` | 72 ujian dalam 7 suite, semua lulus; liputan baris 100.00 % bagi `contracts/src` |
| Semakan pelayar, desktop dan WebKit iPhone 13 | `python3 e2e/web_shots.py <folder>` | bukan dalam gerbang: ia perlukan pelayar dan laman yang berjalan |

Angka yang diukur ada dalam [`docs/MEASURED.md`](docs/MEASURED.md), dijana oleh `scripts/measure/`. Carian dompet sejuk melalui laman
awam, bagi dompet yang memegang 3 token atau lebih, mencatat p95 2.94 s berbanding sasaran 4 s (18 carian, diukur 16 November 2026).

## Had

- Kontrak belum berada di Base mainnet. Holder Pass, ikutan dan resit berjalan di Base Sepolia, rangkaian ujian yang tokennya
  tiada nilai; taklimat peribadi menunggu Base mainnet.
- Tanya Pegang memakai model bahasa. Semakan keselamatannya ialah larian atas 18 soalan simpanan, setiap satu ditolak
  (`evidence/ask-eval.md`); penapis corak di depan model hanya menangkap ayat yang diketahui, jadi ayat baharu sampai ke model.
- Amaran Telegram belum dibina.
- Data datang dari titik RPC awam dan GeckoTerminal. Bila ia lambat atau menolak permintaan, angka ditanda lapuk, bukan diteka.
- Holder Pass menyemak baki ketika pas diambil, bukan selepas itu. Seorang boleh memegang beberapa alamat.

Senarai penuh dalam [`docs/SECURITY.md`](docs/SECURITY.md).

## Video

Demo (116 s) menunjukkan notis SNDKc yang disiarkan tujuh jam sebelum perubahan berkuat kuasa, dompet pemegang dalam unit setara saham, suapan notis dan laporan mingguan, satu transaksi notis di Base Sepolia, halaman Holder Pass, Tanya Pegang menolak memberi nasihat, serta API, pelayan MCP (empat alat baca sahaja) dan fail kemahiran. Video yang sama di dua tempat:

<!-- videos:start -->
- YouTube (tidak tersenarai, 116 s): https://youtu.be/CRYd3v8kPPE
- Loom, video yang sama: https://www.loom.com/share/7ae03c3aa0d944c69506ea2a3834226c
<!-- videos:end -->

## Penafian

Pegang ialah alat maklumat bebas. Ia tidak bergabung dengan atau disokong oleh Coinbase, Base, atau mana-mana syarikat yang sahamnya
dirujuk. Holder Pass menunjukkan bahawa dompet memegang token ketika pas dikeluarkan. Ia tidak memberi apa-apa hak dalam mana-mana
syarikat dan tiada nilai kewangan. Pegang tidak berdagang, tidak memegang dana dan tidak memberi nasihat pelaburan. Saham bertoken
Coinbase hanya tersedia untuk orang dalam bidang kuasa yang layak di luar Amerika Syarikat.

## Lesen

Kontrak dalam `contracts/` akan dikeluarkan di bawah lesen MIT. Selebihnya: hak cipta terpelihara, sehingga pemilik memutuskan
sebaliknya.

## Work with Sasa Teguh

I built this project. I run [Sasa Teguh](https://sasateguh.com), a studio in Malaysia that builds websites found on Google and in AI answers, and sets up systems like this one for businesses.

[Book a call](https://sasateguh.com/book) · hello@sasateguh.com · [More from Sasa Teguh](https://github.com/sasateguh)
