import {accessToken,fetchDailyCloses,MARKET_BASE} from './lib/schwab'
import {handleAllocationResearch} from './lib/allocation-research-handler'
// Read-only, one ticker. Uses the existing connection and only market-data APIs.
export default async (request:Request)=>{
  let tokenPromise:Promise<string>|undefined
  const token=()=>tokenPromise??(tokenPromise=accessToken())
  return handleAllocationResearch(request,{
    now:()=>Date.now(),
    history:async(symbol,start,end)=>fetchDailyCloses(symbol,await token(),start,end),
    quote:async symbol=>{
      const brokerSymbol=symbol.replace(/^BRK\.([AB])$/,'BRK/$1')
      const response=await fetch(`${MARKET_BASE}/quotes?${new URLSearchParams({symbols:brokerSymbol,fields:'quote,reference,regular'})}`,{headers:{Authorization:`Bearer ${await token()}`,Accept:'application/json'},signal:AbortSignal.timeout(12000)})
      if(!response.ok)return null
      const body=await response.json()
      const item=body[brokerSymbol]??body[symbol]
      if(!item||item.assetMainType!=='EQUITY')return null
      const q=item.quote??{},regular=item.regular??{}
      const price=q.lastPrice??regular.regularMarketLastPrice
      const at=q.tradeTime??regular.regularMarketTradeTime??q.quoteTime
      if(typeof price!=='number'||price<=0||typeof at!=='number'||!Number.isFinite(at))return null
      return {name:item.reference?.description??symbol,price,asOf:new Date(at).toISOString().slice(0,10),delayed:item.realtime!==true}
    },
  })
}
