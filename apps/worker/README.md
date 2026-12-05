# TurnTable Worker (`@turntable/worker`)

Standalone NestJS background worker processing asynchronous events from PostgreSQL's transactional `outbox_events` table via Redis and BullMQ.

## Responsibilities

- Polls `outbox_events` and dispatches durable jobs onto BullMQ queues (`turntable-foundation`, `turntable-events`).
- Decouples asynchronous side effects (notification fanout, digests, scheduled sweeps) from synchronous REST API request latency.
- Keeps Redis strictly transient (`ADR-005`) — PostgreSQL remains the authoritative record.

## Commands

```bash
pnpm --filter @turntable/worker dev               # Watch mode
pnpm --filter @turntable/worker probe             # Enqueue a safe Redis/BullMQ probe job
pnpm --filter @turntable/worker test              # Unit tests
pnpm --filter @turntable/worker test:integration  # Real Redis Testcontainers round-trip test
```

## Production Container

```bash
docker build -f apps/worker/Dockerfile -t turntable-worker:local .
```
