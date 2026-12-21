import type {AppData} from './types'

// A disconnected broker is not permission to simulate prices in a saved account.
export function refreshSamplePrices(data:AppData,at:string,random:()=>number=Math.random,connectionId?:string):boolean {
  if(data.source!=='sample')return false
  for(const p of data.positions){p.prevClose=p.lastPrice;p.lastPrice=+(p.lastPrice*(1+(random()-.5)*.02)).toFixed(2)}
  data.lastSyncAt=at
  for(const c of data.connections){if(connectionId&&c.id!==connectionId)continue;c.lastSynced=at;c.events.unshift({at,kind:connectionId?'refresh':'sync',message:connectionId?'Sample connection refreshed':'Sample prices refreshed'})}
  return true
}
