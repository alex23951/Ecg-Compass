import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402


def catalogue_ids():
    data = json.loads((ROOT / "app" / "data" / "cases.json").read_text(encoding="utf-8"))
    return [c["id"] for m in data["modules"] for c in data["cases"] if c["module"] == m["id"]]


def numbers():
    return build.load_case_numbers(catalogue_ids())


def test_numbers_cover_all_cases():
    ids = catalogue_ids()
    nums = numbers()
    assert set(nums) >= set(ids)
    assert len(set(nums[i] for i in ids)) == len(ids)


def test_approved_are_1_to_28():
    approved = set(json.loads((ROOT / "trainer" / "content" / "approved.json").read_text(encoding="utf-8"))["cases"])
    nums = numbers()
    in_order = [i for i in catalogue_ids() if i in approved]
    assert [nums[i] for i in in_order] == list(range(1, 29))
    for cid, n in {"rhythm-01": 1, "blocks-01": 6, "isch-01": 12, "tachy-01": 17, "patt-01": 23, "pace-01": 26}.items():
        assert nums[cid] == n


def test_missing_id_fails():
    with pytest.raises(SystemExit):
        build.load_case_numbers(catalogue_ids() + ["nope-99"])


def test_duplicate_and_low_numbers_fail(tmp_path, monkeypatch):
    for bad in ({"a": 1, "b": 1}, {"a": 0, "b": 2}):
        f = tmp_path / "n.json"
        f.write_text(json.dumps(bad))
        monkeypatch.setattr(build, "CASE_NUMBERS", f)
        with pytest.raises(SystemExit):
            build.load_case_numbers(["a", "b"])


@pytest.mark.parametrize("preview", [False, True])
def test_published_cases_have_num_and_table(preview):
    site = build.Site(preview=preview)
    cases = site.app_data["cases"]["cases"]
    assert cases and all(isinstance(c["num"], int) for c in cases)
    table = site.case_table("ro")
    assert [m["id"] for m in table] == [m["id"] for m in site.app_data["cases"]["modules"]]
    flat = [c for m in table for c in m["cases"]]
    assert len(flat) == len(cases)
    for m in table:
        assert [c["num"] for c in m["cases"]] == sorted(c["num"] for c in m["cases"])
