# syntax=docker/dockerfile:1.7
FROM python:3.9-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libgl1 \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
    pip install --upgrade "pip<26" "setuptools<81" wheel packaging \
    && pip install "numpy<2" \
    && pip install --extra-index-url https://download.pytorch.org/whl/cpu torch==2.1.2+cpu torchvision==0.16.2+cpu \
    && pip install -r requirements.txt

COPY app ./app
COPY knowledge /knowledge
COPY models/household_yolo26n_best.pt ./models/household_yolo26n_best.pt
COPY models/abo_attributes_material_resnet18_best.pt ./models/abo_attributes_material_resnet18_best.pt

EXPOSE 8000

CMD ["sh", "-c", "gunicorn app.main:app --worker-class uvicorn.workers.UvicornWorker --bind 0.0.0.0:8000 --workers ${WEB_CONCURRENCY:-1} --threads ${GUNICORN_THREADS:-2} --timeout ${GUNICORN_TIMEOUT:-120}"]
