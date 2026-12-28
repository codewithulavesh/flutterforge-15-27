FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN apt-get update && apt-get install -y --no-install-recommends docker.io && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/flutterforge
COPY backend/pyproject.toml ./
COPY backend/flutterforge ./flutterforge
RUN pip install --no-cache-dir . && useradd --uid 10001 --create-home studio
USER studio
CMD ["python", "-m", "flutterforge.worker"]
