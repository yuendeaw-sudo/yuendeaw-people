'use strict';
const { spawnSync } = require('node:child_process');

function knownFontLoaderFailure(result) {
  if (result.error || result.signal || result.status !== 1) return false;
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  return output.includes('An error occurred in `next/font`.') &&
    output.includes("Cannot read properties of null (reading '1')") &&
    output.includes('@next/font/dist/google/loader.js');
}

function buildCandidate(run, report) {
  const first = run();
  if (first.status === 0 && !first.error && !first.signal) return 0;
  if (!knownFontLoaderFailure(first)) return first.status || 1;
  report('Disposable candidate build hit the known Google font-loader failure; retrying once. The initial failure is retained in the log.');
  const second = run();
  return second.error || second.signal ? 1 : (second.status ?? 1);
}

if (require.main === module) {
  const run = () => {
    const result = spawnSync('npm', ['run', 'build'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    process.stdout.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    if (result.error || result.signal) console.error('Candidate build process failed or was interrupted.');
    return result;
  };
  process.exitCode = buildCandidate(run, console.error);
}
module.exports = { buildCandidate, knownFontLoaderFailure };
