// Marrow Point Power & Light's assistant: boots the shared browser runtime (../runtime)
// on this folder, so this page loads its own manifest and network. The page has no site
// actions; the assistant answers from its published rules. Liquid calls the same network
// as a partner.
const GREETING = "Hi. I can explain our winter shut-off protection, payment plans and how to reach us.";

async function start() {
  const status = document.querySelector("#assistant-status");
  const siteBase = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("../runtime/index.js");
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("../runtime/sandbox-worker.js", siteBase).href,
    });
    const e = booted.engine;
    const needsKey = !e.mockLLM && (!e.byokKey || e.byokKey === "demo");
    status.textContent = needsKey
      ? "The assistant needs your AI provider key. Add it in AI model settings below. It stays in this browser."
      : "Assistant connected.";
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first && !needsKey) first.textContent = GREETING;
  } catch (error) {
    status.textContent = "The assistant could not load. Everything below is on the page too.";
    console.error("Assistant startup failed", error);
  }
}

start();
