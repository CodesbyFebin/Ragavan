export type Lang="ml"|"manglish"|"en";
export interface Prefs {
 lang:Lang;expression:string;accessory:string;background:string;bubble:boolean;
 engine:"auto"|"sarvam"|"browser";speaker:string;hourly:boolean;autoVoice:boolean;llmEnabled:boolean;llmWhere:"server"|"browser";voiceLogEnabled:boolean;
 mood:string;energy:number;joy:number;calm:number;focus:number;comfort:number;social:number;light:number;temp:number;
 wakePhrase:string;haLights:boolean;haFan:boolean;haMusic:boolean;
}
export interface Msg {id:string;role:"user"|"ragavan"|"system";text:string;intent?:string;at:string}
export interface Item {id:string;title:string;done?:boolean;at?:string;createdAt?:string;fired?:boolean}
export interface MoodEntry {id:string;mood:string;expression:string;reason:string;at:string}
export interface Log {id:string;heard:string;intent:string;at:string}
export interface Capabilities {sarvamConfigured:boolean;sttConfigured?:boolean;pushSupported?:boolean;llm?:{provider:string;model:string}|null;haConfigured:boolean;haEntities:Record<string,boolean>;llmConfigured:boolean;speakers:string[];timezone:string}
export const EXPRESSIONS=["front","happy","star","heart","wink","shades","q","shock","angry","sad","sleep","sweat","side","back","arms","monster"];
export const ACCESSORIES=["none","crown","party","fedora","hardhat","hood","cat","shades","sweatband"];
export const SPEAKERS=["neha","pooja","ishita","kavya","shubh","rahul","mani"];
export const SPEAKER_LABELS:Record<string,string>={neha:"Neha — female",pooja:"Pooja — female",ishita:"Ishita — female",kavya:"Kavya — female",shubh:"Shubh — male (Malayalam pick)",rahul:"Rahul — male",mani:"Mani — male (calm)"};
export const WAKE_VARIANTS=["rakavooo","rakavoo","rakavo","raghavoo","raghavan","രാകവൂ","രാഘവോ","രാഘവൻ","രാഘവാ"];
