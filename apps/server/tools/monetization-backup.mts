import { resolve } from 'node:path';
import {
  createResearchBackup,
  restoreResearchBackup,
  verifyResearchBackup,
} from '../src/research-backup.js';
import {
  monetizationDirectory,
  researchExports,
  researchTranscriptsDb,
} from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';

const [command, source, destination, ...extra] = process.argv.slice(2);
if (command === 'create' && source === undefined) {
  acquireResearchStage('backup');
  const path = await createResearchBackup(
    monetizationDirectory(),
    researchTranscriptsDb(),
    resolve(researchExports(), 'monetization-backups'),
  );
  console.log(JSON.stringify({ path }));
} else if (command === 'verify' && source && destination === undefined) {
  console.log(JSON.stringify(verifyResearchBackup(resolve(source)), null, 2));
} else if (command === 'restore' && source && destination && !extra.length) {
  console.log(JSON.stringify(restoreResearchBackup(resolve(source), resolve(destination))));
} else {
  throw new Error('Usage: monetization:backup create | verify <backup> | restore <backup> <new-dir>');
}
