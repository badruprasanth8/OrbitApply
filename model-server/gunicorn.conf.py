# gunicorn configuration for resume-scan-model-server
# Single worker: quantized model inference is memory-bound; scale via container replicas.
bind = "127.0.0.1:8000"
workers = 1
threads = 4
worker_class = "uvicorn.workers.UvicornWorker"
timeout = 300          # first-token latency for 1.5B on CPU can be slow
graceful_timeout = 30
accesslog = "-"
