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
