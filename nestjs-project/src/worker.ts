import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  // On SIGTERM the queue waits for the active job, and returns it to the queue
  // if it does not finish in time
  app.enableShutdownHooks();
  new Logger('Worker').log('Worker started');
}
void bootstrap();
