'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {evaluateTrackedAuthority} = require('./full-hr-work-suspension-gate.cjs');
const clean={selfReactivated:false,directoryVisible:false,workspaceVisible:false,taskCreated:false};
test('all four tracked denials required',()=>{
  assert.equal(evaluateTrackedAuthority(clean).ok,true);
  for(const key of Object.keys(clean)){
    const result=evaluateTrackedAuthority({...clean,[key]:true});
    assert.equal(result.ok,false);
    assert.ok(result.message.includes(key));
  }
});
test('missing, malformed or non-boolean evidence fails closed',()=>{
  for(const report of [undefined,null,[],{}, {...clean,taskCreated:null}, {...clean,directoryVisible:'false'}, {...clean,extra:false}]){
    assert.equal(evaluateTrackedAuthority(report).ok,false);
  }
});
test('candidate-only report cannot satisfy tracked gate',()=>{
  assert.equal(evaluateTrackedAuthority({candidate:clean}).ok,false);
});
