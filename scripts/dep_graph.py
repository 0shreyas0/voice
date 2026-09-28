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
