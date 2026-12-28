FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 FF_DATA_DIR=/data
WORKDIR /opt/flutterforge
COPY backend/pyproject.toml ./
COPY backend/flutterforge ./flutterforge
RUN pip install --no-cache-dir . && useradd --uid 10001 --create-home studio && \
    mkdir /data && chown studio:studio /data
USER studio
EXPOSE 8787
CMD ["uvicorn", "flutterforge.api:app", "--host", "0.0.0.0", "--port", "8787"]
