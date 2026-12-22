# job-runner — isolated browser automation worker pool.
# In open-core single-host mode the pool runs in-process in the backend;
# this entrypoint exists for managed-cloud / multi-container topology where
# workers run isolated from the API gateway.
Write-Host "job-runner entrypoint: workers consume DBOS jobs via backend at $env:ORBITAPPLY_BACKEND_URL"
