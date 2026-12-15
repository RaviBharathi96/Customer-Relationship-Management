import { defineConfig } from '@playwright/test';
import { config } from 'dotenv';
config({path:['.env.local','.env'],quiet:true});
const url=process.env.TEST_DATABASE_URL;
if(!url || !new URL(url).pathname.endsWith('_test') || new URL(url).pathname===new URL(process.env.DATABASE_URL||url).pathname) throw new Error('Use a separate TEST_DATABASE_URL ending in _test');
export default defineConfig({
  testDir:'./tests/browser',
  workers:1,
  use:{baseURL:'http://127.0.0.1:3100',trace:'retain-on-failure'},
  globalSetup:'./tests/browser/setup.js',
  webServer:{command:'npm run dev -- --port 3100',url:'http://127.0.0.1:3100/api/health',reuseExistingServer:false,env:{CRM_E2E:'true',DATABASE_URL:url,BETTER_AUTH_URL:'http://127.0.0.1:3100',AUTH_LOCAL_DEVELOPMENT:'true'},timeout:120000},
});
