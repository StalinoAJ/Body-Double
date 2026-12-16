// Rebuilds ../characters.html after editing this folder. Needs the teardown skill's kit:
//   node web/build.mjs
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const here = import.meta.dirname;
const skill = process.env.TEARDOWN_DIR || path.join(os.homedir(), '.claude/skills/teardown');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'body-double-'));
execFileSync(process.execPath, [path.join(skill, 'sims/build.mjs'), here], {cwd: tmp, stdio: 'inherit'});
fs.copyFileSync(path.join(tmp, 'teardown-out/dist/web.html'), path.join(here, '../characters.html'));
fs.rmSync(tmp, {recursive: true});
