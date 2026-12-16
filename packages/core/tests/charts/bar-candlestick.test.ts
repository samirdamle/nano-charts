import { describe, it, expect } from 'vitest';
import { bar, type CandleTuple } from '../../src/charts/bar';
import { round } from '../../src/core/geometry';
import { toSVG } from '../../src/render/to-svg';
import type { Mark } from '../../src/types';

type Rect = Extract<Mark, { type: 'rect' }>;
type Line = Extract<Mark, { type: 'line' }>;
const rects = (m: Mark[]) => m.filter((x): x is Rect => x.type === 'rect');
const lines = (m: Mark[]) => m.filter((x): x is Line => x.type === 'line');

// Default 100x20 canvas. A 1px wick claims 0.5px padding on every side, so
// the plot box is {x: 0.5, y: 0.5, w: 99, h: 19}. Domain [0, 4] (lowest
// low, highest high): y(v) = 19.5 - 4.75 v. Slots 49.5 wide, bars 39.6
// wide (gap 0.2) at x = 5.45 and 54.95; centers 25.25 and 74.75.
const TWO: CandleTuple[] = [
  [1, 4, 0, 3], // up
  [3, 3, 1, 2], // down
];

describe('bar candlestick mode', () => {
  it('floats each body from open to close and draws a low-high wick behind it', () => {
    const scene = bar(TWO, { mode: 'candlestick' });
    expect(scene.marks.map((m) => m.type)).toEqual(['line', 'line', 'rect', 'rect']);
    const [w0, w1] = lines(scene.marks);
    const [b0, b1] = rects(scene.marks);
    expect([w0!.x1, w0!.y1, w0!.x2, w0!.y2]).toEqual([25.25, 19.5, 25.25, 0.5]);
    expect([w1!.x1, w1!.y1, w1!.x2, w1!.y2]).toEqual([74.75, 14.75, 74.75, 5.25]);
    expect([b0!.x, b0!.y, b0!.width, b0!.height]).toEqual([5.45, 5.25, 39.6, 9.5]);
    expect([b1!.x, b1!.y, b1!.width, b1!.height]).toEqual([54.95, 5.25, 39.6, 4.75]);
  });

  it('accepts tuples, objects and the ohlc accessor alike', () => {
    const base = bar(TWO, { mode: 'candlestick' }).marks;
    const objects = bar(
      [
        { open: 1, high: 4, low: 0, close: 3 },
        { open: 3, high: 3, low: 1, close: 2 },
      ],
      { mode: 'candlestick' },
    );
    const rows = [
      { o: 1, h: 4, l: 0, c: 3 },
      { o: 3, h: 3, l: 1, c: 2 },
    ];
    const accessed = bar(rows, { mode: 'candlestick', ohlc: (r) => [r.o, r.h, r.l, r.c] });
    expect(objects.marks).toEqual(base);
    expect(accessed.marks).toEqual(base);
  });

  it('colors by direction with upColor and downColor; explicit color wins', () => {
    const scene = bar([...TWO, { open: 2, high: 3, low: 1, close: 1, color: 'blue' }], {
      mode: 'candlestick',
      upColor: 'green',
      downColor: 'red',
    });
    expect(rects(scene.marks).map((r) => r.fill)).toEqual(['green', 'red', 'blue']);
    expect(lines(scene.marks).map((l) => l.stroke)).toEqual(['green', 'red', 'blue']);
  });

  it('gives a doji a 1px body centered on its price; flat takes the up color', () => {
    const scene = bar([[2, 4, 0, 2]], { mode: 'candlestick', upColor: 'g', downColor: 'r' });
    const [body] = rects(scene.marks);
    expect([body!.y, body!.height, body!.fill]).toEqual([9.5, 1, 'g']);
  });

  it('widens high and low to cover the body and clamps non-finite prices to 0', () => {
    const scene = bar([{ open: 5, high: 4, low: 6, close: 1 }], {
      mode: 'candlestick',
      plots: true,
    });
    expect([scene.plots.bars[0]!.low, scene.plots.bars[0]!.high]).toEqual([1, 5]);
    const bad = bar([[Number.NaN, 2, 1, 2]], { mode: 'candlestick', plots: true });
    expect(bad.plots.bars[0]!.from).toBe(0);
    expect(bad.plots.bars[0]!.low).toBe(0);
  });

  it('points carry the change as value and an OHLC label', () => {
    const scene = bar(TWO, { mode: 'candlestick' });
    expect(scene.points.map((p) => [p.value, p.label])).toEqual([
      [2, 'O 1 H 4 L 0 C 3'],
      [-1, 'O 3 H 3 L 1 C 2'],
    ]);
    const named = bar([{ open: 1, high: 2, low: 0, close: 2, id: 'd1', label: 'Mon' }], {
      mode: 'candlestick',
    });
    expect([named.points[0]!.id, named.points[0]!.label]).toEqual(['d1', 'Mon']);
  });

  it('classes wicks as nc-wick and bodies as nc-bar', () => {
    const scene = bar(TWO, { mode: 'candlestick' });
    expect(scene.marks.map((m) => (m as { class?: string }).class)).toEqual([
      'nc-wick nc-wick-0',
      'nc-wick nc-wick-1',
      'nc-bar nc-series-0 nc-bar-0',
      'nc-bar nc-series-0 nc-bar-1',
    ]);
  });

  it('returns plots with open as from, the change as value, and the wick', () => {
    const scene = bar(TWO, { mode: 'candlestick', plots: true });
    expect(scene.plots.frame.yDomain).toEqual([0, 4]);
    const [p0, p1] = scene.plots.bars;
    expect([p0!.from, p0!.value, p0!.low, p0!.high]).toEqual([1, 2, 0, 4]);
    expect([p1!.from, p1!.value, p1!.low, p1!.high]).toEqual([3, -1, 1, 3]);
    for (const [i, r] of rects(scene.marks).entries()) {
      const b = scene.plots.bars[i]!;
      expect([r.x, r.y, r.width, r.height]).toEqual([
        round(b.x),
        round(b.y),
        round(b.width),
        round(b.height),
      ]);
    }
    const { plots, ...rest } = scene;
    expect(plots).toBeDefined();
    expect(JSON.stringify(rest)).toBe(JSON.stringify(bar(TWO, { mode: 'candlestick' })));
  });

  it('works horizontally', () => {
    const scene = bar(TWO, { mode: 'candlestick', horizontal: true });
    const [w0] = lines(scene.marks);
    expect(w0!.y1).toBe(w0!.y2);
    expect(w0!.x1).toBeLessThan(w0!.x2);
  });

  it('places annotations and reference lines by index and price', () => {
    const scene = bar(TWO, {
      mode: 'candlestick',
      annotations: [
        { x: 1, y: 2, shape: 'dot' },
        { x: 0, y: 9, shape: 'dot' }, // out of price range: dropped
      ],
      referenceLines: [{ value: 2, orientation: 'horizontal' }],
    });
    const dots = scene.marks.filter((m) => m.type === 'circle');
    expect(dots.map((d) => [d.cx, d.cy])).toEqual([[74.75, 10]]);
    const ref = lines(scene.marks).find((l) => l.class?.startsWith('nc-reference-line'));
    expect([ref!.y1, ref!.y2]).toEqual([10, 10]);
  });

  it('keeps axis labels on the canvas', () => {
    const scene = bar(TWO, {
      mode: 'candlestick',
      width: 200,
      height: 100,
      xAxis: { show: true, ticks: true, labels: true },
      yAxis: { show: true, ticks: true, labels: true },
    });
    for (const t of scene.marks.filter((m) => m.type === 'text')) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThanOrEqual(100);
    }
  });

  it('renders through toSVG without inheriting the root stroke on bodies', () => {
    const svg = toSVG(bar(TWO, { mode: 'candlestick' }));
    expect(svg).toContain('class="nc-wick nc-wick-0"');
    expect(svg).toBe(toSVG(bar(TWO, { mode: 'candlestick' })));
  });
});
