import {buildTrendHistory} from '../../../src/lib/trend-history'
import {priceRiskEvidence} from '../../../src/lib/ai-allocation'
export interface AllocationMarketData {
  now:()=>number
  quote:(symbol:string)=>Promise<{name:string;price:number;asOf:string;delayed:boolean}|null>
  history:(symbol:string,start:number,end:number)=>Promise<Map<string,number>>
}
export async function handleAllocationResearch(request:Request,data:AllocationMarketData):Promise<Response> {
  const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}})
  if(request.method!=='GET')return reply({ok:false,error:'method_not_allowed'},405)
  const symbol=(new URL(request.url).searchParams.get('symbol')??'').trim().toUpperCase().replace(/^BRK[./-]?([AB])$/,'BRK.$1')
  if(!/^[A-Z][A-Z0-9./-]{0,14}$/.test(symbol))return reply({ok:false,error:'Enter one valid ticker'},400)
  try{
    const now=data.now()
    const quote=await data.quote(symbol)
    if(!quote||!Number.isFinite(quote.price)||quote.price<=0||!quote.asOf)return reply({ok:false,error:'No usable dated Schwab quote found'},404)
    const history=await data.history(symbol,now-760*86400000,now)
    const points=[...history].filter(([date,value])=>date<=new Date(now).toISOString().slice(0,10)&&Number.isFinite(value)&&value>0).sort(([a],[b])=>a.localeCompare(b)).map(([date,value])=>({date,value}))
    const closes=points.map(p=>p.value)
    const sma=(window:number)=>closes.length>=window?closes.slice(-window).reduce((s,v)=>s+v/window,0):null
    return reply({ok:true,candidate:{symbol,name:quote.name.slice(0,200)||symbol,price:quote.price,quoteAsOf:quote.asOf,delayed:quote.delayed,source:'Schwab',fetchedAt:new Date(now).toISOString(),snapshot:{symbol,price:quote.price,history:closes.length,sma50:sma(50),sma100:sma(100),sma200:sma(200),...buildTrendHistory(points),risk:priceRiskEvidence(points)}},limitations:['Price history excludes distributions. Total returns, issuer NAV, account DRIP elections and ticker maintenance require dated evidence.']})
  }catch{return reply({ok:false,error:'Schwab research unavailable. Connect Schwab and try again.'},503)}
}
