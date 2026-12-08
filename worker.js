export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-SRV-KEY"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if ((url.pathname === "/" || url.pathname === "/test-ui") && request.method === "GET") {
      const html = `<!DOCTYPE html>
      <html><head><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>SRV Wireless Print</title></head>
      <body style="font-family:sans-serif;text-align:center;padding:40px 20px;">
        <h2>SRV Wireless Print Test</h2>
        <button onclick="sendTest('cloud')" style="width:100%;padding:18px;font-size:18px;background:#1B5E20;color:#fff;border:none;border-radius:8px;margin-bottom:16px;">
          ☁️ CLOUD TEST PRINT (Internet)
        </button>
        <button onclick="sendTest('local')" style="width:100%;padding:18px;font-size:18px;background:#0D47A1;color:#fff;border:none;border-radius:8px;">
          📶 HOTSPOT TEST PRINT (Local)
        </button>
        <p id="msg" style="margin-top:20px;font-weight:bold;font-size:16px;"></p>
        <script>
          async function sendTest(mode) {
            const msg = document.getElementById('msg');
            msg.innerText = "Sending...";
            const target = mode === 'cloud'
              ? '/send'
              : 'http://10.107.113.89:8765/print';
            try {
              const res = await fetch(target, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-SRV-KEY': 'SRV_KURAI_2026' },
                body: JSON.stringify({
                  printer: 'receipt',
                  text: '\\n   SHRI RAM VASTRALAYA\\n  WIRELESS ' + mode.toUpperCase() + ' TEST: OK!\\n\\n',
                  jobId: 'TEST_' + Date.now()
                })
              });
              const txt = await res.text();
              msg.innerText = res.ok ? "✅ Sent (" + mode + ")! Check printer." : "❌ Failed: " + txt;
            } catch (e) {
              msg.innerText = "❌ Error: " + e.message;
            }
          }
        </script>
      </body></html>`;
      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }

    const secret = request.headers.get("X-SRV-KEY");
    if (secret !== "SRV_KURAI_2026") {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }

    const cache = caches.default;
    const queueKey = new Request("https://srv-queue.internal/latest-job");

    if (url.pathname === "/send" && request.method === "POST") {
      const job = await request.json();
      job.timestamp = Date.now();
      const cacheResp = new Response(JSON.stringify(job), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=300"
        }
      });
      await cache.put(queueKey, cacheResp);
      return new Response(JSON.stringify({ ok: true, jobId: job.jobId }), {
        headers: { "Content-Type": "application/json", ...corsHeaders }
      });
    }

    if (url.pathname === "/fetch" && request.method === "GET") {
      const cached = await cache.match(queueKey);
      if (cached) {
        const job = await cached.json();
        await cache.delete(queueKey);
        return new Response(JSON.stringify({ jobs: [job] }), {
          headers: { "Content-Type": "application/json", ...corsHeaders }
        });
      }
      return new Response(JSON.stringify({ jobs: [] }), {
        headers: { "Content-Type": "application/json", ...corsHeaders }
      });
    }

    return new Response("Not Found", { status: 404, headers: corsHeaders });
  }
};
