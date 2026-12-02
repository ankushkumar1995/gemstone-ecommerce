import fs from "fs";
const key = process.env.GEMINI_API_KEY!;
const img = fs.readFileSync(process.env.TEMP + "/palmtest/palm2.jpg").toString("base64");
const task = `You are an expert Indian palmist. Facts: Ring finger longer than index. Head and life lines start joined. Heart line ends below the index finger. Head line has a gentle downward curve. Fate line rises from near the wrist.
Write every line (life, head, heart, fate, sun, marriage) one by one for THIS palm: "observation" (what is seen) and "meaning" (at least 120 words each), "timing" (age window or null), "strength". JSON only: {"lines":[{"key":str,"seen":bool,"observation":str,"meaning":str,"timing":str|null,"strength":str}]}`;
async function run(model: string, think?: number) {
  const t0 = Date.now();
  const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 70000);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", signal: ctrl.signal, headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ inline_data: { mime_type: "image/jpeg", data: img } }, { text: task }] }], generationConfig: { temperature: 0.6, responseMimeType: "application/json", maxOutputTokens: 6000, ...(think !== undefined ? { thinkingConfig: { thinkingBudget: think } } : {}) } }) });
    const j: any = await res.json();
    const text = j.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
    let words = 0; try { words = JSON.parse(text).lines.reduce((a: number, l: any) => a + String(l.meaning).split(/\s+/).length, 0); } catch {}
    if (!words) console.log("RAW", model, text.slice(0, 600)); console.log(`${model}${think !== undefined ? ` think=${think}` : ""}: ${res.status} ${Date.now() - t0}ms words=${words} out=${j.usageMetadata?.candidatesTokenCount ?? "-"} ${res.ok ? "" : JSON.stringify(j).slice(0, 120)}`);
  } catch (e) { console.log(model, "FAIL", String(e).slice(0, 80), Date.now() - t0); } finally { clearTimeout(tm); }
}
(async () => {
  await Promise.all([run("gemini-3.5-flash-lite"), run("gemini-3.1-flash-lite"), run("gemini-flash-lite-latest"), run("gemini-3.6-flash"), run("gemini-3.8-flash")]);
})();