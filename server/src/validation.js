export const MOODS=["happy","excited","love","sleepy","sad","angry","surprised","thinking","listening","speaking","calm"];
export const EXPR=["front","q","side","back","happy","shock","angry","sad","star","heart","sleep","wink","shades","sweat","monster","arms"];
export const ACCESSORIES=["none","crown","party","fedora","hardhat","hood","cat","shades","sweatband"];
export const SPEAKERS=["neha","pooja","ishita","kavya","shubh","rahul","mani"];
export const LANGS=["ml","manglish","en"];
export function error(message,status=400){return Object.assign(new Error(message),{status})}
export function object(body){if(!body||typeof body!=="object"||Array.isArray(body))throw error("Expected JSON object");return body}
export function str(v,max=2000){if(typeof v!=="string"||!v.trim()||v.length>max)throw error("Invalid text (maximum "+max+" characters)");return v.trim()}
const enumOf=(items)=>v=>{if(!items.includes(v))throw error("Unsupported value");return v};
const bool=v=>{if(typeof v!=="boolean")throw error("Expected boolean");return v};
const number=(min,max)=>v=>{if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max)throw error("Number out of range");return v};
export const date=v=>{if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))throw error("Expected ISO date/time");const [y,m,d]=v.slice(0,10).split("-").map(Number);const calendar=new Date(v.slice(0,10)+"T00:00:00Z");if(calendar.getUTCFullYear()!==y||calendar.getUTCMonth()+1!==m||calendar.getUTCDate()!==d)throw error("Invalid calendar date");return new Date(v).toISOString()};
const fields={lang:enumOf(LANGS),expression:enumOf(EXPR),accessory:enumOf(ACCESSORIES),background:enumOf(["white","transparent","black","green"]),bubble:bool,engine:enumOf(["auto","sarvam","browser"]),speaker:enumOf(SPEAKERS),hourly:bool,autoVoice:bool,llmEnabled:bool,llmWhere:enumOf(["server","browser"]),voiceLogEnabled:bool,mood:enumOf(MOODS),energy:number(0,100),joy:number(0,100),calm:number(0,100),focus:number(0,100),comfort:number(0,100),social:number(0,100),light:number(0,100),temp:number(0,50),wakePhrase:v=>str(v,50)};
function select(body,schema){const out={};for(const [k,v] of Object.entries(object(body))){if(!Object.hasOwn(schema,k))throw error("Unknown or read-only field: "+k);out[k]=schema[k](v)}return out}
export const prefsPatch=body=>select(body,fields);
export function itemPatch(name,body,create=false){
  if(!["tasks","reminders","events","notes"].includes(name))throw error("Collection is read-only",405);
  const schema={title:v=>str(v,500),done:bool};
  if(name==="reminders"||name==="events")schema.at=date;
  const out=select(body,schema);
  if(create&&(!out.title||(["reminders","events"].includes(name)&&!out.at)))throw error("Title and applicable date/time required");
  return out;
}
