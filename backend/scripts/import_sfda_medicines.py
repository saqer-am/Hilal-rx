"""Import SFDA registered medicines into HILAL's offline search cache."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from core.sfda_catalog import (  # noqa: E402
    SFDA_CACHE_PATH,
    SfdaConfig,
    SfdaImportError,
    build_cache,
    extract_records,
    import_from_api,
    write_cache,
)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build data/sfda_medicines.json from SFDA JSON or API"
    )
    parser.add_argument(
        "--input",
        type=Path,
        help="Optional downloaded SFDA JSON export; skips network authentication",
    )
    parser.add_argument("--output", type=Path, default=SFDA_CACHE_PATH)
    args = parser.parse_args()

    try:
        if args.input:
            raw = json.loads(args.input.read_text(encoding="utf-8-sig"))
            payload = build_cache(
                extract_records(raw), imported_from=args.input.name
            )
        else:
            payload = import_from_api(SfdaConfig.from_env())
        write_cache(payload, args.output)
    except (OSError, ValueError, SfdaImportError) as exc:
        print(f"SFDA import failed: {exc}", file=sys.stderr)
        return 1

    print(
        f"Imported {payload['count']} SFDA medicines "
        f"({payload['rejected_count']} rejected) into {args.output}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
