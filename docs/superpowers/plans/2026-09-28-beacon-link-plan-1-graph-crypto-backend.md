# Beacon Link Plan 1: Dependency Graph, Packet Crypto, Backend

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Phases 0 to 2 of Beacon Link: a generated dependency graph for impact checks, a signed and sealed BLE packet format shared by TypeScript and Python, and the backend endpoints that turn a relayed packet into a real alert through `fuse()`.

**Architecture:** `scripts/dep_graph.py` numbers every module and writes edge pairs, an adjacency list and a package matrix. The packet format lives in `frontend/mobile/src/beacon/` (copied verbatim into web-user) and is mirrored in `user_backend/services/beacon.py`; a committed test-vector file proves the two agree. `user_backend/routes/beacon.py` decrypts, runs the pure `check_beacon_packet`, then goes `fuse()` → `handle_trigger` → `resolve("confirmed")`, with Liaison and Review agents skipped for beacon alerts.

**Tech Stack:** Python 3.14, FastAPI, psycopg 3, Redis, PyNaCl, pytest. TypeScript, tweetnacl, @noble/hashes, node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-09-28-beacon-link-design.md`

All paths below are relative to the repo root `idh-proj/voice/`. On Windows use `.venv/Scripts/python`.

## Global Constraints

- No LLM call anywhere in the beacon path. Beacon alerts skip the Liaison and Review agents.
- `fuse()` is the only thing that fires an alert. It is not modified in this plan.
- All SQL lives in `user_backend/repo.py`.
- Dispatch only to contacts with `is_verified = true`.
- Do not add code comments or docstrings to new code (user preference). Keep existing ones untouched.
- No em dashes or middots in docs or UI strings (user preference).
- Do not `git commit` unless the user asks.
- Tests run against the real dev databases with unique data. Never truncate tables.
- Packet limits: header 24 bytes, total packet ≤ 512 bytes, default ttl 6, max age 1800 s, max future skew 300 s.
- Relay rate limit: 10 accepted packets per device per minute.
- Test keys in `fixtures/beacon_vectors.json` are test-only and labelled so.

## Review Focus

1. Many online relays upload the same packet at nearly the same moment: exactly one alert and one delivery row; the rest get `duplicate: true`. Test in Task 8 (`test_concurrent_duplicate_uploads_make_one_alert`).
2. A packet whose `lat`/`lng` are strings, NaN or out of range: the alert is still created, with no location. Tests in Task 5 (`test_payload_location_rejects_bad_values`) and Task 8 (`test_bad_location_still_alerts`).
3. A relay sends a precise GPS position in `relay_path`: it is stored rounded to 2 decimals; more than 16 hops is rejected with 422. Test in Task 8 (`test_relay_path_is_coarsened_and_capped`).
4. The sender's phone clock runs a few minutes fast: up to 300 s in the future is accepted, beyond that `expired`. Test in Task 5 (`test_clock_skew_window`).
5. `BEACON_PRIVATE_KEY` missing or not a 32-byte key: beacon endpoints return 503 and nothing else in the app is affected. Test in Task 8 (`test_beacon_endpoints_503_without_key`).

---

### Task 0: Baseline environment and test run

**Files:** none changed.

- [ ] **Step 1: Start the data stores**

Run from `idh-proj/voice`: `docker compose up -d --wait`
Expected: four containers healthy (pg-user :5442, pg-admin :5443, redis-user :6389, redis-admin :6390). If Docker Hub pulls fail, read `PROGRESS.md` → Orchestration Log about the local Redis image and stop to ask the user.

- [ ] **Step 2: Python environment**

Run: `python -m venv .venv` then `.venv/Scripts/python -m pip install -r requirements.txt`
Expected: installs without errors.

- [ ] **Step 3: Seed and verify**

Run: `.venv/Scripts/python -m user_backend.db.seed`, `.venv/Scripts/python -m admin_backend.db.seed`, `.venv/Scripts/python scripts/verify_stores.py`
Expected: `verify_stores.py` reports 12/12.

- [ ] **Step 4: Baseline Python tests**

Run: `.venv/Scripts/python -m pytest -q -m "not live" -p no:cacheprovider`
Expected: record the pass/fail/skip counts in your task notes. Agent integration tests that need a backend on :8030 may skip or fail; note which. Every later task compares against this baseline, not against zero.

- [ ] **Step 5: Baseline mobile tests**

Run in `frontend/mobile`: `npm install`, `npm test`, `npm run typecheck`
Expected: record counts (PROGRESS.md last reported 56 tests, `tsc` clean).

---

### Task 1: Dependency graph (Phase 0)

**Files:**
- Create: `scripts/dep_graph.py`
- Create: `docs/contract-edges.txt`
- Create: `docs/dependency-graph.md` (generated)
- Create: `tests/tools/__init__.py` (empty)
- Test: `tests/tools/test_dep_graph.py`

**Interfaces:**
- Produces: `python scripts/dep_graph.py` (writes `docs/dependency-graph.md`) and `python scripts/dep_graph.py --impact <id|path>` (prints dependents and test commands). Functions: `collect_nodes(root) -> list[str]`, `python_imports(root, rel) -> set[str]`, `ts_imports(root, rel, app_src) -> set[str]`, `read_contract_edges(path) -> list[tuple[str, str, str, str]]`, `build_graph(root) -> (nodes, edges: dict[(u, v, tag), note], warnings)`, `impact(edge_keys, target) -> list[int]`, `package_of(path) -> str`, `tests_for(path) -> list[str]`, `render_markdown(nodes, edges) -> str`.

- [ ] **Step 1: Write the failing tests**

`tests/tools/test_dep_graph.py`:

```python
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("dep_graph", ROOT / "scripts" / "dep_graph.py")
dep_graph = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dep_graph)


def write(root: Path, rel: str, text: str = "") -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_python_absolute_relative_and_submodule_imports(tmp_path):
    write(tmp_path, "pkg/__init__.py")
    write(tmp_path, "pkg/a.py", "from pkg import b\nfrom . import c\nimport pkg.d\nimport os\n")
    for name in ("b", "c", "d"):
        write(tmp_path, f"pkg/{name}.py")
    assert dep_graph.python_imports(tmp_path, "pkg/a.py") == {"pkg/b.py", "pkg/c.py", "pkg/d.py"}


def test_python_parent_relative_import(tmp_path):
    write(tmp_path, "pkg/__init__.py")
    write(tmp_path, "pkg/sub/__init__.py")
    write(tmp_path, "pkg/sub/x.py", "from ..shared import helper\n")
    write(tmp_path, "pkg/shared.py", "def helper(): pass\n")
    assert dep_graph.python_imports(tmp_path, "pkg/sub/x.py") == {"pkg/shared.py"}


def test_ts_relative_alias_index_and_platform_files(tmp_path):
    write(tmp_path, "app/src/a.ts",
          "import { x } from './b';\nimport y from '@/c/d';\nexport * from './e';\n"
          "const f = import('./f');\nimport {\n  g,\n} from './g';\nimport 'react';\nimport z from 'react';\n")
    write(tmp_path, "app/src/b.tsx")
    write(tmp_path, "app/src/c/d.ts")
    write(tmp_path, "app/src/e/index.ts")
    write(tmp_path, "app/src/f.web.ts")
    write(tmp_path, "app/src/g.ts")
    assert dep_graph.ts_imports(tmp_path, "app/src/a.ts", "app/src") == {
        "app/src/b.tsx", "app/src/c/d.ts", "app/src/e/index.ts", "app/src/f.web.ts", "app/src/g.ts",
    }


def test_impact_walks_reverse_edges_breadth_first():
    edges = {(2, 1, "I"), (3, 2, "I"), (4, 1, "R"), (5, 6, "I"), (3, 4, "I")}
    assert dep_graph.impact(edges, 1) == [2, 4, 3]
    assert dep_graph.impact(edges, 5) == []


def test_package_of():
    assert dep_graph.package_of("user_backend/services/fusion_engine.py") == "user_backend/services"
    assert dep_graph.package_of("user_backend/repo.py") == "user_backend"
    assert dep_graph.package_of("frontend/mobile/src/api/client.ts") == "mobile/api"
    assert dep_graph.package_of("frontend/mobile/src/TabShell.tsx") == "mobile"
    assert dep_graph.package_of("frontend/web-user/src/app/(dashboard)/page.tsx") == "web-user/app"
    assert dep_graph.package_of("fixtures/fusion_engine_cases.json") == "fixtures"


def test_contract_edges_file(tmp_path):
    write(tmp_path, "edges.txt", "# header\n\na.py b.py R /api/x call\nc.py d.py Q\n")
    assert dep_graph.read_contract_edges(tmp_path / "edges.txt") == [
        ("a.py", "b.py", "R", "/api/x call"), ("c.py", "d.py", "Q", ""),
    ]


def test_contract_edges_rejects_unknown_tag(tmp_path):
    write(tmp_path, "edges.txt", "a.py b.py Z\n")
    try:
        dep_graph.read_contract_edges(tmp_path / "edges.txt")
    except ValueError as exc:
        assert "bad contract edge" in str(exc)
    else:
        raise AssertionError("expected ValueError")


def test_real_repo_graph_has_known_edge():
    nodes, edges, _warnings = dep_graph.build_graph(ROOT)
    index = {path: i for i, path in enumerate(nodes, 1)}
    detection = index["user_backend/routes/detection.py"]
    fusion = index["user_backend/services/fusion_engine.py"]
    assert (detection, fusion, "I") in edges
    assert detection in dep_graph.impact(edges.keys(), fusion)


def test_tests_for_maps_paths():
    assert "tests/detection" in dep_graph.tests_for("user_backend/services/alert_trigger.py")
    assert dep_graph.tests_for("frontend/mobile/src/api/client.ts") == ["frontend/mobile: npm test && npm run typecheck"]
```

- [ ] **Step 2: Run them to verify they fail**

Run: `.venv/Scripts/python -m pytest tests/tools -q`
Expected: FAIL, `scripts/dep_graph.py` does not exist.

- [ ] **Step 3: Write `scripts/dep_graph.py`**

```python
import argparse
import ast
import re
import sys
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY_ROOTS = ("user_backend", "admin_backend", "agents", "mcp_server", "scripts")
TS_APPS = ("frontend/mobile/src", "frontend/web-user/src", "frontend/web-admin/src")
TS_EXTS = (".ts", ".tsx")
TS_SUFFIXES = ("", ".ts", ".tsx", ".web.ts", ".web.tsx", ".native.ts", ".native.tsx", "/index.ts", "/index.tsx")
TS_IMPORT = re.compile(
    r"""(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)"""
)
CONTRACT_TAGS = {"R", "Q", "K", "P", "F"}
CONTRACT_FILE = ROOT / "docs" / "contract-edges.txt"
OUT_FILE = ROOT / "docs" / "dependency-graph.md"
TEST_MAP = (
    ("user_backend/services/beacon.py", "tests/beacon"),
    ("user_backend/routes/beacon.py", "tests/beacon"),
    ("user_backend/services/", "tests/detection"),
    ("user_backend/routes/detection.py", "tests/detection"),
    ("user_backend/routes/dispatch.py", "tests/detection"),
    ("user_backend/", "tests/user_backend"),
    ("admin_backend/", "tests/admin_backend"),
    ("agents/", "tests/agents"),
    ("mcp_server/", "tests/mcp_server"),
    ("scripts/dep_graph.py", "tests/tools"),
    ("fixtures/fusion_engine_cases.json", "tests/detection"),
    ("fixtures/routing_engine_cases.json", "tests/admin_backend"),
    ("fixtures/beacon_vectors.json", "tests/beacon"),
    ("frontend/mobile/", "frontend/mobile: npm test && npm run typecheck"),
    ("frontend/web-user/", "frontend/web-user: npm run build"),
    ("frontend/web-admin/", "frontend/web-admin: npm run build"),
)


def collect_nodes(root: Path) -> list[str]:
    nodes = set()
    for top in PY_ROOTS:
        base = root / top
        if base.is_dir():
            nodes.update(p.relative_to(root).as_posix() for p in base.rglob("*.py"))
    for src in TS_APPS:
        base = root / src
        if not base.is_dir():
            continue
        for p in base.rglob("*"):
            if (p.suffix in TS_EXTS and p.is_file() and not p.name.endswith(".d.ts")
                    and ".test." not in p.name and "node_modules" not in p.parts):
                nodes.add(p.relative_to(root).as_posix())
    fixtures = root / "fixtures"
    if fixtures.is_dir():
        nodes.update(p.relative_to(root).as_posix() for p in fixtures.glob("*.json"))
    return sorted(nodes)


def python_module_file(root: Path, module: str) -> str | None:
    if not module:
        return None
    base = root.joinpath(*module.split("."))
    for candidate in (base.parent / f"{base.name}.py", base / "__init__.py"):
        if candidate.is_file():
            return candidate.relative_to(root).as_posix()
    return None


