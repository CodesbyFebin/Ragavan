import React, { useEffect, useId, useState } from "react";
type Mood = "happy"|"excited"|"love"|"sleepy"|"sad"|"angry"|"surprised"|"thinking"|"listening"|"speaking"|"calm";
function heartPath(cx:number,cy:number,s:number){
  return `M ${cx} ${cy+s*.9} C ${cx-s*1.4} ${cy} ${cx-s*.8} ${cy-s*1.1} ${cx} ${cy-s*.35} C ${cx+s*.8} ${cy-s*1.1} ${cx+s*1.4} ${cy} ${cx} ${cy+s*.9} Z`;
}
function starPath(cx:number,cy:number,r:number){
  let d="";
  for(let i=0;i<10;i++){
    const ang=-Math.PI/2 + i*Math.PI/5, rad=i%2===0?r:r*.45;
    d+=`${i===0?"M":"L"} ${(cx+rad*Math.cos(ang)).toFixed(1)} ${(cy+rad*Math.sin(ang)).toFixed(1)} `;
  }
  return d+"Z";
}
function dropPath(cx:number,cy:number,s:number){
  return `M ${cx} ${cy-s} C ${cx+s*.75} ${cy+s*.25} ${cx+s*.55} ${cy+s*.95} ${cx} ${cy+s*.95} C ${cx-s*.55} ${cy+s*.95} ${cx-s*.75} ${cy+s*.25} ${cx} ${cy-s} Z`;
}

/* ---- reference kitchen: portrait stage, counter along the bottom ~18% ---- */
export type Expression="front"|"q"|"side"|"back"|"happy"|"shock"|"angry"|"sad"|"star"|"heart"|"sleep"|"wink"|"shades"|"sweat"|"monster"|"arms";
export type BlobAccessory="none"|"crown"|"party"|"fedora"|"hardhat"|"hood"|"cat"|"shades"|"sweatband";
export type StageBg="white"|"checker"|"black"|"green";
export const EXPRESSIONS:{id:Expression;sheet:string;label:string}[]=[
  {id:"front",sheet:"front",label:"Idle"},{id:"q",sheet:"q",label:"Thinking"},
  {id:"side",sheet:"side",label:"Listening"},{id:"back",sheet:"back",label:"Away / Do Not Disturb"},
  {id:"happy",sheet:"happy",label:"Happy"},{id:"shock",sheet:"shock",label:"Shock"},
  {id:"angry",sheet:"angry",label:"Angry"},{id:"sad",sheet:"sad",label:"Sad"},
  {id:"star",sheet:"star",label:"Excited"},{id:"heart",sheet:"heart",label:"Love"},
  {id:"sleep",sheet:"sleep",label:"Sleep"},{id:"wink",sheet:"wink",label:"Wink"},
  {id:"shades",sheet:"shades",label:"Cool"},{id:"sweat",sheet:"sweat",label:"Workout / Tired"},
  {id:"monster",sheet:"monster",label:"Monster (Power Up)"},{id:"arms",sheet:"arms",label:"Arms"},
];
export const ACCESSORIES:{id:BlobAccessory;label:string}[]=[
  {id:"none",label:"None"},{id:"crown",label:"Crown"},{id:"party",label:"Party hat"},
  {id:"fedora",label:"Fedora"},{id:"hardhat",label:"Hard hat"},{id:"hood",label:"Hood"},
  {id:"cat",label:"Cat ears"},{id:"shades",label:"Shades"},{id:"sweatband",label:"Sweatband"},
];
export const MOOD_EXPR:Record<Mood,Expression>={
  happy:"happy",excited:"star",love:"heart",sleepy:"sleep",sad:"sad",angry:"angry",
  surprised:"shock",thinking:"q",listening:"side",speaking:"front",calm:"front",
};
export const EXPR_MOOD:Record<Expression,Mood>={
  front:"calm",q:"thinking",side:"listening",back:"calm",happy:"happy",shock:"surprised",
  angry:"angry",sad:"sad",star:"excited",heart:"love",sleep:"sleepy",wink:"happy",
  shades:"calm",sweat:"sleepy",monster:"excited",arms:"happy",
};
const MOOD_TEMPO:Record<Mood,number>={happy:2.4,excited:1.5,love:2.8,sleepy:4.4,sad:4,angry:1.8,
  surprised:1.9,thinking:3.4,listening:2.9,speaking:2.1,calm:3.2};
