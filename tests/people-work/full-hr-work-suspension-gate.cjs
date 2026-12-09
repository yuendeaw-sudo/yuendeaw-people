'use strict';
const fs = require('node:fs');
const keys = ['selfReactivated','directoryVisible','workspaceVisible','taskCreated'];

function evaluateTrackedAuthority(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report) ||
      Object.keys(report).length !== keys.length ||
      !keys.every(key => Object.hasOwn(report,key) && typeof report[key] === 'boolean')) {
    return {ok:false, message:'Tracked Work authority evidence missing or malformed'};
  }
  const blockers = keys.filter(key => report[key]);
  return blockers.length
    ? {ok:false,message:'Tracked Work authority BLOCKED: '+blockers.join(', ')}
    : {ok:true,message:'Tracked Work suspension authority passed (not full release approval)'};
}
if (require.main === module) {
  let report;
  try { report = JSON.parse(fs.readFileSync(process.argv[2],'utf8')); } catch {}
  const result = evaluateTrackedAuthority(report);
  console.log(result.message);
  process.exitCode = result.ok ? 0 : 1;
}
module.exports = {evaluateTrackedAuthority};
