import { openDB } from 'idb';
import { supportSlotVersion, type SupportSlotStore, type SupportSlot } from './privateSupportRecovery.ts';

const DB='alltracks-private-support-recovery-v1',STORE='slots';
/** Same-origin IndexedDB readwrite transactions serialize competing tabs.
 * No network await inside a transaction. Unavailable/quota-failed storage
 * rejects; callers must not submit with an ephemeral replacement ID.
 */
export function createIndexedSupportSlotStore():SupportSlotStore {
  const open=()=>openDB(DB,1,{upgrade(db){if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE);}});
  return {
    async read(key){
      const db=await open();
      try{return (await db.get(STORE,key) as SupportSlot|undefined)??null;}
      finally{db.close();}
    },
    async compareAndSet(key,expected,next){
      const db=await open();
      try{
        const tx=db.transaction(STORE,'readwrite',{durability:'strict'});
        const current=(await tx.store.get(key) as SupportSlot|undefined)??null;
        if(supportSlotVersion(current)!==expected){await tx.done;return false;}
        await tx.store.put(next,key);
        await tx.done;
        return true;
      }finally{db.close();}
    }
  };
}
