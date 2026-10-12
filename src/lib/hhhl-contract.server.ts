let lots:Map<string,number>|null=null;
let loadedAt=0;
/** Fyers symbol master CSV field 3 is market lot and field 9 is trading symbol. No guessed lot sizes. */
export async function hhhlLot(symbol:string):Promise<number|null>{
 if(!lots||Date.now()-loadedAt>86400000){
  const response=await fetch('https://public.fyers.in/sym_details/NSE_FO.csv');if(!response.ok)return null;
  const text=await response.text(),map=new Map<string,number>();
  for(const line of text.split('\n')){const fields=line.trim().split(',');const name=fields[9],lot=Number(fields[3]);if(name&&Number.isInteger(lot)&&lot>0)map.set(name,lot);}
  lots=map;loadedAt=Date.now();
 }
 return lots.get(symbol)??null;
}
