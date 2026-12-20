// Explicit short recordings, no persistent microphone stream and no autoplay.
export const AUDIO_LIMIT=4*1024*1024;
export function canRecord(){return !!(navigator.mediaDevices?.getUserMedia&&window.MediaRecorder)}
export async function recordSpeech(signal:AbortSignal,onStop:(audio:Blob)=>void,onError:(error:Error)=>void){
 const stream=await navigator.mediaDevices.getUserMedia({audio:true});
 const release=()=>stream.getTracks().forEach(t=>t.stop());
 if(signal.aborted){release();throw new Error("Recording cancelled")}
 try{
  const mime=["audio/webm;codecs=opus","audio/mp4","audio/ogg;codecs=opus","audio/webm"].find(m=>MediaRecorder.isTypeSupported(m));
  const recorder=new MediaRecorder(stream,mime?{mimeType:mime,audioBitsPerSecond:64000}:undefined);
  let timer:ReturnType<typeof setTimeout>,size=0;const parts:Blob[]=[];
  const cleanup=()=>{clearTimeout(timer);release();signal.removeEventListener("abort",abort)};
  const stop=()=>{if(recorder.state!=="inactive")recorder.stop()};
  const abort=()=>{stop();cleanup()};
  recorder.ondataavailable=e=>{if(signal.aborted)return;size+=e.data.size;if(size>AUDIO_LIMIT){cleanup();stop();return}parts.push(e.data)};
  recorder.onstop=()=>{cleanup();if(signal.aborted)return;if(!size||size>AUDIO_LIMIT){onError(new Error("Recording empty or too large"));return}onStop(new Blob(parts,{type:recorder.mimeType||parts[0]?.type}))};
  recorder.onerror=()=>{cleanup();onError(new Error("Microphone recording failed"))};
  signal.addEventListener("abort",abort,{once:true});
  recorder.start(250);timer=setTimeout(stop,25000);
  return stop;
 }catch(e){release();throw e}
}
