const map={happy:"happy",excited:"star",love:"heart",sleepy:"sleep",sad:"sad",angry:"angry",surprised:"shock",thinking:"q",listening:"side",speaking:"front",calm:"front"};
export function computeMood(p){
 const {energy,comfort,social,light,temp,joy,calm,focus}=p;
 let mood,reason;
 if(energy<35||(light<25&&energy<48)){mood="sleepy";reason="Low energy or dim surroundings";}
 else if((temp>=33||temp<=16)&&comfort<42){mood="angry";reason="Temperature and low comfort";}
 else if(comfort<32||joy<35){mood="sad";reason="Low comfort or joy";}
 else if(energy>80&&social>55&&joy>70){mood="excited";reason="High energy, social activity and joy";}
 else if(comfort>78&&social>68){mood="love";reason="High comfort and company";}
 else if(social>68&&energy>52){mood="speaking";reason="High social activity";}
 else if(social>60&&energy<=52){mood="listening";reason="Company and low energy";}
 else if(focus>80||(social<28&&energy<72)){mood="thinking";reason="High focus or quiet surroundings";}
 else if(calm>75){mood="calm";reason="High calm";}
 else if(energy>62){mood="happy";reason="Healthy energy";}
 else{mood="calm";reason="No strong mood triggers";}
 return {mood,expression:map[mood],reason};
}
