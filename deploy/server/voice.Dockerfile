# Our own speech recognition, for a server with an NVIDIA card (MOMO-US-410). From the root of the repository:
#   docker build --platform linux/amd64 -t momo-server-voice:<版本> -f deploy/server/voice.Dockerfile .
# The CUDA libraries come with PyTorch. The server itself needs the driver and nvidia-container-toolkit. The model is not
# in here, see compose.voice.yaml.
FROM python:3.12.16-slim-bookworm
# Nothing is written outside of /tmp, which is memory in compose.voice.yaml.
ENV PYTHONDONTWRITEBYTECODE=1 HOME=/tmp NUMBA_CACHE_DIR=/tmp/numba HF_HUB_DISABLE_TELEMETRY=1 TOKENIZERS_PARALLELISM=false \
  OMP_NUM_THREADS=2
WORKDIR /voice
COPY deploy/voice/cuda-requirements.txt ./
RUN pip install --no-cache-dir --no-deps --require-hashes --only-binary :all: \
    --extra-index-url https://download.pytorch.org/whl/cu128 -r cuda-requirements.txt \
  && python -c 'import qwen_asr' \
  && rm -rf /tmp/* \
  && useradd --uid 1000 --no-create-home --gid voice voice \
  && install -d -o voice -g voice /models
COPY deploy/voice/ask.py deploy/voice/cuda.py deploy/voice/mood.py deploy/voice/server.py deploy/voice/turns.py ./
USER voice
ENTRYPOINT ["python", "server.py", "--backend", "cuda", "--input", "--host", "0.0.0.0", "--models", "/models"]
