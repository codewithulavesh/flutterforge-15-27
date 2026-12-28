FROM debian:bookworm-slim

ARG FLUTTER_VERSION=3.47.5
ARG FLUTTER_REVISION=6a19cca56475dbfba1478ee68d7bd0c2ef891da1
ENV CI=true FLUTTER_SUPPRESS_ANALYTICS=true PUB_CACHE=/opt/ff-pub-cache
ENV FLUTTER_HOME=/opt/flutter
ENV PATH="/opt/flutter/bin:${PATH}"

RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl git ripgrep tree file libglib2.0-0 libglu1-mesa python3-venv unzip xz-utils zip && \
    rm -rf /var/lib/apt/lists/* && \
    git clone --depth=1 --branch "$FLUTTER_VERSION" https://github.com/flutter/flutter.git "$FLUTTER_HOME" && \
    test "$(git -C "$FLUTTER_HOME" rev-parse HEAD)" = "$FLUTTER_REVISION" && \
    git config --system --add safe.directory "$FLUTTER_HOME" && \
    flutter config --no-analytics && flutter precache --web --linux && \
    flutter create --platforms=web --project-name ff_cache /tmp/ff-cache && \
    flutter pub cache add flutter_lints --version 6.0.0 && \
    flutter pub cache add google_fonts --version 6.2.1 && \
    flutter pub cache add supabase_flutter --version 2.8.3 && \
    flutter pub cache add provider --version 6.1.2 && \
    cd /tmp/ff-cache && flutter pub add google_fonts:6.2.1 supabase_flutter:2.8.3 provider:6.1.2 \
        flutter_riverpod:2.6.1 go_router:14.8.1 flutter_bloc:8.1.6 http:1.2.2 hive:2.2.3 hive_flutter:1.1.0 intl:0.20.3 uuid:4.5.3 && \
    cd / && \
    rm -rf /tmp/ff-cache && \
    chmod -R a+rwX /opt/ff-pub-cache "$FLUTTER_HOME/bin/cache"

RUN python3 -m venv /opt/ff-python && /opt/ff-python/bin/pip install --no-cache-dir \
        uvicorn==0.34.3 fastapi==0.115.14 httpx==0.28.1 pytest==8.4.2 pglast==7.25

COPY backend/deploy/check-flutter.sh /opt/flutterforge/check-flutter
COPY backend/deploy/check-runtime.py /opt/flutterforge/check-runtime.py
COPY backend/deploy/check-services.sh /opt/flutterforge/check-services
RUN chmod 755 /opt/flutterforge/check-flutter /opt/flutterforge/check-services
