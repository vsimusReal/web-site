#!/bin/sh
(
    set -eu
    for migration in /migrations/*.up.sql; do
        psql -v ON_ERROR_STOP=1 -U app -d teamspace -1 -f "$migration"
    done
)
