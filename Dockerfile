# Grow a Tree — container image.
# The backend is pure Python standard library (no pip installs), so the
# image stays tiny. Works with Render's Docker runtime, Fly.io, Railway,
# or any `docker build` / `docker run` workflow.

FROM python:3.11-slim

WORKDIR /app

# No dependencies to install — the whole app is stdlib.
COPY . .

ENV HOST=0.0.0.0
ENV PORT=8000
ENV PYTHONUNBUFFERED=1

EXPOSE 8000

# Health check the same endpoint Render uses.
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)" || exit 1

CMD ["python", "server.py"]
