import type {
  AnnotationOptions,
  BaseOptions,
  BarPlots,
  BarPlotsBar,
  Datum,
  Mark,
  ReferenceLineOptions,
  Scene,
  ScenePoint,
} from '../types';
import { markClass } from '../core/css-classes';
import { extent, linearScale, round, round3 } from '../core/geometry';
import {
  normalizeSeries,
  toFiniteNumber,
  type SeriesAccessors,
  type SeriesColorAccessor,
  type SeriesInput,
} from '../core/normalize';
import { resolveSegmentColor } from '../core/palette';
import {
  autoPlotPadding,
  resolvePadding,
  seriesLayout,
  slotLayout,
  type ResolvedPadding,
  type SeriesLayout,
} from '../core/plot';
import {
  emptySeriesPlotsFrame,
  resolveA11y,
  resolveChartShell,
  sceneShell,
  seriesPlotsFrame,
} from '../core/series-chart';
import { axisLayout, axisMarks, axisSpace, layerMarks, type AxisLayout, type AxisOptions } from '../core/axis';
import { highlightMarks, type HighlightZones } from '../core/highlight';
import {
  annotationMarks,
  inDomain,
  inIndex,
  isFinitePair,
  referenceLineMarks,
  seriesAwareMapper,
  type AnnotationMapper,
} from '../core/annotations';
import { finishScene } from '../core/scene';

export interface BarTrackOptions {
  /** The "100%" the track represents. When larger than the data max it
   * extends the value domain so the track genuinely spans the full scale. */
  max?: number;
  /** Track fill. Defaults to the chart's base color (theme-aware at low opacity). */
  color?: string;
  /** Track opacity. Defaults to 0.15. */
  opacity?: number;
  /** Corner rounding for the track. Defaults to the bar's `radius`. */
  radius?: number;
}

/** How multi-segment columns are laid out: `'stacked'` (default) piles
 * segments end to end into one bar per column; `'grouped'` places them
 * side by side as one bar per segment; `'waterfall'` draws one cumulative
 * bar per column, each starting where the previous one ended;
 * `'candlestick'` reads each column as open/high/low/close and draws a
 * bar from open to close with a wick from low to high. */
export type BarMode = 'stacked' | 'grouped' | 'waterfall' | 'candlestick';

/** One candlestick column: `[open, high, low, close]`. */
export type CandleTuple = [open: number, high: number, low: number, close: number];

/** One candlestick column as an object. */
export interface CandleDatum {
  open: number;
  high: number;
  low: number;
  close: number;
  id?: string | number;
  label?: string;
  color?: string;
}

export interface BarOptions<T = number>
  extends BaseOptions,
    Partial<SeriesAccessors<T>>,
    Partial<SeriesColorAccessor<T>>,
    AnnotationOptions,
    ReferenceLineOptions {
  gap?: number;
  radius?: number;
  horizontal?: boolean;
  /** Segment layout within a column. Defaults to `'stacked'`. */
  mode?: BarMode;
  /** Background track behind each bar spanning the full value domain.
   * `true` enables it with defaults; an object tunes it. */
  track?: boolean | BarTrackOptions;
  /** Column color for positive deltas in waterfall mode, and for candles
   * that close at or above their open. Defaults to the chart's `color`. */
  upColor?: string;
  /** Column color for negative deltas in waterfall mode, and for candles
   * that close below their open. Defaults to the chart's `color`. */
  downColor?: string;
  /** Candlestick mode: reads `[open, high, low, close]` from a row. Without
   * it a column is a `[o, h, l, c]` tuple or an `{ open, high, low, close }`
   * object (with optional `id`, `label`, `color`). */
  ohlc?: (row: T, index: number) => CandleTuple;
  /** Append a final total column spanning 0 to the cumulative sum
   * (waterfall mode only). Defaults to `false`. */
  total?: boolean;
  /** Color of the total column in waterfall mode. Defaults to the chart's
   * `color`. */
  totalColor?: string;
  /** Draw thin connector lines from the end of each waterfall column
   * to the start of the next. Defaults to `true` (waterfall mode only). */
  connectors?: boolean;
  /** Color of the waterfall connector lines. Defaults to the chart's
   * `color` (waterfall mode only). */
  connectorColor?: string;
  /** X axis. For vertical bars this is the category axis; for horizontal
   * bars it's the value axis. Disabled by default. */
  xAxis?: AxisOptions;
  /** Y axis. For vertical bars this is the value axis; for horizontal
   * bars it's the category axis. Disabled by default. */
  yAxis?: AxisOptions;
  /** Array of highlighted background regions, in data coordinates: x and y
   * follow the chart's x/y scales (category indices on the category
   * axis, values on the value axis). Clipped to the plot; purely
   * decorative — never affects padding. */
  highlights?: HighlightZones;
}

