import test from 'node:test';
import assert from 'node:assert/strict';
import {compareVersions,validateTarget} from '../dev-migration-parity.mjs';
const a='20260101000000', b='20260102000000', files=[a+'_a.sql',b+'_b.sql'];
test('exact ledger',()=>assert.deepEqual(compareVersions(files,[b,a]),{expected:2,applied:2,missing:[],unexpected:[]}));
test('missing and unexpected',()=>assert.deepEqual(compareVersions(files,[a,'20260103000000']),{expected:2,applied:2,missing:[b],unexpected:['20260103000000']}));
test('invalid or duplicate ledger fails closed',()=>{for(const rows of [[],[a,a],['invalid']])assert.throws(()=>compareVersions(files,rows));assert.throws(()=>compareVersions(['bad.sql'],[a]));});
test('target and TLS binding',()=>{const api='https://abc.supabase.co';validateTarget('postgresql://reader:pw@db.abc.supabase.co/postgres?sslmode=verify-full',api);validateTarget('postgresql://reader.abc:pw@aws.pooler.supabase.com/postgres?sslmode=verify-full',api);for(const url of ['postgresql://reader:pw@db.other.supabase.co/postgres?sslmode=verify-full','postgresql://reader:pw@db.abc.supabase.co/postgres?sslmode=require'])assert.throws(()=>validateTarget(url,api));});
