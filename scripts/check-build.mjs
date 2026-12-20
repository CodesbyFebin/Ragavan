import fs from "node:fs";
import path from "node:path";
import {gzipSync} from "node:zlib";
const dir=path.resolve("client/dist");
const html=fs.readFileSync(path.join(dir,"index.html"),"utf8");
const initial=[...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(m=>m[1]);
if(!initial.length)throw Error("No entry assets found");
let bytes=0;
for(const entry of initial){const file=path.join(dir,"assets",path.basename(entry));bytes+=gzipSync(fs.readFileSync(file)).length}
if(bytes>100*1024)throw Error("Initial JS + CSS gzip budget exceeded: "+bytes);
console.log("Initial JS + CSS gzip: "+bytes+" bytes (budget 102400); optional model runtime not preloaded.");
