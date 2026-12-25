'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { assessAudit } = require('./release-dependency-audit.cjs');

const clean = () => ({
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 } },
  vulnerabilities: {},
});
const withFinding = () => {
  const report = clean();
  report.metadata.vulnerabilities.high = 1;
  report.metadata.vulnerabilities.total = 1;
  report.vulnerabilities.fixture = { severity: 'high' };
  return report;
};

test('clean registry response plus exit zero is the only accepted outcome', () => {
  assert.equal(assessAudit(clean(), '0').ok, true);
  for (const code of ['1', '2', '127', '', '00', ' 0', undefined]) {
    assert.equal(assessAudit(clean(), code).ok, false);
  }
});

test('advisories block even if npm incorrectly exits zero', () => {
  for (const code of ['0', '1']) {
    const result = assessAudit(withFinding(), code);
    assert.equal(result.ok, false);
    assert.equal(result.counts.high, 1);
  }
});

test('unavailable or malformed audit cannot pass', () => {
  for (const report of [null, [], {}, { ...clean(), error: {} },
    { ...clean(), vulnerabilities: [] }, { ...clean(), vulnerabilities: null },
    { ...clean(), metadata: null }]) {
    assert.equal(assessAudit(report, '0').ok, false);
  }
  const bad = clean();
  bad.metadata.vulnerabilities.total = '0';
  assert.equal(assessAudit(bad, '0').ok, false);
});

test('counts must match actual findings by severity and total', () => {
  const mismatch = withFinding();
  mismatch.metadata.vulnerabilities.high = 0;
  mismatch.metadata.vulnerabilities.low = 1;
  assert.equal(assessAudit(mismatch, '0').ok, false);
  const hidden = clean();
  hidden.vulnerabilities.fixture = { severity: 'critical' };
  assert.equal(assessAudit(hidden, '0').ok, false);
  const malformed = withFinding();
  malformed.vulnerabilities.fixture = null;
  assert.equal(assessAudit(malformed, '0').ok, false);
});

test('CLI exits fail-closed and never emits raw registry error payloads', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'work-audit-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'audit.json');
  const script = path.join(__dirname, 'release-dependency-audit.cjs');
  const invoke = (scope, code) => spawnSync(process.execPath, [script, file, scope, code], { encoding: 'utf8' });
  assert.equal(invoke('runtime', '0').status, 1);
  fs.writeFileSync(file, 'invalid-json-fixture');
  assert.equal(invoke('runtime', '0').status, 1);
  fs.writeFileSync(file, JSON.stringify({ ...clean(), error: { message: 'fixture-do-not-log' } }));
  const failure = invoke('all', '0');
  assert.equal(failure.status, 1);
  assert.doesNotMatch(failure.stdout + failure.stderr, /fixture-do-not-log/);
  fs.writeFileSync(file, JSON.stringify(clean()));
  for (const scope of ['runtime', 'all']) {
    const success = invoke(scope, '0');
    assert.equal(success.status, 0);
    assert.match(success.stdout, /not overall release approval/);
  }
  assert.equal(invoke('unknown', '0').status, 1);
  fs.writeFileSync(file, JSON.stringify(withFinding()));
  assert.equal(invoke('all', '0').status, 1);
});
