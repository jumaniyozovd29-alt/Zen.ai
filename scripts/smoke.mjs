const base = process.env.SMOKE_BASE_URL || 'http://localhost:3000';
const paths = ['/health','/api/config','/api/status','/','/auth.html','/app.html'];
let failed = false;
for (const path of paths) {
  try {
    const r = await fetch(base + path);
    const ok = r.ok;
    console.log(`${ok ? 'OK' : 'FAIL'} ${r.status} ${path}`);
    if (!ok) failed = true;
    if (path === '/api/status' && ok) {
      const body = await r.json();
      if (typeof body.ready !== 'boolean' || !body.modules || !Array.isArray(body.missing)) {
        console.error('FAIL /api/status invalid response shape');
        failed = true;
      }
    }
  } catch (e) {
    console.error('FAIL', path, e.message);
    failed = true;
  }
}
if (failed) process.exit(1);
