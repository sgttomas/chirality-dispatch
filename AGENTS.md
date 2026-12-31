# Working with Chirality Dispatch

Read the [proof contract](docs/contract.md) and [qualification record](docs/qualification.md).
The repository implements one synthetic exercise with bounded concurrency. See [Phase 4](docs/phase4.md) for the measured limits. Real project data,
model-selected filesystem paths and changes to engineering records are outside that exercise.

For a requested live demonstration use the project's chirality-dispatch MCP tools.
Call submit_job with a new client_request_id, packet demo-01 and mode inline or lookup.
Keep that request ID for retries. Use get_job to read the returned job_id. If another
assignment is busy, leave it in place. Report the status, verified counts and evidence ID.
The expected counts are one missing basis and two revision conflicts. Report any difference
or verification failure as observed. An unknown job needs local review.

Keep credentials, private captures, project information, raw answers and error details on
the appropriate host. The normal test suite uses a loopback fixture. See
[operations](docs/operations.md) for deployment, live inference and inspection.