const BLOB_BODY="M200 94 C186 72 162 58 139 62 C113 66 97 85 85 113 C67 153 55 206 63 252 C69 288 93 305 131 307 L269 307 C307 305 331 288 337 252 C345 206 333 153 315 113 C303 85 287 66 261 62 C238 58 214 72 200 94 Z";

function BlobEye({cx,cy=168,r=26,pupil,blink,pupilR=11,droopy=false,tired=false}:{
  cx:number;cy?:number;r?:number;pupil:{x:number;y:number};blink?:boolean;pupilR?:number;droopy?:boolean;tired?:boolean;
}){
  if(blink) return <path d={`M ${cx-r+4} ${cy} Q ${cx} ${cy+13} ${cx+r-4} ${cy}`} fill="none" stroke="#102A43" strokeWidth="5.5" strokeLinecap="round"/>;
  const px=Math.max(-8,Math.min(8,pupil.x)), py=Math.max(-7,Math.min(7,pupil.y));
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#FFFFFF" stroke="#0D47A1" strokeWidth="2" strokeOpacity=".35"/>
      <circle cx={cx+px} cy={cy+py} r={pupilR} fill="#101418"/>
      <circle cx={cx+px-3.5} cy={cy+py-4} r={3.4} fill="#FFFFFF"/>
      <circle cx={cx+px+4} cy={cy+py+4.5} r={1.7} fill="#FFFFFF" opacity=".9"/>
      {droopy && <path d={`M ${cx-r} ${cy-6} Q ${cx} ${cy-r-8} ${cx+r} ${cy-6} L ${cx+r} ${cy-r-4} L ${cx-r} ${cy-r-4} Z`} fill="#29B6F6"/>}
      {tired && <path d={`M ${cx-r} ${cy-2} Q ${cx} ${cy-r-6} ${cx+r} ${cy-2} L ${cx+r} ${cy-r-2} L ${cx-r} ${cy-r-2} Z`} fill="#29B6F6"/>}
    </g>
  );
}

