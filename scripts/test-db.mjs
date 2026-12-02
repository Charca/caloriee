import postgres from 'postgres';
import {spawnSync} from 'node:child_process';
import {config} from 'dotenv';
config({quiet:true});
const url=process.argv.includes('--e2e')?(process.env.E2E_DATABASE_URL??'postgres://caloriee:caloriee@127.0.0.1:55433/caloriee_e2e_test'):(process.env.TEST_DATABASE_URL??'postgres://caloriee:caloriee@127.0.0.1:55433/caloriee_test');
const parsed=new URL(url);const name=decodeURIComponent(parsed.pathname.slice(1));
if(!name.endsWith('_test'))throw new Error('TEST_DATABASE_URL must name a database ending in _test');
parsed.pathname='/postgres';const admin=postgres(parsed.toString());
try{const exists=await admin`SELECT 1 FROM pg_database WHERE datname=${name}`;if(!exists.length)await admin.unsafe(`CREATE DATABASE "${name.replaceAll('"','""')}"`);}finally{await admin.end();}
for(const script of ['db:migrate','db:seed']){const result=spawnSync('npm',['run',script],{stdio:'inherit',env:{...process.env,DATABASE_URL:url,AI_API_KEY:''}});if(result.status!==0)process.exit(result.status??1);}
