import { WorkerEntrypoint } from 'cloudflare:workers';
import worker from './index.js';
import { deleteByEduwId } from './account-delete.js';

export default worker;

// Private door for EDUW Account (the "payhub" worker): when someone deletes
// their EDUW Account, payhub asks OraNow to forget them too.
export class EduwHooks extends WorkerEntrypoint {
  async deleteAccount(eduwId) {
    const deleted = await deleteByEduwId(this.env, String(eduwId || ''));
    console.log(JSON.stringify({ message: 'eduw account deleted', deleted }));
    return { deleted };
  }
}