type BarSegment<T> =
  number | { id?: string | number; label?: string; value: number; color?: string } | T;
export type BarInput<T = number> = Array<BarSegment<T> | BarSegment<T>[]>;

export function bar<T = number>(
  data: BarInput<T>,
  options: BarOptions<T> & { plots: true },
): Scene & { plots: BarPlots };
export function bar<T = number>(data: BarInput<T>, options?: BarOptions<T>): Scene;
export function bar<T = number>(data: BarInput<T>, options: BarOptions<T> = {}): Scene {
  const { width, height, color } = resolveChartShell(options);
  const gap = options.gap ?? 0.2;
  const horizontal = options.horizontal ?? false;
  const mode = options.mode ?? 'stacked';
  const grouped = mode === 'grouped';
  const waterfall = mode === 'waterfall';
  const candle = mode === 'candlestick';
  const accessors = options.value
    ? {
        value: options.value,
        label: options.label,
        id: options.id,
        colorAccessor: options.colorAccessor,
      }
    : undefined;

  // Normalize into columns of segment-datums.
  let columns: Datum[][] = data.map((d, col) => {
    const segs = (Array.isArray(d) ? d : [d]) as SeriesInput<T>;
    return normalizeSeries(segs, accessors).map((s) => ({ ...s, index: col }));
  });

  // Candlestick: one floating step per column, open -> close (the value is
  // the change), plus the [low, high] wick. High and low widen to cover
  // the body; a non-finite price becomes 0 (the clamp policy).
  const wicks: [number, number][] = [];
  const opens: number[] = [];
  if (candle) {
    columns = data.map((row, col) => {
      const d = (row ?? {}) as Partial<CandleDatum>;
      const raw = options.ohlc
        ? options.ohlc(row as T, col)
        : Array.isArray(row)
          ? row
          : [d.open, d.high, d.low, d.close];
      const [o, h, l, c] = (raw as unknown[]).map(toFiniteNumber) as CandleTuple;
      opens.push(o);
      wicks.push([Math.min(l, o, c), Math.max(h, o, c)]);
      return [
        {
          id: d.id ?? col,
          label: d.label ?? `O ${o} H ${wicks[col]![1]} L ${wicks[col]![0]} C ${c}`,
          value: c - o,
          index: col,
          ...(d.color !== undefined ? { color: d.color } : {}),
        },
      ];
    });
  }

  const totals = columns.map((segs) => segs.reduce((sum, s) => sum + s.value, 0));
  const grandTotal = totals.reduce((sum, t) => sum + t, 0);

  // Waterfall: each column collapses to a single cumulative step whose delta
  // is the column total (nested segments sum to the step's net change); the
  // running base is tracked separately below. An optional total column
  // spanning 0 → grand total is appended as an ordinary column.
  let totalIndex = -1;
  if (waterfall) {
    columns = columns.map((segs, col) => {
      const first = segs[0];
      return [
        {
          id: first?.id ?? col,
          label: first?.label ?? String(totals[col]),
          value: totals[col] ?? 0,
          index: col,
          color: first?.color,
        },
      ];
    });
    if (options.total === true) {
      totalIndex = columns.length;
      columns.push([
        {
          id: 'total',
          label: 'Total',
          value: grandTotal,
          index: totalIndex,
          color: options.totalColor ?? color,
        },
      ]);
    }
  }

  // Running bases for waterfall columns: each bar starts where the previous
  // one ended. The total column always starts at 0.
  const bases: number[] = candle ? opens : [];
  if (waterfall) {
    let run = 0;
    columns.forEach((_segs, col) => {
      if (col === totalIndex) {
        bases.push(0);
      } else {
        bases.push(run);
        run += totals[col] ?? 0;
      }
    });
  }

  // Grouped bars stand alone, so the value domain spans individual segment
  // values; stacked bars accumulate, so it spans column totals; waterfall
  // bars span cumulative levels, so it spans every running base plus the
  // final total. The a11y summary follows the same split: per segment when
  // grouped, per column otherwise.
  const domainValues = grouped
    ? columns.flatMap((segs) => segs.map((s) => s.value))
    : candle
      ? wicks.flat()
      : waterfall
        ? [...bases, grandTotal]
        : totals;
  const flat: Datum[] = grouped
    ? columns.flatMap((segs, col) => segs.map((s) => ({ ...s, index: col })))
    : waterfall || candle
      ? columns.map((segs, col) => ({ ...segs[0]!, index: col }))
      : columns.map((_segs, col) => ({
          id: col,
          label: String(totals[col]),
          value: totals[col]!,
          index: col,
        }));
  const a11y = resolveA11y('bar', flat, options);
  const base = sceneShell({ width, height }, a11y, options);
  if (columns.length === 0) {
    if (options.plots !== true) return base;
    const emptyPlots: BarPlots = {
      kind: 'bar',
      frame: emptySeriesPlotsFrame(width, height, resolvePadding(options.padding)),
      bars: [],
    };
    return { ...base, plots: emptyPlots };
  }

  const [minT, maxT] = extent(domainValues.length > 0 ? domainValues : [0]);
  const track = options.track === true ? {} : options.track || undefined;
  // An explicit track max larger than the data extends the domain so the
  // track genuinely represents 100% instead of being squashed to the data max.
  // Candles float on the price range; every other mode keeps zero in view.
  const domain: [number, number] = candle
    ? [minT, maxT]
    : [Math.min(0, minT), Math.max(0, maxT, track?.max ?? -Infinity)];
  const layoutFor = (padding: ResolvedPadding) =>
    seriesLayout(columns.length, domain, { width, height, padding });

  // Grouped mode subdivides each column slot into one sub-slot per segment.
  // Sizing by the widest column keeps bar widths uniform when columns are
  // ragged; shorter columns center their bars within the group.
  const groupCount = grouped ? Math.max(1, ...columns.map((segs) => segs.length)) : 0;

  // Everything derived from the plot layout, so the probe and final layouts share it.
  const prepare = (l: SeriesLayout) => {
    // Value axis runs along x when horizontal, y otherwise; the category
    // ("slot") axis runs along the other one. slotLayout is axis-agnostic —
    // it just divides a numeric span into gapped slots — so the horizontal
    // case reuses it unchanged, just fed the vertical bounds instead.
    const valueScale = horizontal ? linearScale(domain, [l.left, l.right]) : l.y;
    const slot = horizontal
      ? slotLayout(columns.length, l.top, l.bottom, gap)
      : slotLayout(columns.length, l.left, l.right, gap);
    const barW = round(slot.barWidth);
    const subSlot = grouped ? slotLayout(groupCount, 0, barW, gap) : undefined;
    const subW = subSlot ? round(subSlot.barWidth) : barW;
    // The category axis runs along the slots (bar centers); the value axis
    // along the value scale. Which is "x" flips with `horizontal`.
    const catScale = (i: number): number => slot.x(i) + barW / 2;
    const catDomain: [number, number] = [0, columns.length - 1];
    const valueSpec = { domain, scale: valueScale, crossDomain: catDomain, crossScale: catScale };
    const catSpec = { domain: catDomain, scale: catScale, crossDomain: domain, crossScale: valueScale };
    const axisFor = (orientation: 'x' | 'y'): AxisLayout =>
      axisLayout(orientation, {
        ...(horizontal ? valueSpec : catSpec),
        span: [l.left, l.right],
        crossSpan: [l.top, l.bottom],
        integerTicks: orientation === 'x' ? !horizontal : horizontal,
      });
    return { layout: l, valueScale, slot, barW, subSlot, subW, catScale, axisFor };
  };

  // Automatic padding, iterated to a fixed point on the real layout:
  // bar axes sit on bar centers, which shift as padding shrinks the plot.
  const padding = autoPlotPadding(
    options.padding,
    // Waterfall connectors are 1px lines that can sit exactly on the plot
    // edge (a cumulative level at the domain max), so they claim half
    // their stroke; bare bars need no clearance.
    // Candle wicks can touch the plot edge too (the highest high).
    (waterfall && options.connectors !== false && columns.length > 1) || candle ? 0.5 : 0,
    width,
    height,
    (p) => {
      const l = prepare(layoutFor(p));
      return {
        x: axisSpace(options.xAxis, l.axisFor('x')),
        y: axisSpace(options.yAxis, l.axisFor('y')),
      };
    },
  );
  const { layout, valueScale, slot, barW, subSlot, subW, catScale, axisFor } = prepare(
    layoutFor(padding),
  );

  // Grouped sub-bar offset shared by the track loop, the segment loop,
  // and `seriesAt` below: one formula for a column's lead-in.
  const leadOf = (count: number) => (subSlot ? (groupCount - count) / 2 : 0);

  // Highlight zones address the chart's x/y scales: the value scale on the
  // value axis, bar centers on the category axis. Drawn behind everything,
  // clipped to the plot.
  const hl = highlightMarks(
    options.highlights,
    horizontal ? { x: valueScale, y: catScale } : { x: catScale, y: valueScale },
    layout,
  );

  // Precedence, matching donut: explicit per-segment color (field/accessor)
  // > uniform options.color, with the legacy opacity step-down as its only
  // differentiator > categorical palette per segment (series index).
  const hasUniformColor = options.color !== undefined;

  const marks: Mark[] = [];
  const points: ScenePoint[] = [];
  // Plots are built only when requested; the segment loop below fills
  // `plotsBars` from the same raw geometry as the marks.
  const plotsOn = options.plots === true;
  const plotsBars: BarPlotsBar[] = [];

  // One track rect per bar, drawn first (behind the segments), spanning the
  // full value domain. In stacked mode a column is one bar; in grouped mode
  // each segment is. Tracks are decorative: they emit no points.
  if (track) {
    const tStart = valueScale(domain[0]);
    const tEnd = valueScale(domain[1]);
    const tPos = round(Math.min(tStart, tEnd));
    const tLen = round(Math.abs(tEnd - tStart));
    const trackFill = track.color ?? color;
    const trackOpacity = round(track.opacity ?? 0.15);
    const trackRx = track.radius ?? options.radius;
    columns.forEach((segs, col) => {
      const slotPos = round(slot.x(col));
      const lead = leadOf(segs.length);
      const bars = subSlot
        ? segs.map((_, row) => round(slotPos + subSlot.x(lead + row)))
        : [slotPos];
      const tw = subSlot ? subW : barW;
      bars.forEach((bp, bi) => {
        marks.push({
          type: 'rect',
          class: markClass('track', col, bi),
          x: horizontal ? tPos : bp,
          y: horizontal ? bp : tPos,
          width: horizontal ? tLen : tw,
          height: horizontal ? tw : tLen,
          fill: trackFill,
          fillOpacity: trackOpacity,
          rx: trackRx,
        });
      });
    });
  }

  const floating = waterfall || candle;
  // Waterfall steps and candles are colored by the sign of their delta
  // (up/down, defaulting to the chart color); an explicit color still wins.
  const stepColor = (seg: Datum) =>
    seg.color ?? (seg.value >= 0 ? (options.upColor ?? color) : (options.downColor ?? color));

  // Candle wicks: one 1px line per column from low to high, through the
  // bar center, drawn before the bodies so a body covers its wick.
  wicks.forEach(([lo, hi], col) => {
    const c = round(catScale(col));
    const a = round(valueScale(lo));
    const b = round(valueScale(hi));
    marks.push({
      type: 'line',
      class: markClass('wick', col),
      x1: horizontal ? a : c,
      y1: horizontal ? c : a,
      x2: horizontal ? b : c,
      y2: horizontal ? c : b,
      stroke: stepColor(columns[col]![0]!),
      strokeWidth: 1,
    });
  });

  columns.forEach((segs, col) => {
    const slotPos = round(slot.x(col));
    const lead = leadOf(segs.length);
    const multi = segs.length > 1;
    let cursor = 0; // running stacked value
    segs.forEach((seg, row) => {
      // Grouped bars each start at the zero baseline; stacked segments
      // accumulate from a running cursor; waterfall steps start at the
      // running base tracked across columns. Either way the segment spans
      // the two mapped scale outputs — take min/max rather than assuming
      // value >= 0 (else length goes negative).
      const startValue = grouped ? 0 : floating ? (bases[col] ?? 0) : cursor;
      const vStart = valueScale(startValue);
      const vEnd = valueScale(startValue + seg.value);
      // A candle body is at least 1px, centered, so a doji stays visible.
      const grow = candle ? Math.max(0, 1 - Math.abs(vEnd - vStart)) / 2 : 0;
      const posRaw = Math.min(vStart, vEnd) - grow;
      const pos = round(posRaw);
      const len = round(Math.max(vStart, vEnd) + grow - posRaw);
      if (!grouped) cursor += seg.value;

      const barPos = subSlot ? round(slotPos + subSlot.x(lead + row)) : slotPos;
      const bw = subSlot ? subW : barW;
      const x = horizontal ? pos : barPos;
      const y = horizontal ? barPos : pos;
      const w = horizontal ? len : bw;
      const h = horizontal ? bw : len;

      const explicitColor = seg.color;
      const segmentColor = floating
        ? stepColor(seg)
        : resolveSegmentColor({
            explicit: explicitColor,
            uniform: color,
            usePalette: multi && !hasUniformColor,
            paletteIndex: row,
            paletteTotal: segs.length,
          });
      // The opacity step-down distinguishes stacked segments sharing one hue;
      // grouped bars are distinct series, so they stay at full opacity.
      const useStripe = !grouped && multi && explicitColor === undefined && hasUniformColor;

      marks.push({
        type: 'rect',
        class: markClass('bar', col, row),
        x,
        y,
        width: w,
        height: h,
        fill: segmentColor,
        fillOpacity: round(useStripe ? Math.max(0.4, 1 - row * 0.3) : 1),
        rx: options.radius,
      });
      points.push({
        id: seg.id,
        label: seg.label,
        value: seg.value,
        index: col,
        col,
        row,
        x,
        y,
        w,
        h,
      });
      if (plotsOn) {
        // Geometry rounded to 3 decimals; the marks above round the same
        // values to 2dp. `value` and waterfall `from` are datum values and
        // stay exact.
        const rawBarPos = subSlot ? slot.x(col) + subSlot.x(lead + row) : slot.x(col);
        const rawBw = subSlot ? subSlot.barWidth : slot.barWidth;
        const rawLen = Math.max(vStart, vEnd) + grow - posRaw;
        plotsBars.push({
          x: round3(horizontal ? posRaw : rawBarPos),
          y: round3(horizontal ? rawBarPos : posRaw),
          width: round3(horizontal ? rawLen : rawBw),
          height: round3(horizontal ? rawBw : rawLen),
          value: seg.value,
          // Waterfall bars float: the start value is part of the geometry.
          ...(floating ? { from: startValue } : {}),
          ...(candle ? { low: wicks[col]![0], high: wicks[col]![1] } : {}),
          index: col,
          seriesIndex: row,
          color: segmentColor,
        });
      }
    });
  });

  // Waterfall connectors: thin solid lines at the level where one column
  // ends and the next begins, spanning the full width of both columns so
  // the steps read as one continuous staircase. The end of one column is
  // the start of the next, so each connector is level; the total column's
  // connector meets its top at the grand-total level. Decorative: they
  // emit no points.
  if (waterfall && options.connectors !== false && columns.length > 1) {
    const connectorStroke = options.connectorColor ?? color;
    for (let col = 0; col < columns.length - 1; col++) {
      const endValue = (bases[col] ?? 0) + columns[col]![0]!.value;
      const v = round(valueScale(endValue));
      const from = round(slot.x(col));
      const to = round(round(slot.x(col + 1)) + barW);
      marks.push({
        type: 'path',
        class: markClass('connector', col),
        d: horizontal ? `M ${v} ${from} L ${v} ${to}` : `M ${from} ${v} L ${to} ${v}`,
        fill: 'none',
        stroke: connectorStroke,
        strokeWidth: 1,
      });
    }
  }

  const xA = axisMarks(options.xAxis, axisFor('x'));
  const yA = axisMarks(options.yAxis, axisFor('y'));
  // Annotations sit on top of everything, including axis furniture. A
  // seriesIndex moves a grouped-bar annotation onto that sub-bar and
  // defaults its color to the segment's color; stacked/single bars keep
  // the category center. A series absent from this column drops.
  // Reference lines sit just below the annotations; on a horizontal bar
  // chart the perpendicular axis is the category axis for horizontal
  // lines and the value axis for vertical ones.
  const seriesCount = Math.max(0, ...columns.map((segs) => segs.length));
  const seriesAt = (col: number, si: number) => {
    const segs = columns[col]!;
    if (si >= segs.length) return null;
    const seg = segs[si]!;
    const segmentColor = resolveSegmentColor({
      explicit: seg.color,
      uniform: color,
      usePalette: segs.length > 1 && !hasUniformColor,
      paletteIndex: si,
      paletteTotal: segs.length,
    });
    if (!subSlot) return { color: segmentColor };
    const lead = leadOf(segs.length);
    return { center: slot.x(col) + subSlot.x(lead + si) + subW / 2, color: segmentColor };
  };
  const referenceLines = referenceLineMarks(
    options.referenceLines,
    {
      horizontal: (v) =>
        horizontal
          ? Number.isInteger(v) && v >= 0 && v < columns.length
            ? catScale(v)
            : null
          : v >= domain[0] && v <= domain[1]
            ? valueScale(v)
            : null,
      vertical: (v) =>
        horizontal
          ? v >= domain[0] && v <= domain[1]
            ? valueScale(v)
            : null
          : Number.isInteger(v) && v >= 0 && v < columns.length
            ? catScale(v)
            : null,
      box: layout,
    },
    color,
  );
  // Thin mapper: `x` is the category index (an integer), `y` the data
  // value on the shared domain. The category position is the category
  // center; `horizontal` swaps the axes. A `seriesIndex` resolves through
  // `seriesAt` (grouped mode moves onto the sub-bar, other modes keep the
  // category center); a series absent from the column drops. `seriesAt`
  // itself stays exactly as it was: the loop rounds slot positions while
  // the mapper centers from raw ones, so the two computations are not
  // interchangeable and only the lead formula is shared.
  const barMapper: AnnotationMapper = (a, seriesIndex) => {
    if (!isFinitePair(a) || !inIndex(a.x, columns.length)) return null;
    if (!inDomain(a.y, domain)) return null;
    let cat = catScale(a.x);
    let color: string | undefined;
    if (seriesIndex !== undefined) {
      const resolved = seriesAt(a.x, seriesIndex);
      if (resolved === null) return null;
      if (resolved.center !== undefined) cat = resolved.center;
      color = resolved.color;
    }
    const val = valueScale(a.y);
    return horizontal ? { x: val, y: cat, color } : { x: cat, y: val, color };
  };
  const { marks: annMarks, annotationPoints } = annotationMarks(
    options.annotations,
    seriesAwareMapper(barMapper, seriesCount),
    color,
  );

  // The frame's domains follow the rendered axes: horizontal bars put the
  // value domain on x and the category domain on y.
  const indexDomain: [number, number] = [0, columns.length - 1];
  const plots: BarPlots | undefined = plotsOn
    ? {
        kind: 'bar',
        frame: seriesPlotsFrame(
          width,
          height,
          layout,
          horizontal ? domain : indexDomain,
          horizontal ? indexDomain : domain,
        ),
        bars: plotsBars,
      }
    : undefined;

  return finishScene(
    base,
    [...layerMarks(hl, xA, yA, marks), ...referenceLines],
    points,
    annMarks,
    annotationPoints,
    plots,
  );
}
