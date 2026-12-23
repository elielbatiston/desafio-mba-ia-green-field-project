import { Injectable } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import type { EntityManager } from 'typeorm';
import type { QueueName, QueuePayloads } from './queue.constants';
import { typeormBossDb } from './typeorm-boss-db';

@Injectable()
export class QueueService {
  constructor(private readonly boss: PgBoss) {}

  /**
   * Publishes a job as part of the transaction of `manager`: it exists only if
   * that transaction commits.
   */
  async enqueue<Name extends QueueName>(
    queue: Name,
    data: QueuePayloads[Name],
    manager: EntityManager,
  ): Promise<string> {
    const jobId = await this.boss.send(queue, data, {
      db: typeormBossDb(manager),
    });
    if (!jobId) {
      throw new Error(`Job was not created in queue "${queue}"`);
    }
    return jobId;
  }
}
