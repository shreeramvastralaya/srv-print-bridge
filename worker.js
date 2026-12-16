export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-SRV-KEY",
    };

    // 1. Browser / WebView CORS Preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // 2. Browser Wireless Print Test UI (/ ya /test-ui par GET request)
    if (request.method === "GET" && (path === "/" || path === "/test-ui")) {
      const html = `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SRV Wireless Print</title></head>
<body style="font-family:sans-serif;text-align:center;padding:32px;background:#f8fafc;">
<h2>SRV Wireless Print Test</h2>
<button onclick="sendTest('cloud')" style="width:100%;padding:16px;font-size:16px;background:#16a34a;color:#fff;border:none;border-radius:8px;margin-bottom:14px;">☁️ CLOUD TEST PRINT (Internet)</button>
<button onclick="sendTest('local')" style="width:100%;padding:16px;font-size:16px;background:#2563eb;color:#fff;border:none;border-radius:8px;">📶 HOTSPOT TEST PRINT (Local)</button>
<p id="msg" style="margin-top:20px;font-weight:bold;font-size:16px;"></p>
<script>
async function sendTest(mode) {
  const msg = document.getElementById('msg');
  msg.innerText = "Sending...";
  const target = mode === 'cloud' ? '/push' : 'http://10.107.113.89:8765/print/receipt';
  try {
    const res = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SRV-KEY': 'SRV_KURAI_2026' },
      body: JSON.stringify({
        printer: 'receipt',
        text: '\\n  SHRI RAM VASTRALAYA\\n  WIRELESS ' + mode.toUpperCase() + ' TEST OK\\n\\n',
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

    // 3. Security Key Check (SRV_KURAI_2026)
    const key = request.headers.get("X-SRV-KEY");
    if (key !== "SRV_KURAI_2026") {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const cache = caches.default;
    const queueKey = new Request("https://srv-bridge.internal/srv-master-queue-v18");
    const MAX_AGE_MS = 120000; // 2 minute baad purane job apne aap expire honge

    // 4. POS, Inventory App ya Test UI se Naya Print Job Queue mein Dalna
    if (
      request.method === "POST" &&
      (path === "/push" ||
        path === "/send" ||
        path === "/print" ||
        path === "/print/receipt" ||
        path === "/print/label" ||
        path === "/")
    ) {
      let incomingJob;
      try {
        incomingJob = await request.json();
      } catch (e) {
        return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const now = Date.now();

      if (!incomingJob.printer) {
        incomingJob.printer = path === "/print/label" ? "label" : "receipt";
      }
      if (!incomingJob.jobId) {
        incomingJob.jobId = "JOB_" + now + "_" + Math.floor(Math.random() * 1000);
      }
      incomingJob.queuedAt = now;
      incomingJob.timestamp = now;

      let queue = [];
      const cached = await cache.match(queueKey);
      if (cached) {
        try {
          const parsed = await cached.json();
          if (Array.isArray(parsed)) {
            queue = parsed.filter((j) => now - (j.queuedAt || 0) < MAX_AGE_MS);
          }
        } catch (e) {
          queue = [];
        }
      }

      queue = queue.filter((j) => j.jobId !== incomingJob.jobId);
      queue.push(incomingJob);

      if (queue.length > 10) {
        queue = queue.slice(-10);
      }

      await cache.put(
        queueKey,
        new Response(JSON.stringify(queue), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "max-age=120",
          },
        })
      );

      return new Response(
        JSON.stringify({
          result: "QUEUED",
          status: "OK",
          jobId: incomingJob.jobId,
          printer: incomingJob.printer,
          pending: queue.length,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 5. OTG Phone ke SRV Print Bridge v1.8 ko Jobs Dena
    if (
      request.method === "GET" &&
      (path === "/fetch" || path === "/poll" || path === "/jobs")
    ) {
      const cached = await cache.match(queueKey);
      if (!cached) {
        return new Response(JSON.stringify({ jobs: [] }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const now = Date.now();
      let jobs = [];
      try {
        const parsed = await cached.json();
        if (Array.isArray(parsed)) {
          jobs = parsed.filter((j) => now - (j.queuedAt || 0) < MAX_AGE_MS);
        }
      } catch (e) {
        jobs = [];
      }

      await cache.delete(queueKey);

      return new Response(JSON.stringify({ jobs }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 6. Manual Queue Clear Endpoint (/clear)
    if (path === "/clear") {
      await cache.delete(queueKey);
      return new Response(JSON.stringify({ status: "CLEARED", jobs: [] }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 7. Health & Status Check
    return new Response(
      JSON.stringify({
        status: "ONLINE",
        service: "SRV-Bridge-Relay-v1.8-Final",
        timestamp: Date.now(),
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  },
};
