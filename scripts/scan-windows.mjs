// Explicit single-folder, metadata-only CLI. No implicit root, persistence or deletion.
import { collectWindows, summarizeWindows, NativeScanError } from "../src/native/windows-collector.mjs";
const args=process.argv.slice(2);
if(args.length!==1){console.error('Usage: npm run scan:windows -- "C:\\path\\to\\folder"');process.exitCode=2;}
else{
  const c=new AbortController();process.once("SIGINT",()=>c.abort());
  try{const r=await collectWindows(args[0],{signal:c.signal});console.log(JSON.stringify(summarizeWindows(r),null,2));if(r.snapshot.status!=="complete")process.exitCode=3;}
  catch(e){console.error(e instanceof NativeScanError?e.message:"Windows metadata scan failed");process.exitCode=2;}
}