def python_imports(root: Path, rel: str) -> set[str]:
    path = root / rel
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    package_parts = rel.split("/")[:-1]
    found = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            targets = [python_module_file(root, alias.name) for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                parts = package_parts[: len(package_parts) - (node.level - 1)]
                base = ".".join(parts + ([node.module] if node.module else []))
            else:
                base = node.module or ""
            targets = []
            for alias in node.names:
                sub = python_module_file(root, f"{base}.{alias.name}" if base else alias.name)
                targets.append(sub or python_module_file(root, base))
        else:
            continue
        found.update(t for t in targets if t and t != rel)
    return found


def ts_resolve(root: Path, rel: str, spec: str, app_src: str | None) -> str | None:
    if spec.startswith("."):
        base = (root / rel).parent / spec
    elif spec.startswith("@/") and app_src:
        base = root / app_src / spec[2:]
    else:
        return None
    for suffix in TS_SUFFIXES:
        candidate = Path(str(base) + suffix)
        if candidate.is_file() and candidate.suffix in TS_EXTS:
            return candidate.resolve().relative_to(root.resolve()).as_posix()
    return None


def ts_imports(root: Path, rel: str, app_src: str | None) -> set[str]:
    text = (root / rel).read_text(encoding="utf-8")
    found = set()
    for match in TS_IMPORT.finditer(text):
        spec = next(group for group in match.groups() if group)
        target = ts_resolve(root, rel, spec, app_src)
        if target and target != rel:
            found.add(target)
    return found


def read_contract_edges(path: Path) -> list[tuple[str, str, str, str]]:
    if not path.is_file():
        return []
    edges = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split(None, 3)
        if len(parts) < 3 or parts[2] not in CONTRACT_TAGS:
            raise ValueError(f"bad contract edge line: {raw!r}")
        edges.append((parts[0], parts[1], parts[2], parts[3] if len(parts) == 4 else ""))
    return edges


def app_src_for(rel: str) -> str | None:
    return next((src for src in TS_APPS if rel.startswith(src + "/")), None)


def build_graph(root: Path, contract_file: Path | None = None):
    nodes = collect_nodes(root)
    index = {path: i for i, path in enumerate(nodes, 1)}
    edges: dict[tuple[int, int, str], str] = {}
    for path in nodes:
        if path.endswith(".py"):
            deps = python_imports(root, path)
        elif path.endswith(TS_EXTS):
            deps = ts_imports(root, path, app_src_for(path))
        else:
            deps = set()
        for dep in deps:
            if dep in index:
                edges[(index[path], index[dep], "I")] = ""
    warnings = []
    for u, v, tag, note in read_contract_edges(contract_file or root / "docs" / "contract-edges.txt"):
        if u in index and v in index:
            edges[(index[u], index[v], tag)] = note
        else:
            warnings.append(f"contract edge skipped, unknown node: {u} -> {v}")
    return nodes, edges, warnings


def impact(edge_keys, target: int) -> list[int]:
    reverse: dict[int, set[int]] = {}
    for u, v, _tag in edge_keys:
        reverse.setdefault(v, set()).add(u)
    seen, queue, order = {target}, deque([target]), []
    while queue:
        for dependent in sorted(reverse.get(queue.popleft(), ())):
            if dependent not in seen:
                seen.add(dependent)
                order.append(dependent)
                queue.append(dependent)
    return order


def package_of(path: str) -> str:
    parts = path.split("/")
    if parts[0] == "frontend":
        rest = parts[3:] if len(parts) > 3 and parts[2] == "src" else parts[2:]
        return f"{parts[1]}/{rest[0]}" if len(rest) > 1 else parts[1]
    if parts[0] == "fixtures":
        return "fixtures"
    return f"{parts[0]}/{parts[1]}" if len(parts) > 2 else parts[0]


def tests_for(path: str) -> list[str]:
    return sorted({test for prefix, test in TEST_MAP if path.startswith(prefix)})


def render_markdown(nodes: list[str], edges: dict) -> str:
    lines = [
        "# Dependency Graph", "",
        "Generated by `python scripts/dep_graph.py`. Edit `docs/contract-edges.txt` for edges that are not imports.", "",
        "Edge `u v TAG` means u depends on v. Tags: I import, R REST call, Q queue, K Redis key, P packet format, F fixture file.", "",
        "Before changing a node: `python scripts/dep_graph.py --impact <id or path>`.", "",
        "## Nodes", "", "| id | module |", "|---|---|",
    ]
    lines += [f"| {i} | `{path}` |" for i, path in enumerate(nodes, 1)]
    lines += ["", "## Edge list", "", "```"]
    for (u, v, tag), note in sorted(edges.items()):
        lines.append(f"{u} {v} {tag}" + (f"  {note}" if note else ""))
    lines += ["```", "", "## Adjacency list", "", "```"]
    adjacency: dict[int, set[int]] = {}
    for u, v, _tag in edges:
        adjacency.setdefault(u, set()).add(v)
    lines += [f"{u}: " + " ".join(str(v) for v in sorted(adjacency[u])) for u in sorted(adjacency)]
    packages = sorted({package_of(path) for path in nodes})
    pindex = {name: i for i, name in enumerate(packages, 1)}
    matrix = [[0] * len(packages) for _ in packages]
    for u, v, _tag in edges:
        a, b = pindex[package_of(nodes[u - 1])], pindex[package_of(nodes[v - 1])]
        if a != b:
            matrix[a - 1][b - 1] = 1
    width = len(f"P{len(packages)}")
    lines += ["```", "", "## Packages", "", "| id | package |", "|---|---|"]
    lines += [f"| P{i} | `{name}` |" for name, i in pindex.items()]
    lines += ["", "## Package adjacency matrix", "", "Row depends on column.", "", "```"]
    lines.append(" " * (width + 1) + " ".join(f"P{j}".rjust(width) for j in range(1, len(packages) + 1)))
    for i, row in enumerate(matrix, 1):
        lines.append(f"P{i}".rjust(width) + " " + " ".join(str(x).rjust(width) for x in row))
    lines += ["```", "", "## Package diagram", "", "```mermaid", "graph LR"]
    lines += [f'  P{i}["{name}"]' for name, i in pindex.items()]
    for i, row in enumerate(matrix, 1):
        lines += [f"  P{i} --> P{j}" for j, x in enumerate(row, 1) if x]
    lines += ["```", ""]
    return "\n".join(lines)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Module dependency graph and impact check")
    parser.add_argument("--impact", help="node id or repo-relative path")
    args = parser.parse_args(argv)
    nodes, edges, warnings = build_graph(ROOT, CONTRACT_FILE)
    for warning in warnings:
        print(f"warning: {warning}", file=sys.stderr)
    if args.impact:
        index = {path: i for i, path in enumerate(nodes, 1)}
        target = int(args.impact) if args.impact.isdigit() else index.get(args.impact.replace("\\", "/"))
        if not target or target > len(nodes):
            print(f"unknown node: {args.impact}", file=sys.stderr)
            return 1
        dependents = impact(edges.keys(), target)
        print(f"{target} {nodes[target - 1]} is used by {len(dependents)} module(s):")
        for node in dependents:
            print(f"  {node} {nodes[node - 1]}")
        tests = sorted({t for node in [target, *dependents] for t in tests_for(nodes[node - 1])})
        print("tests to run:")
        for test in tests:
            print(f"  {test}")
        return 0
    OUT_FILE.write_text(render_markdown(nodes, edges), encoding="utf-8")
    print(f"wrote {OUT_FILE.relative_to(ROOT).as_posix()}: {len(nodes)} nodes, {len(edges)} edges")
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

- [ ] **Step 4: Write `docs/contract-edges.txt`**

```
# u_path v_path TAG note   (u depends on v; R REST, Q queue, K Redis key, P packet format, F fixture)
frontend/mobile/src/api/client.ts user_backend/routes/auth.py R /api/auth/*
frontend/mobile/src/api/client.ts user_backend/routes/contacts.py R /api/contacts
frontend/mobile/src/api/client.ts user_backend/routes/config.py R /api/config/*
frontend/mobile/src/api/client.ts user_backend/routes/status.py R /api/status
frontend/mobile/src/api/client.ts user_backend/routes/alerts.py R /api/alerts
frontend/mobile/src/api/client.ts user_backend/routes/detection.py R /api/detection/*
frontend/mobile/src/api/client.ts user_backend/routes/dispatch.py R /api/alerts/{id}/resolve, /api/test-alert
frontend/mobile/src/api/client.ts agents/server.py R /agents/onboarding/chat
frontend/web-user/src/api.ts user_backend/routes/auth.py R /api/auth/*
frontend/web-user/src/api.ts user_backend/routes/contacts.py R /api/contacts
frontend/web-user/src/api.ts user_backend/routes/config.py R /api/config/*
frontend/web-user/src/api.ts user_backend/routes/alerts.py R /api/alerts
frontend/web-user/src/api.ts user_backend/routes/status.py R /api/status
frontend/web-admin/src/api.ts admin_backend/routes/alerts.py R /admin/alerts
frontend/web-admin/src/api.ts admin_backend/routes/auth.py R /admin/auth/*
admin_backend/services/alert_queue_consumer.py user_backend/services/alert_queue_producer.py Q stream fields, CONTRACTS section 5
agents/backend_client.py user_backend/routes/internal.py R /api/internal/*
agents/backend_client.py user_backend/routes/dispatch.py R /api/alerts/{id}/dispatch
mcp_server/backend_client.py user_backend/routes/alerts.py R /api/alerts
mcp_server/backend_client.py user_backend/routes/contacts.py R /api/contacts
user_backend/routes/status.py user_backend/services/alert_trigger.py K ss:pending_alert, ss:active_alert
fixtures/fusion_engine_cases.json user_backend/services/fusion_engine.py F fixture cases encode fuse() behaviour
fixtures/routing_engine_cases.json admin_backend/services/routing_engine.py F fixture cases encode route() behaviour
```

- [ ] **Step 5: Run the tests and the generator**

Run: `.venv/Scripts/python -m pytest tests/tools -q`
Expected: PASS (9 tests).
Run: `.venv/Scripts/python scripts/dep_graph.py`
Expected: `wrote docs/dependency-graph.md: N nodes, M edges` and no `warning:` lines. If a warning names a file that does not exist, fix the path in `docs/contract-edges.txt` to the real file (check with Glob) and re-run.
Run: `.venv/Scripts/python scripts/dep_graph.py --impact user_backend/services/alert_trigger.py`
Expected: a dependents list including `user_backend/routes/detection.py` and `user_backend/routes/status.py`, and tests including `tests/detection` and `tests/user_backend`.

---

### Task 2: TypeScript packet format

**Files:**
- Create: `frontend/mobile/src/beacon/packet.ts`
- Test: `frontend/mobile/src/beacon/packet.test.ts`

**Interfaces:**
- Produces: `BEACON_VERSION = 1`, `HEADER_BYTES = 24`, `MAX_PACKET_BYTES = 512`, `DEFAULT_TTL = 6`, `MAX_AGE_SECONDS = 1800`, `type PacketType = 'sos' | 'cancel'`, `interface PacketHeader { version: number; type: PacketType; msgId: Uint8Array; createdAt: number; ttl: number; hopCount: number }`, `class PacketError`, `encodePacket(header, ciphertext): Uint8Array`, `decodePacket(bytes): { header: PacketHeader; ciphertext: Uint8Array }`, `toHex(bytes): string`, `toBase64(bytes): string`, `fromBase64(text): Uint8Array`.

- [ ] **Step 1: Write the failing tests**

`frontend/mobile/src/beacon/packet.test.ts`:

```ts
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_TTL, HEADER_BYTES, MAX_PACKET_BYTES, PacketError, decodePacket, encodePacket, fromBase64, toBase64, toHex,
  type PacketHeader,
} from './packet';

const header: PacketHeader = {
  version: 1, type: 'sos', msgId: new Uint8Array(16).fill(7), createdAt: 1790000000, ttl: DEFAULT_TTL, hopCount: 2,
};

describe('beacon packet', () => {
  it('round-trips the header and ciphertext', () => {
    const ciphertext = new Uint8Array([1, 2, 3, 4, 5]);
    const bytes = encodePacket(header, ciphertext);
    assert.equal(bytes.length, HEADER_BYTES + 5);
    const decoded = decodePacket(bytes);
    assert.deepEqual(decoded.header, header);
    assert.deepEqual(decoded.ciphertext, ciphertext);
  });

  it('lays out fields big-endian at fixed offsets', () => {
    const bytes = encodePacket({ ...header, type: 'cancel' }, new Uint8Array([9]));
    assert.equal(bytes[0], 1);
    assert.equal(bytes[1], 2);
    assert.equal(toHex(bytes.slice(18, 22)), '6ab13b80');
    assert.equal(bytes[22], 6);
    assert.equal(bytes[23], 2);
  });

  it('rejects packets over the size cap', () => {
    assert.throws(() => encodePacket(header, new Uint8Array(MAX_PACKET_BYTES)), PacketError);
  });

  it('rejects a bad msg_id length', () => {
    assert.throws(() => encodePacket({ ...header, msgId: new Uint8Array(8) }, new Uint8Array([1])), PacketError);
  });

  it('rejects truncated, unknown version and unknown type', () => {
    assert.throws(() => decodePacket(new Uint8Array(HEADER_BYTES)), PacketError);
    const bytes = encodePacket(header, new Uint8Array([1]));
    const badVersion = bytes.slice();
    badVersion[0] = 9;
    assert.throws(() => decodePacket(badVersion), PacketError);
    const badType = bytes.slice();
    badType[1] = 7;
    assert.throws(() => decodePacket(badType), PacketError);
  });

  it('base64 and hex helpers are exact', () => {
    const bytes = new Uint8Array([0, 1, 254, 255, 128]);
    assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
    assert.equal(toBase64(bytes), 'AAH+/4A=');
    assert.equal(toHex(bytes), '0001feff80');
  });
});
```

`1790000000` is `0x6AB13B80`.

- [ ] **Step 2: Run to verify it fails**

Run in `frontend/mobile`: `npx tsx --test src/beacon/packet.test.ts`
Expected: FAIL, cannot find module `./packet`.

- [ ] **Step 3: Write `frontend/mobile/src/beacon/packet.ts`**

```ts
export const BEACON_VERSION = 1;
export const HEADER_BYTES = 24;
export const MAX_PACKET_BYTES = 512;
export const DEFAULT_TTL = 6;
export const MAX_AGE_SECONDS = 1800;

export type PacketType = 'sos' | 'cancel';

export interface PacketHeader {
  version: number;
  type: PacketType;
  msgId: Uint8Array;
  createdAt: number;
  ttl: number;
  hopCount: number;
}

const TYPE_CODE: Record<PacketType, number> = { sos: 1, cancel: 2 };
const CODE_TYPE: Record<number, PacketType> = { 1: 'sos', 2: 'cancel' };

export class PacketError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PacketError';
  }
}

export function encodePacket(header: PacketHeader, ciphertext: Uint8Array): Uint8Array {
  if (header.msgId.length !== 16) throw new PacketError('msg_id must be 16 bytes');
  const total = HEADER_BYTES + ciphertext.length;
  if (total > MAX_PACKET_BYTES) throw new PacketError(`packet is ${total} bytes, max ${MAX_PACKET_BYTES}`);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out[0] = header.version;
  out[1] = TYPE_CODE[header.type];
  out.set(header.msgId, 2);
  view.setUint32(18, header.createdAt >>> 0, false);
  out[22] = header.ttl;
  out[23] = header.hopCount;
  out.set(ciphertext, HEADER_BYTES);
  return out;
}

export function decodePacket(bytes: Uint8Array): { header: PacketHeader; ciphertext: Uint8Array } {
  if (bytes.length <= HEADER_BYTES) throw new PacketError('truncated packet');
  if (bytes.length > MAX_PACKET_BYTES) throw new PacketError('packet too large');
  if (bytes[0] !== BEACON_VERSION) throw new PacketError(`unsupported version ${bytes[0]}`);
  const type = CODE_TYPE[bytes[1]];
  if (!type) throw new PacketError(`unknown packet type ${bytes[1]}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    header: {
      version: bytes[0],
      type,
      msgId: bytes.slice(2, 18),
      createdAt: view.getUint32(18, false),
      ttl: bytes[22],
      hopCount: bytes[23],
    },
    ciphertext: bytes.slice(HEADER_BYTES),
  };
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx tsx --test src/beacon/packet.test.ts`
Expected: PASS (6 tests).

---

### Task 3: TypeScript crypto, test vectors, web-user copy

**Files:**
- Modify: `frontend/mobile/package.json` (deps + `gen:beacon-vectors` script)
- Create: `frontend/mobile/src/beacon/crypto.ts`
- Create: `frontend/mobile/src/beacon/testVectors.ts` (pure builder, inside `src/` so `tsc` checks it)
- Create: `frontend/mobile/scripts/gen-beacon-vectors.ts` (writes the file)
- Create: `fixtures/beacon_vectors.json` (generated)
- Create: `frontend/web-user/src/beacon/packet.ts`, `frontend/web-user/src/beacon/crypto.ts` (verbatim copies)
- Modify: `frontend/web-user/package.json` (deps)
- Test: `frontend/mobile/src/beacon/crypto.test.ts`, `frontend/mobile/src/beacon/copies.test.ts`, `frontend/mobile/src/beacon/vectors.test.ts`

**Interfaces:**
- Consumes: Task 2 `packet.ts`.
- Produces: `SIGNATURE_BYTES = 64`, `interface DeviceKey { deviceId: string; publicKey: Uint8Array; secretKey: Uint8Array }`, `interface BeaconPayload` (keys `v,t,mid,ca,dev,uid,aid,r?,lat,lng,acc,fix,bat,test`), `sealedBoxNonce(ephemeralPublic, recipientPublic): Uint8Array`, `sealTo(recipientPublic, message, ephemeral?): Uint8Array`, `openSealed(recipient: nacl.BoxKeyPair, sealed): Uint8Array | null`, `deviceKeyFromSeed(deviceId, seed32): DeviceKey`, `generateDeviceKey(deviceId): DeviceKey`, `interface BuildInput`, `buildPacket(input): { packet: Uint8Array; msgId: Uint8Array; payload: BeaconPayload }`, `splitPlaintext(plaintext): { body: Uint8Array; signature: Uint8Array }`.

- [ ] **Step 1: Install the libraries**

Run in `frontend/mobile`: `npx expo install tweetnacl @noble/hashes`
Run in `frontend/web-user`: `npm install tweetnacl @noble/hashes`
Expected: both installed. Check the installed `@noble/hashes` major version in `node_modules/@noble/hashes/package.json`. For 2.x the import is `@noble/hashes/blake2.js`; for 1.x it is `@noble/hashes/blake2b`. Use whichever matches in Step 3.

- [ ] **Step 2: Write the failing tests**

`frontend/mobile/src/beacon/crypto.test.ts`:

```ts
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import nacl from 'tweetnacl';
import { buildPacket, deviceKeyFromSeed, openSealed, sealTo, sealedBoxNonce, splitPlaintext } from './crypto';
import { MAX_PACKET_BYTES, decodePacket, toHex } from './packet';

