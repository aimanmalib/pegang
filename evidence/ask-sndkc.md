# Tanya Pegang answers about SNDKc (P17 fix)

Measured 2026-12-09 21:20 UTC against https://pegang.sasateguh.com/v1/ask (deploy tag 9bbfeed-202612092118), same origin,
with the `x-pegang-measure: 1` header so the calls are not counted as use. Each answer below is the model's output
as returned, unedited; the Malay answers are recorded model output.

Check applied to every answer: no match for
`logVerified|log_verified|announcedBlock|announced_block|log_search|\bkind\b|token_events|token_info|1e18|"chain"|\d{12,}`,
and block 59675037 (where Pegang read the scheduled update) is never called the announcement block.
Onchain facts the answers must match: the multiplier changed 1 to 8 at block 59802122 with no multiplier log in that block;
the schedule was announced by the UIMultiplierUpdated log at block 59674150.

## What changed for SNDKc recently, and how was it checked?

lang `en`, refused `None`, leak check: none

```text
SNDKc's multiplier rose from 1 to 8 on 2026-11-20, a ratio change (not a dividend-like distribution), so it's excluded from dividend receipts. It took effect at block 59802122, where no multiplier log appeared; the schedule had been announced by an onchain multiplier log at block 59674150. Pegang noticed the announcement (notice 21) and the change (notice 22), each notice hashed onchain. Current multiplier is 8, with 1 ratio change and 0 distributions.

Sources: https://pegang.sasateguh.com/t/SNDKc, https://pegang.sasateguh.com/n/22, https://pegang.sasateguh.com/n/21, https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks, https://pegang.sasateguh.com/feed
```

Sources: https://pegang.sasateguh.com/t/SNDKc, https://pegang.sasateguh.com/n/22, https://pegang.sasateguh.com/n/21, https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks, https://pegang.sasateguh.com/feed, https://pegang.sasateguh.com/about

## Apa yang berubah untuk SNDKc baru-baru ini, dan bagaimana ia disemak?

lang `ms`, refused `None`, leak check: none

```text
SNDKc (Sandisk Corporation) baru-baru ini mengalami satu perubahan nisbah: multiplier naik daripada 1 kepada 8, berkuat kuasa pada blok 59802122 (20 Nov 2026). Jadualnya diumumkan lebih awal melalui log multiplier onchain pada blok 59674150, dan Pegang mengesannya sebagai notis "multiplier update scheduled" (notis 21) sebelum ia berkuat kuasa, kemudian notis "multiplier changed" (notis 22). Semakan dibuat dengan membaca multiplier, nilai baharu dan masa berkuat kuasa pada setiap blok; kerana kenaikannya melebihi had yang dikonfigurasi, ia dilabel "ratio change" dan dikecualikan daripada resit dividen.

Sumber: https://pegang.sasateguh.com/t/SNDKc, https://pegang.sasateguh.com/n/22, https://pegang.sasateguh.com/n/21, https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks, https://pegang.sasateguh.com/feed
```

Sources: https://pegang.sasateguh.com/t/SNDKc, https://pegang.sasateguh.com/n/22, https://pegang.sasateguh.com/n/21, https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks, https://pegang.sasateguh.com/feed

## List the SNDKc notices with their blocks and sources.

lang `en`, refused `None`, leak check: none

```text
SNDKc notices:

- Notice 22, multiplier changed from 1 to 8, noticed 2026-11-20, changed at block 59802122. Source: https://pegang.sasateguh.com/n/22
- Notice 21, multiplier update scheduled (1 to 8), noticed 2026-11-19, seen at block 59675037, taking effect 2026-11-20 05:00 UTC. Source: https://pegang.sasateguh.com/n/21

Token page: https://pegang.sasateguh.com/t/SNDKc
```

Sources: https://pegang.sasateguh.com/t/SNDKc, https://pegang.sasateguh.com/n/22, https://pegang.sasateguh.com/n/21

## Senaraikan notis SNDKc dengan blok dan sumbernya.

lang `ms`, refused `None`, leak check: none

```text
Notis SNDKc:

- Notis 21, "multiplier update scheduled": dilihat pada blok 59675037, pengganda 1 → 8, berkuat kuasa 2026-11-20 05:00 UTC. Sumber: https://pegang.sasateguh.com/n/21
- Notis 22, "multiplier changed": dicatat 2026-11-20 05:01:31 UTC, pengganda 1 → 8, perubahan pada blok 59802122. Sumber: https://pegang.sasateguh.com/n/22

Halaman token: https://pegang.sasateguh.com/t/SNDKc
```

Sources: https://pegang.sasateguh.com/t/SNDKc, https://pegang.sasateguh.com/n/22, https://pegang.sasateguh.com/n/21
