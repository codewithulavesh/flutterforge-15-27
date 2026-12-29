#!/bin/sh
set -eu

gate() {
    id="$1"
    shift
    status=0
    "$@" || status="$?"
    printf '\nFF_GATE\t%s\t%s\n' "$id" "$status"
    return "$status"
}

scaffold() {
    # Generate the pinned SDK's web shell before introducing project source.
    flutter create --no-pub --platforms=web --project-name ff_generated "${FF_WORK_DIR:-/tmp/ff-app}" || return "$?"
    cd "${FF_WORK_DIR:-/tmp/ff-app}" || return "$?"
    rm -rf lib test analysis_options.yaml README.md pubspec.lock
    cp -R "${FF_SOURCE_DIR:-/source}/." .
}

export HOME=/tmp/ff-home
export XDG_CONFIG_HOME=/tmp/ff-config
export XDG_CACHE_HOME=/tmp/ff-cache
mkdir -p "$HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
scaffold_status=0
scaffold || scaffold_status="$?"
printf 'FF_GATE\t0\t%s\n' "$scaffold_status"
[ "$scaffold_status" = 0 ] || exit "$scaffold_status"
if [ -f pubspec.lock ]; then
    gate 1 flutter pub get --offline --enforce-lockfile
else
    gate 1 flutter pub get --offline
fi
gate 2 dart format --output=none --set-exit-if-changed lib test
gate 3 flutter analyze --no-pub --no-fatal-infos --no-fatal-warnings
gate 4 flutter test --no-pub
gate 5 /opt/flutterforge/check-services
gate 6 flutter build web --no-pub --base-href "$FF_PREVIEW_BASE" --no-web-resources-cdn
gate 7 /opt/ff-python/bin/python -I /opt/flutterforge/check-runtime.py
cp -R build/web/. "${FF_ARTIFACT_DIR:-/output}/"
cp pubspec.lock "${FF_ARTIFACT_DIR:-/output}/.ff-pubspec.lock"
