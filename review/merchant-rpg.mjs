import {installNpcPopulation} from './merchant/npc-population.js';
import {installRpg} from './merchant/rpg/install.js?v=touch';
import {clearDistance} from '../assets/js/floating-atlas/collision.js?v=73';

export async function attachMerchantRpg(T, api, {io, signal, options, session, modal}) {
  const root = document.createElement('div');
  root.dataset.merchantRpg = '';
  root.className = 'rpg';
  root.hidden = true;
  document.body.append(root);
  let scheduled = false, disposed = false, rpg, present = false;
  function flush() { return !disposed && rpg?.saveNow('timer'); }
  function queueSave() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; flush(); });
  }
  const owner = {root, acquire: modal.acquire, release: modal.release};
  const dispose = () => {
    if (disposed) return;
    flush();
    disposed = true;
    owner.release(root);
    root.remove();
    for (const npc of api.npcs?.npcs ?? []) {
      npc.mixer.stopAllAction();
      npc.mixer.uncacheRoot(npc.model);
    }
  };
  try {
    Object.assign(api, {
      uiRoot: root, io, follow: {update() {}}, sim: {time: 0},
      clearDistance, storage: session.storage, settings: session.settings,
      acquireModal: () => owner.acquire(root), releaseModal: () => owner.release(root),
      commit: events => session.commit(events), queueSave,
    });
    Object.defineProperty(api, 'present', {get: () => present});
    api.scene.updateMatrixWorld(true);
    api.npcs = await installNpcPopulation(T, api, {params:options});
    signal.throwIfAborted();
    rpg = await installRpg(T, api, {params:options});
    signal.throwIfAborted();
    if (!rpg || api.npcs.npcs.length !== 37) throw Error('Merchant gameplay dependencies missing');
    rpg.q3.worldState.apply();
    rpg.interact.addBlocker(() => !present || rpg.q3.weigh.open || rpg.q3.survey.open);
    return {
      get rpg() { return rpg; },
      update(time, onFoot) {
        api.sim.time = time;
        present = onFoot;
        root.hidden = !present;
      },
      use(event) { return present && rpg.interact.activate(event); },
      journal(key) { if (!present) return false; rpg.openJournal(key); return true; },
      get cameraHeld() { return [rpg.q3.weigh,rpg.q3.survey].some(view => view.open || view.cameraHeld); },
      flush, dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
