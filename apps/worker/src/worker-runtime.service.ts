import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue, QueueEvents, Worker } from 'bullmq';
import Redis from 'ioredis';
import { Pool } from 'pg';
import type { Logger } from 'pino';
import type { WorkerEnvironment } from './config';

export const WORKER_LOGGER = Symbol('WORKER_LOGGER');
export const FOUNDATION_QUEUE = 'turntable-foundation';
export const EVENTS_QUEUE = 'turntable-events';

export interface FoundationProbePayload {
  requested_at: string;
}

export interface OutboxJobPayload {
  outbox_event_id: string;
  household_id: string | null;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
}

interface ClaimedOutboxRow {
  id: string;
  household_id: string | null;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
}

@Injectable()
export class WorkerRuntimeService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly connection: Redis;
  private readonly queue: Queue<FoundationProbePayload>;
  private readonly queueEvents: QueueEvents;
  private readonly worker: Worker<FoundationProbePayload>;
  private readonly eventsQueue: Queue<OutboxJobPayload>;
  private readonly eventsWorker: Worker<OutboxJobPayload>;
  private readonly pool?: Pool;
  private outboxTimer?: NodeJS.Timeout;
  private isPolling = false;

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService<WorkerEnvironment, true>,
    @Inject(WORKER_LOGGER) private readonly logger: Logger,
  ) {
    this.connection = new Redis(config.get('REDIS_URL', { infer: true }), {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });
    const shared = { connection: this.connection };
    const concurrency = config.get('WORKER_CONCURRENCY', { infer: true });

    this.queue = new Queue<FoundationProbePayload>(FOUNDATION_QUEUE, shared);
    this.queueEvents = new QueueEvents(FOUNDATION_QUEUE, shared);
    this.worker = new Worker<FoundationProbePayload>(
      FOUNDATION_QUEUE,
      async (job: Job<FoundationProbePayload>) => {
        if (job.name !== 'foundation.ping')
          throw new Error(`Unsupported foundation job: ${job.name}`);
        this.logger.info(
          { job_id: job.id, queue: FOUNDATION_QUEUE },
          'worker processed Redis probe',
        );
        return { acknowledged_at: new Date().toISOString() };
      },
      { ...shared, concurrency },
    );

    this.eventsQueue = new Queue<OutboxJobPayload>(EVENTS_QUEUE, shared);
    this.eventsWorker = new Worker<OutboxJobPayload>(
      EVENTS_QUEUE,
      async (job: Job<OutboxJobPayload>) => {
        const data = job.data;
        this.logger.info(
          {
            job_id: job.id,
            event_type: data.event_type,
            aggregate_type: data.aggregate_type,
            aggregate_id: data.aggregate_id,
            household_id: data.household_id,
          },
          'dispatched outbox event notification intent',
        );
        if (this.pool) {
          await this.pool.query(
            `UPDATE "outbox_events"
                SET status = 'PROCESSED', processed_at = now(), last_error_code = NULL
              WHERE id = $1::uuid`,
            [data.outbox_event_id],
          );
        }
        return { processed_at: new Date().toISOString() };
      },
      { ...shared, concurrency },
    );

    const outboxFlag = config.get('WORKER_OUTBOX_ENABLED', { infer: true });
    const appEnv = config.get('APP_ENV', { infer: true });
    const outboxEnabled = outboxFlag ? outboxFlag === 'true' : appEnv !== 'test';
    if (outboxEnabled) {
      this.pool = new Pool({ connectionString: config.get('DATABASE_URL', { infer: true }) });
    }
  }

  async onApplicationBootstrap(): Promise<void> {
    const pong = await this.connection.ping();
    if (pong !== 'PONG') throw new Error('Redis connectivity probe failed');
    await Promise.all([this.worker.waitUntilReady(), this.eventsWorker.waitUntilReady()]);
    this.logger.info(
      { redis: 'connected', queues: [FOUNDATION_QUEUE, EVENTS_QUEUE], outbox: Boolean(this.pool) },
      'TurnTable worker started',
    );

    if (this.config.get('WORKER_PROBE_ON_START', { infer: true }) === 'true') {
      const job = await this.queue.add(
        'foundation.ping',
        { requested_at: new Date().toISOString() },
        { removeOnComplete: true, removeOnFail: 100 },
      );
      await job.waitUntilFinished(this.queueEvents, 10_000);
      this.logger.info({ job_id: job.id }, 'startup worker probe completed');
    }

    if (this.pool) {
      this.outboxTimer = setInterval(() => {
        void this.pollOutboxBatch();
      }, 5000);
      void this.pollOutboxBatch();
    }
  }

  private async pollOutboxBatch(): Promise<void> {
    if (!this.pool || this.isPolling) return;
    this.isPolling = true;
    try {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query<ClaimedOutboxRow>(
          `WITH batch AS (
             SELECT id
               FROM "outbox_events"
              WHERE status = 'PENDING'
                AND available_at <= now()
              ORDER BY available_at ASC, created_at ASC
              LIMIT 25
              FOR UPDATE SKIP LOCKED
           )
           UPDATE "outbox_events" o
              SET status = 'PROCESSING', attempt_count = o.attempt_count + 1
             FROM batch
            WHERE o.id = batch.id
           RETURNING o.id, o.household_id, o.event_type, o.aggregate_type, o.aggregate_id, o.payload`,
        );
        await client.query('COMMIT');

        for (const row of rows) {
          await this.eventsQueue.add(
            row.event_type,
            {
              outbox_event_id: row.id,
              household_id: row.household_id,
              event_type: row.event_type,
              aggregate_type: row.aggregate_type,
              aggregate_id: row.aggregate_id,
              payload: row.payload,
            },
            {
              jobId: `outbox:${row.id}`,
              attempts: 5,
              backoff: { type: 'exponential', delay: 2000 },
              removeOnComplete: 500,
              removeOnFail: 200,
            },
          );
        }
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        this.logger.warn({ err: error }, 'outbox poll batch skipped');
      } finally {
        client.release();
      }
    } catch (error) {
      this.logger.warn({ err: error }, 'outbox database pool unavailable');
    } finally {
      this.isPolling = false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.outboxTimer) clearInterval(this.outboxTimer);
    await this.eventsWorker.close();
    await this.eventsQueue.close();
    await this.worker.close();
    await this.queueEvents.close();
    await this.queue.close();
    await this.pool?.end();
    this.connection.disconnect(false);
  }
}
