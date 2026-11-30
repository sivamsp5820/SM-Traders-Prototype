import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampProgressScale,
  EASE_OUT_EXPO,
  getMotionDuration,
  getStaggerDelay,
  interpolateNumericValue,
  SPRING_TAB,
} from './motionTokens';

test('getStaggerDelay scales linearly and respects upper cap', () => {
  assert.equal(getStaggerDelay(0, 35, 210), 0);
  assert.equal(getStaggerDelay(-2, 35, 210), 0);
  assert.equal(getStaggerDelay(2, 35, 210), 0.07);
  assert.equal(getStaggerDelay(10, 35, 210), 0.21);
});

test('clampProgressScale normalizes percentages cleanly with minimum non-zero visibility', () => {
  assert.equal(clampProgressScale(0), 0);
  assert.equal(clampProgressScale(-15), 0);
  assert.equal(clampProgressScale(2), 0.06);
  assert.equal(clampProgressScale(50), 0.5);
  assert.equal(clampProgressScale(140), 1);
});

test('interpolateNumericValue clamps progress and interpolates accurately', () => {
  assert.equal(interpolateNumericValue(100, 200, 0), 100);
  assert.equal(interpolateNumericValue(100, 200, 0.5), 150);
  assert.equal(interpolateNumericValue(100, 200, 1), 200);
  assert.equal(interpolateNumericValue(100, 200, 1.8), 200);
  assert.equal(interpolateNumericValue(100, 200, -0.5), 100);
});

test('getMotionDuration returns 0 when reduced motion is enabled', () => {
  assert.equal(getMotionDuration(true, 0.35), 0);
  assert.equal(getMotionDuration(false, 0.35), 0.35);
  assert.equal(getMotionDuration(null, 0.2), 0.2);
});

test('motion presets maintain fast executive settle timing', () => {
  assert.equal(EASE_OUT_EXPO.length, 4);
  assert.equal(SPRING_TAB.type, 'spring');
  assert.ok(SPRING_TAB.stiffness >= 400);
  assert.ok(SPRING_TAB.damping >= 30);
});
