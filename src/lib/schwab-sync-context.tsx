import {createContext,useContext,useEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode} from 'react'
import {schwabStatus,schwabSync,schwabDisconnect} from './api'
import {useStore} from './store'
import {useToast} from '../components/Toast'
import {createSchwabSyncManager} from './schwab-sync-manager'
const SyncContext=createContext<ReturnType<typeof createSchwabSyncManager>|null>(null)
export function SchwabSyncProvider({children}:{children:ReactNode}){
  const {applyImport}=useStore()
  const {push}=useToast()
  const callbacks=useRef({applyImport,push})
  useEffect(()=>{callbacks.current={applyImport,push}},[applyImport,push])
  const [manager]=useState(()=>createSchwabSyncManager({status:schwabStatus,sync:schwabSync,disconnect:schwabDisconnect,apply:payload=>callbacks.current.applyImport(payload,'replace','live'),notify:(message,tone,detail)=>callbacks.current.push(message,tone,detail)}))
  useEffect(()=>{void manager.initialize()},[manager])
  return <SyncContext.Provider value={manager}>{children}</SyncContext.Provider>
}
export function useSchwabSync(){
  const manager=useContext(SyncContext)
  if(!manager)throw new Error('Schwab sync provider is missing')
  const state=useSyncExternalStore(manager.subscribe,manager.getSnapshot,manager.getSnapshot)
  return useMemo(()=>({...state,sync:manager.sync,check:manager.check,disconnect:manager.disconnect}),[state,manager])
}