const seed = (byte: number) => new Uint8Array(32).fill(byte);
const backend = nacl.box.keyPair.fromSecretKey(seed(1));
const device = deviceKeyFromSeed('device-under-test', seed(2));

describe('beacon crypto', () => {
  it('builds a packet the backend can open and verify', () => {
    const { packet, msgId, payload } = buildPacket({
      type: 'sos', device, userId: 'user-1', alertId: 'alert-1', reason: 'codeword',
      location: { lat: 19.0176, lng: 72.8562, accuracy: 12, fixAt: 1790000000 }, battery: 41,
      backendPublicKey: backend.publicKey, now: 1790000005,
    });
    const { header, ciphertext } = decodePacket(packet);
    assert.equal(header.type, 'sos');
    assert.equal(header.createdAt, 1790000005);
    assert.equal(header.hopCount, 0);
    assert.equal(toHex(header.msgId), toHex(msgId));
    const plaintext = openSealed(backend, ciphertext);
    assert.ok(plaintext);
    const { body, signature } = splitPlaintext(plaintext);
    assert.ok(nacl.sign.detached.verify(body, signature, device.publicKey));
    const parsed = JSON.parse(new TextDecoder().decode(body));
    assert.deepEqual(parsed, payload);
    assert.equal(parsed.mid, toHex(msgId));
    assert.equal(parsed.ca, 1790000005);
    assert.equal(parsed.r, 'codeword');
  });

  it('omits the reason on cancel packets', () => {
    const { payload } = buildPacket({ type: 'cancel', device, userId: 'u', alertId: 'a', backendPublicKey: backend.publicKey });
    assert.equal('r' in payload, false);
  });

  it('uses a 24-byte deterministic sealed-box nonce', () => {
    const a = sealedBoxNonce(seed(3), seed(4));
    assert.equal(a.length, 24);
    assert.deepEqual(a, sealedBoxNonce(seed(3), seed(4)));
    assert.notDeepEqual(a, sealedBoxNonce(seed(4), seed(3)));
  });

  it('refuses tampered ciphertext and the wrong recipient', () => {
    const sealed = sealTo(backend.publicKey, new Uint8Array([1, 2, 3]));
    const tampered = sealed.slice();
    tampered[tampered.length - 1] ^= 1;
    assert.equal(openSealed(backend, tampered), null);
    assert.equal(openSealed(nacl.box.keyPair(), sealed), null);
  });

  it('stays under the size cap with worst-case field lengths', () => {
    const long = '00000000-0000-4000-8000-000000000000';
    const { packet } = buildPacket({
      type: 'sos', device: deviceKeyFromSeed(long, seed(5)), userId: long, alertId: long, reason: 'codeword',
      location: { lat: -89.123456789, lng: -179.123456789, accuracy: 99999.123456, fixAt: 4294967295 },
      battery: 100, test: true, backendPublicKey: backend.publicKey, now: 4294967295,
    });
    assert.ok(packet.length <= MAX_PACKET_BYTES, `packet is ${packet.length} bytes`);
  });
});
```

`frontend/mobile/src/beacon/copies.test.ts`:

```ts
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

describe('beacon web-user copy', () => {
  for (const file of ['packet.ts', 'crypto.ts']) {
    it(`${file} is identical in web-user`, () => {
      const mobile = readFileSync(path.resolve(process.cwd(), 'src/beacon', file), 'utf8');
      const web = readFileSync(path.resolve(process.cwd(), '../web-user/src/beacon', file), 'utf8');
      assert.equal(web, mobile);
    });
  }
});
```

`frontend/mobile/src/beacon/vectors.test.ts`:

```ts
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildVectors } from './testVectors';

describe('beacon test vectors', () => {
  it('fixtures/beacon_vectors.json matches the current packet code', () => {
    const committed = JSON.parse(readFileSync(path.resolve(process.cwd(), '../../fixtures/beacon_vectors.json'), 'utf8'));
    assert.deepEqual(committed, buildVectors());
  });
});
```

- [ ] **Step 3: Write `frontend/mobile/src/beacon/crypto.ts`**

```ts
import { blake2b } from '@noble/hashes/blake2.js';
import nacl from 'tweetnacl';
import { BEACON_VERSION, DEFAULT_TTL, encodePacket, toHex, type PacketType } from './packet';

export const SIGNATURE_BYTES = 64;

