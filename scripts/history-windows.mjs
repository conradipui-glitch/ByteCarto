// Explicit opt-in local capture. No default filesystem scope or raw inventory output.
import { openHistory, assertHistoryScope, HistoryError } from "../src/history/snapshot-history.mjs";
import { collectWindows, NativeScanError, checkScope } from "../src/native/windows-collector.mjs";
import { compareSnapshots } from "../src/core/delta.ts";
const [action,parent,root,...extra]=process.argv.slice(2);
const usage='Usage: npm run history:windows -- list "<existing app-data folder>" | capture "<existing app-data folder>" "<explicit NTFS folder>"';
try{
  if(extra.length||!parent||!(action==="list"&&!root||action==="capture"&&root)){console.error(usage);process.exitCode=2;}
  else if(action==="list"){const h=await openHistory(parent);console.log(JSON.stringify(await h.list(),null,2));}
  else{
    checkScope(root);await assertHistoryScope(parent,root);
    const h=await openHistory(parent);await h.assertScope(root);
    const c=new AbortController();process.once("SIGINT",()=>c.abort());
    const r=await collectWindows(root,{signal:c.signal});
    const old=await h.baselineFor(r.snapshot);
    const d=old.baseline?compareSnapshots(old.baseline.snapshot,r.snapshot):null;
    const saved=await h.save(r.snapshot,{rootPath:root,provenance:r.provenance});
    console.log(JSON.stringify({schema:"bytecarto.history-capture/1",saved,
      comparison:d?{comparable:d.comparable,reason:d.reason,delta:d.delta,counts:d.counts,changeSum:d.changeSum}:{comparable:false,reason:old.reason},
      historyIssues:old.issues??[]},null,2));
    if(r.snapshot.status!=="complete")process.exitCode=3;
  }
}catch(e){console.error(e instanceof HistoryError||e instanceof NativeScanError?e.message:"History operation failed");process.exitCode=2;}
