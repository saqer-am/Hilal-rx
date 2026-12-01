"""Download and import the complete NHS dm+d catalogue."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.nhs_catalog import (  # noqa: E402
    NHS_DMD_DB_PATH,
    NhsDmdError,
    TrudConfig,
    download_latest_release,
    import_archive,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Build HILAL's offline NHS dm+d search database from the latest "
            "TRUD item 24 release or a previously downloaded release ZIP."
        )
    )
    parser.add_argument(
        "--archive",
        type=Path,
        help="Import an existing official NHSBSA dm+d TRUD ZIP instead of downloading",
    )
    parser.add_argument("--output", type=Path, default=NHS_DMD_DB_PATH)
    parser.add_argument(
        "--classes",
        nargs="+",
        default=["VTM", "VMP", "VMPP", "AMP", "AMPP"],
        help="dm+d concept classes to import (default: all five)",
    )
    parser.add_argument(
        "--keep-archive",
        action="store_true",
        help="Keep a downloaded release ZIP beside the output database",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    archive = args.archive
    downloaded = False
    metadata: dict = {}
    try:
        if archive is None:
            archive, metadata = download_latest_release(TrudConfig.from_env())
            downloaded = True
        result = import_archive(
            archive,
            args.output,
            classes=args.classes,
            metadata=metadata,
        )
        if downloaded and args.keep_archive:
            kept_archive = args.output.with_suffix(".trud.zip")
            archive.replace(kept_archive)
            archive = kept_archive
        print(
            f"Imported {result['count']:,} NHS dm+d records into "
            f"{result['database']} ({result['size_bytes']:,} bytes)."
        )
        print(f"Concept classes: {result['class_counts']}")
        if downloaded and args.keep_archive:
            print(f"Kept official release archive at {archive}")
        return 0
    except NhsDmdError as exc:
        print(f"NHS dm+d import failed: {exc}", file=sys.stderr)
        return 2
    finally:
        if downloaded and archive and not args.keep_archive:
            archive.unlink(missing_ok=True)


if __name__ == "__main__":
    raise SystemExit(main())
