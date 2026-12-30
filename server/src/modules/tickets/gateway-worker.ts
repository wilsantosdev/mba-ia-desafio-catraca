import type { Pool } from 'pg';
import type { GatewayOutcome } from './service.js';

export interface GatewayWorkerOptions {
  pollIntervalMs?: number;
  batchSize?: number;
  onError?: (err: unknown) => void;
}

export interface GatewayWorker {
  start(): void;
  stop(): Promise<void>;
  processDueJobs(): Promise<number>;
}

interface DuePaymentJobRow {
  ticket_id: string;
  desired_outcome: GatewayOutcome;
}

export function createGatewayWorker(
  pool: Pool,
  options: GatewayWorkerOptions = {}
): GatewayWorker {
  const pollIntervalMs = options.pollIntervalMs ?? 150;
  const batchSize = options.batchSize ?? 50;
  const onError = options.onError;

  let running = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;

  async function processDueJobs(): Promise<number> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const dueResult = await client.query<DuePaymentJobRow>(
        `SELECT ticket_id, desired_outcome
         FROM payment_jobs
         WHERE processed_at IS NULL AND execute_at <= NOW()
         ORDER BY execute_at ASC, ticket_id ASC
         FOR UPDATE SKIP LOCKED
         LIMIT $1`,
        [batchSize]
      );

      if (dueResult.rows.length === 0) {
        await client.query('COMMIT');
        return 0;
      }

      for (const job of dueResult.rows) {
        // Conditional guard ensures late gateway callbacks NEVER overwrite tickets
        // that left 'pending' or belong to cancelled/unpublished events (R08, R11)
        await client.query(
          `UPDATE tickets t
           SET status = $2, updated_at = NOW()
           FROM events e
           WHERE t.id = $1
             AND t.event_id = e.id
             AND t.status = 'pending'
             AND e.status = 'published'`,
          [job.ticket_id, job.desired_outcome]
        );

        await client.query(
          `UPDATE payment_jobs
           SET processed_at = NOW()
           WHERE ticket_id = $1`,
          [job.ticket_id]
        );
      }

      await client.query('COMMIT');
      return dueResult.rows.length;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  function scheduleNext(): void {
    if (!running) {
      return;
    }

    timer = setTimeout(() => {
      timer = null;
      if (!running) {
        return;
      }

      inFlight = (async () => {
        try {
          await processDueJobs();
        } catch (err) {
          if (running && onError) {
            onError(err);
          }
        } finally {
          inFlight = null;
          scheduleNext();
        }
      })();
    }, pollIntervalMs);
  }

  function start(): void {
    if (running) {
      return;
    }
    running = true;
    scheduleNext();
  }

  async function stop(): Promise<void> {
    running = false;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (inFlight) {
      await inFlight;
    }
  }

  return {
    start,
    stop,
    processDueJobs
  };
}
