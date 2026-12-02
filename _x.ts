import fs from "fs";
import { palmService } from "./src/modules/palm";
async function main() {
  const { connectMongoose } = await import("./src/core/db/mongoose");
  await connectMongoose();
  const { PalmUsageModel } = await import("./src/modules/palm/palm.model");
  const { PalmJobModel } = await import("./src/modules/palm/palm.job.model");
  const cid = "test-palm-job";
  for (const file of ["palm1.jpg", "palm2.jpg", "palm2.jpg"]) {
    await PalmUsageModel.deleteMany({ key: { $regex: cid } });
    const img = fs.readFileSync(process.env.TEMP + "/palmtest/" + file).toString("base64");
    const t0 = Date.now();
    const r = await palmService.start(cid, { image: img, hand: "right", dominant: "right", lang: "en" });
    if (!r.ok) { console.log("START ERR", r.error.message); continue; }
    console.log(`\n== ${file} started in ${Date.now() - t0} ms`);
    const work = r.value.work!();
    let last = "";
    for (;;) {
      await new Promise((res) => setTimeout(res, 1000));
      const g = await palmService.get(cid, r.value.job.id);
      if (!g.ok) { console.log("GET ERR", g.error.message); break; }
      const s = `${g.value.status} marks=${g.value.marks ? g.value.marks.lines.length : "-"} ready=${g.value.ready.join(",")}`;
      if (s !== last) { console.log(`  ${((Date.now() - t0) / 1000).toFixed(1)}s ${s}${g.value.error ? " " + g.value.error.message : ""}`); last = s; }
      if (["done", "failed", "rejected"].includes(g.value.status)) { if (g.value.status === "done") fs.writeFileSync(process.env.TEMP + "/palmtest/job-out.json", JSON.stringify(g.value, null, 1)); break; }
    }
    await work;
  }
  await PalmUsageModel.deleteMany({ key: { $regex: cid } });
  await PalmJobModel.deleteMany({ customerId: cid });
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });