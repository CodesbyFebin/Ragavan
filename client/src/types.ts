export type Lang = "ml" | "manglish" | "en";
export interface Prefs {
  lang: Lang; expression: string; accessory: string; background: string;
  bubble: boolean; engine: "auto" | "sarvam" | "browser"; speaker: string;
  hourly: boolean; mood: string; energy: number; joy: number; calm: number; focus: number;
  wakePhrase: string; haLights: boolean; haFan: boolean; haMusic: boolean;
}
export interface Msg { id: string; role: "user" | "ragavan" | "system"; text: string; intent?: string; at: string }
export interface Item { id: string; title: string; done?: boolean; at?: string; createdAt?: string }
export const EXPRESSIONS = ["front","happy","star","heart","wink","shades","q","shock","angry","sad","sleep","sweat","side","back","arms","monster"];
export const ACCESSORIES = ["none","crown","party","fedora","hardhat","hood","cat","shades","sweatband"];
export const SPEAKERS = ["neha","pooja","ishita","kavya","shubh","rahul","mani"];
export const SPEAKER_LABELS: Record<string,string> = {
  neha: "Neha — female", pooja: "Pooja — female", ishita: "Ishita — female", kavya: "Kavya — female",
  shubh: "Shubh — male (Malayalam pick)", rahul: "Rahul — male", mani: "Mani — male (calm)"
};
export const WAKE_VARIANTS = ["rakavooo","rakavu","raghavan","രാകവൂ","രാഘവൻ","രാഘവാ"];
