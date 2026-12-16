---
'@samirdamle/nano-charts': minor
---

`bar()` gains `mode: 'candlestick'`: each column is `[open, high, low, close]`, an `{ open, high, low, close }` object, or a row read by the new `ohlc` accessor. The bar floats from open to close (1px minimum) with a 1px low–high wick (`nc-wick`), colored by `upColor`/`downColor`. The value domain spans the lowest low to the highest high. Bar plots entries gain `low`/`high` on candles, and `from` is the open. Adds about 0.3 kB gzipped to the full barrel.
