#!/bin/sh
set -eu

if [ -d backend ] && find backend -type f -name '*.py' -print -quit | grep -q .; then
    if [ ! -d backend/tests ] || ! find backend/tests -type f -name 'test_*.py' -print -quit | grep -q .; then
        printf '%s\n' 'backend/tests needs at least one pytest test for the generated service.'
        exit 1
    fi
    PYTHONPATH="$PWD/backend" /opt/ff-python/bin/python -m pytest -q backend/tests
fi

/opt/ff-python/bin/python - <<'PY'
from pathlib import Path
from pglast import parse_sql

for file in sorted(Path("supabase").rglob("*.sql")):
    try:
        parse_sql(file.read_text(encoding="utf-8"))
    except Exception as error:
        print(f"{file}: {error}")
        raise SystemExit(1) from None
    print(f"{file}: PostgreSQL syntax passed")
PY
