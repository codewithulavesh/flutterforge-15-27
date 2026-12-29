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
if [ -d /ff-build-cache/dart_tool ] && [ ! -d .dart_tool ]; then
    cp -R /ff-build-cache/dart_tool .dart_tool 2>/dev/null || true
fi
if [ -f /ff-build-cache/pubspec.lock ] && [ ! -f pubspec.lock ]; then
    cp /ff-build-cache/pubspec.lock pubspec.lock 2>/dev/null || true
fi
if [ -f pubspec.lock ]; then
    gate 1 flutter pub get --offline --enforce-lockfile
else
    gate 1 flutter pub get --offline
fi
if [ -d /ff-build-cache ] && [ -d .dart_tool ] && [ -f pubspec.lock ] && [ ! -f /ff-build-cache/pubspec.lock ]; then
    tmp_cache="/ff-build-cache/.tmp-$$"
    rm -rf "$tmp_cache" 2>/dev/null || true
    mkdir -p "$tmp_cache" 2>/dev/null && cp -R .dart_tool "$tmp_cache/dart_tool" 2>/dev/null && cp pubspec.lock "$tmp_cache/pubspec.lock" 2>/dev/null && (
        mv "$tmp_cache/dart_tool" /ff-build-cache/dart_tool 2>/dev/null || true
        mv "$tmp_cache/pubspec.lock" /ff-build-cache/pubspec.lock 2>/dev/null || true
    )
    rm -rf "$tmp_cache" 2>/dev/null || true
fi
gate 2 dart format --output=none --set-exit-if-changed lib test
gate 3 flutter analyze --no-pub --no-fatal-infos --no-fatal-warnings
gate 4 flutter test --no-pub
gate 5 /opt/flutterforge/check-services
if [ "${FF_SOURCE_MAPS:-0}" = "1" ]; then
    gate 6 flutter build web --no-pub --base-href "$FF_PREVIEW_BASE" --no-web-resources-cdn --no-wasm-dry-run --source-maps
elif [ "${FF_FAST_PREVIEW:-1}" = "1" ]; then
    gate 6 flutter build web --no-pub --base-href "$FF_PREVIEW_BASE" --no-web-resources-cdn --no-wasm-dry-run --profile --no-source-maps
else
    gate 6 flutter build web --no-pub --base-href "$FF_PREVIEW_BASE" --no-web-resources-cdn --no-wasm-dry-run
fi
gate 7 /opt/ff-python/bin/python -I /opt/flutterforge/check-runtime.py
cp -R build/web/. "${FF_ARTIFACT_DIR:-/output}/"
cp pubspec.lock "${FF_ARTIFACT_DIR:-/output}/.ff-pubspec.lock"
