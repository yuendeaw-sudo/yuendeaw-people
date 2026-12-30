import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
const dir = resolve('.tmp/people-groups-test');
await mkdir(dir, {recursive: true});
const source = await readFile('lib/people-groups.ts', 'utf8');
await writeFile(resolve(dir, 'groups.mjs'), ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText);
const {countPeopleGroups, peopleGroupOf, isAlumni, isOnProbation, PEOPLE_GROUPS} = await import(pathToFileURL(resolve(dir, 'groups.mjs')));
const t = (key, status = 'active') => ({status, employment_types: key ? {key} : null});

// probation by type or by status, counted once
assert.equal(peopleGroupOf(t('probation')), 'probation');
assert.equal(peopleGroupOf(t('full_time', 'probation')), 'probation');
assert.equal(peopleGroupOf(t('probation', 'probation')), 'probation');
assert.equal(peopleGroupOf(t('intern')), 'intern');
assert.equal(peopleGroupOf(t(null)), 'other');
assert.equal(peopleGroupOf(t('contract')), 'other');
assert.ok(isAlumni(t('full_time', 'alumni')) && isAlumni(t('intern', 'inactive')));

// sum of cards always equals active people; alumni excluded
const list = [t('full_time'), t('full_time'), t('full_time', 'probation'), t('probation'), t('intern'), t('freelance'), t(null), t('full_time', 'alumni'), t('probation', 'inactive')];
const c = countPeopleGroups(list);
assert.deepEqual(c, {full_time: 2, probation: 2, intern: 1, freelance: 1, other: 1, total: 7});
assert.equal(c.full_time + c.probation + c.intern + c.freelance + c.other, c.total);
assert.deepEqual(PEOPLE_GROUPS.map(g => g.key), ['full_time', 'probation', 'intern', 'freelance']);
// isOnProbation = same probation group, alumni excluded (used by the daily reminder cron)
assert.equal(isOnProbation(t('probation')), true);
assert.equal(isOnProbation(t('full_time', 'probation')), true);
assert.equal(isOnProbation(t('full_time')), false);
assert.equal(isOnProbation(t('probation', 'alumni')), false);
assert.equal(isOnProbation(t('probation', 'inactive')), false);
console.log('people-groups ok');