function BlobAccessoryLayer({accessory,behind=false}:{accessory:BlobAccessory;behind?:boolean}){
  if(behind){
    if(accessory!=="hood") return null;
    return (
      <g>
        <path d={BLOB_BODY} transform="translate(-27 -34) scale(1.135 1.13)" fill="#7E57C2" stroke="#4527A0" strokeWidth="3"/>
        <path d="M92 150 C104 84 150 48 200 48 C250 48 296 84 308 150" fill="none" stroke="#5E35B1" strokeWidth="10" strokeLinecap="round" opacity=".8"/>
      </g>
    );
  }
  switch(accessory){
    case "crown": return (
      <g strokeLinejoin="round">
        <polygon points="148,84 146,36 174,62 200,26 226,62 254,36 252,84" fill="#FFC107" stroke="#E65100" strokeWidth="3"/>
        <rect x="146" y="76" width="108" height="15" rx="4" fill="#FFD54F" stroke="#E65100" strokeWidth="3"/>
        <circle cx="146" cy="34" r="6" fill="#FFD54F" stroke="#E65100" strokeWidth="2.5"/>
        <circle cx="200" cy="24" r="7" fill="#FFD54F" stroke="#E65100" strokeWidth="2.5"/>
        <circle cx="254" cy="34" r="6" fill="#FFD54F" stroke="#E65100" strokeWidth="2.5"/>
        <circle cx="172" cy="83" r="6" fill="#E53935"/><circle cx="200" cy="83" r="7" fill="#E53935"/><circle cx="228" cy="83" r="6" fill="#E53935"/>
      </g>);
    case "party": return (
      <g strokeLinejoin="round">
        <polygon points="168,88 204,16 236,88" fill="#EC407A" stroke="#AD1457" strokeWidth="3"/>
        <path d="M182 58 Q204 48 222 58 M174 76 Q202 64 230 76" fill="none" stroke="#F8BBD0" strokeWidth="6"/>
        <ellipse cx="202" cy="89" rx="38" ry="8" fill="#F48FB1" stroke="#AD1457" strokeWidth="2.5"/>
        <circle cx="204" cy="14" r="12" fill="#FFC107" stroke="#E65100" strokeWidth="2.5"/>
        <circle cx="200" cy="10" r="3.5" fill="#FFE082"/>
      </g>);
    case "fedora": return (
      <g>
        <path d="M148 82 L157 40 Q200 27 243 40 L252 82 Z" fill="#37474F" stroke="#102027" strokeWidth="3" strokeLinejoin="round"/>
        <path d="M152 68 L248 68 L250 82 L150 82 Z" fill="#EC407A"/>
        <ellipse cx="200" cy="84" rx="114" ry="17" fill="#263238" stroke="#102027" strokeWidth="3"/>
        <ellipse cx="200" cy="80" rx="104" ry="12" fill="#37474F"/>
      </g>);
    case "hardhat": return (
      <g>
        <path d="M136 86 Q142 34 200 32 Q258 34 264 86 Z" fill="#FFC107" stroke="#E65100" strokeWidth="3"/>
        <rect x="188" y="28" width="24" height="54" rx="10" fill="#FFD54F" stroke="#E65100" strokeWidth="2.5"/>
        <path d="M150 70 Q158 44 182 38" fill="none" stroke="#FFF3E0" strokeWidth="7" strokeLinecap="round" opacity=".8"/>
        <ellipse cx="200" cy="88" rx="82" ry="13" fill="#FFB300" stroke="#E65100" strokeWidth="3"/>
      </g>);
    case "cat": return (
      <g strokeLinejoin="round">
        <polygon points="102,84 116,20 156,64" fill="#7E57C2" stroke="#4527A0" strokeWidth="3"/>
        <polygon points="298,84 284,20 244,64" fill="#7E57C2" stroke="#4527A0" strokeWidth="3"/>
        <polygon points="116,70 123,38 142,60" fill="#F48FB1"/>
        <polygon points="284,70 277,38 258,60" fill="#F48FB1"/>
      </g>);
    case "shades": return (
      <g>
        <path d="M116 152 L76 140 M284 152 L324 140" stroke="#101418" strokeWidth="7" strokeLinecap="round"/>
        <rect x="110" y="140" width="66" height="46" rx="21" fill="#101418"/>
        <rect x="224" y="140" width="66" height="46" rx="21" fill="#101418"/>
        <path d="M176 154 Q200 144 224 154" fill="none" stroke="#101418" strokeWidth="7"/>
        <path d="M124 152 L146 176 M238 152 L260 176" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" opacity=".35"/>
      </g>);
    case "sweatband": return (
      <g>
        <path d="M90 134 Q200 104 310 134 L305 162 Q200 132 95 162 Z" fill="#FFFFFF" stroke="#B0BEC5" strokeWidth="2.5"/>
        <path d="M93 146 Q200 117 307 146" fill="none" stroke="#EC407A" strokeWidth="7"/>
        <circle cx="308" cy="148" r="9" fill="#FFFFFF" stroke="#B0BEC5" strokeWidth="2.5"/>
        <path d="M314 154 L332 176 L318 182 L308 164 Z" fill="#FFFFFF" stroke="#B0BEC5" strokeWidth="2.5" strokeLinejoin="round"/>
        <path className="rag-drip" d={dropPath(336,196,9)} fill="#81D4FA"/>
      </g>);
    default: return null;
  }
}

