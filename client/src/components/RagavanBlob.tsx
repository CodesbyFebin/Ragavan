import React from "react";

// Blue blob Ragavan — character only, transparent SVG, white stage behind him.
export default function RagavanBlob({ expression, accessory, speaking }: {
  expression: string; accessory: string; speaking: boolean;
}) {
  const eye = (cx: number, side: "l" | "r") => {
    if (expression === "star") return <polygon key={side} points={`${cx},128 ${cx + 7},146 ${cx + 26},146 ${cx + 11},158 ${cx + 16},177 ${cx},165 ${cx - 16},177 ${cx - 11},158 ${cx - 26},146 ${cx - 7},146`} fill="#F5B301" stroke="#B97E00" strokeWidth="3" strokeLinejoin="round" />;
    if (expression === "heart") return <path key={side} d={`M${cx} 172 C${cx - 30} 148 ${cx - 18} 122 ${cx} 136 C${cx + 18} 122 ${cx + 30} 148 ${cx} 172Z`} fill="#E63946" />;
    if (expression === "sleep" || (expression === "wink" && side === "r"))
      return <path key={side} d={`M${cx - 20} 152 Q${cx} 164 ${cx + 20} 152`} fill="none" stroke="#123" strokeWidth="7" strokeLinecap="round" />;
    if (expression === "shades" || accessory === "shades") return null;
    const look = expression === "side" ? 10 : 0;
    const r = expression === "shock" ? 17 : 13;
    return (
      <g key={side}>
        <ellipse cx={cx} cy="150" rx="24" ry="27" fill="#fff" />
        <circle cx={cx + look} cy="154" r={r} fill="#12303F" />
        <circle cx={cx + look + 5} cy="148" r="4.5" fill="#fff" />
      </g>
    );
  };
  const mouth = () => {
    if (speaking) return <ellipse cx="200" cy="212" rx="17" ry="13" fill="#5B2333"><animate attributeName="ry" values="6;15;8;14;6" dur="0.45s" repeatCount="indefinite" /></ellipse>;
    switch (expression) {
      case "happy": case "star": case "heart": case "arms":
        return <path d="M162 202 Q200 240 238 202 Q200 218 162 202Z" fill="#5B2333" />;
      case "shock": case "q": return <ellipse cx="200" cy="214" rx="14" ry="18" fill="#5B2333" />;
      case "angry": return <path d="M168 222 Q200 204 232 222" fill="none" stroke="#123" strokeWidth="7" strokeLinecap="round" />;
      case "sad": return <path d="M170 224 Q200 202 230 224" fill="none" stroke="#123" strokeWidth="7" strokeLinecap="round" />;
      case "sleep": return <ellipse cx="200" cy="212" rx="9" ry="7" fill="#5B2333" />;
      case "monster": return (
        <g><path d="M148 196 Q200 252 252 196 Q200 214 148 196Z" fill="#3D0C1E" />
        {[165, 190, 215].map(x => <polygon key={x} points={`${x},205 ${x + 11},205 ${x + 5},224`} fill="#fff" />)}
        {[178, 203].map(x => <polygon key={x} points={`${x},226 ${x + 11},226 ${x + 5},209`} fill="#fff" />)}</g>);
      default: return <path d="M172 206 Q200 226 228 206" fill="none" stroke="#123" strokeWidth="7" strokeLinecap="round" />;
    }
  };
  const accessoryEl = () => {
    switch (accessory) {
      case "crown": return <g><polygon points="150,78 168,34 192,66 206,28 224,66 246,36 254,80" fill="#F5B301" stroke="#B97E00" strokeWidth="4" strokeLinejoin="round" /><circle cx="206" cy="58" r="7" fill="#E63946" /></g>;
      case "party": return <g><polygon points="200,6 162,84 240,84" fill="#FF7A59" /><circle cx="200" cy="10" r="13" fill="#2EC4B6" /><path d="M178 54 L224 54" stroke="#fff" strokeWidth="8" /></g>;
      case "fedora": return <g><ellipse cx="200" cy="86" rx="104" ry="18" fill="#4A3728" /><path d="M146 86 Q150 34 200 34 Q250 34 254 86Z" fill="#5D4633" /><rect x="146" y="70" width="108" height="14" fill="#222" /></g>;
      case "hardhat": return <g><path d="M128 92 Q132 30 200 30 Q268 30 272 92Z" fill="#FFC300" /><rect x="112" y="88" width="176" height="16" rx="8" fill="#F5B301" /></g>;
      case "hood": return <path d="M104 150 Q96 40 200 36 Q304 40 296 150 Q282 74 200 70 Q118 74 104 150Z" fill="#0E4D64" />;
      case "cat": return <g fill="#12303F"><polygon points="122,86 112,30 162,58" /><polygon points="278,86 288,30 238,58" /></g>;
      case "sweatband": return <path d="M112 104 Q200 66 288 104 L288 128 Q200 92 112 128Z" fill="#E63946" />;
      default: return null;
    }
  };
  const back = expression === "back";
  return (
    <svg id="ragavan-svg" viewBox="0 0 400 400" className="blob" role="img" aria-label="Ragavan">
      <ellipse cx="200" cy="368" rx="112" ry="17" fill="#000" opacity="0.10" />
      {(expression === "arms" || expression === "monster") && (
        <g stroke="#1D7FB8" strokeWidth="30" strokeLinecap="round" fill="none">
          <path d="M96 240 Q44 206 40 150" /><path d="M304 240 Q356 206 360 150" />
        </g>
      )}
      <path d="M200 52 C292 52 326 138 322 226 C318 318 272 362 200 362 C128 362 82 318 78 226 C74 138 108 52 200 52Z" fill="#29A7E1" />
      <path d="M200 52 C292 52 326 138 322 226 C320 272 306 312 278 336 C306 250 292 118 214 56Z" fill="#1D7FB8" opacity="0.55" />
      <ellipse cx="200" cy="292" rx="72" ry="56" fill="#BFE9FA" />
      {!back && <>
        <ellipse cx="126" cy="198" rx="19" ry="12" fill="#FF9FB2" opacity="0.85" />
        <ellipse cx="274" cy="198" rx="19" ry="12" fill="#FF9FB2" opacity="0.85" />
        {eye(152, "l")}{eye(248, "r")}
        {(expression === "shades" || accessory === "shades") && (
          <g><rect x="112" y="126" width="74" height="44" rx="16" fill="#111" /><rect x="214" y="126" width="74" height="44" rx="16" fill="#111" /><rect x="182" y="140" width="36" height="9" fill="#111" /></g>
        )}
        {expression === "angry" && <g stroke="#123" strokeWidth="8" strokeLinecap="round"><path d="M128 112 L176 128" /><path d="M272 112 L224 128" /></g>}
        {mouth()}
      </>}
      {expression === "q" && <text x="308" y="96" fontSize="64" fontWeight="800" fill="#E4572E">?</text>}
      {expression === "sleep" && <text x="292" y="104" fontSize="42" fontWeight="800" fill="#0E4D64">Z z</text>}
      {expression === "sweat" && <g fill="#7ED6F7"><path d="M92 130 q14 24 0 34 q-14 -10 0 -34" /><path d="M308 118 q14 24 0 34 q-14 -10 0 -34" /></g>}
      {accessoryEl()}
    </svg>
  );
}