export interface DeviceKey {
  deviceId: string;
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export interface BeaconPayload {
  v: 1;
  t: PacketType;
  mid: string;
  ca: number;
  dev: string;
  uid: string;
  aid: string;
  r?: 'codeword' | 'manual';
  lat: number | null;
  lng: number | null;
  acc: number | null;
  fix: number | null;
  bat: number | null;
  test: boolean;
}

export interface BuildInput {
  type: PacketType;
  device: DeviceKey;
  userId: string;
  alertId: string;
  reason?: 'codeword' | 'manual';
  location?: { lat: number; lng: number; accuracy: number | null; fixAt: number } | null;
  battery?: number | null;
  test?: boolean;
  backendPublicKey: Uint8Array;
  now?: number;
  msgId?: Uint8Array;
  ttl?: number;
  ephemeral?: nacl.BoxKeyPair;
}

export function sealedBoxNonce(ephemeralPublic: Uint8Array, recipientPublic: Uint8Array): Uint8Array {
  const input = new Uint8Array(64);
  input.set(ephemeralPublic, 0);
  input.set(recipientPublic, 32);
  return blake2b(input, { dkLen: 24 });
}

export function sealTo(recipientPublic: Uint8Array, message: Uint8Array, ephemeral: nacl.BoxKeyPair = nacl.box.keyPair()): Uint8Array {
  const nonce = sealedBoxNonce(ephemeral.publicKey, recipientPublic);
  const boxed = nacl.box(message, nonce, recipientPublic, ephemeral.secretKey);
  const out = new Uint8Array(32 + boxed.length);
  out.set(ephemeral.publicKey, 0);
  out.set(boxed, 32);
  return out;
}

export function openSealed(recipient: nacl.BoxKeyPair, sealed: Uint8Array): Uint8Array | null {
  if (sealed.length < 32 + nacl.box.overheadLength) return null;
  const ephemeralPublic = sealed.slice(0, 32);
  const nonce = sealedBoxNonce(ephemeralPublic, recipient.publicKey);
  return nacl.box.open(sealed.slice(32), nonce, ephemeralPublic, recipient.secretKey);
}

export function deviceKeyFromSeed(deviceId: string, seed: Uint8Array): DeviceKey {
  const pair = nacl.sign.keyPair.fromSeed(seed);
  return { deviceId, publicKey: pair.publicKey, secretKey: pair.secretKey };
}

export function generateDeviceKey(deviceId: string): DeviceKey {
  const pair = nacl.sign.keyPair();
  return { deviceId, publicKey: pair.publicKey, secretKey: pair.secretKey };
}

export function splitPlaintext(plaintext: Uint8Array): { body: Uint8Array; signature: Uint8Array } {
  return {
    body: plaintext.slice(0, plaintext.length - SIGNATURE_BYTES),
    signature: plaintext.slice(plaintext.length - SIGNATURE_BYTES),
  };
}

export function buildPacket(input: BuildInput): { packet: Uint8Array; msgId: Uint8Array; payload: BeaconPayload } {
  const msgId = input.msgId ?? nacl.randomBytes(16);
  const createdAt = input.now ?? Math.floor(Date.now() / 1000);
  const payload: BeaconPayload = {
    v: 1,
    t: input.type,
    mid: toHex(msgId),
    ca: createdAt,
    dev: input.device.deviceId,
    uid: input.userId,
    aid: input.alertId,
    ...(input.type === 'sos' ? { r: input.reason ?? 'manual' } : {}),
    lat: input.location?.lat ?? null,
    lng: input.location?.lng ?? null,
    acc: input.location?.accuracy ?? null,
    fix: input.location?.fixAt ?? null,
    bat: input.battery ?? null,
    test: input.test ?? false,
  };
  const body = new TextEncoder().encode(JSON.stringify(payload));
  const signature = nacl.sign.detached(body, input.device.secretKey);
  const plaintext = new Uint8Array(body.length + SIGNATURE_BYTES);
  plaintext.set(body, 0);
  plaintext.set(signature, body.length);
  const ciphertext = sealTo(input.backendPublicKey, plaintext, input.ephemeral);
  const packet = encodePacket(
    { version: BEACON_VERSION, type: input.type, msgId, createdAt, ttl: input.ttl ?? DEFAULT_TTL, hopCount: 0 },
    ciphertext,
  );
  return { packet, msgId, payload };
}
```

If Step 1 found `@noble/hashes` 1.x, change the first import to `import { blake2b } from '@noble/hashes/blake2b';`. If `tsc` rejects `import nacl from 'tweetnacl'` (no default export without `esModuleInterop`), use `import * as nacl from 'tweetnacl';` in every beacon file instead.

- [ ] **Step 4: Write `frontend/mobile/src/beacon/testVectors.ts` and the generator script**

`frontend/mobile/src/beacon/testVectors.ts`:

```ts
import nacl from 'tweetnacl';
import { buildPacket, deviceKeyFromSeed } from './crypto';
import { toBase64, type PacketType } from './packet';

type VectorCase = {
  name: string;
  type: PacketType;
  reason?: 'codeword' | 'manual';
  location: { lat: number; lng: number; accuracy: number | null; fixAt: number } | null;
  battery: number | null;
  test: boolean;
};

const CASES: VectorCase[] = [
  { name: 'sos_manual_with_location', type: 'sos', reason: 'manual', location: { lat: 19.0176, lng: 72.8562, accuracy: 12, fixAt: 1790000000 }, battery: 41, test: false },
  { name: 'sos_codeword_no_location', type: 'sos', reason: 'codeword', location: null, battery: null, test: false },
  { name: 'cancel', type: 'cancel', location: null, battery: 40, test: false },
  { name: 'sos_test_packet', type: 'sos', reason: 'manual', location: { lat: 19.076, lng: 72.8777, accuracy: null, fixAt: 1790000003 }, battery: 90, test: true },
];

const seed = (byte: number) => new Uint8Array(32).fill(byte);

export function buildVectors() {
  const backend = nacl.box.keyPair.fromSecretKey(seed(1));
  const device = deviceKeyFromSeed('vector-device-1', seed(2));
  return {
    _note: 'TEST KEYS ONLY. Generated by frontend/mobile/scripts/gen-beacon-vectors.ts. Never use these keys outside tests.',
    backend_secret_key_b64: toBase64(backend.secretKey),
    backend_public_key_b64: toBase64(backend.publicKey),
    device_id: device.deviceId,
    device_public_key_b64: toBase64(device.publicKey),
    vectors: CASES.map((c, i) => {
      const { packet, payload } = buildPacket({
        type: c.type,
        device,
        userId: '00000000-0000-4000-8000-000000000001',
        alertId: `00000000-0000-4000-8000-00000000010${i}`,
        reason: c.reason,
        location: c.location,
        battery: c.battery,
        test: c.test,
        backendPublicKey: backend.publicKey,
        now: 1790000000 + i,
        msgId: new Uint8Array(16).fill(0x10 + i),
        ephemeral: nacl.box.keyPair.fromSecretKey(seed(0x20 + i)),
      });
      return { name: c.name, packet_b64: toBase64(packet), expected_payload: payload };
    }),
  };
}
```

`frontend/mobile/scripts/gen-beacon-vectors.ts`:

```ts
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildVectors } from '../src/beacon/testVectors';

const out = path.resolve(process.cwd(), '../../fixtures/beacon_vectors.json');
writeFileSync(out, JSON.stringify(buildVectors(), null, 2) + '\n');
console.log(`wrote ${out}`);
```

Add to `frontend/mobile/package.json` scripts: `"gen:beacon-vectors": "tsx scripts/gen-beacon-vectors.ts"`.

- [ ] **Step 5: Generate vectors and copy files to web-user**

Run in `frontend/mobile`: `npm run gen:beacon-vectors`
Expected: `wrote ...fixtures/beacon_vectors.json`, 4 vectors, each `packet_b64` about 400 to 500 base64 chars.
Copy `frontend/mobile/src/beacon/packet.ts` and `crypto.ts` byte-for-byte to `frontend/web-user/src/beacon/`.

- [ ] **Step 6: Run all mobile tests and typecheck**

Run: `npm test` and `npm run typecheck`
Expected: baseline count + 14 new tests pass (6 packet, 5 crypto, 2 copies, 1 vectors), `tsc` clean.
Run in `frontend/web-user`: `npx tsc --noEmit`
Expected: clean.

---

### Task 4: Python packet parsing and opening

**Files:**
- Modify: `requirements.txt` (add `pynacl` under "External providers")
- Create: `user_backend/services/beacon.py`
- Create: `tests/beacon/__init__.py` (empty), `tests/beacon/helpers.py`
- Test: `tests/beacon/test_packet.py`

**Interfaces:**
- Consumes: `fixtures/beacon_vectors.json` from Task 3.
- Produces: in `user_backend.services.beacon`: `BEACON_VERSION`, `HEADER_BYTES`, `MAX_PACKET_BYTES`, `SIGNATURE_BYTES`, `class PacketError(ValueError)`, `parse_packet(raw: bytes) -> tuple[dict, bytes]` (header dict keys `version, type, msg_id (hex str), created_at (int), ttl, hop_count`), `open_packet(ciphertext: bytes, backend_private_key: bytes) -> tuple[bytes, bytes]` (payload bytes, signature), `read_payload(payload_bytes) -> dict`, `public_key_for(private_key: bytes) -> bytes`. In `tests.beacon.helpers`: `build_packet(backend_public: bytes, signing_key, *, type_="sos", created_at, msg_id=None, ttl=6, hop_count=0, user_id, alert_id, device_id, reason="manual", test=False, overrides=None) -> tuple[bytes, dict]`.

- [ ] **Step 1: Install PyNaCl**

Add the line `pynacl` to `requirements.txt` after `twilio`. Run `.venv/Scripts/python -m pip install pynacl`.
Expected: installs a wheel. If no wheel exists for this Python version, stop and tell the user.

- [ ] **Step 2: Write the helper and failing tests**

`tests/beacon/helpers.py`:

```python
import json
import os
import struct

from nacl.public import PublicKey, SealedBox

TYPE_CODES = {"sos": 1, "cancel": 2}


def build_packet(backend_public: bytes, signing_key, *, created_at: int, type_: str = "sos", msg_id: bytes | None = None,
                 ttl: int = 6, hop_count: int = 0, user_id: str = "user", alert_id: str = "alert",
                 device_id: str = "device", reason: str = "manual", test: bool = False,
                 overrides: dict | None = None) -> tuple[bytes, dict]:
    msg_id = msg_id or os.urandom(16)
    payload = {"v": 1, "t": type_, "mid": msg_id.hex(), "ca": created_at, "dev": device_id, "uid": user_id,
               "aid": alert_id, "lat": 19.0176, "lng": 72.8562, "acc": 10, "fix": created_at, "bat": 50, "test": test}
    if type_ == "sos":
        payload["r"] = reason
    payload.update(overrides or {})
    body = json.dumps(payload, separators=(",", ":")).encode()
    ciphertext = SealedBox(PublicKey(backend_public)).encrypt(body + signing_key.sign(body).signature)
    header = struct.pack(">BB16sIBB", 1, TYPE_CODES[type_], msg_id, created_at, ttl, hop_count)
    return header + ciphertext, payload
```

`tests/beacon/test_packet.py`:

```python
import base64
import json
import struct
import time
from pathlib import Path

import pytest
from nacl.public import PrivateKey
from nacl.signing import SigningKey, VerifyKey

from tests.beacon.helpers import build_packet
from user_backend.services import beacon

VECTORS = json.loads((Path(__file__).resolve().parents[2] / "fixtures" / "beacon_vectors.json").read_text())
BACKEND_SECRET = base64.b64decode(VECTORS["backend_secret_key_b64"])
DEVICE_PUBLIC = base64.b64decode(VECTORS["device_public_key_b64"])


@pytest.mark.parametrize("vector", VECTORS["vectors"], ids=lambda v: v["name"])
def test_typescript_vectors_open_and_verify(vector):
    header, ciphertext = beacon.parse_packet(base64.b64decode(vector["packet_b64"]))
    payload_bytes, signature = beacon.open_packet(ciphertext, BACKEND_SECRET)
    VerifyKey(DEVICE_PUBLIC).verify(payload_bytes, signature)
    payload = beacon.read_payload(payload_bytes)
    assert payload == vector["expected_payload"]
    assert header["msg_id"] == payload["mid"]
    assert header["created_at"] == payload["ca"]
    assert header["type"] == payload["t"]


def test_public_key_matches_vectors():
    assert beacon.public_key_for(BACKEND_SECRET) == base64.b64decode(VECTORS["backend_public_key_b64"])


def test_python_built_packet_round_trips():
    backend = PrivateKey.generate()
    raw, payload = build_packet(bytes(backend.public_key), SigningKey.generate(), created_at=int(time.time()))
    header, ciphertext = beacon.parse_packet(raw)
    payload_bytes, _signature = beacon.open_packet(ciphertext, bytes(backend))
    assert beacon.read_payload(payload_bytes) == payload
    assert header["hop_count"] == 0 and header["ttl"] == 6


def test_tampered_ciphertext_cannot_be_opened():
    header, ciphertext = beacon.parse_packet(base64.b64decode(VECTORS["vectors"][0]["packet_b64"]))
    broken = bytearray(ciphertext)
    broken[-1] ^= 1
    with pytest.raises(beacon.PacketError):
        beacon.open_packet(bytes(broken), BACKEND_SECRET)


def test_wrong_backend_key_cannot_open():
    _header, ciphertext = beacon.parse_packet(base64.b64decode(VECTORS["vectors"][0]["packet_b64"]))
    with pytest.raises(beacon.PacketError):
        beacon.open_packet(ciphertext, bytes(PrivateKey.generate()))


@pytest.mark.parametrize("raw", [
    b"\x01" * beacon.HEADER_BYTES,
    b"\x01" * (beacon.MAX_PACKET_BYTES + 1),
    struct.pack(">BB16sIBB", 9, 1, b"\x00" * 16, 0, 6, 0) + b"x",
    struct.pack(">BB16sIBB", 1, 7, b"\x00" * 16, 0, 6, 0) + b"x",
], ids=["truncated", "too_large", "bad_version", "bad_type"])
def test_malformed_headers(raw):
    with pytest.raises(beacon.PacketError):
        beacon.parse_packet(raw)


@pytest.mark.parametrize("body", [b"\xff\xfe", b"[]", b'{"v":1}'], ids=["not_utf8", "not_object", "no_device"])
def test_bad_payload_json(body):
    with pytest.raises(beacon.PacketError):
        beacon.read_payload(body)
```

- [ ] **Step 3: Run to verify they fail**

Run: `.venv/Scripts/python -m pytest tests/beacon/test_packet.py -q`
Expected: FAIL, `user_backend.services.beacon` not found.

- [ ] **Step 4: Write `user_backend/services/beacon.py` (packet part)**

```python
import json
import math
import struct
from datetime import datetime

