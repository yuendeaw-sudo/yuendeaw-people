// SEC-M2: employeeForUser must refuse people whose People OS account is inactive (departed/suspended).
// Runs the real lib/office-employee.ts against an in-memory fake admin client. Synthetic data only.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import ts from 'typescript';

const dir=resolve('.tmp/office-employee-active');await mkdir(dir,{recursive:true});
const compile=source=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
await writeFile(resolve(dir,'office-policy.mjs'),compile(await readFile('lib/office-policy.ts','utf8')));
const employeeSource=await readFile('lib/office-employee.ts','utf8');
assert.ok(employeeSource.includes('"@/lib/supabase/admin"'),'office-employee must import the admin client');
await writeFile(resolve(dir,'office-employee.mjs'),compile(employeeSource)
  .replace('"@/lib/supabase/admin"','"./fake-admin.mjs"')
  .replace('"./office-policy"','"./office-policy.mjs"'));
await writeFile(resolve(dir,'fake-admin.mjs'),`
export const db={employees:[],app_users:[],fail:false,authUser:null};
export function createAdminClient(){
  return {auth:{async getUser(){return db.authUser?{data:{user:db.authUser},error:null}:{data:{user:null},error:{message:'bad token'}};}},from(table){
    let column,value;
    const q={select(){return q;},eq(c,v){column=c;value=v;return q;},
      async maybeSingle(){
        if(db.fail)return {data:null,error:{message:'down'}};
        return {data:db[table].find(r=>r[column]===value)??null,error:null};
      }};
    return q;
  }};
}`);

const {db}=await import(pathToFileURL(resolve(dir,'fake-admin.mjs')));
const {employeeForUser,employeeForToken}=await import(pathToFileURL(resolve(dir,'office-employee.mjs')));
const {isOfficeEligible}=await import(pathToFileURL(resolve(dir,'office-policy.mjs')));

const id='22222222-2222-4222-8222-222222222222';
const user={id,email:'synthetic-staff@example.com',email_confirmed_at:'2026-01-01T00:00:00Z'};
const employee={id:'e-1',user_id:id,status:'active',first_name:'Synthetic',nickname:'Syn',employment_types:{key:'full_time'}};
const reset=(profile)=>{db.fail=false;db.employees=[{...employee}];db.app_users=profile===undefined?[]:[{id,...profile}];};

// Active account + current staff row: allowed.
reset({is_owner:false,is_active:true});
assert.deepEqual(await employeeForUser(user),{userId:id,employeeId:'e-1',email:user.email,name:'Syn',isOwner:false});

// Departed/suspended: app_users.is_active=false must be refused even though the employee row still says active.
reset({is_owner:false,is_active:false});
assert.equal(await employeeForUser(user),null,'inactive account must not enter the office');

// Owner flag does not bypass the active check.
reset({is_owner:true,is_active:false});
assert.equal(await employeeForUser(user),null,'inactive owner must not enter the office');

// Missing or unknown is_active fails closed.
reset({is_owner:false,is_active:null});
assert.equal(await employeeForUser(user),null);
reset({is_owner:false});
assert.equal(await employeeForUser(user),null);
reset(undefined);
assert.equal(await employeeForUser(user),null,'no People OS account must not enter the office');

// Existing rules still hold.
reset({is_owner:false,is_active:true});db.employees[0].status='alumni';
assert.equal(await employeeForUser(user),null);
reset({is_owner:false,is_active:true});
assert.equal(await employeeForUser({...user,email_confirmed_at:undefined}),null);
reset({is_owner:false,is_active:true});db.fail=true;
await assert.rejects(()=>employeeForUser(user),/Employee directory unavailable/);

// Token path (office app login): a verified token for an inactive account is refused too.
const CLIENT='synthetic-office-client';
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const token=`${b64({alg:'none'})}.${b64({client_id:CLIENT,sub:id,exp:Math.floor(Date.now()/1000)+600})}.sig`;
reset({is_owner:false,is_active:true});db.authUser=user;
assert.equal((await employeeForToken(token,CLIENT))?.employeeId,'e-1','control: active account with a verified token enters');
reset({is_owner:false,is_active:false});db.authUser=user;
assert.equal(await employeeForToken(token,CLIENT),null,'inactive account must not enter through the token path');
db.authUser=null;

// Pure policy.
assert.equal(isOfficeEligible(employee,{is_active:true},id),true);
for(const profile of [null,{},{is_active:false},{is_active:null},{is_active:'true'}])assert.equal(isOfficeEligible(employee,profile,id),false);
assert.equal(isOfficeEligible(null,{is_active:true},id),false);

console.log('PASS office entry refuses inactive (departed/suspended) People OS accounts, fails closed on missing is_active, keeps staff/status/email rules, token path included');
