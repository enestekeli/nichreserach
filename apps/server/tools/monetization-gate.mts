import { openResearchGate } from '@hype/db';
import { researchGatePath } from '../src/research-stage.js';

const [command, token, confirmation, ...extra] = process.argv.slice(2);
const gate = openResearchGate(researchGatePath());
try {
  if (command === 'status' && token === undefined) {
    console.log(JSON.stringify(gate.owner(), null, 2));
  } else if (
    command === 'recover' &&
    token &&
    confirmation === '--worker-stopped' &&
    !extra.length
  ) {
    if (!gate.release(token)) throw new Error('Recovery rejected: owner token no longer matches');
    console.log('Gate released. Only recover after the original process and its children stop.');
  } else {
    throw new Error('Usage: monetization:gate status | recover <token> --worker-stopped');
  }
} finally {
  gate.close();
}
