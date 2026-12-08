#!/usr/bin/env node
/**
 * QSystem Architecture Enforcement Script
 *
 * Enforces:
 * 1. Zero circular dependencies across API, Web, Worker, and Shared Packages.
 * 2. Backend Modular Monolith boundaries:
 *    - Every business module exposes a public `index.ts`.
 *    - Cross-module imports must target the module's public `index.ts` (no deep imports).
 * 3. Frontend Feature-based boundaries:
 *    - `apps/web/src/shared/` cannot import from `features/` or `app/`.
 *    - Every feature in `apps/web/src/features/*` exposes a public `index.ts`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '../..');

const BACKEND_SHARED_KERNELS = new Set(['common', 'config', 'prisma', 'infrastructure']);

function walkTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === 'node_modules' ||
      entry.name === 'dist' ||
      entry.name === '.next' ||
      entry.name === 'coverage'
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTsFiles(full, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function rel(p) {
  return path.relative(WORKSPACE_ROOT, p).replace(/\\/g, '/');
}

function parseImportSpecifiers(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  // Strip single-line and multi-line comments so commented imports are ignored.
  const stripped = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const specs = [];
  const re = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(stripped)) !== null) {
    specs.push(m[1]);
  }
  return specs;
}

function resolveLocalImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

function buildGraphAndFindCycles(files) {
  const adj = new Map();
  for (const f of files) {
    const deps = [];
    for (const spec of parseImportSpecifiers(f)) {
      const target = resolveLocalImport(f, spec);
      if (target) deps.push({ spec, target });
    }
    adj.set(f, deps);
  }

  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  const stack = [];
  const cycles = [];
  const seenCycleKeys = new Set();

  function dfs(u) {
    state.set(u, 1);
    stack.push(u);
    for (const { target: v } of adj.get(u) || []) {
      const st = state.get(v) || 0;
      if (st === 1) {
        const idx = stack.indexOf(v);
        const cycle = stack.slice(idx).concat(v).map(rel);
        const key = [...cycle].slice(0, -1).sort().join('|');
        if (!seenCycleKeys.has(key)) {
          seenCycleKeys.add(key);
          cycles.push(cycle);
        }
      } else if (st === 0) {
        dfs(v);
      }
    }
    stack.pop();
    state.set(u, 2);
  }

  for (const f of files) {
    if ((state.get(f) || 0) === 0) dfs(f);
  }

  return { adj, cycles };
}

function apiModuleOf(apiSrcDir, filePath) {
  const r = path.relative(apiSrcDir, filePath).replace(/\\/g, '/');
  const parts = r.split('/');
  if (parts[0] === 'modules' && parts.length > 1) return `modules/${parts[1]}`;
  if (parts.length > 1) return parts[0];
  return 'root';
}

const errors = [];

// 1. Circular dependency check across all source roots
const sourceRoots = [
  'apps/api/src',
  'apps/web/src',
  'apps/worker/src',
  'apps/sso-api/src',
  'apps/sso-web/src',
  'packages/contracts/src',
  'packages/domain-events/src',
  'packages/sso-client/src',
];

const graphs = new Map();
for (const rootRel of sourceRoots) {
  const dir = path.join(WORKSPACE_ROOT, rootRel);
  const files = walkTsFiles(dir);
  const result = buildGraphAndFindCycles(files);
  graphs.set(rootRel, { dir, files, ...result });
  for (const cycle of result.cycles) {
    errors.push(`[CYCLE] (${rootRel}) ${cycle.join(' -> ')}`);
  }
}

// 2. Backend Modular Monolith boundary checks
const apiGraph = graphs.get('apps/api/src');
if (apiGraph) {
  const apiSrcDir = apiGraph.dir;
  const businessModules = new Set();
  for (const entry of fs.readdirSync(apiSrcDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (BACKEND_SHARED_KERNELS.has(entry.name)) continue;
    if (entry.name === 'modules') {
      const modDir = path.join(apiSrcDir, 'modules');
      for (const sub of fs.readdirSync(modDir, { withFileTypes: true })) {
        if (sub.isDirectory()) businessModules.add(`modules/${sub.name}`);
      }
    } else {
      businessModules.add(entry.name);
    }
  }

  for (const mod of [...businessModules].sort()) {
    const idxPath = path.join(apiSrcDir, mod, 'index.ts');
    if (!fs.existsSync(idxPath)) {
      errors.push(`[BACKEND_ENTRY] Missing public entry point: apps/api/src/${mod}/index.ts`);
    }
  }

  for (const [fromFile, deps] of apiGraph.adj.entries()) {
    const fromMod = apiModuleOf(apiSrcDir, fromFile);
    for (const { spec, target } of deps) {
      const toMod = apiModuleOf(apiSrcDir, target);
      if (fromMod === toMod) continue;
      if (toMod === 'root' || BACKEND_SHARED_KERNELS.has(toMod)) continue;
      const expectedEntry = path.join(apiSrcDir, toMod, 'index.ts');
      if (path.resolve(target) !== path.resolve(expectedEntry)) {
        errors.push(
          `[BACKEND_BOUNDARY] ${rel(fromFile)} (${fromMod}) deep-imports "${spec}" -> ${rel(target)}. Import from ${toMod}/index.ts instead.`,
        );
      }
    }
  }
}

// 3. Frontend Feature-based boundary checks
const webGraph = graphs.get('apps/web/src');
if (webGraph) {
  const webSrcDir = webGraph.dir;
  const featuresDir = path.join(webSrcDir, 'features');
  if (fs.existsSync(featuresDir)) {
    for (const entry of fs.readdirSync(featuresDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const idxPath = path.join(featuresDir, entry.name, 'index.ts');
      if (!fs.existsSync(idxPath)) {
        errors.push(`[FRONTEND_ENTRY] Missing feature entry point: apps/web/src/features/${entry.name}/index.ts`);
      }
    }
  }

  for (const [fromFile, deps] of webGraph.adj.entries()) {
    const fromRel = path.relative(webSrcDir, fromFile).replace(/\\/g, '/');
    if (fromRel.startsWith('shared/')) {
      for (const { spec, target } of deps) {
        const toRel = path.relative(webSrcDir, target).replace(/\\/g, '/');
        if (toRel.startsWith('features/') || toRel.startsWith('app/')) {
          errors.push(
            `[FRONTEND_BOUNDARY] shared/ cannot depend on ${toRel.split('/')[0]}/: ${rel(fromFile)} imports "${spec}"`,
          );
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`Architecture check FAILED with ${errors.length} violation(s):\n`);
  for (const err of errors.slice(0, 60)) {
    console.error(`  ✗ ${err}`);
  }
  if (errors.length > 60) {
    console.error(`  ... and ${errors.length - 60} more violation(s).`);
  }
  process.exit(1);
}

console.log('Architecture check PASSED: 0 cycles, 0 backend boundary violations, 0 frontend boundary violations.');
