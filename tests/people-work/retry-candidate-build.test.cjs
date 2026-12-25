'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCandidate } = require('./retry-candidate-build.cjs');
const good = { status: 0 };
const font = { status: 1, stderr: "An error occurred in `next/font`.\nCannot read properties of null (reading '1')\n@next/font/dist/google/loader.js" };
function exercise(results) {
  let calls = 0;
  const reports = [];
  const status = buildCandidate(() => {
    assert.ok(calls < results.length, 'unexpected additional build');
    return results[calls++];
  }, message => reports.push(message));
  return { status, calls, reports: reports.length };
}
test('successful initial build is never repeated', () => {
  assert.deepEqual(exercise([good]), { status: 0, calls: 1, reports: 0 });
});
test('exact known font failure may retry once, and only a real successful build passes', () => {
  assert.deepEqual(exercise([font, good]), { status: 0, calls: 2, reports: 1 });
});
test('repeated font failure remains a failure', () => {
  assert.deepEqual(exercise([font, font]), { status: 1, calls: 2, reports: 1 });
});
test('ordinary or partial-signature failures are not retried', () => {
  assert.deepEqual(exercise([{ status: 2, stderr: 'TypeScript error' }]), { status: 2, calls: 1, reports: 0 });
  assert.deepEqual(exercise([{ status: 1, stderr: 'An error occurred in `next/font`.' }]), { status: 1, calls: 1, reports: 0 });
});
test('interruption and process errors fail closed', () => {
  assert.deepEqual(exercise([{ ...font, status: null, signal: 'SIGTERM' }]), { status: 1, calls: 1, reports: 0 });
  assert.deepEqual(exercise([font, { status: 0, error: new Error('spawn failed') }]), { status: 1, calls: 2, reports: 1 });
});
