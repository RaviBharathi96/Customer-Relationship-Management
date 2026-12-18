import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { mkdir,writeFile,access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
if(process.platform!=='darwin') throw new Error('This installer is for a macOS user LaunchAgent. Use the production backup service on a server.');
const root=process.cwd(),label='com.kinlo.backup';
await access(resolve(root,'.secrets/backup.env'));
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const dir=resolve(homedir(),'Library/LaunchAgents');await mkdir(dir,{recursive:true});
const file=resolve(dir,label+'.plist');
const xml=`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${escape(process.execPath)}</string><string>${escape(resolve(root,'scripts/backup.js'))}</string></array>
<key>WorkingDirectory</key><string>${escape(root)}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/opt/postgresql@17/bin:/opt/homebrew/bin:/usr/bin:/bin</string></dict>
<key>StartInterval</key><integer>86400</integer><key>RunAtLoad</key><true/>
<key>ProcessType</key><string>Background</string>
<key>StandardOutPath</key><string>${escape(resolve(root,'.secrets/backup-status.log'))}</string>
<key>StandardErrorPath</key><string>${escape(resolve(root,'.secrets/backup-status.log'))}</string>
</dict></plist>`;
spawnSync('launchctl',['bootout','gui/'+process.getuid(),file],{stdio:'ignore'});
await writeFile(file,xml,{mode:0o600});
const result=spawnSync('launchctl',['bootstrap','gui/'+process.getuid(),file],{stdio:'ignore'});
if(result.status!==0) {console.error('LaunchAgent file created but loading failed. Run launchctl bootstrap in your logged-in GUI session.');process.exitCode=1;}
else console.log('Local encrypted backup LaunchAgent installed: com.kinlo.backup (every 24 hours while this user session is available). This is NOT offsite storage or a production monitoring service.');