export function BlobSVG({mood="calm",expression,accessory="none",pupil={x:0,y:0},blink=false,closedHappy=false,waving=false,uid,svgRef,tilt=0,powering=false,speaking=false,listening=false}:{
  mood?:Mood; expression?:Expression; accessory?:BlobAccessory; pupil?:{x:number;y:number};
  blink?:boolean; closedHappy?:boolean; waving?:boolean; uid:string;
  svgRef?:React.RefObject<SVGSVGElement|null>; tilt?:number;
  powering?:boolean; speaking?:boolean; listening?:boolean;
}){
  const expr:Expression=powering||closedHappy?"monster"
    :listening&&(!expression||expression==="front")?"side"
    :expression??MOOD_EXPR[mood];
  const label=EXPRESSIONS.find(e=>e.id===expr)?.label||expr;
  const arms=expr==="arms"||waving;
  const ink="#102A43";
  const smile=<path d="M182 208 Q200 222 218 208" fill="none" stroke={ink} strokeWidth="4.5" strokeLinecap="round"/>;
  const openSmile=(
    <g>
      <path d="M176 204 Q200 232 224 204 Q200 214 176 204 Z" fill="#7A1F2B" stroke={ink} strokeWidth="3" strokeLinejoin="round"/>
      <path d="M188 218 Q200 226 212 218 Q200 222 188 218 Z" fill="#FF8FA3"/>
    </g>);
  const flap=(
    <g className="rag-talk">
      <ellipse cx="200" cy="214" rx="17" ry="13" fill="#7A1F2B"/>
      <path d="M187 206 Q200 201 213 206 L210 212 Q200 208 190 212 Z" fill="#FFFFFF"/>
      <path d="M190 221 Q200 227 210 221 Q200 224 190 221 Z" fill="#FF8FA3"/>
    </g>);
  const happyArcs=(
    <g fill="none" stroke={ink} strokeWidth="6" strokeLinecap="round">
      <path d="M131 172 Q155 148 179 172"/><path d="M221 172 Q245 148 269 172"/>
    </g>);

  const face=()=>{
    if(speaking&&expr!=="back"&&["front","happy","arms","side"].includes(expr)){
      if(expr==="side") return (
        <g className="rag-eyes">
          <BlobEye cx={296} cy={166} r={28} pupil={pupil} blink={blink}/>
          <g transform="translate(102 2) scale(.82 1) translate(-200 0)">{flap}</g>
        </g>);
      return <g className="rag-eyes">{happyArcs}{flap}</g>;
    }
    switch(expr){
      case "back": return null;
      case "side": return (
        <g className="rag-eyes">
          <BlobEye cx={296} cy={166} r={28} pupil={pupil} blink={blink}/>
          <path d="M292 212 Q306 222 318 210" fill="none" stroke={ink} strokeWidth="4.5" strokeLinecap="round"/>
        </g>);
      case "q": return (
        <g>
          <g className="rag-eyes">
            <BlobEye cx={155} pupil={{x:8,y:-7}} blink={blink}/>
            <BlobEye cx={245} pupil={{x:8,y:-7}} blink={blink}/>
          </g>
          <circle cx="200" cy="214" r="7.5" fill="none" stroke={ink} strokeWidth="4"/>
          <text className="rag-float" x="306" y="112" fontFamily="'Baloo Chettan 2',sans-serif" fontWeight="800" fontSize="46" fill="#1565C0">?</text>
        </g>);
      case "happy": return <g className="rag-eyes">{happyArcs}{openSmile}</g>;
      case "shock": return (
        <g className="rag-eyes">
          <BlobEye cx={153} cy={164} r={31} pupil={pupil} pupilR={7}/>
          <BlobEye cx={247} cy={164} r={31} pupil={pupil} pupilR={7}/>
          <ellipse cx="200" cy="216" rx="10" ry="12" fill="#7A1F2B"/>
        </g>);
      case "angry": return (
        <g>
          <g className="rag-eyes">
            <BlobEye cx={155} cy={172} r={24} pupil={pupil}/>
            <BlobEye cx={245} cy={172} r={24} pupil={pupil}/>
          </g>
          <path d="M128 138 L182 156 M272 138 L218 156" stroke={ink} strokeWidth="9" strokeLinecap="round"/>
          <g>
            <rect x="170" y="204" width="60" height="20" rx="4" fill="#FFFFFF" stroke={ink} strokeWidth="4"/>
            <path d="M185 204 V224 M200 204 V224 M215 204 V224 M170 214 H230" stroke={ink} strokeWidth="3"/>
          </g>
        </g>);
      case "sad": return (
        <g>
          <ellipse cx="122" cy="204" rx="17" ry="10" fill="#F48FB1" opacity=".75"/>
          <ellipse cx="278" cy="204" rx="17" ry="10" fill="#F48FB1" opacity=".75"/>
          <g className="rag-eyes">
            <BlobEye cx={155} cy={172} r={25} pupil={{x:pupil.x*.5,y:6}} blink={blink} droopy/>
            <BlobEye cx={245} cy={172} r={25} pupil={{x:pupil.x*.5,y:6}} blink={blink} droopy/>
          </g>
          <path d="M132 140 Q155 130 178 142 M222 142 Q245 130 268 140" fill="none" stroke={ink} strokeWidth="5" strokeLinecap="round"/>
          <path d="M180 224 Q200 206 220 224" fill="none" stroke={ink} strokeWidth="5" strokeLinecap="round"/>
        </g>);
      case "star": return (
        <g className="rag-eyes">
          <path className="rag-pulse" d={starPath(155,166,27)} fill="#101418"/>
          <path className="rag-pulse" d={starPath(245,166,27)} fill="#101418"/>
          {openSmile}
        </g>);
      case "heart": return (
        <g className="rag-eyes">
          <path className="rag-pulse" d={heartPath(155,166,20)} fill="#E53935"/>
          <path className="rag-pulse" d={heartPath(245,166,20)} fill="#E53935"/>
          {smile}
        </g>);
      case "sleep": return (
        <g>
          <g fill="none" stroke={ink} strokeWidth="5.5" strokeLinecap="round">
            <path d="M133 168 Q155 182 177 168"/><path d="M223 168 Q245 182 267 168"/>
          </g>
          <circle cx="200" cy="216" r="6.5" fill="none" stroke={ink} strokeWidth="3.6"/>
          <g fontFamily="'Baloo Chettan 2',sans-serif" fontWeight="800" fill="#1565C0">
            <text className="rag-float" x="302" y="104" fontSize="40">Z</text>
            <text className="rag-float-2" x="332" y="76" fontSize="28" opacity=".75">z</text>
            <text className="rag-float-3" x="352" y="56" fontSize="20" opacity=".5">z</text>
          </g>
        </g>);
      case "wink": return (
        <g className="rag-eyes">
          <BlobEye cx={155} pupil={pupil} blink={blink}/>
          <path d="M222 168 Q245 184 268 168" fill="none" stroke={ink} strokeWidth="6" strokeLinecap="round"/>
          {smile}
        </g>);
      case "shades": return (
        <g>
          <BlobAccessoryLayer accessory="shades"/>
          {smile}
        </g>);
      case "sweat": return (
        <g>
          <g className="rag-eyes">
            <BlobEye cx={155} cy={176} r={23} pupil={{x:pupil.x*.5,y:5}} tired/>
            <BlobEye cx={245} cy={176} r={23} pupil={{x:pupil.x*.5,y:5}} tired/>
          </g>
          <path d="M182 222 Q191 214 200 222 Q209 230 218 220" fill="none" stroke={ink} strokeWidth="4.5" strokeLinecap="round"/>
          <BlobAccessoryLayer accessory="sweatband"/>
        </g>);
      default: return (
        <g className="rag-eyes">
          <BlobEye cx={155} pupil={pupil} blink={blink}/>
          <BlobEye cx={245} pupil={pupil} blink={blink}/>
          {smile}
        </g>);
    }
  };

  const monster=(
    <g>
      <ellipse cx="200" cy="214" rx="128" ry="27" fill="#6D1B2A"/>
      <path d="M68 216 L94 196 L120 216 L146 196 L172 216 L198 196 L224 216 L250 196 L276 216 L302 196 L332 216 C340 258 330 302 284 307 L116 307 C82 303 61 262 68 216 Z"
        fill={`url(#blob-${uid})`} stroke="#0D47A1" strokeWidth="3" strokeOpacity=".55" strokeLinejoin="round"/>
      <g fill="#FFFFFF" stroke="#B0BEC5" strokeWidth="1.6" strokeLinejoin="round">
        {[94,146,198,250,302].map(x=><polygon key={x} points={`${x-13},214 ${x},192 ${x+13},214`}/>)}
      </g>
      <g transform="rotate(-25 74 212)">
        <path d="M68 216 C60 152 84 85 139 63 C162 55 186 71 200 94 C214 71 238 55 261 63 C316 85 340 152 332 216 L306 196 L280 216 L254 196 L228 216 L202 196 L176 216 L150 196 L124 216 L98 196 Z"
          fill={`url(#blob-${uid})`} stroke="#0D47A1" strokeWidth="3" strokeOpacity=".55" strokeLinejoin="round"/>
        <ellipse cx="148" cy="112" rx="62" ry="30" fill="#FFFFFF" opacity=".32" transform="rotate(-18 148 112)"/>
        <g fill="#FFFFFF" stroke="#B0BEC5" strokeWidth="1.6" strokeLinejoin="round">
          {[98,150,202,254,306].map(x=><polygon key={x} points={`${x-13},212 ${x},234 ${x+13},212`}/>)}
        </g>
        <circle cx="148" cy="152" r="30" fill="#FFFFFF" stroke="#0D47A1" strokeWidth="2" strokeOpacity=".35"/>
        <circle cx={148+pupil.x*.6} cy={152+pupil.y*.6} r="12" fill="#101418"/>
        <circle cx={144+pupil.x*.6} cy={147+pupil.y*.6} r="3.6" fill="#FFFFFF"/>
        <circle cx="250" cy="144" r="26" fill="#FFFFFF" stroke="#0D47A1" strokeWidth="2" strokeOpacity=".35"/>
        <circle cx={250+pupil.x*.6} cy={144+pupil.y*.6} r="10.5" fill="#101418"/>
        <circle cx={246+pupil.x*.6} cy={139+pupil.y*.6} r="3.2" fill="#FFFFFF"/>
      </g>
    </g>
  );

  const showAccessory=accessory!=="none"
    &&!(expr==="shades"&&accessory==="shades")
    &&!(expr==="sweat"&&accessory==="sweatband")
    &&!(expr==="back"&&(accessory==="shades"||accessory==="sweatband"))
    &&!(expr==="monster"&&(accessory==="shades"||accessory==="sweatband"||accessory==="hood"||accessory==="cat"));

  return (
    <svg ref={svgRef} viewBox="0 0 400 360" xmlns="http://www.w3.org/2000/svg" role="img"
      aria-label={`Ragavan the blue blob, ${label}${accessory!=="none"?`, wearing ${accessory}`:""}`} id="ragavan-svg" className="blob">
      <defs>
        <linearGradient id={`blob-${uid}`} x1="0" y1="0" x2="0.32" y2="1">
          <stop offset="0%" stopColor="#81D4FA"/><stop offset="26%" stopColor="#4FC3F7"/>
          <stop offset="52%" stopColor="#29B6F6"/><stop offset="78%" stopColor="#1E88E5"/>
          <stop offset="100%" stopColor="#1565C0"/>
        </linearGradient>
        <radialGradient id={`blobhi-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity=".55"/>
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0"/>
        </radialGradient>
        <filter id={`blobshadow-${uid}`} x="-40%" y="-160%" width="180%" height="420%">
          <feGaussianBlur stdDeviation="6"/>
        </filter>
      </defs>
      <ellipse cx="200" cy="324" rx="118" ry="13" fill="#0D2A43" opacity=".22" filter={`url(#blobshadow-${uid})`}/>
      <g transform={`rotate(${tilt.toFixed(2)} 200 300)`}>
        <g className="rag-bob" style={{animationDuration:`${MOOD_TEMPO[mood]}s`}}>
          {arms&&expr!=="monster"&&expr!=="back"&&(
            <g fill={`url(#blob-${uid})`} stroke="#0D47A1" strokeWidth="3" strokeOpacity=".55">
              <g className="rag-arm-l"><rect x="14" y="188" width="66" height="31" rx="15.5" transform="rotate(-26 80 204)"/></g>
              <g className="rag-arm-r"><rect x="320" y="188" width="66" height="31" rx="15.5" transform="rotate(26 320 204)"/></g>
            </g>
          )}
          {showAccessory&&<BlobAccessoryLayer accessory={accessory} behind/>}
          {expr==="monster"?monster:(
            <g transform={expr==="side"?"translate(48 0) scale(.76 1)":""}>
              <path d={BLOB_BODY} fill={`url(#blob-${uid})`} stroke="#0D47A1" strokeWidth="3" strokeOpacity=".55" strokeLinejoin="round"/>
              <ellipse cx="146" cy="122" rx="78" ry="44" fill={`url(#blobhi-${uid})`} transform="rotate(-16 146 122)"/>
              <path d="M316 128 C330 172 330 226 314 266" fill="none" stroke="#0D47A1" strokeWidth="5" strokeLinecap="round" opacity=".22"/>
              {expr==="back"&&(
                <g>
                  <path d="M200 96 C194 160 194 236 200 302" fill="none" stroke="#0D47A1" strokeWidth="3.5" opacity=".28" strokeLinecap="round"/>
                  <ellipse cx="200" cy="286" rx="86" ry="16" fill="#0D47A1" opacity=".14"/>
                </g>
              )}
              {face()}
              {speaking&&expr!=="back"&&!["front","happy","arms","side"].includes(expr)&&flap}
            </g>
          )}
          {showAccessory&&accessory!=="hood"&&<BlobAccessoryLayer accessory={accessory}/>}
        </g>
      </g>
    </svg>
  );
}


export default function RagavanBlob({expression, accessory, speaking, listening, mood}: {expression:string;accessory:string;speaking:boolean;listening?:boolean;mood:string}) {
  const uid=useId().replace(/:/g,"");
  const [blink,setBlink]=useState(false);
  useEffect(()=>{let end: ReturnType<typeof setTimeout>; const tick=setInterval(()=>{setBlink(true);end=setTimeout(()=>setBlink(false),130)},4200);return()=>{clearInterval(tick);clearTimeout(end)}},[]);
  return <BlobSVG uid={uid} expression={expression as Expression} accessory={accessory as BlobAccessory} mood={mood as Mood} speaking={speaking} listening={listening} blink={blink}/>;
}
