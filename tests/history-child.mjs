import { openHistory } from "../src/history/snapshot-history.mjs";
import { snap,file } from "./delta-fixtures.mjs";
const [parent,at,phase,mode]=process.argv.slice(2);
const h=await openHistory(parent,{maxSnapshots:2});
await h.save(snap([file("private-fixture.bin","f",4096)],{at:Number(at)}),{onPhase:p=>{
  if(p!==phase)return;
  if(mode==="crash")process.exit(86);
  if(mode==="hold"){
    process.send("locked");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,3500);
  }
}});
