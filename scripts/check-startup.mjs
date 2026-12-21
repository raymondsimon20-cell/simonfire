import fs from 'node:fs'
import path from 'node:path'
import {gzipSync} from 'node:zlib'
const dir=path.resolve('dist'),assets=path.join(dir,'assets')
const html=fs.readFileSync(path.join(dir,'index.html'),'utf8')
const entry=html.match(/<script[^>]*src="([^"]+\.js)"/i)?.[1]
const dashboard=fs.readdirSync(assets).find(file=>file.startsWith('Dashboard-')&&file.endsWith('.js'))
if(!entry||!dashboard)throw new Error('Build must include the app entry and Today route')
const visited=new Set()
function visit(file){
 if(visited.has(file))return
 visited.add(file)
 const source=fs.readFileSync(file,'utf8')
 const imports=/\bimport\s*(?:[^();]*?\bfrom\s*)?["'](\.\/[^"']+\.js)["']/g
 for(const match of source.matchAll(imports))visit(path.resolve(path.dirname(file),match[1]))
}
visit(path.join(dir,entry.replace(/^\//,'')));visit(path.join(assets,dashboard))
const files=[...visited],bytes=files.reduce((sum,file)=>sum+fs.statSync(file).size,0),gzip=files.reduce((sum,file)=>sum+gzipSync(fs.readFileSync(file)).byteLength,0)
console.log(JSON.stringify({modules:files.length,javascriptBytes:bytes,gzipBytes:gzip},null,2))
const avoid=files.filter(file=>/\/(?:pdf|ImportModal)-/.test(file))
if(avoid.length){console.error('Startup eagerly includes statement import/PDF code:',avoid.map(file=>path.basename(file)).join(', '));process.exitCode=1}
