/**
 * Diagnostic worker: loads each module from index.js one by one
 * to identify which one crashes workerd.
 * Test: wrangler dev --config wrangler-diag.toml
 */

const results = {};
const errors = {};

async function tryLoad(name, loader) {
  try {
    const mod = await loader();
    results[name] = 'OK';
    return mod;
  } catch (e) {
    errors[name] = e?.message || String(e);
    return null;
  }
}

let loaded = false;
let loadResult = null;

async function loadAll(env) {
  if (loaded) return loadResult;
  loaded = true;

  // Bootstrap env (same as main worker)
  if (!process.env.MONGO_URI && env) {
    for (const [k, v] of Object.entries(env || {})) {
      if (typeof v === 'string' && !process.env[k]) process.env[k] = v;
    }
    process.env.NO_HTTPS_AGENT = '1';
  }

  // Cold-load index.js FIRST (just like the main worker.js does in loadDeps())
  const indexMod = (await tryLoad('index.js (cold)', () => import('./index.js'))) || {};
  const dbMod = (await tryLoad('utils/db', () => import('./utils/db.js'))) || {};

  // Now test waitForConnection (the actual MongoDB Atlas TCP connect)
  const waitForConnection = dbMod?.default?.waitForConnection || dbMod?.waitForConnection;
  if (waitForConnection) {
    await tryLoad('waitForConnection()', async () => {
      await waitForConnection();
      return 'connected';
    });
  } else {
    errors['waitForConnection'] = 'not found in db module exports';
  }

  // Now test calling main() — the actual dispatch
  const indexExports = indexMod?.default || indexMod;
  const main = indexExports?.main;
  const runWithContext = dbMod?.default?.runWithContext || dbMod?.runWithContext;

  if (main && runWithContext) {
    await tryLoad('main(admin.getSystemConfig)', async () => {
      const ctx = { openId: null, uid: null, appId: 'ios-app', unionId: '' };
      const result = await runWithContext(ctx, () => main({ type: 'admin.getSystemConfig' }, {}));
      return result;
    });
  } else {
    errors['main'] = `main=${typeof main}, runWithContext=${typeof runWithContext}`;
  }

  loadResult = { results, errors };
  return loadResult;
}

export default {
  async fetch(request, env) {
    let envBootstrapped = false;
    try {
      // Set env manually for diag
      if (!process.env.MONGO_URI) {
        if (env?.MONGO_URI) {
          process.env.MONGO_URI = env.MONGO_URI;
        } else {
          process.env.MONGO_URI = 'mongodb+srv://endzone_admin:BumbLolo781024==@cluster0.59etjxu.mongodb.net/?appName=Cluster0';
        }
        process.env.MONGODB_DB_NAME = env?.MONGODB_DB_NAME || 'endzone';
        process.env.NO_HTTPS_AGENT = '1';
        envBootstrapped = true;
      }

      const result = await loadAll(env);
      return new Response(JSON.stringify({ envBootstrapped, ...result }, null, 2), {
        headers: { 'Content-Type': 'application/json' }
      });
    } catch (e) {
      return new Response(JSON.stringify({ fatalError: e?.message, stack: e?.stack }, null, 2), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }
};