from nacl.exceptions import BadSignatureError, CryptoError
from nacl.public import PrivateKey, SealedBox
from nacl.signing import VerifyKey

BEACON_VERSION = 1
HEADER_BYTES = 24
MAX_PACKET_BYTES = 512
SIGNATURE_BYTES = 64
MAX_AGE_SECONDS = 1800
MAX_FUTURE_SKEW_SECONDS = 300
TYPES = {1: "sos", 2: "cancel"}
_HEADER = struct.Struct(">BB16sIBB")


class PacketError(ValueError):
    pass


def parse_packet(raw: bytes) -> tuple[dict, bytes]:
    if len(raw) <= HEADER_BYTES:
        raise PacketError("truncated packet")
    if len(raw) > MAX_PACKET_BYTES:
        raise PacketError("packet too large")
    version, type_code, msg_id, created_at, ttl, hop_count = _HEADER.unpack_from(raw)
    if version != BEACON_VERSION:
        raise PacketError(f"unsupported version {version}")
    if type_code not in TYPES:
        raise PacketError(f"unknown packet type {type_code}")
    header = {"version": version, "type": TYPES[type_code], "msg_id": msg_id.hex(), "created_at": created_at,
              "ttl": ttl, "hop_count": hop_count}
    return header, raw[HEADER_BYTES:]


def open_packet(ciphertext: bytes, backend_private_key: bytes) -> tuple[bytes, bytes]:
    try:
        plaintext = SealedBox(PrivateKey(backend_private_key)).decrypt(ciphertext)
    except CryptoError as exc:
        raise PacketError("cannot decrypt packet") from exc
    if len(plaintext) <= SIGNATURE_BYTES:
        raise PacketError("payload too short")
    return plaintext[:-SIGNATURE_BYTES], plaintext[-SIGNATURE_BYTES:]


