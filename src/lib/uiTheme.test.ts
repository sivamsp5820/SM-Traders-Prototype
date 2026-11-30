import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSparklinePaths,
  computeCreditUtilization,
  computeFulfillmentProgress,
  getThemeDefinition,
  isValidRowDensity,
  isValidUiTheme,
  resolveEffectiveDarkMode,
  UI_THEMES,
} from './uiTheme';

test('all 5 requested visual elegance themes are defined with complete chart palettes', () => {
  assert.equal(UI_THEMES.length, 5);
  const ids = UI_THEMES.map((t) => t.id);
  assert.deepEqual(ids, [
    'swiss-ledger',
    'architectural',
    'nordic-industrial',
    'obsidian-executive',
    'satin-depth',
  ]);
  for (const t of UI_THEMES) {
    assert.ok(t.swatches.canvas);
    assert.ok(t.swatches.accent);
    assert.ok(t.chartColors.light.sales);
    assert.ok(t.chartColors.dark.sales);
  }
});

test('theme and density validation guards reject invalid inputs', () => {
  assert.equal(isValidUiTheme('swiss-ledger'), true);
  assert.equal(isValidUiTheme('obsidian-executive'), true);
  assert.equal(isValidUiTheme('unknown-theme'), false);
  assert.equal(isValidRowDensity('comfortable'), true);
  assert.equal(isValidRowDensity('compact'), true);
  assert.equal(isValidRowDensity('ultra-wide'), false);
});

test('Obsidian Executive forces dark mode while dual themes respect user dark preference', () => {
  assert.equal(resolveEffectiveDarkMode('obsidian-executive', false), true);
  assert.equal(resolveEffectiveDarkMode('obsidian-executive', true), true);
  assert.equal(resolveEffectiveDarkMode('swiss-ledger', false), false);
  assert.equal(resolveEffectiveDarkMode('swiss-ledger', true), true);
  assert.equal(getThemeDefinition('satin-depth').shortName, 'Satin Depth');
});

test('fulfillment progress computes percentage and semantic tone accurately', () => {
  assert.deepEqual(computeFulfillmentProgress(0, 10), { percent: 0, tone: 'danger', label: '0%' });
  assert.deepEqual(computeFulfillmentProgress(5, 10), { percent: 50, tone: 'warning', label: '50%' });
  assert.deepEqual(computeFulfillmentProgress(10, 10), { percent: 100, tone: 'success', label: '100%' });
  assert.deepEqual(computeFulfillmentProgress(15, 10), { percent: 100, tone: 'success', label: '100%' });
  assert.deepEqual(computeFulfillmentProgress(0, 0), { percent: 0, tone: 'warning', label: '0%' });
});

test('credit utilization computes percentage and warns near or over limit', () => {
  assert.deepEqual(computeCreditUtilization(50000, 200000), { percent: 25, tone: 'accent', label: '25%' });
  assert.deepEqual(computeCreditUtilization(160000, 200000), { percent: 80, tone: 'warning', label: '80%' });
  assert.deepEqual(computeCreditUtilization(210000, 200000), { percent: 100, tone: 'danger', label: '105%' });
  assert.deepEqual(computeCreditUtilization(50000, 0), { percent: 0, tone: 'accent', label: 'No limit' });
});

test('sparkline geometry generates valid SVG line and area paths', () => {
  const empty = buildSparklinePaths([]);
  assert.equal(empty.linePath, '');
  assert.equal(empty.lastPoint, null);

  const flat = buildSparklinePaths([100]);
  assert.ok(flat.linePath.startsWith('M '));
  assert.ok(flat.areaPath.endsWith('Z'));
  assert.ok(flat.lastPoint);

  const series = buildSparklinePaths([10, 25, 18, 40], 80, 20, 2);
  assert.ok(series.linePath.startsWith('M 2 18'));
  assert.deepEqual(series.lastPoint, { x: 78, y: 2 });
  assert.ok(series.areaPath.includes('L 78 20 L 2 20 Z'));
});
