import {
  BeforeApplicationShutdown,
  DynamicModule,
  Logger,
  Module,
} from '@nestjs/common';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { type ConstructorOptions, PgBoss } from 'pg-boss';
import databaseConfig from '../config/database.config';
import {
  DEFAULT_QUEUE_SCHEMA,
  QUEUE_DEFINITIONS,
  QUEUE_SCHEMA,
} from './queue.constants';
import { QueueService } from './queue.service';

/**
 * `producer` only publishes (API). `worker` also runs maintenance and
 * scheduling.
 */
export type QueueRole = 'producer' | 'worker';

export function bossOptions(
  role: QueueRole,
  database: ConfigType<typeof databaseConfig>,
  schema: string,
): ConstructorOptions {
  const runsMaintenance = role === 'worker';
  return {
    host: database.host,
    port: database.port,
    user: database.username,
    password: database.password,
    database: database.name,
    schema,
    application_name: `streamtube-${schema}-${role}`,
    supervise: runsMaintenance,
    schedule: runsMaintenance,
    // The API publishes through TypeORM's connections; this pool only serves
    // startup and housekeeping. The worker keeps the default for its consumers.
    ...(!runsMaintenance && { max: 2 }),
  };
}

async function startBoss(
  role: QueueRole,
  options: ConstructorOptions,
): Promise<PgBoss> {
  const logger = new Logger('QueueModule');
  const boss = new PgBoss(options);
  // Without a listener an 'error' event would crash the process.
  boss.on('error', (error) => logger.error(error.message, error.stack));

  await boss.start();
  try {
    for (const { name, ...queueOptions } of QUEUE_DEFINITIONS) {
      await boss.createQueue(name, queueOptions);
      // createQueue leaves an existing queue untouched. Only the worker rewrites
      // it, so an older API instance cannot revert the worker's settings.
      if (role === 'worker' && Object.keys(queueOptions).length > 0) {
        await boss.updateQueue(name, queueOptions);
      }
    }
  } catch (error) {
    await boss.stop();
    throw error;
  }
  return boss;
}

@Module({})
export class QueueModule implements BeforeApplicationShutdown {
  constructor(private readonly boss: PgBoss) {}

  /**
   * Call it once, in the root module: it is global, so feature modules inject
   * `QueueService` and `PgBoss` without importing it.
   */
  static register(role: QueueRole): DynamicModule {
    return {
      module: QueueModule,
      global: true,
      imports: [ConfigModule.forFeature(databaseConfig)],
      providers: [
        { provide: QUEUE_SCHEMA, useValue: DEFAULT_QUEUE_SCHEMA },
        {
          provide: PgBoss,
          inject: [databaseConfig.KEY, QUEUE_SCHEMA],
          useFactory: (
            database: ConfigType<typeof databaseConfig>,
            schema: string,
          ) => startBoss(role, bossOptions(role, database, schema)),
        },
        QueueService,
      ],
      exports: [PgBoss, QueueService],
    };
  }

  /** Runs before TypeORM closes, so active jobs can still use the database. */
  async beforeApplicationShutdown(): Promise<void> {
    await this.boss.stop();
  }
}