def read_payload(payload_bytes: bytes) -> dict:
    try:
        payload = json.loads(payload_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise PacketError("payload is not JSON") from exc
    if not isinstance(payload, dict) or not isinstance(payload.get("dev"), str):
        raise PacketError("payload has no device id")
    return payload


def public_key_for(private_key: bytes) -> bytes:
    return bytes(PrivateKey(private_key).public_key)
```

`math`, `datetime`, `BadSignatureError` and `VerifyKey` are used by Task 5; keep the imports.

- [ ] **Step 5: Run to verify they pass**

Run: `.venv/Scripts/python -m pytest tests/beacon/test_packet.py -q`
Expected: PASS (4 vectors + 11 others).

---

### Task 5: Pure decision functions

**Files:**
- Modify: `user_backend/services/beacon.py`
- Test: `tests/beacon/test_check_packet.py`

**Interfaces:**
- Consumes: Task 4 module.
- Produces: `check_beacon_packet(header: dict, payload: dict, payload_bytes: bytes, signature: bytes, device: dict | None, now: datetime, seen_before: bool) -> {"accept": bool, "reason": str}` where `device` is `{"user_id": str, "public_key": bytes}`; reasons in order `unknown_device, device_mismatch, bad_signature, header_mismatch, hop_limit, expired, replay, ok`. Rate limiting is applied by the route after this returns `ok` (reason `rate_limited`). `beacon_signals(payload) -> dict`, `payload_location(payload) -> tuple[float | None, float | None]`, `coarse_relay_path(hops: list[dict]) -> list[dict]`.

- [ ] **Step 1: Write the failing tests**

`tests/beacon/test_check_packet.py`:

```python
import time
from datetime import datetime, timezone

import pytest
from nacl.public import PrivateKey
from nacl.signing import SigningKey

from tests.beacon.helpers import build_packet
from user_backend.services import beacon

BACKEND = PrivateKey.generate()
SIGNER = SigningKey.generate()
USER_ID = "11111111-1111-4111-8111-111111111111"
DEVICE = {"user_id": USER_ID, "public_key": bytes(SIGNER.verify_key)}


def prepared(now: int, **kwargs):
    kwargs.setdefault("user_id", USER_ID)
    raw, _payload = build_packet(bytes(BACKEND.public_key), kwargs.pop("signer", SIGNER), created_at=kwargs.pop("created_at", now), **kwargs)
    header, ciphertext = beacon.parse_packet(raw)
    payload_bytes, signature = beacon.open_packet(ciphertext, bytes(BACKEND))
    return header, beacon.read_payload(payload_bytes), payload_bytes, signature


def check(parts, now, device=DEVICE, seen_before=False):
    header, payload, payload_bytes, signature = parts
    return beacon.check_beacon_packet(header, payload, payload_bytes, signature, device,
                                      datetime.fromtimestamp(now, timezone.utc), seen_before)


def test_valid_packet_is_accepted():
    now = int(time.time())
    assert check(prepared(now), now) == {"accept": True, "reason": "ok"}


def test_unknown_device():
    now = int(time.time())
    assert check(prepared(now), now, device=None)["reason"] == "unknown_device"


def test_device_owned_by_someone_else():
    now = int(time.time())
    assert check(prepared(now, user_id="someone-else"), now)["reason"] == "device_mismatch"


def test_signed_with_the_wrong_key():
    now = int(time.time())
    assert check(prepared(now, signer=SigningKey.generate()), now)["reason"] == "bad_signature"


def test_header_and_signed_payload_disagree():
    now = int(time.time())
    header, payload, payload_bytes, signature = prepared(now)
    assert check(({**header, "created_at": now - 10}, payload, payload_bytes, signature), now)["reason"] == "header_mismatch"
    assert check(({**header, "msg_id": "00" * 16}, payload, payload_bytes, signature), now)["reason"] == "header_mismatch"
    assert check(({**header, "type": "cancel"}, payload, payload_bytes, signature), now)["reason"] == "header_mismatch"


def test_hop_limit():
    now = int(time.time())
    assert check(prepared(now, ttl=3, hop_count=4), now)["reason"] == "hop_limit"
    assert check(prepared(now, ttl=3, hop_count=3), now)["reason"] == "ok"


def test_expiry():
    now = int(time.time())
    assert check(prepared(now, created_at=now - 1801), now)["reason"] == "expired"
    assert check(prepared(now, created_at=now - 1799), now)["reason"] == "ok"


def test_clock_skew_window():
    now = int(time.time())
    assert check(prepared(now, created_at=now + 200), now)["reason"] == "ok"
    assert check(prepared(now, created_at=now + 400), now)["reason"] == "expired"


def test_replay():
    now = int(time.time())
    assert check(prepared(now), now, seen_before=True)["reason"] == "replay"


def test_signals():
    assert beacon.beacon_signals({"r": "codeword"}) == {"codeword_used": True}
    assert beacon.beacon_signals({"r": "manual"}) == {"manual_trigger": True}
    assert beacon.beacon_signals({}) == {"manual_trigger": True}


@pytest.mark.parametrize("lat,lng", [("19", "72"), (float("nan"), 72.0), (91.0, 72.0), (19.0, 181.0), (True, 72.0), (None, 72.0)])
def test_payload_location_rejects_bad_values(lat, lng):
    assert beacon.payload_location({"lat": lat, "lng": lng}) == (None, None)


def test_payload_location_accepts_real_values():
    assert beacon.payload_location({"lat": 19.0176, "lng": 72}) == (19.0176, 72.0)


def test_coarse_relay_path():
    hops = [{"relay": "a1b2c3d4", "seen_at": "2026-09-28T10:00:00Z", "lat": 19.017612, "lng": 72.856234},
            {"relay": "x" * 40, "seen_at": "2026-09-28T10:00:05Z", "lat": None, "lng": None}]
    assert beacon.coarse_relay_path(hops) == [
        {"relay": "a1b2c3d4", "seen_at": "2026-09-28T10:00:00Z", "lat": 19.02, "lng": 72.86},
        {"relay": "x" * 16, "seen_at": "2026-09-28T10:00:05Z", "lat": None, "lng": None},
    ]
```

- [ ] **Step 2: Run to verify they fail**

Run: `.venv/Scripts/python -m pytest tests/beacon/test_check_packet.py -q`
Expected: FAIL, `check_beacon_packet` not defined.

- [ ] **Step 3: Append to `user_backend/services/beacon.py`**

```python
def _verdict(reason: str) -> dict:
    return {"accept": reason == "ok", "reason": reason}


def _signature_valid(payload_bytes: bytes, signature: bytes, public_key: bytes) -> bool:
    try:
        VerifyKey(public_key).verify(payload_bytes, signature)
    except (BadSignatureError, ValueError, TypeError):
        return False
    return True


def check_beacon_packet(header: dict, payload: dict, payload_bytes: bytes, signature: bytes,
                        device: dict | None, now: datetime, seen_before: bool) -> dict:
    if device is None:
        return _verdict("unknown_device")
    if str(device["user_id"]) != payload.get("uid"):
        return _verdict("device_mismatch")
    if not _signature_valid(payload_bytes, signature, device["public_key"]):
        return _verdict("bad_signature")
    if (payload.get("mid") != header["msg_id"] or payload.get("ca") != header["created_at"]
            or payload.get("t") != header["type"]):
        return _verdict("header_mismatch")
    if header["hop_count"] > header["ttl"]:
        return _verdict("hop_limit")
    age = now.timestamp() - header["created_at"]
    if age > MAX_AGE_SECONDS or age < -MAX_FUTURE_SKEW_SECONDS:
        return _verdict("expired")
    if seen_before:
        return _verdict("replay")
    return _verdict("ok")


def beacon_signals(payload: dict) -> dict:
    if payload.get("r") == "codeword":
        return {"codeword_used": True}
    return {"manual_trigger": True}


def _finite_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def payload_location(payload: dict) -> tuple[float | None, float | None]:
    lat, lng = payload.get("lat"), payload.get("lng")
    if _finite_number(lat) and _finite_number(lng) and -90 <= lat <= 90 and -180 <= lng <= 180:
        return float(lat), float(lng)
    return None, None


def _coarse(value) -> float | None:
    return round(float(value), 2) if _finite_number(value) else None


def coarse_relay_path(hops: list[dict]) -> list[dict]:
    return [{"relay": str(hop["relay"])[:16], "seen_at": hop["seen_at"], "lat": _coarse(hop.get("lat")),
             "lng": _coarse(hop.get("lng"))} for hop in hops]
```

- [ ] **Step 4: Run to verify they pass**

Run: `.venv/Scripts/python -m pytest tests/beacon -q`
Expected: PASS.

---

### Task 6: Schema, repo helpers, config, key script

**Files:**
- Modify: `user_backend/db/schema.sql` (append)
- Modify: `user_backend/repo.py` (append a `# ── beacon link ──` section matching the file's existing section headers)
- Modify: `user_backend/config.py` (`beacon_private_key`)
- Modify: `.env.example` (add `BEACON_PRIVATE_KEY=`)
- Create: `scripts/gen_beacon_key.py`
- Test: `tests/beacon/test_repo_beacon.py`

**Interfaces:**
- Produces in `user_backend.repo`: `upsert_device_key(user_id, device_id: str, public_key: str) -> dict | None` (None when the device belongs to another user), `get_device_key(device_id: str) -> dict | None` (keys `user_id, device_id, public_key`), `create_beacon_delivery(*, msg_id, packet_type, user_id, client_alert_id, device_id, hop_count, relay_path, packet_created_at) -> dict | None` (None when msg_id exists), `set_beacon_delivery_alert(delivery_id, alert_event_id) -> None`, `find_beacon_alert_id(user_id, client_alert_id) -> UUID | None`, `beacon_cancel_seen(user_id, client_alert_id) -> bool`, `beacon_msg_seen(msg_id) -> bool`, `list_beacon_deliveries(alert_event_id) -> list[dict]`. `Settings.beacon_private_key: str`.

- [ ] **Step 1: Write the failing repo tests**

`tests/beacon/test_repo_beacon.py`:

```python
import os
import uuid
from datetime import datetime, timezone

from user_backend import repo


def new_user() -> dict:
    return repo.create_user(f"{uuid.uuid4()}@test.dev", "x", "Beacon Repo")


def test_device_key_upsert_and_ownership():
    alice, bob = new_user(), new_user()
    device_id = f"dev-{uuid.uuid4()}"
    first = repo.upsert_device_key(alice["id"], device_id, "a" * 44)
    assert first["public_key"] == "a" * 44
    assert repo.upsert_device_key(alice["id"], device_id, "b" * 44)["public_key"] == "b" * 44
    assert repo.upsert_device_key(bob["id"], device_id, "c" * 44) is None
    stored = repo.get_device_key(device_id)
    assert stored["user_id"] == alice["id"] and stored["public_key"] == "b" * 44
    assert repo.get_device_key(f"dev-{uuid.uuid4()}") is None


def test_deliveries_dedup_and_lookup():
    user = new_user()
    alert = repo.create_alert_event(user["id"])
    client_alert_id = str(uuid.uuid4())
    msg_id = os.urandom(16).hex()
    common = dict(user_id=user["id"], client_alert_id=client_alert_id, device_id="dev", hop_count=2,
                  relay_path=[{"relay": "r1", "seen_at": "2026-09-28T10:00:00Z", "lat": 19.02, "lng": 72.86}],
                  packet_created_at=datetime.now(timezone.utc))
    row = repo.create_beacon_delivery(msg_id=msg_id, packet_type="sos", **common)
    assert row is not None
    assert repo.beacon_msg_seen(msg_id)
    assert repo.create_beacon_delivery(msg_id=msg_id, packet_type="sos", **common) is None
    assert repo.find_beacon_alert_id(user["id"], client_alert_id) is None
    repo.set_beacon_delivery_alert(row["id"], alert["id"])
    assert repo.find_beacon_alert_id(user["id"], client_alert_id) == alert["id"]
    assert not repo.beacon_cancel_seen(user["id"], client_alert_id)
    repo.create_beacon_delivery(msg_id=os.urandom(16).hex(), packet_type="cancel", **common)
    assert repo.beacon_cancel_seen(user["id"], client_alert_id)
    deliveries = repo.list_beacon_deliveries(alert["id"])
    assert [d["msg_id"] for d in deliveries] == [msg_id]
    assert deliveries[0]["relay_path"][0]["relay"] == "r1"
```

- [ ] **Step 2: Run to verify they fail**

Run: `.venv/Scripts/python -m pytest tests/beacon/test_repo_beacon.py -q`
Expected: FAIL, `repo.upsert_device_key` not found. (The tables are created in Step 6; run the schema step before the Step 6 test run.)

- [ ] **Step 3: Append the tables to `user_backend/db/schema.sql`**

```sql

CREATE TABLE IF NOT EXISTS device_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    device_id TEXT NOT NULL UNIQUE,
    public_key TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS beacon_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    msg_id TEXT NOT NULL UNIQUE,
    packet_type TEXT NOT NULL CHECK (packet_type IN ('sos','cancel')),
    user_id UUID NOT NULL REFERENCES users(id),
    client_alert_id TEXT NOT NULL,
    alert_event_id UUID REFERENCES alert_events(id),
    device_id TEXT NOT NULL,
    hop_count INT NOT NULL,
    relay_path JSONB NOT NULL DEFAULT '[]'::jsonb,
    packet_created_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_beacon_client_alert ON beacon_deliveries(user_id, client_alert_id);
CREATE INDEX IF NOT EXISTS idx_beacon_alert ON beacon_deliveries(alert_event_id);
```

Also add one line to the deviation list at the top of the file: `--   * device_keys, beacon_deliveries: Beacon Link (docs/superpowers/specs/2026-09-28-beacon-link-design.md)`. This extends the file's existing header list; it is not a new code comment.

- [ ] **Step 4: Append the repo helpers**

At the end of `user_backend/repo.py`:

```python
# ── beacon link ──────────────────────────────────────────────────

DELIVERY_COLUMNS = ("id, msg_id, packet_type, user_id, client_alert_id, alert_event_id, device_id, hop_count, "
                    "relay_path, packet_created_at, received_at")


def upsert_device_key(user_id, device_id: str, public_key: str) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            """
            INSERT INTO device_keys (user_id, device_id, public_key) VALUES (%s, %s, %s)
            ON CONFLICT (device_id) DO UPDATE SET public_key = EXCLUDED.public_key
            WHERE device_keys.user_id = EXCLUDED.user_id
            RETURNING user_id, device_id, public_key, created_at
            """,
            (user_id, device_id, public_key),
        ).fetchone()


def get_device_key(device_id: str) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            "SELECT user_id, device_id, public_key FROM device_keys WHERE device_id = %s", (device_id,)
        ).fetchone()


def create_beacon_delivery(*, msg_id: str, packet_type: str, user_id, client_alert_id: str, device_id: str,
                           hop_count: int, relay_path: list, packet_created_at) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            f"""
            INSERT INTO beacon_deliveries
                (msg_id, packet_type, user_id, client_alert_id, device_id, hop_count, relay_path, packet_created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (msg_id) DO NOTHING
            RETURNING {DELIVERY_COLUMNS}
            """,
            (msg_id, packet_type, user_id, client_alert_id, device_id, hop_count, Jsonb(relay_path), packet_created_at),
        ).fetchone()


def set_beacon_delivery_alert(delivery_id, alert_event_id) -> None:
    with get_conn() as conn:
        conn.execute("UPDATE beacon_deliveries SET alert_event_id = %s WHERE id = %s", (alert_event_id, delivery_id))


def find_beacon_alert_id(user_id, client_alert_id: str):
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT alert_event_id FROM beacon_deliveries
            WHERE user_id = %s AND client_alert_id = %s AND alert_event_id IS NOT NULL
            ORDER BY received_at LIMIT 1
            """,
            (user_id, client_alert_id),
        ).fetchone()
    return row["alert_event_id"] if row else None


def beacon_cancel_seen(user_id, client_alert_id: str) -> bool:
    with get_conn() as conn:
        return conn.execute(
            "SELECT 1 FROM beacon_deliveries WHERE user_id = %s AND client_alert_id = %s AND packet_type = 'cancel'",
            (user_id, client_alert_id),
        ).fetchone() is not None


def beacon_msg_seen(msg_id: str) -> bool:
    with get_conn() as conn:
        return conn.execute("SELECT 1 FROM beacon_deliveries WHERE msg_id = %s", (msg_id,)).fetchone() is not None


def list_beacon_deliveries(alert_event_id) -> list[dict]:
    with get_conn() as conn:
        return conn.execute(
            f"SELECT {DELIVERY_COLUMNS} FROM beacon_deliveries WHERE alert_event_id = %s ORDER BY received_at",
            (alert_event_id,),
        ).fetchall()
```

Confirm `Jsonb` is already imported at the top of `repo.py` (it is used by `create_alert_event`); if it is not, add `from psycopg.types.json import Jsonb`.

- [ ] **Step 5: Config, env example, key script**

In `user_backend/config.py`, add field `beacon_private_key: str` after `cors_origins: list[str]` in `Settings`, and in `get_settings()` add `beacon_private_key=env("BEACON_PRIVATE_KEY", ""),` after `cors_origins=...`.

In `.env.example`, after `CORS_ORIGINS=...` add:

```
# Beacon Link backend key (X25519, base64). Generate: python scripts/gen_beacon_key.py
BEACON_PRIVATE_KEY=
```

`scripts/gen_beacon_key.py`:

```python
import base64

from nacl.public import PrivateKey


def main() -> None:
    key = PrivateKey.generate()
    print(f"BEACON_PRIVATE_KEY={base64.b64encode(bytes(key)).decode()}")
    print(f"# BEACON_PUBLIC_KEY={base64.b64encode(bytes(key.public_key)).decode()}")


if __name__ == "__main__":
    main()
```

Run in **Git Bash** (not PowerShell: its `>>` writes UTF-16 and corrupts `.env`): `.venv/Scripts/python scripts/gen_beacon_key.py >> .env`
Expected: two new lines at the end of `.env`, and `.env` is still plain UTF-8. Do not print or echo the `.env` contents anywhere.

- [ ] **Step 6: Apply the schema and run the tests**

Run: `.venv/Scripts/python -c "from user_backend.db.database import apply_schema; apply_schema()"`
Run: `.venv/Scripts/python -m pytest tests/beacon tests/user_backend -q`
Expected: beacon tests PASS; `tests/user_backend` matches the Task 0 baseline.

---

### Task 7: Alert pipeline changes (verified contacts, no LLM on beacon alerts, test publishing)

**Files:**
- Modify: `user_backend/services/alert_trigger.py`
- Modify: `tests/detection/conftest.py` (verify fixture contacts)
- Test: `tests/detection/test_beacon_dispatch.py`

**Interfaces:**
- Consumes: `repo.verify_contact(user_id, contact_id)`.
- Produces: `alert_trigger.handle_trigger(user_id, fusion_result, location=(None, None), is_test: bool = False)`, `alert_trigger.is_beacon(alert: dict) -> bool`, `alert_trigger.BEACON_TEST_TEMPLATE = "[TEST] Beacon Link demo from {user_name}. No action needed."`.

- [ ] **Step 1: Run the impact check**

Run: `.venv/Scripts/python scripts/dep_graph.py --impact user_backend/services/alert_trigger.py`
Expected: note every listed test folder; all of them are run in Step 7.

- [ ] **Step 2: Make fixture contacts verified**

In `tests/detection/conftest.py`, add `from user_backend import repo` to the imports, and in `protected_user` replace

```python
        assert r.status_code == 201, r.text
        user["contacts"].append(r.json())
```

with

```python
        assert r.status_code == 201, r.text
        user["contacts"].append(repo.verify_contact(user["id"], r.json()["id"]))
```

Then find other tests that add contacts over HTTP and then expect dispatch rows:
Run: Grep for `"/api/contacts"` with `post` in `tests/detection` and `tests/user_backend`.
For each test that later asserts on `list_dispatches` or `dispatches`, add `repo.verify_contact(user["id"], <contact>["id"])` right after the contact is created (import `repo` from `user_backend` if missing).

- [ ] **Step 3: Write the failing tests**

`tests/detection/test_beacon_dispatch.py`:

```python
from user_backend import repo
from user_backend.services import alert_trigger
from user_backend.services.fusion_engine import fuse

from tests.detection.conftest import unique_phone, wait_for


def beacon_result():
    result = fuse({"manual_trigger": True}, "medium")
    result["confidence_breakdown"]["source"] = "beacon_link"
    return result


def test_unverified_contacts_get_no_emergency_sms(client, protected_user):
    r = client.post("/api/contacts", headers=protected_user["headers"],
                    json={"name": "Unverified", "phone": unique_phone(), "role": "other"})
    assert r.status_code == 201
    unverified_id = r.json()["id"]
    started = alert_trigger.handle_trigger(protected_user["id"], fuse({"manual_trigger": True}, "medium"))
    alert_id = started["alert_event_id"]
    alert_trigger.resolve(alert_id, "confirmed")
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert unverified_id not in {str(d["contact_id"]) for d in rows}


def test_beacon_alert_skips_liaison_and_review(protected_user, monkeypatch):
    monkeypatch.setenv("LIAISON_ENABLED", "true")
    monkeypatch.setenv("REVIEW_ENABLED", "true")
    calls = []
    monkeypatch.setattr(alert_trigger, "_run_liaison", lambda alert_id: calls.append(("liaison", alert_id)))
    monkeypatch.setattr(alert_trigger, "_review", lambda alert_id: calls.append(("review", alert_id)))
    started = alert_trigger.handle_trigger(protected_user["id"], beacon_result(), (19.0, 72.8))
    alert_id = started["alert_event_id"]
    alert_trigger.resolve(alert_id, "confirmed", "beacon_link")
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert calls == []
    assert all(d["used_fallback_template"] for d in rows)


def test_beacon_test_alert_uses_test_template_and_is_published(protected_user, detection_env):
    started = alert_trigger.handle_trigger(protected_user["id"], beacon_result(), (19.0, 72.8), is_test=True)
    alert_id = started["alert_event_id"]
    assert repo.get_alert_event(alert_id)["is_test"] is True
    alert_trigger.resolve(alert_id, "confirmed", "beacon_link")
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert all(d["message_sent"].startswith("[TEST] Beacon Link demo from") for d in rows)
    alert_trigger._publish_queue.join()
    events = detection_env["redis"].xrange(detection_env["stream"])
    kinds = {f["event_type"] for _id, f in events if f["alert_event_id"] == str(alert_id)}
    assert kinds == {"triggered", "resolved"}


def test_plain_test_alert_is_never_published(protected_user, detection_env):
    started = alert_trigger.handle_trigger(protected_user["id"], fuse({"manual_trigger": True}, "medium"), is_test=True)
    alert_id = started["alert_event_id"]
    alert_trigger.resolve(alert_id, "cancelled")
    alert_trigger._publish_queue.join()
    events = detection_env["redis"].xrange(detection_env["stream"])
    assert not [f for _id, f in events if f["alert_event_id"] == str(alert_id)]
```

- [ ] **Step 4: Run to verify they fail**

Run: `.venv/Scripts/python -m pytest tests/detection/test_beacon_dispatch.py -q`
Expected: FAIL (unverified contact receives a row; `handle_trigger` has no `is_test`; liaison and review are called).

- [ ] **Step 5: Change `user_backend/services/alert_trigger.py`**

Add after `BACKGROUND_THREAD_NAME`/`PUBLISHER_THREAD_NAME` constants:

```python
BEACON_TEST_TEMPLATE = "[TEST] Beacon Link demo from {user_name}. No action needed."
```

Add after `dispatch_claim_key`:

```python
def is_beacon(alert: dict) -> bool:
    return (alert.get("confidence_breakdown") or {}).get("source") == "beacon_link"
```

In `handle_trigger`, change the signature to

```python
def handle_trigger(user_id, fusion_result: dict, location=(None, None), is_test: bool = False) -> dict:
```

the create call to

```python
        alert = repo.create_alert_event(
            user_id, confidence_breakdown=fusion_result["confidence_breakdown"], location_lat=lat, location_lng=lng,
            is_test=is_test,
        )
```

and the publish line after the log call from `_enqueue_publish(alert, "triggered")` to

```python
    if not alert["is_test"] or is_beacon(alert):
        _enqueue_publish(alert, "triggered")
```

Replace `_send_fallback_to_remaining` with:

```python
def _send_fallback_to_remaining(alert: dict) -> None:
    user = repo.get_user(alert["user_id"])
    if alert["is_test"] and is_beacon(alert):
        message = BEACON_TEST_TEMPLATE.format(user_name=user["name"])
    else:
        message = render_fallback(
            user["name"], alert["triggered_at"], location_link(alert["location_lat"], alert["location_lng"])
        )
    for contact in repo.list_contacts(alert["user_id"]):
        if not contact["is_verified"]:
            continue
        current = repo.get_alert_event(alert["id"])
        if current["resolution"] == "cancelled":
            log.info("alert_event_id=%s: cancelled during dispatch; stopping", alert["id"])
            return
        if any(d["contact_id"] == contact["id"] for d in repo.list_dispatches(alert["id"])):
            continue
        dispatch_to_contact(current, contact, message, used_fallback_template=True)
```

In `_dispatch_alert`, change

```python
    if get_settings().liaison_enabled:
        _run_liaison(alert_id)
```

to

```python
    if get_settings().liaison_enabled and not is_beacon(alert):
        _run_liaison(alert_id)
```

Replace `_dispatch_then_review` body's review lines

```python
    if get_settings().review_enabled:
        _review(alert_id)
```

with

```python
    if get_settings().review_enabled and not is_beacon(repo.get_alert_event(alert_id) or {}):
        _review(alert_id)
```

In `resolve`, replace

```python
    if not alert["is_test"]:  # test alerts are never published
        _enqueue_publish(alert, "resolved")
    if resolution == "confirmed" and timer is not None:
        _background(_dispatch_then_review, alert_id)  # confirmed during countdown: send now
    elif get_settings().review_enabled:
        _background(_review, alert_id)
```

with

```python
    if not alert["is_test"] or is_beacon(alert):  # test alerts are never published, except Beacon Link demos
        _enqueue_publish(alert, "resolved")
    if resolution == "confirmed" and timer is not None:
        _background(_dispatch_then_review, alert_id)  # confirmed during countdown: send now
    elif get_settings().review_enabled and not is_beacon(alert):
        _background(_review, alert_id)
```

(The two inline comments already existed; only the first is reworded to stay true.)

- [ ] **Step 6: Run the new tests**

Run: `.venv/Scripts/python -m pytest tests/detection/test_beacon_dispatch.py -q`
Expected: PASS (4 tests).

- [ ] **Step 7: Run everything the impact check listed**

Run: `.venv/Scripts/python -m pytest tests/detection tests/user_backend tests/admin_backend tests/mcp_server -q -m "not live"`
Expected: at least the Task 0 baseline passes, plus the new tests. Any new failure that says a dispatch row is missing means a test created an unverified contact: fix it as in Step 2, never by loosening the verified filter.

---

### Task 8: Beacon endpoints

**Files:**
- Create: `user_backend/routes/beacon.py`
- Modify: `user_backend/main.py` (register router)
- Create: `tests/beacon/conftest.py`
- Test: `tests/beacon/test_beacon_routes.py`

**Interfaces:**
- Consumes: Tasks 4 to 7.
- Produces (CONTRACTS §2.4): `GET /api/beacon/public-key` → `{public_key, version}`; `POST /api/beacon/devices` `{device_id (8..64), public_key (base64 32 bytes)}` → 201 `{device_id, public_key}`, 409 other owner, 422 bad key; `POST /api/beacon/relay` `{packet_b64 (≤1024), relay_path: [{relay (1..16), seen_at, lat?, lng?}] (≤16)}` → 200 `{accepted, duplicate, reason, alert_event_id}`; `GET /api/alerts/{id}/beacon` → `[{msg_id, packet_type, hop_count, relay_path, packet_created_at, received_at}]`. All beacon endpoints 503 when `BEACON_PRIVATE_KEY` is missing or invalid.

- [ ] **Step 1: Write the conftest**

`tests/beacon/conftest.py`:

```python
import base64
import uuid

import pytest
from nacl.public import PrivateKey
from nacl.signing import SigningKey

from tests.detection.conftest import (  # noqa: F401
    client,
    detection_env,
    internal_headers,
    make_user,
    protected_user,
)


@pytest.fixture
def backend_key(monkeypatch):
    key = PrivateKey.generate()
    monkeypatch.setenv("BEACON_PRIVATE_KEY", base64.b64encode(bytes(key)).decode())
    return key


@pytest.fixture
def device(client, protected_user, backend_key):
    signer = SigningKey.generate()
    device_id = f"test-device-{uuid.uuid4()}"
    r = client.post("/api/beacon/devices", headers=protected_user["headers"],
                    json={"device_id": device_id, "public_key": base64.b64encode(bytes(signer.verify_key)).decode()})
    assert r.status_code == 201, r.text
    return {"id": device_id, "signer": signer, "user": protected_user}
```

(`# noqa` here is a linter directive for re-exported fixtures, which pytest needs; it is not an explanatory comment.)

- [ ] **Step 2: Write the failing route tests**

`tests/beacon/test_beacon_routes.py`:

```python
import base64
import threading
import time
import uuid

from nacl.signing import SigningKey

from tests.beacon.helpers import build_packet
from tests.detection.conftest import wait_for
from user_backend import repo
from user_backend.auth import CurrentUser
from user_backend.routes import beacon as beacon_routes


def packet_b64(backend_key, device, **kwargs):
    kwargs.setdefault("created_at", int(time.time()))
    kwargs.setdefault("user_id", device["user"]["id"])
    kwargs.setdefault("device_id", device["id"])
    kwargs.setdefault("alert_id", str(uuid.uuid4()))
    raw, payload = build_packet(bytes(backend_key.public_key), kwargs.pop("signer", device["signer"]), **kwargs)
    return base64.b64encode(raw).decode(), payload


def relay(client, device, packet, path=None):
    return client.post("/api/beacon/relay", headers=device["user"]["headers"],
                       json={"packet_b64": packet, "relay_path": path or []})


PATH = [
    {"relay": "a1b2c3d4", "seen_at": "2026-09-28T10:00:00Z", "lat": 19.017612, "lng": 72.856234},
    {"relay": "e5f6a7b8", "seen_at": "2026-09-28T10:00:07Z", "lat": None, "lng": None},
]


def test_beacon_endpoints_503_without_key(client, protected_user, monkeypatch):
    monkeypatch.setenv("BEACON_PRIVATE_KEY", "")
    assert client.get("/api/beacon/public-key").status_code == 503
    monkeypatch.setenv("BEACON_PRIVATE_KEY", base64.b64encode(b"short").decode())
    assert client.get("/api/beacon/public-key").status_code == 503
    r = client.post("/api/beacon/relay", headers=protected_user["headers"], json={"packet_b64": "AAAA", "relay_path": []})
    assert r.status_code == 503
    assert client.get("/api/status", headers=protected_user["headers"]).status_code == 200


def test_public_key(client, backend_key):
    r = client.get("/api/beacon/public-key")
    assert r.status_code == 200
    assert base64.b64decode(r.json()["public_key"]) == bytes(backend_key.public_key)
    assert r.json()["version"] == 1


def test_register_device_rules(client, make_user, backend_key):
    alice, bob = make_user(), make_user()
    device_id = f"dev-{uuid.uuid4()}"
    key = base64.b64encode(bytes(SigningKey.generate().verify_key)).decode()
    assert client.post("/api/beacon/devices", headers=alice["headers"], json={"device_id": device_id, "public_key": key}).status_code == 201
    assert client.post("/api/beacon/devices", headers=bob["headers"], json={"device_id": device_id, "public_key": key}).status_code == 409
    bad = base64.b64encode(b"x" * 31).decode()
    assert client.post("/api/beacon/devices", headers=alice["headers"], json={"device_id": f"dev-{uuid.uuid4()}", "public_key": bad}).status_code == 422
    assert client.post("/api/beacon/devices", json={"device_id": device_id, "public_key": key}).status_code == 401


def test_sos_creates_confirmed_alert_and_dispatches(client, backend_key, device):
    packet, payload = packet_b64(backend_key, device, hop_count=2, reason="codeword")
    r = relay(client, device, packet, PATH)
    body = r.json()
    assert r.status_code == 200 and body["accepted"] and not body["duplicate"], body
    alert_id = body["alert_event_id"]
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert all(d["used_fallback_template"] for d in rows)
    alert = repo.get_alert_event(alert_id)
    assert alert["resolution"] == "confirmed" and alert["resolution_method"] == "beacon_link"
    breakdown = alert["confidence_breakdown"]
    assert breakdown["source"] == "beacon_link" and breakdown["reason"] == "codeword"
    assert breakdown["beacon"]["hop_count"] == 2
    assert (alert["location_lat"], alert["location_lng"]) == (payload["lat"], payload["lng"])
    history = client.get(f"/api/alerts/{alert_id}/beacon", headers=device["user"]["headers"]).json()
    assert len(history) == 1 and history[0]["hop_count"] == 2


def test_relay_path_is_coarsened_and_capped(client, backend_key, device):
    packet, _ = packet_b64(backend_key, device)
    alert_id = relay(client, device, packet, PATH).json()["alert_event_id"]
    stored = repo.list_beacon_deliveries(alert_id)[0]["relay_path"]
    assert stored[0]["lat"] == 19.02 and stored[0]["lng"] == 72.86
    too_long = [PATH[1]] * 17
    packet2, _ = packet_b64(backend_key, device)
    assert relay(client, device, packet2, too_long).status_code == 422


def test_duplicate_msg_id(client, backend_key, device):
    packet, _ = packet_b64(backend_key, device)
    first = relay(client, device, packet).json()
    second = relay(client, device, packet).json()
    assert first["accepted"] and not first["duplicate"]
    assert second["accepted"] and second["duplicate"] and second["alert_event_id"] is None


def test_concurrent_duplicate_uploads_make_one_alert(client, backend_key, device):
    packet, payload = packet_b64(backend_key, device)
    caller = CurrentUser(id=device["user"]["id"], email="relay@test.dev", name="Relay", scope="full")
    results = []

    def upload():
        results.append(beacon_routes.relay(beacon_routes.RelayIn(packet_b64=packet), user=caller))

    threads = [threading.Thread(target=upload) for _ in range(5)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    fresh = [r for r in results if not r["duplicate"]]
    assert len(fresh) == 1
    alert_id = repo.find_beacon_alert_id(device["user"]["id"], payload["aid"])
    assert alert_id is not None


def test_second_packet_for_same_phone_alert_makes_no_new_alert(client, backend_key, device):
    alert_id = str(uuid.uuid4())
    first = relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()
    second = relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()
    assert second["accepted"] and not second["duplicate"]
    assert second["alert_event_id"] == first["alert_event_id"]


def test_cancel_before_sos_blocks_the_alert(client, backend_key, device):
    alert_id = str(uuid.uuid4())
    cancel = relay(client, device, packet_b64(backend_key, device, type_="cancel", alert_id=alert_id)[0]).json()
    assert cancel["accepted"] and cancel["reason"] == "ok"
    sos = relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()
    assert sos["accepted"] and sos["reason"] == "cancelled_before_delivery" and sos["alert_event_id"] is None


def test_cancel_after_sos_reports_already_dispatched(client, backend_key, device):
    alert_id = str(uuid.uuid4())
    sos = relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()
    cancel = relay(client, device, packet_b64(backend_key, device, type_="cancel", alert_id=alert_id)[0]).json()
    assert cancel["reason"] == "already_dispatched" and cancel["alert_event_id"] == sos["alert_event_id"]


def test_rejections(client, backend_key, device):
    now = int(time.time())
    expired = relay(client, device, packet_b64(backend_key, device, created_at=now - 3600)[0]).json()
    assert expired == {"accepted": False, "duplicate": False, "reason": "expired", "alert_event_id": None}
    forged = relay(client, device, packet_b64(backend_key, device, signer=SigningKey.generate())[0]).json()
    assert forged["reason"] == "bad_signature"
    other_user = relay(client, device, packet_b64(backend_key, device, user_id=str(uuid.uuid4()))[0]).json()
    assert other_user["reason"] == "device_mismatch"
    unknown = relay(client, device, packet_b64(backend_key, device, device_id="never-registered")[0]).json()
    assert unknown["reason"] == "unknown_device"
    assert relay(client, device, "not base64!!").json()["reason"] == "malformed"


def test_rate_limit_counts_only_fresh_packets(client, backend_key, device):
    alert_id = str(uuid.uuid4())
    packet, _ = packet_b64(backend_key, device, alert_id=alert_id)
    for _ in range(12):
        relay(client, device, packet)
    reasons = [relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()["reason"] for _ in range(10)]
    assert reasons.count("rate_limited") == 1 and reasons[-1] == "rate_limited"


def test_bad_location_still_alerts(client, backend_key, device):
    packet, _ = packet_b64(backend_key, device, overrides={"lat": "nowhere", "lng": 999})
    alert_id = relay(client, device, packet).json()["alert_event_id"]
    alert = repo.get_alert_event(alert_id)
    assert alert is not None and alert["location_lat"] is None and alert["location_lng"] is None


def test_test_packet_makes_test_alert(client, backend_key, device):
    packet, _ = packet_b64(backend_key, device, test=True)
    alert_id = relay(client, device, packet).json()["alert_event_id"]
    assert repo.get_alert_event(alert_id)["is_test"] is True
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert all(d["message_sent"].startswith("[TEST] Beacon Link demo") for d in rows)


def test_beacon_history_is_owner_only(client, backend_key, device, make_user):
    alert_id = relay(client, device, packet_b64(backend_key, device)[0]).json()["alert_event_id"]
    stranger = make_user()
    assert client.get(f"/api/alerts/{alert_id}/beacon", headers=stranger["headers"]).status_code == 404
```

Rate test arithmetic: the first upload of `packet` is counted (1). Its 11 re-sends are replays and are not counted. The 10 fresh packets are counted 2 to 11, so the first 9 pass (≤ 10) and only the last is `rate_limited`. The concurrency test calls the route function directly from threads because `TestClient` is not built for concurrent use; check that `CurrentUser` in `user_backend/auth.py` takes `id, email, name, scope` and match its real fields if they differ.

- [ ] **Step 3: Run to verify they fail**

Run: `.venv/Scripts/python -m pytest tests/beacon/test_beacon_routes.py -q`
Expected: FAIL with 404s (routes missing).

- [ ] **Step 4: Write `user_backend/routes/beacon.py`**

```python
import base64
import binascii
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user
from user_backend.config import get_settings
from user_backend.db.database import get_redis
from user_backend.services import alert_trigger, beacon
from user_backend.services.fusion_engine import fuse

router = APIRouter(tags=["beacon"])

RATE_LIMIT_PER_MINUTE = 10


class DeviceIn(BaseModel):
    device_id: str = Field(min_length=8, max_length=64)
    public_key: str = Field(min_length=40, max_length=64)


class RelayHop(BaseModel):
    relay: str = Field(min_length=1, max_length=16)
    seen_at: datetime
    lat: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    lng: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)


class RelayIn(BaseModel):
    packet_b64: str = Field(max_length=1024)
    relay_path: list[RelayHop] = Field(default_factory=list, max_length=16)


def _backend_key() -> bytes:
    try:
        key = base64.b64decode(get_settings().beacon_private_key, validate=True)
    except binascii.Error:
        key = b""
    if len(key) != 32:
        raise HTTPException(status_code=503, detail="Beacon Link is not configured")
    return key


def _answer(accepted: bool, reason: str, alert_event_id=None, duplicate: bool = False) -> dict:
    return {"accepted": accepted, "duplicate": duplicate, "reason": reason,
            "alert_event_id": str(alert_event_id) if alert_event_id else None}


def _rate_ok(device_id: str) -> bool:
    r = get_redis()
    key = f"ss:beacon_rate:{device_id}"
    count = r.incr(key)
    if count == 1:
        r.expire(key, 60)
    return count <= RATE_LIMIT_PER_MINUTE


def _start_beacon_alert(user_id, header: dict, payload: dict, relay_path: list[dict]):
    config = repo.get_safety_config(user_id) or {}
    result = fuse(beacon.beacon_signals(payload), config.get("sensitivity_level") or "medium")
    result["confidence_breakdown"]["source"] = "beacon_link"
    result["confidence_breakdown"]["beacon"] = {
        "hop_count": header["hop_count"],
        "relay_path": relay_path,
        "packet_created_at": datetime.fromtimestamp(header["created_at"], timezone.utc).isoformat(),
        "received_at": datetime.now(timezone.utc).isoformat(),
        "battery": payload.get("bat") if isinstance(payload.get("bat"), int) else None,
    }
    started = alert_trigger.handle_trigger(user_id, result, beacon.payload_location(payload),
                                           is_test=payload.get("test") is True)
    alert_id = started["alert_event_id"] or started["pending_alert_id"]
    alert_trigger.resolve(alert_id, "confirmed", "beacon_link")
    return alert_id


@router.get("/api/beacon/public-key")
def public_key():
    key = beacon.public_key_for(_backend_key())
    return {"public_key": base64.b64encode(key).decode(), "version": beacon.BEACON_VERSION}


@router.post("/api/beacon/devices", status_code=201)
def register_device(body: DeviceIn, user: CurrentUser = Depends(get_current_user)):
    _backend_key()
    try:
        key = base64.b64decode(body.public_key, validate=True)
    except binascii.Error as exc:
        raise HTTPException(status_code=422, detail="public_key must be base64") from exc
    if len(key) != 32:
        raise HTTPException(status_code=422, detail="public_key must be a 32-byte Ed25519 key")
    row = repo.upsert_device_key(user.id, body.device_id, body.public_key)
    if row is None:
        raise HTTPException(status_code=409, detail="this device is registered to another account")
    return {"device_id": row["device_id"], "public_key": row["public_key"]}


@router.post("/api/beacon/relay")
def relay(body: RelayIn, user: CurrentUser = Depends(get_current_user)):
    backend_key = _backend_key()
    try:
        header, ciphertext = beacon.parse_packet(base64.b64decode(body.packet_b64, validate=True))
        payload_bytes, signature = beacon.open_packet(ciphertext, backend_key)
        payload = beacon.read_payload(payload_bytes)
    except (binascii.Error, beacon.PacketError):
        return _answer(False, "malformed")
    stored = repo.get_device_key(payload["dev"])
    device = {"user_id": stored["user_id"], "public_key": base64.b64decode(stored["public_key"])} if stored else None
    verdict = beacon.check_beacon_packet(header, payload, payload_bytes, signature, device,
                                         datetime.now(timezone.utc), repo.beacon_msg_seen(header["msg_id"]))
    if verdict["reason"] == "replay":
        return _answer(True, "replay", duplicate=True)
    if not verdict["accept"]:
        return _answer(False, verdict["reason"])
    if not _rate_ok(payload["dev"]):
        return _answer(False, "rate_limited")
    owner_id = stored["user_id"]
    client_alert_id = str(payload.get("aid"))[:64]
    relay_path = beacon.coarse_relay_path([hop.model_dump(mode="json") for hop in body.relay_path])
    delivery = repo.create_beacon_delivery(
        msg_id=header["msg_id"], packet_type=header["type"], user_id=owner_id, client_alert_id=client_alert_id,
        device_id=payload["dev"], hop_count=header["hop_count"], relay_path=relay_path,
        packet_created_at=datetime.fromtimestamp(header["created_at"], timezone.utc),
    )
    if delivery is None:
        return _answer(True, "replay", duplicate=True)
    existing = repo.find_beacon_alert_id(owner_id, client_alert_id)
    if header["type"] == "cancel":
        return _answer(True, "already_dispatched" if existing else "ok", existing)
    if existing:
        repo.set_beacon_delivery_alert(delivery["id"], existing)
        return _answer(True, "ok", existing)
    if repo.beacon_cancel_seen(owner_id, client_alert_id):
        return _answer(True, "cancelled_before_delivery")
    alert_id = _start_beacon_alert(owner_id, header, payload, relay_path)
    repo.set_beacon_delivery_alert(delivery["id"], alert_id)
    return _answer(True, "ok", alert_id)


@router.get("/api/alerts/{alert_id}/beacon")
def alert_beacon(alert_id: UUID, user: CurrentUser = Depends(get_current_user)):
    if repo.get_alert_event(alert_id, user_id=user.id) is None:
        raise HTTPException(status_code=404, detail="alert not found")
    return [{"msg_id": d["msg_id"], "packet_type": d["packet_type"], "hop_count": d["hop_count"],
             "relay_path": d["relay_path"], "packet_created_at": d["packet_created_at"], "received_at": d["received_at"]}
            for d in repo.list_beacon_deliveries(alert_id)]
```

- [ ] **Step 5: Register the router**

In `user_backend/main.py`, change `from user_backend.routes import detection, dispatch  # noqa: E402` to `from user_backend.routes import beacon, detection, dispatch  # noqa: E402` and add `app.include_router(beacon.router)` after `app.include_router(dispatch.router)`.

- [ ] **Step 6: Run the route tests**

Run: `.venv/Scripts/python -m pytest tests/beacon -q`
Expected: PASS. If `test_concurrent_duplicate_uploads_make_one_alert` is flaky, the cause is the order of `create_beacon_delivery` and `find_beacon_alert_id`; the delivery row must be inserted before any alert is started, as written above.

- [ ] **Step 7: Full backend run**

Run: `.venv/Scripts/python -m pytest -q -m "not live"`
Expected: Task 0 baseline plus every new test passes; no previously passing test fails.

---

### Task 9: Contracts, tracking docs, graph refresh

**Files:**
- Modify: `CONTRACTS.md`, `PROGRESS.md`, `TODO.md`, `docs/contract-edges.txt`
- Regenerate: `docs/dependency-graph.md`

- [ ] **Step 1: CONTRACTS.md**

Add section `### 2.4 Owner: AGENT-DETECTION (routes/beacon.py): Beacon Link` with the four endpoints exactly as in Task 8's Interfaces block, the relay reasons (`ok, malformed, unknown_device, device_mismatch, bad_signature, header_mismatch, hop_limit, expired, replay, rate_limited, already_dispatched, cancelled_before_delivery`), and the packet layout table from the spec. In §3 add rows for `parse_packet`, `open_packet`, `check_beacon_packet`, `beacon_signals`, `payload_location`, `coarse_relay_path`. In §4 add `ss:beacon_rate:{device_id}` (INCR, EX 60). In §9 add `user_backend/services/beacon.py`, `user_backend/routes/beacon.py`, `tests/beacon/`, `fixtures/beacon_vectors.json` to AGENT-DETECTION. Under "Removed features" style, add a short "Test alert publishing exception" note: Beacon Link demo test alerts are published with `is_test=true`.

- [ ] **Step 2: Contract edges**

Append to `docs/contract-edges.txt`:

```
user_backend/services/beacon.py frontend/mobile/src/beacon/packet.ts P wire layout and payload keys
frontend/mobile/src/beacon/packet.ts user_backend/services/beacon.py P wire layout and payload keys
user_backend/services/beacon.py frontend/mobile/src/beacon/crypto.ts P sealed box + Ed25519 signature layout
frontend/web-user/src/beacon/packet.ts frontend/mobile/src/beacon/packet.ts P verbatim copy
frontend/web-user/src/beacon/crypto.ts frontend/mobile/src/beacon/crypto.ts P verbatim copy
fixtures/beacon_vectors.json frontend/mobile/src/beacon/crypto.ts F generated test vectors
user_backend/routes/beacon.py user_backend/services/alert_trigger.py K ss:pending_alert via handle_trigger
admin_backend/services/alert_queue_consumer.py user_backend/routes/beacon.py Q confidence_breakdown.beacon and is_test demo alerts
```

Run: `.venv/Scripts/python scripts/dep_graph.py`
Expected: no warnings.

- [ ] **Step 3: PROGRESS.md and TODO.md**

Append a `## Beacon Link: Phases 0 to 2 (2026-09-28)` section to PROGRESS.md with: what was built (graph, packet + crypto with cross-language vectors, backend endpoints and tables, verified-contact fix, no LLM on beacon alerts, demo test-alert publishing exception), exact test counts from the runs, and what is left (Phase 3 web visualization, Phase 4 mobile BLE, Phase 5 verification). Append a `## Beacon Link` checklist to TODO.md with BL.0 to BL.5, marking BL.0 to BL.2 done.

- [ ] **Step 4: Final verification**

Run: `.venv/Scripts/python -m pytest -q -m "not live"`; in `frontend/mobile`: `npm test` and `npm run typecheck`; in `frontend/web-user`: `npx tsc --noEmit`.
Expected: all pass, compared against the Task 0 baseline. Report the counts to the user with a summary of changed files.
