"""WP-G step 2 — the identity authority governs every declared scope, in any language.

UCKP-LAW-0001 governed only this project's directory, because the one identity authority
(UCOS-UGA-001) listed only its files. The alignment register now declares governed scopes
(the LUXORA platform first), and the object classes declare how code, tests, configuration
and data are recognised, so source in any language is code rather than a document.
"""

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[3]
UGA_PATH = REPO / "00-MASTER" / "UCOS-UGA-001" / "uga_engine.py"
CAA_PATH = REPO / "00-BOOK" / "DATA" / "constitutional-authority-alignment.json"


@pytest.fixture(scope="module")
def uga():
    spec = importlib.util.spec_from_file_location("uga_engine_scopes", UGA_PATH)
    module = importlib.util.module_from_spec(spec)
    argv = sys.argv
    try:
        sys.argv = ["uga_engine.py"]
        spec.loader.exec_module(module)
    finally:
        sys.argv = argv
    return module


@pytest.fixture(scope="module")
def caa():
    return json.loads(CAA_PATH.read_text(encoding="utf-8"))


def _cls(uga, rel):
    return uga.classify_object(rel, set(), set())[0]


# --- recognition is declared data, in any language -------------------------------------


@pytest.mark.parametrize(
    ("rel", "expected"),
    [
        ("engine/x/module.py", "EXECUTABLE_OBJECT"),
        ("scripts/run.sh", "EXECUTABLE_OBJECT"),
        ("engine/tests/unit/test_x.py", "TEST_OBJECT"),
        ("luxora:lib/orders.js", "EXECUTABLE_OBJECT"),
        ("luxora:public/index.html", "EXECUTABLE_OBJECT"),
        ("luxora:schema.sql", "EXECUTABLE_OBJECT"),
        ("luxora:test/orders.js", "TEST_OBJECT"),
        ("luxora:scripts/test-shard.js", "EXECUTABLE_OBJECT"),
        ("luxora:Dockerfile", "CONFIGURATION_OBJECT"),
        ("luxora:systemd/luxora.service", "CONFIGURATION_OBJECT"),
        ("luxora:_registry/domains.json", "DATA_OBJECT"),
        ("luxora:docs/README.md", "EXCLUDED_DOCUMENT"),
    ],
)
def test_classes_are_recognised_from_the_declaration_in_any_language(uga, rel, expected):
    assert _cls(uga, rel) == expected


def test_a_name_starting_test_dash_is_not_a_test(uga):
    """CI tooling named test-*.js (scripts/test-shard.js) verifies nothing; it is code."""
    recognition = uga._recognition()["TEST_OBJECT"]
    assert "test-" not in recognition.get("name_prefixes", [])


def test_the_classifier_names_no_extension_of_its_own(uga):
    """Recognition is read from the declaration; the classifier holds no list of its own.
    (Python import-edge derivation elsewhere is Python-specific by nature and is not this.)"""
    import inspect

    source = inspect.getsource(uga.classify_object)
    assert ".py" not in source and ".sh" not in source and "CONFIG_EXT" not in source


# --- scopes ----------------------------------------------------------------------------


def test_scoped_keys_split_and_this_projects_keys_do_not(uga):
    assert uga._split_scoped("luxora:lib/orders.js") == ("luxora", "lib/orders.js")
    assert uga._split_scoped("00-MASTER/UISD-000001/uisd-declaration.json") == (
        None,
        "00-MASTER/UISD-000001/uisd-declaration.json",
    )


def test_this_projects_keys_still_resolve_to_this_project(uga):
    rel = "00-BOOK/DATA/constitutional-authority-alignment.json"
    assert Path(uga._abs(rel)) == REPO / rel


def test_a_scoped_key_resolves_inside_its_declared_root(uga):
    path = Path(uga._abs("luxora:_registry/domains.json"))
    assert path.is_file() and path.name == "domains.json"


def test_an_undeclared_scope_fails_closed(uga):
    with pytest.raises(SystemExit):
        uga._abs("nowhere:lib/x.js")


def test_no_scope_lists_this_projects_own_files(uga):
    for key in uga._scoped_ls():
        assert REPO not in Path(uga._abs(key)).resolve().parents, key


def test_every_declared_exclusion_holds(uga):
    for scope in uga._scopes():
        excluded = tuple(scope.get("exclude_prefixes") or ())
        prefix = scope["scope_id"] + ":"
        listed = [k.split(":", 1)[1] for k in uga._scoped_ls() if k.startswith(prefix)]
        assert listed, f"scope {scope['scope_id']} lists nothing"
        assert not [p for p in listed if p.startswith(excluded)]


def test_the_scoped_boundary_is_what_git_tracks(uga):
    for scope in uga._scopes():
        root = uga._scope_root(scope)
        tracked = subprocess.run(  # noqa: S603
            ["git", "-C", root, "ls-files", "-z", "--cached", "--exclude-standard"],  # noqa: S607
            capture_output=True,
            text=True,
            check=True,
        ).stdout.split("\0")
        prefix = scope["scope_id"] + ":"
        listed = {k.split(":", 1)[1] for k in uga._scoped_ls() if k.startswith(prefix)}
        assert listed <= set(tracked)


# --- ownership is total and follows the declared order ---------------------------------


def test_every_scoped_object_has_a_declared_owner(uga):
    unowned = [k for k in uga._scoped_ls() if not uga.derive_owner(k)]
    assert unowned == []


def test_a_register_outranks_a_rule(uga):
    """lib/price-book.js is in the platform's code register; no prefix rule may override it."""
    scope = next(s for s in uga._scopes() if s["scope_id"] == "luxora")
    result = uga._scope_owner(scope, "lib/price-book.js")
    assert result not in ("", scope["ownership"]["default_owner"])


def test_the_longest_prefix_wins_and_the_default_is_last(uga):
    scope = {
        "scope_id": "probe",
        "root": ".",
        "ownership": {
            "registers": [],
            "exact_rules": [{"path": "a/b/exact.txt", "owner": "Exact"}],
            "prefix_rules": [
                {"prefix": "a/", "owner": "Short"},
                {"prefix": "a/b/", "owner": "Long"},
            ],
            "default_owner": "Default",
        },
    }
    assert uga._scope_owner(scope, "a/b/exact.txt") == "Exact"
    assert uga._scope_owner(scope, "a/b/c.txt") == "Long"
    assert uga._scope_owner(scope, "a/c.txt") == "Short"
    assert uga._scope_owner(scope, "z.txt") == "Default"


# --- the platform stands under the root law --------------------------------------------


def test_the_platform_register_is_bound_under_the_root_law(uga, caa):
    entry = next(i for i in caa["subordinate_instruments"] if i["id"] == "UCOS-REG-DOMAINS")
    doc = json.loads(Path(uga._abs(entry["instrument"])).read_text(encoding="utf-8"))
    superior = doc["constitutional_superior"]
    assert superior["authority"] == "UCKP-LAW-0001"
    assert superior["role"] == entry["role"] == "PROJECTION"
    assert sorted(superior["articles"]) == sorted(entry["derives_under"])


def test_the_scope_names_its_governing_instrument(caa):
    for scope in caa["governed_scopes"]["scopes"]:
        bound = {i["instrument"] for i in caa["subordinate_instruments"]}
        assert scope["governing_instrument"] in bound
