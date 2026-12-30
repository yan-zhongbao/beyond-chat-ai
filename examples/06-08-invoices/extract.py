"""Extract fields from the supplied synthetic PDF template."""

from collections import defaultdict
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import sys

from pypdf import PdfReader


def extract(source):
    row = {"source": source.name, "status": "review"}
    try:
        text = "\n".join(page.extract_text() or "" for page in PdfReader(source).pages)
    except Exception:
        return {**row, "note": "PDF 无法读取"}
    if not text.strip():
        return {**row, "note": "无文本层，需人工核对"}

    fields = {}
    for key, label, pattern in [
        ("id", "Invoice ID", r"[A-Za-z0-9-]+"),
        ("date", "Issue date", r"\d{4}-\d{2}-\d{2}"),
        ("seller", "Seller", r"[^\r\n]+"),
        ("item", "Item", r"[^\r\n]+"),
        ("total", "Total incl. tax CNY", r"[0-9]+\.[0-9]{2}"),
    ]:
        matches = re.findall(
            rf"^{re.escape(label)}:[ \t]*({pattern})[ \t]*$", text, re.MULTILINE
        )
        if len(matches) != 1:
            return {**row, **fields, "note": f"{label} 缺失或无法唯一识别"}
        fields[key] = matches[0].strip()

    try:
        date.fromisoformat(fields["date"])
    except ValueError:
        return {**row, **fields, "note": "日期无效"}
    return {**row, **fields, "status": "candidate", "note": ""}


def main(source_dir, output_dir):
    source_dir, output_dir = source_dir.resolve(), output_dir.resolve()
    if source_dir == output_dir or source_dir in output_dir.parents:
        raise ValueError("输出必须放在输入目录之外")
    files = sorted(p for p in source_dir.iterdir() if p.suffix.lower() == ".pdf")
    if not files:
        raise ValueError("输入目录中没有 PDF")
    rows = [extract(file) for file in files]
    by_id = defaultdict(list)
    for row in rows:
        if row.get("id"):
            by_id[row["id"]].append(row)

    output_dir.mkdir(parents=True, exist_ok=False)
    renamed_dir = output_dir / "renamed"
    renamed_dir.mkdir()
    for group in by_id.values():
        if any(row["status"] == "review" for row in group):
            for row in group:
                if row["status"] == "candidate":
                    row.update(status="review", note="同号票据存在待核记录")
            continue
        digests = {
            sha256((source_dir / row["source"]).read_bytes()).digest() for row in group
        }
        if len(digests) > 1:
            for row in group:
                row.update(status="review", note="同号文件内容不同，需人工核对")
            continue
        first, *duplicates = group
        safe_item = re.sub(r'[^\w.-]', "_", first["item"])
        name = f'{first["date"]}_{safe_item}_{first["total"]}CNY_{first["id"]}.pdf'
        shutil.copyfile(source_dir / first["source"], renamed_dir / name)
        first.update(status="included", renamed=name)
        for row in duplicates:
            row.update(status="duplicate", note=f'与 {first["source"]} 完全相同')

    (output_dir / "rows.json").write_text(
        json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("用法: python extract.py 输入目录 新输出目录")
    main(Path(sys.argv[1]), Path(sys.argv[2]))
