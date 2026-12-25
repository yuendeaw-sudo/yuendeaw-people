'use strict';

const fs = require('node:fs');
const severities = ['info', 'low', 'moderate', 'high', 'critical'];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = () => ({ ok: false, reason: 'audit unavailable or inconsistent' });

// A successful audit must prove both a valid response and zero findings.
// Never include raw registry responses or package metadata in gate output.
function assessAudit(audit, code) {
  if (!record(audit) || Object.hasOwn(audit, 'error') ||
      !['0', '1'].includes(code) || !record(audit.metadata) ||
      !record(audit.metadata.vulnerabilities) || !record(audit.vulnerabilities)) {
    return invalid();
  }
  const counts = audit.metadata.vulnerabilities;
  if (![...severities, 'total'].every(k => Number.isSafeInteger(counts[k]) && counts[k] >= 0)) {
    return invalid();
  }
  const observed = Object.fromEntries(severities.map(k => [k, 0]));
  const findings = Object.values(audit.vulnerabilities);
  for (const finding of findings) {
    if (!record(finding) || !severities.includes(finding.severity)) return invalid();
    observed[finding.severity]++;
  }
  if (findings.length !== counts.total ||
      severities.some(k => observed[k] !== counts[k])) return invalid();
  const summary = Object.fromEntries([...severities, 'total'].map(k => [k, counts[k]]));
  return code === '0' && counts.total === 0
    ? { ok: true, counts: summary }
    : { ok: false, counts: summary, reason: 'tracked dependency advisories or audit failure remain' };
}

function run(file, scope, code) {
  if (!['runtime', 'all'].includes(scope)) {
    console.error('Release dependency gate BLOCKED: invalid audit scope');
    return 1;
  }
  let result;
  try {
    result = assessAudit(JSON.parse(fs.readFileSync(file, 'utf8')), code);
  } catch {
    result = { ok: false, reason: 'audit report missing or invalid' };
  }
  if (result.counts) console.log(JSON.stringify({ scope, counts: result.counts }));
  if (!result.ok) {
    console.error('Release dependency gate BLOCKED (' + scope + '): ' + result.reason);
    return 1;
  }
  console.log('Tracked dependency audit clean (' + scope + '); not overall release approval.');
  return 0;
}

if (require.main === module) process.exitCode = run(...process.argv.slice(2));
module.exports = { assessAudit };
