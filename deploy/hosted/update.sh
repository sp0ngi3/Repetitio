#!/usr/bin/env bash
set -euo pipefail

api=repetitio-hosted-api-1
label() { docker inspect -f "{{index .Config.Labels \"$1\"}}" "$api"; }
project=$(label com.docker.compose.project)
workdir=$(label com.docker.compose.project.working_dir)
files=$(label com.docker.compose.project.config_files)
[[ -n "$project" && -d "$workdir" && -n "$files" ]]
cd "$workdir"
IFS=, read -r -a compose_files <<< "$files"
args=(-p "$project" --project-directory "$workdir")
for file in "${compose_files[@]}"; do args+=(-f "$file"); done
debugger_override="$workdir/docker-compose.debugger.yml"
services=(api web basics)
if [[ -f "$debugger_override" ]]; then
    if [[ ",$files," != *",$debugger_override,"* ]]; then
        args+=(-f "$debugger_override")
    fi
    services+=(debugger)
fi
dc() { docker compose "${args[@]}" "$@"; }
current=$(dc ps -q api)
[[ -n "$current" && $(docker inspect -f '{{.Id}}' "$current") == "$(docker inspect -f '{{.Id}}' "$api")" ]]

dc config --format json | python3 -c '
import json, subprocess, sys
desired = json.load(sys.stdin)["services"]["api"]
live = json.loads(subprocess.check_output(["docker", "inspect", sys.argv[1]]))[0]
mounts = {m["Destination"]: m["Source"] for m in live["Mounts"] if m["Type"] == "bind"}
planned = {m["target"]: m["source"] for m in desired["volumes"] if m["type"] == "bind"}
key = "ConnectionStrings__Repetitio"
if any(not mounts.get(p) or mounts[p] != planned.get(p) for p in ("/data", "/backups")):
    sys.exit("Compose changes the data or backup mount.")
if not desired["environment"].get(key) or key + "=" + desired["environment"][key] not in live["Config"]["Env"]:
    sys.exit("Compose changes the database connection.")
' "$api"
dc build "${services[@]}"
if [[ -f "$debugger_override" ]]; then
    if ! dc run --rm --no-deps -T --entrypoint python3 debugger /opt/debugger-smoke.py </dev/null; then
        echo "Debugger smoke test failed. The running deployment has not been replaced." >&2
        exit 1
    fi
fi

umask 077
backup="/root/repetitio-before-update-$(date -u +%Y%m%dT%H%M%SZ).zip"
dc stop tunnel
trap 'dc start tunnel' EXIT
printf 'Creating backup at %s\n' "$backup"
dc exec -T web wget -T 3600 -qO- http://api:8080/api/backup/export </dev/null > "$backup.partial"
python3 -c '
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    if not {"manifest.json", "repetitio.db"} <= set(archive.namelist()) or archive.testzip() is not None:
        sys.exit("Invalid backup archive.")
' "$backup.partial"
mv -- "$backup.partial" "$backup"
printf 'Verified backup: %s\n' "$backup"

dc up -d --no-build --wait "${services[@]}"
dc exec -T web wget -qO /dev/null http://127.0.0.1/api/health </dev/null
dc exec -T web wget -qO /dev/null http://127.0.0.1/api/wiki/tree </dev/null
dc start tunnel
trap - EXIT
dc ps
